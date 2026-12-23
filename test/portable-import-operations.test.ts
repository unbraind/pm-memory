import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { getHistoryPath, PmClient, readHistoryEntries } from '@unbrained/pm-cli/sdk';
import type { PmActionName, PmClientRunArgs } from '@unbrained/pm-cli/sdk';
import { importDir, MemoryError } from '../index.ts';
import { historicalDocument, nativeReadContext } from '../src/native-revision.ts';
import { metadata } from '../src/store.ts';
import { nativeHost } from './native-host-helpers.ts';
import { tracker, withoutGit } from './helpers.ts';

/** Count dispatches to the real host, including any lists issued inside the write guard. */
class CountingClient extends PmClient {
  /** Real host observed by this client. */
  readonly host: PmClient;
  /** Number of native list dispatches. */
  lists = 0;
  /** Number of native get dispatches. */
  gets = 0;

  /** Delegate to the active native host with the caller's original arguments. */
  constructor(host: PmClient) { super(); this.host = host; }

  /** Record actual dispatches while preserving host policies and results. */
  override run(action: PmActionName, args?: PmClientRunArgs): Promise<unknown> {
    if (action === 'list') this.lists++;
    if (action === 'get') this.gets++;
    return this.host.run(action, args);
  }
}

/** Three real source files with two native link updates in the released protocol. */
async function linkedInput(t: Parameters<typeof tracker>[0]) {
  const target = await tracker(t);
  withoutGit(t, target.root);
  const input = join(target.root, 'input');
  await mkdir(input);
  await writeFile(join(input, 'alpha.md'), 'Alpha');
  await writeFile(join(input, 'beta.md'), 'Beta [[alpha]]');
  await writeFile(join(input, 'gamma.md'), 'Gamma [[beta]]');
  return { target, input };
}

test('a forward import writes one small plan per native write and checks every fresh slug under its native guard', async t => {
  const { target, input } = await linkedInput(t);
  const intent = join(target.workspace, 'runtime', 'memory-policy-import.json');
  let replacements = 0;
  let priorInode: bigint | undefined;
  const checkpointSizes: number[] = [];
  const result = await nativeHost(target.workspace, async host => {
    const client = new CountingClient(host);
    let planned = 0;
    let guards = 0;
    const receipt = await importDir(input, {
      ...target.options, client, from: 'claude-code',
      onStep: async step => {
        if (step === 'intent') planned = client.lists;
        if (step === 'write-guard') guards++;
        if (!['intent', 'nodes', 'written', 'publication', 'published'].includes(step)) return;
        const { ino } = await stat(intent, { bigint: true });
        if (ino !== priorInode) replacements++;
        priorInode = ino;
        if (step === 'written') {
          const checkpoint = JSON.parse(JSON.parse(await readFile(intent, 'utf8')).payload);
          assert.ok(checkpoint.publication);
          checkpointSizes.push(checkpoint.mutations.length);
        }
      },
    });
    assert.equal(guards, 5);
    assert.equal(client.lists - planned, 3, 'one complete slug check per create');
    assert.equal(client.gets, 2, 'one host discovery read per link update');
    return receipt;
  });
  assert.equal(replacements, 8, 'two phase plans, five native proposals and the final settlement');
  assert.deepEqual(checkpointSizes, [0, 0, 0, 0, 0], 'checkpoints carry no batch mutations');
  assert.deepEqual(result, { imported: 3, updated: 0, unchanged: 0, unresolved_links: 0 });
  const directory = join(target.workspace, 'transactions', 'sdk');
  const journals = (await readdir(directory)).sort();
  assert.equal(journals.filter(file => file.endsWith('.json')).length, 6, 'attempt plus five publication receipts');
  const items = (await target.client.listAllComplete()).items;
  const alpha = items.find(item => item.memory_slug === 'alpha')!;
  const beta = items.find(item => item.memory_slug === 'beta')!;
  const gamma = items.find(item => item.memory_slug === 'gamma')!;
  assert.deepEqual(beta.dependencies?.map(edge => edge.id), [alpha.id]);
  assert.deepEqual(gamma.dependencies?.map(edge => edge.id), [beta.id]);
  for (const [item, length] of [[alpha, 1], [beta, 2], [gamma, 2]] as const) {
    assert.equal((await readHistoryEntries(getHistoryPath(target.workspace, item.id), item.id)).length, length);
  }
  const birth = await readHistoryEntries(getHistoryPath(target.workspace, alpha.id), alpha.id);
  const { settings } = await nativeReadContext(target.workspace);
  assert.throws(() => historicalDocument(birth, beta.id, 1, settings.schema), /history identifies another item/);
  assert.equal((await importDir(input, { ...target.options, from: 'claude-code' })).unchanged, 3);
  assert.deepEqual((await readdir(directory)).sort(), journals);
});

test('the disposable preview validates native creates and links without starting a transaction', async t => {
  const { target, input } = await linkedInput(t);
  const scratch = join(target.root, 'previews');
  await mkdir(scratch);
  const variable = process.platform === 'win32' ? 'TEMP' : 'TMPDIR';
  const previous = process.env[variable];
  process.env[variable] = scratch;
  t.after(() => { if (previous === undefined) delete process.env[variable]; else process.env[variable] = previous; });
  let observed = 0;
  await importDir(input, {
    ...target.options, from: 'claude-code',
    onStep: async step => {
      if (step !== 'preview-validated') return;
      observed++;
      const entries = await readdir(scratch);
      assert.equal(entries.length, 1);
      const workspace = join(scratch, entries[0], '.agents', 'pm');
      const items = (await new PmClient({ pmRoot: workspace, noExtensions: true }).listAllComplete()).items;
      assert.equal(items.length, 3);
      assert.equal(items.flatMap(item => item.dependencies ?? []).length, 2);
      const journals = await readdir(join(workspace, 'transactions')).catch(error => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
      });
      assert.deepEqual(journals, [], 'validation in a single-writer disposable tracker needs no recovery journal');
    },
  });
  assert.equal(observed, 1);
});

test('a same-slug peer in the private preview causes a typed admission conflict before publication', async t => {
  const { target, input } = await linkedInput(t);
  let peer = '';
  await assert.rejects(importDir(input, {
    ...target.options, from: 'claude-code',
    onStep: async step => {
      if (step === 'preview-settings') {
        const { item } = await target.client.create({ title: 'Peer-owned beta', type: 'Knowledge', ...metadata({ slug: 'beta' }) });
        peer = item.id;
      }
    },
  }), error => error instanceof MemoryError && error.code === 'conflict' && error.message === 'Preview memory slug is already occupied');
  assert.ok(peer);
  assert.deepEqual((await target.client.listAllComplete()).items.map(item => item.id), [peer]);
});
