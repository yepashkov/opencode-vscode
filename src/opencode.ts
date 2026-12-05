import { accessSync, constants } from "node:fs";
import * as vscode from "vscode";
import { resolveOpencodeBinary } from "./_resolve.ts";

const INSTALL_DOCS_URL = "https://opencode.ai/docs/";
const INSTALL_SCRIPT = "curl -fsSL https://opencode.ai/v2/install | bash";
const INSTALL_NPM = "npm install -g @opencode/cli";

let existsCache: boolean | undefined;

export function findOpencodeBinary(): string {
  const config = vscode.workspace.getConfiguration("opencode-vscode");
  return resolveOpencodeBinary({
    customPath: config.get<string>("path") || undefined,
    workspaceDirs: (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath),
  });
}

export async function ensureOpencodeBinary(): Promise<string | undefined> {
  const binary = findOpencodeBinary();

  if (existsCache === undefined) {
    try {
      accessSync(binary, process.platform === "win32" ? constants.F_OK : constants.X_OK);
      existsCache = true;
    } catch {
      existsCache = false;
    }
  }
  if (existsCache) return binary;

  const action = await vscode.window.showErrorMessage(
    "opencode binary not found. Install it, or set `opencode-vscode.path`.",
    "Install script",
    "Install with npm",
    "Docs",
  );
  if (action === "Docs") {
    void vscode.env.openExternal(vscode.Uri.parse(INSTALL_DOCS_URL));
  } else if (action) {
    existsCache = undefined;
    const terminal = vscode.window.createTerminal({ name: "Install OpenCode" });
    terminal.show();
    terminal.sendText(action === "Install script" ? INSTALL_SCRIPT : INSTALL_NPM);
  }
  return undefined;
}
