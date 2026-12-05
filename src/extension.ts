import * as vscode from "vscode";
import { createBridge } from "./bridge/server.ts";
import { createNewTerminal } from "./terminal.ts";
import { registerWindow } from "./window.ts";

let bridgeDispose: (() => Promise<void>) | undefined;

export async function activate(context: vscode.ExtensionContext) {
  const bridge = await createBridge(context);
  bridgeDispose = () => bridge.dispose();
  context.subscriptions.push(registerWindow(bridge), {
    dispose: () => {
      const dispose = bridgeDispose;
      bridgeDispose = undefined;
      void dispose?.();
    },
  });

  context.subscriptions.push(
    vscode.commands.registerCommand("opencode-vscode.open", async () => {
      const terminal = await createNewTerminal(context.extensionUri);
      terminal?.show();
    }),
    vscode.commands.registerCommand("opencode-vscode.openInNewWindow", async () => {
      const terminal = await createNewTerminal(context.extensionUri);
      if (!terminal) return;
      terminal.show();
      await vscode.commands.executeCommand("workbench.action.moveEditorToNewWindow");
    }),
  );
}

export async function deactivate() {
  const dispose = bridgeDispose;
  bridgeDispose = undefined;
  await dispose?.();
}
