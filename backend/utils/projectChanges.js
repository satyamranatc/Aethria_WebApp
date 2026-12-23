import path from "path";
import crypto from "crypto";
import ProjectChange from "../models/ProjectChange.js";

export const hashContent = (content) => crypto.createHash("sha256").update(content).digest("hex");

/** Normalises a project-relative path. Returns null if it points outside the project. */
export function toSafeRelativePath(input) {
  if (typeof input !== "string") return null;
  const cleaned = path.posix.normalize(input.trim().replace(/\\/g, "/").replace(/^\/+/, ""));
  if (!cleaned || cleaned === "." || cleaned === ".." || cleaned.startsWith("../")) return null;
  if (/^[a-zA-Z]:/.test(cleaned) || cleaned.split("/").includes(".git")) return null;
  return cleaned;
}

/**
 * Queues a change for VS Code. Repeated edits to one file are folded into the
 * pending change, so `originalContent` stays what VS Code still has on disk.
 */
export async function queueChange({ projectId, path: filePath, type, description, originalContent = "", proposedContent = "", diff = "" }) {
  const pending = await ProjectChange.findOne({ projectId, path: filePath, status: "pending" }).sort({ createdAt: -1 });

  if (pending) {
    // Created and deleted before VS Code ever saw it: nothing left to do
    if (pending.type === "create" && type === "delete") {
      await pending.deleteOne();
      return null;
    }
    pending.type = pending.type === "create" ? "create" : pending.type === "delete" && type === "create" ? "update" : type;
    pending.proposedContent = proposedContent;
    pending.description = description;
    pending.diff = diff;
    return pending.save();
  }

  return ProjectChange.create({
    projectId,
    path: filePath,
    type,
    description,
    originalContent,
    proposedContent,
    diff,
    status: "pending"
  });
}
