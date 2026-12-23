import * as vscode from 'vscode';
import { AuthManager } from './auth';
import { SyncService } from './syncService';
import { IGNORED_DIRS } from './scanner';
import { AethriaSidebarProvider } from './sidebarProvider';
import { fixAndFormatActiveCode, explainAndCommentActiveCode } from './codeIntelligence';

export function activate(context: vscode.ExtensionContext) {
  const authManager = new AuthManager(context);

  // Create Status Bar Item
  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBarItem.text = '$(link) Aethria: Connect';
  statusBarItem.show();
  context.subscriptions.push(statusBarItem);

  const syncService = new SyncService(authManager, statusBarItem, context.workspaceState);
  context.subscriptions.push({ dispose: () => syncService.dispose() });

  // Register Webview Sidebar Provider
  const sidebarProvider = new AethriaSidebarProvider(context.extensionUri, authManager, syncService);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('aethria.sidebar', sidebarProvider)
  );

  // Command: Fix & Format Code
  context.subscriptions.push(
    vscode.commands.registerCommand('aethria.fixCode', async () => {
      await fixAndFormatActiveCode(authManager);
    })
  );

  // Command: Explain & Add Comments
  context.subscriptions.push(
    vscode.commands.registerCommand('aethria.explainCode', async () => {
      await explainAndCommentActiveCode(authManager);
    })
  );

  // Command: Connect Account
  context.subscriptions.push(
    vscode.commands.registerCommand('aethria.connect', async () => {
      const tokenInput = await vscode.window.showInputBox({
        prompt: 'Paste your Aethria User Token (Copy from Profile page on Web)',
        password: true,
        placeHolder: 'eyJhbGciOiJIUzI1NiIsIn...'
      });

      if (tokenInput && tokenInput.trim()) {
        await authManager.setToken(tokenInput.trim());
        vscode.window.showInformationMessage('✓ Connected to Aethria successfully!');
        statusBarItem.text = '$(check) Aethria Connected';
        statusBarItem.command = 'aethria.sync';
        sidebarProvider.updateWebview();
        syncService.syncCurrentWorkspace(false);
      }
    })
  );

  // Command: Disconnect
  context.subscriptions.push(
    vscode.commands.registerCommand('aethria.disconnect', async () => {
      await authManager.clearToken();
      await syncService.disconnect();
      statusBarItem.text = '$(link) Aethria: Connect';
      statusBarItem.command = 'aethria.connect';
      sidebarProvider.updateWebview();
      vscode.window.showInformationMessage('Disconnected from Aethria.');
    })
  );

  // Command: Assign / Link Project
  context.subscriptions.push(
    vscode.commands.registerCommand('aethria.assignProject', async () => {
      await syncService.assignProject();
      sidebarProvider.updateWebview();
    })
  );

  // Command: Manual Sync
  context.subscriptions.push(
    vscode.commands.registerCommand('aethria.sync', async () => {
      await syncService.syncCurrentWorkspace(false);
    })
  );

  // Command: Review Remote AI Changes
  context.subscriptions.push(
    vscode.commands.registerCommand('aethria.reviewChanges', async () => {
      await syncService.reviewPendingChanges();
    })
  );

  // Command: Open Web Studio
  context.subscriptions.push(
    vscode.commands.registerCommand('aethria.openWeb', async () => {
      const configUrl = vscode.workspace.getConfiguration('aethria').get<string>('webUrl');
      const webUrl = configUrl && configUrl.trim() ? configUrl.trim() : 'https://www.aethria.in';
      vscode.env.openExternal(vscode.Uri.parse(webUrl));
    })
  );

  // Watch the folder itself, so renames, git checkouts and edits from other tools sync too
  const watcher = vscode.workspace.createFileSystemWatcher('**/*');
  const onFileEvent = (uri: vscode.Uri) => {
    const parts = vscode.workspace.asRelativePath(uri, false).split('/');
    if (uri.scheme !== 'file' || parts.some((part) => IGNORED_DIRS.has(part)) || uri.path.endsWith('.log')) return;
    syncService.triggerDebouncedSync();
  };
  context.subscriptions.push(watcher, watcher.onDidCreate(onFileEvent), watcher.onDidChange(onFileEvent), watcher.onDidDelete(onFileEvent));

  // Initial silent sync check if already authed
  authManager.isAuthenticated().then((authed) => {
    if (authed) {
      statusBarItem.text = '$(sync) Aethria: Ready';
      statusBarItem.command = 'aethria.sync';
      syncService.syncCurrentWorkspace(true);
    }
  });
}

export function deactivate() {}
