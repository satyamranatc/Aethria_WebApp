import mongoose from "mongoose";
import path from "path";
import Project from "../models/Project.js";
import ProjectFile from "../models/ProjectFile.js";
import ProjectChange from "../models/ProjectChange.js";
import ProjectTask from "../models/ProjectTask.js";
import ProjectIssue from "../models/ProjectIssue.js";
import { hashContent, queueChange, toSafeRelativePath } from "../utils/projectChanges.js";

// Helper to verify user ownership of a project
export const getOwnedProject = async (projectId, userId) => {
  if (!mongoose.Types.ObjectId.isValid(projectId)) return null;
  return await Project.findOne({ _id: projectId, userId });
};

// Helper to detect language from extension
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

// List all projects with optimized aggregation (O(1) roundtrips)
export const getUserProjects = async (req, res) => {
  try {
    const userId = req.user._id;
    const { status, projectType, sort = "updated" } = req.query;

    const query = { userId };
    if (status && status !== "all") query.status = status;
    if (projectType && projectType !== "all") query.projectType = projectType;

    let sortOption = { updatedAt: -1 };
    if (sort === "health") sortOption = { "healthScore.overall": -1 };
    else if (sort === "name") sortOption = { name: 1 };

    const projects = await Project.find(query).sort(sortOption).lean();

    if (projects.length === 0) {
      return res.json({ success: true, projects: [] });
    }

    const projectIds = projects.map((p) => p._id);

    // Parallel aggregate count query avoiding N+1 loops
    const [openIssues, pendingChanges, totalTasksAgg, doneTasksAgg, totalFilesAgg] = await Promise.all([
      ProjectIssue.aggregate([
        { $match: { projectId: { $in: projectIds }, status: "open" } },
        { $group: { _id: "$projectId", count: { $sum: 1 } } }
      ]),
      ProjectChange.aggregate([
        { $match: { projectId: { $in: projectIds }, status: "pending" } },
        { $group: { _id: "$projectId", count: { $sum: 1 } } }
      ]),
      ProjectTask.aggregate([
        { $match: { projectId: { $in: projectIds } } },
        { $group: { _id: "$projectId", count: { $sum: 1 } } }
      ]),
      ProjectTask.aggregate([
        { $match: { projectId: { $in: projectIds }, status: { $in: ["done", "completed"] } } },
        { $group: { _id: "$projectId", count: { $sum: 1 } } }
      ]),
      ProjectFile.aggregate([
        { $match: { projectId: { $in: projectIds } } },
        { $group: { _id: "$projectId", count: { $sum: 1 } } }
      ])
    ]);

    const issueCountMap = new Map(openIssues.map((i) => [i._id.toString(), i.count]));
    const pendingChangeMap = new Map(pendingChanges.map((c) => [c._id.toString(), c.count]));
    const totalTaskMap = new Map(totalTasksAgg.map((t) => [t._id.toString(), t.count]));
    const doneTaskMap = new Map(doneTasksAgg.map((t) => [t._id.toString(), t.count]));
    const fileCountMap = new Map(totalFilesAgg.map((f) => [f._id.toString(), f.count]));

    const projectsWithCounts = projects.map((p) => {
      const pid = p._id.toString();
      const totalTasks = totalTaskMap.get(pid) || 0;
      const doneTasks = doneTaskMap.get(pid) || 0;
      const fileCount = fileCountMap.get(pid) || p.stats?.totalFiles || 0;
      const openIssueCount = issueCountMap.get(pid) || 0;

      return {
        ...p,
        openIssueCount,
        pendingChangeCount: pendingChangeMap.get(pid) || 0,
        openTaskCount: Math.max(0, totalTasks - doneTasks),
        totalTaskCount: totalTasks,
        completedTaskCount: doneTasks,
        totalFiles: fileCount
      };
    });

    return res.json({ success: true, projects: projectsWithCounts });
  } catch (error) {
    console.error("Get User Projects Error:", error);
    return res.status(500).json({ error: error.message || "Failed to fetch projects." });
  }
};

