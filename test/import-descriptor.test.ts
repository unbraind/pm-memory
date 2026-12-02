import assert from 'node:assert/strict';
import fs, { mkdir, rename, symlink, truncate, writeFile, type FileHandle } from 'node:fs/promises';
import { constants } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, dirname, join, relative, sep } from 'node:path';
import { test, type TestContext } from 'node:test';
import { inspect } from 'node:util';
import { get, importDir, MemoryError, remember } from '../index.ts';
import { exportedPolicy, snapshot, tracker } from './helpers.ts';

const directoryModes = ['native', 'portable'] as const;
const directoryDescriptor = /^\/proc\/self\/fd\/[0-9]+$/;

/** Select the lookup contract for this test and force the portable mode when requested. */
async function usesDirectoryDescriptors(t: TestContext, mode: typeof directoryModes[number]): Promise<boolean> {
  if (mode === 'portable') {
    withoutDirectoryDescriptors(t);
    return false;
  }
  return process.platform === 'linux' && (await fs.stat('/proc/self/fd').catch(() => undefined))?.isDirectory() === true;
}

/** Observe real file handles for one selected fixture without replacing the SDK. */
async function observeOpen(t: TestContext, source: string, observe: (file: FileHandle, flags: Parameters<typeof fs.open>[1]) => void): Promise<void> {
  const selected = await fs.stat(source, { bigint: true });
  const open = fs.open;
  const hook = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const file = await open(...args);
    if (basename(String(args[0])) === basename(source)) {
      const opened = await file.stat({ bigint: true });
      if (selected.dev === opened.dev && selected.ino === opened.ino) observe(file, args[1]);
    }
    return file;
  });
  syncBuiltinESMExports();
  t.after(() => { hook.mock.restore(); syncBuiltinESMExports(); });
}

/** Match a directory entry across parent aliases without resolving the leaf itself. */
async function sameEntryPath(candidate: unknown, selected: string): Promise<boolean> {
  const path = String(candidate);
  return basename(path) === basename(selected) &&
    await fs.realpath(dirname(path)) === await fs.realpath(dirname(selected));
}

/** Build two regular trees and a caller symlink that initially selects the first. */
async function aliasedTrees(root: string): Promise<{ alias: string; selected: string; treeA: string; treeB: string; note: string; foreign: string }> {
  const treeA = join(root, 'home', 'source');
  const treeB = join(root, 'other', 'source');
  const alias = join(root, 'alias');
  await mkdir(treeA, { recursive: true });
  await mkdir(treeB, { recursive: true });
  const note = join(treeA, 'note.md');
  const foreign = join(treeB, 'note.md');
  await writeFile(note, 'Selected public note');
  await writeFile(foreign, 'Foreign public note');
  await symlink(dirname(treeA), alias, 'junction');
  return { alias, selected: join(alias, 'source'), treeA, treeB, note, foreign };
}

/** Require the stable public category and a diagnostic free of the fixture name. */
function refusal(code: string, source: string) {
  return (error: unknown): boolean => {
    assert.ok(error instanceof MemoryError);
    assert.equal(error.code, code);
    assert.ok(![error.message, error.remedy, JSON.stringify(error)].some(value => value.includes(basename(source))));
    return true;
  };
}

test('ordinary import reads the original bytes through one validated descriptor', async t => {
  const target = await tracker(t);
  const source = join(target.root, 'note.md');
  const original = Buffer.from('\uFEFF# Note\r\nCafé\r\n');
  await writeFile(source, original);
  const readFile = fs.readFile;
  const events: string[] = [];
  await observeOpen(t, source, (file, flags) => {
    assert.equal(Number(flags) & constants.O_NOFOLLOW, constants.O_NOFOLLOW | 0);
    const stat = file.stat.bind(file);
    const read = file.read.bind(file);
    t.mock.method(file, 'stat', (...args: Parameters<typeof stat>) => { events.push('stat'); return stat(...args); });
    t.mock.method(file, 'read', (bytes: Buffer, offset: number, length: number, position: number) => {
      events.push('read'); return read(bytes, offset, Math.min(3, length), position);
    });
    events.push('open');
  });
  const pathRead = t.mock.method(fs, 'readFile', async (...args: Parameters<typeof readFile>) => {
    assert.ok(!await sameEntryPath(args[0], source), 'source bytes were reopened by pathname');
    return readFile(...args);
  });
  syncBuiltinESMExports();
  try {
    const result = await importDir(source, { ...target.options, from: 'agents-md' });
    assert.deepEqual(result, { imported: 1, updated: 0, unchanged: 0, unresolved_links: 0 });
    assert.deepEqual(events.slice(0, 3), ['open', 'stat', 'read']);
    assert.equal(events.filter(event => event === 'open').length, 1);
    assert.equal((await target.store.read())[0].document?.original, original.toString('base64'));
  } finally {
    pathRead.mock.restore(); syncBuiltinESMExports();
  }
});

