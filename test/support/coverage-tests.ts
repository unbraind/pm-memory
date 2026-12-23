/** Files run at the same time. Two suits a shared machine; CI raises it to the cores of its own runner. */
function testConcurrency(): number {
  const value = Number(process.env.PM_TEST_CONCURRENCY || '2');
  if (!Number.isSafeInteger(value) || value < 1) throw new Error('Invalid PM_TEST_CONCURRENCY');
  return value;
}

/** Run each selected file under the same isolation, deadline and worker limit as monolithic coverage. */
export function coverageTestArguments(tests: readonly string[]): string[] {
  return [
    '--import', new URL('./file-deadline.ts', import.meta.url).href,
    '--test', `--test-concurrency=${testConcurrency()}`, ...tests,
  ];
}
