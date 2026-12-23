import path from "path";
import Project from "../models/Project.js";
import ProjectFile from "../models/ProjectFile.js";
import ProjectTask from "../models/ProjectTask.js";
import ProjectIssue from "../models/ProjectIssue.js";
import { executeGroqChatWithFallback } from "../utils/groqClient.js";
import { sanitizeCodeContent } from "../utils/codeSanitizer.js";
import { AiError, askJson, askText } from "../utils/aiJson.js";
import { buildContext, isReviewable, rankFiles } from "../utils/codeContext.js";
import { normalizeSeverity, normalizeType, runStaticAudit, scoreFindings } from "../utils/staticAudit.js";
import { hashContent, queueChange, toSafeRelativePath } from "../utils/projectChanges.js";
import { normalizeDiagram } from "../utils/diagram.js";

// Largest file the AI may rewrite. Bigger files do not fit in one answer.
const MAX_EDIT_CHARS = 16000;

const getLanguageFromExt = (ext) => {
  const map = {
    ".js": "javascript",
    ".jsx": "javascript",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".py": "python",
    ".html": "html",
    ".css": "css",
    ".json": "json",
    ".md": "markdown",
    ".sql": "sql",
    ".go": "go",
    ".rs": "rust",
    ".java": "java",
    ".sh": "shell"
  };
  return map[ext.toLowerCase()] || "plaintext";
};

const sendError = (res, error, fallback) => {
  if (!(error instanceof AiError)) console.error(fallback, error);
  return res.status(error.status || 500).json({ error: error.status ? error.message : fallback });
};

const findProject = async (req, res) => {
  const project = await Project.findOne({ _id: req.params.id, userId: req.user._id });
  if (!project) res.status(404).json({ error: "Project not found or not authorized." });
  return project;
};

// Room for a full rewrite of `chars` characters of code, plus the explanation
const outputTokensFor = (chars) => Math.min(8000, Math.round(chars / 3) + 1500);

/**
 * Turns raw AI proposals into safe ones. An existing file may only be replaced
 * if the AI was shown all of it: otherwise the "full file" it returns drops code.
 */
const checkProposals = (proposals, allFiles, fullySeen) => {
  const byPath = new Map(allFiles.map((f) => [f.path, f]));
  const accepted = [];
  const skipped = [];
  for (const proposal of Array.isArray(proposals) ? proposals : []) {
    const filePath = toSafeRelativePath(proposal?.path);
    const content = sanitizeCodeContent(proposal?.proposedContent || "");
    if (!filePath || !content) continue;
    const existing = byPath.get(filePath);
    if (existing && (existing.isSensitive || existing.isBinary)) {
      skipped.push({ path: filePath, reason: "Protected or binary file" });
    } else if (existing && !fullySeen.has(filePath)) {
      skipped.push({ path: filePath, reason: "Too long for the AI to rewrite safely" });
    } else if (!existing || existing.content !== content) {
      accepted.push({
        path: filePath,
        type: existing ? "update" : "create",
        description: proposal.description || "AI proposed change",
        diff: proposal.diff || "",
        originalContent: existing?.content || "",
        proposedContent: content
      });
    }
  }
  return { accepted, skipped };
};

// Architecture summary and tech discovery
export const analyzeProject = async (req, res) => {
  try {
    const project = await findProject(req, res);
    if (!project) return;

    const files = await ProjectFile.find({ projectId: project._id, isBinary: false }).lean();
    const { text } = buildContext(files, "architecture server routes models config main entry database auth api", { maxFiles: 12, perFile: 1500 });

    const parsed = await askJson({
      system: `You are a principal software architect. Describe only what the files show. Return JSON:
{"overview":"2-3 sentences","techStack":["..."],"endpoints":["GET /path"],"databaseModels":["Name (fields)"],"securityNotes":["..."],"potentialBugs":["..."]}
Use an empty array when the files do not show something.`,
      user: `Project "${project.name}"\nAll files: ${files.map((f) => f.path).slice(0, 200).join(", ")}\n\n${text}`
    });

    const list = (value) => (Array.isArray(value) ? value.map(String) : []);
    project.aiAnalysis = {
      overview: String(parsed.overview || ""),
      techStack: list(parsed.techStack),
      endpoints: list(parsed.endpoints),
      securityNotes: list(parsed.securityNotes),
      analyzedAt: new Date()
    };
    await project.save();

    return res.json({
      success: true,
      analysis: {
        ...project.toObject().aiAnalysis,
        databaseModels: list(parsed.databaseModels),
        potentialBugs: list(parsed.potentialBugs)
      }
    });
  } catch (error) {
    return sendError(res, error, "Failed to analyze project.");
  }
};

