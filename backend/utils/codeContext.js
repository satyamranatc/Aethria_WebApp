/** Picks the files that matter for a question, within a size budget. No embeddings: path and content matches. */

const STOP_WORDS = new Set(
  "the and for this that with from into what where when which how why does are was can you your please file files code project about explain show find there here have has will would should could function kya hai kaise kahan isme mein".split(" ")
);
const NOISE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock|poetry\.lock|Cargo\.lock|go\.sum)$|\.min\.(js|css)$|\.map$/i;
const ENTRY = /(^|\/)(readme\.md|package\.json|requirements\.txt|pyproject\.toml|main|index|app|server)(\.[a-z]+)?$/i;

export const isReviewable = (file) =>
  Boolean(file.content) && !file.isBinary && !file.isSensitive && !NOISE.test(file.path) && !/(^|\/)\.env/.test(file.path);

export const extractTerms = (text) => {
  const words = (text || "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z_][a-z0-9_]{2,}/g) || [];
  const identifiers = (text || "").toLowerCase().match(/[a-z_][a-z0-9_]{2,}/g) || [];
  return [...new Set([...identifiers, ...words])].filter((w) => !STOP_WORDS.has(w));
};

export function rankFiles(files, question) {
  const terms = extractTerms(question);
  return files
    .filter(isReviewable)
    .map((file) => {
      const filePath = file.path.toLowerCase();
      const content = file.content.toLowerCase();
      let score = ENTRY.test(filePath) ? 1 : 0;
      for (const term of terms) {
        if (filePath.includes(term)) score += 6;
        const hits = content.split(term).length - 1;
        if (hits > 0) score += 1 + Math.min(Math.log2(hits + 1), 3);
      }
      return { file, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.file.path.length - b.file.path.length);
}

const numbered = (lines, start) => lines.map((line, i) => `${start + i}| ${line}`).join("\n");

/** Whole file if it is short, otherwise the window of lines with the most matches. */
export function excerpt(content, terms, maxChars) {
  const lines = content.split("\n");
  if (content.length <= maxChars) return { text: numbered(lines, 1), start: 1, end: lines.length, complete: true };

  const size = Math.max(20, Math.floor(maxChars / (content.length / lines.length)));
  const hits = lines.map((line) => {
    const lower = line.toLowerCase();
    return terms.reduce((n, term) => n + (lower.includes(term) ? 1 : 0), 0);
  });
  let sum = hits.slice(0, size).reduce((a, b) => a + b, 0);
  let best = sum;
  let start = 0;
  for (let i = size; i < lines.length; i++) {
    sum += hits[i] - hits[i - size];
    if (sum > best) {
      best = sum;
      start = i - size + 1;
    }
  }
  const slice = lines.slice(start, start + size);
  return { text: numbered(slice, start + 1).slice(0, maxChars * 1.4), start: start + 1, end: start + slice.length, complete: false };
}

export function buildContext(files, question, { budget = 14000, perFile = 3500, maxFiles = 6, exclude = [] } = {}) {
  const terms = extractTerms(question);
  const blocks = [];
  const sources = [];
  let used = 0;
  for (const { file } of rankFiles(files, question)) {
    if (exclude.includes(file.path)) continue;
    if (sources.length >= maxFiles || used >= budget) break;
    const part = excerpt(file.content, terms, Math.min(perFile, budget - used));
    used += part.text.length;
    blocks.push(`### ${file.path} (lines ${part.start}-${part.end})\n${part.text}`);
    sources.push({ path: file.path, start: part.start, end: part.end });
  }
  return { text: blocks.join("\n\n"), sources };
}