// Create a new project via 3-step wizard
export const createProject = async (req, res) => {
  try {
    const userId = req.user._id;
    const {
      name,
      description = "",
      projectType = "fullstack",
      technologies = [],
      framework = "React / Node",
      language = "typescript",
      projectSource = "empty",
      workspacePath = ""
    } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: "Project name is required." });
    }

    const project = new Project({
      userId,
      name: name.trim(),
      description: description.trim(),
      projectType,
      technologies,
      framework,
      language,
      workspacePath,
      status: "active"
    });

    await project.save();

    const readme = `# ${project.name}\n${project.description ? `\n${project.description}\n` : ""}`;
    await ProjectFile.create({
      projectId: project._id,
      path: "README.md",
      name: "README.md",
      extension: ".md",
      language: "markdown",
      size: Buffer.byteLength(readme),
      hash: hashContent(readme),
      content: readme
    });
    project.stats.totalFiles = 1;
    await project.save();

    return res.json({ success: true, project });
  } catch (error) {
    console.error("Create Project Error:", error);
    return res.status(500).json({ error: error.message || "Failed to create project." });
  }
};

// Get single project details
export const getProjectById = async (req, res) => {
  try {
    const { id } = req.params;
    const project = await getOwnedProject(id, req.user._id);

    if (!project) {
      return res.status(404).json({ error: "Project not found or not authorized." });
    }

    const [tasks, issues] = await Promise.all([
      ProjectTask.find({ projectId: id }).sort({ createdAt: -1 }).lean(),
      ProjectIssue.find({ projectId: id }).sort({ createdAt: -1 }).lean()
    ]);

    return res.json({ success: true, project, tasks, issues });
  } catch (error) {
    console.error("Get Project Details Error:", error);
    return res.status(500).json({ error: error.message || "Failed to fetch project." });
  }
};

// Update project settings, progress, or status
export const updateProject = async (req, res) => {
  try {
    const { id } = req.params;
    const editable = ["name", "description", "projectType", "technologies", "framework", "language", "status"];
    const updates = Object.fromEntries(Object.entries(req.body || {}).filter(([key]) => editable.includes(key)));

    const project = await Project.findOneAndUpdate(
      { _id: id, userId: req.user._id },
      { $set: updates },
      { returnDocument: "after", runValidators: true }
    );

    if (!project) {
      return res.status(404).json({ error: "Project not found or not authorized." });
    }

    return res.json({ success: true, project });
  } catch (error) {
    console.error("Update Project Error:", error);
    return res.status(500).json({ error: error.message || "Failed to update project." });
  }
};

// =========================================================================
// FILE & FOLDER CRUD OPERATIONS
// =========================================================================

// Get project file tree
export const getProjectFileTree = async (req, res) => {
  try {
    const { id } = req.params;
    const project = await getOwnedProject(id, req.user._id);
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    const files = await ProjectFile.find(
      { projectId: id },
      { path: 1, name: 1, extension: 1, language: 1, size: 1, hash: 1, updatedAt: 1, isBinary: 1, isSensitive: 1 }
    )
      .sort({ path: 1 })
      .lean();

    return res.json({ success: true, files });
  } catch (error) {
    console.error("Get Project File Tree Error:", error);
    return res.status(500).json({ error: error.message || "Failed to fetch file tree." });
  }
};

// Get single file full content
export const getProjectFileContent = async (req, res) => {
  try {
    const { id, fileId } = req.params;
    const project = await getOwnedProject(id, req.user._id);
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    const file = await ProjectFile.findOne({ _id: fileId, projectId: id }).lean();

    if (!file) {
      return res.status(404).json({ error: "File not found." });
    }

    return res.json({ success: true, file });
  } catch (error) {
    console.error("Get File Content Error:", error);
    return res.status(500).json({ error: error.message || "Failed to fetch file content." });
  }
};

