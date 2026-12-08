import { Plugin } from "@opencode/plugin";
import { matchWindow, readTerminals, readWindows, type WindowEntry } from "./registry.ts";

const MAX_RESULT_BYTES = 50 * 1024;
const MAX_RESULT_LINES = 2000;
const SESSION_TTL_MS = 10_000;
const PUBLISH_RETRIES = 4;
const PUBLISH_RETRY_MS = 250;
const CONTEXT_ENTRY_KEY = "vscode";

// Added to the system prompt of sessions open in a VS Code OpenCode terminal.
const PROMPT_SECTION = [
  [
    "You are running inside VS Code with a live editor bridge. Lines and columns in bridge input and output are 1-based.",
    'The session instructions may include a `vscode` context entry starting with `[VS Code]`: the active file, the selection or cursor and how long ago it was made, diagnostic counts, and sometimes the selected text or the last failed terminal command. It is updated when the user sends a message. Use it to resolve what the user means by "this", "here" or "that error" before calling tools.',
  ].join(" "),
  [
    "Bridge tools:",
    "`vscode_context` for open editors, workspace folders and the exact selection;",
    "`vscode_diagnostics` for IDE errors and warnings (check it after edits instead of running a separate type checker);",
    "`vscode_reveal` to open a file and highlight ranges when showing the user code;",
    "`vscode_terminal_output` for recent commands and output from the user's VS Code terminals.",
  ].join(" "),
  'LSP operations are Code Mode tools in the `vscode` namespace: `lsp` (definition, type_definition, implementation, declaration, references, hover, document_symbols, workspace_symbols), `code_actions` (list/apply quick fixes) and `format`. Call them from `execute`, e.g. `await tools.vscode.lsp({ op: "references", file, line, character })`.',
].join("\n\n");

// Lines and columns are 1-based everywhere (stated in the system prompt and namespace).
const point = {
  type: "object",
  properties: { line: { type: "number" }, character: { type: "number" } },
  required: ["line"],
  additionalProperties: false,
};
const range = {
  type: "object",
  description: "1-based; end defaults to the end of the start line",
  properties: { start: point, end: point },
  required: ["start"],
  additionalProperties: false,
};
const file = { type: "string", description: "Workspace-relative or absolute path" };
const line = { type: "number", description: "1-based" };

interface ToolSpec {
  name: string;
  description: string;
  input: Record<string, unknown>;
  rpcMethod: string;
  codemode: boolean;
}

