import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { consumerFixture } from '../consumer-helpers.ts';

// The test runner owns the archive until all isolated consumer files exit.
if (process.env.NODE_TEST_CONTEXT === undefined) {
  const { scratch, packed } = consumerFixture({ after: cleanup => process.once('exit', cleanup) });
  writeFileSync(join(scratch, 'pack.json'), JSON.stringify(packed));
  process.env.PM_MEMORY_CONSUMER_ARCHIVE = scratch;
}