for (const changed of ['file', 'directory', 'parent'] as const) test(`import refuses a substituted ${changed} identity before any tracker write`, async t => {
  const target = await tracker(t);
  const before = await snapshot(target.workspace);
  const root = join(target.root, 'selected');
  const nested = join(root, 'nested');
  const source = join(nested, 'note.md');
  await mkdir(nested, { recursive: true });
  await writeFile(source, 'Public text');
  // Supply real metadata from an inert link or directory at the revalidation boundary.
  // The link has no target file. The reader always operates on the ordinary fixture.
  const other = join(target.root, 'other');
  if (changed === 'file') await symlink('absent', other);
  else await mkdir(other);
  const substitute = await fs.lstat(other, { bigint: true });
  const selected = changed === 'file' ? source : changed === 'directory' ? nested : target.root;
  const method = changed === 'parent' ? 'stat' : 'lstat';
  const lookup = fs[method];
  let replaced = false;
  await observeOpen(t, source, file => {
    const read = file.read.bind(file);
    t.mock.method(file, 'read', (bytes: Buffer, offset: number, length: number, position: number) => {
      replaced = true;
      return read(bytes, offset, length, position);
    });
  });
  let observedOriginal = false;
  let observedSubstitution = false;
  const hook = t.mock.method(fs, method, async (...args: Parameters<typeof lookup>) => {
    if (await sameEntryPath(args[0], selected)) {
      if (replaced) {
        observedSubstitution = true;
        return Promise.resolve(substitute);
      }
      observedOriginal = true;
    }
    return Reflect.apply(lookup, fs, args);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(importDir(root, { ...target.options, from: 'agents-md' }), refusal('path', source));
    assert.ok(observedOriginal, 'The original identity was observed');
    assert.ok(observedSubstitution, 'The replaced identity was revalidated after the read');
    assert.deepEqual(await snapshot(target.workspace), before);
  } finally { hook.mock.restore(); syncBuiltinESMExports(); }
});

test('growth after validation refuses before reading beyond the remaining aggregate budget', async t => {
  const target = await tracker(t);
  const root = join(target.root, 'selected');
  await mkdir(root);
  const first = join(root, 'a.md');
  const source = join(root, 'b.md');
  const limit = 16 * 1024 * 1024;
  const original = Buffer.from('Public text');
  await writeFile(first, '');
  await truncate(first, limit - original.length);
  await writeFile(source, original);
  const before = await snapshot(target.workspace);
  const requests: number[] = [];
  let bytesRead = 0;
  await observeOpen(t, source, file => {
    const read = file.read.bind(file);
    t.mock.method(file, 'read', async (buffer: Buffer, offset: number, length: number, position: number) => {
      requests.push(length);
      await truncate(source, original.length + 1);
      const result = await read(buffer, offset, length, position);
      bytesRead += result.bytesRead;
      return result;
    });
  });
  await assert.rejects(importDir(root, { ...target.options, from: 'agents-md' }), error => {
    assert.ok(refusal('privacy', source)(error));
    assert.match(String(error), /aggregate size limit/);
    return true;
  });
  assert.deepEqual(requests, [original.length]);
  assert.equal(bytesRead, original.length);
  assert.deepEqual(await snapshot(target.workspace), before);
});

for (const fault of ['different file', 'directory handle', 'short file', 'new size'] as const) test(`import closes the descriptor and refuses a ${fault}`, async t => {
  const target = await tracker(t);
  const source = join(target.root, 'public.md');
  await writeFile(source, 'Public text');
  const sibling = join(target.root, 'sibling');
  await writeFile(sibling, 'Distinct');
  const other = await fs.stat(fault === 'directory handle' ? target.root : sibling, { bigint: true });
  const before = await snapshot(target.workspace);
  let seen: FileHandle | undefined;
  await observeOpen(t, source, file => {
    seen = file;
    if (fault === 'short file') t.mock.method(file, 'read', () => ({ bytesRead: 0 }));
    else if (fault === 'new size') {
      const stat = file.stat.bind(file);
      let calls = 0;
      t.mock.method(file, 'stat', async () => {
        const value = await stat({ bigint: true });
        if (++calls === 2) value.size += 1n;
        return value;
      });
    } else t.mock.method(file, 'stat', () => other);
  });
  await assert.rejects(importDir(source, { ...target.options, from: 'agents-md' }), refusal('path', source));
  assert.equal(seen?.fd, -1);
  assert.deepEqual(await snapshot(target.workspace), before);
});

test('missing source, changed source namespace and unrelated I/O errors retain distinct diagnostics', async t => {
  const target = await tracker(t);
  const source = join(target.root, 'note.md');
  const run = (path: string) => importDir(path, { ...target.options, from: 'agents-md' });
  await assert.rejects(run(''), { code: 'ENOENT' });
  await writeFile(source, '');
  const before = await snapshot(target.workspace);
  for (const code of ['ELOOP', 'EIO', 'E_FIXTURE', undefined]) {
    const failure = Object.assign(new Error('Synthetic filesystem error at ' + source), { code, path: source });
    const open = fs.open;
    const hook = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
      if (await sameEntryPath(args[0], source)) throw failure;
      return open(...args);
    });
    syncBuiltinESMExports();
    try {
      await assert.rejects(run(source), error => {
        assert.ok(error instanceof Error);
        const diagnostic = error instanceof MemoryError ? error.cause : error;
        assert.ok(diagnostic instanceof Error);
        assert.equal((diagnostic as NodeJS.ErrnoException).code, code === 'E_FIXTURE' ? undefined : code);
        assert.notEqual(diagnostic, failure);
        assert.ok(!inspect(error, { depth: Infinity, showHidden: true }).includes(source));
        return code === 'ELOOP' ? refusal('path', source)(error) : true;
      });
    } finally { hook.mock.restore(); syncBuiltinESMExports(); }
  }
  const realpath = fs.realpath;
  const parent = await realpath(target.root);
  let lookups = 0;
  const hook = t.mock.method(fs, 'realpath', async (...args: Parameters<typeof realpath>) => {
    const current = await realpath(...args);
    if (current === parent && ++lookups > 1) return join(parent, 'different-parent');
    return current;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(run(source), refusal('path', source));
    assert.equal(lookups, 2);
  } finally { hook.mock.restore(); syncBuiltinESMExports(); }
  assert.deepEqual(await snapshot(target.workspace), before);
});

