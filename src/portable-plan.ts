import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { writeFileAtomic, deriveMutationTransactionId, WorkspaceTransactionInterruptedError, commitWorkspaceTransaction, appendWorkspaceAuditEvent, getHistoryPath, readHistoryEntries, hashHistoryStream, readWorkspaceTransaction, readItemTransaction, abandonWorkspaceTransaction } from '@unbrained/pm-cli/sdk';
import type { BulkItemMutation, ItemDocument, WorkspaceTransactionJournal } from '@unbrained/pm-cli/sdk';
import { commitPortableBatch, publishPending, validNativeProof } from './portable-write.ts';
import type { Publication } from './portable-write.ts';
import { digest, MemoryError } from './core.ts';
import type { PortableImportResult, PortableImportOptions } from './portable.ts';
import type { Store } from './store.ts';
import { validOwnedTarget } from './portable-ownership.ts';
import type { OwnedTarget } from './portable-ownership.ts';
import { validOrigin, creator, creatorMatchesOrigin, readTrackerOrigin } from './portable-origin.ts';
import type { PortableOrigin } from './portable-origin.ts';
import { previewOwnedItems, prepareImportNodes, captureBirths, importNodeLinkMutation, sealBirths } from './portable-preview.ts';
import { trackerSchema } from './lifecycle.ts';

