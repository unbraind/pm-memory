import { MemoryError } from '../../src/core.ts';

/** Model the production refusal helper's ErrorOptions forwarding. */
function refusal(_source: string, options?: ErrorOptions): MemoryError {
  return new MemoryError('conflict', 'Typed refusal', 'Remedy', options);
}

/** Translate a supplied failure so the audit and runtime assertions exercise the same fixture. */
export function translate(source: string, original: Error): never {
  try { throw original; } catch (cause) { throw refusal(source, { cause }); }
}
