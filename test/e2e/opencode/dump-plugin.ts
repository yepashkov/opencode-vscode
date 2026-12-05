// Test-only OpenCode plugin: appends each model request body (system, tools, last messages) to
// $E2E_DUMP, after every other hook has run.
import { appendFileSync } from "node:fs";
import { Plugin } from "@opencode/plugin";

const DUMP = process.env.E2E_DUMP ?? "/tmp/opencode/e2e/requests.jsonl";

export default Plugin.define({
  id: "e2e-dump",
  async setup(ctx) {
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