const IMPORT_ID = /^memory-policy-(?:mutate-[a-f0-9]{24}|[a-f0-9]{40})$/;
/** Last checked intent bytes and their validated payload. */
interface IntentToken { payload: string; wire: string }
const intentTokens = new WeakMap<ImportPlan, IntentToken>();
/** Reserve a unique invocation identity; completed journals can never suppress another import. */
export async function importIdentity(store: Store, input: string, candidate: string = randomUUID()): Promise<{ attempt: string; transactionId: string }> {
  for (;;) {
    const transactionId = `memory-policy-${deriveMutationTransactionId(JSON.stringify([input, candidate]))}`;
    let occupied;
    try {
      occupied = await Promise.all([readItemTransaction(store.workspace, transactionId), readItemTransaction(store.workspace, `${transactionId}-nodes`), readWorkspaceTransaction(store.workspace, `${transactionId}-snapshot`)]);
    } catch (cause) { if (cause instanceof MemoryError) throw cause; throw new MemoryError('transaction', 'Portable transaction namespace is unavailable', 'Restore access to the retained transaction receipts and retry', { cause }); }
    if (!occupied.some(Boolean)) return { attempt: candidate, transactionId };
    candidate = randomUUID();
  }
}
/** SDK revision identity plus immutable history prefix captured while planning. */
export interface ExpectedTarget {
  /** Native target identity reserved before a planned creation exists. */
  id: string;
  /** Complete SDK-normalized base for the fields the mutation changes. */
  document?: ItemDocument | null;
  /** Unique portable identity also guarded against a new competing owner. */
  slug: string;
  /** Exported immutable lineage, never resolved from a mutable alias. */
  origin?: PortableOrigin;
  /** Observed modification clock for diagnostics; native locked revisions are captured at publication. */
  version: string | null;
  /** Expected number of immutable history entries. */
  length: number;
  /** SDK hash of the expected immutable history prefix. */
  history: string;
}
export { observeTargets } from './native-revision.ts';
import { observeTargets, documentHash, nativeState, sameNativeProof } from './native-revision.ts';
/** Reuse frozen documents and history heads; timestamps never select or refresh a base. */
export async function expectedTargets(store: Store, targets: readonly Pick<ExpectedTarget, 'id' | 'slug' | 'origin'>[], observed?: Awaited<ReturnType<typeof observeTargets>>): Promise<ExpectedTarget[]> {
  return Promise.all(targets.map(async target => {
    const state = observed === undefined ? await nativeState(store, target.id) : observed.get(target.id);
    if (state === undefined) return { ...target, document: null, version: null, length: 0, history: hashHistoryStream([]) };
    const { document, proof } = state;
    return { ...target, document, version: proof.version, length: proof.length, history: proof.history };
  }));
}
/** Portable plans publish only native creates and updates. */
export type PortableMutation = Extract<BulkItemMutation, { op: 'create' | 'update' }>;
/** Frozen SDK batch bound to the target history positions that it replaces. */
export interface ImportPlan {
  /** Immutable-origin selection format. */
  identityVersion?: 1;
  /** Forward-only intent format; older plans are retired without restoring anything. */
  forwardOnly?: 1;
  /** In-flight forward publication, never an instruction to restore values. */
  publication?: Publication;
  /** Identities actually written during this invocation. */
  applied?: string[];
  /** Planned outcome per native id keeps partial-success counters truthful. */
  outcomes?: Record<string, 'imported' | 'updated' | 'unchanged'>;
  /** Input bytes and metadata, independent of the target generation. */
  input: string;
  /** Attributed SDK operation identity. */
  author: string;
  /** Target-revision-and-content identity. */
  transactionId: string;
  /** UUID component bound to the input digest and persisted before the first write. */
  attempt?: string;
  /** Exact ordered batch retained across interruptions. */
  mutations: PortableMutation[];
  /** Portable ownership is retained in SDK journal results, outside native item fields. */
  ownership?: OwnedTarget[];
  /** Edge-free creation batch ensures a partial graph never references absent nodes. */
  nodes?: PortableMutation[];
  /** Complete independent SDK birth documents, frozen before source writes. */
  births?: { id: string; document: string; message?: string }[];
  /** True once all nodes exist and full data mutations carry captured SDK revisions. */
  nodesDone?: boolean;
  /** Package-owned graph members needed to resolve portable relationship identities. */
  members: string[];
  /** Expected native revision/history of every admitted target and dependency. */
  expected: ExpectedTarget[];
  /** Receipt for the operation being recovered. */
  result: PortableImportResult;
}
/** Wrap SDK failures without claiming reversal of already completed forward writes. */
export function planError(error: unknown): never {
  if (error instanceof MemoryError || error instanceof WorkspaceTransactionInterruptedError) throw error;
  const pending = [error];
  // Read the queue in breadth-first order without shifting or spreading its children.
  for (let index = 0; index < pending.length; index++) {
    const failure = pending[index];
    if (failure instanceof WorkspaceTransactionInterruptedError) throw failure;
    if (failure instanceof AggregateError) for (const child of failure.errors) pending.push(child);
  }
  throw new MemoryError('transaction', 'Portable import interrupted after zero or more forward writes', 'Rerun the input; completed items are retained and current native conflicts are reported', { cause: error });
}
/** Resolve only this package's private runtime slot. */
function intentPath(store: Store): string { return join(store.workspace, 'runtime', 'memory-policy-import.json'); }
/** Read a bounded, checksummed intent without adopting foreign records. */
async function readIntent(store: Store, strict = true, known?: IntentToken): Promise<IntentToken | undefined | 'foreign'> {
  let wire: string; let value: unknown;
  try {
    wire = await readFile(intentPath(store), 'utf8');
    if (wire === known?.wire) return known;
    value = JSON.parse(wire);
  } catch (error) { return (error as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : 'foreign'; }
  if (value === null || typeof value !== 'object' || !('owner' in value) || value.owner !== 'pm-memory-policy-plan:1') return 'foreign';
  if (!('payload' in value) || typeof value.payload !== 'string' || !('checksum' in value) || digest(value.payload) !== value.checksum) { if (!strict) return 'foreign'; throw new MemoryError('history', 'Invalid portable import intent checksum', 'Preserve the owned intent and restore its verified copy'); }
  if (Object.keys(value).length !== 3) return 'foreign';
  return { payload: value.payload, wire };
}
/** Remove only the exact slot observed by this live package lease. */
async function removeIntent(store: Store, plan: ImportPlan): Promise<boolean> {
  return store.fence(async () => {
    const known = intentTokens.get(plan);
    const current = await readIntent(store, false, known); if (current === 'foreign' || current?.payload !== known?.payload) return current === undefined;
    if (plan.publication !== undefined) throw new MemoryError('history', 'Pending native publication retained', 'Commit its publication receipt before retiring the import intent');
    await rm(intentPath(store)); return true;
  });
}
/** Foreign private records are left byte-for-byte intact with an explicit reason. */
export function foreignIntentResult(): PortableImportResult { return { imported: 0, updated: 0, unchanged: 0, unresolved_links: 0, skipped: [{ slug: 'pending-import', reason: 'Foreign pending import record retained' }] }; }
/** Frozen legacy requests are checked for package shape, then retired rather than executed. */
function validIntent(plan: ImportPlan): boolean {
  if (!Array.isArray(plan.members) || !plan.members.every(id => typeof id === 'string') || !Array.isArray(plan.expected)) return false;
  if (!plan.expected.every(row => row !== null && typeof row === 'object' && typeof row.id === 'string' && typeof row.slug === 'string' && (row.version === null || typeof row.version === 'string') && Number.isSafeInteger(row.length) && row.length >= 0 && typeof row.history === 'string' && (row.origin === undefined || validOrigin(row.origin)))) return false;
  const batch = (rows: unknown): boolean => Array.isArray(rows) && rows.every(value => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const row = value as Record<string, unknown>;
    return ['create', 'update'].includes(String(row.op)) && typeof row.id === 'string' && row.options !== null && typeof row.options === 'object' && !Array.isArray(row.options) && plan.expected.some(target => target.id === row.id);
  });
  return batch(plan.mutations) && (plan.nodes === undefined || batch(plan.nodes));
}
/** Legacy plans need settled coordinators or unchanged native generations before their frozen requests are discarded. */
async function assertLegacyIntentSettled(store: Store, plan: ImportPlan): Promise<void> {
  const journals = await Promise.all(['', '-nodes', '-snapshot'].map(suffix => readWorkspaceTransaction(store.workspace, plan.transactionId + suffix)));
  if (journals.every(journal => journal === undefined || journal.status === 'committed')) return;
  const schema = await trackerSchema(store.workspace);
  for (const expected of plan.expected) if (!sameNativeProof((await nativeState(store, expected.id)).proof, { hash: documentHash(expected.document ?? null, schema), length: expected.length, history: expected.history, version: expected.version })) {
    throw new MemoryError('history', 'Interrupted legacy publication retained', 'Preserve its intent and journals until their completed native writes have committed receipts');
  }
}
/** Legacy plans are retired without executing frozen mutations or restoring historical values. */
export async function pendingImport(store: Store, _onStep?: PortableImportOptions['onStep'], _onTransition?: PortableImportOptions['onTransition']): Promise<undefined | 'foreign'> {
  if (store.leases.getStore() === undefined) return store.write(() => pendingImport(store, _onStep, _onTransition));
  const current = await readIntent(store); if (current === undefined || current === 'foreign') return current;
  let plan: ImportPlan;
  try {
    plan = JSON.parse(current.payload) as ImportPlan;
    if (plan === null || !IMPORT_ID.test(plan.transactionId) || typeof plan.input !== 'string' || typeof plan.author !== 'string' || !validIntent(plan)) throw new Error();
    if (plan.forwardOnly !== undefined && plan.forwardOnly !== 1) throw new Error();
    if (plan.publication !== undefined && (plan.forwardOnly !== 1 || typeof plan.publication.id !== 'string' || typeof plan.publication.stepId !== 'string' || !IMPORT_ID.test(plan.publication.transactionId) || !validNativeProof(plan.publication.before) || !/^[a-f0-9]{64}$/.test(plan.publication.proposed) || !validOwnedTarget(plan.publication.target) || plan.publication.id !== plan.publication.target.id)) throw new Error();
  } catch (cause) { if (cause instanceof MemoryError) throw cause; throw new MemoryError('history', 'Invalid portable import intent', 'Preserve the owned intent and restore its verified copy', { cause }); }
  intentTokens.set(plan, current);
  if (plan.forwardOnly === 1) { await publishPending(store, plan, { onStep: _onStep, onTransition: _onTransition }); await retireOwnedTransaction(store, plan.transactionId, plan.author, 'attempt'); }
  else await assertLegacyIntentSettled(store, plan);
  await appendWorkspaceAuditEvent({ pmRoot: store.workspace, op: 'memory_import_replan', author: store.author, message: plan.forwardOnly === 1 ? 'Retired interrupted forward import; retain completed writes and replan current state' : 'Discarded legacy import intent without restoring values; replan current state', context: { transactionId: plan.transactionId, format: plan.forwardOnly === 1 ? 'forward-only' : 'legacy' }, lockTtlSeconds: 120, lockWaitMs: 10000 });
  await _onStep?.('retire-audit');
  const removed = await removeIntent(store, plan); await _onStep?.('retired-intent');
  return removed ? undefined : 'foreign';
}
/** Durable package marker binds compensation authority to one coordinator identity. */
export function portableRecoveryData(transactionId: string, author: string, stepId: string) {
  return { owner: 'pm-memory-forward-transaction:1', transactionId, author, stepId };
}
/** Validate package recovery authority before any journal publication or abandonment. */
export function assertPortableTransactionOwner(journal: WorkspaceTransactionJournal, transactionId: string, author: string, stepId: string): void {
  if (journal.author !== author || journal.stepIds.length !== 1 || journal.stepIds[0] !== stepId || !isDeepStrictEqual(journal.recoveryData, portableRecoveryData(transactionId, author, stepId))) throw new MemoryError('foreign_intent', 'Foreign transaction retained', 'Let the transaction owner reconcile its original plan before retrying');
}
/** Retire marked package coordinators; legacy unmarked receipts retain their recovery authority. */
export async function retireOwnedTransaction(store: Store, transactionId: string, author: string, stepId: string): Promise<void> {
  const journal = await readWorkspaceTransaction(store.workspace, transactionId);
  if (journal === undefined || journal.recoveryData === undefined) return;
  assertPortableTransactionOwner(journal, transactionId, author, stepId);
  if (journal.status === 'committed' || journal.status === 'abandoned') return;
  await abandonWorkspaceTransaction({ pmRoot: store.workspace, transactionId, author, reason: 'Retire interrupted portable step; retain all completed forward item writes', resolveSteps: current => {
    assertPortableTransactionOwner(current, transactionId, author, stepId);
    return [{ id: stepId, inspect: async () => ({ state: 'pending' }), apply: retainForwardWrites, compensate: retainForwardWrites }];
  } });
}
/** Every adapter retires old plans before independently planning the current input. */
export async function recoverInput(store: Store, _input: string, options: PortableImportOptions): Promise<PortableImportResult | undefined> {
  try { return await pendingImport(store, options.onStep, options.onTransition) === 'foreign' ? foreignIntentResult() : undefined; } catch (error) { if (error instanceof MemoryError && error.code === 'foreign_intent') return foreignIntentResult(); return planError(error); }
}
/** Persist forward progress only while this lease still owns the exact runtime slot. */
export async function savePlan(store: Store, plan: ImportPlan, publicationOnly = false): Promise<void> {
  // Forward recovery settles just the current publication and attempt, then
  // replans from native state. Keep the existing wire format for older readers.
  const { author, input, transactionId, forwardOnly, publication } = plan;
  const payload = JSON.stringify(publicationOnly
    ? { author, input, transactionId, forwardOnly, publication, members: [], expected: [], mutations: [] }
    : plan);
  await store.fence(async () => {
    const known = intentTokens.get(plan);
    const current = await readIntent(store, false, known);
    if (current === 'foreign' || current !== undefined && current.payload !== known?.payload) throw new MemoryError('foreign_intent', 'Foreign pending import retained', 'Retry after its owner finishes; no foreign record was removed');
    const wire = JSON.stringify({ owner: 'pm-memory-policy-plan:1', payload, checksum: digest(payload) });
    await writeFileAtomic(intentPath(store), wire); intentTokens.set(plan, { payload, wire });
  });
}
/** Preview the same native operations without committing source items. */
export async function previewImport(store: Store, plan: ImportPlan, onStep?: PortableImportOptions['onStep']): Promise<void> {
  if (plan.mutations.some(row => row.op === 'create')) plan.nodes = prepareImportNodes(plan);
  const mutations = [...plan.mutations.filter(row => row.op === 'create'), ...plan.mutations.filter(row => row.op === 'update')].map(row => { const mutation = { ...row }; if (mutation.op === 'update') delete mutation.match; return mutation; });
  try { await previewOwnedItems(store, plan, mutations, onStep); } catch (error) { return planError(error); }
}
/** Validate the immutable read-set shape before schema registration and SDK preview. */
export async function validateImportPlan(store: Store, plan: ImportPlan, _onStep?: PortableImportOptions['onStep']): Promise<void> {
  if (!plan.expected.every(target => target.origin === undefined || validOrigin(target.origin)) || plan.mutations.some(row => !plan.expected.some(target => target.id === row.id))) throw new MemoryError('history', 'Incomplete portable import read set', 'Export the current inventory and retry');
  const tracker = await readTrackerOrigin(store);
  for (const target of plan.expected) if (target.document !== null) {
    const entries = await readHistoryEntries(getHistoryPath(store.workspace, target.id), target.id);
    const born = entries.length === 0 ? undefined : creator(target.id, entries[0], tracker);
    if (born === undefined || target.origin !== undefined && !creatorMatchesOrigin(born, target.origin)) throw new MemoryError('conflict', 'Native creation lineage does not match the planned origin', 'Retain the native item and restore its verified origin history before retrying');
  }
}
/** Count only actual forward writes and currently admitted no-op items, including partial success. */
function forwardResult(plan: ImportPlan): PortableImportResult {
  if (plan.outcomes === undefined) return plan.result;
  const result = { ...plan.result, imported: 0, updated: 0, unchanged: 0 };
  const applied = new Set(plan.applied); const skipped = new Set(result.skipped.flatMap(row => row.conflict === undefined ? [] : [row.conflict.item]));
  for (const [id, outcome] of Object.entries(plan.outcomes)) if (outcome === 'unchanged' ? !skipped.has(id) : applied.has(id)) result[outcome]++;
  return result;
}
/** SDK compensation records recovery without reversing successful native writes. */
export async function retainForwardWrites(): Promise<undefined> { return undefined; }
/** Apply item steps once, retaining partial success and never issuing inverse mutations. */
export async function applyImport(store: Store, plan: ImportPlan, options: PortableImportOptions): Promise<PortableImportResult> {
  try {
    plan.forwardOnly = 1;
    await mkdir(join(store.workspace, 'runtime'), { recursive: true });
    if (plan.nodes === undefined && plan.mutations.some(row => row.op === 'create')) { plan.nodes = prepareImportNodes(plan); await captureBirths(store, plan); sealBirths(plan); }
    await savePlan(store, plan); await options.onStep?.('intent');
    await commitWorkspaceTransaction({ pmRoot: store.workspace, author: plan.author, transactionId: plan.transactionId, recoveryData: portableRecoveryData(plan.transactionId, plan.author, 'attempt'), steps: [{ id: 'attempt', inspect: async () => ({ state: 'pending' }), apply: async () => ({ input: plan.input }), compensate: retainForwardWrites }] });
    if (plan.nodes !== undefined) {
      await commitPortableBatch(store, plan, `${plan.transactionId}-nodes`, 'nodes', plan.nodes, options);
      const failed = new Set(plan.result.skipped.flatMap(row => row.conflict === undefined ? [] : [row.conflict.item]));
      const created = plan.mutations.filter(row => row.op === 'create' && !failed.has(row.id));
      const fresh = await expectedTargets(store, created.map(row => plan.expected.find(target => target.id === row.id)!));
      plan.expected = plan.expected.map(row => fresh.find(target => target.id === row.id) ?? row);
      plan.mutations = plan.mutations.flatMap(row => {
        if (row.op !== 'create') return [row];
        if (failed.has(row.id)) return [];
        return importNodeLinkMutation(plan.ownership!.find(target => target.id === row.id)!);
      });
      await savePlan(store, plan); await options.onStep?.('nodes');
    }
    await commitPortableBatch(store, plan, plan.transactionId, 'data', plan.mutations, options);
    // Every receipt is committed, so a finished import leaves no open proposal.
    await savePlan(store, plan, true);
    await options.onStep?.('readback'); await options.onStep?.('published');
    plan.result = forwardResult(plan);
    if (!await removeIntent(store, plan)) for (const skip of foreignIntentResult().skipped) plan.result.skipped.push(skip);
    return plan.result;
  } catch (error) { if (error instanceof MemoryError && error.code === 'foreign_intent') return { ...forwardResult(plan), skipped: [...plan.result.skipped, ...foreignIntentResult().skipped] }; return planError(error); }
}
