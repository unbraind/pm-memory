import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import promises, { cp, lstat as namedLstat, mkdir, readFile, readdir, rename, truncate, utimes, writeFile, symlink, rm } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { exportDir, importDir, remember, POLICY_MANIFEST } from '../index.ts';
import type { PortablePolicyManifest } from '../index.ts';
import { harness, safePath } from '../src/transfer.ts';
import { Store } from '../src/store.ts';
import { tracker, snapshot } from './helpers.ts';
import { MemoryError } from '../src/core.ts';
import { sameImportEntry } from './support/import-capability.ts';
import { afterLstat, measureFileReads, reportZeroSize, syncFsMock } from './support/file-observation.ts';

/** A synthetic source directory includes CRLF, BOM, YAML nesting, wiki links and a non-fact index. */
const FIXTURE: Record<string, string> = {
  'MEMORY.md': '# Durable memory\r\n\r\n- [Build](build.md)\r\n- [Review](review.md)\r\n- [Standing](nested/standing.md)\r\n- [Plain](plain.md)\r\n',
  'build.md': '\uFEFF---\r\nname: "Build instructions"\r\ndescription: "Deterministic build"\r\nmetadata:\r\n  type: project\r\n---\r\n\r\nRun the clean build.\r\n**Why:** Provenance matters\r\n**How to apply:** Run checks\r\nSee [[review]] and absent.\r\n',
  'review.md': '---\nname: Review instructions\nmetadata:\n  type: feedback\n---\n\nUse two independent checks. See [[build]] and [[review]].\n',
  'nested/standing.md': '---\nname: Standing preference\ntype: user\n---\nUse small context packets.\n',
  'plain.md': '---\nname: Reference: heading\ndescription: Context: retained\n---\nNo frontmatter is required.\n',
};

/** Materialize only synthetic memory fixtures under an automatically removed scratch root. */
async function fixture(root: string, files = FIXTURE): Promise<string> {
  const source = join(root, 'source'); await mkdir(source);
  for (const [name, content] of Object.entries(files)) {
    const path = join(source, name); await mkdir(join(path, '..'), { recursive: true }); await writeFile(path, content);
  }
  return source;
}

/** Require a typed native-field skip while keeping the source import API successful. */
async function assertNativeConflict(source: string, options: Parameters<typeof importDir>[1]): Promise<void> {
  const result = await importDir(source, options); assert.ok('skipped' in result); assert.ok(result.skipped.some(row => row.conflict?.code === 'import_conflict'));
}

/** Restore the caller's entry limit when the test ends. */
function restoreEntryLimit(t: TestContext): void {
  const previous = process.env.PM_MEMORY_IMPORT_MAX_ENTRIES;
  t.after(() => {
    if (previous === undefined) delete process.env.PM_MEMORY_IMPORT_MAX_ENTRIES;
    else process.env.PM_MEMORY_IMPORT_MAX_ENTRIES = previous;
  });
}

test('portable import counts files, directories and the root at the configured entry limit', async t => {
  restoreEntryLimit(t);
  const { root, options, store } = await tracker(t);
  const source = await fixture(root, { 'one.md': 'One memory', 'nested/two.md': 'Two memories' });
  const run = () => importDir(source, { ...options, from: 'claude-code' });
  for (const invalid of ['0', '1.5', 'not-a-number']) {
    process.env.PM_MEMORY_IMPORT_MAX_ENTRIES = invalid;
    await assert.rejects(run(), { constructor: MemoryError, code: 'invalid', message: 'Invalid portable import entry limit' });
  }
  process.env.PM_MEMORY_IMPORT_MAX_ENTRIES = '3';
  const before = await snapshot(options.workspace);
  await assert.rejects(run(), { constructor: MemoryError, code: 'import_entry_limit', message: 'Portable import exceeds the 3-entry limit' });
  assert.deepEqual(await snapshot(options.workspace), before);

  process.env.PM_MEMORY_IMPORT_MAX_ENTRIES = '4';
  assert.equal((await run()).imported, 2);
  assert.deepEqual((await store.read()).map(memory => memory.body.trim()).sort(), ['One memory', 'Two memories']);
});

