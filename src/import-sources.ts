import { constants, type BigIntStats } from 'node:fs';
import { lstat, open, readdir, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { aggregateSize, MemoryError } from './core.ts';
import { safePath } from './portable-source.ts';

/** Both replacement and disappearance require a fresh source inventory. */
const RETRY_SOURCE = 'Retry with a stable directory of regular memory files';

/** Refuse a changed source without disclosing its path or contents. */
function sourceChanged(): MemoryError {
  return new MemoryError('path', 'Import source changed while reading', RETRY_SOURCE);
}

/** Compare kernel identities without rounding large inode numbers. */
function sameIdentity(left: BigIntStats, right: BigIntStats): boolean {
  return left.dev === right.dev && left.ino === right.ino;
}

/** Also detect edits to the selected file or directory while it was being inventoried. */
function requireUnchanged(before: BigIntStats, after: BigIntStats): void {
  if (!sameIdentity(before, after) || before.ctimeNs !== after.ctimeNs || before.size !== after.size) throw sourceChanged();
}

/** Allocate only the validated length, tolerate partial reads and refuse growth without an EOF probe. */
async function readSource(path: string, listed: BigIntStats, used: number): Promise<Buffer> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const opened = await file.stat({ bigint: true });
    if (!opened.isFile() || !sameIdentity(listed, opened)) throw sourceChanged();
    aggregateSize(used + Number(opened.size));
    requireUnchanged(listed, opened);
    const bytes = Buffer.alloc(Number(opened.size));
    for (let offset = 0; offset < bytes.length;) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (bytesRead === 0) throw sourceChanged();
      offset += bytesRead;
    }
    const after = await file.stat({ bigint: true });
    aggregateSize(used + Number(after.size));
    requireUnchanged(opened, after);
    return bytes;
  } finally {
    await file.close();
  }
}

/** Collect a sorted inventory and recheck all source names before passing a byte to the importer. */
export async function sources(path: string): Promise<{ path: string; bytes: Buffer }[]> {
  const parent = dirname(path);
  // Resolve the caller's parent using filesystem semantics (including symlinks and "..").
  // Keep the selected entry itself unresolved so that a final symlink is always refused.
  const canonicalParent = await realpath(parent);
  const name = basename(path);
  const root = name ? join(canonicalParent, name) : path;
  const initial = await lstat(root, { bigint: true });
  const entries = new Map<string, BigIntStats>();
  const result: { path: string; bytes: Buffer }[] = [];
  let used = 0;

  /** Record children before parents so that the final identity checks cover the entire walk. */
  async function visit(current: string, relative: string, listed: BigIntStats): Promise<void> {
    if (listed.isDirectory()) {
      for (const child of (await readdir(current)).sort()) {
        const childPath = join(current, child);
        await visit(childPath, relative ? `${relative}/${child}` : child, await lstat(childPath, { bigint: true }));
      }
    } else {
      if (!listed.isFile()) throw new MemoryError('path', 'Non-regular import source refused', 'Copy regular memory files to a dedicated import directory');
      const bytes = await readSource(current, listed, used);
      result.push({ path: safePath(relative || name), bytes });
      used += bytes.length;
    }
    entries.set(current, listed);
  }

  try {
    const ancestors = new Map<string, BigIntStats>();
    for (let directory = parent; ; directory = dirname(directory)) {
      ancestors.set(directory, await stat(directory, { bigint: true }));
      if (directory === dirname(directory)) break;
    }
    await visit(root, '', initial);
    for (const [current, listed] of entries) requireUnchanged(listed, await lstat(current, { bigint: true }));
    for (const [directory, before] of ancestors) {
      if (!sameIdentity(before, await stat(directory, { bigint: true }))) throw sourceChanged();
    }
    if (await realpath(parent) !== canonicalParent) throw sourceChanged();
    return result;
  } catch (cause) {
    if (cause instanceof MemoryError) throw cause;
    if (['ENOENT', 'ENOTDIR', 'ELOOP', 'ENXIO'].includes(String((cause as NodeJS.ErrnoException).code))) {
      throw new MemoryError('path', 'Import source became unavailable while reading', RETRY_SOURCE, { cause });
    }
    throw cause;
  }
}
