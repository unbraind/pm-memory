import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { createServer as createSocketServer } from 'node:net';
import { execFileSync } from 'node:child_process';
import promises, { mkdir, rename, rm, writeFile, symlink, chmod } from 'node:fs/promises';
import { join, relative, delimiter, sep } from 'node:path';
import { remember, verify } from '../index.ts';
import { checkClaim, directoryEvidence, evidence, extractClaims, searchClaims } from '../src/verify.ts';
import { tracker, snapshot } from './helpers.ts';
import { MemoryError } from '../src/core.ts';
import { Store } from '../src/store.ts';
import { assertEntry, observeEntry, readDirectory } from '../src/filesystem-entry.ts';
import { measureFileReads, reportZeroSize, syncFsMock } from './support/file-observation.ts';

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

test('filesystem promise handlers preserve typed errors and retain untyped causes', async t => {
  const { root } = await tracker(t);
  const target = join(root, 'target');
  await mkdir(target);
  const alias = join(root, 'alias');
  await symlink(target, alias, 'junction');
  const observed = await evidence(root);
  const entry = await observeEntry(root);
  const refuse = (cause?: unknown) => new MemoryError('verify', 'Evidence could not be read', 'Check source permissions', { cause });
  for (const site of ['entry recheck', 'root observation', 'directory read', 'root resolution', 'alias recheck']) {
    await t.test(site, async sub => {
      const typed = refuse();
      const raw = new Error('Synthetic unsupported filesystem operation');
      let fault: Error = typed;
      let aliasReads = 0;
      const lstat = promises.lstat;
      const readdir = promises.readdir;
      const realpath = promises.realpath;
      if (site === 'entry recheck' || site === 'root observation') {
        syncFsMock(sub, sub.mock.method(promises, 'lstat', async (...args: Parameters<typeof lstat>) => {
          if (args[0] === root) throw fault;
          return lstat(...args);
        }));
      } else if (site === 'directory read') {
        syncFsMock(sub, sub.mock.method(promises, 'readdir', async (...args: Parameters<typeof readdir>) => {
          if (args[0] === root) throw fault;
          return readdir(...args);
        }));
      } else {
        syncFsMock(sub, sub.mock.method(promises, 'realpath', async (...args: Parameters<typeof realpath>) => {
          if (site === 'root resolution' ? args[0] === root : args[0] === alias && ++aliasReads === 2) throw fault;
          return realpath(...args);
        }));
      }
      const verifySite = () => {
        aliasReads = 0;
        if (site === 'entry recheck') return assertEntry(entry, refuse);
        if (site === 'directory read') return readDirectory(entry, refuse);
        if (site === 'alias recheck') return checkClaim({ type: 'file', value: 'alias' }, root, false, observed);
        return evidence(root);
      };
      await assert.rejects(verifySite, error => error === typed);
      fault = raw;
      await assert.rejects(verifySite, error => error instanceof MemoryError && error.cause === raw);
    });
  }
});

test('verification searches zero-size observations and detects an incomplete bounded read', async t => {
  const { root } = await tracker(t);
  const directory = join(root, 'sources');
  await mkdir(directory);
  const path = join(directory, 'content.ts');
  const content = 'firstMarker' + ' '.repeat(65536) + 'lastMarker';
  await writeFile(path, content);
  const lstat = promises.lstat;
  syncFsMock(t, t.mock.method(promises, 'lstat', (async (input, options) => {
    const observation = await lstat(input, options);
    if (input === path && typeof observation.size === 'bigint') observation.size = 0n;
    return observation;
  }) as typeof lstat));
  const open = promises.open;
  let bytesRead = () => 0;
  syncFsMock(t, t.mock.method(promises, 'open', async (...args: Parameters<typeof open>) => {
    const handle = await open(...args);
    if (args[0] !== path) return handle;
    reportZeroSize(t, handle);
    bytesRead = measureFileReads(t, handle);
    return handle;
  }));
  const observed = await evidence(directory);
  const claims = ['firstMarker()', 'lastMarker()', 'absent()'].map(value => ({ type: 'symbol' as const, value }));
  await searchClaims(claims, observed, content.length);
  assert.deepEqual([...observed.matches!.values()], [true, true, false]);
  assert.equal(bytesRead(), content.length);
  await searchClaims(claims, observed, 65536);
  assert.deepEqual([...observed.matches!.values()], [true, undefined, undefined]);
  assert.equal(bytesRead(), 65536 + 1);
});