test('portable import wraps a raw directory enumeration error without exposing its path', async t => {
  restoreEntryLimit(t);
  process.env.PM_MEMORY_IMPORT_MAX_ENTRIES = '4';
  const { root, options } = await tracker(t);
  const source = await fixture(root, {});
  const opendir = promises.opendir;
  const fault = new Error('injected enumeration failure');
  syncFsMock(t, t.mock.method(promises, 'opendir', async (...args: Parameters<typeof opendir>) => {
    if (await promises.realpath(args[0]) === await promises.realpath(source)) throw fault;
    return opendir(...args);
  }));
  await assert.rejects(importDir(source, { ...options, from: 'claude-code' }), error => {
    assert.ok(error instanceof MemoryError);
    assert.equal(error.code, 'path');
    assert.equal(error.message, 'Import source changed while reading');
    assert.ok(error.cause instanceof Error);
    assert.notEqual(error.cause, fault);
    assert.equal(error.cause.message, 'Import source filesystem operation failed');
    return true;
  });
});

test('Claude Code import is idempotent and exports every original file byte-identically after recall and verify metadata changes', async t => {
  const { root, options, store } = await tracker(t); const source = await fixture(root);
  const result = await importDir(source, { ...options, from: 'claude-code' });
  assert.deepEqual(result, { imported: 5, updated: 0, unchanged: 0, unresolved_links: 0 });
  const memories = await store.read(); assert.equal(memories.length, 5);
  const build = memories.find(item => item.slug === 'build')!;
  assert.equal(build.kind, 'project'); assert.equal(build.why, 'Provenance matters'); assert.equal(build.how, 'Run checks');
  assert.deepEqual(build.links, [memories.find(item => item.slug === 'review')!.id]);
  await store.fields(build.id, { recalls: 3, verdict: 'stale', verified_at: new Date().toISOString() });
  const before = await snapshot(options.workspace);
  assert.equal((await importDir(source, { ...options, from: 'claude-code' })).unchanged, 5);
  assert.deepEqual(await snapshot(options.workspace), before);
  const exported = join(root, 'export');
  const { lossy, ...counts } = await exportDir(exported, { ...options, to: 'claude-code' });
  assert.deepEqual(counts, { exported: 6, byte_preserved: 5 });
  assert.deepEqual(lossy?.map(({ slug, fields }) => ({ slug, fields })), ['build', 'review'].map(slug => ({ slug, fields: ['relationships.author_source'] })));
  for (const name of Object.keys(FIXTURE)) assert.ok((await readFile(join(exported, name))).equals(await readFile(join(source, name))));
  assert.equal((await exportDir(exported, { ...options, to: 'claude-code' })).exported, 6);
  await writeFile(join(source, 'review.md'), FIXTURE['review.md'] + '\nNew guidance.\n');
  assert.equal((await importDir(source, { ...options, from: 'claude-code' })).updated, 1);
  await assert.rejects(exportDir(exported, { ...options, to: 'claude-code' }), /overwrite/);
  await remember('Revised build instructions', { ...options, kind: 'project', update: 'build' });
  await assertNativeConflict(source, { ...options, from: 'claude-code' });
  const revised = join(root, 'revised'); await exportDir(revised, { ...options, to: 'claude-code' });
  assert.match(await readFile(join(revised, 'memories/build.md'), 'utf8'), /Revised build instructions/);
});

test('native memories export portable Claude Code and AGENTS.md files with links', async t => {
  const { options, root, store } = await tracker(t);
  const first = await remember('Standing safety guidance', { ...options, kind: 'user', slug: 'standing', why: 'Consistency', how: 'Read first', pin: true });
  const second = await remember('Code review guidance', { ...options, kind: 'project', slug: 'review', links: [first.id] });
  const out = join(root, 'native'); assert.equal((await exportDir(out, { ...options, to: 'claude-code' })).byte_preserved, 0);
  const inventory = JSON.parse(await readFile(join(out, POLICY_MANIFEST), 'utf8')) as PortablePolicyManifest;
  assert.equal(inventory.guidance.find(row => row.slug === 'review')!.relationships[0].slug, 'standing');
  assert.match(await readFile(join(out, 'MEMORY.md'), 'utf8'), /standing.md/);
  const agents = join(root, 'agents'); await exportDir(agents, { ...options, to: 'agents-md' });
  assert.match(await readFile(join(agents, 'memories/standing.md'), 'utf8'), /Standing safety guidance/);
  const next = await tracker(t);
  await assert.rejects(importDir(join(agents, 'AGENTS.md'), { ...next.options, from: 'agents-md' }), /manifest/);
  const imported = await importDir(agents, { ...next.options, from: 'agents-md' }); assert.equal(imported.imported, 2);
  const agentsOut = join(root, 'agents-out'); await exportDir(agentsOut, { ...next.options, to: 'agents-md' });
  assert.equal(await readFile(join(agentsOut, 'AGENTS.md'), 'utf8'), (await readFile(join(agents, 'AGENTS.md'), 'utf8')).replace(/\[\[([a-z0-9_-]+)\]\]/g, '$1'));
  const cursor = join(root, 'cursor'); await mkdir(cursor); await writeFile(join(cursor, 'memory.mdc'), '---\ndescription: Context\n---\n# Cursor guidance\nUse typed memory.');
  assert.equal((await importDir(cursor, { ...next.options, from: 'cursor' })).imported, 1);
  await store.client.update(second.id, { status: 'canceled', closeReason: 'Synthetic archive' });
  const archived = join(root, 'archived'); await exportDir(archived, { ...options, to: 'claude-code' });
  await assert.rejects(readFile(join(archived, 'memories/review.md')), { code: 'ENOENT' });
  await store.fields(first.id, { artifact: true });
  const artifact = join(root, 'artifact'); await exportDir(artifact, { ...options, to: 'agents-md' });
  assert.doesNotMatch(await readFile(join(artifact, 'AGENTS.md'), 'utf8'), /Standing safety guidance/);
  await assert.rejects(readFile(join(artifact, 'memories/standing.md')), { code: 'ENOENT' });
});

