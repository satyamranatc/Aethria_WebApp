import * as vscode from 'vscode';
import * as path from 'path';
import axios from 'axios';
import { scanWorkspace } from './scanner';
import { AuthManager } from './auth';
import { DiffManager } from './diffManager';
import { RemoteChangeRequest } from './types';

const PROJECT_KEY = 'aethria.linkedProjectId';
const POLL_MS = 8000;

export class SyncService {
  private authManager: AuthManager;
  private statusBarItem: vscode.StatusBarItem;
  private isSyncing = false;
  private syncAgain = false;
  private syncTimeout: NodeJS.Timeout | null = null;
  private pollInterval: NodeJS.Timeout | null = null;
  private activeProjectId: string | null = null;
  private activeProjectName: string | null = null;
  private activeProjectFramework: string | null = null;
  private onStateChangeCallback?: () => void;
  private notifiedChangeIds = new Set<string>();
  private isCheckingChanges = false;
  private isReviewing = false;
  private missingProjectShown = false;

  constructor(authManager: AuthManager, statusBarItem: vscode.StatusBarItem, private workspaceState: vscode.Memento) {
    this.authManager = authManager;
    this.statusBarItem = statusBarItem;
  }

  public setOnStateChange(cb: () => void) {
    this.onStateChangeCallback = cb;
  }

  private notifyStateChange() {
    if (this.onStateChangeCallback) {
      this.onStateChangeCallback();
    }
  }

  /** Remembers which cloud project this folder belongs to, so it never has to be guessed from the folder name. */
  private async linkProject(id: string | null, name: string | null, framework: string | null) {
    this.missingProjectShown = false;
    this.activeProjectId = id;
    this.activeProjectName = name;
    this.activeProjectFramework = framework;
    await this.workspaceState.update(PROJECT_KEY, id || undefined);
  }

  /** Stops all work for the signed-out account. The folder keeps its link for the next sign-in. */
  public async disconnect() {
    if (this.syncTimeout) clearTimeout(this.syncTimeout);
    if (this.pollInterval) clearInterval(this.pollInterval);
    this.syncTimeout = null;
    this.pollInterval = null;
    this.syncAgain = false;
    this.notifiedChangeIds.clear();
    this.activeProjectId = null;
    this.activeProjectName = null;
    this.activeProjectFramework = null;
  }

  public getActiveProjectId(): string | null {
    return this.activeProjectId;
  }

  public getActiveProjectDetails() {
    return {
      id: this.activeProjectId,
      name: this.activeProjectName,
      framework: this.activeProjectFramework
    };
  }

