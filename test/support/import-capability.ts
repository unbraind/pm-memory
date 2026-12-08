import { constants } from 'node:fs';
import { open, opendir, realpath, stat, statfs } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname } from 'node:path';

export const directoryDescriptor = /^\/proc\/self\/fd\/[0-9]+$/;
export const descriptorSkip = 'Host does not support verified procfs directory lookups';

/** Exercise a real directory handle, its procfs identity and descriptor-relative enumeration. */
export async function supportsImportTraversal(): Promise<boolean> {
  if (process.platform !== 'linux') return false;
  try {
    if ((await statfs('/proc/self/fd', { bigint: true })).type !== 0x9fa0n) return false;
    const file = await open(await realpath(tmpdir()), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      const expected = await file.stat({ bigint: true });
      const path = '/proc/self/fd/' + file.fd + '/.';
      const observed = await stat(path, { bigint: true });
      if (!observed.isDirectory() || expected.ino === 0n || observed.dev !== expected.dev || observed.ino !== expected.ino) return false;
      const directory = await opendir(path);
      await directory.close();
      return true;
    } finally { await file.close(); }
  } catch {
    return false;
  }
}

/** Match a known fixture entry at either its physical or descriptor-relative lookup. */
export async function sameImportEntry(candidate: unknown, selected: string): Promise<boolean> {
  const path = String(candidate);
  if (path === selected) return true;
  if (basename(path) !== basename(selected)) return false;
  const parent = await realpath(dirname(path)).catch(() => undefined);
  return parent !== undefined && parent === await realpath(dirname(selected));
}