const TOOLS: ToolSpec[] = [
  {
    name: "context",
    description:
      "Workspace folders, active file, exact selection (with text) or cursor, and open editors with unsaved flags and error/warning counts.",
    input: { type: "object", properties: {}, additionalProperties: false },
    rpcMethod: "getContext",
    codemode: false,
  },
  {
    name: "diagnostics",
    description:
      "IDE diagnostics (type, lint, LSP) grouped by file. Defaults to the active file, errors and warnings.",
    input: {
      type: "object",
      properties: {
        file: { ...file, description: "Only this file (overrides scope)" },
        scope: { type: "string", enum: ["active", "open", "workspace"] },
        severity: {
          type: "string",
          enum: ["error", "warning", "all"],
          description: "Minimum severity: error, warning (errors+warnings, default), all",
        },
      },
      additionalProperties: false,
    },
    rpcMethod: "getDiagnostics",
    codemode: false,
  },
  {
    name: "reveal",
    description:
      "Show the user code: open a file in VS Code, select the first range and highlight all ranges (optional labels).",
    input: {
      type: "object",
      properties: {
        file,
        ranges: {
          type: "array",
          items: { ...range, properties: { ...range.properties, label: { type: "string" } } },
        },
      },
      required: ["file"],
      additionalProperties: false,
    },
    rpcMethod: "reveal",
    codemode: false,
  },
  {
    name: "terminal_output",
    description:
      "Recent commands from the user's VS Code shell terminals (exit codes), plus the output of one: by id, else the last failed command, else the latest.",
    input: {
      type: "object",
      properties: {
        id: { type: "string", description: "Command id, e.g. c3" },
        lines: { type: "number", description: "Output lines from the end (default 100, max 200)" },
      },
      additionalProperties: false,
    },
    rpcMethod: "getTerminalOutput",
    codemode: false,
  },
  {
    name: "lsp",
    description:
      "Language server queries: definition, type_definition, implementation, declaration, references, hover (at file/line/character), document_symbols (file), workspace_symbols (query).",
    input: {
      type: "object",
      properties: {
        op: {
          type: "string",
          enum: [
            "definition",
            "type_definition",
            "implementation",
            "declaration",
            "references",
            "hover",
            "document_symbols",
            "workspace_symbols",
          ],
        },
        file,
        line,
        character: line,
        query: { type: "string", description: "For workspace_symbols" },
      },
      required: ["op"],
      additionalProperties: false,
    },
    rpcMethod: "lsp",
    codemode: true,
  },
  {
    name: "code_actions",
    description:
      'Quick fixes and refactorings. action "list" returns ids for a file range (default: the selection); action "apply" runs one by id. Edited files that had no unsaved changes are saved.',
    input: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "apply"] },
        file,
        range,
        id: { type: "string", description: 'Code action id from "list"' },
      },
      required: ["action"],
      additionalProperties: false,
    },
    rpcMethod: "codeActions",
    codemode: true,
  },
  {
    name: "format",
    description:
      "Format a file (or a range) with the VS Code formatter and apply the edits. Saves the file if it had no unsaved changes.",
    input: {
      type: "object",
      properties: { file, range },
      required: ["file"],
      additionalProperties: false,
    },
    rpcMethod: "format",
    codemode: true,
  },
];

const DIRECT_TOOL_IDS = TOOLS.filter((tool) => !tool.codemode).map((tool) => `vscode_${tool.name}`);

interface BridgeResult {
  text?: unknown;
  details?: unknown;
}

async function callBridge(
  window: WindowEntry,
  method: string,
  params: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  const response = await fetch(`${window.url}/rpc`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-opencode-vscode-authorization": window.token,
    },
    body: JSON.stringify({ method, params }),
    signal,
  });
  const payload = (await response.json().catch(() => undefined)) as
    | { result?: unknown; error?: string }
    | undefined;
  if (!response.ok) {
    throw new Error(
      payload?.error || `VS Code bridge request failed with status ${response.status}`,
    );
  }
  return payload?.result;
}

function truncate(text: string): string {
  const lines = text.split("\n");
  let output = lines.length > MAX_RESULT_LINES ? lines.slice(0, MAX_RESULT_LINES).join("\n") : text;
  if (Buffer.byteLength(output, "utf8") > MAX_RESULT_BYTES) {
    output = Buffer.from(output, "utf8").subarray(0, MAX_RESULT_BYTES).toString("utf8");
  }
  return output === text
    ? text
    : `${output}\n… (output cut at ${MAX_RESULT_BYTES / 1024} KB; narrow the request)`;
}

