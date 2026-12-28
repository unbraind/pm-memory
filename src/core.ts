import { createHash } from 'node:crypto';
import { estimatePmOutputTokens, tokenizeSimilarityText, jaccardSimilarity, scanMutationSecrets } from '@unbrained/pm-cli/sdk';
import type { SecretGuardFinding } from '@unbrained/pm-cli/sdk';
import { encode } from '@toon-format/toon';
import { CREDENTIAL_KEY, CREDENTIAL_NAME, isCompletePlaceholder, isCompleteReference, fallbackAssignments, quoteEnds } from './assignment.ts';
import type { LiteralVerdict } from './assignment.ts';
import { KINDS } from './types.ts';
import type { MemoryKind, Packet } from './types.ts';

/** Location and rule for a credential refusal, with no user-controlled text. */
interface CredentialFinding {
  readonly path: string;
  readonly rule: string;
}

interface MemoryErrorOptions extends ErrorOptions {
  credentialFindings?: readonly CredentialFinding[];
}

/** Typed refusal with a safe, actionable remedy; offending content is never echoed. */
export class MemoryError extends Error {
  /** Machine-readable refusal category. */
  readonly code: string;
  /** Safe next action for callers. */
  readonly remedy: string;
  /** Scanner rule IDs and package-owned paths for credential refusals. */
  declare readonly credentialFindings?: readonly CredentialFinding[];
  /** Bind a safe diagnostic and an explicit remedy. */
  constructor(code: string, message: string, remedy: string, options?: MemoryErrorOptions) {
    super(message, options); this.code = code; this.remedy = remedy;
    if (options?.credentialFindings !== undefined) this.credentialFindings = options.credentialFindings;
  }
}
/** Validate nonblank string input without coercing structured data. */
export function text(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') throw new MemoryError('invalid', 'Expected nonblank text', 'Supply the required text operand');
  return value;
}
/** Validate the semantic class before any tracker writes. */
export function kind(value: unknown): MemoryKind {
  if (!KINDS.includes(value as MemoryKind)) throw new MemoryError('invalid', value === undefined ? 'Memory kind is missing' : 'Unsupported memory kind', 'Set --kind to user, feedback, project or reference');
  return value as MemoryKind;
}
/** Validate a finite positive token budget before any tracker writes. */
export function budget(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new MemoryError('budget', 'Invalid token budget', 'Use a positive integer budget large enough for the receipt');
  return value;
}
/** Stable lower-case key generation and validation, independent of local paths. */
export function slug(value: string): string {
  if (!/^[a-z0-9][a-z0-9_-]{0,119}$/.test(value)) throw new MemoryError('invalid', 'Invalid memory slug', 'Use up to 120 lower-case letters, digits, underscores or hyphens');
  return value;
}
/** Content-address a new key without leaking the fact into item identifiers. */
export function digest(value: string): string { return createHash('sha256').update(value).digest('hex'); }
/** Bound complete-value scanner work; oversized values refuse instead of being partially inspected. */
function privacySize(value: string, aggregate = false): void {
  if (aggregate) aggregateSize(Buffer.byteLength(value));
  if (!aggregate && Buffer.byteLength(value) > 1024 * 1024) throw new MemoryError('privacy', 'Memory privacy scan size limit exceeded', 'Use at most 1 MiB per inspected value and simplify excessively long dotted or hyphenated identifiers');
  let work = 0;
  for (const [identifier] of value.matchAll(/[A-Za-z0-9_.-]+/g)) {
    let separators = 0;
    for (const character of identifier) if (character === '.' || character === '-') separators++;
    work += identifier.length * separators;
    if (aggregate && work > 32_000_000) throw new MemoryError('privacy', 'Memory aggregate scan work limit exceeded', 'Split the inventory and simplify excessively long dotted or hyphenated identifiers');
    if (!aggregate && work > 2_000_000) throw new MemoryError('privacy', 'Memory privacy scan size limit exceeded', 'Use at most 1 MiB per inspected value and simplify excessively long dotted or hyphenated identifiers');
  }
}
/** Refuse SDK credentials and stricter memory-only matches before persistence. */
export function privacy(value: string, allowEmail = false, path = '$'): void { inspectPrivacy(value, allowEmail, false, path); }
/** Maximum bytes in a complete wire inventory. */
export const MAX_AGGREGATE_BYTES = 16 * 1024 * 1024;
/** Bound the complete wire inventory independently of each decoded memory value. */
export function aggregateSize(bytes: number): void {
  if (bytes > MAX_AGGREGATE_BYTES) throw new MemoryError('privacy', 'Memory aggregate size limit exceeded', 'Split the import or export into inventories of at most 16 MiB including companion manifests');
}
/** Inspect a bounded wire companion without imposing the decoded-value byte ceiling. */
export function aggregatePrivacy(value: string, allowEmail = false): void { inspectPrivacy(value, allowEmail, true, '$'); }
/** Preserve complete credential and email policy under the appropriate resource budget. */
function inspectPrivacy(value: string, allowEmail: boolean, aggregate: boolean, path: string): void {
  privacySize(value, aggregate);
  const views = credentialViews(value);
  for (const view of views) {
    if (view !== value) privacySize(view, aggregate);
    const rule = sharedCredentialRule(view);
    if (rule !== undefined) throw credentialRefusal(path, rule);
  }
  if (views.some(view => supplementalCredential(view, path))) throw credentialRefusal(path, 'memory_credential_policy');
  if (!allowEmail && value.includes('@') && /\b[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,63}\b/i.test(value)) throw new MemoryError('privacy', 'Email address refused', 'Remove addresses or explicitly use --allow-email');
}
/** Attach a package-owned path because SDK paths can contain original property names. */
export function credentialRefusal(path: string, rule: string): MemoryError {
  return new MemoryError('privacy', 'Credential-shaped memory refused', 'Remove credentials and reference a secret manager instead', { credentialFindings: [{ path, rule }] });
}
/** Return the preserved privacy refusal, rethrowing any failure that is not one so defects never masquerade as policy. */
export function privacyRefusal(error: unknown): MemoryError {
  if (!(error instanceof MemoryError) || error.code !== 'privacy') throw error;
  return error;
}
/** Keep policy keys typed while additive SDK findings default to credential refusal. */
const SDK_FINDING_POLICY = {
  private_key: true, github_token: true, npm_token: true, aws_access_key: true, google_api_key: true,
  slack_token: true, anthropic_api_key: true, openai_api_key: true, gitlab_token: true, jwt_like_token: true,
  npm_auth_token_assignment: true, sentry_user_token: true, sentry_org_token: true,
  private_ip: false, private_ssh_target: false, sshpass_inline_password: true, password_assignment: true,
  absolute_home_path: false, user_at_private_host: false, high_entropy_assignment: true,
} satisfies Partial<Record<SecretGuardFinding['rule'], boolean>>;
const SDK_FINDINGS = new Map<string, boolean>(Object.entries(SDK_FINDING_POLICY));
/** Apply the shared credential findings while leaving identity/path policy local. */
function sharedCredentialRule(value: string): SecretGuardFinding['rule'] | undefined {
  return scanMutationSecrets(value).find(finding => SDK_FINDINGS.get(finding.rule) ?? true)?.rule;
}
/** Supply bounded transport views for encodings beyond the SDK normalization rules. */
function credentialViews(value: string): string[] {
  const views = [value];
  for (let pass = 0; pass < 4; pass++) {
    const previous = views.at(-1)!;
    const next = previous.replace(/(?:%[a-f0-9]{2})+/gi, run => Buffer.from([...run.matchAll(/%([a-f0-9]{2})/gi)].map(([, byte]) => Number.parseInt(byte, 16))).toString('utf8')).replace(/\\+(?:u([a-f0-9]{4})|x([a-f0-9]{2}))?/gi, (match: string, unicode: string | undefined, byte: string | undefined) => { const code = unicode ?? byte; return code === undefined ? match : String.fromCharCode(Number.parseInt(code, 16)); }).normalize('NFKC').replace(/\b(?:sk-(?:proj-)?|gh[pousr]_|github_pat_)/gi, prefix => prefix.toLowerCase()).replace(/\b(?:AKIA|ASIA)[a-z0-9]{16}\b/gi, key => key.toUpperCase()).replace(/[\p{Bidi_Control}\u200b-\u200f\u2060-\u206f\ufeff]/gu, '');
    if (next === previous) break;
    views.push(next);
    if (pass === 3 && /%[a-f0-9]{2}|\\(?:u[a-f0-9]{4}|x[a-f0-9]{2})/i.test(next)) throw new MemoryError('privacy', 'Memory normalization limit exceeded', 'Replace repeatedly encoded content with plain text and secret-manager references');
  }
  return views;
}
/** Apply literal assignment policy after decoding JSON strings, preserving explicit references. Exported for direct tests of the fallback the SDK scan usually pre-empts. */
export function memoryLiteral(name: string, value: string, path: string): LiteralVerdict {
  const normalized = credentialViews(value).at(-1)!;
  // Only recognizable placeholder shapes are exempt: letter-only words joined by separators.
  // Bracketed digits, symbols or credential material fall through to the full policy below.
  const trimmed = normalized.trim();
  if (isCompletePlaceholder(trimmed)) return 'placeholder';
  if (isCompleteReference(trimmed)) return false;
  if (value.length >= 8 || normalized.length >= 8) return true;
  // The SDK recognizes short npm assignments only in its flat configuration spelling.
  // Ask it only for that name; hosts differ in which short values they flag, so every
  // other short credential name keeps the not-refused outcome on any supported host.
  const rule = name.toLowerCase() === '_authtoken' ? sharedCredentialRule('_authToken=' + normalized) : undefined;
  if (rule !== undefined) throw credentialRefusal(path, rule);
  return false;
}
/** Apply memory-only aliases and literal floors to SDK-negative assignments. */
function memoryAssignment(value: string, path: string, depth = 0): boolean {
  const signal = new RegExp(String.raw`${CREDENTIAL_KEY}(?:\\*["'])?\s*[=:]`, 'i');
  if (!signal.test(value)) return false;
  /** Decode only credential-bearing string copies, within the finite wrapper budget. */
  const nested = (text: string): boolean => {
    if (!signal.test(text)) return false;
    if (depth === 4) throw new MemoryError('privacy', 'Memory normalization limit exceeded', 'Replace repeatedly encoded content with plain text and secret-manager references');
    return memoryAssignment(text, path, depth + 1);
  };
  let parsed: unknown; let valid = false;
  const names = new Map<string, string>();
  const doubleQuotes = quoteEnds(value, '"');
  const { ends: doubleEnds } = doubleQuotes;
  try {
    // Give every JSON member a unique inspection key so duplicate assignments,
    // including object/array values, survive parsing with their original context.
    // Match only at the next quote; a failed token ends JSON inspection instead
    // of retrying every escaped quote in the same unterminated suffix.
    const parts: string[] = []; let kept = 0;
    for (let cursor = value.indexOf('"'); cursor >= 0; cursor = value.indexOf('"', kept)) {
      const end = doubleEnds[cursor + 1];
      if (end <= 0) throw new SyntaxError('Unterminated JSON string');
      let colon = end; while (colon < value.length && /\s/.test(value[colon])) colon++;
      const member = value[colon] === ':';
      parts.push(value.slice(kept, cursor));
      if (!member) parts.push(value.slice(cursor, end));
      else {
        const name = JSON.parse(value.slice(cursor, end)) as string;
        const key = String(names.size); names.set(key, name);
        parts.push(JSON.stringify(key) + value.slice(end, colon + 1));
      }
      kept = member ? colon + 1 : end;
    }
    parts.push(value.slice(kept));
    const distinct = parts.join('');
    parsed = JSON.parse(distinct); valid = true;
  } catch { /* Free text and YAML use the same scalar policy below. */ }
  if (valid) {
    const pending: { name?: string; value: unknown }[] = [{ value: parsed }];
    while (pending.length > 0) {
      const row = pending.pop()!;
      if (typeof row.value === 'string') {
        if (row.name !== undefined && memoryLiteral(row.name, row.value, path) === true || nested(row.value)) return true;
      } else if (typeof row.value === 'number') {
        if (row.name !== undefined && memoryLiteral(row.name, String(row.value), path) === true) return true;
      } else if (Array.isArray(row.value)) {
        for (const child of row.value) pending.push({ name: row.name, value: child });
      } else if (row.value !== null && typeof row.value === 'object') {
        for (const [key, child] of Object.entries(row.value)) {
          const name = names.get(key)!;
          if (nested(name)) return true;
          pending.push({ name: CREDENTIAL_NAME.test(name) ? name : row.name, value: child });
        }
      }
    }
    return false;
  }
  if (fallbackAssignments(value, doubleQuotes, (name, literal) => memoryLiteral(name, literal, path))) return true;
  if (!value.includes('\\')) return false;
  // Inspect each adjacent unescaped quote pair, including a previous closing quote
  // as the next opening quote. Each span is scanned once, even after stray prose quotes.
  const remainder: string[] = []; let kept = 0;
  for (let cursor = 0; cursor < value.length; cursor++) {
    if (value[cursor] !== '"') continue;
    const end = doubleEnds[cursor + 1]; if (end <= 0) break;
    let decoded: string;
    try { decoded = JSON.parse(value.slice(cursor, end)) as string; } catch { cursor = end - 2; continue; }
    if (nested(decoded)) return true;
    remainder.push(value.slice(kept, cursor)); kept = end; cursor = end - 2;
  }
  remainder.push(value.slice(kept));
  const unresolved = remainder.join('');
  if (new RegExp(String.raw`\\["']${CREDENTIAL_KEY}\\+["']\s*[=:]`, 'i').test(unresolved)) {
    let decoded: string;
    try { decoded = JSON.parse('"' + unresolved.replace(/\\'/g, "'").replace(/[\u0000-\u001f]/g, char => JSON.stringify(char).slice(1, -1)) + '"') as string; }
    catch { throw new MemoryError('privacy', 'Escaped credential declaration refused', 'Use plain text with an environment or secret-manager reference'); }
    return nested(decoded);
  }
  return false;
}
/** Stronger memory policy: shorter/legacy keys, generic literal assignments, auth headers, URL passwords and short JWT signatures. */
function supplementalCredential(value: string, path: string): boolean {
  const legacy = /\b(?:sk|pk|rk)-(?:proj-)?[a-z0-9_-]{16,}|\b(?:gh[pousr]_[a-z0-9]{16,19}|github_pat_[a-z0-9_]{16,19})\b|\bauthorization\s*:\s*(?:bearer|basic)\s+\S+/i;
  // Shared findings already returned above; this fallback retains mixed-case and long markers.
  const privateKey = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i.test(value);
  return memoryAssignment(value, path) || legacy.test(value) || privateKey || credentialJwt(value) || credentialUrl(value);
}
/** Scan complete JWT segments linearly while retaining the stronger eight-character signature floor. */
function credentialJwt(value: string): boolean {
  const tail = /([a-z0-9_-]{10,})\.([a-z0-9_-]{8,})\b/iy;
  for (const match of value.matchAll(/\beyJ[a-z0-9_-]*/gi)) {
    const end = match.index + match[0].length;
    if (match[0].length < 13 || value[end] !== '.') continue;
    tail.lastIndex = end + 1;
    const parts = tail.exec(value);
    if (parts !== null && (match[0].length >= 15 && parts[1].length >= 12 || match[0].startsWith('eyJ') && parts[2].length >= 10)) return true;
  }
  return false;
}
/** Scan each URL authority once; delimiter positions avoid ambiguous regex backtracking. */
function credentialUrl(value: string): boolean {
  for (const match of value.matchAll(/:\/\/[^\s/?#]+/g)) {
    const authority = match[0].slice(3);
    const colon = authority.indexOf(':'); const at = authority.lastIndexOf('@');
    if (colon >= 0 && at > colon + 1) return true;
  }
  return false;
}
/** Normalize both heading and body through the host's Unicode-aware primitives. */
export function words(value: string): Set<string> { return new Set(tokenizeSimilarityText(value)); }
/** Inclusive Jaccard similarity across normalized title and body tokens. */
export function similarity(left: string, right: string): number { return jaccardSimilarity([...words(left)], [...words(right)]); }
/** Measure the full output, including its final newline, using the host's UTF-8 estimator. */
export function packetTokens(value: unknown): number {
  return estimatePmOutputTokens(Math.max(Buffer.byteLength(JSON.stringify(value, null, 2) + '\n'), Buffer.byteLength(encode(value) + '\n')));
}
/** Stabilize the self-accounting receipt before deciding whether a candidate fits. */
export function accounted(packet: Packet): Packet {
  let count = packetTokens(packet);
  while (count !== packet.estimated_tokens) { packet.estimated_tokens = count; count = packetTokens(packet); }
  return packet;
}
/** Pack complete ranked rows or markdown lines, counting every envelope and omission byte. */
export function pack<T>(rows: readonly T[], limit: number, render: (selected: T[], omitted: number) => Omit<Packet, 'estimated_tokens'>): Packet {
  budget(limit);
  const selected: T[] = [];
  let result = accounted({ ...render(selected, rows.length), estimated_tokens: 0 });
  if (result.estimated_tokens > limit) throw new MemoryError('budget', 'Budget cannot hold the omission receipt', 'Increase --budget');
  for (const row of rows) {
    const next = accounted({ ...render([...selected, row], rows.length - selected.length - 1), estimated_tokens: 0 });
    if (next.estimated_tokens <= limit) { selected.push(row); result = next; }
  }
  return result;
}
