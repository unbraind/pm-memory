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

/** Resolve a non-symlink entry so later lookups do not traverse caller symlink components. */
async function physicalEntry(path: string, listed: BigIntStats): Promise<string> {
  if (listed.isSymbolicLink()) return path;
  const resolved = await realpath(path);
  requireUnchanged(listed, await lstat(resolved, { bigint: true }));
  return resolved;
}

/** Record caller symlink stamps so replacing a link and restoring its target remains visible. */
async function symlinkStamps(path: string): Promise<Map<string, BigIntStats>> {
  const stamps = new Map<string, BigIntStats>();
  const rootLength = parse(path).root.length;
  let current = path;
  while (current.length > rootLength) {
    const observed = await lstat(current, { bigint: true });
    if (observed.isSymbolicLink()) stamps.set(current, observed);
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return stamps;
}

/** Refuse a symlink whose identity or change stamp moved, including a restored retarget. */
async function verifySymlinks(stamps: ReadonlyMap<string, BigIntStats>): Promise<void> {
  for (const [link, before] of stamps) requireUnchanged(before, await lstat(link, { bigint: true }));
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

/** A filesystem entry observed during the inventory, with its known directory lineage. */
interface SourceEntry {
  /** The original native pathname used for revalidation. */
  path: string;
  /** The portable inventory name. The selected root has an empty name. */
  relative: string;
  /** Expected identity and change stamp from the initial observation. */
  listed: BigIntStats;
  /** The containing directory inside the selected tree. */
  parent?: SourceEntry;
}

/** Linux procfs exposes a lookup path for each currently open directory. */
const DIRECTORY_DESCRIPTORS = '/proc/self/fd';

/** Node can only use descriptor-relative paths where procfs exposes its descriptors. */
async function supportsDirectoryDescriptors(): Promise<boolean> {
  if (process.platform !== 'linux') return false;
  return (await stat(DIRECTORY_DESCRIPTORS, { bigint: true }).catch(() => undefined))?.isDirectory() === true;
}

/** Address descendants through a verified directory descriptor. */
async function directoryAnchor(file: FileHandle, opened: BigIntStats): Promise<string> {
  const anchor = DIRECTORY_DESCRIPTORS + '/' + file.fd;
  const anchored = await stat(anchor, { bigint: true }).catch(() => undefined);
  if (!anchored?.isDirectory() || !sameIdentity(opened, anchored)) {
    throw new MemoryError('path', 'Descriptor-relative import traversal is unavailable', RETRY_SOURCE);
  }
  return anchor;
}

/** Close each import descriptor before continuing the walk. */
async function withSourceHandle<T>(path: string, run: (file: FileHandle) => Promise<T>): Promise<T> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try { return await run(file); }
  finally { await file.close(); }
}

/** Open an entry through a freshly verified parent on hosts with descriptor paths. */
async function withEntryHandle<T>(entry: SourceEntry, anchored: boolean, run: (file: FileHandle) => Promise<T>): Promise<T> {
  const parent = entry.parent;
  if (!anchored || parent === undefined) return withSourceHandle(entry.path, run);
  return withSourceHandle(parent.path, async directory => {
    const opened = await directory.stat({ bigint: true });
    requireUnchanged(parent.listed, opened);
    return withSourceHandle(await directoryAnchor(directory, opened) + '/' + basename(entry.path), run);
  });
}

/** Check directory generations before accepting names or opening file bytes. */
async function verifyLineage(directory: SourceEntry | undefined): Promise<void> {
  for (let ancestor = directory; ancestor !== undefined; ancestor = ancestor.parent) {
    requireUnchanged(ancestor.listed, await lstat(ancestor.path, { bigint: true }));
  }
}

/** Capture child identities from the same directory lookup used to enumerate their names. */
async function listChildren(entry: SourceEntry, directory: string, separator: string): Promise<SourceEntry[]> {
  const children: SourceEntry[] = [];
  for (const child of (await readdir(directory)).sort()) {
    const relative = entry.relative ? `${entry.relative}/${child}` : child;
    const listed = await lstat(directory + separator + child, { bigint: true });
    children.push({ path: entry.path + sep + child, relative, listed, parent: entry });
  }
  return children;
}

/** Keep kernel pathname semantics while removing trailing separators from the no-follow open. */
function sourceEntry(path: string): string {
  const rootLength = parse(path).root.length;
  let end = path.length;
  while (end > rootLength && (path[end - 1] === '/' || path[end - 1] === sep)) end--;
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
  const entries: SourceEntry[] = [];
  const result: { path: string; bytes: Buffer }[] = [];
  let used = 0;

  try {
    const canonicalParent = await realpath(parent);
    const ancestors = new Map<string, BigIntStats>();
    for (let directory = parent; ; directory = dirname(directory)) {
      ancestors.set(directory, await stat(directory, { bigint: true }));
      if (directory === dirname(directory)) break;
    }

    const listed = root === path ? initial : await lstat(root, { bigint: true });
    if (!listed.isSymbolicLink()) requireUnchanged(initial, listed);
    // Bind every later name and byte to this physical entry. A caller symlink
    // that points elsewhere only during a path lookup cannot redirect it.
    const walkRoot = await physicalEntry(root, listed);
    const symlinks = await symlinkStamps(root);
    const container = dirname(walkRoot);
    const containerStamp = await stat(container, { bigint: true });

    /** Recheck caller-side ancestors, including a symlinked temporary parent. */
    async function verifyParents(): Promise<void> {
      for (const [directory, before] of ancestors) {
        if (!sameIdentity(before, await stat(directory, { bigint: true }))) throw sourceChanged();
      }
      if (await realpath(parent) !== canonicalParent) throw sourceChanged();
    }

    /** Recheck the physical parent and caller symlinks around every portable lookup. */
    async function verifyContainer(): Promise<void> {
      requireUnchanged(containerStamp, await stat(container, { bigint: true }));
      await verifySymlinks(symlinks);
    }

    /** Fence each pathname operation with the same portable lineage checks. */
    async function verifyPortable(directory: SourceEntry): Promise<void> {
      await verifyLineage(directory);
      await verifyParents();
      await verifyContainer();
    }

    const anchored = listed.isDirectory() && await supportsDirectoryDescriptors();
    const pending: SourceEntry[] = [{ path: walkRoot, relative: '', listed }];
    while (pending.length > 0) {
      const entry = pending.pop()!;
      if (entry.listed.isDirectory()) {
        let children: SourceEntry[];
        if (anchored) {
          children = await withEntryHandle(entry, true, async file => {
            const opened = await file.stat({ bigint: true });
            requireUnchanged(entry.listed, opened);
            return listChildren(entry, await directoryAnchor(file, opened), '/');
          });
        } else {
          await verifyPortable(entry);
          children = await listChildren(entry, entry.path, sep);
          await verifyPortable(entry);
        }
        // Every directory handle has been closed before a child is visited.
        for (let index = children.length - 1; index >= 0; index--) pending.push(children[index]);
      } else {
        if (!entry.listed.isFile()) {
          throw new MemoryError('path', 'Non-regular import source refused', 'Copy regular memory files to a dedicated import directory');
        }
        // Only regular files contribute a name to the portable inventory.
        const name = safePath(entry.relative || basename(root));
        const bytes = await withEntryHandle(entry, anchored, async file => {
          const opened = await file.stat({ bigint: true });
          if (!opened.isFile() || !sameIdentity(entry.listed, opened)) throw sourceChanged();
          aggregateSize(used + Number(opened.size));
          requireUnchanged(entry.listed, opened);
          if (!anchored) await verifyContainer();
          const portableParent = anchored ? undefined : entry.parent;
          if (portableParent !== undefined) await verifyPortable(portableParent);
          const contents = await readSource(file, opened, used);
          if (!anchored) await verifyContainer();
          if (portableParent !== undefined) await verifyPortable(portableParent);
          return contents;
        });
        result.push({ path: name, bytes });
        used += bytes.length;
      }
      entries.push(entry);
    }
    // Children precede their ancestors during the final identity check.
    for (const entry of entries.reverse()) {
      requireUnchanged(entry.listed, await lstat(entry.relative === '' ? path : entry.path, { bigint: true }));
    }
    await verifyParents();
    await verifyContainer();
    return result;
  } catch (error) {
    throw importReadError(error);
  }
}
