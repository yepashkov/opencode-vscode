import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  matchWindow,
  readTerminals,
  readWindows,
  removeTerminal,
  removeWindow,
  writeTerminal,
  writeWindow,
  type TerminalEntry,
  type WindowEntry,
} from "../plugin/registry.ts";

const entry = (pid: number, terminals: number[], focusedAt = 0): WindowEntry => ({
  pid,
  url: `http://127.0.0.1:${pid}`,
  token: "t",
  folders: ["/p"],
  terminals,
  focusedAt,
});

const terminal = (pid: number, ppid: number, sessions: string[]): TerminalEntry => ({
  pid,
  ppid,
  sessions,
});

describe("matchWindow", () => {
  it("matches the window whose terminal runs the TUI with the session", () => {
    const a = entry(1, [100]);
    const b = entry(2, [200]);
    const terminals = [terminal(100, 99, ["s1"]), terminal(201, 200, ["s2", "s3"])];
    expect(matchWindow([a, b], terminals, ["s1"])).toBe(a);
    expect(matchWindow([a, b], terminals, ["s3"])).toBe(b);
  });

  it("matches any session in the parent chain", () => {
    const a = entry(1, [100]);
    expect(matchWindow([a], [terminal(100, 1, ["root"])], ["child", "root"])).toBe(a);
  });

  it("ignores sessions not open in a VS Code terminal", () => {
    expect(matchWindow([entry(1, [100])], [terminal(100, 1, ["s1"])], ["s9"])).toBeUndefined();
    expect(matchWindow([entry(1, [100])], [], ["s1"])).toBeUndefined();
    expect(matchWindow([entry(1, [])], [terminal(100, 1, ["s1"])], ["s1"])).toBeUndefined();
  });

  it("breaks ties by the most recent focus", () => {
    const older = entry(1, [100], 1);
    const newer = entry(2, [200], 2);
    const terminals = [terminal(100, 1, ["s1"]), terminal(200, 1, ["s1"])];
    expect(matchWindow([older, newer], terminals, ["s1"])).toBe(newer);
    expect(matchWindow([newer, older], terminals, ["s1"])).toBe(newer);
  });
});

describe("registry files", () => {
  it("writes, reads and removes windows, pruning dead processes", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "opencode-vscode-"));
    writeWindow(entry(process.pid, []), dir);
    writeFileSync(path.join(dir, "999999999.json"), JSON.stringify(entry(999999999, [])));
    expect(readWindows(dir).map((item) => item.pid)).toEqual([process.pid]);
    expect(readdirSync(dir)).toEqual([`${process.pid}.json`]);
    removeWindow(process.pid, dir);
    expect(readWindows(dir)).toEqual([]);
  });

  it("writes, reads and removes terminals, pruning dead processes", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "opencode-vscode-"));
    writeTerminal(terminal(process.pid, 1, ["s1"]), dir);
    writeFileSync(path.join(dir, "999999999.json"), JSON.stringify(terminal(999999999, 1, [])));
    expect(readTerminals(dir)).toEqual([terminal(process.pid, 1, ["s1"])]);
    removeTerminal(process.pid, dir);
    expect(readTerminals(dir)).toEqual([]);
  });
});