test('import preflight refuses secrets, malformed data, collisions, unsupported formats and non-regular inputs without writes', async t => {
  const { root, options } = await tracker(t);
  const before = await snapshot(options.workspace);
  await assert.rejects(importDir('', { ...options, from: 'claude-code' }), { code: 'path' });
  const source = await fixture(root, { 'safe.md': 'Valid harmless note', 'unsafe.md': '---\nname: Pipeline guidance\nmetadata:\n  type: project\n---\nUse api_key=fake0000000000000000 for testing.\n' });
  await assert.rejects(importDir(source, { ...options, from: 'claude-code' }), /Credential/);
  assert.deepEqual(await snapshot(options.workspace), before);
  for (const content of ['---\n[broken\n---\nbody', '---\n- list\n---\nbody', '---\nnull\n---\nbody', '---\ntype: unsupported\n---\nbody']) {
    await writeFile(join(source, 'unsafe.md'), content); await assert.rejects(importDir(source, { ...options, from: 'claude-code' }));
  }
  await writeFile(join(source, 'unsafe.md'), Buffer.from([255, 254])); await assert.rejects(importDir(source, { ...options, from: 'claude-code' }), /UTF-8/);
  await writeFile(join(source, 'unsafe.md'), 'A safe note'); await writeFile(join(source, 'SAFE.md'), 'A different note');
  await assert.rejects(importDir(source, { ...options, from: 'claude-code' }), /duplicate slugs/);
  await rm(join(source, 'SAFE.md')); await symlink(join(source, 'safe.md'), join(source, 'symlink.md'));
  await assert.rejects(importDir(source, { ...options, from: 'claude-code' }), /Non-regular/);
  assert.throws(() => harness('unsupported')); assert.throws(() => harness('cursor', true));
  for (const value of ['../escape', '/absolute', 'dir/../escape', 'dir//file', 'dir/./file', 'dir\\file', 'bad\0file']) assert.throws(() => safePath(value));
  assert.equal(safePath('dir/file.md'), 'dir/file.md');
  assert.deepEqual(await snapshot(options.workspace), before);
});

test('import handles empty sources, names with hashes and absent YAML fields', async t => {
  const { root, options, store } = await tracker(t);
  const empty = join(root, 'empty'); await mkdir(empty);
  assert.equal((await importDir(empty, { ...options, from: 'claude-code' })).imported, 0);
  const source = await fixture(root, { '???': '', 'plain.md': '---\nname: ""\nmetadata: scalar\n---\n', [`${'a'.repeat(121)}.md`]: '---\nname: Long stem fallback\nmetadata: {}\n---\nContent', 'array.md': '---\nname: Scalar metadata\nmetadata: null\n---\nText' });
  assert.equal((await importDir(source, { ...options, from: 'claude-code' })).imported, 4);
  assert.ok((await store.read()).some(item => item.slug.startsWith('import-')));
});

