import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { BATCH_SIZE, FULL_SEQUENCES, MODEL_SHARD_FILE, SEQUENCES, SHARD_COUNT, modelReceipt, modelShard } from './portable-model-shards.ts';

for (const [sequences, expectedChecks] of [[FULL_SEQUENCES, 22933], [50, 2290]] as const) {
  test(`model shard files cover each of the ${sequences} sequences exactly once`, t => {
    const files = readdirSync(new URL('.', import.meta.url)).filter(file => MODEL_SHARD_FILE.test(file)).sort();
    assert.equal(files.length, SHARD_COUNT, 'Every model shard file must be present');
    const batches = files.flatMap(file => modelShard(file, sequences));
    assert.equal(batches.length, sequences / BATCH_SIZE);
    const sequenceIndices = batches.flatMap(({ start, count }) => Array.from({ length: count }, (_, offset) => start + offset));
    assert.deepEqual(sequenceIndices, Array.from({ length: sequences }, (_, sequence) => sequence));
    const checks = batches.reduce((total, batch) => total + batch.checks, 0);
    assert.equal(checks, expectedChecks);
    if (sequences === SEQUENCES) t.diagnostic(modelReceipt(sequences, checks, batches.length));
  });
}
