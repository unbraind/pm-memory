/** Run each selected file under the same isolation, deadline and worker limit as monolithic coverage. */
export function coverageTestArguments(tests: readonly string[]): string[] {
  return [
    '--import', new URL('./file-deadline.ts', import.meta.url).href,
    '--test', '--test-concurrency=2', ...tests,
  ];
}
