import { packageManagerInvocation } from './support/package-manager.ts';
/** Verify actual packed documentation in the release acceptance tier. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { consumerFixture, installConsumer, execute } from './consumer-helpers.ts';
import { decodeToon } from '@unbrained/pm-cli/sdk/testing';
import { devNull } from 'node:os';
import { test } from 'node:test';
import { testTime } from './support/time.ts';
import { supportsImportTraversal } from './support/import-capability.ts';

const runtimePath = process.env.PATH;

test('published documentation includes credential policy and preserves the existing public files', async () => {
  const manifest = JSON.parse(await readFile('package.json', 'utf8')) as { files: string[]; pm: { docs: string[] } };
  assert.ok(manifest.pm.docs.includes('docs/sdk-adoption.md'));
  const safe = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/TOKEN|PASSWORD|SECRET|KEY|AUTH|CREDENTIAL|PAT(?:_|$)/i.test(key) && key !== 'NPM_MEDIA_SERVER'));
  const { command, prefix } = packageManagerInvocation('npm');
  const result = spawnSync(command, [...prefix, 'pack', '--dry-run', '--json', '--ignore-scripts'], { encoding: 'utf8', timeout: testTime(60000), env: { ...safe, PATH: runtimePath, NPM_CONFIG_USERCONFIG: devNull } });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  const packed = JSON.parse(result.stdout) as { files: { path: string; size: number }[] }[];
  for (const path of ['docs/sdk-adoption.md', 'README.md', 'ARCHITECTURE.md', 'manifest.json', 'dist/index.js']) {
    const file = packed[0].files.find(file => file.path === path); assert.ok(file, path);
    assert.equal(file.size, (await readFile(path)).length);
  }
  assert.ok(packed[0].files.every(file => !file.path.startsWith('.agents/') && !file.path.startsWith('test/')));
});

test('packed README documents the published npm package', t => {
  const { scratch, packed, env } = consumerFixture(t);
  const readme = execute(scratch, ['-xOzf', join(scratch, packed[0].filename), 'package/README.md'], 'tar', env);
  assert.doesNotMatch(readme, /unreleased package|first npm release is pending|once published|after publication, choose/iu, 'packed README must not describe a pending first release');
  assert.match(readme, /`pm-memory` is published on npm/u);
  assert.match(readme, /pm package install npm:pm-memory/u);
});

test('one shipped archive imports regular files and redacts path refusals in npm and Bun', async t => {
  const fixture = consumerFixture(t);
  const directoriesSupported = await supportsImportTraversal();
  for (const manager of ['npm', 'bun']) {
    const cwd = installConsumer(fixture, manager);
    const env = { ...fixture.env, PM_PATH: join(cwd, 'tracker') };
    const exe = manager === 'npm' ? 'npx' : 'bunx';
    const args = manager === 'npm' ? ['--no-install', 'pm'] : ['--bun', '--no-install', 'pm'];
    execute(cwd, [...args, 'init', '--prefix', 'consumer', '--defaults', '--agent-guidance', 'skip'], exe, env);
    execute(cwd, [...args, 'package', 'install', join(fixture.scratch, fixture.packed[0].filename)], exe, env);
    const alias = 'inert-import-link.md';
    await symlink('absent', join(cwd, alias));
    const source = 'regular-source';
    await mkdir(join(cwd, source));
    if (sep === '/') await mkdir(join(cwd, source, 'empty\\scratch'));
    await writeFile(join(cwd, 'regular.md'), 'Café\r\n');
    await writeFile(join(cwd, source, 'nested.md'), 'Directory input');
    for (const json of [true, false]) {
      const flags = ['--from', 'agents-md', ...(json ? ['--json'] : [])];
      const refused = execute(cwd, [...args, 'memory', 'import', alias, ...flags], exe, env, 2);
      assert.ok(!refused.includes(alias), 'The source operand must stay out of recovery output');
      const decode = json ? JSON.parse : decodeToon;
      if (json) assert.equal(JSON.parse(refused).code, 'path');
      else assert.match(refused, /memory path: Non-regular import source refused/);
      const invalid = source + '/nested.md/..';
      const unavailable = execute(cwd, [...args, 'memory', 'import', invalid, ...flags], exe, env, 2);
      assert.ok(!unavailable.includes(invalid), 'The invalid operand must stay out of I/O recovery output');
      if (json) assert.equal(JSON.parse(unavailable).code, 'sdk');
      else assert.match(unavailable, /memory sdk: Memory operation could not complete/);
      if (!directoriesSupported) {
        const directoryRefusal = execute(cwd, [...args, 'memory', 'import', source, ...flags], exe, env, 2);
        assert.match(directoryRefusal, /Descriptor-relative import traversal is unavailable/);
        assert.ok(!directoryRefusal.includes(source), 'The refused directory operand must not be echoed');
      }
      for (const operand of directoriesSupported ? ['regular.md', source] : ['regular.md']) {
        const receipt = decode(execute(cwd, [...args, 'memory', 'import', operand, ...flags], exe, env));
        assert.deepEqual(receipt, { imported: json ? 1 : 0, updated: 0, unchanged: json ? 0 : 1, unresolved_links: 0 });
      }
    }
  }
});
