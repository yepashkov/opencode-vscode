import { constants } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveOpencodeBinary } from "../src/_resolve.ts";

function mockAccess(existing: Set<string>) {
  return (path: string, _mode: number) => {
    if (!existing.has(path)) throw new Error("ENOENT");
  };
}

describe("resolveOpencodeBinary", () => {
  it("returns custom path when configured", () => {
    expect(resolveOpencodeBinary({ customPath: "/custom/opencode" })).toBe("/custom/opencode");
  });

  it("resolves custom path to .cmd on windows when extensionless", () => {
    const customPath = "C:\\nvm4w\\nodejs\\opencode";
    const cmdPath = "C:\\nvm4w\\nodejs\\opencode.cmd";
    const result = resolveOpencodeBinary({
      customPath,
      platform: "win32",
      access: mockAccess(new Set([cmdPath])),
    });
    expect(result).toBe(cmdPath);
  });

  it("resolves custom path to .exe on windows when .cmd absent", () => {
    const customPath = "C:\\nvm4w\\nodejs\\opencode";
    const exePath = "C:\\nvm4w\\nodejs\\opencode.exe";
    const result = resolveOpencodeBinary({
      customPath,
      platform: "win32",
      access: mockAccess(new Set([exePath])),
    });
    expect(result).toBe(exePath);
  });

  it("returns custom path as-is on windows when it already has .cmd extension", () => {
    const customPath = "C:\\nvm4w\\nodejs\\opencode.cmd";
    const result = resolveOpencodeBinary({
      customPath,
      platform: "win32",
      access: mockAccess(new Set()),
    });
    expect(result).toBe(customPath);
  });

  it("returns custom path as-is on windows when no variant found", () => {
    const customPath = "C:\\nvm4w\\nodejs\\opencode";
    const result = resolveOpencodeBinary({
      customPath,
      platform: "win32",
      access: mockAccess(new Set()),
    });
    expect(result).toBe(customPath);
  });

  it("returns custom path as-is on windows when it has any extension", () => {
    const customPath = "C:\\nvm4w\\nodejs\\opencode.bat";
    const result = resolveOpencodeBinary({
      customPath,
      platform: "win32",
      access: mockAccess(new Set()),
    });
    expect(result).toBe(customPath);
  });

  it("does not resolve custom path extensions on unix", () => {
    const customPath = "/usr/local/bin/opencode";
    const result = resolveOpencodeBinary({
      customPath,
      platform: "linux",
      access: mockAccess(new Set()),
    });
    expect(result).toBe(customPath);
  });

  it("finds opencode in workspace node_modules/.bin on unix", () => {
    const wsDir = "/projects/myapp";
    const piPath = join(wsDir, "node_modules", ".bin", "opencode");
    const result = resolveOpencodeBinary({
      platform: "linux",
      workspaceDirs: [wsDir],
      access: mockAccess(new Set([piPath])),
      pathEnv: "",
    });
    expect(result).toBe(piPath);
  });

  it("finds opencode.cmd in workspace node_modules/.bin on windows", () => {
    const wsDir = "C:\\Users\\dev\\project";
    const piCmd = join(wsDir, "node_modules", ".bin", "opencode.cmd");
    const result = resolveOpencodeBinary({
      platform: "win32",
      workspaceDirs: [wsDir],
      access: mockAccess(new Set([piCmd])),
      pathEnv: "",
    });
    expect(result).toBe(piCmd);
  });

  it("finds opencode in well-known global paths on unix", () => {
    const home = "/home/user";
    const bunPath = `${home}/.bun/bin/opencode`;
    const result = resolveOpencodeBinary({
      platform: "linux",
      home,
      workspaceDirs: [],
      access: mockAccess(new Set([bunPath])),
      pathEnv: "",
    });
    expect(result).toBe(bunPath);
  });

  it("finds opencode.cmd in APPDATA\\npm on windows", () => {
    const appData = "C:\\Users\\dev\\AppData\\Roaming";
    const piCmd = join(appData, "npm", "opencode.cmd");
    const result = resolveOpencodeBinary({
      platform: "win32",
      home: "C:\\Users\\dev",
      appData,
      localAppData: "",
      workspaceDirs: [],
      access: mockAccess(new Set([piCmd])),
      pathEnv: "",
    });
    expect(result).toBe(piCmd);
  });

  it("finds opencode.cmd in LOCALAPPDATA\\pnpm on windows", () => {
    const localAppData = "C:\\Users\\dev\\AppData\\Local";
    const piCmd = join(localAppData, "pnpm", "opencode.cmd");
    const result = resolveOpencodeBinary({
      platform: "win32",
      home: "C:\\Users\\dev",
      appData: "",
      localAppData,
      workspaceDirs: [],
      access: mockAccess(new Set([piCmd])),
      pathEnv: "",
    });
    expect(result).toBe(piCmd);
  });

  it("falls back to 'opencode' on windows when nothing found", () => {
    const result = resolveOpencodeBinary({
      platform: "win32",
      home: "C:\\Users\\dev",
      appData: "",
      localAppData: "",
      workspaceDirs: [],
      access: mockAccess(new Set()),
      pathEnv: "",
    });
    expect(result).toBe("opencode");
  });

  it("finds opencode in PATH on unix", () => {
    const piPath = join("/usr/local/bin", "opencode");
    const result = resolveOpencodeBinary({
      platform: "linux",
      home: "/home/user",
      workspaceDirs: [],
      access: mockAccess(new Set([piPath])),
      pathEnv: "/usr/bin:/usr/local/bin",
    });
    expect(result).toBe(piPath);
  });

  it("finds opencode.cmd in PATH on windows", () => {
    const piCmd = join("C:\\Users\\dev\\scoop\\apps\\nodejs\\current\\bin", "opencode.cmd");
    const result = resolveOpencodeBinary({
      platform: "win32",
      home: "C:\\Users\\dev",
      workspaceDirs: [],
      access: mockAccess(new Set([piCmd])),
      pathEnv: "C:\\Windows\\system32;C:\\Users\\dev\\scoop\\apps\\nodejs\\current\\bin",
    });
    expect(result).toBe(piCmd);
  });

  it("uses F_OK on windows, X_OK on unix", () => {
    const modes: number[] = [];
    const access = (path: string, mode: number) => {
      modes.push(mode);
      if (path.includes("opencode")) return;
      throw new Error("ENOENT");
    };

    resolveOpencodeBinary({
      platform: "win32",
      workspaceDirs: [],
      pathEnv: "C:\\bin",
      access,
    });
    expect(modes.every((m) => m === constants.F_OK)).toBe(true);

    modes.length = 0;
    resolveOpencodeBinary({
      platform: "linux",
      workspaceDirs: [],
      pathEnv: "/usr/bin",
      access,
    });
    expect(modes.every((m) => m === constants.X_OK)).toBe(true);
  });

  it("falls back to 'opencode' when nothing found", () => {
    const result = resolveOpencodeBinary({
      platform: "linux",
      home: "/home/user",
      workspaceDirs: [],
      access: mockAccess(new Set()),
      pathEnv: "/usr/bin:/usr/local/bin",
    });
    expect(result).toBe("opencode");
  });
});
