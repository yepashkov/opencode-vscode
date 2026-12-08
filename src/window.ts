import * as vscode from "vscode";
import { removeWindow, writeWindow, type WindowEntry } from "../plugin/registry.ts";

/**
 * Publishes this window's bridge and terminal process ids in the window registry, so the OpenCode
 * plugin can reach it for sessions open in this window's OpenCode terminals. Kept up to date on
 * folder, terminal and focus changes; removed on dispose.
 */
export function registerWindow(bridge: { url: string; token: string }): vscode.Disposable {
  const entry: WindowEntry = {
    pid: process.pid,
    url: bridge.url,
    token: bridge.token,
    folders: [],
    terminals: [],
    focusedAt: vscode.window.state.focused ? Date.now() : 0,
  };
  let disposed = false;
  const write = async () => {
    entry.folders = (vscode.workspace.workspaceFolders ?? [])
      .filter((folder) => folder.uri.scheme === "file")
      .map((folder) => folder.uri.fsPath);
    const pids = await Promise.all(vscode.window.terminals.map((terminal) => terminal.processId));
    entry.terminals = pids.filter((pid): pid is number => typeof pid === "number");
    if (disposed) return;
    try {
      writeWindow(entry);
    } catch (error) {
      console.error("opencode-vscode: cannot write the window registry", error);
    }
  };
  void write();

  const subscriptions = [
    vscode.workspace.onDidChangeWorkspaceFolders(() => void write()),
    vscode.window.onDidOpenTerminal(() => void write()),
    vscode.window.onDidCloseTerminal(() => void write()),
    vscode.window.onDidChangeWindowState((state) => {
      if (!state.focused) return;
      entry.focusedAt = Date.now();
      void write();
    }),
  ];
  return new vscode.Disposable(() => {
    disposed = true;
    for (const subscription of subscriptions) subscription.dispose();
    removeWindow(entry.pid);
  });
}