test('export refuses symlink roots, symlink parents and files rather than overwriting them', async t => {
  const { root, options, store } = await tracker(t);
  await remember('Native export fact', { ...options, kind: 'reference', slug: 'native' });
  const outside = join(root, 'outside'); await mkdir(outside);
  const linked = join(root, 'linked'); await symlink(outside, linked);
  await assert.rejects(exportDir(linked, { ...options, to: 'claude-code' }), /regular directory/);
  const outsideBefore = await snapshot(outside);
  await assert.rejects(exportDir(join(linked, 'missing', 'out'), { ...options, to: 'claude-code' }), /regular directory/);
  assert.deepEqual(await snapshot(outside), outsideBefore);
  const out = join(root, 'out'); await mkdir(out); await symlink(outside, join(out, 'memories'));
  await assert.rejects(exportDir(out, { ...options, to: 'agents-md' }), /regular directory/);
  await rm(join(out, 'memories')); await mkdir(join(out, 'memories', 'native.md'), { recursive: true });
  await assert.rejects(exportDir(out, { ...options, to: 'claude-code' }), /overwrite/);
  const item = (await store.read())[0]; await store.fields(item.id, { kind: 'reference', source: 'claude-code:relative-file', original: Buffer.from(item.body).toString('base64'), edited: false, path: '../escape.md' });
  await assert.rejects(exportDir(join(root, 'unsafe'), { ...options, to: 'claude-code' }), /Unsafe source/);
  const rebound = new Store(options); assert.ok(rebound.client);
});

/** Direct native edits invalidate source preservation and empty files retain an explicit source identity. */
test('native semantic changes refuse re-import and empty source files round-trip exactly', async t => {
  const { root, options, store } = await tracker(t);
  const source = await fixture(root, { 'empty.md': '', 'note.md': 'Original semantic reference' });
  await importDir(source, { ...options, from: 'claude-code' });
  const output = join(root, 'original'); await exportDir(output, { ...options, to: 'claude-code' });
  assert.match(await readFile(join(output, 'memories/empty.md'), 'utf8'), /^<!-- pm-memory-policy:v1 empty; policy [a-f0-9]{64}; keep pm-memory-policy\.json -->\n$/);
  const item = (await store.read()).find(row => row.slug === 'note')!;
  await store.client.update(item.id, { body: 'Changed through another pm surface' });
  await assertNativeConflict(source, { ...options, from: 'claude-code' });
  const revised = join(root, 'native-revised'); await exportDir(revised, { ...options, to: 'claude-code' });
  assert.match(await readFile(join(revised, 'memories/note.md'), 'utf8'), /Changed through another pm surface/);
});

/** Require a typed import refusal and preserve the original tracker snapshot. */
async function assertImportRefused(source: string, options: Parameters<typeof importDir>[1], before: Record<string, string>, code = 'path'): Promise<void> {
  await assert.rejects(importDir(source, options), { constructor: MemoryError, code });
  assert.deepEqual(await snapshot(options.workspace), before);
}

test('import preserves missing/../note.md for the filesystem lookup', async t => {
  const { root, options } = await tracker(t);
  const source = await fixture(root, { 'note.md': 'Stable guidance' });
  const path = `${source}/missing/../note.md`;
  const before = await snapshot(options.workspace);
  const lstat = promises.lstat;
  const failure = await lstat(path).then(() => undefined, (error: NodeJS.ErrnoException) => error.code);
  const hook = t.mock.method(promises, 'lstat', lstat);
  syncFsMock(t, hook);
  const result = importDir(path, { ...options, from: 'claude-code' });
  // Windows can resolve dot segments during the native lookup.
  if (process.platform === 'win32' && failure === undefined) assert.equal((await result).imported, 1);
  else {
    await assert.rejects(result, { code: 'ENOENT' });
    assert.deepEqual(await snapshot(options.workspace), before);
  }
  assert.equal(hook.mock.calls[0].arguments[0], path);
});

test('missing relative import operands never disclose the working directory', async t => {
  const { root, options } = await tracker(t);
  const operand = relative(process.cwd(), root) + sep + ['missing', '..', 'note.md'].join(sep);
  await assert.rejects(importDir(operand, { ...options, from: 'claude-code' }), (error: NodeJS.ErrnoException) => {
    assert.equal(error.code, 'ENOENT');
    assert.ok(!error.message.includes(operand));
    assert.ok(!String(error).includes(process.cwd()));
    return true;
  });
});

test('import walks a relative directory operand with a trailing separator', async t => {
  const { root, options } = await tracker(t);
  const source = await fixture(root, { 'note.md': 'Stable guidance' });
  const path = relative(process.cwd(), source) + sep;
  assert.equal((await importDir(path, { ...options, from: 'claude-code' })).imported, 1);
});

