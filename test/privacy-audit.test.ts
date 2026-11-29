import assert from 'node:assert/strict';
import childProcess, { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { decode, encode } from '@toon-format/toon';
import { auditPrivacyHistory } from '../index.ts';
import { installExtension, tracker } from './helpers.ts';
import { gitEnvironment } from '../scripts/environment.ts';

/** A real repository with a single safe file, independent of the runner's identity. */
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'memory-history-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { ...gitEnvironment(process.env), GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture', ...args], { cwd: root, env, encoding: 'utf8' }).trimEnd();
  git('init', '-q', '-b', 'primary');
  const file = (path: string, data: Buffer | string) => writeFileSync(join(root, path), data);
  file('guide', 'Shared guidance');
  git('add', 'guide');
  git('commit', '-qm', 'Initial revision');
  return { root, git, file };
}

test('clean receipt binds committed HEAD, exact ref inventory and distinct reachable objects', t => {
  const { git, root, file } = fixture(t);
  git('commit', '--amend', '-qm', 'Initial revision', '-m', 'parent ' + 'a'.repeat(40));
  file('guide', 'private-' + 'email@example.invalid');
  file('untracked', 'ghp_' + 'Z'.repeat(38));
  git('add', 'guide');
  const receipt = auditPrivacyHistory(root);
  assert.equal(receipt.schema, 'pm-memory/privacy-audit/v1');
  assert.equal(receipt.revision, git('rev-parse', 'HEAD'));
  assert.equal(receipt.refs.scope, 'HEAD and all local refs');
  assert.equal(receipt.refs.heads, 1);
  assert.deepEqual(receipt.refs.tips, [receipt.revision]);
  assert.equal(receipt.refs.sha256, createHash('sha256').update(receipt.revision + ' refs/heads/primary\n').digest('hex'));
  assert.deepEqual(receipt.objects, { scope: 'unique reachable objects', commit: 1, tree: 1, blob: 1, tag: 0 });
  assert.deepEqual(receipt.tracked, { files: 1, gitlinks: 0, checks: { credential: 0, network: 0, path: 0, email: 0, opaque: 0, incomplete_normalization: 0 } });
  assert.equal(receipt.disposition, 'clean');
});

test('deleted blobs, side refs, raw commit and annotated tag messages survive a clean checkout', t => {
  const { git, root, file } = fixture(t);
  const token = 'ghp_' + 'Z'.repeat(38);
  const network = ['10', '72', '11', '83'].join('.');
  const home = ['', 'home', 'fixture', 'guide'].join('/');
  const email = ['removed-author', 'example.invalid'].join('@');
  file('removed', token);
  git('add', 'removed');
  git('commit', '-qm', 'Old contact ' + email);
  git('rm', '-q', 'removed');
  git('commit', '-qm', 'Remove old note');
  git('switch', '-qc', 'private-side-name');
  git('commit', '--allow-empty', '-qm', network);
  git('tag', '-a', 'archive', '-m', home);
  git('switch', '-q', 'primary');
  git('branch', '-D', 'private-side-name');
  const detached = git('rev-parse', 'HEAD');
  git('checkout', '--detach', '-q');
  git('commit', '--allow-empty', '-qm', 'Detached work');
  const receipt = auditPrivacyHistory(root);
  assert.equal(receipt.revision, git('rev-parse', 'HEAD'));
  assert.equal(receipt.refs.count, 2);
  assert.deepEqual(receipt.refs.tips, [receipt.revision, detached, git('rev-parse', 'refs/tags/archive')].sort());
  assert.deepEqual(receipt.objects, { scope: 'unique reachable objects', commit: 5, tree: 2, blob: 2, tag: 1 });
  assert.deepEqual(receipt.history_checks, { credential: 1, email: 1, network: 1, path: 1, opaque: 0, incomplete_normalization: 0 });
  assert.ok(Object.values(receipt.tracked.checks).every(n => n === 0));
  assert.equal(receipt.disposition, 'review_required');
  for (const marker of [root, token, network, home, email, 'removed-author', 'old note', 'refs/tags/archive']) {
    assert.ok(!JSON.stringify(receipt).includes(marker) && !encode(receipt).includes(marker));
  }
});

test('raw author headers and blob-only refs are audited without honoring replace refs', t => {
  const { git, root, file } = fixture(t);
  git('-c', 'user.email=historical@example.invalid', 'commit', '--allow-empty', '-qm', 'Revised');
  const original = git('rev-parse', 'HEAD');
  git('replace', original, git('rev-parse', 'HEAD^'));
  file('untracked', 'ghp_' + 'X'.repeat(38));
  const blob = git('hash-object', '-w', 'untracked');
  git('update-ref', 'refs/archive/blob', blob);
  const receipt = auditPrivacyHistory(root);
  assert.equal(receipt.revision, original);
  assert.equal(receipt.history_checks.email, 1);
  assert.equal(receipt.history_checks.credential, 1);
  assert.equal(receipt.tracked.checks.credential, 0);
  assert.equal(receipt.objects.commit, 2);
  assert.equal(receipt.objects.blob, 2);
});

