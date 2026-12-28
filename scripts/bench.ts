import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SEMANTIC_PRIOR_WEIGHT, hybridScored, scored } from '../src/memory.ts';
import { digest, packetTokens, words } from '../src/core.ts';
import { embeddingText, LexicalProvider, OllamaProvider } from '../src/embeddings.ts';
import type { EmbeddingProvider } from '../src/embeddings.ts';
import type { Memory } from '../src/types.ts';
import { isMainInvocation } from './main-invocation.ts';

/** Public synthetic evaluation corpus, with one or more relevant slugs per query. */
export interface RecallFixture {
  /** Retrieval documents with no identity or operational metadata. */
  memories: {
    /** Stable synthetic document identity. */
    slug: string;
    /** Retrieval heading. */
    title: string;
    /** Invented retrieval content. */
    body: string;
    /** Optional pin for controlled prior evaluations. */
    pinned?: boolean;
    /** Optional content timestamp for controlled age evaluations. */
    updated?: string;
  }[];
  /** Independently phrased questions and labelled relevant documents. */
  queries: { query: string; gold: string[] }[];
}
/** Mean retrieval metrics over full rankings before packet truncation. */
export interface Metrics {
  /** Fraction of labelled relevant documents retrieved in the first position. */
  recallAt1: number;
  /** Fraction of labelled relevant documents retrieved in the first five positions. */
  recallAt5: number;
  /** Reciprocal rank of the first relevant result, averaged over queries. */
  mrr: number;
}
/** Default to equal document ages while allowing controlled pin and age evaluations. */
export function fixtureMemories(fixture: RecallFixture): Memory[] {
  return fixture.memories.map(item => ({ ...item, id: item.slug, description: '', why: '', how: '', kind: 'project', pinned: item.pinned ?? false, source: 'synthetic', updated: item.updated ?? '2026-01-01T00:00:00.000Z', merge: '', recalls: 0, verdict: 'unknown', status: 'open', tags: [], path: '', original: '', edited: false, artifact: false, relationships: [], links: [] }));
}
/** Average true recall at k and reciprocal rank, including misses as zero. */
export function metrics(rankings: readonly string[][], queries: RecallFixture['queries']): Metrics {
  const totals = { recallAt1: 0, recallAt5: 0, mrr: 0 };
  queries.forEach(({ gold }, index) => {
    const relevant = new Set(gold); const ranking = rankings[index];
    totals.recallAt1 += ranking.slice(0, 1).filter(slug => relevant.has(slug)).length / relevant.size;
    totals.recallAt5 += ranking.slice(0, 5).filter(slug => relevant.has(slug)).length / relevant.size;
    const first = ranking.findIndex(slug => relevant.has(slug));
    totals.mrr += first < 0 ? 0 : 1 / (first + 1);
  });
  return { recallAt1: totals.recallAt1 / queries.length, recallAt5: totals.recallAt5 / queries.length, mrr: totals.mrr / queries.length };
}
/** Compare the historical formula with the current ranker on the same vectors. */
async function rankQuery(
  memories: Memory[], { query, gold }: RecallFixture['queries'][number],
  { workspace, provider, fallback, now }: { workspace: string; provider: EmbeddingProvider; fallback: boolean; now: number },
) {
  const lexicalRows = scored(memories, query, now);
  const ranked = await hybridScored(memories, query, { workspace, provider, semantic: fallback ? 'auto' : 'on' }, now);
  if (!fallback && ranked.incompleteVectors) throw new Error('Benchmark requires vectors for every document; clear the runtime cache after correcting input limits');
  const lexical = lexicalRows.map(row => row.item.slug);
  const hybrid = ranked.rows.map(row => row.item.slug);
  if (fallback || memories.length === 0) return { lexical, hybrid, cosine: hybrid, oldMix: hybrid };
  const bySlug = new Map(ranked.rows.map(row => [row.item.slug, row]));
  const lexicalMaximum = lexicalRows.reduce((max, row) => Math.max(max, row.lexical), 0);
  const evidence = lexicalRows.map(({ item, lexical, prior }) => {
    const row = bySlug.get(item.slug)!;
    const { cosine, exact_match, prior_boost } = row.semantic!;
    const oldMix = 0.3 * (lexicalMaximum === 0 ? 0 : lexical / lexicalMaximum) + 0.7 * Math.max(0, cosine) + 0.01 * prior;
    return { slug: item.slug, lexical, cosine, exact_match, prior_boost, oldMix, hybrid: row.score };
  });
  const cosine = [...evidence].sort((a, b) => b.cosine - a.cosine || a.slug.localeCompare(b.slug)).map(row => row.slug);
  evidence.sort((a, b) => b.oldMix - a.oldMix || a.slug.localeCompare(b.slug));
  const oldMix = evidence.map(row => row.slug);
  const oldWinner = evidence[0];
  const winnerWords = words(embeddingText(bySlug.get(oldWinner.slug)!.item));
  const oldWinnerTerms = [...words(query)].filter(term => winnerWords.has(term));
  return { lexical, hybrid, cosine, oldMix, scores: { lexicalMaximum, oldWinnerTerms, oldWinner, gold: evidence.filter(row => gold.includes(row.slug)) } };
}
const arms = ['lexical', 'oldMix', 'cosine', 'hybrid'] as const;
/** Average scores for every arm over the same query indices. */
function summarize(results: Awaited<ReturnType<typeof rankQuery>>[], queries: RecallFixture['queries'], indices: number[]) {
  return Object.fromEntries(arms.map(arm => [arm, metrics(indices.map(index => results[index][arm]), indices.map(index => queries[index]))])) as Record<typeof arms[number], Metrics>;
}
/** Require complete semantic evidence unless the run explicitly permits fallback. */
export async function benchmark(
  fixture: RecallFixture, workspace: string, provider: EmbeddingProvider,
  { fallback = false, now = Date.now(), split = false } = {},
) {
  const memories = fixtureMemories(fixture);
  const model = await provider.identity();
  const results: Awaited<ReturnType<typeof rankQuery>>[] = [];
  for (const query of fixture.queries) {
    results.push(await rankQuery(memories, query, { workspace, provider, fallback, now }));
    if (await provider.identity() !== model) throw new Error('Embedding model changed during benchmark');
  }
  const indices = results.map((_, index) => index);
  const ranks = fixture.queries.map(({ query, gold }, index) => {
    const result = results[index];
    /** Locate the first relevant memory, reporting a miss as rank zero. */
    const rank = (arm: typeof arms[number]) => result[arm].findIndex(slug => gold.includes(slug)) + 1;
    return { id: gold[0], query, gold, lexical: rank('lexical'), oldMix: rank('oldMix'), cosine: rank('cosine'), hybrid: rank('hybrid'), scores: result.scores };
  });
  const report = { memories: memories.length, queries: fixture.queries.length, model, mode: fallback ? 'lexical-fallback' : 'hybrid', priorWeight: SEMANTIC_PRIOR_WEIGHT, ...summarize(results, fixture.queries, indices), ranks };
  if (!split) return report;
  const byHash = [...indices].sort((a, b) => digest(ranks[a].id).localeCompare(digest(ranks[b].id)));
  const middle = Math.floor(byHash.length / 2);
  /** Use the same metric aggregation for the full fixture and each fixed subset. */
  const group = (positions: number[]) => ({
    queryIds: positions.map(index => ranks[index].id),
    metrics: summarize(results, fixture.queries, positions),
  });
  return { ...report, splits: { design: group(byHash.slice(0, middle)), heldOut: group(byHash.slice(middle)) } };
}
/** Load the checked-in fixture bytes and fingerprint precisely what the run uses. */
async function measure(name: string, workspace: string, provider: EmbeddingProvider, options: Parameters<typeof benchmark>[3]) {
  const source = await readFile(new URL(`../bench/${name}.json`, import.meta.url), 'utf8');
  const result = await benchmark(JSON.parse(source) as RecallFixture, workspace, provider, options);
  return { fixtureSha256: digest(source), ...result };
}
/** What lexical recall admits when half of the memories only look like an answer. */
export interface LookalikeMetrics {
  /** Number of queries, each with one relevant memory. */
  queries: number;
  /** Relevant memories that recall returns. */
  found: number;
  /** Returned memories that are no answer. A gain in `found` must not hide them. */
  falsePositives: number;
  /** Tokens of the returned relevant rows and of the rows that are no answer, in the estimate of the host. */
  packetTokens: { relevant: number; unrelated: number };
}
/** Count what recall returns for each query, not only where the answer ranks: every other row costs tokens and misleads. */
export function lookalikes(fixture: RecallFixture, now = Date.now()): LookalikeMetrics {
  const memories = fixtureMemories(fixture);
  const result: LookalikeMetrics = { queries: fixture.queries.length, found: 0, falsePositives: 0, packetTokens: { relevant: 0, unrelated: 0 } };
  for (const { query, gold } of fixture.queries) for (const { item, lexical } of scored(memories, query, now)) {
    if (lexical === 0) continue;
    const relevant = gold.includes(item.slug);
    if (relevant) result.found++; else result.falsePositives++;
    result.packetTokens[relevant ? 'relevant' : 'unrelated'] += packetTokens({ slug: item.slug, kind: item.kind, title: item.title });
  }
  return result;
}
/** Run a reproducible local-only measurement; unavailable models fail explicitly. */
export async function runBench(args: string[]): Promise<void> {
  const fallback = args.includes('--lexical-only');
  const provider = fallback ? new LexicalProvider() : new OllamaProvider();
  const referenceTime = '2026-01-01T00:00:00.000Z';
  const now = Date.parse(referenceTime);
  const workspace = await mkdtemp(join(tmpdir(), 'pm-memory-bench-'));
  try {
    const paraphrases = await measure('recall', workspace, provider, { fallback, now, split: true });
    const identifiers = await measure('recall-identifiers', workspace, provider, { fallback, now });
    if (paraphrases.model !== identifiers.model) throw new Error('Embedding model changed during benchmark');
    const pairs = JSON.parse(await readFile(new URL('../bench/recall-lookalikes.json', import.meta.url), 'utf8')) as Record<'design' | 'heldOut', RecallFixture>;
    const similar = { design: lookalikes(pairs.design, now), heldOut: lookalikes(pairs.heldOut, now) };
    console.log(JSON.stringify({ referenceTime, ...paraphrases, identifiers, lookalikes: similar }, null, 2));
  } finally { await rm(workspace, { recursive: true, force: true }); }
}
if (isMainInvocation(process.argv, import.meta.url)) await runBench(process.argv.slice(2));
