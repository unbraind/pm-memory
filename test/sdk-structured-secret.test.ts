import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { isPmCliExpectedError, scanMutationSecrets } from '@unbrained/pm-cli/sdk';
import type { CommandHandlerContext } from '@unbrained/pm-cli/sdk/authoring';
import { MemoryError, remember, importDir, exportDir, get, POLICY_MANIFEST } from '../index.ts';
import type { PortablePolicyManifest } from '../index.ts';
import { runCommand } from '../src/commands.ts';
import { policyBody } from '../src/portable.ts';
import { tracker, snapshot } from './helpers.ts';

const fake = ['FAKE', '999', '!'].join('');
const fakeNumeric = 123_456_789;
const reference = '${BUILD_PASSWORD}';
const cases = [
  ['quoted JSON key', JSON.stringify({ password: fake }), JSON.stringify({ password: '' })],
  ['single-quoted key', "'password': '" + fake + "'", "'password': '" + reference + "'"],
  ['nested JSON object', JSON.stringify({ service: { password: { value: fake } } }), JSON.stringify({ service: { password: { value: reference } } })],
  ['nested JSON array in prose', 'Config: ' + JSON.stringify({ password: [reference, { value: fake }] }), 'Config: ' + JSON.stringify({ password: [reference, { value: '' }] })],
  ['escaped JSON string', JSON.stringify({ example: JSON.stringify({ password: fake }) }), JSON.stringify({ example: JSON.stringify({ password: reference }) })],
  ['XML element', '<password>' + fake + '</password>', '<password>' + reference + '</password>'],
  ['numeric JSON descendant', JSON.stringify({ password: { value: fakeNumeric } }), JSON.stringify({ password: { value: 1 } }), String(fakeNumeric)],
  ['quoted suffix after a reference', 'password=' + reference + '"' + fake + '"', 'password=' + reference],
  ['unquoted suffix after a reference', 'password=' + reference + fake, '{"password_policy":"rotate monthly"}'],
  ['quoted suffix after a bare reference', 'password=$BUILD_PASSWORD"' + fake + '"', 'password=$BUILD_PASSWORD'],
  ['prefix before a reference', 'password=' + fake + reference, 'The password field is managed by the operator.'],
] as const;

/** Require an SDK-backed refusal at the known field, with package error semantics. */
function refusal(path: string, credential: string, input: string) {
  return (error: unknown): boolean => {
    assert.ok(error instanceof MemoryError);
    assert.equal(error.code, 'privacy');
    assert.match(error.message, /Credential-shaped memory refused/);
    assert.deepEqual(error.credentialFindings, [{ path, rule: 'password_assignment' }]);
    for (const [surface, text] of [['message', error.message], ['string', String(error)], ['remedy', error.remedy]]) {
      assert.equal(text.includes(credential), false, `Refusal ${surface} must not echo the credential value`);
      assert.equal(text.includes(input), false, `Refusal ${surface} must not echo the whole input`);
    }
    return true;
  };
}

for (const [label, denied, allowed, credential = fake] of cases) test(`SDK structured credential table covers ${label} through remember, import and portable transfer`, async t => {
  assert.ok(scanMutationSecrets(denied).some(finding => finding.rule === 'password_assignment'));
  assert.deepEqual(scanMutationSecrets(allowed), []);
  const source = await tracker(t);
  const target = await tracker(t);
  const initial = await snapshot(target.workspace);
  await assert.rejects(remember(denied, { ...target.options, kind: 'reference', allowEmail: true }), refusal('$.body', credential, denied));

  const file = join(source.root, 'input.md');
  const saved = await remember(allowed, { ...source.options, slug: 'control', kind: 'reference' });
  assert.equal((await get(saved.slug, source.options)).body, allowed);
  for (const from of ['agents-md', 'claude-code'] as const) {
    await writeFile(file, denied);
    await assert.rejects(importDir(file, { ...target.options, from, allowEmail: true }), refusal('$', credential, denied));

    const portable = join(source.root, from);
    await exportDir(portable, { ...source.options, to: from });
    const manifest = JSON.parse(await readFile(join(portable, POLICY_MANIFEST), 'utf8')) as PortablePolicyManifest;
    const [row] = manifest.guidance;
    await writeFile(join(portable, row.path), policyBody(row, denied));
    await assert.rejects(importDir(portable, { ...target.options, from, allowEmail: true }), refusal('$', credential, denied));
    assert.deepEqual(await snapshot(target.workspace), initial);

    const intake = await tracker(t);
    await writeFile(file, allowed);
    assert.equal((await importDir(file, { ...intake.options, from })).imported, 1);
    const restored = await tracker(t);
    await writeFile(join(portable, row.path), policyBody(row, allowed));
    assert.equal((await importDir(portable, { ...restored.options, from })).imported, 1);
    assert.equal((await get(saved.slug, restored.options)).body, allowed);
  }
});

test('SDK credential refusal output contains only the safe field and rule even when the value is also a JSON key', async t => {
  const target = await tracker(t);
  const input = JSON.stringify({ [fake]: { password: fake } });
  const ctx = {
    command: 'memory remember',
    pm_root: target.workspace,
    args: ['A benign fact'],
    options: { kind: 'reference', how: input },
    global: {},
  } as CommandHandlerContext;
  await assert.rejects(runCommand('remember', ctx), error => {
    assert.ok(isPmCliExpectedError(error));
    assert.equal(error.exitCode, 4);
    assert.equal(error.context.code, 'privacy');
    assert.match(error.message, /Credential-shaped memory refused at \$\.how \(password_assignment\)/);
    const output = inspect(error, { depth: null }) + JSON.stringify(error) + String(error);
    assert.equal(output.includes(fake), false);
    assert.equal(output.includes(input), false);
    assert.equal(error.cause, undefined);
    return true;
  });
});

test('SDK structured controls preserve scrubbed markers and localization labels', () => {
  for (const value of ['password=[scrubbed]', '"New password": "Enter it"']) {
    assert.deepEqual(scanMutationSecrets(value), []);
  }
});
