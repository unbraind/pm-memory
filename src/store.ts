import { statusRegistry, canceledStatus } from './lifecycle.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { certifyCompleteListResult, getHistoryPath, PmClient, readHistoryEntries, readSettings, runWithActiveExtensions, verifyHistoryEntries } from '@unbrained/pm-cli/sdk';
import { isTerminalStatus } from '@unbrained/pm-cli/sdk/runtime';
import type { LockLease, PmActionName, PmClientRunArgs } from '@unbrained/pm-cli/sdk';
import type { SchemaFieldDefinition } from '@unbrained/pm-cli/sdk/authoring';
import type { Memory, MemoryOptions } from './types.ts';
import { kind, MemoryError, slug } from './core.ts';
import { readWindow } from './guidance.ts';
import { writerLock } from './writer-lock.ts';
import { ensureTrackerOrigin } from './portable-origin.ts';
import { readDocument } from './portable-source.ts';

/** Complete SDK rows shared between semantic decoding and immutable revision capture. */
type MemoryCorpus = Awaited<ReturnType<PmClient['listAllComplete']>>['items'];

/** All memory metadata uses registered SDK fields, including lossless source artifacts. */
export const MEMORY_FIELDS: SchemaFieldDefinition[] = [
  ...['slug', 'kind', 'why', 'how', 'source', 'verified_at', 'verdict', 'path', 'original', 'reason', 'changed_at', 'merge', 'validity', 'utility', 'consent', 'renewals', 'import_snapshot', 'origin', 'birth', 'document', 'policy_body'].map(name => ({ name: `memory_${name}`, type: 'string' as const, optional: true })),
  ...['pinned', 'edited', 'artifact'].map(name => ({ name: `memory_${name}`, type: 'boolean' as const, optional: true })),
  { name: 'memory_recalls', type: 'number', optional: true },
];
/** Reuse host dispatch and active schema while restoring native author precedence. */
class HostClient extends PmClient {
  /** Injected native dispatcher retains the active extension context. */
  readonly host: PmClient;
  /** Explicit invocation identity; undefined delegates to the SDK environment/settings chain. */
  readonly author: string | undefined;
  /** Bind the dispatcher without inheriting its synthetic extension fallback identity. */
  constructor(host: PmClient, author: string | undefined) { super(); this.host = host; this.author = author; }
  /** Clear the host fallback when no invocation author exists; preserve per-call overrides. */
  override run(action: PmActionName, args: PmClientRunArgs = {}): Promise<unknown> {
    return this.host.run(action, { ...args, author: args.author ?? this.author });
  }
}
/** One currently held publication fence; detached async continuations cannot retain its authority. */
interface ActiveFence { lease: LockLease; active: boolean }
// Node 22 retains every enabled AsyncLocalStorage instance until disable().
// Per-Store engines accumulate across SDK calls; disabling them at write exit
// would erase released-lease context from detached continuations. One engine
// with separate keys preserves both instance isolation and stale-writer checks.
const storeContexts = new AsyncLocalStorage<ReadonlyMap<symbol, unknown>>();
/** One isolated binding in the shared asynchronous context engine. */
class StoreContext<T> {
  /** An unforgeable key keeps unrelated Store instances and binding kinds apart. */
  readonly key = Symbol();
  /** Read only this binding, including from detached asynchronous continuations. */
  getStore(): T | undefined { return storeContexts.getStore()?.get(this.key) as T | undefined; }
  /** Extend an immutable parent scope and restore it when this invocation returns. */
  run<R>(value: T, run: () => R): R {
    const scope = new Map(storeContexts.getStore()); scope.set(this.key, value);
    return storeContexts.run(scope, run);
  }
}
/** Reuse only this async context's live fence, avoiding nested SDK-hook deadlocks. */
async function fenceLease<T>(leases: StoreContext<LockLease>, fences: StoreContext<ActiveFence>, run: () => Promise<T>): Promise<T> {
  const lease = leases.getStore(); const held = fences.getStore();
  if (lease === undefined || held?.lease === lease && held.active) return run();
  return lease.fence(async () => {
    const current = { lease, active: true };
    try { return await fences.run(current, run); } finally { current.active = false; }
  });
}
/** Fence each SDK dispatch at publication, retaining independent concurrent write contexts. */
class FencedClient extends PmClient {
  /** Underlying SDK or injected host client. */
  readonly delegate: PmClient;
  /** Current asynchronous writer generation, absent outside a write. */
  readonly leases: StoreContext<LockLease>;
  /** Shared publication scope for nested native hooks and intent writes. */
  readonly fences: StoreContext<ActiveFence>;
  /** Wrap native dispatch without replacing its schema or attribution behavior. */
  constructor(delegate: PmClient, leases: StoreContext<LockLease>, fences: StoreContext<ActiveFence>) { super(); this.delegate = delegate; this.leases = leases; this.fences = fences; }
  /** Refuse stale writers before native item or schema publication begins. */
  override run(action: PmActionName, args: PmClientRunArgs = {}): Promise<unknown> {
    return fenceLease(this.leases, this.fences, () => this.delegate.run(action, args));
  }
}
/** Tracker-bound native SDK client and cooperating package mutation boundary. */
export class Store {
  /** Per-operation ownership context also isolates simultaneous writes on one Store. */
  readonly leases = new StoreContext<LockLease>();
  /** Async-local, live-only publication scopes shared with the native dispatcher. */
  readonly fences = new StoreContext<ActiveFence>();
  /** Fenced host dispatcher, or standalone SDK client with extension recursion disabled. */
  readonly client: PmClient;
  /** Explicit initialized tracker storage directory. */
  readonly workspace: string;
  /** Attribution used for SDK lock ownership. */
  readonly author: string;
  /** Native invocation author; absence retains the SDK environment/settings precedence. */
  readonly invocationAuthor: string | undefined;
  /** Injected hosts retain their policy context during guarded verification. */
  readonly hostClient: PmClient | undefined;
  /** Bind only the explicit tracker; never discover a parent. */
  constructor(options: MemoryOptions) {
    this.workspace = options.workspace; this.author = options.author ?? 'pm-memory'; this.invocationAuthor = options.author; this.hostClient = options.client;
    const client = options.client === undefined ? new PmClient({ pmRoot: this.workspace, ...(options.author === undefined ? {} : { author: options.author }), noExtensions: true }) : new HostClient(options.client, options.author);
    this.client = new FencedClient(client, this.leases, this.fences);
  }
  /** Serialize cooperating package writers across processes; native writers may bypass this lease. */
  async write<T>(run: () => Promise<T>): Promise<T> {
    const lease = await writerLock(this.workspace, this.author);
    try { return await this.leases.run(lease, run); } finally { await lease.release(); }
  }
  /** Fence external file publication against the current writer generation. */
  async fence<T>(publish: () => Promise<T>): Promise<T> {
    return fenceLease(this.leases, this.fences, publish);
  }
  /** Register the custom Knowledge type and compatible metadata through native schema writes. */
  async register(onStep?: (step: string) => void | Promise<void>): Promise<void> {
    // Standalone registration shares one SDK activation across the native schema commands.
    // Host clients keep their existing policy context; every dispatch still uses its lease fence.
    const register = async (client: PmClient) => {
      // Everything is looked at before anything is written, so a refusal leaves no part of the schema behind.
      const settings = await readSettings(this.workspace);
      const fields = (await client.schemaListFields()).fields;
      const missing = MEMORY_FIELDS.filter(field => {
        const found = fields.find(entry => entry.key === field.name);
        if (found !== undefined && found.type !== field.type) throw new MemoryError('schema', 'Incompatible memory field definition', 'Restore the registered memory field type before retrying');
        return found === undefined;
      });
      // In one call pm looks at the stored items once, and registers all fields or none.
      if (missing.length > 0) await client.schemaAddFields(missing.map(({ name, type }) => ({ key: name, type, description: 'Typed agent memory metadata' })));
      await onStep?.('schema-fields');
      if (!settings.item_types.definitions.some(type => type.name === 'Knowledge')) await client.schemaAddType('Knowledge', { folder: 'knowledge', description: 'Durable agent knowledge', defaultStatus: (await statusRegistry(this.workspace)).open_status });
      await onStep?.('schema-type');
      await ensureTrackerOrigin(this, onStep);
    };
    if (this.hostClient === undefined) {
      const scoped = PmClient.forActiveExtensionHost({ pmRoot: this.workspace, author: this.invocationAuthor });
      await runWithActiveExtensions({ path: this.workspace, noExtensions: true }, () =>
        register(new FencedClient(scoped, this.leases, this.fences)));
    } else await register(this.client);
  }
  /** Read a certified full corpus and refuse duplicated or invalid memory identities. */
  async read(observed?: Readonly<MemoryCorpus>, only?: ReadonlySet<string>, statuses?: Awaited<ReturnType<typeof statusRegistry>>): Promise<Memory[]> {
    const items = observed ?? certifyCompleteListResult(await this.client.listAllComplete({ includeBody: true })).items;
    const result: Memory[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      if (only !== undefined && !only.has(item.id)) continue;
      if (item.type !== 'Knowledge' || item.memory_slug === undefined) continue;
      const key = slug(String(item.memory_slug));
      if (seen.has(key)) throw new MemoryError('duplicate', 'Memory slug is not unique', 'Repair duplicate slug metadata through audited pm updates');
      seen.add(key);
      const recalls = Number(item.memory_recalls ?? 0);
      if (!Number.isSafeInteger(recalls) || recalls < 0) throw new MemoryError('schema', 'Invalid memory recall counter', 'Restore a nonnegative integer counter through pm update');
      const verdict = item.memory_verdict ?? 'unknown';
      if (!['verified', 'stale', 'unknown'].includes(String(verdict))) throw new MemoryError('schema', 'Invalid memory verdict', 'Use verified, stale or unknown');
      statuses ??= await statusRegistry(this.workspace);
      /** Preserve the literal legacy status alongside registry-derived cancellation roles. */
      const canceled = canceledStatus(item.status, statuses);
      const closed = !canceled && isTerminalStatus(item.status, statuses);
      result.push({ document: readDocument(item.memory_document), policyBody: readDocument(item.memory_policy_body), ...(item.memory_consent === undefined ? {} : { consent: String(item.memory_consent) }), importSnapshot: item.memory_import_snapshot === undefined ? undefined : String(item.memory_import_snapshot), validity: readWindow(item.memory_validity), id: item.id, slug: key, title: item.title, description: item.description, reason: String(item.memory_reason ?? ''), body: String(item.body), kind: kind(item.memory_kind ?? 'reference'), why: String(item.memory_why ?? ''), how: String(item.memory_how ?? ''), pinned: item.memory_pinned === true, source: String(item.memory_source ?? 'native:item'), updated: String(item.memory_changed_at ?? item.created_at), merge: String(item.memory_merge ?? ''), recalls, verdict: verdict as Memory['verdict'], status: item.status, ...(canceled !== (item.status === 'canceled') ? { canceled } : {}), ...(closed !== (item.status === 'closed') ? { closed } : {}), tags: item.tags, path: String(item.memory_path ?? ''), original: String(item.memory_original ?? ''), edited: item.memory_edited === true, artifact: item.memory_artifact === true, relationships: item.dependencies ?? [], links: (item.dependencies ?? []).map(edge => edge.id), supersedes: (item.dependencies ?? []).filter(edge => edge.kind === 'supersedes').map(edge => edge.id) });
    }
    return result;
  }
  /** Write registered fields through the contract-typed SDK mutation surface. */
  async fields(id: string, fields: Record<string, string | number | boolean>): Promise<void> {
    await this.client.run('update', { id, options: { ...metadata(fields), message: 'Update typed memory metadata' } });
  }
  /** Append a native relationship only when it is absent. */
  async link(source: string, target: string, kind = 'related'): Promise<void> {
    const item = (await this.client.get(source, { full: true })).item;
    if (!(item.dependencies ?? []).some(edge => edge.id === target && edge.kind === kind)) await this.client.update(source, { dep: [`id=${target},kind=${kind}`], message: 'Link shared agent context' });
  }
  /** Verify append-only history before destructive lifecycle consolidation or source export. */
  async history(id: string): Promise<number> {
    const entries = await readHistoryEntries(getHistoryPath(this.workspace, id), id);
    if (entries.length === 0 || !verifyHistoryEntries(entries).ok) throw new MemoryError('history', 'Memory history is missing or invalid', 'Inspect pm health and restore a valid tracker history');
    return entries.length;
  }
}

/** Convert registered schema keys to native option names for embedded clients without active extensions. */
export function metadata(fields: Record<string, string | number | boolean>): Record<string, string | number | boolean> {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [`memory_${key}`.replace(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase()), value]));
}
