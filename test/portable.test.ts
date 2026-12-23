import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, readdir, readFile, writeFile, rm, chmod, cp } from 'node:fs/promises';
import { join } from 'node:path';
import { WorkspaceTransactionInterruptedError, getHistoryPath, readHistoryEntries } from '@unbrained/pm-cli/sdk';
import { remember, renew, get, guidanceState, exportDir, importDir, parsePolicy, POLICY_MANIFEST, MemoryError } from '../index.ts';
import type { PortablePolicyManifest, PortableGuidance } from '../index.ts';
import { TRACKER_ORIGIN_FILE } from '../src/portable-origin.ts';
import { policyRecord, policyBody, importPolicy } from '../src/portable.ts';
import { tracker, clonedTracker, snapshot, installExtension, gitlessCli } from './helpers.ts';

const from = '2026-10-01T00:00:00.000Z';
const until = '2026-11-01T00:00:00.000Z';

/** Select portable refusal codes without exposing source data, excluding unrelated error categories. */
const refused = (error: unknown, codes: readonly string[] = ['format', 'validity', 'path', 'conflict', 'schema', 'privacy']) => error instanceof MemoryError && codes.includes(error.code) && error.remedy.length > 0;
/** Read the editable versioned manifest. */
async function manifest(path: string): Promise<PortablePolicyManifest> { return JSON.parse(await readFile(join(path, POLICY_MANIFEST), 'utf8')); }
/** Persist a harness-side manifest edit. */
async function save(path: string, value: unknown): Promise<void> { await writeFile(join(path, POLICY_MANIFEST), JSON.stringify(value)); }
/** Create a real bounded source and its portable directory. */
async function fixture(t: Parameters<typeof tracker>[0], to: 'agents-md' | 'claude-code' = 'agents-md', evidence: readonly [string, string] = ['Public review alpha', 'Public review beta']) {
  const source = await tracker(t);
  await remember('Run the public checks', { ...source.options, slug: 'policy', kind: 'project', pin: true, tags: ['public'], why: 'Reproducibility', how: 'Check before delivery' });
  await renew('policy', { ...source.options, from, until, evidence: evidence[0] });
  await renew('policy', { ...source.options, from, until, evidence: evidence[1] });
  const path = join(source.root, 'portable'); await exportDir(path, { ...source.options, to });
  return { ...source, path, to };
}

/** Create two independent policy rows for batch boundary tests. */
async function twoPolicies(t: Parameters<typeof tracker>[0]) {
  const source = await fixture(t);
  await remember('Second policy', { ...source.options, slug: 'second', kind: 'project', pin: true, forceNew: true });
  await renew('second', { ...source.options, from, until, evidence: 'Second independently created origin' });
  await rm(source.path, { recursive: true }); await exportDir(source.path, { ...source.options, to: 'agents-md' });
  const valid = await manifest(source.path); const row = valid.guidance.find(row => row.slug === 'second')!;
  return { source, valid, row };
}
/** Require the recovered policy to retain the exact ordered evidence of both fixture renewals. */
async function assertRecovered(target: Awaited<ReturnType<typeof tracker>>) {
  assert.equal((await target.store.read()).length, 1);
  const item = await get('policy', target.options);
  assert.equal(item.validity!.revision, 2);
  assert.equal(item.validity!.evidence, 'Public review beta');
  assert.deepEqual((await policyRecord(target.store, item)).renewals.map(row => row.evidence), ['Public review alpha', 'Public review beta']);
}
/** Interrupt a selected public boundary once. */
function crashAt(boundary: string) {
  return (step: string) => { if (preparationBoundary(step) === boundary) throw new WorkspaceTransactionInterruptedError(); };
}
/** Target ids are allocated per attempt; match the operation across independent test trackers. */
function preparationBoundary(step: string): string { return step.replace(/^(preview-(?:located|item|history)):.*$/, '$1:<target>'); }

