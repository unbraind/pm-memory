import { constants } from 'node:fs';
import type { BigIntStats } from 'node:fs';
import { lstat, open, opendir, readdir } from 'node:fs/promises';
import { MemoryError } from './core.ts';

const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW | constants.O_NONBLOCK);
const TYPE_MASK = BigInt(constants.S_IFMT);
const READ_CHUNK_BYTES = 65536;

/** A path observation anchored to the directories already inspected during traversal. */
export interface FilesystemEntry {
  path: string;
  stats: BigIntStats;
  parent?: FilesystemEntry;
}

/** Keep failure codes and redacted diagnostics specific to the calling operation. */
type Refusal = (cause?: unknown) => MemoryError;

/** Observe a name without following its final component. */
export async function observeEntry(path: string, parent?: FilesystemEntry): Promise<FilesystemEntry> {
  return { path, stats: await lstat(path, { bigint: true }), parent };
}

/** Use the filesystem's file ID where available and creation time otherwise. */
function sameIdentity(before: BigIntStats, after: BigIntStats): boolean {
  return before.dev === after.dev && (before.mode & TYPE_MASK) === (after.mode & TYPE_MASK)
    && (before.ino !== 0n && after.ino !== 0n ? before.ino === after.ino : before.birthtimeNs === after.birthtimeNs);
}

/** Ignore access time, which can change during our own read. */
function sameContents(before: BigIntStats, after: BigIntStats): boolean {
  return before.size === after.size && before.mtimeNs === after.mtimeNs && before.ctimeNs === after.ctimeNs;
}

/** Recheck the observed name and every previously observed directory on its path. */
export async function assertEntry(entry: FilesystemEntry, refuseEntry: Refusal, contents = false): Promise<void> {
  for (let current: FilesystemEntry | undefined = entry; current !== undefined; current = current.parent) {
    const stats = await lstat(current.path, { bigint: true }).catch((cause: unknown) => { if (cause instanceof MemoryError) throw cause; throw refuseEntry(cause); });
    if (!sameIdentity(current.stats, stats) || (current === entry && contents && !sameContents(current.stats, stats))) throw refuseEntry();
  }
}

/** Recheck a full set of observations before using results collected across entries. */
export async function assertEntries(entries: Iterable<FilesystemEntry>, refuseEntry: Refusal): Promise<void> {
  for (const entry of entries) await assertEntry(entry, refuseEntry, true);
}

/** Bracket directory enumeration with identity and membership checks. */
export async function readDirectory(entry: FilesystemEntry, refuseEntry: Refusal) {
  await assertEntry(entry, refuseEntry, true);
  const names = await readdir(entry.path, { withFileTypes: true }).catch((cause: unknown) => { if (cause instanceof MemoryError) throw cause; throw refuseEntry(cause); });
  await assertEntry(entry, refuseEntry, true);
  return names;
}

/** Bound retained directory names before collecting them for sorted traversal. */
export async function readDirectoryNames(entry: FilesystemEntry, refuseEntry: Refusal, admit: () => void): Promise<string[]> {
  await assertEntry(entry, refuseEntry, true);
  const names: string[] = [];
  try {
    const directory = await opendir(entry.path);
    for await (const child of directory) {
      admit();
      names.push(child.name);
    }
  } catch (error) {
    if (error instanceof MemoryError) throw error;
    throw refuseEntry(error);
  }
  await assertEntry(entry, refuseEntry, true);
  return names;
}

/** Read only caller-approved bytes from the same regular file handle that was validated. */
export async function readBoundFile(entry: FilesystemEntry, maxBytes: number, lengthForSize: (size: number) => number, refuseEntry: Refusal): Promise<Buffer> {
  try {
    await assertEntry(entry, refuseEntry, true);
    const handle = await open(entry.path, READ_FLAGS);
    try {
      const before = await handle.stat({ bigint: true });
      if (!before.isFile() || !sameIdentity(entry.stats, before) || !sameContents(entry.stats, before)) throw refuseEntry();
      const size = Number(before.size);
      const bytes = Buffer.alloc(lengthForSize(size));
      for (let offset = 0; offset < bytes.length;) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
        if (bytesRead === 0) throw refuseEntry();
        offset += bytesRead;
      }
      const checkContents = async () => {
        const after = await handle.stat({ bigint: true });
        lengthForSize(Number(after.size));
        if (!sameContents(before, after)) throw refuseEntry();
      };
      const chunks = [bytes];
      let total = bytes.length;
      // A deliberately shortened prefix is already known incomplete. Otherwise stat is
      // only a hint: a regular pseudo-file may return bytes despite reporting size zero.
      if (total === size) {
        await checkContents();
        let request = size === 0 ? READ_CHUNK_BYTES : 1;
        // The extra byte distinguishes an exact fit from overflow and is never returned.
        while (total <= maxBytes) {
          const chunk = Buffer.allocUnsafe(Math.min(request, maxBytes - total + 1));
          const { bytesRead } = await handle.read(chunk, 0, chunk.length, total);
          if (bytesRead === 0) break;
          chunks.push(chunk.subarray(0, bytesRead));
          total += bytesRead;
          request = READ_CHUNK_BYTES;
        }
      }
      await checkContents();
      await assertEntry(entry, refuseEntry, true);
      const length = lengthForSize(total);
      return chunks.length === 1 ? bytes : Buffer.concat(chunks, length);
    } finally { await handle.close(); }
  } catch (error) {
    if (error instanceof MemoryError) throw error;
    throw refuseEntry(error);
  }
}
