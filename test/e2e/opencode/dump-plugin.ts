// Test-only OpenCode plugin: appends each model request body (system, tools, last messages) to
// $E2E_DUMP, after every other hook has run. `opencode run` has no TUI, so when
// $E2E_BRIDGE_PID is set it also stands in for the TUI part and publishes new sessions as open in
// the mock bridge's terminal.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { Plugin } from "@opencode/plugin";

// Same format as plugin/registry.ts writeTerminal; this file is copied, so it cannot import it.
function writeTerminal(entry: { pid: number; ppid: number; sessions: string[] }) {
  const dir = path.join(homedir(), ".local", "state", "opencode-vscode", "terminals");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(dir, `${entry.pid}.json`), JSON.stringify(entry), { mode: 0o600 });
}

const DUMP = process.env.E2E_DUMP ?? "/tmp/opencode/e2e/requests.jsonl";

export default Plugin.define({
  id: "e2e-dump",
  async setup(ctx) {
    const bridgePid = Number(process.env.E2E_BRIDGE_PID);
    if (bridgePid) {
      const sessions: string[] = [];
      const publish = () => writeTerminal({ pid: process.pid, ppid: bridgePid, sessions });
      publish();
      await ctx.session.hook("prompt", async (event) => {
        if (sessions.includes(event.sessionID)) return;
        sessions.push(event.sessionID);
        publish();
      });
    }
    await ctx.session.hook("http.request", async (event) => {
      if (event.kind !== "primary") return;
      try {
        const body = JSON.parse(await event.request.clone().text());
        appendFileSync(
          DUMP,
          `${JSON.stringify({
            system: body.system,
            tools: (body.tools ?? []).map((tool: { name?: string }) => tool.name),
            codemode: (body.tools ?? [])
              .find((tool: { name?: string }) => tool.name === "execute")
              ?.description?.split("\n")
              .filter((line: string) => line.includes("vscode")),
            messages: (body.messages ?? []).slice(-3),
          })}\n`,
        );
      } catch (error) {
        appendFileSync(DUMP, `${JSON.stringify({ error: String(error) })}\n`);
      }
    });
  },
});
