# End-to-end harnesses

Manual checks that need a real VS Code or a real OpenCode. They are not part of `pnpm test`.

## `vscode/run.sh`

Builds the extension and runs it in an isolated VS Code instance (its own `--user-data-dir`, so
your normal window is untouched). `opencode-vscode.path` points to a fake `opencode` that records
its cwd, and the test script reads this window's registry entry and calls the bridge over HTTP the
way the plugin does: context, diagnostics, LSP, reveal, code actions, format, terminal recording in
bash.

Output goes to `$E2E_DIR/out.txt` (default `/tmp/vscode-e2e`). The script exits non-zero unless the
last section is `RESULT OK`. Most checks are by eye.

## `opencode/run.sh [prompt]`

Runs `opencode run --standalone` with a real model (`$E2E_MODEL`, default Claude Haiku 4.5) in a
scratch project that loads `plugin/`, with a mock bridge registered for that project. `opencode
run` has no TUI, so the test plugin publishes new sessions as open in the mock bridge's terminal. A test-only
plugin (`dump-plugin.ts`) appends every model request to `$E2E_DIR/requests.jsonl` (default
`/tmp/opencode/e2e`), so you can check the declared tools, the VS Code system section and the
`vscode` context entry. Set `E2E_SECOND="…"` to send a second prompt in the same session after the
mock cursor moves; the entry update then appears as a `<system-update>` message.
