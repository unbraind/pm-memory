/** Collect and join full-depth coverage for one package-manager lane of a prepared release. */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { runCoverageGate } from '../../scripts/coverage-gate.ts';
import { testEnvironment } from '../../scripts/environment.ts';
import { isMainInvocation } from '../../scripts/main-invocation.ts';
import { coverageTestArguments } from './coverage-tests.ts';

/** Distribute sorted test-file indices without splitting the sequence ranges each file owns. */
export function coverageShardPlan(root: string, count: number): string[][] {
  const { coverageGate } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { coverageGate: { tests: string[] } };
  const tests = globSync(coverageGate.tests, { cwd: root }).sort();
  assert.ok(Number.isInteger(count) && count > 0 && count <= tests.length, 'Coverage shards must each own at least one test file');
  const shards = Array.from({ length: count }, (): string[] => []);
  for (const [index, file] of tests.entries()) shards[index % count].push(file);
  return shards;
}

/** Bind receipts to the tested tree and to the paths and runtime used in V8 records. */
function candidate(root: string, lane: string) {
  execFileSync('git', ['diff', '--quiet', 'HEAD', '--'], { cwd: root });
  const tree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { cwd: root, encoding: 'utf8' }).trim();
  return { tree, root, node: process.version, lane };
}

/** Inventory only V8's raw coverage files. */
function rawFiles(directory: string): string[] {
  const files = readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && /^coverage-\d+-\d+-\d+\.json$/u.test(entry.name))
    .map(entry => entry.name).sort();
  assert.ok(files.length > 0, 'Coverage shard produced no raw V8 data');
  return files;
}

/** Publish a receipt only after the assigned full-depth test files have passed. */
function collect(root: string, directory: string, lane: string, shards: string[][], index: number): void {
  const files = shards[index];
  assert.ok(files, 'Coverage shard index is outside the plan');
  const identity = candidate(root, lane);
  const shard = join(directory, String(index));
  mkdirSync(directory, { recursive: true });
  mkdirSync(shard);
  const raw = join(shard, 'raw');
  mkdirSync(raw);
  const env = { ...testEnvironment(process.env), NODE_V8_COVERAGE: raw, TZ: 'UTC', PM_TEST_DEPTH: 'full' };
  const result = spawnSync(process.execPath, coverageTestArguments(files), { cwd: root, env, stdio: 'inherit' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, `Coverage shard ${index} did not pass`);
  assert.deepEqual(candidate(root, lane), identity);
  writeFileSync(join(shard, 'receipt.json'), JSON.stringify({ ...identity, index, count: shards.length, files, raw: rawFiles(raw) }));
}

/** Validate every planned receipt before merging raw coverage through the ordinary source gate. */
function report(root: string, directory: string, lane: string, shards: string[][]): number {
  const identity = candidate(root, lane);
  const combined = mkdtempSync(join(tmpdir(), 'pm-memory-v8-'));
  try {
    for (const [index, files] of shards.entries()) {
      const shard = join(directory, String(index));
      const receipt: unknown = JSON.parse(readFileSync(join(shard, 'receipt.json'), 'utf8'));
      const raw = rawFiles(join(shard, 'raw'));
      assert.deepEqual(receipt, { ...identity, index, count: shards.length, files, raw }, `Invalid coverage receipt for shard ${index}`);
      for (const file of raw) copyFileSync(join(shard, 'raw', file), join(combined, `${index}-${file}`));
    }
    return runCoverageGate(root, { rawCoverageDirectory: combined });
  } finally {
    rmSync(combined, { recursive: true, force: true });
  }
}

/** Collect one index or require the full plan for one lane. */
function main([mode, lane, artifacts, count, index, ...extra]: readonly string[]): number {
  assert.ok((mode === 'collect' || mode === 'report') && (lane === 'npm' || lane === 'bun') && artifacts?.trim() && extra.length === 0,
    'Usage: collect <npm|bun> <artifact-dir> <count> <index> | report <npm|bun> <artifact-dir> <count>');
  const root = realpathSync(process.cwd());
  const directory = resolve(artifacts, lane);
  const reports = join(root, 'coverage');
  assert.ok(!directory.startsWith(`${reports}${sep}`), 'Store shard artifacts outside the coverage report directory');
  if (mode === 'report') {
    assert.equal(index, undefined, 'Coverage report requires all shard indices');
    rmSync(reports, { recursive: true, force: true });
  }
  const plan = coverageShardPlan(root, Number(count));
  if (mode === 'report') return report(root, directory, lane, plan);
  collect(root, directory, lane, plan, index?.trim() ? Number(index) : NaN);
  return 0;
}

if (isMainInvocation(process.argv, import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