// Code quality check: rules on every file, then an AI review of as much code as fits
const askForReview = async (project, files) => {
  const ranked = rankFiles(files, "auth login password token route controller service api query payment upload middleware server");
  const ordered = [...ranked.map((r) => r.file), ...files.filter((f) => isReviewable(f) && !ranked.some((r) => r.file === f))];

  const shown = [];
  let used = 0;
  for (const file of ordered) {
    if (used > 18000) break;
    const lines = file.content.split("\n").slice(0, 90);
    const text = lines.map((line, i) => `${i + 1}| ${line}`).join("\n").slice(0, 3000);
    used += text.length;
    shown.push({ path: file.path, text });
  }
  if (shown.length === 0) return { issues: [], recommendations: [], fileCount: 0 };

  const parsed = await askJson({
    temperature: 0.1,
    max_tokens: 3000,
    system: `You are a senior code reviewer. Report real defects: bugs, security holes, race conditions, missing error handling, poor structure.
Rules:
- Only use these paths: ${shown.map((f) => f.path).join(", ")}
- Line numbers are shown before each "|". Cite the exact line.
- Files may be cut off. Never report missing code at the end of a file.
- Skip style nitpicks, console.log and TODO comments. They are checked separately.
- If the code is fine, return an empty "issues" array. Never invent problems.
Return JSON:
{"issues":[{"path":"","line":1,"title":"","description":"why it matters","severity":"low|medium|high|critical","type":"security|architecture|performance|cleanliness|documentation|testing","suggestedFix":""}],
"recommendations":[{"title":"","priority":"low|medium|high","category":"","description":""}]}`,
    user: shown.map((f) => `### ${f.path}\n${f.text}`).join("\n\n")
  });

  const paths = new Map(files.map((f) => [f.path, f]));
  const issues = (Array.isArray(parsed.issues) ? parsed.issues : [])
    .filter((issue) => issue?.title && paths.has(issue.path))
    .slice(0, 25)
    .map((issue) => ({
      path: issue.path,
      line: Math.min(Math.max(1, parseInt(issue.line, 10) || 1), paths.get(issue.path).content.split("\n").length),
      title: String(issue.title).slice(0, 200),
      description: String(issue.description || ""),
      severity: normalizeSeverity(issue.severity),
      type: normalizeType(issue.type),
      suggestedFix: String(issue.suggestedFix || ""),
      source: "ai"
    }));
  const recommendations = (Array.isArray(parsed.recommendations) ? parsed.recommendations : [])
    .filter((rec) => rec?.title)
    .slice(0, 6)
    .map((rec, i) => ({
      id: `rec-${i + 1}`,
      title: String(rec.title),
      priority: normalizeSeverity(rec.priority),
      category: String(rec.category || ""),
      description: String(rec.description || "")
    }));
  return { issues, recommendations, fileCount: shown.length };
};

export const runComprehensiveCodeReview = async (req, res) => {
  try {
    const project = await findProject(req, res);
    if (!project) return;

    const files = await ProjectFile.find({ projectId: project._id }).lean();
    if (files.length === 0) {
      return res.status(400).json({ error: "This project has no files yet. Sync it from VS Code first." });
    }

    const rules = runStaticAudit(files);
    let ai = { issues: [], recommendations: [], fileCount: 0 };
    let aiError = "";
    try {
      ai = await askForReview(project, files);
    } catch (error) {
      aiError = error.message;
    }

    // The AI sometimes repeats what a rule already found on the same line
    const ruleKeys = new Set(rules.issues.map((i) => `${i.path}:${i.line}:${normalizeType(i.type)}`));
    const issues = [...rules.issues, ...ai.issues.filter((i) => !ruleKeys.has(`${i.path}:${i.line}:${i.type}`))];

    project.healthScore = scoreFindings(issues, rules.reviewedCount);
    project.recommendations = ai.recommendations;
    project.audit = {
      scannedAt: new Date(),
      filesTotal: rules.totalCount,
      filesChecked: rules.reviewedCount,
      filesReadByAi: ai.fileCount,
      aiError
    };
    await project.save();

    // Each scan replaces the last one, so fixed problems disappear and nothing is listed twice
    await ProjectIssue.deleteMany({ projectId: project._id });
    await ProjectIssue.insertMany(issues.map((issue) => ({ ...issue, projectId: project._id })));
    const saved = await ProjectIssue.find({ projectId: project._id }).lean();

    return res.json({
      success: true,
      healthScore: project.healthScore,
      audit: project.audit,
      recommendations: project.recommendations,
      issues: saved
    });
  } catch (error) {
    return sendError(res, error, "The code quality check failed.");
  }
};

// What to work on next, based on open findings and tasks
export const getNextBestActionPlan = async (req, res) => {
  try {
    const project = await findProject(req, res);
    if (!project) return;

    const tasks = await ProjectTask.find({ projectId: project._id, status: { $ne: "done" } }).limit(10);
    const issues = await ProjectIssue.find({ projectId: project._id, status: "open" }).limit(15);

    const plan = await askJson({
      max_tokens: 1500,
      system: `You are a principal engineer. Pick the single most valuable next action from the data given. Return JSON:
{"topPriorityAction":"","reasoning":"","estimatedTime":"","difficulty":"Easy|Medium|Hard","suggestedSteps":[""],"upcomingMilestones":[""]}`,
      user: `Project "${project.name}" (${project.framework})
Open tasks: ${tasks.map((t) => t.title).join("; ") || "none"}
Open findings: ${issues.map((i) => `${i.severity} ${i.path}:${i.line} ${i.title}`).join("; ") || "none"}`
    });
    return res.json({ success: true, plan });
  } catch (error) {
    return sendError(res, error, "Failed to generate an action plan.");
  }
};

