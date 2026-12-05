import { basename } from 'node:path';

export const originalWidth = 150_000;
export const tally = { width: originalWidth, observed: 0, listed: 0, verified: 0 };
export const opened = { count: 0, first: '', last: '' };
const marker = 'z-policy-marker.md';
const subtree = 'wide';
const empty = Buffer.alloc(0);
const missingManifest = Buffer.from('pm-memory-policy:v1');
const fileStats = { isDirectory: () => false, isFile: () => true };
const directoryStats = { isDirectory: () => true, isFile: () => false };

/** Build a sortable name, independent of the order returned by the directory. */
export function filename(index: number): string {
  return `file-${String(index).padStart(6, '0')}.md`;
}

/** Model stable observations for the two directories and their regular files. */
export async function observeEntry(path: string, parent?: { path: string }) {
  tally.observed++;
  const name = basename(path);
  return { path, name, stats: parent === undefined || name === subtree ? directoryStats : fileStats };
}

/** Model a child subtree wider than the engine's argument limit. */
export async function readDirectory(entry: { name: string }) {
  return Array.from(childNames(entry), name => ({ name }));
}

/** Yield names lazily, so the fixture can count the ones retained before a refusal. */
function* childNames({ name }: { name: string }): Iterable<string> {
  if (name !== subtree) { yield marker; yield subtree; return; }
  for (let index = tally.width - 1; index >= 0; index--) yield filename(index);
}

/** Substitute directory I/O while keeping the production admission callback. */
export async function readDirectoryNames(entry: { name: string }, _refuse: unknown, admit: () => void) {
  const names: string[] = [];
  for (const name of childNames(entry)) {
    admit();
    names.push(name);
    tally.listed++;
  }
  return names;
}

/** Return empty regular sources and one policy marker whose manifest is deliberately absent. */
export async function readBoundFile({ name }: { name: string }, _limit: number, lengthForSize: (size: number) => number) {
  const bytes = name === marker ? missingManifest : empty;
  lengthForSize(bytes.length);
  if (name !== marker) {
    if (opened.count++ === 0) opened.first = name;
    opened.last = name;
  }
  return bytes;
}

/** All entries in the virtual inventory remain stable until admission. */
export async function assertEntry() {}
/** No observation changes between enumeration and admission. */
export async function assertEntries(entries: readonly unknown[]) { tally.verified = entries.length; }