for (const ancestor of [false, true]) {
  test(`import refuses a replaced ${ancestor ? 'ancestor' : 'file'} without changing the tracker`, async t => {
    const { root, options } = await tracker(t);
    const source = await fixture(root, { 'nested/note.md': 'Original guidance' });
    const path = join(source, 'nested', 'note.md');
    const replaced = ancestor ? join(source, 'nested') : path;
    const alternate = join(root, 'alternate');
    if (ancestor) await mkdir(alternate);
    await writeFile(ancestor ? join(alternate, 'note.md') : alternate, 'Replacement guidance');
    const before = await snapshot(options.workspace);
    afterLstat(t, path, async () => {
      await rename(replaced, join(root, 'detached'));
      await symlink(alternate, replaced, ancestor ? 'junction' : 'file');
    });
    await assertImportRefused(source, { ...options, from: 'claude-code' }, before);
  });
}

test('import caps reads at the validated length even when the file grows', async t => {
  const { root, options } = await tracker(t);
  const source = await fixture(root, { 'note.md': 'Stable guidance' });
  const path = join(source, 'note.md');
  const open = promises.open;
  const hook = t.mock.method(promises, 'open', async (file: Parameters<typeof open>[0], flags: Parameters<typeof open>[1]) => {
    const handle = await open(file, flags);
    if (!await sameImportEntry(file, path)) return handle;
    const read = handle.read.bind(handle);
    t.mock.method(handle, 'read', async (buffer: Buffer, offset: number, length: number, position: number) => {
      await truncate(path, 16 * 1024 * 1024 + 1);
      assert.ok(length <= Buffer.byteLength('Stable guidance'));
      return read(buffer, offset, length, position);
    });
    return handle;
  });
  syncFsMock(t, hook);
  const before = await snapshot(options.workspace);
  await assertImportRefused(source, { ...options, from: 'claude-code' }, before, 'privacy');
});

for (const peer of [false, true]) {
  test(`export refuses a replaced ${peer ? 'peer publication' : 'existing file'} even when its bytes match`, { concurrency: false }, async owner => {
    const originalLstat = promises.lstat;
    await owner.test('comparison and nested mock teardown', async t => {
      const { root, options } = await tracker(t);
      await remember('Stable guidance', { ...options, kind: 'reference', slug: 'note' });
      const output = join(root, 'output');
      const original = join(root, 'original');
      await exportDir(original, { ...options, to: 'claude-code' });
      const before = await snapshot(original);
      const note = join('memories', 'note.md');
      if (!peer) {
        await cp(original, output, { recursive: true });
        const bytes = await readFile(join(original, note));
        const different = Buffer.from(bytes);
        different[0] ^= 1;
        await writeFile(join(output, note), different);
        await assert.rejects(exportDir(output, { ...options, to: 'claude-code' }), { code: 'conflict' });
        await writeFile(join(output, note), bytes);
      }
      const path = join(output, note);
      const trackerBefore = await snapshot(options.workspace);
      afterLstat(t, path, async () => {
        await rename(path, join(root, 'detached.md'));
        await writeFile(path, await readFile(join(original, 'memories', 'note.md')));
      });
      await assert.rejects(exportDir(output, { ...options, to: 'claude-code', onStep: async step => {
        if (peer && step === 'permissions') await cp(original, output, { recursive: true });
      } }), { constructor: MemoryError, code: 'conflict' });
      assert.deepEqual(await snapshot(output), before);
      assert.deepEqual(await snapshot(options.workspace), trackerBefore);
      assert.ok(!(await readdir(root)).some(name => name.startsWith('.pm-memory-export-')));
      if (peer) await t.test('unreadable peer restores its mock before the outer mock', async sub => {
        const unreadable = join(root, 'unreadable-peer');
        const lstat = promises.lstat;
        const hook = sub.mock.method(promises, 'lstat', async (...args: Parameters<typeof lstat>) => {
          if (args[0] === join(unreadable, POLICY_MANIFEST)) throw Object.assign(new Error('Synthetic permission failure'), { code: 'EACCES' });
          return lstat(...args);
        });
        syncFsMock(sub, hook);
        await assert.rejects(exportDir(unreadable, { ...options, to: 'claude-code', onStep: async step => {
          if (step === 'permissions') await cp(original, unreadable, { recursive: true });
        } }), { constructor: MemoryError, code: 'conflict' });
        assert.deepEqual(await snapshot(unreadable), before);
      });
    });
    assert.equal(promises.lstat, originalLstat);
    assert.equal(namedLstat, originalLstat);
  });
}