test('property: import(export(x)) == x for random guidance sets and both harnesses', async t => {
  let seed = 1363;
  /** Deterministic generator retains a reproducible failing seed. */
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
  for (const to of ['agents-md', 'claude-code'] as const) {
    const source = await tracker(t);
    for (let index = 0; index < 12; index++) {
      const key = `policy-${index}`; const pinned = index % 3 !== 0;
      const start = Date.parse(from) + random() % 100000000;
      const randomFrom = new Date(start).toISOString(); const randomUntil = new Date(start + 1 + random() % 100000000).toISOString();
      await remember(`Guidance ${random()}\nUnicode policy Ω ${random()}`, { ...source.options, slug: key, kind: ['user', 'feedback', 'project', 'reference'][random() % 4] as 'project', tags: [`topic-${random() % 4}`], pin: pinned, forceNew: true });
      if (pinned) for (let rev = 0, count = 1 + random() % 3; rev < count; rev++) await renew(key, { ...source.options, from: randomFrom, until: randomUntil, evidence: `Review ${random()}` });
    }
    const path = join(source.root, 'export'); await exportDir(path, { ...source.options, to });
    const before = await manifest(path);
    const target = await tracker(t);
    assert.equal((await importDir(path, { ...target.options, from: to })).imported, 12);
    const actual = await Promise.all((await target.store.read()).map(item => policyRecord(target.store, item)));
    const nativeIds = new Map((await target.client.listAllComplete()).items.map(item => [String(item.memory_slug), item.id]));
    for (const row of actual) {
      assert.equal(row.baseline!.id, nativeIds.get(row.slug));
      assert.match(row.baseline!.documentGeneration!, /^[a-f0-9]{64}$/);
      assert.notEqual(row.baseline!.documentGeneration, before.guidance.find(prior => prior.slug === row.slug)!.baseline!.documentGeneration, 'A fresh tracker has its own immutable artifact history');
    }
    // Native ids and artifact history generations are tracker-local receipts; semantic guidance is portable.
    const semantic = (rows: PortableGuidance[]) => rows.map(row => ({ ...row, baseline: { ...row.baseline, id: '<native identity>', documentGeneration: '<native artifact history>' } })).sort((a, b) => a.slug.localeCompare(b.slug));
    assert.deepEqual(semantic(actual), semantic(before.guidance));
    for (const item of await source.store.read()) assert.equal((await get(item.slug, target.options)).body, item.body);
    const saved = await snapshot(target.workspace);
    assert.equal((await importDir(path, { ...target.options, from: to })).unchanged, 12);
    assert.deepEqual(await snapshot(target.workspace), saved);
    const again = join(target.root, 'again'); await exportDir(again, { ...target.options, to });
    assert.deepEqual(semantic((await manifest(again)).guidance), semantic(before.guidance));
    // A later native renewal appends to imported ancestry instead of replacing it.
    const key = before.guidance.find(row => row.validity !== null)!.slug;
    await renew(key, { ...target.options, from, until, evidence: 'New native review' });
    const native = await policyRecord(target.store, await get(key, target.options));
    assert.equal(native.renewals.length, before.guidance.find(row => row.slug === key)!.renewals.length + 1);
  }
});

test('harness body edits retain bounds, evidence and needs-renewal state across fresh and original trackers', async t => {
  for (const to of ['agents-md', 'claude-code'] as const) {
    const source = await fixture(t, to);
    const initial = (await manifest(source.path)).guidance[0];
    await writeFile(join(source.path, initial.path), policyBody(initial, 'Run revised public checks'));
    const target = await tracker(t);
    await importDir(source.path, { ...target.options, from: to });
    assert.deepEqual((await get('policy', target.options)).validity, initial.validity);
    assert.equal(guidanceState(await get('policy', target.options), Date.parse(from)), 'needs-renewal');
    await importDir(source.path, { ...source.options, from: to });
    assert.equal((await get('policy', source.options)).body, 'Run revised public checks');
    assert.equal(guidanceState(await get('policy', source.options), Date.parse(from)), 'needs-renewal');
    const out = join(target.root, 'out'); await exportDir(out, { ...target.options, to });
    assert.deepEqual((await manifest(out)).guidance[0].renewals, initial.renewals);
  }
});

