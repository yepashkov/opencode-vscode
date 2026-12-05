import * as vscode from "vscode";
import { TERMINAL_ENV, TERMINAL_TITLE } from "./constants.ts";
import { ensureOpencodeBinary } from "./opencode.ts";

export async function createNewTerminal(
  extensionUri: vscode.Uri,
): Promise<vscode.Terminal | undefined> {
  const binary = await ensureOpencodeBinary();
  if (!binary) return undefined;

  const viewColumn = findOpencodeColumn() ?? findUnusedColumn() ?? vscode.ViewColumn.Beside;
  const terminal = vscode.window.createTerminal({
    name: TERMINAL_TITLE,
    shellPath: binary,
    location: { viewColumn },
    cwd: resolveLaunchCwd(),
    env: { [TERMINAL_ENV]: "1" },
    iconPath: {
      light: vscode.Uri.joinPath(extensionUri, "assets", "button-dark.svg"),
      dark: vscode.Uri.joinPath(extensionUri, "assets", "button-light.svg"),
    },
  });

  if (vscode.workspace.getConfiguration("opencode-vscode").get<boolean>("lockEditorGroup", false)) {
    void vscode.commands.executeCommand("workbench.action.lockEditorGroup");
  }
  return terminal;
}

/**
 * Working directory for a new OpenCode terminal: the workspace folder of the active (or first
 * visible) file editor, then the first workspace folder, then none.
 */
export function resolveLaunchCwd(): string | undefined {
  const editor =
    vscode.window.activeTextEditor ??
    vscode.window.visibleTextEditors.find((entry) => entry.document.uri.scheme === "file");
  const folder = editor ? vscode.workspace.getWorkspaceFolder(editor.document.uri) : undefined;
  return (folder ?? vscode.workspace.workspaceFolders?.[0])?.uri.fsPath;
}

function findOpencodeColumn(): vscode.ViewColumn | undefined {
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      if (tab.input instanceof vscode.TabInputTerminal && tab.label === TERMINAL_TITLE) {
        return group.viewColumn;
      }
    }
  }
  return undefined;
}

function findUnusedColumn(): vscode.ViewColumn | undefined {
  const used = new Set<vscode.ViewColumn>();
  for (const group of vscode.window.tabGroups.all) {
    if (group.viewColumn !== undefined) used.add(group.viewColumn);
  }
  for (let column = vscode.ViewColumn.One; column <= vscode.ViewColumn.Nine; column++) {
    if (!used.has(column)) return column;
  }
  return undefined;
}
