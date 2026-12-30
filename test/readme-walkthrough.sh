#!/usr/bin/env bash
# Replay every README shell block using the supplied package archive.
set -euo pipefail

repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
archive=$(realpath -- "${1:?Pass a pm-memory npm tarball}")
test -f "$archive"
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT

mkdir "$scratch/project" "$scratch/isolated-home"
export HOME="$scratch/isolated-home" XDG_CONFIG_HOME="$scratch/config"
export XDG_DATA_HOME="$scratch/data" XDG_CACHE_HOME="$scratch/cache"
export PM_PATH="$scratch/project/.agents/pm" PM_TELEMETRY_DISABLED=1 PM_SENTRY_DISABLED=1
export PM_GLOBAL_PATH="$scratch/global"
export NPM_CONFIG_USERCONFIG=/dev/null
unset NPM_TOKEN NODE_AUTH_TOKEN NPM_MEDIA_SERVER

npm_bin=$(command -v npm)
npx_bin=$(command -v npx)
npm() {
  local arg
  local args=()
  for arg in "$@"; do
    case "$arg" in
      pm-memory) args+=("$archive") ;;
      @unbrained/pm-cli@*) args+=("@unbrained/pm-cli@2026.12.29") ;;
      *) args+=("$arg") ;;
    esac
  done
  timeout 60s "$npm_bin" "${args[@]}"
}
npx() { timeout 30s "$npx_bin" "$@"; }

timeout 5s node --input-type=module - "$repo/README.md" <<'JS' > "$scratch/steps.sh"
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readme = readFileSync(process.argv[2], 'utf8').replaceAll('\r\n', '\n');
const blocks = [...readme.matchAll(/^```(?:sh|bash)\n([\s\S]*?)^```$/gm)];
assert.ok(blocks.length > 0, 'No README shell blocks found');
console.log(blocks.map((block, index) => `printf '%s\\n' 'README block ${index + 1}'\n${block[1]}`).join('\n'));
JS

cd "$scratch/project"
source "$scratch/steps.sh"

printf '%s' "$export_receipt" | timeout 5s node --input-type=module -e '
  import assert from "node:assert/strict";
  import { readFileSync } from "node:fs";
  const receipt = JSON.parse(readFileSync(0, "utf8"));
  const manifest = JSON.parse(readFileSync("policy-copy/pm-memory-policy.json", "utf8"));
  assert.deepEqual(receipt.skipped, [{ slug: "release-policy", reason: "Consent-managed source" }]);
  assert.deepEqual(manifest.guidance.map(row => row.slug), ["standing-policy"]);
'
pm memory get standing-policy --json | timeout 5s node --input-type=module -e '
  import assert from "node:assert/strict";
  import { readFileSync } from "node:fs";
  const memory = JSON.parse(readFileSync(0, "utf8"));
  assert.match(memory.body, /Review the release receipt before sharing\./);
  assert.equal(memory.pinned, true);
'
printf '%s\n' 'README walkthrough passed in one tracker.'