test('every malformed or expanded policy field refuses the whole batch before any durable writes', async t => {
  const source = await fixture(t);
  const valid = await manifest(source.path);
  const target = await tracker(t); const before = await snapshot(target.workspace);
  const changes: ((value: PortablePolicyManifest) => void)[] = [
    value => { value.version = 2 as 1; },
    value => { value.format = 'future' as 'pm-memory-policy'; },
    value => { value.harness = 'cursor' as 'agents-md'; },
    value => { value.guidance.push(value.guidance[0]); },
    value => { value.guidance[0].path = '../escape.md'; },
    value => { value.guidance[0].pinned = 'true' as unknown as boolean; },
    value => { value.guidance[0].tags = [1] as unknown as string[]; },
    value => { value.guidance[0].title = 3 as unknown as string; },
    value => { value.guidance[0].snapshotHash = 'invalid'; },
    value => { value.guidance[0].updated = 'invalid'; },
    value => { value.guidance[0].pinned = false; },
    value => { value.guidance[0].validity = null; },
    value => { value.guidance[0].validity = null; value.guidance[0].renewals = []; },
    value => { value.guidance[0].validity!.until = '2027-01-01T00:00:00.000Z'; value.guidance[0].renewals.at(-1)!.until = '2027-01-01T00:00:00.000Z'; },
    value => { value.guidance[0].renewals = []; },
    value => { value.guidance[0].renewals.pop(); },
    value => { value.guidance[0].renewals.reverse(); },
    value => { value.guidance[0].renewals[1].recordedAt = '2020-01-01T00:00:00.000Z'; },
    value => { value.guidance[0].validity!.from = '2026-09-01T00:00:00.000Z'; },
    value => { value.guidance[0].validity!.until = '2027-01-01T00:00:00.000Z'; },
    value => { value.guidance[0].validity!.evidence = 'Replaced evidence'; },
    value => { value.guidance[0].validity!.contentHash = 'b'.repeat(64); },
    value => { value.guidance[0].validity!.recordedAt = from; },
    value => { value.guidance[0].validity!.revision++; },
  ];
  for (const change of changes) { const value = structuredClone(valid); change(value); await save(source.path, value); await assert.rejects(importDir(source.path, { ...target.options, from: 'agents-md' }), refused); assert.deepEqual(await snapshot(target.workspace), before); }
  const window = valid.guidance[0].validity!;
  for (const patch of [{ from: 'invalid' }, { until: from }, { evidence: '' }, { contentHash: 'wrong' }, { revision: 0 }, { revision: 1.5 }, { recordedAt: '2026-02-30T00:00:00.000Z' }, { extra: 'unsupported' }]) {
    const value = structuredClone(valid); value.guidance[0].validity = { ...window, ...patch }; await save(source.path, value);
    await assert.rejects(importDir(source.path, { ...target.options, from: 'agents-md' }), refused);
  }
  for (const value of [null, [], {}, { ...valid, extra: true }, { ...valid, guidance: null }, { ...valid, guidance: [null] }]) assert.throws(() => parsePolicy(value), refused);
  await save(source.path, valid);
  await assert.rejects(importDir(source.path, { ...target.options, from: 'claude-code' }), refused);
  await writeFile(join(source.path, valid.guidance[0].path), 'Removed policy marker');
  await assert.rejects(importDir(source.path, { ...target.options, from: 'agents-md' }), refused);
  await rm(join(source.path, valid.guidance[0].path));
  await assert.rejects(importDir(source.path, { ...target.options, from: 'agents-md' }), refused);
  await writeFile(join(source.path, valid.guidance[0].path), Buffer.from([255]));
  await assert.rejects(importDir(source.path, { ...target.options, from: 'agents-md' }), refused);
  await writeFile(join(source.path, POLICY_MANIFEST), '{');
  await assert.rejects(importDir(source.path, { ...target.options, from: 'agents-md' }), refused);
  assert.deepEqual(await snapshot(target.workspace), before);
});

