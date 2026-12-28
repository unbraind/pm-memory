import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { recall, remember } from '../src/memory.ts';
import { sameWord } from '../src/word-forms.ts';
import { lookalikes } from '../scripts/bench.ts';
import type { RecallFixture } from '../scripts/bench.ts';
import { tracker } from './helpers.ts';

/** Read "left/right" pairs. */
const pairs = (text: string): string[][] => text.trim().split(/\s+/u).map(pair => pair.split('/'));

test('forms of one word belong together, in both directions', () => {
  const forms = pairs(`photo/photos delete/deletion deleting/deletions policy/policies retry/retries assign/assignment assigned/assignee close/closing plan/planned
    canceled/cancelled approval/approve compare/comparison verify/verification verified/verifier active/activity activate/active valid/validation normal/normalize
    discover/discovery dated/dates give/given child/children possible/possibly compatible/compatibility extend/extension include/inclusion convert/conversion
    important/importance dependency/dependent hypothesis/hypotheses diagnosis/diagnostics category/categorized atomic/atomicity automatic/automation deterministic/determinism
    datei/dateien projekt/projekte entscheidung/entscheidungen приложение/приложения`);
  for (const [left, right] of forms) assert.ok(sameWord(left, right) && sameWord(right, left), `${left}/${right}`);
});

test('a common beginning alone is no evidence', () => {
  const others = pairs(`policy/police accept/access event/even comma/command contact/contain general/generate general/generation compare/company import/important contract/control
    content/context author/authority author/authorize model/mode plane/planet table/tablet secret/secretary commit/committee commit/comment assert/asset apple/apply counter/country
    status/statue every/ever list/listen party/part form/formation form/format product/produce station/state universal/university mission/miss present/press e1234/e1235 key/keys
    приложение/приличие`);
  for (const [left, right] of others) assert.ok(!sameWord(left, right) && !sameWord(right, left), `${left}/${right}`);
});

test('recall does not take police for policy, and keeps other forms, codes and standing guidance', async t => {
  const { options } = await tracker(t);
  await remember('The police station opens at noon', { ...options, kind: 'reference', slug: 'station' });
  await remember('The weather journal has a new entry', { ...options, kind: 'reference', slug: 'weather' });
  await remember('Delete the duplicate photos', { ...options, kind: 'reference', slug: 'photos' });
  const found = async (query: string) => { const { memories, unrelated } = await recall(query, { ...options, semantic: 'off' }); return [memories!.map(row => row.slug), unrelated]; };
  assert.deepEqual(await found('photo deletion'), [['photos'], 2]);
  assert.deepEqual(await found('policy'), [[], 3]);
  await remember('Error E1234 means a full disk', { ...options, kind: 'reference', slug: 'disk' });
  await remember('Speak plainly', { ...options, kind: 'user', slug: 'plain', pin: true });
  assert.deepEqual(await found('E1234'), [['disk', 'plain'], 3]);
  assert.deepEqual(await found('policy'), [['plain'], 4], 'standing guidance always counts');
});

test('the benchmark counts what recall returns beside the answer, with its cost', async () => {
  const { design, heldOut } = JSON.parse(await readFile(new URL('../bench/recall-lookalikes.json', import.meta.url), 'utf8')) as Record<'design' | 'heldOut', RecallFixture>;
  const [first, second] = [lookalikes(design), lookalikes(heldOut)];
  assert.deepEqual([first.found, first.falsePositives, first.packetTokens.unrelated], [first.queries, 0, 0]);
  // "markets" also finds "marketing". The pair was not in view when the rule was written, so it stays in the count.
  assert.deepEqual([second.found, second.falsePositives], [second.queries, 1]);
  assert.ok(second.packetTokens.unrelated > 0 && second.packetTokens.relevant > second.packetTokens.unrelated);
});
