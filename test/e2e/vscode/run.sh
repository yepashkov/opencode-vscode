#!/usr/bin/env bash
# Run a bridge end-to-end test in an isolated VS Code instance (separate user-data dir, so it works
# while your normal VS Code is open). Usage: test/e2e/vscode/run.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
export E2E_DIR="${E2E_DIR:-/tmp/vscode-e2e}"
E="$E2E_DIR"

rm -rf "$E/ws" "$E/out.txt" "$E/opencode-env.json"
mkdir -p "$E/ws/src" "$E/user-data/User" "$E/exts"

cat > "$E/ws/tsconfig.json" <<'JSON'
{ "compilerOptions": { "strict": true, "target": "es2022", "module": "esnext" }, "include": ["src"] }
JSON
cat > "$E/ws/src/util.ts" <<'TS'
export function greet(name: string): string {
  return `hello ${name}`;
}

export const answer = 42;
TS
cat > "$E/ws/src/main.ts" <<'TS'
import { greet } from "./util";

const message: number = greet("world");
console.log(message, missingName);
greet("again");
function   ugly( x:number ){return x+1}
TS

# A fake `opencode` that records its cwd, args and marker env var, then idles.
cat > "$E/fake-opencode.sh" <<SH
#!/usr/bin/env bash
node -e 'require("fs").writeFileSync("$E/opencode-env.json", JSON.stringify({marker: process.env.OPENCODE_VSCODE_TERMINAL, cwd: process.cwd(), args: process.argv.slice(1)}))' -- "\$@"
sleep 600
SH
chmod +x "$E/fake-opencode.sh"

cat > "$E/user-data/User/settings.json" <<JSON
{
  "opencode-vscode.path": "$E/fake-opencode.sh",
  "terminal.integrated.defaultProfile.linux": "bash",
  "terminal.integrated.shellIntegration.enabled": true,
  "security.workspace.trust.enabled": false,
  "workbench.startupEditor": "none",
  "telemetry.telemetryLevel": "off"
}
JSON

(cd "$ROOT" && pnpm build >/dev/null)
OUT="$E/out.txt"
code --user-data-dir="$E/user-data" --extensions-dir="$E/exts" \
  --extensionDevelopmentPath="$ROOT" --extensionTestsPath="$ROOT/test/e2e/vscode/bridge.cjs" "$E/ws" \
  >/dev/null 2>&1 || true

for _ in $(seq 1 180); do
  grep -q "===== RESULT" "$OUT" 2>/dev/null && break
  sleep 1
done
cat "$OUT"
grep -q "===== RESULT" "$OUT" && grep -A1 "===== RESULT" "$OUT" | grep -q OK
