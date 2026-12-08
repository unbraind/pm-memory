import assert from 'node:assert/strict';
import fs, { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { importDir, MemoryError } from '../index.ts';
import { snapshot, tracker } from './helpers.ts';
import { syncFsMock } from './support/file-observation.ts';
import { descriptorSkip, directoryDescriptor, supportsImportTraversal } from './support/import-capability.ts';

const descriptorOnly = { skip: await supportsImportTraversal() ? false : descriptorSkip };

/** Set the entry cap without leaking it to other tests. */
function entryLimit(t: TestContext, limit?: string): void {
  const previous = process.env.PM_MEMORY_IMPORT_MAX_ENTRIES;
  t.after(() => {
    if (previous === undefined) delete process.env.PM_MEMORY_IMPORT_MAX_ENTRIES;
    else process.env.PM_MEMORY_IMPORT_MAX_ENTRIES = previous;
  });
  if (limit === undefined) delete process.env.PM_MEMORY_IMPORT_MAX_ENTRIES;
  else process.env.PM_MEMORY_IMPORT_MAX_ENTRIES = limit;
}

test('wide source enumeration preserves sorted traversal and the real policy refusal', descriptorOnly, async t => {
  const { root, options } = await tracker(t);
  const source = join(root, 'source');
  await mkdir(source);
  const names = Array.from({ length: 128 }, (_, index) => `file-${String(index).padStart(3, '0')}.md`);
  for (const name of names.toReversed()) await writeFile(join(source, name), '');
  const marker = 'z-policy-marker.md';
  await writeFile(join(source, marker), 'pm-memory-policy:v1');
  entryLimit(t, String(names.length + 2));
  const open = fs.open;
  const opened: string[] = [];
  syncFsMock(t, t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const path = String(args[0]);
    const separator = path.lastIndexOf('/');
    if (directoryDescriptor.test(path.slice(0, separator))) opened.push(path.slice(separator + 1));
    return open(...args);
  }));
  const before = await snapshot(options.workspace);
  await assert.rejects(importDir(source, { ...options, from: 'claude-code' }), {
    constructor: MemoryError, code: 'validity', message: 'Portable policy manifest is missing',
  });
  assert.deepEqual(opened, [...names, marker]);
  assert.deepEqual(await snapshot(options.workspace), before);
});

test('a very wide directory stops streaming at the default entry limit', descriptorOnly, async t => {
  const { root, options } = await tracker(t);
  const source = join(root, 'source');
  await mkdir(source);
  const note = join(source, 'note.md');
  await writeFile(note, 'Stable note');
  entryLimit(t);
  const opendir = fs.opendir;
  let listed = 0;
  let closed = false;
  syncFsMock(t, t.mock.method(fs, 'opendir', async (...args: Parameters<typeof opendir>) => {
    const directory = await opendir(...args);
    if (!String(args[0]).startsWith('/proc/self/fd/')) return directory;
    t.mock.method(directory, Symbol.asyncIterator, async function* () {
      try {
        const child = await directory.read();
        assert.ok(child);
        for (let index = 0; index < 150_000; index++) { listed++; yield child; }
      } finally { await directory.close(); closed = true; }
    });
    return directory;
  }));
  const before = await snapshot(options.workspace);
  await assert.rejects(importDir(source, { ...options, from: 'claude-code' }), {
    constructor: MemoryError, code: 'import_entry_limit',
    message: 'Portable import exceeds the 10000-entry limit',
    remedy: 'Use a smaller inventory or raise PM_MEMORY_IMPORT_MAX_ENTRIES',
  });
  assert.equal(listed, 10_000); // The next name is observed but not retained, and the root already uses one slot.
  assert.equal(closed, true);
  assert.deepEqual(await snapshot(options.workspace), before);
});
