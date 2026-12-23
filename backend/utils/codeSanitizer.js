/**
 * Cleans code that came back from an LLM. Never run this on code a person wrote
 * or synced: a literal "\n" inside a string is valid source, not an encoding error.
 */
export function sanitizeCodeContent(raw) {
  if (typeof raw !== "string") return "";
  let content = raw;

  // The model returned the whole file as a JSON string
  const trimmed = content.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && !trimmed.includes("\n")) {
    try {
      const unquoted = JSON.parse(trimmed);
      if (typeof unquoted === "string") content = unquoted;
    } catch {
      // Not a JSON string, keep as is
    }
  }

  // Double-escaped output: several "\n" sequences and not one real line break
  if (!content.trim().includes("\n") && (content.match(/\\n/g) || []).length > 1) {
    content = content
      .replace(/\\r\\n|\\n/g, "\n")
      .replace(/\\t/g, "  ")
      .replace(/\\"/g, '"');
  }

  // Markdown fences around the whole answer
  const fenced = content.trim().match(/^```[\w+-]*\r?\n([\s\S]*?)\r?\n?```$/);
  if (fenced) content = fenced[1];

  content = content.replace(/^\s*\n/, "").trimEnd();
  return content ? `${content}\n` : "";
}