  public async assignProject(): Promise<boolean> {
    const token = await this.authManager.getToken();
    const serverUrl = await this.authManager.getServerUrl();
    if (!token) {
      vscode.window.showInformationMessage('Please connect your Aethria account first.');
      return false;
    }

    try {
      const res = await axios.get(`${serverUrl}/api/projects`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const projects = res.data?.projects || [];

      interface ProjectQuickPickItem extends vscode.QuickPickItem {
        projectId?: string;
        isCreate?: boolean;
        projectName?: string;
        framework?: string;
      }

      const items: ProjectQuickPickItem[] = projects.map((p: any) => ({
        label: `$(folder) ${p.name}`,
        description: `${p.framework || 'Web'} • ${p.stats?.totalFiles || 0} files`,
        detail: p.description || (p.workspacePath ? `Linked: ${p.workspacePath}` : 'Cloud Project'),
        projectId: p._id,
        projectName: p.name,
        framework: p.framework
      }));

      items.unshift({
        label: '$(plus) Create New Aethria Cloud Project',
        description: 'Initialize a fresh cloud project for this folder',
        isCreate: true
      });

      const selected = await vscode.window.showQuickPick(items, {
        placeHolder: 'Select an Aethria Cloud Project to link with this VS Code workspace'
      });

      if (!selected) return false;

      if (selected.isCreate) {
        const workspaceFolders = vscode.workspace.workspaceFolders;
        const defaultName = workspaceFolders && workspaceFolders.length > 0 ? path.basename(workspaceFolders[0].uri.fsPath) : 'My Project';
        const nameInput = await vscode.window.showInputBox({
          prompt: 'Enter name for new Aethria Cloud Project',
          value: defaultName
        });
        if (!nameInput || !nameInput.trim()) return false;

        const createRes = await axios.post(
          `${serverUrl}/api/projects`,
          { name: nameInput.trim(), framework: 'generic' },
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const newProj = createRes.data?.project;
        if (newProj?._id) {
          await this.linkProject(newProj._id, newProj.name, newProj.framework);
          await vscode.workspace.getConfiguration('aethria').update('projectId', newProj._id, vscode.ConfigurationTarget.Workspace);
          vscode.window.showInformationMessage(`✓ Created and assigned project "${newProj.name}"!`);
          this.notifyStateChange();
          await this.syncCurrentWorkspace(false);
          return true;
        }
      } else if (selected.projectId) {
        await this.linkProject(selected.projectId, selected.projectName || null, selected.framework || null);
        await vscode.workspace.getConfiguration('aethria').update('projectId', selected.projectId, vscode.ConfigurationTarget.Workspace);
        vscode.window.showInformationMessage(`✓ Assigned workspace to "${this.activeProjectName}"!`);
        this.notifyStateChange();
        await this.syncCurrentWorkspace(false);
        return true;
      }
    } catch (err: any) {
      vscode.window.showErrorMessage(`Failed to assign project: ${err.response?.data?.error || err.message}`);
    }
    return false;
  }

  public async syncCurrentWorkspace(silent = false): Promise<boolean> {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders || workspaceFolders.length === 0) {
      if (!silent) vscode.window.showWarningMessage('No active workspace folder to sync.');
      return false;
    }

    const token = await this.authManager.getToken();
    if (!token) {
      this.statusBarItem.text = '$(link) Aethria: Connect';
      this.statusBarItem.tooltip = 'Click to connect your Aethria account';
      this.statusBarItem.command = 'aethria.connect';
      this.statusBarItem.show();
      if (!silent) vscode.window.showInformationMessage('Please connect your Aethria account to sync.');
      return false;
    }

    if (this.isSyncing) {
      // Files changed during a sync: run once more afterwards, or the last save is lost
      this.syncAgain = true;
      return false;
    }
    this.isSyncing = true;

    const rootPath = workspaceFolders[0].uri.fsPath;
    const serverUrl = await this.authManager.getServerUrl();

    this.statusBarItem.text = '$(sync~spin) Aethria: Scanning...';
    this.statusBarItem.show();

    try {
      // 1. Scan workspace with .gitignore compliance & .env protection
      const scanResult = await scanWorkspace(rootPath);

      // Check configured or cached projectId
      const configProjectId = vscode.workspace.getConfiguration('aethria').get<string>('projectId');
      const targetProjectId = this.activeProjectId || configProjectId?.trim() || this.workspaceState.get<string>(PROJECT_KEY) || null;

      this.statusBarItem.text = `$(sync~spin) Syncing ${scanResult.files.length} files...`;

      // 2. Incremental Sync with SHA-256 Hashes
      const response = await axios.post(
        `${serverUrl}/api/projects/sync`,
        {
          ...scanResult,
          ...(targetProjectId ? { projectId: targetProjectId } : {})
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          // The hosted server can take a minute to wake up
          timeout: 120000
        }
      );

      if (response.data?.success) {
        const result = response.data.syncResult;
        // Signed out while the sync was running
        if ((await this.authManager.getToken()) !== token) return false;
        await this.linkProject(
          response.data.project?._id || this.activeProjectId,
          response.data.project?.name || scanResult.name,
          response.data.project?.framework || scanResult.framework
        );

        this.statusBarItem.text = `$(check) Aethria Synced (${result.total} files)`;
        this.statusBarItem.tooltip = `Project: ${this.activeProjectName} (${this.activeProjectFramework})\nLast synced: ${new Date().toLocaleTimeString()}\nCreated: ${result.created}, Updated: ${result.updated}, Deleted: ${result.deleted}`;
        this.statusBarItem.command = 'aethria.openWeb';

        if (!silent) {
          vscode.window.showInformationMessage(
            `✓ Aethria Synced "${this.activeProjectName}": ${result.created} new, ${result.updated} updated.`
          );
        }

        this.notifyStateChange();
        this.startChangePolling(serverUrl, token, this.activeProjectId!);
        return true;
      }
      return false;
    } catch (error: any) {
      if (error.response?.data?.code === 'PROJECT_NOT_FOUND') {
        await this.handleMissingProject();
        return false;
      }
      console.error('Aethria Sync Error:', error.message);
      this.statusBarItem.text = '$(error) Aethria: Sync Failed';
      this.statusBarItem.tooltip = error.response?.data?.error || error.message || 'Sync failed';
      if (!silent) {
        vscode.window.showErrorMessage(`Sync Error: ${error.response?.data?.error || error.message}`);
      }
      return false;
    } finally {
      this.isSyncing = false;
      if (this.syncAgain) {
        this.syncAgain = false;
        this.triggerDebouncedSync();
      }
    }
  }

  /** The linked project was deleted on the web. Ask what to do instead of silently creating it again. */
  private async handleMissingProject() {
    if (this.pollInterval) clearInterval(this.pollInterval);
    this.pollInterval = null;
    this.statusBarItem.text = '$(warning) Aethria: Choose project';
    this.statusBarItem.tooltip = 'The linked project no longer exists. Click to choose another.';
    this.statusBarItem.command = 'aethria.assignProject';
    if (this.missingProjectShown) return;
    this.missingProjectShown = true;
    const action = await vscode.window.showWarningMessage(
      'The Aethria project linked to this folder no longer exists. Your local files are not affected.',
      'Choose Project'
    );
    if (action === 'Choose Project') vscode.commands.executeCommand('aethria.assignProject');
  }

  // Auto-sync debouncer when developer saves or creates files
  public triggerDebouncedSync() {
    if (this.syncTimeout) {
      clearTimeout(this.syncTimeout);
    }
    this.syncTimeout = setTimeout(() => {
      this.syncCurrentWorkspace(true);
    }, 2000); // 2-second debounce
  }

  /** Changes waiting for this workspace, oldest first so stacked edits land in order. */
  private async fetchOpenChanges(serverUrl: string, token: string, projectId: string): Promise<RemoteChangeRequest[]> {
    const res = await axios.get(`${serverUrl}/api/projects/${projectId}/changes?status=pending,approved`, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 20000
    });
    return (res.data?.changes || []).reverse();
  }

