import { Plugin } from "@opencode/plugin/tui";
import { removeTerminal, TERMINAL_ENV, writeTerminal } from "./registry.ts";

const SYNC_INTERVAL_MS = 300;

// Runs in every OpenCode TUI, but acts only in terminals opened by the VS Code extension: it
// publishes which sessions this TUI has open, so the server plugin bridges only those.
export default Plugin.define({
  id: "opencode-vscode.tui",
  setup(context) {
    if (!process.env[TERMINAL_ENV]) return;

    let published: string[] = [];
    let last: string | undefined;
    const sync = () => {
      const open = new Set<string>();
      const route = context.ui.router.current();
      if (route.type === "session") open.add(route.sessionID);
      if (context.ui.tabs.enabled()) {
        for (const tab of context.ui.tabs.list()) open.add(tab.sessionID);
      }
      // A session left while it runs keeps the editor until its turn ends.
      for (const id of published) {
        if (context.data.session.status(id) === "running") open.add(id);
      }
      const ids = new Set(open);
      for (const id of open) {
        const root = context.data.session.root(id);
        if (root) ids.add(root);
      }
      const sessions = [...ids].sort();
      const key = sessions.join(",");
      if (key === last) return;
      try {
        writeTerminal({ pid: process.pid, ppid: process.ppid, sessions });
        published = sessions;
        last = key;
      } catch {}
    };

    sync();
    const timer = setInterval(sync, SYNC_INTERVAL_MS);
    const stop = context.data.listen(sync);
    return () => {
      clearInterval(timer);
      stop();
      removeTerminal(process.pid);
    };
  },
});