// Create a new file or folder in the project
export const createProjectFile = async (req, res) => {
  try {
    const { id } = req.params;
    const project = await getOwnedProject(id, req.user._id);
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    const { filePath, content = "" } = req.body;

    if (!filePath || !filePath.trim()) {
      return res.status(400).json({ error: "File path is required." });
    }

    const cleanContent = String(content);
    const cleanPath = toSafeRelativePath(filePath);
    if (!cleanPath) return res.status(400).json({ error: "That path is not valid inside this project." });
    const ext = path.extname(cleanPath);
    const fileName = path.basename(cleanPath);
    const hash = hashContent(cleanContent);

    // Check if file already exists
    let file = await ProjectFile.findOne({ projectId: id, path: cleanPath });
    if (file) {
      return res.status(400).json({ error: "File already exists at this path." });
    }

    file = new ProjectFile({
      projectId: id,
      path: cleanPath,
      name: fileName,
      extension: ext,
      language: getLanguageFromExt(ext),
      size: Buffer.byteLength(cleanContent),
      hash,
      content: cleanContent
    });

    await file.save();

    // Increment file count
    await Project.findByIdAndUpdate(id, { $inc: { "stats.totalFiles": 1 } });

    await queueChange({
      projectId: id,
      path: cleanPath,
      type: "create",
      description: `Created new file: ${cleanPath}`,
      proposedContent: cleanContent
    });

    return res.json({ success: true, file });
  } catch (error) {
    console.error("Create File Error:", error);
    return res.status(500).json({ error: error.message || "Failed to create file." });
  }
};

// Update file content (Live code editor save)
export const updateProjectFileContent = async (req, res) => {
  try {
    const { id, fileId } = req.params;
    const project = await getOwnedProject(id, req.user._id);
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    const { content = "" } = req.body;

    const file = await ProjectFile.findOne({ _id: fileId, projectId: id });
    if (!file) {
      return res.status(404).json({ error: "File not found." });
    }

    if (file.isSensitive || file.isBinary) {
      return res.status(400).json({ error: "Protected and binary files can only be edited in VS Code." });
    }

    // Saved exactly as typed
    const cleanContent = String(content);
    const originalContent = file.content;
    if (cleanContent === originalContent) return res.json({ success: true, file });
    const hash = hashContent(cleanContent);

    file.content = cleanContent;
    file.size = Buffer.byteLength(cleanContent);
    file.hash = hash;
    await file.save();

    await queueChange({
      projectId: id,
      path: file.path,
      type: "update",
      description: `Updated code in: ${file.path}`,
      originalContent,
      proposedContent: cleanContent
    });

    return res.json({ success: true, file });
  } catch (error) {
    console.error("Update File Content Error:", error);
    return res.status(500).json({ error: error.message || "Failed to update code." });
  }
};

// Delete a file
export const deleteProjectFile = async (req, res) => {
  try {
    const { id, fileId } = req.params;
    const project = await getOwnedProject(id, req.user._id);
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    const file = await ProjectFile.findOne({ _id: fileId, projectId: id });
    if (!file) {
      return res.status(404).json({ error: "File not found." });
    }
    // The cloud never had the real values, so a deleted secret could not be restored
    if (file.isSensitive) return res.status(400).json({ error: "Protected files can only be deleted in VS Code." });
    await file.deleteOne();

    await Project.findByIdAndUpdate(id, { $inc: { "stats.totalFiles": -1 } });

    await queueChange({
      projectId: id,
      path: file.path,
      type: "delete",
      description: `Deleted file: ${file.path}`,
      originalContent: file.content
    });

    return res.json({ success: true, message: "File deleted successfully." });
  } catch (error) {
    console.error("Delete File Error:", error);
    return res.status(500).json({ error: error.message || "Failed to delete file." });
  }
};

// Rename a file
export const renameProjectFile = async (req, res) => {
  try {
    const { id, fileId } = req.params;
    const project = await getOwnedProject(id, req.user._id);
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    const { newPath } = req.body;

    if (!newPath || !newPath.trim()) {
      return res.status(400).json({ error: "New path is required." });
    }

    const cleanPath = toSafeRelativePath(newPath);
    if (!cleanPath) return res.status(400).json({ error: "That path is not valid inside this project." });
    if (await ProjectFile.exists({ projectId: id, path: cleanPath })) {
      return res.status(400).json({ error: "File already exists at this path." });
    }
    const ext = path.extname(cleanPath);
    const fileName = path.basename(cleanPath);

    const file = await ProjectFile.findOne({ _id: fileId, projectId: id });
    if (!file) return res.status(404).json({ error: "File not found." });
    // The cloud copy is only a placeholder. Renaming would write it over the real contents.
    if (file.isSensitive || file.isBinary) {
      return res.status(400).json({ error: "Protected and binary files can only be renamed in VS Code." });
    }

    const oldPath = file.path;
    file.path = cleanPath;
    file.name = fileName;
    file.extension = ext;
    file.language = getLanguageFromExt(ext);
    await file.save();

    // VS Code sees a rename as "create the new file, then delete the old one"
    const description = `Renamed ${oldPath} to ${cleanPath}`;
    await queueChange({ projectId: id, path: cleanPath, type: "create", description, proposedContent: file.content });
    await queueChange({ projectId: id, path: oldPath, type: "delete", description, originalContent: file.content });

    return res.json({ success: true, file });
  } catch (error) {
    console.error("Rename File Error:", error);
    return res.status(500).json({ error: error.message || "Failed to rename file." });
  }
};