test('import preserves kernel semantics for dot segments and trailing separators', async t => {
  const target = await tracker(t);
  const root = join(target.root, 'sources');
  const dir = join(root, 'directory');
  const file = join(root, 'note.md');
  await mkdir(dir, { recursive: true });
  await writeFile(file, 'Public note');
  await writeFile(join(dir, 'other.md'), 'Separate note');
  const run = (path: string) => importDir(path, { ...target.options, from: 'agents-md' });
  const before = await snapshot(target.workspace);
  for (const suffix of ['/..', '/.', '/', '/missing/..']) {
    const operand = file + suffix;
    await assert.rejects(run(operand), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal((error as NodeJS.ErrnoException).code, 'ENOTDIR');
      assert.ok(!inspect(error, { depth: Infinity, showHidden: true }).includes(operand));
      return true;
    });
    assert.deepEqual(await snapshot(target.workspace), before);
  }
  for (const operand of [root + '/missing/../', root + '/missing/../note.md']) {
    await assert.rejects(run(operand), { code: 'ENOENT' });
    assert.deepEqual(await snapshot(target.workspace), before);
  }
  const alias = join(root, 'directory-link');
  await symlink('directory', alias, 'dir');
  await assert.rejects(run(alias + '/'), refusal('path', alias));
  await fs.unlink(alias);
  assert.equal((await run(dir + '/../')).imported, 2);
  const dotDirectory = await run(dir + '/.///');
  assert.equal(dotDirectory.imported + dotDirectory.updated + dotDirectory.unchanged, 1);
  assert.equal((await run(relative(process.cwd(), file))).unchanged, 1);
});

