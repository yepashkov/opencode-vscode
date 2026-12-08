# opencode-vscode — VS Code extension + OpenCode plugin

**Always keep AGENTS.md updated with project status**.

> OpenCode counterpart of `../pi-vscode` (`yepashkov/pi-vscode`), sharing most of its bridge code.
> Hosted in `yepashkov/opencode-vscode` (public, not a fork). Publisher `ypashkov`, display name
> `OpenCode (ypashkov)`, version `0.1.1`. Pushing a `v*` tag that matches `package.json` makes CI
> attach the `.vsix` to a GitHub Release. The plugin is installed from the same repo with
> `opencode plugin add 'github:yepashkov/opencode-vscode#semver:^0.1.0::path:plugin'`.
> Targets OpenCode V2 (tested with 2.4.5) and VS Code only.

## Status

v0.1.1 bridges only sessions open in the extension's OpenCode terminal (TUI part), not Desktop or
plain-terminal sessions in the same folder. Checked with unit tests and `opencode run` with a real
model against a mock bridge (the e2e dump plugin stands in for the TUI part via `E2E_BRIDGE_PID`). Not done on purpose: footer status, session restore (VS Code's
persistent terminals cover window reloads), Cursor support.

## Architecture

- **Extension** (`src/`): opens `opencode` as the shell process of a terminal tab, runs a localhost
  HTTP bridge (`POST /rpc`, header `x-opencode-vscode-authorization`) and publishes it in the window
  registry.
- **Window registry** (`plugin/registry.ts`, shared): one file per window at
  `~/.local/state/opencode-vscode/windows/<extension host pid>.json` with `url`, `token`, `folders`,
  `terminals` (process ids of all the window's terminals), `focusedAt`. Written on activation,
  folder and terminal changes and window focus; removed on dispose; files of dead pids are pruned by
  readers.
- **Terminal registry** (same file): the extension starts `opencode` with
  `OPENCODE_VSCODE_TERMINAL=1`. The TUI plugin (`plugin/tui.ts`, `./tui` export) acts only when that
  variable is set and writes `~/.local/state/opencode-vscode/terminals/<tui pid>.json` with `pid`,
  `ppid` and the session ids open there plus their roots (route + tabs, plus previously published
  sessions while running; synced every 300 ms and on events, written only on change); removed on
  exit. Matching by terminal process id survives window reloads (persistent terminals).
- **Plugin** (`plugin/index.ts`, OpenCode V2 server plugin, id `opencode-vscode`): runs in the shared
  OpenCode service. For a session it collects the `parentID` chain (cached 10 s) and picks the window
  whose terminals include the pid or ppid of a TUI that has any of those sessions open
  (`matchWindow`). Sessions from Desktop, plain terminals or `opencode run` get no window, even in a
  folder open in VS Code. The first prompt of a session retries for up to 1 s while the TUI publishes
  it. Every RPC sends `cwd` = session directory.
  - Tools in namespace `vscode`: direct (`codemode: false`) `context`, `diagnostics`, `reveal`,
    `terminal_output` → `vscode_*`; Code Mode only (`codemode: true`) `lsp`, `code_actions`, `format`
    → `tools.vscode.*`.
  - `context` hook: no window → delete the direct `vscode_*` tools; window → push the VS Code system
    section.
  - `prompt` hook: automatic context as session instruction entry `vscode` (full current summary),
    replaced only when the editor key or failed command changes; removed when there is no window or
    auto context is off. OpenCode renders it as `<context key="vscode">` and announces updates as a
    `<system-update>` message, so the system prompt stays cacheable.
- **Positions**: all tool input and output is 1-based.

## Source files

- `src/extension.ts` — activation, bridge, window registration, commands
- `src/window.ts` — writes/updates/removes this window's registry entry (with terminal pids)
- `src/opencode.ts` / `src/_resolve.ts` — binary lookup (setting, workspace `node_modules/.bin`,
  `~/.opencode/bin`, other global dirs, `PATH`) and install prompt
- `src/terminal.ts` — terminal creation and placement, launch cwd, optional editor-group lock
- `src/constants.ts` — terminal title `OpenCode`, marker env var `OPENCODE_VSCODE_TERMINAL` (defined in
  `plugin/registry.ts`)
- `src/bridge/*` — same as pi-vscode: `server.ts`, `handlers.ts` (RPC methods `getContextSummary`,
  `getContext`, `getDiagnostics`, `reveal`, `getTerminalOutput`, `getTerminalCommands`, `lsp`,
  `codeActions`, `format`), `format.ts`, `serialize.ts`, `terminal-buffer.ts`, `terminal-output.ts`,
  `reveal.ts`, `state.ts`, `types.ts`, `utils.ts`. The footer (`getStatus`) and session restore
  (`reportTerminalSession`) were removed
- `plugin/` — OpenCode plugin package (`index.ts` server part, `tui.ts` TUI part, `registry.ts`, own
  `package.json`, `tsconfig.json`)
- `test/*.test.ts` — vitest (`_resolve`, `format`, `terminal-buffer`, `registry`)
- `test/e2e/` — manual harnesses (isolated VS Code; `opencode run` with mock bridge and request dump)

## Contributions

- Command `opencode-vscode.open` in `editor/title` (navigation group) with the official OpenCode
  icons (`assets/button-*.svg`, from `sst-dev.opencode`, MIT), keybinding `Ctrl+Esc` (`Cmd+Esc` on
  macOS). `opencode-vscode.openInNewWindow`. No status bar item.
- Settings: `opencode-vscode.path`, `.lockEditorGroup`, `.autoContext`, `.terminalOutput.enabled`,
  `.terminalOutput.ignoreCommands`.

## Build

- Extension source is ESM, bundled with rolldown to `dist/extension.cjs` (external: vscode); it
  bundles `plugin/registry.ts` too. The plugin ships as TypeScript (OpenCode runs it with Bun).
- `@opencode/plugin` is a devDependency for type checking; the plugin's own `package.json` depends on
  `latest`.
- `pnpm build` / `pnpm dev` / `pnpm package` / `pnpm test` (lint + typecheck of extension and plugin
  - vitest).

## Pre-commit checks

- `pnpm fmt`
- `pnpm typecheck`
- `npx vitest run` when touching `format.ts`, `terminal-buffer.ts`, `_resolve.ts` or `registry.ts`
- Keep `version` in `package.json` and `plugin/package.json` equal.
