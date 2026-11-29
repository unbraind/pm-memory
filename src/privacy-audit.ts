import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { devNull } from 'node:os';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { scanMutationSecrets, SECRET_GUARD_RULE_CATEGORIES } from '@unbrained/pm-cli/sdk';
import { MemoryError, text } from './core.ts';

/** Counts of reviewed units with at least one signal per category. */
type Counts = ReturnType<typeof emptyCounts>;
/** Sanitized, deterministic record of a completed audit of a Git ref snapshot. */
export interface PrivacyAuditReceipt {
  schema: 'pm-memory/privacy-audit/v1';
  revision: string;
  refs: { scope: 'HEAD and all local refs'; count: number; heads: number; tags: number; other: number; tips: string[]; sha256: string };
  objects: { scope: 'unique reachable objects'; commit: number; tree: number; blob: number; tag: number };
  tracked: { files: number; gitlinks: number; checks: Counts };
  history_checks: Counts;
  ref_checks: Counts;
  disposition: 'clean' | 'review_required';
}

/** Count each category once per object, tracked path or ref. */
function emptyCounts() {
  return { credential: 0, network: 0, path: 0, email: 0, opaque: 0, incomplete_normalization: 0 };
}

/** Reduce policy results to fixed category names before combining paths and bodies. */
function signals(bytes: Buffer): Set<keyof Counts> {
  const result = new Set<keyof Counts>();
  const value = bytes.toString('utf8');
  for (const finding of scanMutationSecrets(value)) {
    result.add(SECRET_GUARD_RULE_CATEGORIES[finding.rule]);
    if (finding.normalization_incomplete) result.add('incomplete_normalization');
  }
  if (/[\w.!#$%&'*+/=?^_`{|}~-]{1,64}@[\w.-]{1,253}\.[a-z]{2,63}\b/i.test(value)) result.add('email');
  if (bytes.includes(0) || !isUtf8(bytes)) result.add('opaque');
  return result;
}

/** Increment independent denominators without retaining matched content. */
function count(categories: Set<keyof Counts>, totals: Counts): void {
  for (const category of categories) totals[category]++;
}

/** Read Git plumbing only. Suppress diagnostics that can contain private filenames or ref names. */
function git(root: string, args: string[], input?: string): Buffer {
  const child = spawnSync('git', ['--no-replace-objects', '-c', 'advice.graftFileDeprecated=false', ...args], {
    cwd: root, input, maxBuffer: 64 * 1024 * 1024,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, LC_ALL: 'C',
      GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_GRAFT_FILE: devNull, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' },
  });
  if (child.status !== 0 || child.stderr.length > 0) throw new MemoryError('privacy',
    'Git history could not be read completely', 'Select a complete local Git repository with a committed HEAD and all required objects');
  return child.stdout;
}

/** Split byte records on Git delimiters without quoting or decoding pathnames. */
function records(data: Buffer, delimiter: number): Buffer[] {
  const parts: Buffer[] = [];
  let start = 0;
  for (let end = data.indexOf(delimiter); end !== -1; end = data.indexOf(delimiter, start)) {
    parts.push(data.subarray(start, end));
    start = end + 1;
  }
  return parts;
}

/** Refuse shallow or truncated traversal without exposing the missing parent. */
function refuseShallowHistory(): never {
  throw new MemoryError('privacy', 'Shallow Git history cannot be audited',
    'Use a full local clone and retry without concurrent shallow fetches');
}

/** Confirm every raw parent is present in the exact inventory being scanned. */
function verifyParents(commit: Buffer, reachable: ReadonlySet<string>): void {
  const [header] = commit.toString('ascii').split('\n\n', 1);
  for (const [, parent] of header.matchAll(/^parent (.+)$/gm)) {
    if (!reachable.has(parent)) refuseShallowHistory();
  }
}

/** Audit committed files and raw history from immutable captured tips, without reading the working tree. */
export function auditPrivacyHistory(repository: string): PrivacyAuditReceipt {
  const root = text(repository);
  // Explicit selection also supports linked worktrees and prevents Git from discovering a parent.
  const gitDir = existsSync(join(root, '.git')) ? '.git' : '.';
  const read = (args: string[], input?: string) => git(root, ['--git-dir', gitDir, ...args], input);
  const assertNotShallow = () => {
    if (read(['rev-parse', '--is-shallow-repository']).toString().trim() === 'true') refuseShallowHistory();
  };
  assertNotShallow();
  const revision = read(['rev-parse', '--verify', 'HEAD^{commit}']).toString().trim();
  const refs = read(['for-each-ref', '--sort=refname', '--format=%(objectname) %(refname)']);
  const roots = new Set([revision]);
  const refChecks = emptyCounts();
  const namespaces = { heads: 0, tags: 0, other: 0 };
  const refRows = records(refs, 10);
  for (const row of refRows) {
    const space = row.indexOf(32);
    roots.add(row.toString('ascii', 0, space));
    const name = row.subarray(space + 1);
    const namespace = name.toString('utf8').split('/')[1];
    namespaces[namespace === 'heads' || namespace === 'tags' ? namespace : 'other']++;
    count(signals(name), refChecks);
  }
  const tips = [...roots].sort();
  const objects = { scope: 'unique reachable objects' as const, commit: 0, tree: 0, blob: 0, tag: 0 };
  const historyChecks = emptyCounts();
  const blobChecks = new Map<string, Set<keyof Counts>>();
  const ids = read(['rev-list', '--objects', '--no-object-names', '--stdin'], tips.join('\n') + '\n').toString('ascii');
  const reachable = new Set(ids.trimEnd().split('\n'));
  const inventory = read(['cat-file', '--batch-check=%(objecttype) %(objectname)'], ids);
  for (const row of records(inventory, 10)) {
    const [type, id] = row.toString('ascii').split(' ') as ['commit' | 'tree' | 'blob' | 'tag', string];
    // Git validates each object on read. A tree's mode and binary IDs are structural.
    // Ask Git for the unquoted name bytes, including symlink and gitlink names.
    const categories = new Set<keyof Counts>();
    const units = type === 'tree' ? records(read(['ls-tree', '--name-only', '-z', id]), 0) : [read(['cat-file', type, id])];
    // A shallow file can be created and removed between the two state checks.
    if (type === 'commit') verifyParents(units[0], reachable);
    for (const unit of units) for (const category of signals(unit)) categories.add(category);
    objects[type]++;
    count(categories, historyChecks);
    if (type === 'blob') blobChecks.set(id, categories);
  }
  const tracked = { files: 0, gitlinks: 0, checks: emptyCounts() };
  for (const entry of records(read(['ls-tree', '-rz', '--full-tree', revision]), 0)) {
    const tab = entry.indexOf(9);
    const [, type, id] = entry.toString('ascii', 0, tab).split(' ');
    const categories = signals(entry.subarray(tab + 1));
    if (type === 'commit') tracked.gitlinks++;
    else {
      tracked.files++;
      for (const category of blobChecks.get(id)!) categories.add(category);
    }
    count(categories, tracked.checks);
  }
  assertNotShallow();
  const review = [tracked.checks, historyChecks, refChecks].some(checks => Object.values(checks).some(n => n > 0));
  return { schema: 'pm-memory/privacy-audit/v1', revision,
    refs: { scope: 'HEAD and all local refs', count: refRows.length, ...namespaces, tips, sha256: createHash('sha256').update(refs).digest('hex') },
    objects, tracked, history_checks: historyChecks, ref_checks: refChecks, disposition: review ? 'review_required' : 'clean' };
}