for (const mode of directoryModes) test(`directory replacement refuses before opening a leaf in ${mode} mode`, async t => {
  const anchored = await usesDirectoryDescriptors(t, mode);
  const target = await tracker(t);
  const root = join(target.root, 'sources');
  const nested = join(root, 'nested');
  const source = join(nested, 'note.md');
  await mkdir(nested, { recursive: true });
  await writeFile(source, 'Public note');
  const before = await snapshot(target.workspace);
  const nestedIdentity = await fs.stat(nested, { bigint: true });
  const readdir = fs.readdir;
  const open = fs.open;
  const visited: string[] = [];
  const leafLookups: string[] = [];
  const enumeratedPaths: string[] = [];
  let replaced = false;
  const lstat = fs.lstat;
  const listed = t.mock.method(fs, 'lstat', (async (...args: Parameters<typeof lstat>) => {
    const candidate = String(args[0]);
    if (basename(candidate) === 'note.md') {
      assert.equal(directoryDescriptor.test(dirname(candidate)), anchored);
      leafLookups.push(candidate);
    }
    return lstat(...args);
  }) as typeof lstat);
  const opened = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const name = basename(String(args[0]));
    if (directoryDescriptor.test(dirname(String(args[0])))) visited.push(name);
    assert.notEqual(name, 'note.md', 'A child open requires a freshly verified parent');
    return open(...args);
  });
  const enumerated = t.mock.method(fs, 'readdir', (async (...args: Parameters<typeof readdir>) => {
    const candidate = String(args[0]);
    assert.equal(directoryDescriptor.test(candidate), anchored);
    enumeratedPaths.push(candidate);
    const identity = await fs.stat(args[0], { bigint: true });
    const names = await readdir(...args);
    if (identity.dev === nestedIdentity.dev && identity.ino === nestedIdentity.ino) {
      // Move the enumerated fixture aside and leave an empty directory at its name.
      await rename(nested, join(root, 'retired'));
      await mkdir(nested);
      replaced = true;
    }
    return names;
  }) as typeof readdir);
  syncBuiltinESMExports();
  try {
    await assert.rejects(importDir(root, { ...target.options, from: 'agents-md' }), refusal('path', source));
    assert.ok(replaced, 'The original directory must have reached enumeration');
    assert.equal(enumeratedPaths.length, 2);
    assert.deepEqual(visited, anchored ? ['nested'] : []);
    assert.equal(leafLookups.length, 1, 'The selected directory supplies the child metadata lookup');
  } finally {
    opened.mock.restore(); enumerated.mock.restore(); listed.mock.restore(); syncBuiltinESMExports();
  }
  assert.deepEqual(await snapshot(target.workspace), before);
});

test('a replaced source with an inert symlink refuses without reaching a descriptor read', async t => {
  const target = await tracker(t);
  const source = join(target.root, 'note.md');
  await writeFile(source, 'Public note');
  const before = await snapshot(target.workspace);
  const open = fs.open;
  let replaced = false;
  const hook = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    if (await sameEntryPath(args[0], source)) {
      assert.equal(Number(args[1]) & constants.O_NOFOLLOW, constants.O_NOFOLLOW | 0);
      await rename(source, source + '.saved');
      await symlink('absent', source);
      replaced = true;
    }
    return open(...args);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(importDir(source, { ...target.options, from: 'agents-md' }), refusal('path', source));
    assert.ok(replaced);
  } finally { hook.mock.restore(); syncBuiltinESMExports(); }
  assert.deepEqual(await snapshot(target.workspace), before);
});

for (const zero of ['empty', 'misreported', 'budget exhausted'] as const) test(`zero-size input is checked within the byte budget: ${zero}`, async t => {
  const target = await tracker(t);
  const root = join(target.root, 'source');
  await mkdir(root);
  const source = join(root, 'zero.md');
  await writeFile(source, '');
  if (zero === 'budget exhausted') {
    const filled = join(root, 'filled.md');
    await writeFile(filled, '');
    await truncate(filled, 16 * 1024 * 1024);
  }
  const before = await snapshot(target.workspace);
  const requests: number[] = [];
  await observeOpen(t, source, file => {
    const read = file.read.bind(file);
    t.mock.method(file, 'read', (...request: [Buffer, number, number, number]) => {
      const [buffer, offset, length] = request;
      requests.push(length);
      if (zero === 'misreported') { buffer[offset] = 65; return { bytesRead: 1 }; }
      return read(...request);
    });
  });
  const result = importDir(root, { ...target.options, from: 'agents-md' });
  if (zero === 'empty') {
    assert.equal((await result).imported, 1);
    assert.deepEqual(requests, [1]);
  } else {
    await assert.rejects(result, refusal(zero === 'misreported' ? 'path' : 'privacy', source));
    assert.deepEqual(requests, zero === 'misreported' ? [1] : []);
    assert.deepEqual(await snapshot(target.workspace), before);
  }
});

test('the descriptor observer sees fixture files through an aliased temporary parent', async t => {
  const target = await tracker(t);
  const real = join(target.root, 'physical');
  const alias = join(target.root, 'temporary-alias');
  await mkdir(real);
  await symlink(real, alias, 'dir');
  const source = join(alias, 'note.md');
  await writeFile(source, 'Public note');
  const descriptors: number[] = [];
  await observeOpen(t, source, file => { descriptors.push(file.fd); });
  const response = await importDir(real, { ...target.options, from: 'agents-md' });
  assert.equal(response.imported, 1);
  assert.equal(descriptors.length, 1);
});

