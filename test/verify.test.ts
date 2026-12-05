import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import promises, { mkdir, rename, writeFile, symlink, chmod } from 'node:fs/promises';
import { join, delimiter } from 'node:path';
import { remember, verify } from '../index.ts';
import { checkClaim, directoryEvidence, evidence, extractClaims } from '../src/verify.ts';
import { tracker, snapshot } from './helpers.ts';
import { MemoryError } from '../src/core.ts';
import { syncFsMock } from './support/file-observation.ts';

test('extractor finds each supported claim type and deduplicates repeated evidence', () => {
  const claims = extractClaims('Use `src/core.ts`, `package.json`, checkClaim(), --json and @scope/example@1.2.3-beta.1; https://example.test/docs. Repeat --json.');
  for (const type of ['file', 'symbol', 'flag', 'package', 'url']) assert.ok(claims.some(claim => claim.type === type));
  assert.equal(claims.filter(claim => claim.value === '--json').length, 1);
  assert.deepEqual(extractClaims('No concrete claims here'), []);
});

test('verification differentiates stale, verified and unknown with native audit writes', async t => {
  const { options, root, store } = await tracker(t);
  await mkdir(join(root, 'src')); await writeFile(join(root, 'src', 'entry.ts'), 'export function example() { return "--sample-flag"; }\n');
  await remember('Local verified evidence: `src/entry.ts` example() --sample-flag', { ...options, kind: 'project', slug: 'verified' });
  await remember('Stale references: `src/missing.ts` missingSymbol() --missing-flag', { ...options, kind: 'project', slug: 'stale' });
  await remember('General personal preference', { ...options, kind: 'user', slug: 'unknown' });
  await remember('Version claim: example@1.2.3 https://example.test/docs', { ...options, kind: 'reference', slug: 'network' });
  const result = await verify({ ...options, root }); assert.equal(result.checked, 4); assert.equal(result.stale, 1);
  assert.equal(result.results.find(row => row.slug === 'verified')!.verdict, 'verified');
  assert.equal(result.results.find(row => row.slug === 'unknown')!.verdict, 'unknown');
  assert.equal(result.results.find(row => row.slug === 'network')!.verdict, 'unknown');
  assert.equal((await store.read()).find(row => row.slug === 'stale')!.verdict, 'stale');
  assert.equal((await verify({ ...options, root, slug: 'verified' })).checked, 1);
  await assert.rejects(verify({ ...options, root, slug: 'absent' }), /does not exist/);
  await assert.rejects(verify({ ...options, root: join(root, 'src', 'entry.ts') }), /not a regular directory/);
  assert.equal((await checkClaim({ type: 'file', value: '/absolute/file.ts' }, root, false)).verdict, 'unknown');
  assert.equal((await checkClaim({ type: 'file', value: '../escape.ts' }, root, false)).verdict, 'unknown');
  assert.equal((await checkClaim({ type: 'file', value: '.' }, root, false)).verdict, 'verified');
  assert.equal((await checkClaim({ type: 'file', value: 'src' }, root, false)).verdict, 'verified');
  assert.equal((await checkClaim({ type: 'file', value: 'src/entry.ts/missing.ts' }, root, false)).verdict, 'stale');
  const outside = await tracker(t); await writeFile(join(outside.root, 'outside.ts'), 'outside');
  await symlink(join(outside.root, 'outside.ts'), join(root, 'src', 'link.ts'));
  assert.equal((await checkClaim({ type: 'file', value: 'src/link.ts' }, root, false)).verdict, 'unknown');
  await assert.rejects(checkClaim({ type: 'symbol', value: 'nope()' }, join(root, 'absent'), false), /Verification root could not be read/);
});