test('explicit special entries verify without being opened or searched', { skip: process.platform === 'win32' }, async t => {
  const { root } = await tracker(t);
  const directory = join(root, 'services');
  await mkdir(directory);
  const fifo = join(directory, 'stream.ts');
  const socket = join(directory, 'service.ts');
  execFileSync('mkfifo', [fifo]);
  const server = createSocketServer();
  await new Promise<void>((resolve, reject) => { server.once('error', reject).listen(socket, resolve); });
  t.after(() => new Promise<void>(resolve => { server.close(() => resolve()); }));
  const open = promises.open;
  const hook = t.mock.method(promises, 'open', async (...args: Parameters<typeof open>) => {
    assert.ok(args[0] !== fifo && args[0] !== socket, 'Special entries are evidence of existence only');
    return open(...args);
  });
  syncFsMock(t, hook);
  const observed = await evidence(root);
  for (const value of ['services/stream.ts', 'service.ts']) {
    assert.equal((await checkClaim({ type: 'file', value }, root, false, observed)).verdict, 'verified');
  }
  await searchClaims([{ type: 'symbol', value: 'absent()' }], observed);
  assert.equal(observed.matches?.get('absent'), false);
  await assert.rejects(directoryEvidence(directory, 1), /bounded search limit/);
});

for (const change of ['remove', 'replace inode', 'replace device', 'replace type', 'retarget alias'] as const) {
  test(`final explicit path recheck refuses when workspace evidence changes (${change})`, async t => {
    const { root, options, store, workspace } = await tracker(t);
    const path = join(workspace, 'checked.ts');
    await writeFile(path, 'Independent path evidence');
    const alias = join(workspace, 'alias.ts');
    if (change === 'retarget alias') {
      await writeFile(join(workspace, 'alternate.ts'), 'Different target');
      await symlink(path, alias, 'file');
    }
    const operand = relative(root, change === 'retarget alias' ? alias : path).split(sep).join('/');
    const claim = { type: 'file', value: operand } as const;
    assert.equal((await checkClaim(claim, root, false)).verdict, 'verified');
    await remember(`Use \`${operand}\` for current guidance`, { ...options, kind: 'project', slug: 'path-proof' });
    let registrations = 0;
    const register = Store.prototype.register;
    t.mock.method(Store.prototype, 'register', async function (this: Store, ...args: Parameters<typeof register>) {
      registrations++;
      await register.apply(this, args);
    });
    const read = Store.prototype.read;
    let finalRead = false;
    t.mock.method(Store.prototype, 'read', async function (this: Store, ...args: Parameters<typeof read>) {
      const current = await read.apply(this, args);
      if (args[0] !== undefined || finalRead) return current;
      finalRead = true;
      if (change === 'remove') await rm(path);
      if (change === 'replace inode') {
        await rename(path, join(workspace, 'retained.ts'));
        await writeFile(path, 'Independent path evidence');
      }
      if (change === 'retarget alias') {
        await rm(alias);
        await symlink(join(workspace, 'alternate.ts'), alias, 'file');
      }
      return current;
    });
    const lstat = promises.lstat;
    const hook = t.mock.method(promises, 'lstat', (async (input, statOptions) => {
      const observed = await lstat(input, statOptions);
      if (finalRead && input === path && typeof observed.dev === 'bigint') {
        if (change === 'replace device') observed.dev += 1n;
        if (change === 'replace type') observed.mode = BigInt(observed.mode) ^ 0o140000n;
      }
      return observed;
    }) as typeof lstat);
    syncFsMock(t, hook);
    await assert.rejects(verify({ ...options, root }), { code: 'verify', message: /File evidence changed/ });
    assert.ok(finalRead);
    assert.equal(registrations, 0, 'Unusable evidence must be refused before registration');
    assert.equal((await store.read()).find(row => row.slug === 'path-proof')!.verdict, 'unknown');
  });
}

test('the native pre-write hook rejects explicit evidence lost between verdict commits', async t => {
  const { root, options, store, workspace } = await tracker(t);
  const path = join(workspace, 'checked.ts');
  await writeFile(path, 'Independent path evidence');
  const operand = relative(root, path).split(sep).join('/');
  await remember(`Build guidance uses \`${operand}\``, { ...options, kind: 'project', slug: 'first-path-proof' });
  await remember(`Review policy uses \`${operand}\``, { ...options, kind: 'project', slug: 'second-path-proof', forceNew: true });
  const fence = Store.prototype.fence;
  let commits = 0;
  t.mock.method(Store.prototype, 'fence', async function (this: Store, publish: () => Promise<unknown>) {
    if (++commits === 2) await rm(path);
    return fence.call(this, publish);
  });
  await assert.rejects(verify({ ...options, root }), /File evidence changed/);
  assert.equal(commits, 2);
  assert.deepEqual((await store.read()).map(row => row.verdict).sort(), ['unknown', 'verified']);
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