test('SDK transaction crashes at every transition resume without duplicate items or lost renewal evidence', async t => {
  const { source, valid } = await twoPolicies(t);
  const probe = await tracker(t); const boundaries: string[] = [];
  await importDir(source.path, { ...probe.options, from: 'agents-md', onTransition: event => { boundaries.push(`${event.transition}:${event.stepId ?? ''}`); } });
  assert.equal(boundaries.length, 10); // Two independent SDK item publications, five transitions each.
  for (let index = 0; index < boundaries.length; index++) {
    const target = await tracker(t); let step = 0;
    await assert.rejects(importDir(source.path, { ...target.options, from: 'agents-md', onTransition: () => { if (step++ === index) throw new WorkspaceTransactionInterruptedError(); } }), WorkspaceTransactionInterruptedError);
    await importDir(source.path, { ...target.options, from: 'agents-md' });
    const rows = await target.store.read(); assert.equal(rows.length, 2);
    for (const item of rows) assert.deepEqual((await policyRecord(target.store, item)).renewals, valid.guidance.find(row => row.slug === item.slug)!.renewals);
    const saved = await snapshot(target.workspace);
    assert.equal((await importDir(source.path, { ...target.options, from: 'agents-md' })).unchanged, 2);
    assert.deepEqual(await snapshot(target.workspace), saved);
  }
});

test('competing imports injected at every transaction boundary share one non-git tracker and report peer success', async t => {
  const source = await fixture(t);
  const probe = await tracker(t); let total = 0; await importDir(source.path, { ...probe.options, from: 'agents-md', onTransition: () => { total++; } });
  assert.equal(total, 5);
  for (let boundary = 0; boundary < total; boundary++) {
    const target = await tracker(t); let step = 0; let peer: ReturnType<typeof importDir> | undefined;
    const first = await importDir(source.path, { ...target.options, from: 'agents-md', onTransition: () => { if (step++ === boundary) peer = importDir(source.path, { ...target.options, author: 'peer', from: 'agents-md' }); } });
    assert.equal(first.imported, 1); assert.ok(peer);
    assert.equal((await peer).unchanged, 1); await assertRecovered(target);
  }
});

test('native policy changes and manifest loss cannot silently remove or replace bounded evidence', async t => {
  const source = await fixture(t); const valid = await manifest(source.path);
  await renew('policy', { ...source.options, from, until, evidence: 'Competing native review' });
  await assert.rejects(importDir(source.path, { ...source.options, from: 'agents-md' }), refused);
  const bare = join(source.root, 'policy.md'); await writeFile(bare, 'Unbounded replacement');
  await assert.rejects(importDir(bare, { ...source.options, from: 'agents-md' }), refused);
  const target = await tracker(t); await importDir(source.path, { ...target.options, from: 'agents-md' });
  const policy = await get('policy', target.options);
  await target.store.client.update(policy.id, { body: 'Independently edited native content' });
  await writeFile(join(source.path, valid.guidance[0].path), policyBody(valid.guidance[0], 'Harness revision'));
  const result = await importDir(source.path, { ...target.options, from: 'agents-md' });
  assert.ok('skipped' in result); assert.equal(result.skipped.length, 1); assert.match(result.skipped[0].reason, /Independently/);
  assert.equal((await get('policy', target.options)).body, 'Independently edited native content');
});