export default Plugin.define({
  id: "opencode-vscode",
  async setup(ctx) {
    const sessions = new Map<
      string,
      { directory: string; parentID: string | undefined; at: number }
    >();
    // Last automatic context sent per session: editor key and failed command id.
    const sent = new Map<string, { key?: string; commandId?: string }>();
    // Sessions whose context entry was removed in this service run (it may predate a restart).
    const cleared = new Set<string>();

    const sessionInfo = async (sessionID: string) => {
      const cached = sessions.get(sessionID);
      if (cached && Date.now() - cached.at < SESSION_TTL_MS) return cached;
      try {
        const session = await ctx.session.get({ sessionID });
        const info = {
          directory: session.location.directory as string,
          parentID: session.parentID as string | undefined,
          at: Date.now(),
        };
        sessions.set(sessionID, info);
        return info;
      } catch {
        return undefined;
      }
    };

    // Only sessions open in a VS Code OpenCode terminal (or their subagent sessions) use the editor.
    const findWindow = async (sessionID: string) => {
      const info = await sessionInfo(sessionID);
      if (!info) return undefined;
      const chain = [sessionID];
      let parentID = info.parentID;
      for (let depth = 0; parentID && depth < 20; depth++) {
        chain.push(parentID);
        parentID = (await sessionInfo(parentID))?.parentID;
      }
      const window = matchWindow(readWindows(), readTerminals(), chain);
      return window ? { window, directory: info.directory } : undefined;
    };

    // A new session's first prompt can arrive before the TUI has published it.
    const prompted = new Set<string>();
    const findWindowSoon = async (sessionID: string) => {
      const retries = prompted.has(sessionID) ? 0 : PUBLISH_RETRIES;
      prompted.add(sessionID);
      for (let attempt = 0; ; attempt++) {
        const found = await findWindow(sessionID);
        if (found || attempt >= retries || readTerminals().length === 0) return found;
        await new Promise((resolve) => setTimeout(resolve, PUBLISH_RETRY_MS));
      }
    };

    await ctx.tool.transform((editor) => {
      editor.namespace({
        name: "vscode",
        description:
          "Live VS Code language features (LSP) for workspace files. Lines and columns are 1-based; file, line and character default to the active file and cursor. Right after VS Code starts, the language server may still be loading and return partial results; repeat the call if they look incomplete.",
      });
      for (const tool of TOOLS) {
        editor.add({
          name: tool.name,
          description: tool.description,
          input: tool.input,
          options: { namespace: "vscode", codemode: tool.codemode },
          execute: async (input, context) => {
            const found = await findWindow(context.sessionID);
            if (!found) {
              throw new Error(
                "This session is not open in a VS Code OpenCode terminal (opencode-vscode extension).",
              );
            }
            const params = { ...(input as Record<string, unknown>), cwd: found.directory };
            const result = (await callBridge(
              found.window,
              tool.rpcMethod,
              params,
              context.signal,
            )) as BridgeResult | undefined;
            const text =
              typeof result?.text === "string" ? result.text : JSON.stringify(result ?? null);
            return {
              content: truncate(text),
              metadata: { details: result?.details ?? null },
            };
          },
        });
      }
    });

    // Sessions outside VS Code don't get the bridge tools or instructions.
    await ctx.session.hook("context", async (event) => {
      const found = await findWindow(event.sessionID);
      if (!found) {
        for (const id of DIRECT_TOOL_IDS) delete event.tools[id];
        return;
      }
      event.system.push({ type: "text", text: PROMPT_SECTION });
    });

    // Automatic context: a session instruction entry, replaced when the editor state changes.
    await ctx.session.hook("prompt", async (event) => {
      const sessionID = event.sessionID;
      const previous = sent.get(sessionID);
      const found = await findWindowSoon(sessionID);
      let summary:
        | { enabled?: boolean; key?: string; commandId?: string; text?: string }
        | undefined;
      if (found) {
        try {
          summary = (await callBridge(found.window, "getContextSummary", {
            cwd: found.directory,
          })) as typeof summary;
        } catch {}
      }
      try {
        if (!summary?.enabled || !summary.text) {
          if (previous || !cleared.has(sessionID)) {
            sent.delete(sessionID);
            cleared.add(sessionID);
            await ctx.session.instructions.entry.remove({ sessionID, key: CONTEXT_ENTRY_KEY });
          }
          return;
        }
        // The entry holds the full current state; replace it only when something changed.
        if (previous?.key === summary.key && previous?.commandId === summary.commandId) return;
        sent.set(sessionID, { key: summary.key, commandId: summary.commandId });
        cleared.delete(sessionID);
        await ctx.session.instructions.entry.put({
          sessionID,
          key: CONTEXT_ENTRY_KEY,
          value: summary.text,
        });
      } catch {}
    });
  },
});