test('tracked paths count duplicate and binary blobs, tree names, ref names and external gitlinks separately', t => {
  const { git, root, file } = fixture(t);
  const name = 'synthetic@example.invalid';
  const token = 'ghp_' + 'B'.repeat(38);
  file(name, Buffer.concat([Buffer.from([0]), Buffer.from(token)]));
  file('duplicate', readFileSync(join(root, name)));
  file('invalid-utf8', Buffer.from([255]));
  file('encoded', '%' + '25'.repeat(16) + '2F' + 'home' + '%2Ffixture');
  git('add', name, 'duplicate', 'invalid-utf8', 'encoded');
  git('update-index', '--add', '--cacheinfo', '160000,' + git('rev-parse', 'HEAD') + ',linked');
  git('commit', '-qm', 'Inventory');
  git('update-ref', 'refs/archive/' + name, git('rev-parse', 'HEAD'));
  const receipt = auditPrivacyHistory(root);
  assert.deepEqual(receipt.tracked, { files: 5, gitlinks: 1, checks: { credential: 2, network: 0, path: 1, email: 1, opaque: 3, incomplete_normalization: 1 } });
  assert.deepEqual(receipt.history_checks, { credential: 1, network: 0, path: 1, email: 1, opaque: 2, incomplete_normalization: 1 });
  assert.equal(receipt.ref_checks.email, 1);
  assert.equal(receipt.disposition, 'review_required');
  assert.equal(receipt.refs.other, 1);
  assert.ok(!JSON.stringify(receipt).includes(name));
});

test('ref names alone require review even when every object is clean', t => {
  const { git, root } = fixture(t);
  git('tag', 'private@example.invalid');
  const receipt = auditPrivacyHistory(root);
  assert.equal(receipt.ref_checks.email, 1);
  assert.equal(receipt.disposition, 'review_required');
});

test('native CLI renders the SDK receipt in JSON and TOON and redacts non-Git operands', async t => {
  const { root } = fixture(t);
  const plain = await tracker(t);
  await installExtension(plain.workspace);
  const cli = (repository: string, ...format: string[]) => spawnSync(process.execPath,
    [join(import.meta.dirname, '../node_modules/.bin/pm'), 'memory', 'privacy-audit', repository, ...format], {
      cwd: plain.root, encoding: 'utf8', env: { ...process.env, PM_PATH: plain.workspace, PM_TELEMETRY_DISABLED: '1', PM_SENTRY_DISABLED: '1' },
    });
  const expected = auditPrivacyHistory(root);
  for (const json of [false, true]) {
    const result = cli(root, ...(json ? ['--json'] : []));
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(json ? JSON.parse(result.stdout) : JSON.parse(JSON.stringify(decode(result.stdout))), expected);
    const refused = cli(plain.root, ...(json ? ['--json'] : []));
    assert.equal(refused.status, 4);
    assert.match(refused.stderr + refused.stdout, /complete local Git repository/);
    assert.ok(!(refused.stderr + refused.stdout).includes(plain.root));
  }
});

test('incomplete, shallow, nested non-Git and corrupt sources refuse before issuing a receipt', async t => {
  const { git, root } = fixture(t);
  const plain = await tracker(t);
  const nested = join(root, 'ordinary-directory');
  mkdirSync(nested);
  assert.throws(() => auditPrivacyHistory(nested), /could not be read completely/);
  assert.throws(() => auditPrivacyHistory(''), /Expected nonblank/);
  const bare = join(plain.root, 'mirror.git');
  git('clone', '-q', '--bare', root, bare);
  assert.deepEqual(auditPrivacyHistory(bare), auditPrivacyHistory(root));
  assert.throws(() => auditPrivacyHistory(join(bare, 'objects')), /could not be read completely/);
  const shallow = join(plain.root, 'shallow');
  git('clone', '-q', '--depth=1', pathToFileURL(root).href, shallow);
  assert.throws(() => auditPrivacyHistory(shallow), /Shallow Git history/);
  const unborn = join(plain.root, 'unborn');
  mkdirSync(unborn);
  git('init', '-q', unborn);
  assert.throws(() => auditPrivacyHistory(unborn), /could not be read completely/);
  const brokenRef = join(root, '.git', 'refs', 'heads', 'broken-fixture');
  writeFileSync(brokenRef, 'invalid reference\n');
  assert.throws(() => auditPrivacyHistory(root), /could not be read completely/);
  rmSync(brokenRef);
  const blob = git('rev-parse', 'HEAD:guide');
  rmSync(join(root, '.git', 'objects', blob.slice(0, 2), blob.slice(2)));
  assert.throws(() => auditPrivacyHistory(root), /could not be read completely/);
});