for (const mode of directoryModes) test(`anchor faults cannot redirect directory enumeration in ${mode} mode`, async t => {
  const anchored = await usesDirectoryDescriptors(t, mode);
  const target = await tracker(t);
  const source = join(target.root, 'sources');
  await mkdir(source);
  await writeFile(join(source, 'note.md'), 'Public note');
  const before = await snapshot(target.workspace);
  const stat = fs.stat;
  const readdir = fs.readdir;
  for (const fault of ['error', 'file', 'other directory']) {
    const other = await stat(fault === 'file' ? join(source, 'note.md') : target.root, { bigint: true });
    let anchorLookups = 0;
    let enumerations = 0;
    const checked = t.mock.method(fs, 'stat', (async (...args: Parameters<typeof stat>) => {
      if (directoryDescriptor.test(String(args[0]))) {
        anchorLookups++;
        if (fault === 'error') throw Object.assign(new Error('Synthetic unavailable anchor'), { code: 'ENOENT' });
        return other;
      }
      return stat(...args);
    }) as typeof stat);
    const enumerated = t.mock.method(fs, 'readdir', (async (...args: Parameters<typeof readdir>) => {
      if (directoryDescriptor.test(String(args[0])) || await sameEntryPath(args[0], source)) enumerations++;
      return readdir(...args);
    }) as typeof readdir);
    syncBuiltinESMExports();
    try {
      const response = importDir(source, { ...target.options, from: 'agents-md' });
      if (anchored) {
        await assert.rejects(response, error => {
          assert.ok(refusal('path', source)(error));
          assert.match(String(error), /Descriptor-relative import traversal is unavailable/);
          return true;
        });
        assert.equal(anchorLookups, 1);
        assert.equal(enumerations, 0);
      } else {
        const receipt = await response;
        assert.equal(receipt.imported + receipt.unchanged, 1);
        assert.equal(anchorLookups, 0);
        assert.equal(enumerations, 1);
      }
    } finally {
      checked.mock.restore(); enumerated.mock.restore(); syncBuiltinESMExports();
    }
  }
  if (anchored) assert.deepEqual(await snapshot(target.workspace), before);
  else assert.equal((await get('note', target.options)).body, 'Public note');
});

/** Force the portable reader without substituting the source filesystem or tracker SDK. */
function withoutDirectoryDescriptors(t: TestContext): () => boolean {
  let requested = false;
  const stat = fs.stat;
  const hook = t.mock.method(fs, 'stat', (async (...args: Parameters<typeof stat>) => {
    if (String(args[0]).startsWith('/proc/self/fd')) {
      requested = true;
      throw Object.assign(new Error('Synthetic unavailable descriptor namespace'), { code: 'ENOENT' });
    }
    return stat(...args);
  }) as typeof stat);
  syncBuiltinESMExports();
  t.after(() => { hook.mock.restore(); syncBuiltinESMExports(); });
  return () => requested;
}

for (const mode of ['unavailable procfs', 'non-Linux host'] as const) test(`portable directory import restores the complete manifest and bodies with ${mode}`, async t => {
  const source = await tracker(t);
  const target = await tracker(t);
  await remember('Original guidance\r\n', { ...source.options, slug: 'first', kind: 'reference' });
  await remember('Second source', { ...source.options, slug: 'second', kind: 'project', forceNew: true });
  const inventory = await exportedPolicy(source);
  const expected = await get('first', source.options);
  const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const descriptorProbe = withoutDirectoryDescriptors(t);
  const platform = mode === 'unavailable procfs' ? 'linux' : 'darwin';
  Object.defineProperty(process, 'platform', { ...originalPlatform, value: platform });
  try {
    assert.equal((await importDir(inventory.path, { ...target.options, from: 'agents-md' })).imported, 2);
    assert.equal((await get('first', target.options)).body, expected.body);
    assert.equal((await get('second', target.options)).body, 'Second source');
    assert.equal((await importDir(inventory.path, { ...target.options, from: 'agents-md' })).unchanged, 2);
    assert.equal(descriptorProbe(), platform === 'linux');
  } finally {
    Object.defineProperty(process, 'platform', originalPlatform);
  }
});

