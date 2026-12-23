/** Rule-based checks. Every finding points at a real line, and the scores are computed only from findings. */
import { isReviewable } from "./codeContext.js";

export const DIMENSIONS = ["security", "quality", "architecture", "performance", "testing", "documentation"];

const TYPE_TO_DIMENSION = {
  security: "security",
  syntax: "quality",
  smell: "quality",
  types: "quality",
  cleanliness: "quality",
  complexity: "architecture",
  architecture: "architecture",
  performance: "performance",
  testing: "testing",
  documentation: "documentation"
};
const SEVERITY_COST = { critical: 25, high: 12, medium: 5, low: 1.5 };

const pick = (value, allowed, fallback) => {
  const key = String(value ?? "").trim().toLowerCase();
  return allowed.includes(key) ? key : fallback;
};

export const normalizeSeverity = (value) => {
  const key = String(value ?? "").trim().toLowerCase();
  return { urgent: "critical", blocker: "critical", major: "high", moderate: "medium", minor: "low", info: "low" }[key] ||
    pick(key, Object.keys(SEVERITY_COST), "medium");
};

export const normalizeType = (value) => {
  const key = String(value ?? "").trim().toLowerCase();
  if (TYPE_TO_DIMENSION[key]) return key;
  if (/secur|vuln|secret|auth/.test(key)) return "security";
  if (/perf|speed|memory/.test(key)) return "performance";
  if (/test/.test(key)) return "testing";
  if (/doc|comment|readme/.test(key)) return "documentation";
  if (/arch|struct|modul|depend/.test(key)) return "architecture";
  return "cleanliness";
};

