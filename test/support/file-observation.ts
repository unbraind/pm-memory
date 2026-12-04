import promises from 'node:fs/promises';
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