for (const boundary of ['enumeration', 'file open'] as const) test(`portable traversal checks changed ancestry at ${boundary} before a file read`, async t => {
  const target = await tracker(t);
  const root = join(target.root, 'sources');
  const nested = join(root, 'nested');
  const file = join(nested, 'note.md');
  await mkdir(nested, { recursive: true });
  await writeFile(file, 'Listed public note');
  const before = await snapshot(target.workspace);
  withoutDirectoryDescriptors(t);
  let changed = false;
  let openedLeaf = false;
  let readLeaf = false;

  /** Install a replacement made entirely from the test's own fixture files. */
  async function moveDirectory(): Promise<void> {
    await rename(nested, join(root, 'saved'));
    await mkdir(nested);
    await writeFile(file, 'Replacement note');
    changed = true;
  }

  const readdir = fs.readdir;
  const listed = t.mock.method(fs, 'readdir', (async (...args: Parameters<typeof readdir>) => {
    const result = await readdir(...args);
    if (boundary === 'enumeration' && await sameEntryPath(args[0], nested)) await moveDirectory();
    return result;
  }) as typeof readdir);
  const open = fs.open;
  const opened = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const handle = await open(...args);
    if (await sameEntryPath(args[0], file)) {
      openedLeaf = true;
      t.mock.method(handle, 'read', () => { readLeaf = true; return { bytesRead: 0 }; });
      if (boundary === 'file open') await moveDirectory();
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(importDir(root, { ...target.options, from: 'agents-md' }), refusal('path', file));
    assert.ok(changed);
    assert.equal(openedLeaf, boundary === 'file open');
    assert.equal(readLeaf, false);
  } finally {
    listed.mock.restore(); opened.mock.restore(); syncBuiltinESMExports();
  }
  assert.deepEqual(await snapshot(target.workspace), before);
});

test('swapping a source for a symlink between validation and read imports no outside bytes', async t => {
  const target = await tracker(t);
  const source = join(target.root, 'note.md');
  const outside = join(target.root, 'outside.md');
  await writeFile(source, 'Selected public note');
  await writeFile(outside, 'Outside public bytes');
  const outsideId = await fs.stat(outside, { bigint: true });
  const before = await snapshot(target.workspace);
  const open = fs.open;
  let swapped = false;
  let outsideReads = 0;
  const hook = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const matches = await sameEntryPath(args[0], source);
    if (matches && swapped === false) {
      swapped = true;
      assert.equal(Number(args[1]) & constants.O_NOFOLLOW, constants.O_NOFOLLOW | 0);
      await rename(source, source + '.saved');
      await symlink(outside, source);
    }
    const handle = await open(...args);
    const opened = await handle.stat({ bigint: true }).catch(() => undefined);
    if (opened && opened.dev === outsideId.dev && opened.ino === outsideId.ino) {
      const read = handle.read.bind(handle);
      t.mock.method(handle, 'read', (...request: [Buffer, number, number, number]) => {
        outsideReads += 1;
        return read(...request);
      });
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(importDir(source, { ...target.options, from: 'agents-md' }), refusal('path', source));
    assert.ok(swapped);
    assert.equal(outsideReads, 0);
  } finally { hook.mock.restore(); syncBuiltinESMExports(); }
  assert.deepEqual(await snapshot(target.workspace), before);
});

for (const mode of directoryModes) test(`retargeting an ancestor symlink during the walk refuses in ${mode} mode`, async t => {
  await usesDirectoryDescriptors(t, mode);
  const target = await tracker(t);
  const trees = await aliasedTrees(await fs.realpath(target.root));
  const before = await snapshot(target.workspace);
  const selectedId = await fs.stat(trees.treeA, { bigint: true });
  const foreignId = await fs.stat(trees.foreign, { bigint: true });
  let retargeted = false;
  let foreignReads = 0;
  const readdir = fs.readdir;
  const open = fs.open;
  const enumerated = t.mock.method(fs, 'readdir', (async (...args: Parameters<typeof readdir>) => {
    const identity = await fs.stat(args[0], { bigint: true });
    const selected = retargeted === false && identity.dev === selectedId.dev && identity.ino === selectedId.ino;
    if (selected) retargeted = true;
    if (selected) {
      await fs.unlink(trees.alias);
      await symlink(dirname(trees.treeB), trees.alias, 'junction');
    }
    return readdir(...args);
  }) as typeof readdir);
  const opened = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const handle = await open(...args);
    const openedId = await handle.stat({ bigint: true }).catch(() => undefined);
    if (openedId && openedId.dev === foreignId.dev && openedId.ino === foreignId.ino) {
      t.mock.method(handle, 'read', () => { foreignReads += 1; return { bytesRead: 0 }; });
    }
    return handle;
  });
  syncBuiltinESMExports();
  await assert.rejects(importDir(trees.selected, { ...target.options, from: 'agents-md' }), error => {
    assert.ok(refusal('path', trees.note)(error));
    assert.equal(retargeted, true);
    assert.equal(foreignReads, 0);
    return true;
  }).finally(() => { enumerated.mock.restore(); opened.mock.restore(); syncBuiltinESMExports(); });
  assert.deepEqual(await snapshot(target.workspace), before);
});

