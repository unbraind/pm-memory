import { constants, type BigIntStats } from 'node:fs';
import { lstat, open, realpath, stat, statfs, type FileHandle } from 'node:fs/promises';
import { constants as osConstants } from 'node:os';
import { basename, dirname, join, parse, sep } from 'node:path';
import { aggregateSize, MAX_AGGREGATE_BYTES, MemoryError } from './core.ts';
import { readBoundFile, readDirectoryNames } from './filesystem-entry.ts';
import { safePath } from './portable-source.ts';

/** Both replacement and disappearance require a fresh source inventory. */
const RETRY_SOURCE = 'Retry with a stable directory of regular memory files';

/** Refuse a changed source without disclosing its path or contents. */
function sourceChanged(cause?: unknown): MemoryError {
  return new MemoryError('path', 'Import source changed while reading', RETRY_SOURCE, cause === undefined ? undefined : { cause: safeFilesystemError(cause) });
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
  return left.dev === right.dev && (left.ino !== 0n && right.ino !== 0n
    ? left.ino === right.ino
    : left.isFile() && right.isFile() && left.birthtimeNs === right.birthtimeNs);
}

/** Also detect edits to the selected file or directory while it was being inventoried. */
function requireUnchanged(before: BigIntStats, after: BigIntStats): void {
  if (!sameIdentity(before, after) || before.ctimeNs !== after.ctimeNs || before.mtimeNs !== after.mtimeNs || before.size !== after.size) throw sourceChanged();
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
  for (let current = path; current.length > rootLength; current = dirname(current)) {
    const observed = await lstat(current, { bigint: true });
    if (observed.isSymbolicLink()) stamps.set(current, observed);
  }
  return stamps;
}

/** Refuse a symlink whose identity or change stamp moved, including a restored retarget. */
async function verifySymlinks(stamps: ReadonlyMap<string, BigIntStats>): Promise<void> {
  for (const [link, before] of stamps) requireUnchanged(before, await lstat(link, { bigint: true }));
}

/** An observed source name. Its path is for the final consistency check, not for opening children. */
interface SourceEntry {
  path: string;
  name: string;
  relative: string;
  listed: BigIntStats;
}

/** One table of validated names plus the independent entry and byte limits. */
interface ImportInventory {
  entries: SourceEntry[];
  remainingEntries: number;
  entryLimit: number;
  files: { path: string; bytes: Buffer }[];
  bytes: number;
}

/** Linux procfs exposes a lookup path for each currently open directory. */
const DIRECTORY_DESCRIPTORS = '/proc/self/fd';
const PROC_SUPER_MAGIC = 0x9fa0n;
const IMPORT_ENTRY_SETTING = 'PM_MEMORY_IMPORT_MAX_ENTRIES';

/** Resolve the same positive entry ceiling for the entire inventory, including the root. */
function importEntryLimit(): number {
  const limit = Number(process.env[IMPORT_ENTRY_SETTING] ?? 10_000);
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new MemoryError('invalid', 'Invalid portable import entry limit', `Set ${IMPORT_ENTRY_SETTING} to a positive safe integer or unset it`);
  }
  return limit;
}

/** Give the same actionable capability diagnostic for a missing or unusable anchor. */
function descriptorUnavailable(): MemoryError {
  return new MemoryError('path', 'Descriptor-relative import traversal is unavailable', 'Import the directory on a Linux host with accessible procfs, or import individual regular files');
}

/** Keep the opened directory and its verified lookup path together. */
interface OpenDirectory {
  file: FileHandle;
  anchor: string;
}

/** Derive a lookup path only after the open handle and procfs agree with the listed identity. */
async function openDirectory(path: string, listed: BigIntStats): Promise<OpenDirectory> {
  const file = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    const opened = await file.stat({ bigint: true });
    if (opened.ino === 0n) throw descriptorUnavailable();
    requireUnchanged(listed, opened);
    const anchor = DIRECTORY_DESCRIPTORS + '/' + file.fd;
    const anchored = await stat(anchor, { bigint: true }).catch(() => undefined);
    if (!anchored?.isDirectory() || !sameIdentity(opened, anchored)) throw descriptorUnavailable();
    return { file, anchor };
  } catch (error) {
    await file.close();
    throw error;
  }
}

/** Read one regular file through the shared bounded reader at the verified lookup location. */
async function collectFile(entry: SourceEntry, lookup: string, inventory: ImportInventory): Promise<void> {
  if (!entry.listed.isFile()) {
    throw new MemoryError('path', 'Non-regular import source refused', 'Copy regular memory files to a dedicated import directory');
  }
  const name = safePath(entry.relative || entry.name);
  const bytes = await readBoundFile({ path: lookup, stats: entry.listed }, MAX_AGGREGATE_BYTES - inventory.bytes, length => {
    aggregateSize(inventory.bytes + length);
    return length;
  }, sourceChanged);
  inventory.files.push({ path: name, bytes });
  inventory.bytes += bytes.length;
}