// Creates tasks from a requirement
export const generateProjectTasksFromAi = async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt?.trim()) return res.status(400).json({ error: "Describe what the tasks are for." });
    const project = await findProject(req, res);
    if (!project) return;

    const parsed = await askJson({
      max_tokens: 1500,
      system: `You are an engineering lead. Return JSON:
{"tasks":[{"title":"","description":"acceptance criteria","priority":"urgent|high|medium|low","tags":[""],"aiEstimate":"2 hours"}]}`,
      user: `Project "${project.name}" (${project.framework})\nRequirement: ${prompt.trim()}`
    });

    const priorities = ["urgent", "high", "medium", "low"];
    const tasks = (Array.isArray(parsed.tasks) ? parsed.tasks : [])
      .filter((t) => t?.title)
      .slice(0, 20)
      .map((t) => {
        const priority = String(t.priority || "").toLowerCase();
        return {
          projectId: project._id,
          title: String(t.title),
          description: String(t.description || ""),
          priority: priorities.includes(priority) ? priority : "medium",
          tags: Array.isArray(t.tags) ? t.tags.map(String) : [],
          aiEstimate: String(t.aiEstimate || ""),
          status: "todo"
        };
      });
    if (tasks.length === 0) throw new AiError("The AI did not return any tasks. Please try again.");

    return res.json({ success: true, tasks: await ProjectTask.insertMany(tasks) });
  } catch (error) {
    return sendError(res, error, "Failed to generate tasks.");
  }
};

// Creates a new file from a prompt
export const aiGenerateFile = async (req, res) => {
  try {
    const { prompt, targetPath = "" } = req.body;
    if (!prompt?.trim()) return res.status(400).json({ error: "Prompt is required." });
    const project = await findProject(req, res);
    if (!project) return;

    const files = await ProjectFile.find({ projectId: project._id, isBinary: false }).lean();
    const { text } = buildContext(files, prompt, { maxFiles: 4, budget: 8000 });

    const parsed = await askJson({
      max_tokens: 4000,
      system: `You are a senior engineer adding one file to "${project.name}" (${project.framework}, ${project.language}). Match the conventions in the code shown.
Return JSON: {"filePath":"path/from/root.ext","code":"complete file, no markdown fences","explanation":""}
Write complete code. Never use placeholder comments.`,
      user: `Existing files: ${files.map((f) => f.path).slice(0, 150).join(", ")}\n\n${text}\n\n${targetPath ? `Target path: ${targetPath}\n` : ""}Request: ${prompt}`
    });

    const finalPath = toSafeRelativePath(targetPath || parsed.filePath);
    const content = sanitizeCodeContent(parsed.code);
    if (!finalPath || !content) throw new AiError("The AI did not return a usable file. Please try again.");
    if (files.some((f) => f.path === finalPath)) {
      return res.status(409).json({ error: `${finalPath} already exists. Ask for an edit instead.` });
    }

    const ext = path.extname(finalPath);
    const file = await ProjectFile.create({
      projectId: project._id,
      path: finalPath,
      name: path.basename(finalPath),
      extension: ext,
      language: getLanguageFromExt(ext),
      size: Buffer.byteLength(content),
      hash: hashContent(content),
      content
    });
    await Project.updateOne({ _id: project._id }, { $inc: { "stats.totalFiles": 1 } });
    const explanation = parsed.explanation || `AI generated file: ${finalPath}`;
    await queueChange({ projectId: project._id, path: finalPath, type: "create", description: explanation, proposedContent: content });

    return res.json({ success: true, file, explanation });
  } catch (error) {
    return sendError(res, error, "Failed to generate file.");
  }
};

// Proposes an edit to one file. Nothing changes until it is approved.
export const aiEditFile = async (req, res) => {
  try {
    const { fileId, prompt } = req.body;
    if (!fileId || !prompt?.trim()) return res.status(400).json({ error: "fileId and prompt are required." });
    const project = await findProject(req, res);
    if (!project) return;

    const file = await ProjectFile.findOne({ _id: fileId, projectId: project._id });
    if (!file) return res.status(404).json({ error: "File not found." });
    if (file.isSensitive || file.isBinary) return res.status(400).json({ error: "This file is protected and cannot be edited by AI." });
    if (file.content.length > MAX_EDIT_CHARS) {
      return res.status(413).json({ error: `${file.name} is too long for the AI to rewrite safely. Split it, or ask about a part of it in chat.` });
    }

    const parsed = await askJson({
      max_tokens: outputTokensFor(file.content.length),
      system: `You are a senior engineer. Return JSON: {"code":"complete updated file, no markdown fences","explanation":"","diffSummary":""}
Keep everything the instruction does not mention. Never use placeholder comments.`,
      user: `File: ${file.path}\n\n${file.content}\n\nInstruction: ${prompt}`
    });

    const updated = sanitizeCodeContent(parsed.code);
    if (!updated) throw new AiError("The AI did not return a complete file, so nothing was changed. Please try again.");
    const explanation = parsed.explanation || `AI edit: ${file.path}`;
    const change = await queueChange({
      projectId: project._id,
      path: file.path,
      type: "update",
      description: explanation,
      originalContent: file.content,
      proposedContent: updated,
      diff: parsed.diffSummary || ""
    });
    return res.json({ success: true, file, change, explanation, diffSummary: parsed.diffSummary || "" });
  } catch (error) {
    return sendError(res, error, "Failed to edit file.");
  }
};