test('network URL evidence uses a real HTTP server and classifies unavailable or denied endpoints as unknown', async t => {
  const server = createServer((request, response) => { response.statusCode = request.url === '/ok' ? 200 : request.url === '/missing' ? 404 : request.url === '/gone' ? 410 : 403; response.end(); });
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  t.after(() => new Promise<void>(resolve => { server.close(() => resolve()); }));
  const address = server.address(); assert.ok(address !== null && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  for (const [path, expected] of [['ok', 'verified'], ['missing', 'stale'], ['gone', 'stale'], ['denied', 'unknown']] as const) assert.equal((await checkClaim({ type: 'url', value: `${origin}/${path}` }, '.', true)).verdict, expected);
  assert.equal((await checkClaim({ type: 'url', value: 'invalid-url' }, '.', true)).verdict, 'unknown');
});

test('npm evidence uses safe exact version arguments only with explicit network opt-in', async t => {
  const { root } = await tracker(t); const bin = join(root, 'bin'); await mkdir(bin);
  const executable = join(bin, 'npm');
  await writeFile(executable, '#!/bin/sh\ncase "$2" in\n good@1.2.3) echo \'"1.2.3"\';;\n missing@1.2.3) echo E404 >&2; exit 1;;\n *) echo ENETWORK >&2; exit 1;;\nesac\n'); await chmod(executable, 0o755);
  const previous = process.env.PATH; process.env.PATH = `${bin}${delimiter}${previous}`; t.after(() => { process.env.PATH = previous; });
  assert.equal((await checkClaim({ type: 'package', value: 'good@1.2.3' }, root, true)).verdict, 'verified');
  assert.equal((await checkClaim({ type: 'package', value: 'missing@1.2.3' }, root, true)).verdict, 'stale');
  assert.equal((await checkClaim({ type: 'package', value: 'offline@1.2.3' }, root, true)).verdict, 'unknown');
  assert.equal((await checkClaim({ type: 'package', value: 'good@1.2.3' }, root, false)).verdict, 'unknown');
});

/** Run a verification race with unchanged durable tracker evidence. */
async function assertEvidenceRefused(options: Parameters<typeof verify>[0], before: Record<string, string>): Promise<void> {
  await assert.rejects(verify(options), { constructor: MemoryError, code: 'verify' });
  assert.deepEqual(await snapshot(options.workspace), before);
}

for (const boundary of ['validation', 'close'] as const) {
  test(`verification refuses a source changed at handle ${boundary} without writing a verdict`, async t => {
    const { root, options } = await tracker(t);
    const path = join(root, 'entry.ts');
    await writeFile(path, 'export function observedSymbol() {}');
    await remember('Use observedSymbol()', { ...options, kind: 'project', slug: 'observed' });
    const before = await snapshot(options.workspace);
    const open = promises.open;
    const hook = t.mock.method(promises, 'open', async (...args: Parameters<typeof open>) => {
      const handle = await open(...args);
      if (args[0] !== path) return handle;
      if (boundary === 'close') {
        const close = handle.close.bind(handle);
        t.mock.method(handle, 'close', async () => {
          await close();
          await writeFile(path, 'export function modifiedSymbol() {}');
        });
      } else {
        const stat = handle.stat.bind(handle);
        let swapped = false;
        t.mock.method(handle, 'stat', (async (options: Parameters<typeof stat>[0]) => {
          const observed = await stat(options);
          if (!swapped) {
            swapped = true;
            await rename(path, join(root, 'detached.ts'));
            await writeFile(path, 'export function observedSymbol() {}');
          }
          return observed;
        }) as typeof stat);
      }
      return handle;
    });
    syncFsMock(t, hook);
    await assertEvidenceRefused({ ...options, root }, before);
  });
}

test('verification refuses an ancestor replaced at enumeration without writing a verdict', async t => {
  const { root, options } = await tracker(t);
  const directory = join(root, 'src');
  await mkdir(directory);
  await writeFile(join(directory, 'entry.ts'), 'export function observedSymbol() {}');
  await remember('Use `src/entry.ts` observedSymbol()', { ...options, kind: 'project', slug: 'observed' });
  const other = await tracker(t);
  const alternate = join(other.root, 'alternate');
  await mkdir(alternate);
  await writeFile(join(alternate, 'entry.ts'), 'export function observedSymbol() {}');
  const before = await snapshot(options.workspace);
  const readdir = promises.readdir;
  const hook = t.mock.method(promises, 'readdir', (async (path: Parameters<typeof readdir>[0], options: { withFileTypes: true }) => {
    if (path === directory) {
      await rename(directory, join(other.root, 'detached'));
      await rename(alternate, directory);
    }
    return readdir(path, options);
  }) as typeof readdir);
  syncFsMock(t, hook);
  await assertEvidenceRefused({ ...options, root }, before);
});

test('verification checks later roots when an earlier alias resolves outside the inventory', async t => {
  const first = await tracker(t);
  const second = await tracker(t);
  const excluded = join(first.root, 'dist');
  const included = join(second.root, 'alias');
  await mkdir(excluded);
  await mkdir(included);
  await writeFile(join(excluded, 'entry.ts'), 'Excluded output');
  await writeFile(join(included, 'entry.ts'), 'Inventoried source');
  await symlink(excluded, join(first.root, 'alias'), 'junction');
  const claim = { type: 'file', value: 'alias/entry.ts' } as const;
  assert.deepEqual(await checkClaim(claim, first.root, false), { ...claim, verdict: 'unknown', reason: 'Path was not in the source inventory' });
  assert.equal((await checkClaim(claim, [first.root, second.root], false)).verdict, 'verified');
});

test('verification follows a stable in-root directory alias to its inventoried target', async t => {
  const { root } = await tracker(t);
  const directory = join(root, 'src');
  await mkdir(directory);
  await writeFile(join(directory, 'entry.ts'), 'Inventoried source');
  await symlink(directory, join(root, 'alias'), 'junction');
  assert.equal((await checkClaim({ type: 'file', value: 'alias/entry.ts' }, root, false)).verdict, 'verified');
});

test('verification refuses an in-root directory alias that changes during resolution', async t => {
  const { root } = await tracker(t);
  const alias = join(root, 'alias');
  const entry = join(alias, 'entry.ts');
  for (const name of ['src', 'alternate']) {
    await mkdir(join(root, name));
    await writeFile(join(root, name, 'entry.ts'), 'Inventoried source');
  }
  await symlink(join(root, 'src'), alias, 'junction');
  const observed = await evidence(root);
  const realpath = promises.realpath;
  let moved = false;
  const hook = t.mock.method(promises, 'realpath', (async (path: Parameters<typeof realpath>[0]) => {
    const resolved = await realpath(path);
    if (path === entry && !moved) {
      moved = true;
      await rename(alias, join(root, 'previous'));
      await symlink(join(root, 'alternate'), alias, 'junction');
    }
    return resolved;
  }) as typeof realpath);
  syncFsMock(t, hook);
  await assert.rejects(checkClaim({ type: 'file', value: 'alias/entry.ts' }, root, false, observed), { code: 'verify', message: /File evidence changed/ });
});

test('verification keeps paths that appear after inventory unknown', async t => {
  const { root } = await tracker(t);
  const recorded = join(root, 'recorded.ts');
  await writeFile(recorded, 'Original source file');
  if (process.platform !== 'win32') execFileSync('mkfifo', [join(root, 'special')]);
  const observed = await evidence(root);
  await writeFile(join(root, 'late.ts'), 'Late source file');
  const claim = await checkClaim({ type: 'file', value: 'late.ts' }, root, false, observed);
  assert.equal(claim.verdict, 'unknown');
  await rename(recorded, join(root, 'removed.ts'));
  await assert.rejects(checkClaim({ type: 'file', value: 'recorded.ts' }, root, false, observed), { code: 'verify' });
  await symlink('cycle.ts', join(root, 'cycle.ts'), 'file');
  await assert.rejects(checkClaim({ type: 'file', value: 'cycle.ts' }, root, false), { code: 'verify' });
});

test('verification refuses late additions to a completed subtree', async t => {
  const { root } = await tracker(t);
  const subtrees = [join(root, 'first'), join(root, 'second')];
  for (const subtree of subtrees) await mkdir(subtree);
  const readdir = promises.readdir;
  let completed: string | undefined;
  const hook = t.mock.method(promises, 'readdir', (async (path: Parameters<typeof readdir>[0], options: { withFileTypes: true }) => {
    if (typeof path === 'string' && subtrees.includes(path)) {
      const previous = completed;
      completed = path;
      if (previous !== undefined) await writeFile(join(previous, 'late.ts'), 'Late source file');
    }
    return readdir(path, options);
  }) as typeof readdir);
  syncFsMock(t, hook);
  await assert.rejects(directoryEvidence(root), { constructor: MemoryError, code: 'verify' });
});

for (const replacement of ['directory', 'missing'] as const) {
  test(`directory evidence refuses when an enumerated file becomes ${replacement}`, async t => {
    const { root } = await tracker(t);
    const path = join(root, 'entry.ts');
    await writeFile(path, 'Original source file');
    const lstat = promises.lstat;
    let replaced = false;
    const hook = t.mock.method(promises, 'lstat', async (...args: Parameters<typeof lstat>) => {
      if (args[0] === path && !replaced) {
        replaced = true;
        await rename(path, join(root, 'detached.ts'));
        if (replacement === 'directory') await mkdir(path);
      }
      return lstat(...args);
    });
    syncFsMock(t, hook);
    await assert.rejects(directoryEvidence(root), { code: 'verify' });
  });
}