/** Stream names under the entry cap and observe each through the same directory descriptor. */
async function listChildren(entry: SourceEntry, directory: OpenDirectory, inventory: ImportInventory): Promise<SourceEntry[]> {
  const { anchor } = directory;
  const names = await readDirectoryNames({ path: anchor + '/.', stats: entry.listed }, sourceChanged, () => {
    if (inventory.remainingEntries === 0) {
      throw new MemoryError('import_entry_limit', `Portable import exceeds the ${inventory.entryLimit}-entry limit`, `Use a smaller inventory or raise ${IMPORT_ENTRY_SETTING}`);
    }
    inventory.remainingEntries--;
  });
  const children: SourceEntry[] = [];
  for (const name of names.sort().reverse()) {
    const relative = entry.relative ? `${entry.relative}/${name}` : name;
    const listed = await lstat(anchor + '/' + name, { bigint: true });
    children.push({ path: join(entry.path, name), name, relative, listed });
  }
  return children;
}

/** Walk depth-first with a verified cursor and at most two open source descriptors. */
async function walkDirectory(root: SourceEntry, inventory: ImportInventory): Promise<void> {
  if (process.platform !== 'linux') throw descriptorUnavailable();
  const namespace = await statfs(DIRECTORY_DESCRIPTORS, { bigint: true }).catch(() => undefined);
  if (namespace?.type !== PROC_SUPER_MAGIC) throw descriptorUnavailable();
  let directory = await openDirectory(root.path, root.listed);
  try {
    const stack = [{ entry: root, pending: await listChildren(root, directory, inventory) }];
    while (stack.length > 0) {
      const current = stack.at(-1)!;
      const child = current.pending.pop();
      if (child === undefined) {
        requireUnchanged(current.entry.listed, await directory.file.stat({ bigint: true }));
        stack.pop();
        const parent = stack.at(-1);
        if (parent === undefined) break;
        // A moved directory may have a different parent now. Admit the ascent
        // only if the resulting handle is the catalogued parent.
        const previous = directory;
        directory = await openDirectory(previous.anchor + '/..', parent.entry.listed);
        await previous.file.close();
        continue;
      }

      inventory.entries.push(child);
      const lookup = directory.anchor + '/' + child.name;
      if (child.listed.isDirectory()) {
        const previous = directory;
        directory = await openDirectory(lookup, child.listed);
        await previous.file.close();
        stack.push({ entry: child, pending: await listChildren(child, directory, inventory) });
      } else {
        await collectFile(child, lookup, inventory);
      }
    }
  } finally { await directory.file.close(); }
}

/** Keep kernel pathname semantics while removing trailing separators from the no-follow open. */
function sourceEntry(path: string): string {
  const rootLength = parse(path).root.length;
  let end = path.length;
  while (end > rootLength && (path[end - 1] === '/' || path[end - 1] === sep)) end--;
  return path.slice(0, end);
}

/** Collect a sorted inventory without using unanchored paths for any directory child lookup. */
export async function sources(path: string): Promise<{ path: string; bytes: Buffer }[]> {
  if (path === '') throw new MemoryError('path', 'Non-regular import source refused', 'Supply a regular file or a dedicated import directory');
  const limit = importEntryLimit();
  const operand = parse(path).root === '' ? process.cwd() + sep + path : path;
  let initial: BigIntStats;
  try {
    // Let the filesystem diagnose the raw operand, including directory
    // requirements from a trailing separator or a final "." or "..".
    initial = await lstat(path, { bigint: true });
  } catch (error) {
    throw safeFilesystemError(error);
  }
  const root = sourceEntry(operand);
  const parent = dirname(root);

  try {
    const canonicalParent = await realpath(parent);
    const listed = root === operand ? initial : await lstat(root, { bigint: true });
    if (initial !== listed && !listed.isSymbolicLink()) requireUnchanged(initial, listed);
    const physical = await physicalEntry(root, listed);
    const symlinks = await symlinkStamps(root);
    const container = dirname(physical);
    const containerStamp = await stat(container, { bigint: true });
    const entry: SourceEntry = { path: physical, name: basename(root), relative: '', listed };
    const inventory: ImportInventory = { entries: [entry], files: [], bytes: 0, entryLimit: limit, remainingEntries: limit - 1 };

    if (listed.isDirectory()) await walkDirectory(entry, inventory);
    else await collectFile(entry, physical, inventory);

    // Names may have changed even though each byte was obtained through a
    // validated handle. These checks can refuse, but never authorize a read.
    for (const observed of inventory.entries.reverse()) {
      requireUnchanged(observed.listed, await lstat(observed === entry ? operand : observed.path, { bigint: true }));
    }
    if (await realpath(parent) !== canonicalParent) throw sourceChanged();
    requireUnchanged(containerStamp, await stat(container, { bigint: true }));
    await verifySymlinks(symlinks);
    return inventory.files;
  } catch (error) {
    throw importReadError(error);
  }
}
