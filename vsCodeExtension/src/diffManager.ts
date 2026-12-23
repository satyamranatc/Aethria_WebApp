import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import axios from 'axios';
import { RemoteChangeRequest } from './types';

export type ChangeResult = 'applied' | 'rejected' | 'later';

/** Absolute path for a change, or null if it would land outside the workspace or inside .git. */
export function resolveInWorkspace(workspaceRoot: string, changePath: string): string | null {
  const root = path.resolve(workspaceRoot);
  const target = path.resolve(root, changePath);
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  if (relative.split(path.sep).includes('.git')) return null;
  return target;
}

const normalizeEol = (text: string) => text.replace(/\r\n/g, '\n').trimEnd();

/**
 * Can an approved change be written without asking again? Only if the local file
 * is still what the reviewer saw on the web.
 */
export function matchesReviewedVersion(localContent: string | null, change: RemoteChangeRequest): boolean {
  if (change.type === 'delete' && localContent === null) return true;
  const original = change.originalContent || '';
  if (localContent === null) return original === '';
  const local = normalizeEol(localContent);
  if (change.type !== 'delete' && local === normalizeEol(change.proposedContent || '')) return true;
  return original !== '' && local === normalizeEol(original);
}

export class DiffManager {
  constructor(private workspaceRoot: string, private serverUrl: string, private token: string) {}

  private async setStatus(change: RemoteChangeRequest, status: 'applied' | 'rejected') {
    await axios.patch(
      `${this.serverUrl}/api/projects/${change.projectId}/changes/${change._id}`,
      { status },
      { headers: { Authorization: `Bearer ${this.token}` }, timeout: 20000 }
    );
  }

  private readLocal(localPath: string): string | null {
    return fs.existsSync(localPath) ? fs.readFileSync(localPath, 'utf8') : null;
  }

  private hasUnsavedEdits(localPath: string): boolean {
    return vscode.workspace.textDocuments.some((doc) => doc.isDirty && doc.uri.fsPath === localPath);
  }

  private async writeToDisk(localPath: string, change: RemoteChangeRequest) {
    if (change.type === 'delete') {
      if (fs.existsSync(localPath)) {
        await vscode.workspace.fs.delete(vscode.Uri.file(localPath), { useTrash: true });
      }
      return;
    }
    // Keep Windows line endings if the file already uses them
    const local = this.readLocal(localPath);
    const content = (change.proposedContent || '').replace(/\r\n/g, '\n');
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    fs.writeFileSync(localPath, local?.includes('\r\n') ? content.replace(/\n/g, '\r\n') : content, 'utf8');
  }

  /**
   * Applies a change that was approved on the web.
   * Returns false, with nothing touched, if the local file has moved on since the review.
   */
  async applyApprovedChange(change: RemoteChangeRequest): Promise<boolean> {
    const localPath = resolveInWorkspace(this.workspaceRoot, change.path);
    if (!localPath || this.hasUnsavedEdits(localPath)) return false;
    if (!matchesReviewedVersion(this.readLocal(localPath), change)) return false;

    await this.writeToDisk(localPath, change);
    await this.setStatus(change, 'applied');
    return true;
  }

  /** Opens a diff and lets the developer decide. Closing the prompt leaves the change waiting. */
  async reviewAndApplyChange(change: RemoteChangeRequest): Promise<ChangeResult> {
    const localPath = resolveInWorkspace(this.workspaceRoot, change.path);
    if (!localPath) {
      vscode.window.showWarningMessage(`Aethria skipped "${change.path}" because it is outside this workspace.`);
      await this.setStatus(change, 'rejected');
      return 'rejected';
    }

    const isNew = !fs.existsSync(localPath);
    const isDelete = change.type === 'delete';
    const tempDir = path.join(this.workspaceRoot, '.aethria-temp');
    const proposedPath = path.join(tempDir, `proposed_${path.basename(change.path)}`);
    const emptyPath = path.join(tempDir, `empty_${path.basename(change.path)}`);
    fs.mkdirSync(tempDir, { recursive: true });
    fs.writeFileSync(proposedPath, isDelete ? '' : change.proposedContent || '', 'utf8');
    if (isNew) fs.writeFileSync(emptyPath, '', 'utf8');

    try {
      const edited = change.status === 'approved' && !isNew;
      await vscode.commands.executeCommand(
        'vscode.diff',
        vscode.Uri.file(isNew ? emptyPath : localPath),
        vscode.Uri.file(proposedPath),
        `Aethria: ${change.path}${edited ? ' (your file changed since approval)' : ''}`
      );

      const action = isDelete ? 'Delete File' : isNew ? 'Create File' : 'Apply Change';
      const choice = await vscode.window.showInformationMessage(
        edited
          ? `You approved a change to "${change.path}" on the web, but the local file is different now. Applying replaces your local version.`
          : `${action} "${change.path}"? ${change.description || ''}`,
        action,
        'Reject'
      );

      if (choice === action) {
        if (this.hasUnsavedEdits(localPath)) {
          vscode.window.showWarningMessage(`Save or discard your edits in "${change.path}" first, then review this change again.`);
          return 'later';
        }
        await this.writeToDisk(localPath, change);
        await this.setStatus(change, 'applied');
        return 'applied';
      }
      if (choice === 'Reject') {
        await this.setStatus(change, 'rejected');
        return 'rejected';
      }
      return 'later';
    } catch (err: any) {
      vscode.window.showErrorMessage(`Could not apply "${change.path}": ${err.response?.data?.error || err.message}`);
      return 'later';
    } finally {
      for (const file of [proposedPath, emptyPath]) fs.rmSync(file, { force: true });
      if (fs.existsSync(tempDir) && fs.readdirSync(tempDir).length === 0) fs.rmdirSync(tempDir);
    }
  }
}
