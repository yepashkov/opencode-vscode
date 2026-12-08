#!/usr/bin/env bash
# Runs `opencode run` in a scratch project that loads the plugin, with a mock VS Code bridge.
# Usage: run.sh [prompt]   (model: $E2E_MODEL, default anthropic/claude-haiku-4-5)
set -euo pipefail

repo="$(cd "$(dirname "$0")/../../.." && pwd)"
dir="${E2E_DIR:-/tmp/opencode/e2e}"
model="${E2E_MODEL:-anthropic/claude-haiku-4-5}"
prompt="${1:-Call vscode_context once, then in execute call tools.vscode.lsp({ op: \"references\", file: \"src/app.ts\", line: 3, character: 5 }). Reply with both results verbatim.}"

rm -rf "$dir"
mkdir -p "$dir/proj/.opencode/plugins" "$dir/proj/src"
printf 'export const a = 1;\n' >"$dir/proj/src/app.ts"
cp "$repo/test/e2e/opencode/dump-plugin.ts" "$dir/proj/.opencode/plugins/dump.ts"
ln -s "$repo/node_modules" "$dir/proj/.opencode/node_modules"
printf '{ "plugins": ["%s/plugin"] }\n' "$repo" >"$dir/proj/.opencode/opencode.jsonc"

export E2E_DUMP="$dir/requests.jsonl"
node "$repo/test/e2e/opencode/mock-bridge.mjs" "$dir/proj" "$dir/bridge.log" &
bridge=$!
export E2E_BRIDGE_PID=$bridge
trap 'kill $bridge 2>/dev/null || true' EXIT
sleep 1

cd "$dir/proj"
opencode run --standalone --auto --model "$model" "$prompt" | tee "$dir/out.txt"

# Second turn in the same session after the cursor moved: the context entry should be replaced.
if [ -n "${E2E_SECOND:-}" ]; then
  echo 7 >"$dir/bridge.log.line"
  opencode run --standalone --continue --auto --model "$model" "$E2E_SECOND" | tee -a "$dir/out.txt"
fi

echo "== bridge calls"
cat "$dir/bridge.log"
echo "== requests: $E2E_DUMP"