// Chat grounded in the project's own files
export const chatWithProject = async (req, res) => {
  try {
    const raw = req.body.prompt;
    const payload = raw && typeof raw === "object" ? raw : req.body;
    const prompt = (typeof raw === "string" ? raw : payload.message || payload.prompt || payload.content || "").trim();
    const activePath = req.body.selectedFilePath || payload.activeFilePath || "";
    const history = Array.isArray(payload.history) ? payload.history : [];
    if (!prompt) return res.status(400).json({ error: "Prompt is required." });

    const project = await findProject(req, res);
    if (!project) return;

    const files = await ProjectFile.find({ projectId: project._id, isBinary: false }).lean();
    const active = files.find((f) => f.path === activePath && !f.isSensitive);
    const activeContent = active ? (typeof payload.activeFileContent === "string" ? payload.activeFileContent : active.content) : "";
    const activeText = activeContent.length > 8000 ? `${activeContent.slice(0, 8000)}\n[cut off here]` : activeContent;

    // The previous question gives short follow-ups ("and where is that used?") something to search with
    const lastQuestion = [...history].reverse().find((m) => m?.role === "user")?.content || "";
    const { text, sources } = buildContext(files, `${prompt} ${prompt.length < 60 ? lastQuestion : ""}`, {
      budget: active ? 9000 : 14000,
      exclude: active ? [active.path] : []
    });

    const content = await askText({
      max_tokens: 2500,
      messages: [
        {
          role: "system",
          content: `You are Aethria, a senior engineer working inside "${project.name}" (${project.framework}, ${project.language}).
Answer from the code below. Cite files as \`path:line\`. If the code shown is not enough to be sure, say which file you would need.
When you write code, give complete working code in fenced blocks with the language. Be direct, with no filler and no emojis.

All files: ${files.map((f) => f.path).slice(0, 250).join(", ")}
${active ? `\nOpen file ${active.path}:\n${activeText}\n` : ""}
Related code:
${text || "(nothing matched the question)"}`
        },
        ...history
          .filter((m) => ["user", "assistant"].includes(m?.role) && typeof m.content === "string")
          .slice(-6)
          .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) })),
        { role: "user", content: prompt }
      ]
    });

    return res.json({
      success: true,
      message: { role: "assistant", content },
      sources: [...(active ? [{ path: active.path, start: 1, end: activeText.split("\n").length }] : []), ...sources]
    });
  } catch (error) {
    return sendError(res, error, "Failed to answer.");
  }
};

// Plans a change across files and queues it as diffs for review
export const proposeAiCodePlan = async (req, res) => {
  try {
    const { prompt, targetFilePath } = req.body;
    if (!prompt?.trim()) return res.status(400).json({ error: "Instruction prompt is required." });
    const project = await findProject(req, res);
    if (!project) return;

    const files = await ProjectFile.find({ projectId: project._id }).lean();
    const target = files.find((f) => f.path === targetFilePath);
    if (target && (target.isSensitive || target.isBinary)) {
      return res.status(400).json({ error: "This file is protected and cannot be edited by AI." });
    }
    if (target && target.content.length > MAX_EDIT_CHARS) {
      return res.status(413).json({ error: `${target.name} is too long for the AI to rewrite safely. Split it, or ask about a part of it in chat.` });
    }

    // Only whole files go in, because the AI must return whole files
    const shown = target ? [target] : [];
    let used = target?.content.length || 0;
    for (const { file } of rankFiles(files, prompt)) {
      if (shown.length >= 6) break;
      if (file === target || used + file.content.length > MAX_EDIT_CHARS) continue;
      shown.push(file);
      used += file.content.length;
    }

    const parsed = await askJson({
      max_tokens: outputTokensFor(used),
      system: `You are a senior engineer planning a change in "${project.name}" (${project.framework}). Return JSON:
{"planTitle":"","planSteps":[""],"summary":"","proposals":[{"path":"","type":"update|create","description":"what and why","diff":"one line summary","proposedContent":"complete file, no markdown fences"}]}
Rules:
- You may update only the files shown in full below, or create new files.
- proposedContent is the complete file. Keep all code the instruction does not mention. Never use placeholder comments.
- Change as few files as possible.`,
      user: `All files: ${files.map((f) => f.path).slice(0, 250).join(", ")}\n\n${shown.map((f) => `### ${f.path}\n${f.content}`).join("\n\n")}\n\nInstruction: ${prompt}`
    });

    const { accepted, skipped } = checkProposals(parsed.proposals, files, new Set(shown.map((f) => f.path)));
    if (accepted.length === 0) {
      throw new AiError(
        skipped.length
          ? `No safe change could be made. ${skipped.map((s) => `${s.path}: ${s.reason}`).join(". ")}.`
          : "The AI did not propose any change. Try describing it in more detail."
      );
    }

    const changes = [];
    for (const proposal of accepted) changes.push(await queueChange({ projectId: project._id, ...proposal }));

    return res.json({
      success: true,
      planTitle: parsed.planTitle || "Proposed change",
      planSteps: Array.isArray(parsed.planSteps) ? parsed.planSteps.map(String) : [],
      summary: parsed.summary || "",
      changes,
      skipped
    });
  } catch (error) {
    return sendError(res, error, "Failed to plan the change.");
  }
};

