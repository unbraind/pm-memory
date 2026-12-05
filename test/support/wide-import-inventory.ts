import { basename } from 'node:path';

export const width = 150_000;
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
  const name = basename(path);
  return { path, name, stats: parent === undefined || name === subtree ? directoryStats : fileStats };
}

/** Model a child subtree wider than the engine's argument limit. */
export async function readDirectory({ name }: { name: string }) {
  if (name !== subtree) return [{ name: marker }, { name: subtree }];
  return Array.from({ length: width }, (_, index) => ({ name: filename(width - index - 1) }));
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
export async function assertEntries() {}