/**
 * Paths where the cloud copy holds a web edit that VS Code has not written to disk yet.
 * A sync must leave these alone, otherwise the old local file wipes the edit.
 * Changes that already match the disk are marked as applied.
 */
async function findPathsAheadOnWeb(projectId, cloudFiles, localFiles) {
  const open = await ProjectChange.find({ projectId, status: { $in: ["pending", "approved"] } }).sort({ createdAt: 1 });
  const cloud = new Map(cloudFiles.map((f) => [f.path, f]));
  const local = new Map(localFiles.map((f) => [f.path, f]));
  const byPath = new Map();
  for (const change of open) byPath.set(change.path, [...(byPath.get(change.path) || []), change]);
  const sameText = (a, b) => (a || "").replace(/\r\n/g, "\n") === (b || "").replace(/\r\n/g, "\n");
  const held = new Set();

  for (const [filePath, changes] of byPath) {
    const cloudFile = cloud.get(filePath);
    const localFile = local.get(filePath);
    const latest = changes.at(-1);
    const isOnDisk = latest.type === "delete" ? !localFile : Boolean(localFile) && sameText(localFile.content, latest.proposedContent);

    if (isOnDisk) {
      await ProjectChange.updateMany(
        { _id: { $in: changes.map((change) => change._id) } },
        { $set: { status: "applied", appliedAt: new Date() } }
      );
      continue;
    }
    // An AI proposal that nobody accepted has not touched the cloud copy, so it needs no protection
    if (changes.some((change) => (change.type === "delete" ? !cloudFile : cloudFile && sameText(cloudFile.content, change.proposedContent)))) held.add(filePath);
  }
  return held;
}