// Architecture map built from the project's real files
export const generateArchitectureFromRepo = async (req, res) => {
  try {
    const project = await findProject(req, res);
    if (!project) return;

    const files = await ProjectFile.find({ projectId: project._id, isBinary: false }).lean();
    if (files.length === 0) {
      return res.status(400).json({ error: "This project has no files yet. Sync it from VS Code first." });
    }
    const { text } = buildContext(files, "server routes router api controller model schema database connect queue cache fetch axios socket auth middleware main", {
      maxFiles: 12,
      perFile: 1200
    });

    const parsed = await askJson({
      max_tokens: 3000,
      system: `You are a software architect. Draw the architecture of this repository from its real files.
Rules:
- Only include components the files show. Never add a gateway, cache, queue or cluster that is not in the code.
- 4 to 12 nodes. Name nodes after real modules. Put the main file path in "subtitle".
- Every edge connects two node ids and has a short label.
Node types: circleNode (user or client), archNode (service or module), decisionNode (branch), queueNode (queue or stream), dbNode (database).
technology: react, nextjs, nodejs, python, go, postgres, mongodb, redis, kafka, docker, kubernetes, aws, nginx, graphql, generic.
Return JSON:
{"title":"","keyIdea":"one sentence","nodes":[{"id":"n1","type":"archNode","step":1,"label":"","subtitle":"","techBadge":"","technology":"nodejs"}],"edges":[{"source":"n1","target":"n2","label":""}]}`,
      user: `Project "${project.name}"\nFiles: ${files.map((f) => f.path).slice(0, 300).join(", ")}\n\n${text}`
    });

    const architecture = normalizeDiagram(parsed);
    if (architecture.nodes.length === 0) throw new AiError("The AI did not return a usable map. Please try again.");
    return res.json({ success: true, architecture });
  } catch (error) {
    return sendError(res, error, "Failed to generate the architecture map.");
  }
};