const SECRET_PATTERNS = [
  [/\b(sk|rk)_(live|test)_[A-Za-z0-9]{10,}/, "Payment API key"],
  [/\bgsk_[A-Za-z0-9]{20,}/, "Groq API key"],
  [/\bsk-[A-Za-z0-9_-]{20,}/, "AI provider key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key"],
  [/\bghp_[A-Za-z0-9]{30,}/, "GitHub token"],
  [/-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/, "Private key"],
  [/mongodb(\+srv)?:\/\/[^\s:"'<]+:[^\s@"'<]+@/, "Database password in a connection string"],
  [/\b(api[_-]?key|secret|password|passwd|token)\b\s*[:=]\s*["'`][^"'`\s]{8,}["'`]/i, "Hard-coded credential"]
];
const PLACEHOLDER = /your[_-]|example|placeholder|changeme|xxxx|<[^>]+>|process\.env|import\.meta/i;
const TEST_FILE = /(^|\/)(tests?|__tests__|spec|e2e|cypress)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(py|go)$/i;
const CODE_FILE = /\.(jsx?|tsx?|mjs|cjs|py|go|rs|java|cs|php|rb|vue|svelte)$/i;
const JS_FILE = /\.(jsx?|tsx?|mjs|cjs|vue|svelte)$/i;
const MAX_PER_RULE_PER_FILE = 3;

export function runStaticAudit(files) {
  const issues = [];
  const add = (path, line, severity, type, title, description, suggestedFix = "") =>
    issues.push({ path, line, severity, type, title, description, suggestedFix, source: "rule" });

  const reviewed = files.filter(isReviewable);
  const codeFiles = reviewed.filter((f) => CODE_FILE.test(f.path));

  for (const file of reviewed) {
    const lines = file.content.split("\n");
    const isTest = TEST_FILE.test(file.path);
    const counts = {};
    const limited = (rule) => (counts[rule] = (counts[rule] || 0) + 1) <= MAX_PER_RULE_PER_FILE;

    lines.forEach((text, i) => {
      const line = i + 1;
      const isComment = /^\s*(\/\/|\*|#|\/\*)/.test(text);

      if (!isTest && !/\.(md|txt)$/i.test(file.path) && !PLACEHOLDER.test(text)) {
        const match = SECRET_PATTERNS.find(([pattern]) => pattern.test(text));
        if (match && limited("secret"))
          add(file.path, line, "critical", "security", `${match[1]} in source code`, "Anyone who can read this file can use this credential. Rotate it, then load it from the environment.", "Move the value to an environment variable and read it at runtime.");
      }

      if (JS_FILE.test(file.path) && !isComment) {
        if (/\beval\s*\(|new Function\s*\(/.test(text) && limited("eval"))
          add(file.path, line, "high", "security", "Runs a string as code", "eval and new Function execute whatever text they are given, which allows code injection if any of it comes from a user.");
        if (/dangerouslySetInnerHTML|\.innerHTML\s*=/.test(text) && limited("html"))
          add(file.path, line, "medium", "security", "Writes raw HTML into the page", "If any of this HTML comes from a user or an AI model, it can run scripts. Escape or sanitize it first.");
        if (!isTest && /\bconsole\.log\s*\(/.test(text) && limited("console"))
          add(file.path, line, "low", "cleanliness", "console.log left in code", "Debug output reaches production logs or the browser console.", "Remove it or use your logger.");
        if (/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(text) && limited("catch"))
          add(file.path, line, "medium", "cleanliness", "Error is silently ignored", "An empty catch block hides failures, which makes problems very hard to trace.", "Log the error, or add a comment on why it is safe to ignore.");
      }
      if (/\.py$/.test(file.path) && /^\s*except\s*:\s*(pass)?\s*$/.test(text) && limited("except"))
        add(file.path, line, "medium", "cleanliness", "Bare except", "This also catches SystemExit and KeyboardInterrupt. Catch the specific exception.");
      if (/\b(TODO|FIXME|HACK)\b/.test(text) && limited("todo"))
        add(file.path, line, "low", "documentation", "Unfinished work marker", text.trim().slice(0, 160));
    });

    if (CODE_FILE.test(file.path) && !isTest && lines.length > 500)
      add(file.path, 1, lines.length > 1200 ? "high" : "medium", "complexity", `Very long file (${lines.length.toLocaleString("en-US")} lines)`, "Long files are hard to review and cause merge conflicts. Split it by responsibility.");

    if (/\.html?$/i.test(file.path) && /<html/i.test(file.content)) {
      if (!/<!doctype/i.test(file.content)) add(file.path, 1, "low", "cleanliness", "Missing doctype", "Without it, browsers use an old compatibility mode.", "<!DOCTYPE html>");
      if (!/name=["']viewport["']/i.test(file.content)) add(file.path, 1, "medium", "cleanliness", "Missing mobile viewport tag", "The page will not scale on phones.", '<meta name="viewport" content="width=device-width, initial-scale=1">');
    }
  }

  if (codeFiles.length >= 5 && !files.some((f) => TEST_FILE.test(f.path)))
    add("(project)", 1, "high", "testing", "No automated tests found", `None of the ${codeFiles.length} code files looks like a test. Start with the paths that handle money, login or data loss.`);
  if (codeFiles.length >= 3 && !files.some((f) => /(^|\/)readme/i.test(f.path)))
    add("(project)", 1, "medium", "documentation", "No README", "New contributors have no starting point. Cover what it does, how to run it and how to deploy it.");

  return { issues, reviewedCount: reviewed.length, totalCount: files.length };
}

/** 100 minus a cost per finding, scaled down for larger projects. Same findings, same score. */
export function scoreFindings(issues, fileCount) {
  const scale = Math.max(1, Math.log10(Math.max(fileCount, 1)));
  const scores = {};
  for (const dimension of DIMENSIONS) {
    const cost = issues
      .filter((issue) => TYPE_TO_DIMENSION[issue.type] === dimension)
      .reduce((sum, issue) => sum + SEVERITY_COST[issue.severity] / (issue.severity === "critical" ? 1 : scale), 0);
    scores[dimension] = Math.max(0, Math.round(100 - cost));
  }
  const weights = { security: 3, quality: 2, architecture: 2, testing: 2, performance: 1, documentation: 1 };
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  const average = Math.round(DIMENSIONS.reduce((sum, d) => sum + scores[d] * weights[d], 0) / total);
  // An average must not hide a serious problem
  const worst = ["critical", "high"].find((severity) => issues.some((issue) => issue.severity === severity));
  scores.overall = Math.min(average, { critical: 49, high: 79 }[worst] ?? 100);
  return scores;
}