test('portable traversal does not admit bytes through a restored ancestor symlink', async t => {
  const target = await tracker(t);
  const trees = await aliasedTrees(await fs.realpath(target.root));
  withoutDirectoryDescriptors(t);
  const foreignId = await fs.stat(trees.foreign, { bigint: true });
  const lookups: string[] = [];
  let foreignReads = 0;
  let phase: 'idle' | 'listing' | 'await-open' | 'await-final' | 'done' = 'idle';

  /** Move the caller symlink without changing the physical tree. */
  async function pointAt(tree: string): Promise<void> {
    await fs.unlink(trees.alias);
    await symlink(dirname(tree), trees.alias, 'junction');
  }

  const callerLeaf = (candidate: unknown): boolean => String(candidate).startsWith(trees.alias + sep) && basename(String(candidate)) === 'note.md';
  const readdir = fs.readdir;
  const lstat = fs.lstat;
  const open = fs.open;
  const enumerated = t.mock.method(fs, 'readdir', (async (...args: Parameters<typeof readdir>) => {
    const path = String(args[0]);
    lookups.push(path);
    // Hold the other tree across name listing and the child identity capture, then restore
    // before the ancestor fence. A later open repeats that window around the handle.
    const startListing = phase === 'idle' && path.startsWith(trees.alias + sep);
    if (startListing) phase = 'listing';
    if (startListing) await pointAt(trees.treeB);
    return readdir(...args);
  }) as typeof readdir);
  const listed = t.mock.method(fs, 'lstat', (async (...args: Parameters<typeof lstat>) => {
    const listingLeaf = phase === 'listing' && callerLeaf(args[0]);
    const finalLeaf = phase === 'await-final' && callerLeaf(args[0]);
    if (listingLeaf) phase = 'await-open';
    if (finalLeaf) phase = 'done';
    if (finalLeaf) await pointAt(trees.treeB);
    const observed = await lstat(...args);
    if (listingLeaf || finalLeaf) await pointAt(trees.treeA);
    return observed;
  }) as typeof lstat);
  const opened = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const path = String(args[0]);
    lookups.push(path);
    const openingLeaf = phase === 'await-open' && callerLeaf(args[0]);
    if (openingLeaf) phase = 'await-final';
    if (openingLeaf) await pointAt(trees.treeB);
    const handle = await open(...args);
    if (openingLeaf) await pointAt(trees.treeA);
    const openedId = await handle.stat({ bigint: true }).catch(() => undefined);
    if (openedId && openedId.dev === foreignId.dev && openedId.ino === foreignId.ino) {
      const read = handle.read.bind(handle);
      t.mock.method(handle, 'read', (...request: [Buffer, number, number, number]) => {
        foreignReads += 1;
        return read(...request);
      });
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    assert.equal((await importDir(trees.selected, { ...target.options, from: 'agents-md' })).imported, 1);
    assert.equal((await get('note', target.options)).body, 'Selected public note');
  } finally {
    enumerated.mock.restore(); listed.mock.restore(); opened.mock.restore(); syncBuiltinESMExports();
  }
  assert.equal(foreignReads, 0);
  assert.equal(phase, 'idle');
  assert.ok(lookups.includes(trees.treeA));
  assert.ok(lookups.includes(trees.note));
  assert.ok(!lookups.some(path => path === trees.alias || path.startsWith(trees.alias + sep)));
});

for (const boundary of ['enumeration', 'leaf open'] as const) test(`portable traversal refuses a restored physical parent at ${boundary}`, async t => {
  const target = await tracker(t);
  const trees = await aliasedTrees(await fs.realpath(target.root));
  const container = dirname(trees.treeA);
  const before = await snapshot(target.workspace);
  withoutDirectoryDescriptors(t);
  let restored = false;
  let readLeaf = false;

  /** Move the physical parent away and back so its inode returns with a new change stamp. */
  async function restoreParent(): Promise<void> {
    const original = await fs.stat(container, { bigint: true });
    const saved = container + '.saved';
    await rename(container, saved);
    await rename(saved, container);
    let after = await fs.stat(container, { bigint: true });
    if (after.ctimeNs === original.ctimeNs) {
      await fs.utimes(container, after.atime, new Date(Number(after.mtimeMs) + 2000));
      after = await fs.stat(container, { bigint: true });
    }
    assert.equal(after.ino, original.ino);
    assert.notEqual(after.ctimeNs, original.ctimeNs);
    restored = true;
  }

  const readdir = fs.readdir;
  const open = fs.open;
  const enumerated = t.mock.method(fs, 'readdir', (async (...args: Parameters<typeof readdir>) => {
    const names = await readdir(...args);
    if (boundary === 'enumeration' && await sameEntryPath(args[0], trees.treeA)) await restoreParent();
    return names;
  }) as typeof readdir);
  const opened = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const handle = await open(...args);
    if (await sameEntryPath(args[0], trees.note)) {
      const read = handle.read.bind(handle);
      t.mock.method(handle, 'read', (...request: [Buffer, number, number, number]) => {
        readLeaf = true;
        return read(...request);
      });
      if (boundary === 'leaf open') await restoreParent();
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(importDir(trees.selected, { ...target.options, from: 'agents-md' }), refusal('path', trees.note));
    assert.ok(restored);
    assert.equal(readLeaf, false);
  } finally {
    enumerated.mock.restore(); opened.mock.restore(); syncBuiltinESMExports();
  }
  assert.deepEqual(await snapshot(target.workspace), before);
});

