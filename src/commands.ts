import { createPmCliExpectedError, isPmCliExpectedError, OutputEnvelopeFitError } from '@unbrained/pm-cli/sdk';
import { defineCommand } from '@unbrained/pm-cli/sdk/authoring';
import type { CommandHandlerContext, ExtensionApi, FlagDefinition } from '@unbrained/pm-cli/sdk/authoring';
import { credentialRefusal, kind, MemoryError, text } from './core.ts';
import { remember, recall, index, get } from './memory.ts';
import { recallTask } from './task-recall.ts';
import { recallTaskFromSelectors } from './task-federation.ts';
import { exportDir, harness, importDir } from './transfer.ts';
import { verify } from './verify.ts';
import { auditPrivacyHistory } from './privacy-audit.ts';
import { consolidate } from './consolidate.ts';
import { semanticMode } from './embeddings.ts';
import { observe, utility } from './utility.ts';
import type { ObserveOptions } from './utility-types.ts';
import { guidancePolicy, renew } from './guidance.ts';
import { createView, grantConsent, withdrawConsent, inspectView, viewFields } from './consent.ts';
import { MEMORY_FIELDS } from './store.ts';
import { registerNativeHost } from './native-host.ts';

/** Recognize SDK secret refusals through operational wrappers without retaining their diagnostics. */
function sdkSecretRefusal(error: unknown): boolean {
  const pending = [error]; const seen = new Set<unknown>();
  while (pending.length > 0) {
    const current = pending.pop();
    if (seen.has(current)) continue;
    seen.add(current);
    if (isPmCliExpectedError(current) && current.code === 'mutation_secret_guard_blocked') return true;
    if (current instanceof Error && current.cause !== undefined) pending.push(current.cause);
    if (current instanceof AggregateError) for (const child of current.errors) pending.push(child);
  }
  return false;
}
/** Keep typed domain refusals and give the SDK's read errors CLI-specific remedies. */
function commandRefusal(error: unknown, command: string): MemoryError {
  if (sdkSecretRefusal(error)) return credentialRefusal('$', 'mutation_secret_guard_blocked');
  if (error instanceof MemoryError) return error;
  if (command === 'import' && error instanceof Error && (error as NodeJS.ErrnoException).code === 'ENOENT') return new MemoryError('path', 'Import source does not exist', 'Check source permissions and supply an existing memory file or directory', { cause: error });
  if (error instanceof OutputEnvelopeFitError) return new MemoryError('budget', 'Task recall could not fit a verified packet', 'Use a budget that can hold the receipt, or inspect a known slug with pm memory get', { cause: error });
  if (isPmCliExpectedError(error) && error.code === 'unknown_context_intent') return new MemoryError('intent', 'Unknown task recall intent', 'Use --for resume, or --for resume-evidence for single-tracker recall', { cause: error });
  return new MemoryError('sdk', 'Memory operation could not complete', 'Check source permissions, tracker integrity and pm health before retrying', { cause: error });
}
/** Dispatch native command operands to the documented in-process API. */
export async function runCommand(command: string, ctx: CommandHandlerContext): Promise<unknown> {
  try {
    const base = { workspace: ctx.pm_root, ...(ctx.global.author === undefined ? {} : { author: ctx.global.author }), client: ctx.sdk?.client };
    const options = ctx.options;
    if (command === 'remember') return await remember(text(ctx.args[0]), { ...base, kind: kind(options.kind), slug: options.slug === undefined ? undefined : text(options.slug), update: options.update === undefined ? undefined : text(options.update), why: options.why === undefined ? undefined : text(options.why), how: options.how === undefined ? undefined : text(options.how), pin: options.pin === true ? true : undefined, forceNew: options.forceNew === true, allowEmail: options.allowEmail === true, links: options.link === undefined ? [] : (Array.isArray(options.link) ? options.link : [options.link]).map(text) });
    if (command === 'grant') return await grantConsent(text(ctx.args[0]), { ...base, purpose: text(options.purpose), fields: viewFields(text(options.fields).split(',')) });
    if (command === 'withdraw') return await withdrawConsent(text(ctx.args[0]), { ...base, purpose: text(options.purpose) });
    if (command === 'manifest') return await inspectView(text(ctx.args[0]), base);
    if (command === 'view') return await createView(text(ctx.args[0]), { ...base, purpose: text(options.purpose), fields: viewFields(text(options.fields).split(',')), budget: options.budget === undefined ? undefined : Number(options.budget) });
    if (command === 'renew') return await renew(text(ctx.args[0]), { ...base, from: text(options.validFrom), until: text(options.validUntil), evidence: text(options.evidence) });
    if (command === 'recall') return await recall(text(ctx.args[0]), { ...base, validity: guidancePolicy(options.validity), budget: options.budget === undefined ? undefined : Number(options.budget), semantic: semanticMode(options.semantic), kind: options.kind === undefined ? undefined : kind(options.kind) });
    if (command === 'recall-task') {
      const id = text(ctx.args[0]);
      const intent = options.for === undefined ? undefined : text(options.for);
      const tokenBudget = options.tokenBudget === undefined ? undefined : Number(options.tokenBudget);
      const selectors = repeatedText(options.tracker);
      const approvals = repeatedText(options.shareTracker);
      if (selectors.length === 0 && approvals.length === 0) return await recallTask(id, { ...base, intent, tokenBudget });
      return await recallTaskFromSelectors(id, selectors, approvals, { intent, tokenBudget });
    }
    if (command === 'observe') return await observe(text(ctx.args[0]), { ...base, recall: text(options.recall), task: text(options.task), feedback: text(options.feedback) as ObserveOptions['feedback'], outcome: text(options.outcome) as ObserveOptions['outcome'], attribution: text(options.attribution) as ObserveOptions['attribution'], evidence: text(options.evidence) });
    if (command === 'utility') return await utility(text(ctx.args[0]), base);
    if (command === 'get') return await get(text(ctx.args[0]), base);
    if (command === 'index') return await index({ ...base, validity: guidancePolicy(options.validity), budget: options.budget === undefined ? undefined : Number(options.budget) });
    if (command === 'import') return await importDir(text(ctx.args[0]), { ...base, from: harness(options.from), allowEmail: options.allowEmail === true, createMissingOrigins: options.create === true });
    if (command === 'export') return await exportDir(text(ctx.args[0]), { ...base, to: harness(options.to, true) as 'claude-code' | 'agents-md', excludeConsent: options.excludeConsent === true });
    if (command === 'privacy-audit') return auditPrivacyHistory(text(ctx.args[0]));
    if (command === 'verify') return await verify({ ...base, root: options.root === undefined ? undefined : (Array.isArray(options.root) ? options.root : [options.root]).map(text), slug: options.slug === undefined ? undefined : text(options.slug), network: options.network === true });
    if (command === 'consolidate') return await consolidate({ ...base, apply: options.apply === true, semantic: semanticMode(options.semantic), minAgeDays: options.minAgeDays === undefined ? undefined : Number(options.minAgeDays) });
    throw new MemoryError('invalid', 'Unknown memory command', 'Run pm memory --help');
  } catch (error) {
    const refusal = commandRefusal(error, command);
    const redactOperands = refusal.code === 'privacy' || (command === 'import' && ['path', 'sdk'].includes(refusal.code));
    // These refusals must replace the host's default argv recovery bundle,
    // which otherwise echoes refused operands and flag values in every output format.
    const locations = refusal.credentialFindings?.map(({ path, rule }) => `${path} (${rule})`).join(', ');
    const diagnostic = locations === undefined ? refusal.message : `${refusal.message} at ${locations}`;
    throw createPmCliExpectedError(`memory ${refusal.code}: ${diagnostic}. Remedy: ${refusal.remedy}`, { ...(refusal.code === 'privacy' ? {} : { cause: error }), exitCode: refusal.code === 'privacy' ? 4 : refusal.code === 'duplicate' || refusal.code === 'conflict' ? 3 : 2, context: { code: refusal.code, required: refusal.remedy, ...(redactOperands ? { recovery: { attempted_command: `pm memory ${command} [redacted]`, normalized_args: ['memory', command], provided_fields: [] } } : {}) } });
  }
}
/** Normalize repeated native selector operands. */
function repeatedText(value: unknown): string[] {
  return value === undefined ? [] : (Array.isArray(value) ? value : [value]).map(text);
}
/** Native flag descriptions include concrete examples in every option's help entry. */
const OPTIONS: Record<string, string> = {
  for: 'Apply resume or resume-evidence (example: --for resume-evidence)',
  tracker: 'Select an exact tracker directory, optionally prefixed with TASK_ID= (example: --tracker ../shared/.agents/pm)',
  'share-tracker': 'Approve sharing for the same tracker directory and optional task ID (example: --share-tracker ../shared/.agents/pm)',
  'token-budget': 'Bound the whole task recall packet (example: --token-budget 450)',
  purpose: 'Explicit recall purpose identifier (example: --purpose release-review)',
  fields: 'Comma-separated authorized content fields (example: --fields title,body)',
  recall: 'Link the receipt returned by recall (example: --recall <receipt>)',
  task: 'Link an existing native task outcome (example: --task task-id)',
  feedback: 'Explicit helpfulness: helpful or unhelpful (example: --feedback helpful)',
  outcome: 'Observed improved, unchanged, worsened or unknown performance (example: --outcome improved)',
  attribution: 'Declare isolated, confounded or unknown attribution (example: --attribution confounded)',
  evidence: 'Explain why guidance is valid or the outcome baseline and confounders in 1-1000 characters (example: --evidence "Same gate, fewer failures")',
  'valid-from': 'Inclusive start with a time zone (example: --valid-from 2026-10-21T01:00:00+01:00)',
  'valid-until': 'Exclusive end with a time zone (example: --valid-until 2026-11-21T00:00:00Z)',
  validity: 'Exclude noncurrent guidance by default or label it for audit (example: --validity label)',
  semantic: 'Use auto, on or off local embeddings; default off (example: --semantic auto)',
  kind: 'Classify as user, feedback, project or reference (example: --kind project)',
  slug: 'Select a stable memory key (example: --slug release-policy)',
  update: 'Revise an existing memory (example: --update release-policy)',
  why: 'Explain the rationale (example: --why "Prevent broken releases")',
  how: 'Describe how to apply it (example: --how "Run both release gates")',
  link: 'Relate an item or memory; repeat to add more (example: --link build-policy)',
  pin: 'Prioritize standing guidance (example: remember "Run gates" --kind project --pin)',
  'force-new': 'Permit a distinct similar memory (example: --force-new --slug release-policy-v2)',
  'allow-email': 'Explicitly permit email addresses, never credentials (example: --allow-email)',
  create: 'Explicitly recreate a missing origin without adopting an unrelated alias (example: --create)',
  budget: 'Bound the entire rendered packet in estimated tokens (example: --budget 800)',
  from: 'Read claude-code, agents-md or cursor files (example: --from claude-code)',
  to: 'Write claude-code or agents-md files (example: --to claude-code)',
  'exclude-consent': 'Leave consent-managed memories out and list them in the receipt (example: --exclude-consent)',
  root: 'Search a source tree including nested repositories; repeat for more roots (example: --root . --root ../shared)',
  network: 'Check exact package versions and HTTP URLs online (example: verify --network)',
  apply: 'Apply reviewed consolidation proposals (example: consolidate --apply)',
  'min-age-days': 'Minimum content-change age for archive proposals, default 30 (example: --min-age-days 60)',
};
/** Build uniform typed flags with native repeatable link and root handling. */
function flags(strings: string[], booleans: string[]): FlagDefinition[] {
  return [...strings.map(name => ({ long: `--${name}`, description: OPTIONS[name], value_name: name === 'from' || name === 'to' ? 'format' : name, value_type: 'string' as const, repeatable: ['link', 'root', 'tracker', 'share-tracker'].includes(name) })), ...booleans.map(name => ({ long: `--${name}`, description: OPTIONS[name], value_type: 'boolean' as const }))];
}
/** Descriptive commands and realistic invocations are carried through the native host help. */
const HELP: Record<string, [string, string, string]> = {
  grant: ['Authorize selected fields of a source for a recall purpose', 'Memory source slug', 'pm memory grant release-policy --purpose release-review --fields title,body'],
  withdraw: ['Withdraw source consent and identify affected output packets', 'Memory source slug', 'pm memory withdraw release-policy --purpose release-review'],
  view: ['Build a minimized purpose-limited recall packet with a text-free manifest', 'Words describing the context needed', 'pm memory view release --purpose release-review --fields title --budget 800'],
  manifest: ['Identify affected sources of a prior packet without recalling source text', 'Packet identifier', 'pm memory manifest <packet>'],
  remember: ['Create or revise durable agent knowledge with privacy and duplicate checks', 'A durable fact or guidance to retain', 'pm memory remember "Run both release gates" --kind project --slug release-policy --pin'],
  renew: ['Renew pinned guidance with explicit validity bounds and evidence', 'Pinned memory slug', 'pm memory renew release-policy --valid-from 2026-10-21T00:00:00.000Z --valid-until 2026-11-21T00:00:00.000Z --evidence "Release checklist reviewed"'],
  recall: ['Rank memories and return compact rows then excerpts within a token budget', 'Words describing the context needed', 'pm memory recall "release workflow" --budget 800'],
  'recall-task': ['Recall relevant durable knowledge for a native work item without recording exposure', 'Full native work item ID', 'pm memory recall-task pm-example --for resume --token-budget 450'],
  observe: ['Record explicit memory feedback and a later native task outcome idempotently', 'Recalled memory slug', 'pm memory observe build --recall <receipt> --task task-id --feedback helpful --outcome improved --attribution isolated --evidence "Same gate, fewer failures"'],
  utility: ['Report memory outcome evidence with complete source denominators', 'Memory slug, including archived guidance', 'pm memory utility build'],
  get: ['Read the full memory selected by its stable slug', 'Memory slug from recall or index', 'pm memory get release-policy'],
  index: ['Render a bounded memory index, with pinned guidance first', '', 'pm memory index --budget 1500'],
  import: ['Import portable harness memories idempotently and resolve wiki links', 'A directory or regular memory file', 'pm memory import ./memories --from claude-code'],
  export: ['Export portable harness files, preserving unchanged imported bytes', 'Destination directory for exported memory files', 'pm memory export ./exported-memory --to claude-code'],
  'privacy-audit': ['Review committed files and reachable raw Git history with a sanitized receipt', 'Local Git repository', 'pm memory privacy-audit . --json'],
  verify: ['Check portable claims with verified, stale or unknown evidence and reasons', '', 'pm memory verify --root . --root ../shared'],
  consolidate: ['Propose merges, supersessions and confident unused stale archives; review before --apply', '', 'pm memory consolidate --min-age-days 30'],
};
/** Register native commands, useful help, renderer behavior and Knowledge metadata. */
export function register(api: ExtensionApi): void {
  registerNativeHost(api);
  api.registerItemFields(MEMORY_FIELDS);
  api.registerItemTypes([{ name: 'Knowledge', folder: 'knowledge', description: 'Durable agent knowledge', default_status: 'open' }]);
  for (const [name, strings, booleans, argument] of [
    ['grant', ['purpose', 'fields'], [], 'slug'],
    ['withdraw', ['purpose'], [], 'slug'],
    ['view', ['purpose', 'fields', 'budget'], [], 'query'],
    ['manifest', [], [], 'packet'],
    ['remember', ['kind', 'slug', 'update', 'why', 'how', 'link'], ['pin', 'force-new', 'allow-email'], 'fact'],
    ['renew', ['valid-from', 'valid-until', 'evidence'], [], 'slug'],
    ['recall', ['budget', 'kind', 'semantic', 'validity'], [], 'query'],
    ['recall-task', ['for', 'token-budget', 'tracker', 'share-tracker'], [], 'id'],
    ['observe', ['recall', 'task', 'feedback', 'outcome', 'attribution', 'evidence'], [], 'slug'],
    ['utility', [], [], 'slug'],
    ['get', [], [], 'slug'],
    ['index', ['budget', 'validity'], [], ''],
    ['import', ['from'], ['allow-email', 'create'], 'source'],
    ['export', ['to'], ['exclude-consent'], 'directory'],
    ['privacy-audit', [], [], 'repository'],
    ['verify', ['slug', 'root'], ['network'], ''],
    ['consolidate', ['min-age-days', 'semantic'], ['apply'], ''],
  ] as const) api.registerCommand(defineCommand({ name: `memory ${name}`, description: HELP[name][0], intent: 'Project management = context management; agents manage their own memory', arguments: argument === '' ? [] : [{ name: argument, required: true, description: HELP[name][1] + ` (example: ${HELP[name][2]})` }], flags: flags([...strings], [...booleans]), examples: [HELP[name][2]], run: ctx => runCommand(name, ctx) }));

}
