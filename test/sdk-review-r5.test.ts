import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { scanMutationSecrets } from '@unbrained/pm-cli/sdk';
import { remember, get, MemoryError } from '../index.ts';
import { privacy } from '../src/core.ts';
import { tracker, snapshot } from './helpers.ts';

test('nested object credentials retain their enclosing credential key', async t => {
  const target = await tracker(t); const before = await snapshot(target.workspace);
  const literal = ['Synthetic', 'Only', '123', '!'].join('');
  const cases = [
    [{ password: { value: literal } }, 'password_assignment'],
    [{ password: { inner: [{ value: literal }] } }, 'password_assignment'],
    [{ password: { _authToken: 'x' } }, 'npm_auth_token_assignment'],
  ] as const;
  for (const [fact, rule] of cases) {
    await assert.rejects(remember(JSON.stringify(fact), { ...target.options, kind: 'reference' }), {
      code: 'privacy',
      message: 'Credential-shaped memory refused',
      credentialFindings: [{ path: '$.body', rule }],
    });
    assert.deepEqual(await snapshot(target.workspace), before);
  }
  const safe = JSON.stringify({ password: { value: '${BUILD_PASSWORD}', _authToken: '' }, api_key: { value: '<secret-manager-reference>' } });
  const saved = await remember(safe, { ...target.options, kind: 'reference' });
  assert.equal((await get(saved.slug, target.options)).body, safe);
});

test('public SDK finding policy preserves reviewed identity exclusions and credentials', async t => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { peerDependencies: Record<string, string>; devDependencies: Record<string, string> };
  const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8')) as { packages: Record<string, { version: string }> };
  const locked = lock.packages['node_modules/@unbrained/pm-cli'].version;
  // Raise the peer floor deliberately, only when the package needs a newer host API.
  const bound = /^>=(\d+)\.(\d+)\.(\d+) <(\d+)$/.exec(manifest.peerDependencies['@unbrained/pm-cli']);
  assert.ok(bound, 'Peer support must declare a floor and a bounded upper major');
  const floor = bound.slice(1, 4).join('.');
  assert.equal(Number(bound[4]), Number(bound[1]) + 1, 'Peer support must stay bounded before the next major');
  assert.equal(manifest.devDependencies['@unbrained/pm-cli'], locked);
  assert.match(locked, /^\d+\.\d+\.\d+$/, 'Development lock must pin an exact pm CLI release');
  const firstDifference = locked.split('.').map((part, index) => Number(part) - Number(bound[index + 1])).find(difference => difference !== 0);
  assert.ok((firstDifference ?? 0) >= 0, `Locked pm CLI ${locked} must be at least the peer floor ${floor}`);
  assert.ok(Number(locked.split('.')[0]) < Number(bound[4]), `Locked pm CLI ${locked} must stay below the peer range's upper major ${bound[4]}`);
  const extension = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8')) as { pm_min_version: string };
  assert.equal(extension.pm_min_version, floor, 'Extension loading must require the reviewed host floor before the SDK transaction readers are used');
  const architecture = await readFile(new URL('../ARCHITECTURE.md', import.meta.url), 'utf8');
  assert.ok(architecture.includes('The reviewed SDK floor is `@unbrained/pm-cli` ' + floor + ','));
  const target = await tracker(t);
  const ip = [192, 168, 50, 60].join('.');
  const identity = '/' + ['home', 'fixture', 'guide'].join('/') + '\nssh fixture@' + ip;
  assert.deepEqual([...new Set(scanMutationSecrets(identity).map(row => row.rule))].sort(), ['absolute_home_path', 'private_ip', 'private_ssh_target', 'user_at_private_host'].sort());
  privacy(identity);
  const saved = await remember(identity, { ...target.options, kind: 'reference' });
  assert.equal((await get(saved.slug, target.options)).body, identity);
  const before = await snapshot(target.workspace); const credential = 'npm_' + 'A'.repeat(30);
  assert.ok(scanMutationSecrets(credential).some(row => row.rule === 'npm_token'));
  await assert.rejects(remember(credential, { ...target.options, kind: 'reference' }), error => error instanceof MemoryError && error.code === 'privacy' && !error.message.includes(credential));
  assert.deepEqual(await snapshot(target.workspace), before);
});
