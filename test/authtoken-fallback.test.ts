import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MemoryError, memoryLiteral } from '../src/core.ts';

/** Newer hosts refuse short npm tokens in their general scan first, so drive the local fallback directly. */
test('short credential literals reach the same fallback verdicts on every supported host', () => {
  assert.throws(() => memoryLiteral('_authToken', 'Zq8v', '$.config'), (error: unknown) => {
    assert.ok(error instanceof MemoryError);
    assert.equal(error.code, 'privacy');
    assert.deepEqual(error.credentialFindings, [{ path: '$.config', rule: 'npm_auth_token_assignment' }]);
    return true;
  });
  assert.equal(memoryLiteral('password', 'Zq8v', '$.config'), false);
});