test('foreign adjacent files are skipped and CLI imports render compact TOON and JSON without git', async t => {
  const source = await fixture(t); await writeFile(join(source.path, 'foreign.md'), 'Foreign note');
  const target = await tracker(t); await installExtension(target.workspace);
  const cli = gitlessCli(target.root, target.workspace);
  for (const format of [[], ['--json']]) {
    const result = cli(['import', source.path, '--from', 'agents-md', ...format]);
    assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /Foreign file absent/); assert.ok(result.stdout.length < 600);
  }
  const imported = await get('policy', target.options);
  assert.ok((await readHistoryEntries(getHistoryPath(target.workspace, imported.id), imported.id)).every(entry => entry.author === 'memory-test'));
  const out = join(target.root, 'out'); const exported = cli(['export', out, '--to', 'claude-code', '--json']);
  assert.equal(exported.status, 0, exported.stderr); assert.equal(JSON.parse(exported.stdout).exported, 3);
  const row = (await manifest(out)).guidance[0]; row.validity = null; const broken = await manifest(out); broken.guidance = [row]; await save(out, broken);
  const refused = cli(['import', out, '--from', 'claude-code']); assert.equal(refused.status, 2); assert.match(refused.stderr, /memory validity.*Remedy:/);
});

test('preparation crashes at every schema and preview boundary converge on rerun', async t => {
  const source = await fixture(t); const template = await tracker(t);
  const probe = await clonedTracker(t, template);
  const cases: { boundary: string; prefix: typeof template }[] = [];
  const prefixes = [template];
  // Save the real schema prefix before each selected write. The next case
  // still performs that write itself and publishes its own tracker origin.
  await importDir(source.path, { ...probe.options, from: 'agents-md', onStep: async step => {
    cases.push({ boundary: preparationBoundary(step), prefix: prefixes.at(-1)! });
    if (step === 'schema-type' || step.startsWith('schema-field:')) prefixes.push(await clonedTracker(t, probe));
  } });
  assert.ok(cases.length > 20);
  for (const { boundary, prefix: before } of cases) {
    const target = await clonedTracker(t, before);
    await assert.rejects(importDir(source.path, { ...target.options, from: 'agents-md', onStep: crashAt(boundary) }), WorkspaceTransactionInterruptedError);
    await importDir(source.path, { ...target.options, from: 'agents-md' });
    await assertRecovered(target);
  }
  t.diagnostic('PREPARATION_CRASHES boundaries=' + cases.length + ' cases=' + cases.length);
});

test('export crashes and competing exporters at every file-publication boundary converge without overwrites', async t => {
  const source = await fixture(t); const boundaries: string[] = [];
  await exportDir(join(source.root, 'probe'), { ...source.options, to: 'agents-md', onStep: step => { boundaries.push(step); } });
  assert.equal(boundaries.length, 6);
  for (const [index, boundary] of boundaries.entries()) {
    const out = join(source.root, `crash-${index}`);
    await assert.rejects(exportDir(out, { ...source.options, to: 'agents-md', onStep: crashAt(boundary) }), WorkspaceTransactionInterruptedError);
    await exportDir(out, { ...source.options, to: 'agents-md' });
    assert.deepEqual(await manifest(out), await manifest(source.path));
    const peerOut = join(source.root, `peer-${index}`); let peer: ReturnType<typeof exportDir> | undefined;
    await exportDir(peerOut, { ...source.options, to: 'agents-md', onStep: step => { if (step === boundary) peer = exportDir(peerOut, { ...source.options, author: 'peer', to: 'agents-md' }); } });
    assert.ok(peer); assert.equal((await peer).exported, 3);
  }
});

test('missing manifests and foreign native records are refused or skipped with explicit reasons', async t => {
  const source = await fixture(t); const target = await tracker(t);
  await assert.rejects(importDir(join(source.path, 'memories/policy.md'), { ...target.options, from: 'agents-md' }), refused);
  const unrelated = await remember('Foreign authored content', { ...target.options, kind: 'reference', slug: 'policy' });
  const before = await snapshot(target.workspace);
  await assert.rejects(importDir(source.path, { ...target.options, from: 'agents-md' }), error => error instanceof MemoryError && error.code === 'origin_missing');
  assert.deepEqual(await snapshot(target.workspace), before);
  await target.store.fields(unrelated.id, { source: 'foreign:tool' });
  const result = await importDir(source.path, { ...target.options, from: 'agents-md' });
  assert.ok('skipped' in result); assert.match(result.skipped[0].reason, /Foreign record has no package-owned source/);
  assert.equal((await get('policy', target.options)).body, 'Foreign authored content');
  await target.store.fields(unrelated.id, { source: 'native:item' });
  assert.deepEqual(await importPolicy([{ path: POLICY_MANIFEST, bytes: Buffer.from(JSON.stringify({ version: 1, format: 'pm-memory-policy', harness: 'agents-md', guidance: [] })) }], { ...target.options, from: 'agents-md' }), { imported: 0, updated: 0, unchanged: 0, unresolved_links: 0, skipped: [] });
});