  // Review waiting changes one by one, from the command or the status bar
  public async reviewPendingChanges(): Promise<void> {
    const rootPath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!rootPath) {
      vscode.window.showWarningMessage('Open a folder first, then review Aethria changes.');
      return;
    }

    const token = await this.authManager.getToken();
    const serverUrl = await this.authManager.getServerUrl();
    if (!token || !this.activeProjectId) {
      vscode.window.showInformationMessage('Connect your Aethria account and sync this workspace to review changes.');
      return;
    }
    if (this.isReviewing) return;
    this.isReviewing = true;

    try {
      const changes = await this.fetchOpenChanges(serverUrl, token, this.activeProjectId);
      if (changes.length === 0) {
        vscode.window.showInformationMessage('No Aethria changes are waiting.');
        this.showSyncedStatus();
        return;
      }

      const diffManager = new DiffManager(rootPath, serverUrl, token);
      for (const change of changes) {
        // Dismissing a prompt stops the queue. Nothing is rejected by accident.
        if ((await diffManager.reviewAndApplyChange(change)) === 'later') break;
      }
      this.triggerDebouncedSync();
      this.notifyStateChange();
    } catch (err: any) {
      vscode.window.showErrorMessage(`Could not load Aethria changes: ${err.response?.data?.error || err.message}`);
    } finally {
      this.isReviewing = false;
    }
  }

  private showSyncedStatus() {
    this.statusBarItem.text = '$(check) Aethria Synced';
    this.statusBarItem.tooltip = 'All files synchronized with Aethria Cloud';
    this.statusBarItem.command = 'aethria.openWeb';
  }

  // Check for changes from Aethria Web
  private startChangePolling(serverUrl: string, token: string, projectId: string) {
    if (this.pollInterval) clearInterval(this.pollInterval);
    const check = () => this.checkForChanges(serverUrl, token, projectId);
    this.pollInterval = setInterval(check, POLL_MS);
    check();
  }

  private async checkForChanges(serverUrl: string, token: string, projectId: string) {
    const rootPath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    // A sync in progress could upload a file halfway through being replaced
    if (!rootPath || this.isCheckingChanges || this.isReviewing || this.isSyncing) return;
    this.isCheckingChanges = true;

    try {
      const changes = await this.fetchOpenChanges(serverUrl, token, projectId);
      const diffManager = new DiffManager(rootPath, serverUrl, token);
      const applied: string[] = [];
      const waiting: RemoteChangeRequest[] = [];

      for (const change of changes) {
        // Already reviewed on the web: write it, unless the local file has changed since
        const done = change.status === 'approved' && (await diffManager.applyApprovedChange(change));
        if (done) applied.push(change.path);
        else waiting.push(change);
      }

      if (applied.length > 0) {
        vscode.window.showInformationMessage(
          applied.length === 1
            ? `Aethria applied your approved change to "${applied[0]}".`
            : `Aethria applied ${applied.length} approved changes.`
        );
        this.triggerDebouncedSync();
        this.notifyStateChange();
      }

      if (waiting.length === 0) {
        this.showSyncedStatus();
        return;
      }

      this.statusBarItem.text = `$(git-pull-request) Aethria: ${waiting.length} to review`;
      this.statusBarItem.tooltip = `${waiting.length} change(s) waiting. Click to review.`;
      this.statusBarItem.command = 'aethria.reviewChanges';

      const isNew = (c: RemoteChangeRequest) => !this.notifiedChangeIds.has(`${c._id}:${c.status}`);
      const unnotified = waiting.filter(isNew);
      if (unnotified.length > 0) {
        unnotified.forEach((c) => this.notifiedChangeIds.add(`${c._id}:${c.status}`));
        const first = unnotified[0];
        const message =
          first.status === 'approved'
            ? `Your approved change to "${first.path}" was not applied, because the local file has changed since.`
            : `Aethria proposed a change to "${first.path}". ${first.description || ''}`;
        vscode.window.showInformationMessage(message, 'Review Diff', 'Later').then((action) => {
          if (action === 'Review Diff') this.reviewPendingChanges();
        });
      }
    } catch (e) {
      // Offline or server asleep. The next check tries again.
      console.warn('Aethria change check failed:', (e as Error).message);
    } finally {
      this.isCheckingChanges = false;
    }
  }

  public dispose() {
    if (this.syncTimeout) clearTimeout(this.syncTimeout);
    if (this.pollInterval) clearInterval(this.pollInterval);
  }
}
