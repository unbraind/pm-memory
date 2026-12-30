/** Replay every README shell block using the supplied package archive. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { npmEnvironment } from '../scripts/environment.ts';

const supplied = process.argv[2];
assert.ok(supplied, 'Pass a pm-memory npm tarball');
const archive = resolve(supplied);
assert.ok(statSync(archive).isFile(), 'Pass a regular package archive');
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const blocks = [...readme.matchAll(/^```(?:sh|bash)\n([\s\S]*?)^```$/gm)];
assert.ok(blocks.length > 0, 'No README shell blocks found');

const scratch = mkdtempSync(join(tmpdir(), 'pm-memory-readme-'));
try {
  const project = join(scratch, 'project');
  const home = join(scratch, 'isolated-home');
  mkdirSync(project);
  mkdirSync(home);
  const env = {
    ...npmEnvironment(process.env),
    HOME: home,
    XDG_CONFIG_HOME: join(scratch, 'config'),
    XDG_DATA_HOME: join(scratch, 'data'),
    XDG_CACHE_HOME: join(scratch, 'cache'),
    PM_PATH: join(project, '.agents/pm'),
    PM_GLOBAL_PATH: join(scratch, 'global'),
    PM_TELEMETRY_DISABLED: '1',
    PM_SENTRY_DISABLED: '1',
    PM_MEMORY_README_ARCHIVE: archive,
  };
  // Use the same install command with the artifact under test and the pinned host.
  const launcher = `
npm() {
  local arg
  local args=()
  for arg in "$@"; do
    case "$arg" in
      pm-memory) args+=("$PM_MEMORY_README_ARCHIVE") ;;
      @unbrained/pm-cli@*) args+=("@unbrained/pm-cli@2026.12.29") ;;
      *) args+=("$arg") ;;
    esac
  done
  timeout 60s npm "\${args[@]}"
}
npx() { timeout 30s npx "$@"; }
`;
  const steps = blocks.map((block, index) => `printf '%s\\n' 'README block ${index + 1}'\n${block[1]}`).join('\n');
  const verifyInputs = `printf '%s' "$export_receipt" > export-receipt.json\npm memory get standing-policy --json > restored-memory.json\n`;
  const replay = spawnSync('bash', ['-e', '-o', 'pipefail', '-s'], {
    input: [launcher, steps, verifyInputs].join('\n'),
    cwd: project, env, timeout: 125_000, stdio: ['pipe', 'inherit', 'inherit'],
  });
  assert.ifError(replay.error);
  assert.equal(replay.status, 0, 'README shell blocks failed');
  const receipt = JSON.parse(readFileSync(join(project, 'export-receipt.json'), 'utf8'));
  const manifest = JSON.parse(readFileSync(join(project, 'policy-copy/pm-memory-policy.json'), 'utf8'));
  const memory = JSON.parse(readFileSync(join(project, 'restored-memory.json'), 'utf8'));
  assert.deepEqual(receipt.skipped, [{ slug: 'release-policy', reason: 'Consent-managed source' }]);
  assert.deepEqual(manifest.guidance.map((row: { slug: string }) => row.slug), ['standing-policy']);
  assert.match(memory.body, /Review the release receipt before sharing\./);
  assert.equal(memory.pinned, true);
  console.log('README walkthrough passed in one tracker.');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