test('updates recover forward at every SDK item boundary with no duplicate or lost evidence', async t => {
  const { source, valid } = await twoPolicies(t);
  const target = await tracker(t); await importDir(source.path, { ...target.options, from: 'agents-md' });
  for (let boundary = 0; boundary < 10; boundary++) {
    const expected = `Policy harness edit ${boundary}`;
    for (const row of valid.guidance) await writeFile(join(source.path, row.path), policyBody(row, expected));
    let step = 0;
    await assert.rejects(importDir(source.path, { ...target.options, from: 'agents-md', onTransition: () => { if (step++ === boundary) throw new WorkspaceTransactionInterruptedError(); } }), WorkspaceTransactionInterruptedError);
    await importDir(source.path, { ...target.options, from: 'agents-md' });
    assert.equal((await target.store.read()).length, 2);
    for (const row of valid.guidance) assert.equal((await get(row.slug, target.options)).body, expected);
  }
  const before = await get('policy', target.options); const history = await readHistoryEntries(getHistoryPath(target.workspace, before.id), before.id);
  for (const row of valid.guidance) await writeFile(join(source.path, row.path), policyBody(row, 'Retained forward edit'));
  await assert.rejects(importDir(source.path, { ...target.options, from: 'agents-md', onTransition: event => { if (event.transition === 'step_recorded') throw new Error('Ordinary publication failure'); } }), error => error instanceof MemoryError && error.code === 'transaction');
  assert.equal((await get('policy', target.options)).body, 'Retained forward edit');
  assert.deepEqual((await readHistoryEntries(getHistoryPath(target.workspace, before.id), before.id)).slice(0, history.length), history);
  await importDir(source.path, { ...target.options, from: 'agents-md' });
  assert.equal((await get('policy', target.options)).body, 'Retained forward edit');
});

test('independent trackers recognize identical export peer success and refuse differing peer publication', async t => {
  const source = await fixture(t); const peer = await tracker(t);
  // An independently copied tracker has the same native identity/ownership baseline.
  await cp(source.workspace, peer.workspace, { recursive: true, filter: path => !['runtime', 'locks', 'search', 'transactions', 'checkpoints'].includes(path.slice(source.workspace.length + 1).split('/')[0]) });
  for (const different of [false, true]) {
    const out = join(source.root, `independent-${different}`);
    if (different) await remember('Peer changed the semantic instruction', { ...peer.options, kind: 'project', update: 'policy' });
    const publish = exportDir(out, { ...source.options, to: 'agents-md', onStep: async step => { if (step === 'permissions') await exportDir(out, { ...peer.options, to: 'agents-md' }); } });
    if (different) await assert.rejects(publish, /peer published different/); else assert.equal((await publish).exported, 3);
    assert.deepEqual((await manifest(out)).guidance[0].validity, (await manifest(source.path)).guidance[0].validity);
  }
});

test('an incomplete export peer is a typed conflict and its output remains untouched', async t => {
  const source = await fixture(t); const out = join(source.root, 'incomplete-peer');
  await assert.rejects(exportDir(out, { ...source.options, to: 'agents-md', onStep: async step => {
    if (step === 'permissions') { await mkdir(out); await writeFile(join(out, 'peer-note.md'), 'Incomplete peer output'); }
  } }), error => error instanceof MemoryError && error.code === 'conflict' && /incomplete/.test(error.message));
  assert.deepEqual(await readdir(out), ['peer-note.md']);
  assert.equal(await readFile(join(out, 'peer-note.md'), 'utf8'), 'Incomplete peer output');
});

