// Mock VS Code bridge: registers a window for PROJECT_DIR and answers RPC calls with fixed text.
// Usage: node mock-bridge.mjs PROJECT_DIR LOG_FILE
import { appendFileSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { removeWindow, writeWindow } from "../../../plugin/registry.ts";

const [projectDir, logFile] = process.argv.slice(2);
const token = "e2e-token";

const answers = {
  // The cursor line comes from LOG_FILE.line when it exists, to simulate the user moving.
  getContextSummary: () => {
    let line = "3";
    try {
      line = readFileSync(`${logFile}.line`, "utf8").trim();
    } catch {}
    return {
      enabled: true,
      key: `k${line}`,
      text: `[VS Code] active: src/app.ts · cursor L${line}:5 · 1 error, 0 warnings`,
    };
  },
  getContext: () => ({ text: "MOCK-CONTEXT active src/app.ts L3:5" }),
  lsp: (params) => ({ text: `MOCK-LSP ${params.op} ${params.file ?? ""}` }),
};

const server = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  const auth = request.headers["x-opencode-vscode-authorization"] === token;
  const { method, params } = JSON.parse(body || "{}");
  appendFileSync(logFile, `${JSON.stringify({ auth, method, params })}\n`);
  const answer = answers[method];
  response.writeHead(answer && auth ? 200 : 400, { "content-type": "application/json" });
  response.end(
    JSON.stringify(answer && auth ? { result: answer(params) } : { error: `no ${method}` }),
  );
});

server.listen(0, "127.0.0.1", () => {
  const { port } = server.address();
  writeWindow({
    pid: process.pid,
    url: `http://127.0.0.1:${port}`,
    token,
    folders: [projectDir],
    // dump-plugin.ts publishes the sessions with this pid as the terminal's parent.
    terminals: [process.pid],
    focusedAt: Date.now(),
  });
  console.log(`mock bridge on ${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    removeWindow(process.pid);
    process.exit(0);
  });
}