// ========================================================
// AI INTELLIGENT VOICE CANVAS WORKSPACE SCANNER & PLANNER
// ========================================================
export const planVoiceCanvasSync = async (req, res) => {
  try {
    const { id } = req.params;
    const { canvasHtml, customInstruction = "" } = req.body;

    if (!canvasHtml || !canvasHtml.trim()) {
      return res.status(400).json({ error: "canvasHtml is required." });
    }

    const project = await Project.findOne({ _id: id, userId: req.user._id });
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    // 1. Full scan of workspace files from MongoDB
    const allFiles = await ProjectFile.find({ projectId: id, isBinary: false }).lean();
    const filePaths = allFiles.map((f) => f.path);

    // 2. Identify workspace framework & signature dependencies
    const packageJsonFile = allFiles.find((f) => f.path === "package.json" || f.path.endsWith("/package.json"));
    let packageJson = {};
    if (packageJsonFile && packageJsonFile.content) {
      try {
        packageJson = JSON.parse(packageJsonFile.content);
      } catch (e) {}
    }

    const allDeps = {
      ...(packageJson.dependencies || {}),
      ...(packageJson.devDependencies || {})
    };

    // Framework Detection
    const isNext =
      Boolean(allDeps.next) ||
      filePaths.some((p) => p.startsWith("pages/") || p.startsWith("app/") || p.startsWith("src/app"));

    const isReact =
      !isNext &&
      (Boolean(allDeps.react) ||
        filePaths.some((p) => /\.(jsx|tsx)$/.test(p)) ||
        (project.framework && project.framework.toLowerCase().includes("react")));

    const isEmpty = allFiles.length === 0;
    const isVanilla = !isNext && !isReact && !isEmpty;

    // Styling System Detection
    const hasTailwind =
      Boolean(allDeps.tailwindcss) ||
      Boolean(allDeps["@tailwindcss/vite"]) ||
      Boolean(allDeps["@tailwindcss/postcss"]) ||
      filePaths.some((p) => /tailwind\.config\.(js|cjs|ts|mjs)$/i.test(p)) ||
      allFiles.some(
        (f) =>
          f.content &&
          (f.content.includes("@tailwind") ||
            f.content.includes('@import "tailwindcss"') ||
            f.content.includes("@import 'tailwindcss'"))
      );

    const hasCssModules = filePaths.some((p) => /\.module\.(css|scss)$/i.test(p));
    const hasScss = Boolean(allDeps.sass) || filePaths.some((p) => /\.scss$/i.test(p));

    let stylingSystem = "Vanilla CSS";
    if (hasTailwind) {
      stylingSystem = "Tailwind CSS";
    } else if (hasCssModules) {
      stylingSystem = "CSS Modules";
    } else if (hasScss) {
      stylingSystem = "SCSS / SASS";
    }

    // Routing Detection
    const hasReactRouter =
      Boolean(allDeps["react-router-dom"]) ||
      Boolean(allDeps["react-router"]) ||
      allFiles.some(
        (f) =>
          f.content &&
          (f.content.includes("react-router-dom") ||
            f.content.includes("<BrowserRouter") ||
            f.content.includes("<Routes>"))
      );

    // Component Discovery & Inventory
    const existingNavbarFile = allFiles.find(
      (f) =>
        /components\/.*(navbar|header|navigation|topnav)\.(jsx|tsx|js|vue)$/i.test(f.path) ||
        /layouts\/.*(navbar|header)\.(jsx|tsx|js)$/i.test(f.path)
    );

    const existingSidebarFile = allFiles.find((f) =>
      /components\/.*(sidebar|drawer|aside)\.(jsx|tsx|js)$/i.test(f.path)
    );

    const existingFooterFile = allFiles.find((f) =>
      /components\/.*(footer)\.(jsx|tsx|js)$/i.test(f.path)
    );

    const existingLayoutFile = allFiles.find((f) =>
      /(layouts\/.*layout|components\/.*layout)\.(jsx|tsx|js)$/i.test(f.path)
    );

    const appFile = allFiles.find((f) =>
      ["src/App.jsx", "src/App.tsx", "src/App.js", "App.jsx", "App.tsx", "App.js"].includes(f.path)
    );

    const mainCssFile = allFiles.find((f) =>
      ["src/index.css", "src/App.css", "src/main.css", "style.css", "styles.css", "css/style.css"].includes(f.path)
    );

    const indexHtmlFile = allFiles.find((f) =>
      ["index.html", "public/index.html", "src/index.html"].includes(f.path)
    );

    const mainJsFile = allFiles.find((f) =>
      ["script.js", "main.js", "src/main.js", "js/script.js", "js/main.js"].includes(f.path)
    );

    const componentsDetected = [];
    if (existingNavbarFile) {
      componentsDetected.push({
        name: "Navbar / Header",
        path: existingNavbarFile.path,
        action: "update",
        note: "Existing navigation component located; will update UI while preserving routes, props, and active links"
      });
    }
    if (existingSidebarFile) {
      componentsDetected.push({
        name: "Sidebar",
        path: existingSidebarFile.path,
        action: "preserve",
        note: "Existing sidebar located; keeping intact"
      });
    }
    if (existingFooterFile) {
      componentsDetected.push({
        name: "Footer",
        path: existingFooterFile.path,
        action: "preserve",
        note: "Existing footer located"
      });
    }
    if (existingLayoutFile) {
      componentsDetected.push({
        name: "Layout Shell",
        path: existingLayoutFile.path,
        action: "integrate",
        note: "Existing layout shell located"
      });
    }
    if (isVanilla && indexHtmlFile) {
      const hasNavInHtml = /<(nav|header)[\s>]/i.test(indexHtmlFile.content || "");
      if (hasNavInHtml) {
        componentsDetected.push({
          name: "HTML Navbar / Header",
          path: indexHtmlFile.path,
          action: "update",
          note: "Existing <nav>/<header> found in HTML; updating in-place without replacing full page"
        });
      }
    }

    // Files the AI may rewrite are shown in full. Longer ones are read-only excerpts.
    const fullySeen = new Set();
    const showFile = (file) => {
      if (file.content.length <= 7000) {
        fullySeen.add(file.path);
        return file.content;
      }
      return `${file.content.slice(0, 3000)}\n[CUT OFF. DO NOT UPDATE THIS FILE, create a new component instead]`;
    };

    // Construct rich workspace context for Groq
    let contextDescription = `PROJECT NAME: ${project.name}
DETECTED FRAMEWORK: ${
      isNext
        ? "Next.js"
        : isReact
        ? "React (Vite/CRA)"
        : isVanilla
        ? "Vanilla HTML/CSS/JavaScript"
        : "Empty Workspace"
    }
DETECTED STYLING SYSTEM: ${stylingSystem}
HAS REACT ROUTER: ${hasReactRouter ? "Yes" : "No"}
EXISTING REPO FILES (${filePaths.length}):
${filePaths.slice(0, 50).join("\n")}`;

    if (packageJsonFile && packageJsonFile.content) {
      contextDescription += `\n\nPACKAGE.JSON DEPENDENCIES:\n${JSON.stringify(allDeps, null, 2)}`;
    }

    if (existingNavbarFile && existingNavbarFile.content) {
      contextDescription += `\n\nEXISTING NAVBAR COMPONENT (${existingNavbarFile.path}) - UPDATE THIS IN-PLACE TO PRESERVE FUNCTIONALITY:\n\`\`\`${
        existingNavbarFile.language || "javascript"
      }\n${showFile(existingNavbarFile)}\n\`\`\``;
    }

    if (appFile && appFile.content) {
      contextDescription += `\n\nEXISTING APP ENTRY (${appFile.path}):\n\`\`\`javascript\n${showFile(appFile)}\n\`\`\``;
    }

    if (mainCssFile && mainCssFile.content) {
      contextDescription += `\n\nEXISTING STYLESHEET (${mainCssFile.path}):\n\`\`\`css\n${showFile(mainCssFile)}\n\`\`\``;
    }

    if (isVanilla && indexHtmlFile && indexHtmlFile.content) {
      contextDescription += `\n\nEXISTING INDEX.HTML:\n\`\`\`html\n${showFile(indexHtmlFile)}\n\`\`\``;
    }

    const systemPrompt = `You are Aethria's Principal Software Architect & Senior Code Integrator.
The user crafted an interface using Aethria Voice Studio.
Your mission: Intelligently inspect the user's project, understand its stack and conventions, and seamlessly integrate the new UI directly into their codebase without blind overwriting.

CORE ARCHITECTURAL PRINCIPLE:
"Aethria adapts to the user's project, NOT the project to Aethria."

CASE 1: VANILLA HTML, CSS, AND JAVASCRIPT PROJECTS:
- Strictly DO NOT introduce React, JSX, or Tailwind CSS if the project is vanilla HTML/CSS/JS.
- If the project already contains a navbar/header in HTML (e.g. in index.html):
  * UPDATE the existing <header> or <nav> section in index.html. DO NOT replace the entire page, do not erase existing <head>, scripts, footer, or body content.
  * Append or update the corresponding styles in the existing CSS file (e.g. style.css or styles.css) using clean modern CSS (Flexbox, CSS variables, transitions).
  * Only add or update script.js if the UI requires interactivity (like a mobile hamburger menu toggle).
- If the project folder is completely empty:
  * Create index.html (semantic HTML5, linking style.css), style.css (modern responsive CSS), and script.js (if interactivity is needed).

CASE 2: REACT PROJECTS:
- Inspect existing components, layouts, pages, styles, and routing.
- IF A NAVBAR / COMPONENT ALREADY EXISTS (e.g. in ${existingNavbarFile?.path || "src/components/Navbar.jsx"}):
  * UPDATE THAT COMPONENT IN-PLACE!
  * Do NOT create a duplicate component file.
  * Preserve its existing props, exported name, existing navigation routes/links, and functionality while upgrading the UI to match the user's voice instructions.
- IF A FRESH REACT SETUP WITH NO EXISTING COMPONENTS:
  * Create a clean, modular architecture:
    src/components/Navbar.jsx
    src/layouts/MainLayout.jsx (if multi-page layout is appropriate)
    src/pages/Home.jsx
    src/App.jsx (integrating the components cleanly)
    src/index.css
- STYLING SYSTEM CONVENTIONS:
  * If Tailwind CSS is detected (${hasTailwind ? "YES, Tailwind is detected" : "NO Tailwind detected"}):
    Use Tailwind CSS classes matching project conventions.
  * If the project uses Vanilla CSS / CSS Modules (${stylingSystem}):
    Do NOT introduce Tailwind classes! Write clean, appropriate CSS in the project's styling format.
- ROUTING INTEGRATION:
  * If React Router is configured (${hasReactRouter ? "YES, React Router is configured" : "NO"}):
    Use <Link to="..."> for navigation. Integrate with existing <Routes> and <Route> in App.jsx or MainLayout without breaking existing routes!

INTEGRATION PLANNING & OUTPUT SPECIFICATION:
Return RAW JSON only with this schema:
{
  "workspaceType": "${isNext ? "next" : isReact ? "react" : isVanilla ? "vanilla" : "empty"}",
  "stylingSystem": "${stylingSystem}",
  "summary": "1-2 sentence overview of how the voice creation was adapted into the project",
  "integrationPlan": [
    "Step 1...",
    "Step 2...",
    "Step 3..."
  ],
  "proposals": [
    {
      "path": "exact/relative/file/path.ext",
      "type": "create" | "update",
      "description": "Clear explanation of what was changed/created and why",
      "diff": "+ Added ...\\n- Modified ...",
      "proposedContent": "COMPLETE drop-in code for the file without markdown code fences or backticks"
    }
  ],
  "dependenciesRequired": []
}`;

    const userPrompt = `WORKSPACE CONTEXT:\n${contextDescription}\n\nVOICE CANVAS HTML TO INTEGRATE:\n\`\`\`html\n${canvasHtml}\n\`\`\`${
      customInstruction ? `\n\nUSER INSTRUCTION:\n${customInstruction}` : ""
    }`;

    const { completion, model: usedModel } = await executeGroqChatWithFallback({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      model: "openai/gpt-oss-120b",
      fallbackModel: "openai/gpt-oss-20b",
      response_format: { type: "json_object" },
      temperature: 0.2,
      max_tokens: 6000
    });

    if (completion.choices[0]?.finish_reason === "length") {
      throw new AiError("The AI answer was cut off, so nothing was changed. Try a smaller component.");
    }

    let raw = completion.choices[0]?.message?.content || "{}";
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) raw = match[0];
    let parsed = JSON.parse(raw);

    if (!parsed || !Array.isArray(parsed.proposals) || parsed.proposals.length === 0) {
      throw new Error("AI planner returned empty file proposals.");
    }

    const { accepted: enrichedProposals, skipped } = checkProposals(parsed.proposals, allFiles, fullySeen);
    if (enrichedProposals.length === 0) {
      throw new AiError(
        skipped.length
          ? `No file could be changed safely. ${skipped.map((s) => `${s.path}: ${s.reason}`).join(". ")}.`
          : "The AI planner returned no usable file changes. Please try again."
      );
    }

    return res.json({
      success: true,
      scan: {
        workspaceType: parsed.workspaceType || (isReact ? "react" : isVanilla ? "vanilla" : "empty"),
        framework: isNext
          ? "Next.js"
          : isReact
          ? "React (Vite / CRA)"
          : isVanilla
          ? "Vanilla HTML, CSS & JavaScript"
          : "Empty Workspace",
        stylingSystem: parsed.stylingSystem || stylingSystem,
        componentsDetected,
        hasRouter: hasReactRouter,
        totalFiles: filePaths.length
      },
      summary: parsed.summary || `Intelligently planned integration across ${enrichedProposals.length} files.`,
      integrationPlan: parsed.integrationPlan || [],
      proposals: enrichedProposals,
      skipped,
      dependenciesRequired: parsed.dependenciesRequired || [],
      validationChecks: [
        {
          label: "No code dropped",
          passed: skipped.length === 0,
          details: skipped.length
            ? `Left out: ${skipped.map((s) => s.path).join(", ")} (too long to rewrite safely)`
            : "Every updated file was read in full first"
        },
        {
          label: "Matches your stack",
          passed: isReact || isNext || !enrichedProposals.some((p) => /\.(jsx|tsx)$/.test(p.path)),
          details: `${isNext ? "Next.js" : isReact ? "React" : "HTML, CSS and JavaScript"} with ${stylingSystem}`
        }
      ],
      model: usedModel
    });
  } catch (error) {
    return sendError(res, error, "Failed to plan the integration. Please try again.");
  }
};

