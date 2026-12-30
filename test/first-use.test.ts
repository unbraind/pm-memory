import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { isPmCliExpectedError } from '@unbrained/pm-cli/sdk';
import { createView, get, grantConsent, inspectView, recall, recallTask, remember, renew, withdrawConsent } from '../index.ts';
import { runCommand } from '../src/commands.ts';
import { snapshot, tracker } from './helpers.ts';

for (const status of ['closed', 'archiviert']) {
  test('terminal memory is readable and stays unchanged in status ' + status, async t => {
    const { client, options, workspace } = await tracker(t);
    const input = { ...options, kind: 'project', slug: 'checkout', pin: true } as const;
    const memory = await remember('Checkout timing guidance', input);
    if (status === 'closed') await client.close(memory.id, 'Fixture complete');
    else {
      await client.schemaAddStatus(status, { role: ['terminal'] });
      await client.update(memory.id, { status, closeReason: 'Fixture archived' });
    }
    const before = await snapshot(workspace);
    assert.deepEqual((await recall('checkout', options)).memories, []);
    assert.equal((await get(memory.slug, options)).body, 'Checkout timing guidance');
    await assert.rejects(remember('Revised checkout guidance', { ...input, update: memory.slug }), { code: 'closed' });
    await assert.rejects(renew(memory.slug, {
      ...options, from: '2026-12-29T03:00:00.000Z', until: '2027-01-03T03:00:00.000Z',
      evidence: 'Fixture reviewed',
    }), { code: 'closed' });
    assert.deepEqual(await snapshot(workspace), before);
  });
}

test('closing a scoped memory affects old packets and permits withdrawal', async t => {
  const { client, options } = await tracker(t);
  const memory = await remember('Scoped checkout guidance', { ...options, kind: 'project', slug: 'checkout' });
  const purpose = { ...options, purpose: 'review', fields: ['title'] } as const;
  await grantConsent(memory.slug, purpose);
  const packet = await createView('checkout', purpose);
  assert.equal(packet.rows.length, 1);
  await client.close(memory.id, 'Fixture complete');
  assert.deepEqual((await createView('checkout', purpose)).rows, []);
  assert.deepEqual((await inspectView(packet.manifest.packet, options)).affected, [memory.id]);
  await assert.rejects(grantConsent(memory.slug, purpose), { code: 'closed' });
  assert.deepEqual((await withdrawConsent(memory.slug, purpose)).affected, [packet.manifest.packet]);
});

test('renew accepts explicit time zones and persists canonical UTC bounds', async t => {
  const { options } = await tracker(t);
  await remember('Use the localized checklist', { ...options, kind: 'project', slug: 'localized', pin: true });
  const input = {
    ...options, from: '2026-12-30T08:45:00+05:45', until: '2026-12-30T03:15:00.5-01:00',
    evidence: 'Local review completed',
  };
  const saved = await renew('localized', input);
  assert.equal(saved.validity.from, '2026-12-30T03:00:00.000Z');
  assert.equal(saved.validity.until, '2026-12-30T04:15:00.500Z');
  assert.deepEqual((await get('localized', options)).validity, saved.validity);
  for (const from of ['2026-02-30T08:45:00+05:45', '2026-12-30T08:45:00', '2026-12-30T08:45:00+25:00']) {
    await assert.rejects(renew('localized', { ...input, from }), { code: 'validity' });
  }
});

test('recall-task explains where to find a missing or deleted task', async t => {
  const { client, options } = await tracker(t);
  const task = await client.create({ type: 'Task', title: 'Deleted checkout task' });
  await client.delete(task.item.id);
  for (const id of ['memory-test-missing', task.item.id]) {
    await assert.rejects(recallTask(id, options), {
      code: 'missing', remedy: 'Run pm list --all to find a non-Knowledge item. See pm restore --help for deleted items.',
    });
  }
});

test('a missing import path names the input to supply without printing the operand', async t => {
  const { root, workspace } = await tracker(t);
  const source = join(root, 'missing-input');
  await assert.rejects(runCommand('import', {
    command: 'memory import', args: [source], options: { from: 'claude-code' }, global: {}, pm_root: workspace,
  }), error => {
    assert.ok(isPmCliExpectedError(error));
    assert.equal(error.exitCode, 2);
    assert.equal(error.code, 'path');
    assert.equal(error.context.required, 'Check source permissions and supply an existing memory file or directory');
    assert.ok(!JSON.stringify(error.context).includes(source));
    return true;
  });
});