for (const mode of directoryModes) test(`a 100-level directory import has bounded source descriptors in ${mode} mode`, async t => {
  const anchored = await usesDirectoryDescriptors(t, mode);
  const target = await tracker(t);
  const root = join(target.root, 'deep');
  const nested = join(root, ...Array<string>(100).fill('d'));
  await mkdir(nested, { recursive: true });
  await writeFile(join(nested, 'note.md'), 'Deep public note\r\n');
  const open = fs.open;
  let active = 0;
  let maximum = 0;
  let exceeded = false;
  const hook = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const candidate = String(args[0]);
    if (!candidate.startsWith(root) && !candidate.startsWith('/proc/self/fd/')) return open(...args);
    if (basename(candidate) === 'note.md') assert.equal(directoryDescriptor.test(dirname(candidate)), anchored);
    if (active >= 2) {
      exceeded = true;
      throw new Error('Synthetic descriptor limit reached');
    }
    const file = await open(...args);
    maximum = Math.max(maximum, ++active);
    const close = file.close.bind(file);
    t.mock.method(file, 'close', async () => { try { await close(); } finally { active--; } });
    return file;
  });
  syncBuiltinESMExports();
  try {
    assert.equal((await importDir(root, { ...target.options, from: 'agents-md' })).imported, 1);
    const [memory] = await target.store.read();
    assert.equal(memory.body, 'Deep public note');
    assert.equal(memory.document?.original, Buffer.from('Deep public note\r\n').toString('base64'));
    assert.equal(active, 0);
    assert.equal(maximum, anchored ? 2 : 1);
  } finally {
    hook.mock.restore(); syncBuiltinESMExports();
    assert.equal(exceeded, false, 'The walk must release directory handles before visiting descendants');
  }
});

for (const mode of directoryModes) test(`only files contribute names to the inventory in ${mode} mode`, {
  skip: sep === '\\' ? 'The native separator cannot be a literal filename character' : false,
}, async t => {
  await usesDirectoryDescriptors(t, mode);
  const target = await tracker(t);
  const root = join(target.root, 'source');
  const empty = join(root, 'empty\\scratch');
  const nested = join(root, 'unused', 'inner\\scratch');
  const original = Buffer.from('Keep this note\r\n');
  await mkdir(empty, { recursive: true });
  await mkdir(nested, { recursive: true });
  await writeFile(join(root, 'note.md'), original);
  const run = (path = root) => importDir(path, { ...target.options, from: 'agents-md' });

  assert.equal((await run()).imported, 1);
  const [memory] = await target.store.read();
  assert.equal(memory.document?.original, original.toString('base64'));
  const before = await snapshot(target.workspace);

  for (const invalid of [join(empty, 'invalid.md'), join(nested, 'invalid.md'), join(root, 'invalid\\name.md')]) {
    await writeFile(invalid, 'Public test fixture');
    const open = fs.open;
    let invalidOpened = false;
    const hook = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
      if (await sameEntryPath(args[0], invalid)) invalidOpened = true;
      return open(...args);
    });
    syncBuiltinESMExports();
    try {
      await assert.rejects(run(), refusal('path', invalid));
      if (dirname(invalid) === root) await assert.rejects(run(invalid), refusal('path', invalid));
      assert.equal(invalidOpened, false);
      assert.deepEqual(await snapshot(target.workspace), before);
    } finally { hook.mock.restore(); syncBuiltinESMExports(); }
    await fs.unlink(invalid);
  }

  assert.equal((await run()).unchanged, 1);
  assert.deepEqual(await snapshot(target.workspace), before);
});
