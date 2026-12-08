// Registry shared by the VS Code extension, the OpenCode TUI plugin and the OpenCode server plugin.
// Each VS Code window writes one file with its bridge address and the process ids of its terminals.
// Each OpenCode TUI running in a VS Code OpenCode terminal writes one file with its process ids and
// the sessions it has open. The server plugin uses VS Code only for those sessions, so sessions
// driven from other clients (Desktop, plain terminals) never reach the editor.

import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

/** Set by the extension on OpenCode terminals. */
export const TERMINAL_ENV = "OPENCODE_VSCODE_TERMINAL";

export interface WindowEntry {
  /** Extension host process id; also the file name. */
  pid: number;
  url: string;
  token: string;
  folders: string[];
  /** Process ids of this window's terminals (shell processes). */
  terminals?: number[];
  /** Date.now() when the window last gained focus, 0 if never. */
  focusedAt: number;
}

export interface TerminalEntry {
  /** OpenCode TUI process id; also the file name. */
  pid: number;
  /** Parent process id, in case the terminal's shell process is a launcher. */
  ppid: number;
  /** Session ids open in this TUI, with their root sessions. */
  sessions: string[];
}

function stateDir(home: string): string {
  return path.join(home, ".local", "state", "opencode-vscode");
}

export function registryDir(home: string = homedir()): string {
  return path.join(stateDir(home), "windows");
}

export function terminalsDir(home: string = homedir()): string {
  return path.join(stateDir(home), "terminals");
}

function writeEntry(dir: string, entry: { pid: number }): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${entry.pid}.json`);
  const temp = `${file}.tmp`;
  writeFileSync(temp, JSON.stringify(entry), { mode: 0o600 });
  renameSync(temp, file);
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Entries of live processes. Files of processes that no longer exist are deleted. */
function readEntries<T extends { pid: number }>(dir: string): T[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const entries: T[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    try {
      const entry = JSON.parse(readFileSync(path.join(dir, name), "utf8")) as T;
      if (!isAlive(entry.pid)) {
        rmSync(path.join(dir, name), { force: true });
        continue;
      }
      entries.push(entry);
    } catch {}
  }
  return entries;
}

export function writeWindow(entry: WindowEntry, dir: string = registryDir()): void {
  writeEntry(dir, entry);
}

export function removeWindow(pid: number, dir: string = registryDir()): void {
  rmSync(path.join(dir, `${pid}.json`), { force: true });
}

export function readWindows(dir: string = registryDir()): WindowEntry[] {
  return readEntries<WindowEntry>(dir);
}

export function writeTerminal(entry: TerminalEntry, dir: string = terminalsDir()): void {
  writeEntry(dir, entry);
}

export function removeTerminal(pid: number, dir: string = terminalsDir()): void {
  rmSync(path.join(dir, `${pid}.json`), { force: true });
}

export function readTerminals(dir: string = terminalsDir()): TerminalEntry[] {
  return readEntries<TerminalEntry>(dir);
}

/**
 * The window for a session, given the session and its ancestors: one whose terminal runs a TUI that
 * has any of them open. If several windows match, the most recently focused one wins.
 */
export function matchWindow(
  windows: readonly WindowEntry[],
  terminals: readonly TerminalEntry[],
  sessionIDs: readonly string[],
): WindowEntry | undefined {
  const pids = new Set<number>();
  for (const entry of terminals) {
    if (!entry.sessions.some((id) => sessionIDs.includes(id))) continue;
    pids.add(entry.pid);
    pids.add(entry.ppid);
  }
  let best: WindowEntry | undefined;
  for (const window of windows) {
    const owns = window.terminals?.some((pid) => pids.has(pid));
    if (owns && (!best || window.focusedAt > best.focusedAt)) best = window;
  }
  return best;
}
