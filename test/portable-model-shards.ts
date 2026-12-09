import assert from 'node:assert/strict';
import { basename } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runModelWorkerPool } from './helpers.ts';
import { testDepth } from './support/depth.ts';

const MASTER_SEED = 0x1363cafe;
/** The complete sequence budget from the unsharded model test. */
export const FULL_SEQUENCES = 500;
/** The sequence budget selected by the current test depth. */
export const SEQUENCES = testDepth(FULL_SEQUENCES);
/** The existing number of sequences executed in each fresh worker. */
export const BATCH_SIZE = 5;
/** The number of files sharing the full-depth model workload. */
export const SHARD_COUNT = 20;
/** Match only test files that register a range from this shared plan. */
export const MODEL_SHARD_FILE = /^portable-model-(\d{2})\.test\.ts$/u;

/** Plan the same global batch indices and SDK receipts regardless of file boundaries. */
export function modelShard(file: string, sequences: number) {
  const match = MODEL_SHARD_FILE.exec(file);
  assert.ok(match, `Invalid model shard file: ${file}`);
  const index = Number(match[1]);
  // Full depth fills every file with 25 sequences. Quick depth uses one
  // five-sequence batch per active file and leaves the other files idle.
  const activeShards = Math.min(SHARD_COUNT, sequences / BATCH_SIZE);
  const width = sequences / activeShards;
  assert.ok(index < SHARD_COUNT && Number.isInteger(activeShards) && width > 0 && width % BATCH_SIZE === 0);
  if (index >= activeShards) return [];
  return Array.from({ length: width / BATCH_SIZE }, (_, batch) => {
    const start = index * width + batch * BATCH_SIZE;
    const freshIndex = start / BATCH_SIZE;
    const checks = BATCH_SIZE * 45 + 4 + (freshIndex % 31 >= 9 && freshIndex % 2 === 0 ? 1 : 0);
    return { start, count: BATCH_SIZE, checks, receipt: `MODEL_BATCH start=${start} count=${BATCH_SIZE} SDK-read steps=${checks} MASTER_SEED=0x${MASTER_SEED.toString(16)}` };
  });
}

/** Give this file its own deadline while keeping the existing worker and seed receipts. */
export function runModelShard(file: string): void {
  const batches = modelShard(basename(fileURLToPath(file)), SEQUENCES);
  if (batches.length === 0) return;
  const start = batches[0].start;
  const count = batches.length * BATCH_SIZE;
  test(`model: depth-selected seeded stateful sequences ${start}–${start + count - 1} preserve old replays, SDK-normalized provenance and relationships`, async t => {
    const configurations = batches.map(({ start, count }) => ({ PM_MEMORY_MODEL_START: String(start), PM_MEMORY_MODEL_COUNT: String(count) }));
    await runModelWorkerPool(t, new URL('./portable-model.worker.ts', import.meta.url), configurations, batches.map(batch => batch.receipt), { suite: 'MODEL', start, count });
  });
}

/** Print the original suite-wide receipt after checking the complete batch plan. */
export function modelReceipt(sequences: number, checks: number, batches: number): string {
  return `MODEL sequences=${sequences} SDK-read steps=${checks} MASTER_SEED=0x${MASTER_SEED.toString(16)} batches=${batches} wall=concurrent`;
}