// ========================================================
// AI COMMIT VOICE CANVAS WORKSPACE DIFFS FOR VS CODE
// ========================================================
export const applyVoiceCanvasSync = async (req, res) => {
  try {
    const { id } = req.params;
    const { proposals, summary, workspaceType } = req.body;

    if (!proposals || !Array.isArray(proposals) || proposals.length === 0) {
      return res.status(400).json({ error: "proposals array is required." });
    }

    const project = await Project.findOne({ _id: id, userId: req.user._id });
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    const allFiles = await ProjectFile.find({ projectId: id }).lean();

    const byPath = new Map(allFiles.map((f) => [f.path, f]));
    const createdChanges = [];
    for (const prop of proposals) {
      const filePath = toSafeRelativePath(prop.path);
      const content = sanitizeCodeContent(prop.proposedContent || "");
      if (!filePath || !content) continue;
      const existing = byPath.get(filePath);
      if (existing?.isSensitive || existing?.isBinary) continue;
      createdChanges.push(
        await queueChange({
          projectId: id,
          path: filePath,
          type: existing ? "update" : "create",
          description: prop.description || summary || "Voice Studio change",
          originalContent: existing?.content || "",
          proposedContent: content,
          diff: prop.diff || ""
        })
      );
    }
    if (createdChanges.length === 0) return res.status(400).json({ error: "None of the proposals had a valid path and content." });

    return res.json({
      success: true,
      workspaceType: workspaceType || "react",
      summary: summary || `Committed ${createdChanges.length} proposals for VS Code synchronization.`,
      count: createdChanges.length,
      changes: createdChanges
    });
  } catch (error) {
    console.error("Apply Voice Canvas Sync Error:", error);
    return res.status(500).json({ error: error.message || "Failed to apply voice canvas proposals." });
  }
};

// Backward-compatible unified endpoint
export const syncVoiceCanvasToWorkspace = async (req, res) => {
  const { action } = req.body;
  if (action === "plan") {
    return planVoiceCanvasSync(req, res);
  }
  if (action === "apply") {
    return applyVoiceCanvasSync(req, res);
  }

  // Legacy single-shot path: plan then automatically commit
  try {
    const planReq = { ...req, body: req.body };
    let planData = null;
    const mockRes = {
      status: (code) => ({
        json: (data) => {
          if (code >= 400) throw new Error(data.error || "Plan failed");
          planData = data;
        }
      }),
      json: (data) => {
        planData = data;
      }
    };

    await planVoiceCanvasSync(planReq, mockRes);

    if (!planData || !planData.proposals) {
      throw new Error("Failed to produce integration plan.");
    }

    const applyReq = {
      ...req,
      body: {
        proposals: planData.proposals,
        summary: planData.summary,
        workspaceType: planData.scan?.workspaceType
      }
    };

    return applyVoiceCanvasSync(applyReq, res);
  } catch (err) {
    console.error("Unified syncVoiceCanvasToWorkspace error:", err);
    return res.status(500).json({ error: err.message || "Voice canvas sync failed." });
  }
};

