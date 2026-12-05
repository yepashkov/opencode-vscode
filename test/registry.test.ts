import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  matchWindow,
  readWindows,
  removeWindow,
  writeWindow,
  type WindowEntry,
} from "../plugin/registry.ts";

const entry = (pid: number, folders: string[], focusedAt = 0): WindowEntry => ({
  pid,
  url: `http://127.0.0.1:${pid}`,
  token: "t",
  folders,
  focusedAt,
});

describe("matchWindow", () => {
  it("matches a directory inside a workspace folder", () => {
    const a = entry(1, ["/p/a"]);
    const b = entry(2, ["/p/b"]);
    expect(matchWindow([a, b], "/p/b/src")).toBe(b);
    expect(matchWindow([a, b], "/p/b")).toBe(b);
  });

  it("does not match sibling folders with a shared prefix", () => {
    expect(matchWindow([entry(1, ["/p/a"])], "/p/ab")).toBeUndefined();
  });

  it("prefers the deepest containing folder", () => {
    const outer = entry(1, ["/p"], 100);
    const inner = entry(2, ["/p/a"], 1);
    expect(matchWindow([outer, inner], "/p/a/src")).toBe(inner);
  });

  it("prefers containing folders over folders inside the directory", () => {
    const child = entry(1, ["/p/a/sub"], 100);
    const parent = entry(2, ["/p"], 1);
    expect(matchWindow([child, parent], "/p/a")).toBe(parent);
    expect(matchWindow([child], "/p/a")).toBe(child);
  });

  it("breaks ties by the most recent focus", () => {
    const older = entry(1, ["/p/a"], 1);
    const newer = entry(2, ["/p/a"], 2);
    expect(matchWindow([older, newer], "/p/a")).toBe(newer);
    expect(matchWindow([newer, older], "/p/a")).toBe(newer);
  });

  it("handles windows paths", () => {
    const a = entry(1, ["C:\\work\\repo"]);
    expect(matchWindow([a], "C:\\work\\repo\\src", path.win32)).toBe(a);
    expect(matchWindow([a], "C:\\work\\repo2", path.win32)).toBeUndefined();
  });
});

describe("registry files", () => {
  it("writes, reads and removes entries, pruning dead processes", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "opencode-vscode-"));
    writeWindow(entry(process.pid, ["/p/a"]), dir);
    writeFileSync(path.join(dir, "999999999.json"), JSON.stringify(entry(999999999, ["/p/b"])));
    expect(readWindows(dir).map((item) => item.pid)).toEqual([process.pid]);
    expect(readdirSync(dir)).toEqual([`${process.pid}.json`]);
    removeWindow(process.pid, dir);
    expect(readWindows(dir)).toEqual([]);
  });
});
