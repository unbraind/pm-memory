import promises from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import type { TestContext } from 'node:test';

/** Run a fixture mutation immediately after the first path observation. */
export function afterLstat(t: TestContext, target: string, change: () => Promise<void>): void {
  const lstat = promises.lstat;
  let changed = false;
  const hook = t.mock.method(promises, 'lstat', (async (path, options) => {
    const observed = await lstat(path, options);
    if (path === target && !changed) {
      changed = true;
      await change();
    }
    return observed;
  }) as typeof lstat);
  syncFsMock(t, hook);
}

/** Expose a built-in mock to named imports and restore those bindings after the test. */
export function syncFsMock(t: TestContext, hook: { mock: { restore(): void } }): void {
  syncBuiltinESMExports();
  t.after(() => { hook.mock.restore(); syncBuiltinESMExports(); });
}

/** Model a regular pseudo-file: stat reports zero while reads still return fixture bytes. */
export function reportZeroSize(t: TestContext, handle: FileHandle): void {
  const stat = handle.stat.bind(handle);
  t.mock.method(handle, 'stat', (async (options: { bigint: true }) => {
    const observation = await stat(options);
    observation.size = 0n;
    return observation;
  }) as typeof stat);
}

/** Count bytes returned through one handle and optionally force short reads. */
export function measureFileReads(t: TestContext, handle: FileHandle, maxChunk = Infinity): () => number {
  const read = handle.read.bind(handle);
  let bytes = 0;
  t.mock.method(handle, 'read', async (buffer: Buffer, offset: number, length: number, position: number) => {
    const result = await read(buffer, offset, Math.min(length, maxChunk), position);
    bytes += result.bytesRead;
    return result;
  });
  return () => bytes;
}
