import { constants, type BigIntStats } from 'node:fs';
import { lstat, open, readdir, realpath, stat, type FileHandle } from 'node:fs/promises';
import { constants as osConstants } from 'node:os';
import { basename, dirname, parse, sep } from 'node:path';
import { aggregateSize, MemoryError } from './core.ts';
import { safePath } from './portable-source.ts';

/** Both replacement and disappearance require a fresh source inventory. */
const RETRY_SOURCE = 'Retry with a stable directory of regular memory files';

/** Refuse a changed source without disclosing its path or contents. */
function sourceChanged(): MemoryError {
  return new MemoryError('path', 'Import source changed while reading', RETRY_SOURCE);
}

/** Retain the system error classification without exposing the original error or its path. */
function safeFilesystemError(error: unknown): NodeJS.ErrnoException {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  const safe = new Error('Import source filesystem operation failed') as NodeJS.ErrnoException;
  if (typeof code === 'string' && Object.hasOwn(osConstants.errno, code)) safe.code = code;
  return safe;
}

/** Keep a typed source refusal and normalize a filesystem failure before it leaves the reader. */
function importReadError(error: unknown): Error {
  if (error instanceof MemoryError) return error;
  const cause = safeFilesystemError(error);
  if (['ENOENT', 'ENOTDIR', 'ELOOP', 'ENXIO'].includes(String(cause.code))) {
    return new MemoryError('path', 'Import source became unavailable while reading', RETRY_SOURCE, { cause });
  }
  return cause;
}

/** Compare kernel identities without rounding large inode numbers. */
function sameIdentity(left: BigIntStats, right: BigIntStats): boolean {
  return left.dev === right.dev && left.ino === right.ino;
}

/** Also detect edits to the selected file or directory while it was being inventoried. */
function requireUnchanged(before: BigIntStats, after: BigIntStats): void {
  if (!sameIdentity(before, after) || before.ctimeNs !== after.ctimeNs || before.size !== after.size) throw sourceChanged();
}

/** Allocate only the validated length and refuse a zero-length report if a bounded probe sees data. */
async function readSource(file: FileHandle, opened: BigIntStats, used: number): Promise<Buffer> {
  const bytes = Buffer.alloc(Number(opened.size));
  let hasUnexpectedByte = false;
  if (bytes.length === 0) {
    // A virtual filesystem can report zero for a readable file. Refuse a
    // misleading size instead of importing an empty document.
    aggregateSize(used + 1);
    hasUnexpectedByte = (await file.read(Buffer.alloc(1), 0, 1, 0)).bytesRead > 0;
  }
  for (let offset = 0; offset < bytes.length;) {
    const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
    if (bytesRead === 0) throw sourceChanged();
    offset += bytesRead;
  }
  const after = await file.stat({ bigint: true });
  aggregateSize(used + Number(after.size));
  requireUnchanged(opened, after);
  if (hasUnexpectedByte) {
    throw new MemoryError('path', 'Import source reports an inconsistent size', 'Copy the contents to an ordinary regular file and retry');
  }
  return bytes;
}

/** Address descendants through a verified directory descriptor, or refuse before enumeration. */
async function directoryAnchor(file: FileHandle, opened: BigIntStats): Promise<string> {
  const anchor = `/proc/self/fd/${file.fd}`;
  const anchored = await stat(anchor, { bigint: true }).catch(() => undefined);
  if (!anchored?.isDirectory() || !sameIdentity(opened, anchored)) {
    throw new MemoryError('path', 'Descriptor-relative import traversal is unavailable', 'Import a regular file or use Linux with procfs available');
  }
  return anchor;
}

/** Keep kernel pathname semantics while removing trailing separators from the no-follow open. */
function sourceEntry(path: string): string {
  const rootLength = parse(path).root.length;
  let end = path.length;
  while (end > rootLength && path[end - 1] === '/') end--;
  return path.slice(0, end);
}

/** Collect a sorted inventory and recheck all source names before passing a byte to the importer. */
export async function sources(path: string): Promise<{ path: string; bytes: Buffer }[]> {
  let initial: BigIntStats;
  try {
    // Let the filesystem resolve the complete operand, including directory
    // requirements from a trailing separator or a final "." or "..".
    initial = await lstat(path, { bigint: true });
  } catch (error) {
    throw safeFilesystemError(error);
  }
  const root = sourceEntry(path);
  const parent = dirname(root);
  const entries: { relative: string; listed: BigIntStats }[] = [];
  const result: { path: string; bytes: Buffer }[] = [];
  let used = 0;

  /** Validate the opened entry, and keep every directory open while visiting its children. */
  async function visit(current: string, relative: string, listed: BigIntStats): Promise<void> {
    if (!listed.isDirectory() && !listed.isFile()) {
      throw new MemoryError('path', 'Non-regular import source refused', 'Copy regular memory files to a dedicated import directory');
    }
    const file = await open(current, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const opened = await file.stat({ bigint: true });
      if (listed.isDirectory() ? !opened.isDirectory() : !opened.isFile()) throw sourceChanged();
      if (!sameIdentity(listed, opened)) throw sourceChanged();
      if (opened.isFile()) aggregateSize(used + Number(opened.size));
      requireUnchanged(listed, opened);
      if (opened.isDirectory()) {
        const anchor = await directoryAnchor(file, opened);
        for (const child of (await readdir(anchor)).sort()) {
          const childPath = anchor + '/' + child;
          const name = safePath(relative ? `${relative}/${child}` : child);
          await visit(childPath, name, await lstat(childPath, { bigint: true }));
        }
      } else {
        const name = safePath(relative || basename(root));
        const bytes = await readSource(file, opened, used);
        result.push({ path: name, bytes });
        used += bytes.length;
      }
      entries.push({ relative, listed });
    } finally {
      await file.close();
    }
  }

  try {
    const canonicalParent = await realpath(parent);
    const ancestors = new Map<string, BigIntStats>();
    for (let directory = parent; ; directory = dirname(directory)) {
      ancestors.set(directory, await stat(directory, { bigint: true }));
      if (directory === dirname(directory)) break;
    }
    const listed = root === path ? initial : await lstat(root, { bigint: true });
    if (!listed.isSymbolicLink()) requireUnchanged(initial, listed);
    await visit(root, '', listed);
    for (const { relative, listed: previous } of entries) {
      const current = relative === '' ? path : root + sep + relative;
      requireUnchanged(previous, await lstat(current, { bigint: true }));
    }
    for (const [directory, before] of ancestors) {
      if (!sameIdentity(before, await stat(directory, { bigint: true }))) throw sourceChanged();
    }
    if (await realpath(parent) !== canonicalParent) throw sourceChanged();
    return result;
  } catch (error) {
    throw importReadError(error);
  }
}