test('a shallow boundary introduced during audit reads cannot produce a receipt', async t => {
  for (const timing of ['HEAD traversal', 'side-ref ancestor traversal', 'after tracked-file reads']) {
    await t.test(timing, t => {
      const { git, root } = fixture(t);
      git('switch', '-qc', 'side');
      git('commit', '--allow-empty', '-qm', 'Former contact audit-fixture@example.invalid');
      const secondParent = git('rev-parse', 'HEAD');
      git('switch', '-q', 'primary');
      git('commit', '--allow-empty', '-qm', 'First parent');
      git('update-ref', 'refs/archive/first-parent', git('rev-parse', 'HEAD'));
      git('merge', '--no-ff', '-qm', 'Merge side history', 'side');
      const boundary = git('rev-parse', 'HEAD');
      git('branch', '-D', 'side');
      if (timing === 'side-ref ancestor traversal') {
        git('commit', '--allow-empty', '-qm', 'Archive tip');
        git('update-ref', 'refs/archive/merge', git('rev-parse', 'HEAD'));
        git('reset', '--hard', 'refs/archive/first-parent');
      }
      assert.equal(auditPrivacyHistory(root).history_checks.email, 1);
      const shallowFile = join(root, '.git', 'shallow');
      const late = timing === 'after tracked-file reads';
      let boundaryWritten = false;
      const original = childProcess.spawnSync;
      // Schedule a real Git metadata change at the subprocess boundary, with no timing sleeps.
      const hook = t.mock.method(childProcess, 'spawnSync', ((...args: Parameters<typeof original>) => {
        const matches = args[0] === 'git' && args[1]?.includes(late ? '--full-tree' : 'rev-list');
        if (matches && !late) writeFileSync(shallowFile, boundary + '\n', { flag: 'wx' });
        try {
          const result = original(...args);
          if (matches) {
            assert.equal(result.status, 0);
            if (late) writeFileSync(shallowFile, boundary + '\n', { flag: 'wx' });
            else assert.ok(!result.stdout.toString().includes(secondParent), 'Git omitted the raw second parent');
            boundaryWritten = true;
          }
          return result;
        } finally {
          // A check after traversal alone would see a complete clone again.
          if (matches && !late) rmSync(shallowFile);
        }
      }) as typeof original);
      syncBuiltinESMExports();
      try {
        assert.throws(() => {
          const receipt = auditPrivacyHistory(root);
          assert.fail(`Audit issued a ${receipt.disposition} receipt`);
        }, /Shallow Git history cannot be audited/);
        assert.ok(boundaryWritten);
        assert.equal(git('rev-parse', '--is-shallow-repository'), String(late));
      } finally {
        hook.mock.restore();
        syncBuiltinESMExports();
      }
    });
  }
});

test('recorded JSON and TOON receipts agree with the published scope, counts and disposition', () => {
  const docs = new URL('../docs/', import.meta.url);
  const receipt = JSON.parse(readFileSync(new URL('privacy-audit.json', docs), 'utf8'));
  const toon = readFileSync(new URL('privacy-audit.toon', docs), 'utf8');
  assert.equal(toon, encode(receipt) + '\n');
  assert.deepEqual(JSON.parse(JSON.stringify(decode(toon))), receipt);
  assert.equal(receipt.revision, 'e466e0fb826a5e94f4b2366cc0f9b4695dd05059');
  assert.deepEqual([receipt.refs.count, receipt.refs.heads, receipt.refs.tags, receipt.refs.other], [118, 15, 8, 95]);
  assert.equal(receipt.refs.sha256, '61323e4edd322e2857edac80b19646fbd46652fcf5ff4e26de1983f30baa1e0c');
  assert.equal(receipt.refs.tips.length, 103);
  assert.deepEqual(receipt.objects, { scope: 'unique reachable objects', commit: 488, tree: 2236, blob: 2425, tag: 0 });
  assert.equal(receipt.tracked.files, 337);
  assert.equal(receipt.history_checks.credential, 109);
  assert.equal(receipt.history_checks.email, 555);
  assert.equal(receipt.disposition, 'review_required');
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  for (const marker of ['pm memory privacy-audit .', 'auditPrivacyHistory(repository)', 'docs/privacy-audit.json', 'docs/privacy-audit.toon', receipt.revision, '**review_required**']) {
    assert.ok(readme.includes(marker));
  }
});