// Incremental Synchronization (SHA-256 Hash Matching)
export const syncProject = async (req, res) => {
  try {
    const userId = req.user._id;
    const {
      name,
      workspacePath,
      framework = "generic",
      language = "typescript",
      gitBranch = "main",
      metadata = {},
      files = [],
      projectId = null
    } = req.body;

    if (!name && !projectId) {
      return res.status(400).json({ error: "Project name or projectId is required." });
    }

    let project = null;
    if (projectId) {
      project = await getOwnedProject(projectId, userId);
      // Falling back to the name here would bring back a project the user deleted
      if (!project) {
        return res.status(404).json({ error: "The linked Aethria project no longer exists.", code: "PROJECT_NOT_FOUND" });
      }
    } else {
      // Two folders can share a name such as "frontend". Only take over a project that belongs
      // to this folder, or one made on the web that no folder is connected to yet.
      const sameName = await Project.find({ userId, name }).sort({ updatedAt: -1 });
      project =
        sameName.find((p) => p.workspacePath && p.workspacePath === workspacePath) ||
        sameName.find((p) => !p.workspacePath && !p.workspaceLinkedAt) ||
        null;
    }

    if (!project) {
      project = new Project({
        userId,
        name: name || "Synced Project",
        workspacePath,
        framework,
        language,
        gitBranch,
        metadata
      });
    } else {
      if (name && !project.name) project.name = name;
      project.workspacePath = workspacePath || project.workspacePath;
      project.framework = framework || project.framework;
      project.language = language || project.language;
      project.gitBranch = gitBranch || project.gitBranch;
      project.metadata = { ...project.toObject().metadata, ...metadata };
      project.lastSyncedAt = new Date();
    }

    await project.save();

    const existingFiles = await ProjectFile.find({ projectId: project._id });
    const existingHashMap = new Map(existingFiles.map((f) => [f.path, f.hash]));
    const incomingPaths = new Set(files.map((f) => f.path));
    const heldPaths = await findPathsAheadOnWeb(project._id, existingFiles, files);

    let updatedCount = 0;
    let createdCount = 0;

    const bulkOps = [];

    for (const file of files) {
      if (heldPaths.has(file.path)) continue;
      const existingHash = existingHashMap.get(file.path);

      if (!existingHash || existingHash !== file.hash) {
        bulkOps.push({
          updateOne: {
            filter: { projectId: project._id, path: file.path },
            update: {
              $set: {
                name: file.name,
                extension: file.extension,
                language: file.language,
                size: file.size,
                hash: file.hash,
                content: file.content || "",
                isBinary: !!file.isBinary,
                isSensitive: !!file.isSensitive
              }
            },
            upsert: true
          }
        });

        if (existingHash) updatedCount++;
        else createdCount++;
      }
    }

    if (bulkOps.length > 0) {
      await ProjectFile.bulkWrite(bulkOps);
    }

    const filesToDelete = existingFiles.filter((f) => !incomingPaths.has(f.path) && !heldPaths.has(f.path));
    if (filesToDelete.length > 0) {
      await ProjectFile.deleteMany({
        projectId: project._id,
        _id: { $in: filesToDelete.map((f) => f._id) }
      });
    }

    // Compute real-world developer statistics (no fluff or random graphs)
    const foldersSet = new Set();
    let totalLinesOfCode = 0;
    let codeLines = 0;
    let commentLines = 0;
    let blankLines = 0;
    const langMap = new Map();

    for (const file of files) {
      // 1. Folders tracking
      const dir = path.dirname(file.path);
      if (dir && dir !== '.' && dir !== '/') {
        foldersSet.add(dir);
        // Add parent paths as well for accurate folder count
        const parts = dir.split(/[/\\]/);
        for (let idx = 1; idx <= parts.length; idx++) {
          foldersSet.add(parts.slice(0, idx).join('/'));
        }
      }

      // 2. Lines of Code & Language Breakdown
      if (!file.isBinary && file.content) {
        const rawLines = file.content.split('\n');
        const lineCount = rawLines.length;
        totalLinesOfCode += lineCount;

        for (const line of rawLines) {
          const trimmed = line.trim();
          if (!trimmed) {
            blankLines++;
          } else if (
            trimmed.startsWith('//') ||
            trimmed.startsWith('#') ||
            trimmed.startsWith('/*') ||
            trimmed.startsWith('*') ||
            trimmed.startsWith('--') ||
            trimmed.startsWith('<!--')
          ) {
            commentLines++;
          } else {
            codeLines++;
          }
        }

        const langName = file.language || getLanguageFromExt(file.extension || '');
        if (langName && langName !== 'plaintext') {
          const existing = langMap.get(langName) || { filesCount: 0, linesCount: 0 };
          existing.filesCount += 1;
          existing.linesCount += lineCount;
          langMap.set(langName, existing);
        }
      }
    }

    const languages = Array.from(langMap.entries())
      .map(([name, data]) => ({
        name: name.charAt(0).toUpperCase() + name.slice(1),
        filesCount: data.filesCount,
        linesCount: data.linesCount,
        percentage: totalLinesOfCode > 0 ? Math.round((data.linesCount / totalLinesOfCode) * 100) : 0
      }))
      .sort((a, b) => b.linesCount - a.linesCount);

    const totalCount = await ProjectFile.countDocuments({ projectId: project._id });
    project.workspaceLinkedAt = new Date();
    project.stats = {
      totalFiles: totalCount,
      totalFolders: foldersSet.size,
      totalLinesOfCode,
      codeLines,
      commentLines,
      blankLines,
      syncedFiles: totalCount,
      totalSize: files.reduce((acc, f) => acc + (f.size || 0), 0),
      languages
    };
    await project.save();


    return res.json({
      success: true,
      project,
      syncResult: {
        created: createdCount,
        updated: updatedCount,
        deleted: filesToDelete.length,
        waiting: heldPaths.size,
        total: totalCount
      }
    });
  } catch (error) {
    console.error("Project Sync Error:", error);
    return res.status(500).json({ error: error.message || "Failed to sync project." });
  }
};

