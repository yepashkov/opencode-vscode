// Window registry shared by the VS Code extension (writer) and the OpenCode plugin (reader).
// Each VS Code window writes one file with its bridge address and workspace folders. The plugin
// picks the window whose folder contains a session's directory.

import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export interface WindowEntry {
  /** Extension host process id; also the file name. */
  pid: number;
  url: string;
  token: string;
  folders: string[];
  /** Date.now() when the window last gained focus, 0 if never. */
  focusedAt: number;
}

export function registryDir(home: string = homedir()): string {
  return path.join(home, ".local", "state", "opencode-vscode", "windows");
}

export function writeWindow(entry: WindowEntry, dir: string = registryDir()): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${entry.pid}.json`);
  const temp = `${file}.tmp`;
  writeFileSync(temp, JSON.stringify(entry), { mode: 0o600 });
  renameSync(temp, file);
}

export function removeWindow(pid: number, dir: string = registryDir()): void {
  rmSync(path.join(dir, `${pid}.json`), { force: true });
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Live windows. Files of processes that no longer exist are deleted. */
export function readWindows(dir: string = registryDir()): WindowEntry[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const entries: WindowEntry[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    try {
      const entry = JSON.parse(readFileSync(path.join(dir, name), "utf8")) as WindowEntry;
      if (!isAlive(entry.pid)) {
        rmSync(path.join(dir, name), { force: true });
        continue;
      }
      entries.push(entry);
    } catch {}
  }
  return entries;
}

function isWithin(parent: string, child: string, api: typeof path.posix): boolean {
  const relative = api.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !api.isAbsolute(relative));
}

/**
 * The window for a session directory. A window whose folder contains the directory beats one
 * whose folder is inside it; then the deepest folder wins; then the most recently focused window.
 */
export function matchWindow(
  entries: readonly WindowEntry[],
  directory: string,
  api: typeof path.posix = path,
): WindowEntry | undefined {
  let best: { entry: WindowEntry; rank: [number, number, number] } | undefined;
  for (const entry of entries) {
    for (const folder of entry.folders) {
      let rank: [number, number, number] | undefined;
      if (isWithin(folder, directory, api)) rank = [2, folder.length, entry.focusedAt];
      else if (isWithin(directory, folder, api)) rank = [1, -folder.length, entry.focusedAt];
      if (rank && (!best || compareRanks(rank, best.rank) > 0)) best = { entry, rank };
    }
  }
  return best?.entry;
}

function compareRanks(a: [number, number, number], b: [number, number, number]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}
