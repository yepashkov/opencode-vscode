import * as vscode from "vscode";
import { removeWindow, writeWindow, type WindowEntry } from "../plugin/registry.ts";

/**
 * Publishes this window's bridge in the window registry, so the OpenCode plugin can find it from
 * a session's directory. Kept up to date on folder and focus changes; removed on dispose.
 */
export function registerWindow(bridge: { url: string; token: string }): vscode.Disposable {
  const entry: WindowEntry = {
    pid: process.pid,
    url: bridge.url,
    token: bridge.token,
    folders: [],
    focusedAt: vscode.window.state.focused ? Date.now() : 0,
  };
  const write = () => {
    entry.folders = (vscode.workspace.workspaceFolders ?? [])
      .filter((folder) => folder.uri.scheme === "file")
      .map((folder) => folder.uri.fsPath);
    try {
      writeWindow(entry);
    } catch (error) {
      console.error("opencode-vscode: cannot write the window registry", error);
    }
  };
  write();

  const subscriptions = [
    vscode.workspace.onDidChangeWorkspaceFolders(write),
    vscode.window.onDidChangeWindowState((state) => {
      if (!state.focused) return;
      entry.focusedAt = Date.now();
      write();
    }),
  ];
  return new vscode.Disposable(() => {
    for (const subscription of subscriptions) subscription.dispose();
    removeWindow(entry.pid);
  });
}
