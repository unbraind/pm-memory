import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { exportDir, importDir, remember, renew } from '../index.ts';
import type { Harness } from '../src/types.ts';
import { TRACKER_ORIGIN_FILE } from '../src/portable-origin.ts';
import { clonedTracker, tracker, withoutGit } from './helpers.ts';

type Tracker = Awaited<ReturnType<typeof tracker>>;
/** The oracle reads SDK values directly, independently of exporter field fingerprints. */
async function semantics(target: Tracker) {
  const rows = (await target.client.listAllComplete({ includeBody: true })).items;
  return rows.filter(row => row.memory_artifact !== true && row.status !== 'canceled').map(row => ({
    slug: row.memory_slug, title: row.title, description: row.description, body: row.body,
    kind: row.memory_kind, why: row.memory_why, how: row.memory_how, pinned: row.memory_pinned, tags: row.tags,
    relationships: (row.dependencies ?? []).map(edge => {
      // The SDK reasserts author_source on a new write; it is a native attribution receipt.
      const { author_source: _assertion, ...semantic } = edge;
      return { ...semantic, id: rows.find(candidate => candidate.id === edge.id)?.memory_slug ?? edge.id };
    }).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  })).sort((a, b) => String(a.slug).localeCompare(String(b.slug)));
}
/** Minimal legacy fixtures omit every optional semantic field without omitting the harness index. */
async function legacy(target: Tracker, from: Harness, empty = false, linked = false) {
  const path = join(target.root, 'source'); await mkdir(path);
  if (from === 'claude-code') await writeFile(join(path, 'MEMORY.md'), '- [Alpha](alpha.md)\n- [Beta](beta.md)\n');
  await writeFile(join(path, from === 'agents-md' ? 'AGENTS.md' : 'alpha.md'), empty ? '' : `# Alpha\nPortable source${linked ? ' [[beta]]' : ''}\n`);
  if (from === 'claude-code') await writeFile(join(path, 'beta.md'), '# Beta\nSecond portable source\n');
  await importDir(path, { ...target.options, from });
  return (await target.client.listAllComplete({ includeBody: true })).items.find(row => row.memory_slug === (from === 'agents-md' ? 'agents' : 'alpha'))!;
}
/** Every tested projection must recreate the complete current portable semantics. */
async function freshRoundTrip(t: Parameters<typeof tracker>[0], source: Tracker, name: string, to: 'claude-code' | 'agents-md', existing?: Tracker) {
  const destination = existing ?? await tracker(t);
  const expected = [...await semantics(source), ...await semantics(destination)].sort((a, b) => String(a.slug).localeCompare(String(b.slug)));
  const output = join(source.root, name);
  const receipt = await exportDir(output, { ...source.options, to });
  await importDir(output, { ...destination.options, from: to });
  assert.deepEqual(await semantics(destination), expected, name);
  assert.equal(receipt.byte_preserved, 0, name);
}

test('lossless export refuses stale indexed Claude bytes after absent-field native edits', async t => {
  const source = await tracker(t); const alpha = await legacy(source, 'claude-code');
  await source.client.run('update', { id: alpha.id, options: { description: 'Native retrieval hook', memoryKind: 'feedback', memoryWhy: 'Native rationale', memoryHow: 'Native application' } });
  await freshRoundTrip(t, source, 'export', 'claude-code');
});

test('fresh tracker export law covers every portable field and legacy adapter without git', async t => {
  const template = await tracker(t);
  withoutGit(t, template.root);
  await template.store.register();
  await rm(join(template.workspace, TRACKER_ORIGIN_FILE));
  let cases = 0;
  for (const from of ['claude-code', 'agents-md', 'cursor'] as const) {
    const source = await tracker(t); const alpha = await legacy(source, from, true);
    const changes = { title: 'Native title', description: 'Native description', body: 'Native body\r\n', memoryKind: 'project', memoryWhy: 'Native reason', memoryHow: 'Native application', memoryPinned: true, tags: 'native,portable' };
    for (const [field, value] of Object.entries(changes)) {
      await source.client.run('update', { id: alpha.id, options: { [field]: value } });
      for (const to of ['claude-code', 'agents-md'] as const) {
        await freshRoundTrip(t, source, `${from}-${field}-${to}`, to, await clonedTracker(t, template));
        cases++;
      }
      const key = field.startsWith('memory') ? `memory_${field.slice(6).toLowerCase()}` : field;
      const original = field === 'tags' ? alpha.tags.join(',') : alpha[key];
      await source.client.run('update', { id: alpha.id, options: { [field]: original } });
    }
  }
  assert.equal(cases, 48);
  t.diagnostic('FRESH_EXPORT cases=' + cases);
});

