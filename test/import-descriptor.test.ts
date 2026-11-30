import assert from 'node:assert/strict';
import fs, { mkdir, symlink, truncate, writeFile, type FileHandle } from 'node:fs/promises';
import { constants } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { importDir, MemoryError } from '../index.ts';
import { snapshot, tracker } from './helpers.ts';

/** Observe real file handles for one selected fixture without replacing the SDK. */
function observeOpen(t: TestContext, source: string, observe: (file: FileHandle, flags: Parameters<typeof fs.open>[1]) => void): void {
  const open = fs.open;
  const hook = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const file = await open(...args);
    if (args[0] === source) observe(file, args[1]);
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
  observeOpen(t, source, (file, flags) => {
    assert.equal(Number(flags) & constants.O_NOFOLLOW, constants.O_NOFOLLOW | 0);
    const stat = file.stat.bind(file);
    const read = file.read.bind(file);
    t.mock.method(file, 'stat', (...args: Parameters<typeof stat>) => { events.push('stat'); return stat(...args); });
    t.mock.method(file, 'read', (bytes: Buffer, offset: number, length: number, position: number) => {
      events.push('read'); return read(bytes, offset, Math.min(3, length), position);
    });
    events.push('open');
  });
  const pathRead = t.mock.method(fs, 'readFile', (...args: Parameters<typeof readFile>) => {
    assert.notEqual(args[0], source, 'source bytes were reopened by pathname');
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
  observeOpen(t, source, file => {
    const read = file.read.bind(file);
    t.mock.method(file, 'read', (bytes: Buffer, offset: number, length: number, position: number) => {
      replaced = true;
      return read(bytes, offset, length, position);
    });
  });
  let observations = 0;
  const hook = t.mock.method(fs, method, (...args: Parameters<typeof lookup>) => {
    if (args[0] === selected) {
      observations++;
      if (replaced) return Promise.resolve(substitute);
    }
    return Reflect.apply(lookup, fs, args);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(importDir(root, { ...target.options, from: 'agents-md' }), refusal('path', source));
    assert.equal(observations, 2);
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
  observeOpen(t, source, file => {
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
  observeOpen(t, source, file => {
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
  for (const code of ['ELOOP', 'EIO']) {
    const failure = Object.assign(new Error('Synthetic filesystem error'), { code });
    const open = fs.open;
    const hook = t.mock.method(fs, 'open', (...args: Parameters<typeof open>) => {
      if (args[0] === source) throw failure;
      return open(...args);
    });
    syncBuiltinESMExports();
    try {
      await assert.rejects(run(source), error => {
        if (code === 'EIO') return error === failure;
        assert.ok(error instanceof MemoryError && error.cause === failure);
        return refusal('path', source)(error);
      });
    } finally { hook.mock.restore(); syncBuiltinESMExports(); }
  }
  const realpath = fs.realpath;
  let lookups = 0;
  const hook = t.mock.method(fs, 'realpath', (...args: Parameters<typeof realpath>) => {
    if (args[0] === target.root && ++lookups > 1) return join(target.root, 'different-parent');
    return realpath(...args);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(run(source), refusal('path', source));
    assert.equal(lookups, 2);
  } finally { hook.mock.restore(); syncBuiltinESMExports(); }
  assert.deepEqual(await snapshot(target.workspace), before);
});