// Task Management Endpoints (Kanban)
export const getProjectTasks = async (req, res) => {
  try {
    const { id } = req.params;
    const project = await getOwnedProject(id, req.user._id);
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    const tasks = await ProjectTask.find({ projectId: id }).sort({ createdAt: -1 }).lean();
    return res.json({ success: true, tasks });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to fetch tasks." });
  }
};

export const createProjectTask = async (req, res) => {
  try {
    const { id } = req.params;
    const project = await getOwnedProject(id, req.user._id);
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    const { title, description = "", status = "todo", priority = "medium", tags = [], milestone = "v1.0", relatedFiles = [] } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ error: "Task title is required." });
    }

    const task = new ProjectTask({
      projectId: id,
      title: title.trim(),
      description,
      status,
      priority,
      tags,
      milestone,
      relatedFiles,
      aiEstimate: ""
    });

    await task.save();
    return res.json({ success: true, task });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to create task." });
  }
};

export const updateProjectTask = async (req, res) => {
  try {
    const { taskId } = req.params;
    const task = await ProjectTask.findById(taskId);
    if (!task) return res.status(404).json({ error: "Task not found." });

    const project = await getOwnedProject(task.projectId, req.user._id);
    if (!project) return res.status(403).json({ error: "Not authorized to update this task." });

    const editable = ["title", "description", "status", "priority", "tags", "milestone", "dueDate", "relatedFiles", "aiEstimate"];
    for (const key of editable) if (key in (req.body || {})) task[key] = req.body[key];
    await task.save();

    return res.json({ success: true, task });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to update task." });
  }
};

export const deleteProjectTask = async (req, res) => {
  try {
    const { taskId } = req.params;
    const task = await ProjectTask.findById(taskId);
    if (!task) return res.status(404).json({ error: "Task not found." });

    const project = await getOwnedProject(task.projectId, req.user._id);
    if (!project) return res.status(403).json({ error: "Not authorized to delete this task." });

    await ProjectTask.findByIdAndDelete(taskId);
    return res.json({ success: true, message: "Task deleted." });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to delete task." });
  }
};

// Issue & Code Quality Endpoints
export const getProjectIssues = async (req, res) => {
  try {
    const { id } = req.params;
    const project = await getOwnedProject(id, req.user._id);
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    const issues = await ProjectIssue.find({ projectId: id }).sort({ createdAt: -1 }).lean();
    return res.json({ success: true, issues });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to fetch issues." });
  }
};

export const resolveProjectIssue = async (req, res) => {
  try {
    const { issueId } = req.params;
    const issue = await ProjectIssue.findById(issueId);
    if (!issue) return res.status(404).json({ error: "Issue not found." });

    const project = await getOwnedProject(issue.projectId, req.user._id);
    if (!project) return res.status(403).json({ error: "Not authorized to resolve this issue." });

    issue.status = req.body?.status === "open" ? "open" : "resolved";
    await issue.save();

    return res.json({ success: true, issue });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to resolve issue." });
  }
};

// Propose a remote code change
export const proposeChange = async (req, res) => {
  try {
    const { path: changePath, type = "update", description, originalContent = "", proposedContent = "", diff = "" } = req.body;
    const projectId = req.params.id;

    const safePath = toSafeRelativePath(changePath);
    if (!projectId || !safePath || (!proposedContent && type !== "delete")) {
      return res.status(400).json({ error: "projectId, path, and proposedContent are required." });
    }

    const project = await getOwnedProject(projectId, req.user._id);
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    const existing = await ProjectFile.findOne({ projectId, path: safePath }).lean();
    if (existing?.isSensitive || existing?.isBinary) {
      return res.status(400).json({ error: "Protected and binary files can only be changed in VS Code." });
    }
    const change = await queueChange({
      projectId,
      path: safePath,
      type: type === "delete" ? "delete" : existing ? "update" : "create",
      description: description || `Aethria suggested edit for ${safePath}`,
      originalContent: existing?.content || originalContent,
      proposedContent,
      diff
    });
    return res.json({ success: true, change });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to propose change." });
  }
};

