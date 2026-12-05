import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { MemoryError } from '../src/core.ts';
import type { importDir } from '../src/transfer.ts';
import { filename, opened, originalWidth, tally } from './support/wide-import-inventory.ts';

function virtualImport(t: TestContext, width: number, limit?: string) {
  const previous = process.env.PM_MEMORY_IMPORT_MAX_ENTRIES;
  t.after(() => {
    if (previous === undefined) delete process.env.PM_MEMORY_IMPORT_MAX_ENTRIES;
    else process.env.PM_MEMORY_IMPORT_MAX_ENTRIES = previous;
  });
  if (limit === undefined) delete process.env.PM_MEMORY_IMPORT_MAX_ENTRIES;
  else process.env.PM_MEMORY_IMPORT_MAX_ENTRIES = limit;
  Object.assign(tally, { width, observed: 0, listed: 0, verified: 0 });
  Object.assign(opened, { count: 0, first: '', last: '' });
  // Substitute only the bound-reader boundary. The import traversal, path and byte
  // checks, and manifest admission run unchanged over a virtual filesystem.
  const transfer = new URL('../src/transfer.ts', import.meta.url);
  const inventory = new URL('./support/wide-import-inventory.ts', import.meta.url);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      return next(context.parentURL === transfer.href && specifier === './filesystem-entry.ts' ? inventory.href : specifier, context);
    },
  });
  const require = createRequire(import.meta.url);
  const loaded = (() => {
    try { return require('../src/transfer.ts') as { importDir: typeof importDir }; }
    finally { hook.deregister(); }
  })();
  const source = join(import.meta.dirname, 'unused-wide-import-fixture');
  return () => loaded.importDir(source, { workspace: source, from: 'claude-code' });
}

test('wide portable source enumeration reaches the real refusal in sorted traversal order', async t => {
  const run = virtualImport(t, originalWidth, String(originalWidth + 3));
  await assert.rejects(run(), {
    constructor: MemoryError, code: 'validity', message: 'Portable policy manifest is missing',
  });
  assert.equal(opened.count, originalWidth);
  assert.equal(opened.first, filename(0));
  assert.equal(opened.last, filename(originalWidth - 1));
  assert.equal(tally.verified, originalWidth + 3);
});

test('a tree one entry over the default refuses before retaining more than the limit', async t => {
  const limit = 10_000;
  const run = virtualImport(t, limit - 2);
  await assert.rejects(run(), {
    constructor: MemoryError, code: 'import_entry_limit',
    message: 'Portable import exceeds the 10000-entry limit',
    remedy: 'Use a smaller inventory or raise PM_MEMORY_IMPORT_MAX_ENTRIES',
  });
  assert.equal(tally.listed + 1, limit); // Admitted names plus the root.
  assert.equal(tally.observed, 2); // Only the root and wide subtree became entry records.
  assert.equal(opened.count, 0);
  assert.equal(tally.verified, 0);
});