test('the last invalid row prevents every earlier row from being written', async t => {
  const { source, valid } = await twoPolicies(t); const target = await tracker(t);
  const before = await snapshot(target.workspace);
  valid.guidance[1].validity!.evidence = ''; await save(source.path, valid);
  await assert.rejects(importDir(source.path, { ...target.options, from: 'agents-md' }), refused);
  assert.deepEqual(await snapshot(target.workspace), before);
});

test('foreign reserved identities are skipped and native provenance edits remain untouched', async t => {
  const source = await fixture(t); const target = await tracker(t);
  let id = '';
  for (const portableMarker of [false, true]) {
  const result = await importDir(source.path, { ...target.options, from: 'agents-md', onStep: async step => {
    if (step !== 'intent') return;
    const plan = JSON.parse(JSON.parse(await readFile(join(target.workspace, 'runtime/memory-policy-import.json'), 'utf8')).payload) as { mutations: { id: string }[] };
    id = plan.mutations[0].id;
    await target.client.run('create', { options: { title: 'Foreign reserved identity', id, ...(portableMarker ? { memorySource: 'portable:policy-v1', memoryOriginal: 'foreign' } : {}) } });
  } });
  assert.ok('skipped' in result); assert.equal(result.skipped[0].conflict?.code, 'import_conflict'); assert.ok(result.skipped[0].conflict?.fields.includes('id'));
  assert.equal((await target.client.get(id)).item.title, 'Foreign reserved identity');
  }
  const imported = await tracker(t); await importDir(source.path, { ...imported.options, from: 'agents-md' });
  for (const original of ['{', 'null', '[]', '[{},3]', '[{},"body"]']) {
    await imported.store.fields((await get('policy', imported.options)).id, { original: Buffer.from(original).toString('base64') });
    const before = (await imported.client.listAllComplete({ includeBody: true })).items;
    const receipt = await importDir(source.path, { ...imported.options, from: 'agents-md' });
    assert.equal(receipt.unchanged, 1);
    assert.deepEqual((await imported.client.listAllComplete({ includeBody: true })).items, before);
  }
});

test('conflicting historical evidence refuses export and unrelated removed metadata stays outside policy ancestry', async t => {
  const source = await fixture(t); const item = await get('policy', source.options);
  await source.store.client.update(item.id, { removeTags: ['public'] });
  assert.equal((await policyRecord(source.store, await get('policy', source.options))).renewals.length, 2);
  await source.store.fields(item.id, { validity: JSON.stringify({ ...item.validity, evidence: 'Conflicting same revision' }) });
  await assert.rejects(exportDir(join(source.root, 'invalid'), { ...source.options, to: 'agents-md' }), refused);
});