// Get pending changes for a project
export const getProjectChanges = async (req, res) => {
  try {
    const { id } = req.params;
    const project = await getOwnedProject(id, req.user._id);
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    // Accepts one status or a list: ?status=pending,approved
    const { status } = req.query;
    const query = { projectId: id };
    if (status) query.status = { $in: String(status).split(",") };

    const changes = await ProjectChange.find(query).sort({ createdAt: -1 }).lean();
    return res.json({ success: true, changes });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to fetch changes." });
  }
};

// Edits made on the web are saved to the cloud copy straight away. Rejecting one puts the cloud copy back.
async function undoCloudEdit({ projectId, path: filePath, type, originalContent, proposedContent }) {
  const file = await ProjectFile.findOne({ projectId, path: filePath });
  if (type === "create") {
    if (file && file.content === proposedContent) await file.deleteOne();
    return;
  }
  const restored = { content: originalContent, hash: hashContent(originalContent), size: Buffer.byteLength(originalContent) };
  if (file) {
    if (type === "update" && file.content === proposedContent) await file.set(restored).save();
  } else {
    const ext = path.extname(filePath).toLowerCase();
    await ProjectFile.create({ projectId, path: filePath, name: path.basename(filePath), extension: ext, language: getLanguageFromExt(ext), ...restored });
  }
}

// Update change status & apply modifications to ProjectFile
export const updateChangeStatus = async (req, res) => {
  try {
    const { changeId } = req.params;
    const { status } = req.body;
    if (!["pending", "approved", "applied", "rejected"].includes(status)) {
      return res.status(400).json({ error: "Unknown change status." });
    }

    const change = await ProjectChange.findById(changeId);
    if (!change) return res.status(404).json({ error: "Change request not found." });

    const project = await getOwnedProject(change.projectId, req.user._id);
    if (!project) return res.status(403).json({ error: "Not authorized to update this change." });

    // pending -> approved (on the web) -> applied (the extension wrote it to disk).
    // VS Code may also go straight from pending to applied, or reject at either point.
    if (["applied", "rejected"].includes(change.status) && change.status !== status) {
      return res.status(409).json({ error: `This change was already ${change.status}.`, change });
    }
    if (status === "rejected" && change.status !== "rejected") await undoCloudEdit(change);
    change.status = status;

    // Mirror the approved version in the cloud. The extension confirms with "applied".
    if (status === "approved" || status === "applied") {
      if (status === "applied") change.appliedAt = new Date();

      if (change.type === "delete") {
        await ProjectFile.deleteOne({ projectId: change.projectId, path: change.path });
      } else {
        let file = await ProjectFile.findOne({ projectId: change.projectId, path: change.path });
        const content = change.proposedContent || "";
        const hash = hashContent(content);
        const ext = path.extname(change.path).toLowerCase();
        const language = getLanguageFromExt(ext);

        if (file) {
          file.content = content;
          file.hash = hash;
          file.size = Buffer.byteLength(content);
          file.updatedAt = new Date();
          await file.save();
        } else {
          file = new ProjectFile({
            projectId: change.projectId,
            name: path.basename(change.path),
            path: change.path,
            extension: ext,
            language,
            size: Buffer.byteLength(content),
            hash,
            content,
            isBinary: false
          });
          await file.save();
        }
      }

      project.set("stats.totalFiles", await ProjectFile.countDocuments({ projectId: change.projectId }));
      await project.save();
    }

    await change.save();

    return res.json({ success: true, change, message: `Change status updated to ${status}.` });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Failed to update change status." });
  }
};

// Delete project
export const deleteProject = async (req, res) => {
  try {
    const { id } = req.params;
    const project = await getOwnedProject(id, req.user._id);
    if (!project) return res.status(404).json({ error: "Project not found or not authorized." });

    await Project.findByIdAndDelete(id);
    await ProjectFile.deleteMany({ projectId: id });
    await ProjectChange.deleteMany({ projectId: id });
    await ProjectTask.deleteMany({ projectId: id });
    await ProjectIssue.deleteMany({ projectId: id });

    return res.json({ success: true, message: "Project deleted successfully." });
  } catch (error) {
    console.error("Delete Project Error:", error);
    return res.status(500).json({ error: error.message || "Failed to delete project." });
  }
};