test('lossless export retains native relationship additions, removals and provenance edits in a fresh tracker', async t => {
  for (const transition of ['add', 'remove', 'provenance'] as const) {
    const source = await tracker(t); const alpha = await legacy(source, 'claude-code');
    const beta = (await source.client.listAllComplete()).items.find(row => row.memory_slug === 'beta')!;
    if (transition !== 'add') {
      await writeFile(join(source.root, 'source', 'alpha.md'), '# Alpha\nPortable source [[beta]]\n');
      await importDir(join(source.root, 'source'), { ...source.options, from: 'claude-code' });
    }
    const before = await semantics(source);
    if (transition === 'provenance') await source.client.run('update', { id: alpha.id, options: { depRemove: `id=${beta.id},kind=related` } });
    await source.client.run('update', { id: alpha.id, options: transition === 'remove' ? { depRemove: `id=${beta.id},kind=related` } : { dep: `id=${beta.id},kind=${transition === 'add' ? 'supersedes' : 'related'},source_kind=native-evidence,created_at=2025-01-01T00:00:00.000Z` } });
    assert.notDeepEqual(await semantics(source), before);
    await freshRoundTrip(t, source, `graph-${transition}`, 'claude-code');
  }
});

test('legacy records without modern receipts retain native relationships in fresh exports', async t => {
  for (const linked of [false, true]) {
    const source = await tracker(t); withoutGit(t, source.root); const alpha = await legacy(source, 'claude-code', false, linked);
    const beta = (await source.client.listAllComplete()).items.find(row => row.memory_slug === 'beta')!;
    await source.client.run('update', { id: alpha.id, options: linked ? { depRemove: `id=${beta.id},kind=related` } : { dep: `id=${beta.id},kind=supersedes` } });
    // Retain SDK item/history but simulate an older package without ownership journals.
    await rename(join(source.workspace, 'transactions', 'sdk'), join(source.root, 'older-journals'));
    await freshRoundTrip(t, source, `older-export-${linked}`, 'claude-code');
  }
});

test('mixed legacy references never adopt native destination matches for unavailable source targets', async t => {
  for (const reference of ['absent', 'alias']) {
    const source = await tracker(t); withoutGit(t, source.root); await legacy(source, 'claude-code');
    const directory = join(source.root, 'source');
    if (reference === 'alias') {
      for (const [path, key] of [['!alias!.md', 'first'], ['alias.md', 'second']]) await writeFile(join(directory, path), `---\nname: ${key}\n---\n${key} guidance`);
      await writeFile(join(directory, 'MEMORY.md'), '- [Alpha](alpha.md)\n- [Beta](beta.md)\n- [First](!alias!.md)\n- [Second](alias.md)\n');
    }
    await writeFile(join(directory, 'alpha.md'), `# Alpha\nSee [[beta]] and [[${reference}]].\n`);
    await importDir(directory, { ...source.options, from: 'claude-code' });
    const destination = await tracker(t);
    const native = await remember('Native destination target outside the source inventory', { ...destination.options, slug: reference, kind: 'user' });
    const before = (await destination.client.get(native.id, { full: true })).item;
    await freshRoundTrip(t, source, `mixed-${reference}`, 'claude-code', destination);
    assert.deepEqual((await destination.client.get(native.id, { full: true })).item, before);
  }
});

test('policy selection ignores unusable native legacy bookkeeping without changing SDK state', async t => {
  for (const mode of ['bounded', 'native']) {
    const source = await tracker(t); withoutGit(t, source.root); const alpha = await legacy(source, 'claude-code');
    await rename(join(source.workspace, 'transactions', 'sdk'), join(source.root, 'retained-journals'));
    if (mode === 'bounded') {
      await source.client.run('update', { id: alpha.id, options: { memoryPinned: true, memoryKind: 'project' } });
      await renew('alpha', { ...source.options, from: '2026-01-01T00:00:00.000Z', until: '2027-01-01T00:00:00.000Z', evidence: 'Native bookkeeping is outside portable authority' });
    }
    else await remember('Native guidance selects policy output', { ...source.options, slug: 'native', kind: 'project' });
    await source.client.run('update', { id: alpha.id, options: { memoryOriginal: Buffer.from([255]).toString('base64') } });
    const before = (await source.client.listAllComplete({ includeBody: true })).items;
    const output = join(source.root, `policy-${mode}`);
    assert.equal((await exportDir(output, { ...source.options, to: 'claude-code' })).byte_preserved, 0);
    await importDir(output, { ...source.options, from: 'claude-code' });
    assert.deepEqual((await source.client.listAllComplete({ includeBody: true })).items, before);
  }
});