test('preparation boundaries serialize a competing import and retain its completed work', async t => {
  const source = await fixture(t); const probe = await tracker(t); const steps: string[] = [];
  await importDir(source.path, { ...probe.options, from: 'agents-md', onStep: step => { steps.push(preparationBoundary(step)); } });
  // Reuse an empty registered schema; every boundary still fires on each independent tracker.
  const template = await tracker(t); await template.store.register();
  // No item uses this empty template namespace; each clone must exercise origin publication too.
  await rm(join(template.workspace, TRACKER_ORIGIN_FILE));
  // Contention is an immediate typed result, independent of runner speed or the 30s production ceiling.
  const previousWait = process.env.PM_LOCK_WAIT_MS; process.env.PM_LOCK_WAIT_MS = '0';
  t.after(() => { if (previousWait === undefined) delete process.env.PM_LOCK_WAIT_MS; else process.env.PM_LOCK_WAIT_MS = previousWait; });
  for (const boundary of new Set(steps)) {
    const target = await clonedTracker(t, template);
    const reached = Promise.withResolvers<void>(); const resume = Promise.withResolvers<void>();
    let paused = false;
    const first = importDir(source.path, { ...target.options, from: 'agents-md', onStep: async step => {
      if (!paused && preparationBoundary(step) === boundary) { paused = true; reached.resolve(); await resume.promise; }
    } });
    // A failure before the selected boundary is still awaited, never left as an unhandled rejection.
    void first.catch(() => undefined);
    let peer: ReturnType<typeof importDir> | undefined;
    try {
      const state = await Promise.race([reached.promise.then(() => 'paused'), first.then(() => 'finished', () => 'failed')]);
      assert.equal(state, 'paused', `First import must reach ${boundary}`);
      peer = importDir(source.path, { ...target.options, author: 'peer', from: 'agents-md' });
      // Attach both outcomes in the same turn while the first import remains blocked on the barrier.
      const attempt = await peer.then(result => ({ result, error: undefined }), (error: unknown) => ({ result: undefined, error }));
      if (boundary === 'validated') assert.ok(attempt.result, 'Validation precedes the writer lease, so the peer finishes first');
      else assert.ok(attempt.error instanceof MemoryError && attempt.error.code === 'conflict', `Writer must serialize ${boundary}`);
      resume.resolve();
      const firstResult = await first;
      const second = attempt.result ?? await importDir(source.path, { ...target.options, author: 'peer', from: 'agents-md' });
      assert.equal(firstResult.imported + second.imported, 1);
      await assertRecovered(target);
    } finally {
      resume.resolve();
      await Promise.allSettled(peer === undefined ? [first] : [first, peer]);
    }
  }
});

test('recovery assertions reject swapped or dropped distinct renewal evidence', async t => {
  await assertRecovered(await fixture(t));
  for (const [name, evidence] of [
    ['swapped', ['Public review beta', 'Public review alpha']],
    ['dropped alpha', ['Public review beta', 'Public review beta']],
  ] as const) await t.test(name, async child => {
    const source = await fixture(child, 'agents-md', evidence);
    const item = await get('policy', source.options);
    assert.equal(item.validity!.revision, 2, 'Counterexamples retain the revision checked by the old assertion');
    assert.equal((await policyRecord(source.store, item)).renewals.length, 2);
    await assert.rejects(assertRecovered(source), assert.AssertionError);
  });
});

test('malformed foreign Knowledge metadata cannot abort or be adopted by a portable import', async t => {
  const source = await fixture(t); const target = await tracker(t); await target.store.register();
  for (const key of ['policy', 'unrelated']) await target.client.run('create', { options: { title: 'Foreign context', type: 'Knowledge', memorySlug: key, memorySource: 'foreign-tool', memoryKind: 'unsupported' } });
  await target.client.create({ title: 'Unrelated Knowledge without memory metadata', type: 'Knowledge' });
  const receipt = await importDir(source.path, { ...target.options, from: 'agents-md' });
  assert.ok('skipped' in receipt); assert.equal(receipt.skipped.length, 2); assert.equal(receipt.imported, 0);
  assert.ok(receipt.skipped.every(row => /no package-owned source/.test(row.reason)));
  assert.equal((await target.client.listAllComplete()).items.length, 3);
});

test('publication permission failures retain the source and rerun after permissions recover', async t => {
  const source = await fixture(t); const parent = join(source.root, 'permission-case'); await mkdir(parent);
  const destination = join(parent, 'output');
  try {
    await assert.rejects(exportDir(destination, { ...source.options, to: 'agents-md', onStep: async step => { if (step === 'permissions') await chmod(parent, 0o555); } }), error => (error as NodeJS.ErrnoException).code === 'EACCES', 'The publication rename must fail on the revoked directory permission');
  } finally { await chmod(parent, 0o755); }
  await exportDir(destination, { ...source.options, to: 'agents-md' });
  assert.deepEqual(await manifest(destination), await manifest(source.path));
});
