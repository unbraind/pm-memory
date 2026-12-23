import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gitEnvironment, testEnvironment } from '../scripts/environment.ts';
import { FULL_SEQUENCES, MODEL_SHARD_FILE, modelShard } from './portable-model-shards.ts';
import { coverageShardPlan } from './support/release-coverage.ts';
import { coverageTestArguments } from './support/coverage-tests.ts';

test('test concurrency defaults to two, follows the environment and rejects invalid values', t => {
  const saved = process.env.PM_TEST_CONCURRENCY;
  t.after(() => { if (saved === undefined) delete process.env.PM_TEST_CONCURRENCY; else process.env.PM_TEST_CONCURRENCY = saved; });
  const flag = (value: string) => { process.env.PM_TEST_CONCURRENCY = value; return coverageTestArguments([]).at(-1); };
  assert.equal(flag(''), '--test-concurrency=2');
  assert.equal(flag('4'), '--test-concurrency=4');
  for (const value of ['0', '1.5', 'many']) assert.throws(() => flag(value), /Invalid PM_TEST_CONCURRENCY/);
});

test('release coverage partitions the entire suite and every full model sequence exactly once', () => {
  const shards = coverageShardPlan('.', 8);
  assert.equal(shards.length, 8);
  assert.ok(shards.every(files => files.length > 0));
  const tests = readdirSync('test').filter(file => file.endsWith('.test.ts')).map(file => `test/${file}`);
  assert.deepEqual(shards.flat().sort(), tests.sort());
  const indices = shards.flatMap(files => files.flatMap(file => {
    const name = file.slice('test/'.length);
    if (!MODEL_SHARD_FILE.test(name)) return [];
    return modelShard(name, FULL_SEQUENCES).flatMap(({ start, count }) => Array.from({ length: count }, (_, index) => start + index));
  }));
  assert.deepEqual(indices.sort((a, b) => a - b), Array.from({ length: 500 }, (_, index) => index));
  assert.throws(() => coverageShardPlan('.', 0), /at least one test file/);
  assert.throws(() => coverageShardPlan('.', tests.length + 1), /at least one test file/);
});

const script = fileURLToPath(new URL('./support/release-coverage.ts', import.meta.url));

/** Make a real committed fixture with two independently covered branches. */
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'memory-coverage-shards-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = {
    ...gitEnvironment(testEnvironment(process.env)),
    GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_TEMPLATE_DIR: '',
    PM_TEST_DEPTH: 'quick',
  };
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, env });
  mkdirSync(join(root, 'test'));
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    type: 'module',
    coverageGate: {
      sources: ['index.ts'],
      tests: ['test/*.test.ts'],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
  }));
  writeFileSync(join(root, 'index.ts'), 'export function choose(value: boolean) {\n  if (value) return 1;\n  return 2;\n}\n');
  for (const [file, value, expected] of [['a', true, 1], ['b', false, 2]] as const) {
    writeFileSync(join(root, 'test', `${file}.test.ts`), `
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choose } from '../index.ts';
test('covers one branch at full depth', () => {
  assert.equal(process.env.PM_TEST_DEPTH, 'full');
  assert.equal(choose(${value}), ${expected});
});
`);
  }
  git('init', '-q');
  git('add', 'index.ts', 'package.json', 'test');
  git('-c', 'user.name=unbrained', '-c', 'user.email=1153461+unbraind@users.noreply.github.com', 'commit', '-qm', 'Fixture');
  const run = (mode: string, ...args: string[]) => {
    const result = spawnSync(process.execPath, [script, mode, 'npm', 'artifacts', '2', ...args], { cwd: root, env, encoding: 'utf8' });
    assert.ifError(result.error);
    return { status: result.status, output: result.stdout + result.stderr };
  };
  return { root, git, run };
}

test('all successful receipts are required and combined coverage still enforces the full thresholds', t => {
  const { root, git, run } = fixture(t);
  const summary = join(root, 'coverage', 'coverage-summary.json');
  const first = run('collect', '0');
  assert.equal(first.status, 0, first.output);
  const missing = run('report');
  assert.equal(missing.status, 1);
  assert.match(missing.output, /receipt\.json/u);
  const second = run('collect', '1');
  assert.equal(second.status, 0, second.output);

  const receipt = join(root, 'artifacts', 'npm', '1', 'receipt.json');
  const original = readFileSync(receipt, 'utf8');
  writeFileSync(receipt, readFileSync(join(root, 'artifacts', 'npm', '0', 'receipt.json')));
  const duplicate = run('report');
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.output, /Invalid coverage receipt for shard 1/u);
  writeFileSync(receipt, original);

  const success = run('report');
  assert.equal(success.status, 0, success.output);
  const { total } = JSON.parse(readFileSync(summary, 'utf8')) as { total: Record<string, { pct: number }> };
  assert.deepEqual(['statements', 'branches', 'functions', 'lines'].map(name => total[name]?.pct), [100, 100, 100, 100]);

  const raw = join(root, 'artifacts', 'npm', '1', 'raw');
  const file = readdirSync(raw).find(name => name.endsWith('.json'))!;
  renameSync(join(raw, file), join(root, file));
  assert.equal(run('report').status, 1);
  assert.equal(existsSync(summary), false);
  renameSync(join(root, file), join(raw, file));

  writeFileSync(join(root, 'index.ts'), 'export function extra(value: boolean) { return value ? 0 : 1; }\n'
    + readFileSync(join(root, 'index.ts'), 'utf8'));
  git('add', 'index.ts');
  git('-c', 'user.name=unbrained', '-c', 'user.email=1153461+unbraind@users.noreply.github.com', 'commit', '-qm', 'Different tree');
  assert.match(run('report').output, /Invalid coverage receipt for shard 0/u);
  rmSync(join(root, 'artifacts'), { recursive: true });
  for (const index of ['0', '1']) {
    const result = run('collect', index);
    assert.equal(result.status, 0, result.output);
  }
  const uncovered = run('report');
  assert.equal(uncovered.status, 1, uncovered.output);
  assert.match(uncovered.output, /covered, 100% required/u);
  assert.equal(existsSync(summary), false);

  writeFileSync(join(root, 'test', 'a.test.ts'), 'throw new Error("failed shard");\n');
  git('add', 'test');
  git('-c', 'user.name=unbrained', '-c', 'user.email=1153461+unbraind@users.noreply.github.com', 'commit', '-qm', 'Failing test');
  rmSync(join(root, 'artifacts'), { recursive: true });
  const failure = run('collect', '0');
  assert.equal(failure.status, 1);
  assert.match(failure.output, /Coverage shard 0 did not pass/u);
  assert.equal(existsSync(join(root, 'artifacts', 'npm', '0', 'receipt.json')), false);
});
