# opencode-vscode

A VS Code extension and OpenCode plugin that connect [OpenCode](https://opencode.ai/) (V2) to the
editor. It is the OpenCode counterpart of [yepashkov/pi-vscode](https://github.com/yepashkov/pi-vscode)
and shares most of its editor bridge. Not published to any marketplace.

1. **Opens OpenCode** in a VS Code terminal tab from the OpenCode icon at the top right of the editor,
   the `OpenCode: Open` command or `Ctrl+Esc`.
2. **Connects OpenCode to the editor**, so the agent knows which file, selection, diagnostics and
   terminal errors you are looking at, and can use VS Code's language features.

## How it works

OpenCode runs agents and plugins in one shared background service, not in the terminal. So the
extension and the plugin meet through a small registry:

- Each VS Code window starts a localhost HTTP bridge with a random token and writes
  `~/.local/state/opencode-vscode/windows/<pid>.json` with the bridge address, token, workspace
  folders and the process ids of its terminals. The file is removed when the window closes; stale files are pruned.
- The OpenCode terminal opened by the extension gets `OPENCODE_VSCODE_TERMINAL`. The plugin's TUI part
  runs there and writes `~/.local/state/opencode-vscode/terminals/<pid>.json` with the sessions it
  has open. In other terminals and in OpenCode Desktop it does nothing.
- The plugin, running in the OpenCode service, uses VS Code only for sessions open in such a
  terminal (and their subagent sessions). If two windows have the session open, the most recently
  focused one wins.
- Other sessions (Desktop, plain terminals, `opencode run`) get no `vscode_*` tools and no VS Code instructions,
  even in a folder that is open in VS Code.

## Install

Both parts are needed. Uninstall the official extension first, since it uses the same shortcut:
`code --uninstall-extension sst-dev.opencode`.

The VS Code extension, from the latest GitHub Release (needs the `gh` CLI):

```bash
gh release download -R yepashkov/opencode-vscode -p '*.vsix' --clobber
code --install-extension opencode-vscode-*.vsix --force
```

The OpenCode plugin, which then updates itself when new release tags appear:

```bash
opencode plugin add 'github:yepashkov/opencode-vscode#semver:^0.1.0::path:plugin'
```

Then reload the VS Code window.

## Commands

| Command                        | Keybinding | Description                                           |
| ------------------------------ | ---------- | ----------------------------------------------------- |
| `OpenCode: Open`               | `Ctrl+Esc` | Open an OpenCode terminal beside the editor           |
| `OpenCode: Open in New Window` | —          | Open an OpenCode terminal and move it to a new window |

New terminals start in the workspace folder of the active file (falling back to the first
workspace folder). They survive a window reload like other VS Code terminals.

## Settings

| Setting                                         | Default | Description                                                                  |
| ----------------------------------------------- | ------- | ---------------------------------------------------------------------------- |
| `opencode-vscode.path`                          | `""`    | Absolute path to the `opencode` binary. Empty means auto-detect              |
| `opencode-vscode.lockEditorGroup`               | `false` | Lock the editor group after opening OpenCode in it                           |
| `opencode-vscode.autoContext`                   | `true`  | Give OpenCode a short editor summary with each prompt (see below)            |
| `opencode-vscode.terminalOutput.enabled`        | `true`  | Record recent commands and output from VS Code shell terminals (memory only) |
| `opencode-vscode.terminalOutput.ignoreCommands` | `[]`    | Commands never recorded, matched against the first word (e.g. `ssh`, `op`)   |

## What the agent gets

Output is compact text with workspace-relative paths, 1-based `L12:5` positions and results grouped
by file. Long results end with `+N more`.

### Automatic context

When you send a prompt, the plugin stores a session context entry like this:

```
[VS Code] active: src/agent.py · selection L11 (1 line, 12s ago) · 2 errors, 0 warnings
```

A selection of up to 20 lines and 2 KB is included as a fenced block. If a command in a VS Code
terminal failed in the last 30 minutes and is still the latest command in that terminal, a second
line names it. The entry is replaced only when the editor state changes; OpenCode announces the new
value before your message and keeps the system prompt unchanged, so prompt caching still works.

### Tools declared to the model

| Tool                     | What it does                                                                                                                                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vscode_context`         | Workspace folders, active file, exact selection (with text) or cursor, open editors with unsaved flags and counts                                   |
| `vscode_diagnostics`     | `{ file?, scope?: active \| open \| workspace, severity?: error \| warning \| all }`. Default: active file, errors and warnings                     |
| `vscode_reveal`          | `{ file, ranges: [{ start, end?, label? }] }`. Opens the file outside the terminal's group, selects the first range, highlights all ranges for 60 s |
| `vscode_terminal_output` | Recent shell commands with exit codes, plus the output of one (`id`, else the last failed, else the latest)                                         |

### Code Mode tools (`vscode` namespace)

Called from OpenCode's `execute` tool, e.g.
`await tools.vscode.lsp({ op: "references", file: "src/a.ts", line: 3, character: 5 })`.

| Tool           | What it does                                                                                                                                                                                              |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lsp`          | `op`: `definition`, `type_definition`, `implementation`, `declaration`, `references`, `hover` (at `file`/`line`/`character`, defaulting to the cursor), `document_symbols`, `workspace_symbols` (`query`) |
| `code_actions` | `{ action: "list", file, range? }` returns short ids (`a1`, …). `{ action: "apply", id }` applies one                                                                                                     |
| `format`       | `{ file, range? }` runs the VS Code formatter                                                                                                                                                             |

Code actions and formatting save files that had no unsaved changes before, so the disk matches what
OpenCode reads. A code action whose command opens a picker returns after 5 seconds.

## Terminal output

Commands are recorded through VS Code's shell integration API (on by default for bash, zsh, fish and
pwsh), from the moment the extension starts: the last 20 commands per terminal and the last 200 lines
of each, ANSI stripped, in memory only. Full-screen programs (`vim`, `less`, `htop`) are marked
`fullscreen: output not recorded`. OpenCode's own terminals run without a shell and are never recorded.

## Development

```bash
pnpm build      # bundle to dist/extension.cjs
pnpm test       # lint + typecheck (extension and plugin) + vitest
pnpm fmt        # oxlint --fix + oxfmt
pnpm package    # .vsix
```

To try plugin changes locally, point the global OpenCode config at the checkout:
`"plugins": ["/path/to/opencode-vscode/plugin"]`. Manual end-to-end harnesses are in
[test/e2e/README.md](test/e2e/README.md).

## Releasing

Bump `version` in `package.json` and `plugin/package.json`, commit, then tag and push:

```bash
git tag v0.1.1 && git push origin main v0.1.1
```

CI builds the `.vsix` and attaches it to a GitHub Release. The tag must match `package.json`.

## License

MIT. The OpenCode icons come from the [official OpenCode extension](https://github.com/anomalyco/opencode)
(MIT).
