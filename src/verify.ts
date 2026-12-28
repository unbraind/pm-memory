import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep, join, basename, extname, posix } from 'node:path';
import { homedir } from 'node:os';
import { GLOBAL_FLAG_CONTRACTS, PM_CORE_COMMAND_NAMES, resolveSubcommandFlagContractsForCommand, certifyCompleteListResult } from '@unbrained/pm-cli/sdk';
import { MemoryError, slug } from './core.ts';
import { assertEntries, assertEntry, observeEntry, readBoundFile, readDirectory } from './filesystem-entry.ts';
import type { FilesystemEntry } from './filesystem-entry.ts';
import { active } from './memory.ts';
import { metadata, Store } from './store.ts';
import { observeTargets, commitNativeFields } from './native-revision.ts';
import type { Claim, ClaimResult, Memory, MemoryOptions, Verdict } from './types.ts';

/** Dependency and generated trees never contribute evidence. */
const EXCLUDED = new Set(['.git', 'node_modules', 'dist', 'coverage']);
/** Directory vocabulary separates source references from arbitrary slash notation. */
const SOURCE_DIRS = new Set('src scripts test tests docs .github .agents lib bin config fixtures runtime packages apps website site compat'.split(' '));
/** Recognizable extensions avoid mistaking member access for filenames. */
const EXTENSION = /\.(?:[cm]?[jt]sx?|jsonl?|mdx?|ya?ml|toml|sh|bash|py|css|scss|html|txt|xml|sql|csv|lock|toon|vue|svelte|go|rs|c|h|cpp|rb|php|wasm|svg|png|jpe?g|webp|zip|gz|tgz|log|env)$/i;
/** Standard runtime calls provide no project-staleness evidence. */
const GLOBALS = new Set('randomUUID parseInt parseFloat isNaN isFinite setTimeout clearTimeout setInterval clearInterval queueMicrotask fetch require encodeURI decodeURI encodeURIComponent decodeURIComponent eval atob btoa structuredClone BigInt Boolean Number String Object Array Date Error Map Set Promise Symbol RegExp'.split(' '));
/** Convert home paths to portable names before returning or persisting evidence. */
function portablePath(value: string): string {
  return (value === homedir() || value.startsWith(homedir() + '/')) ? relative(homedir(), value) : value.replace(/^~\//, '');
}
/** Identify temporary names even when their spelling otherwise resembles source evidence. */
function temporary(value: string): boolean {
  return /^(?:\/tmp|\/var\/tmp)(?:\/|$)|(?:^|\/)(?:mktemp[^/]*|scratch[^/]*|copy[A-Z0-9][^/]*|(?:foo|bar|baz|dummy|fake)(?:\.[^/]+)?|[a-z]\.[a-z]+|pm-[xyz]|tmp|temp|\.cache)(?:\/|$)/.test(value);
}
/** Context that explicitly describes absence, examples or planned work cannot establish current use. */
function uncertainSentence(content: string, index: number): boolean {
  if ((content.slice(0, index).match(/^(?:```|~~~)/gm)?.length ?? 0) % 2 === 1) return true;
  const next = content.indexOf('\n', index);
  if (next >= 0 && /^\s*(?:```|~~~)/.test(content.slice(next + 1))) return true;
  const line = content.slice(content.lastIndexOf('\n', index) + 1, content.indexOf('\n', index) < 0 ? content.length : content.indexOf('\n', index));
  if (line.includes('node_modules/') || /gitignore.*(?:block|pattern)|(?:block|pattern).*gitignore/i.test(line)) return true;
  return /(?<![\w/.-])(?:deleted|removed|gone|missing|absent|nonexistent|obsolete|historical|hypothetical|example|e\.g\.|fixture|temporary|scratch(?:pad)?|retired|rename|renamed|propos(?:e|ed|al)|planned|would|could|does not exist|no longer|do not use|never use|don't use|not in|tmp)(?![\w/-]|\.\w)/i.test(line.replace(/`[^`]*`|(?<![\w$])[\w$]+\(\)/g, ''));
}
/** Classify a complete path-like token before considering any of its substrings. */
function pathType(value: string, prefix: string): Claim['type'] | undefined {
  if (/^@[^/]+\/[^/]+|^[\w.-]+@\d/.test(value) || /(?:package|npm|subpath|@[\w-]+\/[\w.-]+\/?)\s*[:=]?\s*`?$/i.test(prefix)) return 'package';
  const parts = value.replace(/\/$/, '').split('/');
  const explicit = /^(?:\/|~\/|\.\.?\/)/.test(value);
  if (/^(?:process|console|JSON|Math|Object|Array|Date|Promise|crypto|Buffer)\./.test(value)) return undefined;
  if (!explicit && parts.some(part => part.includes('.') && !EXTENSION.test(part) && !part.startsWith('.'))) return undefined;
  if (explicit || EXTENSION.test(value) || parts.length >= 2 && parts.some(part => SOURCE_DIRS.has(part))) return 'file';
  if (parts.length === 2 && parts.every(part => /^[\w.-]+$/.test(part))) return 'repo';
  return undefined;
}
/** No path, address or symbol is longer. Data without spaces is, and would be read again from each of its letters. */
const CLAIM_LENGTH_LIMIT = 2048;
/** Extract nonoverlapping typed claims; uncertain file mentions never establish confident absence. */
export function extractClaims(text: string): Claim[] {
  const content = text.replace(/\S+/g, run => run.length > CLAIM_LENGTH_LIMIT ? ' '.repeat(run.length) : run);
  const claims: Claim[] = [];
  const expression = /https?:\/\/[^\s<>"'`\])]+|(?:@[a-z0-9_-]+\/)?[a-z0-9][a-z0-9._-]*@\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?|@[\w-]+\/[\w.-]+(?:\/[\w.*{},<>?-]+)*\/?|[\w.-]+(?:\/[\w.*{},<>?-]+)+\/?|(?:~?\/|\.\.?\/)[\w.*{},<>?-]+(?:\/[\w.*{},<>?-]+)*\/?|--[a-z][a-z0-9-]*(?:\/--[a-z][a-z0-9-]*)*|[A-Za-z_$][\w$]*\(\)|[\w.*?{}<>-]+\.[a-z][a-z0-9]*/gi;
  for (const match of content.matchAll(expression)) {
    const value = match[0].replace(/(?<!\/)\.$/, '');
    if (value === 'Node.js') continue;
    const prefix = content.slice(Math.max(0, match.index - 100), match.index);
    let type: Claim['type'] | undefined;
    if (/^https?:/.test(value)) type = 'url';
    else if (/^[\w$]+\(\)$/.test(value)) {
      if (GLOBALS.has(value.slice(0, -2)) || /[\w$]\.$/.test(prefix)) continue;
      type = 'symbol';
    } else if (/^--/.test(value)) { if (!value.includes('/')) type = 'flag'; }
    else type = pathType(value, prefix);
    if (type === undefined) continue;
    const claim: Claim = { type, value: type === 'file' ? portablePath(value) : value };
    if (type === 'file' && (value.startsWith(homedir() + '/') || value.startsWith('~/'))) claim.home = true;
    const ambiguousPath = /[*{}<>?]|\.\.\./.test(value) || /(?:^|\/)\.(?:[cm]?[jt]sx?|jsonl?|md|ya?ml)$/.test(value) || /\bfiles\s*\(\s*$/i.test(prefix) || /\b(?:pgrep|pkill)\b[^`\n]*-[a-z]*f[a-z]*\s+["']?$/i.test(prefix) || /^[{<]/.test(content.slice(match.index + match[0].length)) || value.split('/').slice(0, -1).some(part => EXTENSION.test(part));
    const undelimited = !/[`"']$/.test(prefix) && (!value.includes('/') || !EXTENSION.test(value.replace(/\/$/, '')) && !/^(?:\/|~\/|\.\.?\/)/.test(value));
    if (type === 'file' && (temporary(value) || ambiguousPath || undelimited || /\$$/.test(prefix) || uncertainSentence(content, match.index))) claim.uncertainty = 'Temporary, historical or hypothetical path mention';
    if (!claims.some(previous => previous.type === type && previous.value === claim.value && previous.uncertainty === claim.uncertainty)) claims.push(claim);
  }
  for (const claim of claims.filter(claim => claim.type === 'symbol')) {
    const line = content.split(/\r?\n/).find(line => line.includes(claim.value))!;
    claim.context = claims.find(candidate => candidate.type === 'file' && EXTENSION.test(candidate.value) && candidate.uncertainty === undefined && line.includes(candidate.value))?.value;
  }
  return claims;
}
/** A bounded source inventory, reusable across all claims in one verification run. */
interface Evidence {
  /** Normalized roots, including explicitly supplied nested repositories. */
  roots: string[];
  /** Every indexed suffix maps to a portable root-relative match. */
  suffixes: Map<string, string>;
  /** Root-relative source names, with ignored trees pruned at every depth. */
  files: string[][];
  /** Root-relative observations from the enumeration that selected the evidence. */
  entries: Map<string, FilesystemEntry>[];
  /** Directories that can contribute new source evidence outside mutable tracker storage. */
  sourceDirectories: FilesystemEntry[];
  /** Files read by this run's text search, including evidence for absence. */
  searched: FilesystemEntry[];
  /** Batched textual presence; undefined means a bounded search could not finish. */
  matches?: Map<string, boolean | undefined>;
}
/** Record both the requested observation and its confined, inventoried target. */
interface ExplicitPathEvidence {
  requested: string;
  resolved: string;
  observed: FilesystemEntry;
  target: FilesystemEntry;
}
/** Report unavailable or changed explicit path evidence without exposing paths. */
function fileEvidenceRefusal(cause?: unknown): MemoryError {
  return new MemoryError('verify', 'File evidence changed or could not be read', 'Check workspace permissions before verification', { cause });
}
/** Recheck identity only, not bytes or directory membership, for existence evidence. */
async function assertPathEvidence({ requested, resolved, observed, target }: ExplicitPathEvidence): Promise<void> {
  await assertEntry(observed, fileEvidenceRefusal);
  if (target !== observed) {
    await assertEntry(target, fileEvidenceRefusal);
    const current = await realpath(requested).catch((cause: unknown) => {
      if (cause instanceof MemoryError) throw cause;
      throw fileEvidenceRefusal(cause);
    });
    if (current !== resolved) throw fileEvidenceRefusal();
  }
}
/** Check each distinct path supporting the batch or one planned verdict. */
async function assertPathIdentities(paths: Iterable<ExplicitPathEvidence>): Promise<void> {
  for (const proof of paths) await assertPathEvidence(proof);
}
/** Report unavailable or changed directory evidence without exposing paths. */
function directoryRefusal(cause?: unknown): MemoryError {
  return new MemoryError('verify', 'Directory evidence changed or could not be read', 'Check source permissions and symlink loops before verification', { cause });
}

/** Report unavailable or changed source bytes without exposing paths. */
function sourceRefusal(cause?: unknown): MemoryError {
  return new MemoryError('verify', 'Source evidence changed or could not be read', 'Check source permissions and symlink loops before verification', { cause });
}

/** Walk the source tree once, retaining the identities selected by enumeration. */
async function inventory(root: string, limit: number) {
  const anchor = await observeEntry(root).catch((cause: unknown) => {
    if (cause instanceof MemoryError) throw cause;
    throw new MemoryError('verify', 'Verification root could not be read', 'Supply an existing source --root and check permissions or symlink loops', { cause });
  });
  if (!anchor.stats.isDirectory()) throw new MemoryError('verify', 'Verification root is not a regular directory', 'Supply a real directory as --root');
  const pending = ['.'];
  const files: string[] = [];
  const directories: string[] = [];
  const special: string[] = [];
  const entries = new Map([['.', anchor]]);
  try {
    while (pending.length > 0) {
      const directory = pending.pop()!;
      const parent = entries.get(directory)!;
      for (const child of await readDirectory(parent, directoryRefusal)) {
        if (EXCLUDED.has(child.name)) continue;
        const path = directory === '.' ? child.name : `${directory}/${child.name}`;
        const entry = await observeEntry(join(root, path), parent);
        if (child.isDirectory() !== entry.stats.isDirectory() || child.isFile() !== entry.stats.isFile() || child.isSymbolicLink() !== entry.stats.isSymbolicLink()) throw directoryRefusal();
        if (entry.stats.isFile()) files.push(path);
        else if (entry.stats.isDirectory() || entry.stats.isSymbolicLink()) directories.push(path);
        else special.push(path);
        entries.set(path, entry);
        if (entry.stats.isDirectory()) pending.push(path);
        if (entries.size - 1 > limit) throw new MemoryError('verify', 'Directory evidence exceeds the bounded search limit', 'Supply narrower --root trees');
      }
      await assertEntry(parent, directoryRefusal, true);
    }
    await assertEntries([...entries.values()].filter(entry => entry.stats.isDirectory()), directoryRefusal);
  } catch (error) {
    if (error instanceof MemoryError) throw error;
    throw directoryRefusal(error);
  }
  return { files, directories, special, entries };
}
/** Enumerate directory and symlink names with a hard entry limit and no symlink traversal. */
export async function directoryEvidence(root: string, limit = 100000): Promise<string[]> {
  return (await inventory(root, limit)).directories;
}
/** Build a bounded suffix index once, including root prefixes for truncated home paths. */
export function suffixIndex(roots: string[], inventories: string[][], limit = 1000000): Map<string, string> {
  const result = new Map<string, string>();
  for (let index = 0; index < roots.length; index++) for (const path of ['', ...inventories[index]]) {
    const full = `${portablePath(roots[index])}/${path}`;
    const parts = full.split('/').filter(Boolean);
    for (let start = 0; start < parts.length; start++) {
      const suffix = parts.slice(start).join('/');
      if (!result.has(suffix)) result.set(suffix, path || '.');
      if (result.size > limit) throw new MemoryError('verify', 'Path evidence exceeds the bounded search limit', 'Supply narrower --root trees');
    }
  }
  return result;
}
/** Enumerate source trees without following symlinks; tracker storage cannot verify its own text. */
export async function evidence(input: string | readonly string[], workspace?: string): Promise<Evidence> {
  const requested = [...new Set((typeof input === 'string' ? [input] : input).map(root => resolve(root)))];
  const roots = requested.filter(root => !requested.some(parent => parent !== root && root.startsWith(parent + sep)));
  if (roots.length === 0) throw new MemoryError('verify', 'No verification roots supplied', 'Supply at least one --root');
  const trackers = workspace === undefined ? [] : [resolve(workspace), await realpath(workspace)];
  const paths: string[][] = [];
  const sourceFiles: string[][] = [];
  const entries: Evidence['entries'] = [];
  const sourceDirectories: FilesystemEntry[] = [];
  for (const root of roots) {
    const listed = await inventory(root, 100000);
    paths.push([...listed.files, ...listed.directories, ...listed.special]);
    entries.push(listed.entries);
    const actualRoot = await realpath(root).catch((cause: unknown) => { if (cause instanceof MemoryError) throw cause; throw directoryRefusal(cause); });
    const outsideTracker = (path: string) => !trackers.some(tracker => {
      const file = resolve(root, path); const actual = resolve(actualRoot, path);
      return file === tracker || file.startsWith(tracker + sep) || actual === tracker || actual.startsWith(tracker + sep);
    });
    sourceFiles.push(listed.files.filter(outsideTracker));
    for (const [path, entry] of listed.entries) if (entry.stats.isDirectory() && outsideTracker(path)) sourceDirectories.push(entry);
  }
  await assertEntries(sourceDirectories, directoryRefusal);
  const suffixes = suffixIndex(roots, paths);
  return { roots, files: sourceFiles.map(paths => paths.filter(path => !path.split('/').includes('.agents') && !/\.(?:md|mdx|mdc)$/i.test(path))), suffixes, entries, sourceDirectories, searched: [] };
}
/** Resolve portable paths by full suffix, retaining basename-only matches as ambiguity. */
async function fileClaim(input: Claim, source: Evidence, paths: ExplicitPathEvidence[]): Promise<ClaimResult> {
  const value = portablePath(input.value);
  const claim: Claim = { ...input, value };
  if (input.uncertainty !== undefined || temporary(input.value)) return { ...claim, verdict: 'unknown', reason: 'Temporary, historical or hypothetical path mention' };
  if (isAbsolute(value) || value.split('/').some(part => part === '..' || EXCLUDED.has(part))) return { ...claim, verdict: 'unknown', reason: 'Absolute, excluded or escaping path lacks portable context' };
  const portable = posix.normalize(value).replace(/^\.\//, '').replace(/\/$/, '');
  const indexed = source.suffixes.get(portable);
  let outsideInventory = false;
  for (const [index, root] of source.roots.entries()) {
    const entries = source.entries[index];
    const anchor = entries.get('.')!;
    const name = entries.has(portable) ? portable : indexed;
    const expected = entries.get(name ?? portable);
    const observed = expected ?? anchor;
    try {
      await assertEntry(observed, fileEvidenceRefusal);
      const actualRoot = await realpath(root);
      const requested = resolve(root, name ?? value);
      const path = await realpath(requested);
      const rel = relative(actualRoot, path);
      if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return { ...claim, verdict: 'unknown', reason: 'Symlink escapes the declared root' };
      await assertEntry(observed, fileEvidenceRefusal);
      const target = entries.get(rel.split(sep).join('/') || '.');
      if (target === undefined) {
        outsideInventory = true;
        continue;
      }
      const proof = { requested, resolved: path, observed, target };
      await assertPathEvidence(proof);
      paths.push(proof);
      return { ...claim, verdict: 'verified' };
    } catch (error) {
      if (error instanceof MemoryError) throw error;
      await assertEntry(observed, fileEvidenceRefusal);
      if (!['ENOENT', 'ENOTDIR'].includes(String((error as NodeJS.ErrnoException).code))) throw fileEvidenceRefusal(error);
    }
  }
  if (outsideInventory) return { ...claim, verdict: 'unknown', reason: 'Path was not in the source inventory' };
  if (indexed !== undefined) return { ...claim, verdict: 'unknown', reason: 'Indexed path changed during verification' };
  const name = basename(portable);
  if (extname(name) !== '' && source.suffixes.has(name)) return { ...claim, verdict: 'unknown', reason: `basename found elsewhere: ${source.suffixes.get(name)!}` };
  const home = input.home === true || input.value.startsWith(homedir() + '/') || input.value.startsWith('~/');
  if (home && !source.roots.some(root => { const anchor = portablePath(root); return anchor === '' || portable === anchor || portable.startsWith(anchor + '/'); })) return { ...claim, verdict: 'unknown', reason: 'Home path is outside the declared roots' };
  return { ...claim, verdict: 'stale', reason: `Path ${value} not found under the given roots (add --root if it lives elsewhere)` };
}
/** Search bounded bytes from each validated source, retaining presence from complete chunks. */
export async function searchClaims(claims: Claim[], source: Evidence, maxBytes = 64 * 1024 * 1024, maxFileBytes = 8 * 1024 * 1024): Promise<void> {
  const needles = [...new Set(claims.filter(claim => claim.type === 'symbol' || claim.type === 'flag').map(claim => claim.type === 'symbol' ? claim.value.slice(0, -2) : claim.value))];
  source.matches = new Map(needles.map(needle => [needle, false]));
  source.searched.length = 0;
  if (needles.length === 0) return;
  const patterns = needles.map(needle => Buffer.from(needle));
  let bytes = 0;
  let complete = true;
  outer: for (const [index, files] of source.files.entries()) for (const file of files) {
    const limit = Math.min(maxBytes - bytes, maxFileBytes);
    const entry = source.entries[index].get(file)!;
    const content = await readBoundFile(entry, limit, size => {
      if (size <= limit) return size;
      complete = false;
      return Math.floor(limit / 65536) * 65536;
    }, sourceRefusal);
    source.searched.push(entry);
    bytes += content.length;
    for (const [position, pattern] of patterns.entries()) if (content.includes(pattern)) source.matches.set(needles[position], true);
    if (!complete) break outer;
  }
  if (!complete) for (const needle of needles) if (source.matches.get(needle) !== true) source.matches.set(needle, undefined);
}
/** Check source text against bounded enumerated files; unknown-context flags never imply staleness. */
function grepClaim(claim: Claim, source: Evidence): ClaimResult {
  const needle = claim.type === 'symbol' ? claim.value.slice(0, -2) : claim.value;
  if (claim.type === 'flag') {
    const contracts = [...GLOBAL_FLAG_CONTRACTS, ...PM_CORE_COMMAND_NAMES.flatMap(command => resolveSubcommandFlagContractsForCommand(command))];
    if (contracts.some(contract => contract.flag === needle || contract.aliases?.includes(needle))) return { ...claim, verdict: 'verified' };
  }
  if (source.matches?.get(needle) === true) return { ...claim, verdict: 'verified' };
  const count = source.files.reduce((sum, files) => sum + files.length, 0);
  return claim.type === 'symbol' && claim.context !== undefined && source.matches?.get(needle) === false ? { ...claim, verdict: 'stale', reason: `symbol absent in ${count} files searched` } : { ...claim, verdict: 'unknown', reason: 'No command or source context establishes absence' };
}
/** Run bounded network evidence tools without blocking the event loop. */
function commandEvidence(command: string, args: string[], env = process.env): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise(resolve => {
    execFile(command, args, { encoding: 'utf8', timeout: 10000, env }, (error, stdout, stderr) => resolve({ ok: error === null, stdout, stderr }));
  });
}
/** Check one claim with optional shared local evidence and explicitly enabled network evidence. */
export async function checkClaim(claim: Claim, root: string | readonly string[], network: boolean, source?: Evidence, paths: ExplicitPathEvidence[] = []): Promise<ClaimResult> {
  if (claim.type === 'file') return fileClaim(claim, source ?? await evidence(root), paths);
  if (claim.type === 'symbol' || claim.type === 'flag') {
    const local = source ?? await evidence(root);
    if (local.matches === undefined) await searchClaims([claim], local);
    const indexed = claim.context === undefined ? undefined : local.suffixes.get(posix.normalize(portablePath(claim.context)).replace(/^\.\//, '').replace(/\/$/, ''));
    const searched = indexed !== undefined && local.files.some(files => files.includes(indexed));
    const contextual = claim.context === undefined || searched && (await fileClaim({ type: 'file', value: claim.context }, local, paths)).verdict === 'verified';
    return grepClaim(contextual ? claim : { ...claim, context: undefined }, local);
  }
  let verdict: Verdict = 'unknown';
  if (network && claim.type === 'repo') {
    const result = await commandEvidence('gh', ['repo', 'view', '--json', 'nameWithOwner', '--', claim.value]);
    if (result.ok) verdict = 'verified';
  } else if (network && claim.type === 'package' && /@\d+\.\d+\.\d+/.test(claim.value)) {
    const result = await commandEvidence('npm', ['view', claim.value, 'version', '--json', '--fetch-retries=0', '--fetch-timeout=5000'], { ...process.env, npm_config_ignore_scripts: 'true' });
    if (result.ok && result.stdout.includes(claim.value.slice(claim.value.lastIndexOf('@') + 1))) verdict = 'verified';
    if (!result.ok && /E404|ETARGET/.test(result.stderr)) verdict = 'stale';
  } else if (network && claim.type === 'url') {
    try { const response = await fetch(claim.value, { method: 'HEAD', signal: AbortSignal.timeout(5000), redirect: 'follow' }); verdict = response.ok ? 'verified' : response.status === 404 || response.status === 410 ? 'stale' : 'unknown'; }
    catch { verdict = 'unknown'; }
  }
  return { ...claim, verdict, ...(verdict === 'stale' ? { reason: claim.type === 'package' ? 'Exact package version absent in registry' : 'HTTP endpoint returned 404 or 410' } : {}) };
}
/** Persist conservative verdicts and confident reasons, caching repeated claims for this run only. */
export async function verify(options: MemoryOptions & { root?: string | readonly string[]; slug?: string; network?: boolean }): Promise<{ checked: number; stale: number; skipped: string[]; results: { slug: string; verdict: Verdict; claims: ClaimResult[] }[] }> {
  if (options.slug !== undefined) slug(options.slug);
  const roots = options.root ?? process.cwd(); const source = await evidence(roots, options.workspace);
  const store = new Store(options);
  const { memories, observed } = await store.write(async () => {
    const corpus = certifyCompleteListResult(await store.client.listAllComplete({ includeBody: true })).items;
    const memories = active(await store.read(corpus)).filter(item => options.slug === undefined || item.slug === options.slug);
    const ids = new Set(memories.map(item => item.id));
    return { memories, observed: await observeTargets(store, corpus.filter(item => ids.has(item.id))) };
  });
  if (options.slug !== undefined && memories.length === 0) throw new MemoryError('missing', 'Memory slug does not exist', 'Use memory index to select an active slug');
  await searchClaims(memories.flatMap(item => extractClaims([item.title, item.body, item.why, item.how].join('\n'))), source);
  const checked = new Map<string, { result: ClaimResult; paths: ExplicitPathEvidence[] }>();
  const batchPaths = new Map<string, ExplicitPathEvidence>();
  const planned: { item: Memory; claims: ClaimResult[]; paths: Map<string, ExplicitPathEvidence>; verdict: Verdict }[] = [];
  for (const item of memories) {
    const claims: ClaimResult[] = [];
    const paths = new Map<string, ExplicitPathEvidence>();
    for (const claim of extractClaims([item.title, item.body, item.why, item.how].join('\n'))) {
      const key = JSON.stringify(claim);
      let check = checked.get(key);
      if (check === undefined) {
        const claimPaths: ExplicitPathEvidence[] = [];
        check = { result: await checkClaim(claim, roots, options.network === true, source, claimPaths), paths: claimPaths };
        checked.set(key, check);
      }
      claims.push(check.result);
      for (const proof of check.paths) {
        paths.set(proof.requested, proof);
        batchPaths.set(proof.requested, proof);
      }
    }
    const verdict: Verdict = claims.some(claim => claim.verdict === 'stale') ? 'stale' : claims.length > 0 && claims.every(claim => claim.verdict === 'verified') ? 'verified' : 'unknown';
    planned.push({ item, claims, verdict, paths });
  }
  return store.write(async () => {
    const current = new Map(active(await store.read()).map(item => [item.id, item]));
    await assertEntries(source.sourceDirectories, directoryRefusal);
    await assertEntries(source.searched, sourceRefusal);
    await assertPathIdentities(batchPaths.values());
    if (planned.length > 0 && store.hostClient === undefined) await store.register();
    const results: { slug: string; verdict: Verdict; claims: ClaimResult[] }[] = [];
    const skipped: string[] = [];
    for (const { item, claims, verdict, paths } of planned) {
      const now = current.get(item.id);
      const fields = metadata({ verdict, reason: claims.filter(claim => claim.verdict === 'stale').map(claim => claim.reason!).join('; '), verified_at: new Date().toISOString() });
      const recheckEvidence = () => assertPathIdentities(paths.values());
      if (now === undefined || !await commitNativeFields(store, item.id, observed.get(item.id)!.proof, fields, undefined, undefined, undefined, recheckEvidence)) { skipped.push(item.slug); continue; }
      results.push({ slug: item.slug, verdict, claims });
    }
    return { checked: results.length, stale: results.filter(result => result.verdict === 'stale').length, skipped, results };
  });
}