for (const change of ['remove', 'truncate', 'touch'] as const) {
  test(`import refuses when a validated file changes at open or read (${change})`, async t => {
    const { root, options } = await tracker(t);
    const source = await fixture(root, { 'note.md': 'Stable guidance' });
    const path = join(source, 'note.md');
    const before = await snapshot(options.workspace);
    const open = promises.open;
    const hook = t.mock.method(promises, 'open', async (...args: Parameters<typeof open>) => {
      if (!await sameImportEntry(args[0], path)) return open(...args);
      if (change === 'remove') await rm(path);
      if (change === 'touch') await utimes(path, 1, 1);
      const handle = await open(...args);
      if (change === 'truncate') {
        const read = handle.read.bind(handle);
        t.mock.method(handle, 'read', async (buffer: Buffer, offset: number, length: number, position: number) => {
          await truncate(path, 0);
          return read(buffer, offset, length, position);
        });
      }
      return handle;
    });
    syncFsMock(t, hook);
    await assertImportRefused(source, { ...options, from: 'claude-code' }, before);
  });
}

test('import refuses a late change to a completed subtree', async t => {
  const { root, options } = await tracker(t);
  const source = await fixture(root, { 'a/note.md': 'Original note', 'z/other.md': 'Other note' });
  const before = await snapshot(options.workspace);
  afterLstat(t, join(source, 'z', 'other.md'), async () => {
    await writeFile(join(source, 'a', 'late.md'), 'Late note');
  });
  await assertImportRefused(source, { ...options, from: 'claude-code' }, before);
});

for (const zeroSize of [false, true]) {
  test(zeroSize ? 'zero-size regular import reads bytes through EOF' : 'ordinary import reads bytes through one source handle', async t => {
    const { root, options } = await tracker(t);
    const bytes = 'Ordinary guidance with its final newline.\n';
    const source = await fixture(root, { 'MEMORY.md': '- [Note](note.md)\n', 'note.md': bytes });
    const path = join(source, 'note.md');
    const output = join(root, 'output');
    const exportedPath = join(output, 'note.md');
    const open = promises.open;
    let sourceBytes = () => 0;
    let sourceOpens = 0;
    const hook = t.mock.method(promises, 'open', async (...args: Parameters<typeof open>) => {
      const handle = await open(...args);
      const isSource = await sameImportEntry(args[0], path);
      if (isSource || zeroSize && args[0] === exportedPath) {
        if (zeroSize) reportZeroSize(t, handle);
        const measured = measureFileReads(t, handle, zeroSize ? 7 : Infinity);
        if (isSource) { sourceBytes = measured; sourceOpens++; }
      }
      return handle;
    });
    syncFsMock(t, hook);
    const ordinaryRead = promises.readFile;
    const byName = t.mock.method(promises, 'readFile', async (...args: Parameters<typeof ordinaryRead>) => {
      if (await sameImportEntry(args[0], path)) assert.fail('Source bytes must come from the validated file handle');
      return ordinaryRead(...args);
    });
    syncFsMock(t, byName);
    const lstat = promises.lstat;
    const sourceStat = t.mock.method(promises, 'lstat', (async (input, options) => {
      const observed = await lstat(input, options);
      if ((await sameImportEntry(input, path) || zeroSize && input === exportedPath) && typeof observed.ino === 'bigint') {
        observed.ino = 0n;
        if (zeroSize) observed.size = 0n;
      }
      return observed;
    }) as typeof lstat);
    syncFsMock(t, sourceStat);
    assert.equal((await importDir(source, { ...options, from: 'claude-code' })).imported, 2);
    assert.equal(sourceOpens, 1);
    assert.equal(sourceBytes(), Buffer.byteLength(bytes));
    await exportDir(output, { ...options, to: 'claude-code' });
    assert.equal(await readFile(exportedPath, 'utf8'), bytes);
    if (zeroSize) {
      // The zero-size stat hint must not reject an existing export that has matching bytes.
      await exportDir(output, { ...options, to: 'claude-code' });
      await writeFile(exportedPath, bytes + 'Extra content');
      await assert.rejects(exportDir(output, { ...options, to: 'claude-code' }), { code: 'conflict' });
    }
  });
}
