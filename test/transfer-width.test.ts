import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { MemoryError } from '../src/core.ts';
import type { importDir } from '../src/transfer.ts';
import { filename, opened, width } from './support/wide-import-inventory.ts';

test('wide portable source enumeration reaches the real refusal in sorted traversal order', async () => {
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
  await assert.rejects(loaded.importDir(source, { workspace: source, from: 'claude-code' }), {
    constructor: MemoryError, code: 'validity', message: 'Portable policy manifest is missing',
  });
  assert.equal(opened.count, width);
  assert.equal(opened.first, filename(0));
  assert.equal(opened.last, filename(width - 1));
});
