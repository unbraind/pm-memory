import assert from 'node:assert/strict';
import fs, { mkdir, rename, symlink, truncate, writeFile, type FileHandle } from 'node:fs/promises';
import { constants } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, dirname, join, relative, sep } from 'node:path';
import { test, type TestContext } from 'node:test';
import { inspect } from 'node:util';
import { get, importDir, MemoryError, remember } from '../index.ts';
import { snapshot, tracker } from './helpers.ts';

import { descriptorSkip, directoryDescriptor, sameImportEntry, supportsImportTraversal } from './support/import-capability.ts';

const descriptorOnly = { skip: await supportsImportTraversal() ? false : descriptorSkip };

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
    assert.ok(!await sameImportEntry(args[0], source), 'source bytes were reopened by pathname');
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

for (const changed of ['file', 'directory', 'parent'] as const) test(`import refuses a substituted ${changed} identity before any tracker write`, descriptorOnly, async t => {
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
    if (await sameImportEntry(args[0], selected)) {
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

test('growth after validation refuses before reading beyond the remaining aggregate budget', descriptorOnly, async t => {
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
  await assert.rejects(run(''), { code: 'path' });
  await writeFile(source, '');
  const before = await snapshot(target.workspace);
  for (const code of ['ELOOP', 'EIO', 'E_FIXTURE', undefined]) {
    const failure = Object.assign(new Error('Synthetic filesystem error at ' + source), { code, path: source });
    const open = fs.open;
    const hook = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
      if (await sameImportEntry(args[0], source)) throw failure;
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
  if (descriptorOnly.skip === false) {
    assert.equal((await run(dir + '/../')).imported, 2);
    const dotDirectory = await run(dir + '/.///');
    assert.equal(dotDirectory.imported + dotDirectory.updated + dotDirectory.unchanged, 1);
    assert.equal((await run(relative(process.cwd(), file))).unchanged, 1);
  } else {
    assert.equal((await run(relative(process.cwd(), file))).imported, 1);
  }
});

test('a replaced source with an inert symlink refuses without reaching a descriptor read', async t => {
  const target = await tracker(t);
  const source = join(target.root, 'note.md');
  await writeFile(source, 'Public note');
  const before = await snapshot(target.workspace);
  const open = fs.open;
  let replaced = false;
  const hook = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    if (await sameImportEntry(args[0], source)) {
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

test('the descriptor observer sees fixture files through an aliased temporary parent', descriptorOnly, async t => {
  const target = await tracker(t);
  const real = join(target.root, 'physical');
  const alias = join(target.root, 'temporary-alias');
  await mkdir(real);
  await symlink(real, alias, 'dir');
  const source = join(alias, 'tree', 'note.md');
  await mkdir(join(real, 'tree'));
  await writeFile(source, 'Public note');
  const descriptors: number[] = [];
  await observeOpen(t, source, file => { descriptors.push(file.fd); });
  const response = await importDir(join(alias, 'tree'), { ...target.options, from: 'agents-md' });
  assert.equal(response.imported, 1);
  assert.equal(descriptors.length, 1);
});

test('anchor faults refuse before directory enumeration', descriptorOnly, async t => {
  const target = await tracker(t);
  const source = join(target.root, 'sources');
  await mkdir(source);
  const note = join(source, 'note.md');
  await writeFile(note, 'Public note');
  const before = await snapshot(target.workspace);
  const stat = fs.stat;
  const opendir = fs.opendir;
  for (const fault of ['error', 'file', 'other directory']) {
    const other = await stat(fault === 'file' ? note : target.root, { bigint: true });
    const checked = t.mock.method(fs, 'stat', (async (...args: Parameters<typeof stat>) => {
      if (!directoryDescriptor.test(String(args[0]))) return stat(...args);
      if (fault === 'error') throw Object.assign(new Error('Unavailable directory anchor'), { code: 'ENOENT' });
      return other;
    }) as typeof stat);
    const enumerated = t.mock.method(fs, 'opendir', opendir);
    syncBuiltinESMExports();
    try {
      await assert.rejects(importDir(source, { ...target.options, from: 'agents-md' }), {
        code: 'path', message: 'Descriptor-relative import traversal is unavailable',
      });
      assert.equal(enumerated.mock.callCount(), 0);
    } finally {
      checked.mock.restore(); enumerated.mock.restore(); syncBuiltinESMExports();
    }
  }
  assert.deepEqual(await snapshot(target.workspace), before);
});

test('directory opens refuse an unavailable identity and redact I/O failures', descriptorOnly, async t => {
  const target = await tracker(t);
  const source = join(await fs.realpath(target.root), 'enumeration-fixture');
  await mkdir(source);
  const before = await snapshot(target.workspace);
  const open = fs.open;
  const run = () => importDir(source, { ...target.options, from: 'agents-md' });
  for (const code of ['ENOENT', 'EIO', 'no directory identity'] as const) {
    let acquired: FileHandle | undefined;
    const opened = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
      if (args[0] !== source) return open(...args);
      if (code !== 'no directory identity') throw Object.assign(new Error('Synthetic I/O failure: ' + source), { code });
      const handle = await open(...args);
      acquired = handle;
      const stat = handle.stat.bind(handle);
      t.mock.method(handle, 'stat', async () => { const opened = await stat({ bigint: true }); opened.ino = 0n; return opened; });
      return handle;
    });
    syncBuiltinESMExports();
    try {
      await assert.rejects(run(), error => {
        assert.ok(error instanceof Error);
        assert.ok(!inspect(error, { depth: Infinity, showHidden: true }).includes(source));
        if (code === 'no directory identity') {
          assert.ok(refusal('path', source)(error));
          assert.match(error.message, /Descriptor-relative import traversal is unavailable/);
        } else if (code === 'ENOENT') {
          assert.ok(refusal('path', source)(error));
          assert.equal((error.cause as NodeJS.ErrnoException).code, code);
        } else {
          assert.equal((error as NodeJS.ErrnoException).code, code);
        }
        return true;
      });
      if (code === 'no directory identity') assert.equal(acquired?.fd, -1);
    } finally { opened.mock.restore(); syncBuiltinESMExports(); }
  }
  assert.deepEqual(await snapshot(target.workspace), before);
});

for (const platform of ['darwin', 'linux'] as const) test(`directory import fails closed without descriptor capability on ${platform}`, async t => {
  const target = await tracker(t);
  const source = join(target.root, 'source');
  await mkdir(source);
  const note = join(source, 'note.md');
  await writeFile(note, 'Public note');
  const before = await snapshot(target.workspace);
  const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const statfs = fs.statfs;
  const checked = t.mock.method(fs, 'statfs', (async (...args: Parameters<typeof statfs>) => {
    if (String(args[0]).startsWith('/proc/self/fd')) throw Object.assign(new Error('Descriptor namespace unavailable'), { code: 'ENOENT' });
    return statfs(...args);
  }) as typeof statfs);
  const matchingProbes = () => checked.mock.calls.filter(call => String(call.arguments[0]).startsWith('/proc/self/fd')).length;
  const enumerated = t.mock.method(fs, 'opendir', fs.opendir);
  const pathEnumeration = t.mock.method(fs, 'readdir', fs.readdir);
  syncBuiltinESMExports();
  Object.defineProperty(process, 'platform', { ...originalPlatform, value: platform });
  try {
    await assert.rejects(importDir(source, { ...target.options, from: 'agents-md' }), {
      code: 'path', message: 'Descriptor-relative import traversal is unavailable',
    });
    assert.equal(matchingProbes(), platform === 'linux' ? 1 : 0);
    assert.equal(enumerated.mock.callCount(), 0);
    assert.equal(pathEnumeration.mock.callCount(), 0);
    assert.deepEqual(await snapshot(target.workspace), before);
    assert.equal((await importDir(note, { ...target.options, from: 'agents-md' })).imported, 1);
    assert.equal((await get('note', target.options)).body, 'Public note');
  } finally {
    Object.defineProperty(process, 'platform', originalPlatform);
    checked.mock.restore(); enumerated.mock.restore(); pathEnumeration.mock.restore(); syncBuiltinESMExports();
  }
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
    const matches = await sameImportEntry(args[0], source);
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

test('retargeting a real ancestor during the walk never opens the replacement tree', descriptorOnly, async t => {
  const target = await tracker(t);
  const root = await fs.realpath(target.root);
  const source = join(root, 'sources');
  const ancestor = join(source, 'nested');
  await mkdir(join(ancestor, 'inner'), { recursive: true });
  await writeFile(join(ancestor, 'inner', 'note.md'), 'Original nested note');
  const before = await snapshot(target.workspace);
  const open = fs.open;
  const replacements: { dev: bigint; ino: bigint }[] = [];
  let retargeted = false;
  let replacementOpens = 0;
  // Rename the real ancestor away and build a different tree at its pathname
  // after its descriptor is open and before the walker opens the next step.
  const hook = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const path = String(args[0]);
    if (!retargeted && basename(path) === 'inner' && directoryDescriptor.test(dirname(path))) {
      retargeted = true;
      await rename(ancestor, ancestor + '.moved');
      await mkdir(join(ancestor, 'inner'), { recursive: true });
      await writeFile(join(ancestor, 'inner', 'note.md'), 'Replacement nested note');
      for (const entry of [ancestor, join(ancestor, 'inner'), join(ancestor, 'inner', 'note.md')]) replacements.push(await fs.stat(entry, { bigint: true }));
    }
    const handle = await open(...args);
    const opened = await handle.stat({ bigint: true }).catch(() => undefined);
    if (opened && replacements.some(entry => entry.dev === opened.dev && entry.ino === opened.ino)) replacementOpens += 1;
    return handle;
  });
  syncBuiltinESMExports();
  let outcome: unknown;
  try {
    outcome = await importDir(source, { ...target.options, from: 'agents-md' }).catch((error: unknown) => error);
  } finally { hook.mock.restore(); syncBuiltinESMExports(); }
  assert.ok(retargeted, 'The real ancestor was retargeted mid-walk');
  assert.equal(replacementOpens, 0, 'No entry of the replacement tree was opened');
  const after = await snapshot(target.workspace);
  if (outcome instanceof Error) {
    assert.ok(refusal('path', source)(outcome));
    assert.deepEqual(after, before);
  } else {
    assert.ok(Object.values(after).some(text => text.includes('Original nested note')));
    assert.ok(!Object.values(after).some(text => text.includes('Replacement nested note')));
  }
});

test('every directory transition, listing, and child open stays descriptor-relative', descriptorOnly, async t => {
  const target = await tracker(t);
  const root = await fs.realpath(target.root);
  const source = join(root, 'sources');
  const left = join(source, 'a', 'deep');
  const right = join(source, 'b');
  await mkdir(left, { recursive: true });
  await mkdir(right);
  await writeFile(join(left, 'first.md'), 'First note');
  await writeFile(join(right, 'second.md'), 'Second note');
  const opens: string[] = [];
  const directories: string[] = [];
  const open = fs.open;
  const opendir = fs.opendir;
  const inSource = (path: string) => path === source || path.startsWith(source + sep);
  const opened = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const path = String(args[0]);
    const parent = dirname(path);
    // The tracker SDK also opens entries through procfs. Identify the source by the directory the descriptor names.
    if (inSource(path) || directoryDescriptor.test(parent) && inSource(await fs.realpath(parent))) {
      assert.equal(Number(args[1]) & constants.O_NOFOLLOW, constants.O_NOFOLLOW | 0);
      opens.push(path);
    }
    return open(...args);
  });
  const listed = t.mock.method(fs, 'opendir', async (...args: Parameters<typeof opendir>) => {
    const path = String(args[0]);
    if (inSource(await fs.realpath(path))) directories.push(path);
    return opendir(...args);
  });
  syncBuiltinESMExports();
  try {
    assert.equal((await importDir(source, { ...target.options, from: 'agents-md' })).imported, 2);
    assert.equal(opens[0], source);
    assert.ok(opens.slice(1).every(path => directoryDescriptor.test(dirname(path))));
    assert.deepEqual(opens.slice(1).map(path => basename(path)), ['a', 'deep', 'first.md', '..', '..', 'b', 'second.md', '..']);
    assert.equal(directories.length, 4);
    assert.ok(directories.every(path => directoryDescriptor.test(dirname(path))));
  } finally {
    opened.mock.restore(); listed.mock.restore(); syncBuiltinESMExports();
  }
});

test('a 100-level directory import has bounded source descriptors', descriptorOnly, async t => {
  const target = await tracker(t);
  const root = join(await fs.realpath(target.root), 'deep');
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
    if (basename(candidate) === 'note.md') assert.equal(directoryDescriptor.test(dirname(candidate)), true);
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
    assert.equal(maximum, 2);
  } finally {
    hook.mock.restore(); syncBuiltinESMExports();
    assert.equal(exceeded, false, 'The walk must release directory handles before visiting descendants');
  }
});

test('only files contribute names to the directory inventory', descriptorOnly, async t => {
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
      if (await sameImportEntry(args[0], invalid)) invalidOpened = true;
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
