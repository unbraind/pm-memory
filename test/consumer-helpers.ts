import { packageManagerInvocation } from './support/package-manager.ts';
import { testTime } from './support/time.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gitEnvironment, npmEnvironment, testEnvironment } from '../scripts/environment.ts';

/** Execute a real consumer command against only its isolated package/settings directory. */
export function execute(cwd: string, args: string[], executable: string, env: NodeJS.ProcessEnv, expected = 0): string {
  const { command, prefix } = packageManagerInvocation(executable);
  const child = spawnSync(command, [...prefix, ...args], { cwd, env, encoding: 'utf8', timeout: testTime(300000) });
  assert.equal(child.error, undefined); assert.equal(child.status, expected, child.stderr + child.stdout);
  return expected === 0 ? child.stdout : child.stderr + child.stdout;
}
/** Capture one real built archive and retain the existing strict shipped-file assertions. */
export function consumerFixture(t: { after(cleanup: () => void): unknown }) {
  const repository = resolve(import.meta.dirname, '..'); const scratch = mkdtempSync(join(tmpdir(), 'memory-consumer-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const manifest = JSON.parse(readFileSync(join(repository, 'package.json'), 'utf8')) as { version: string; devDependencies: Record<string, string> };
  const publicEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/(?:TOKEN|PASSWORD|SECRET|KEY|AUTH|CREDENTIAL|PAT)(?:_|$)/i.test(key) && key !== 'NPM_MEDIA_SERVER' && key !== 'PM_MEMORY_CONSUMER_ARCHIVE'));
  const env = { ...testEnvironment(npmEnvironment(gitEnvironment(publicEnv))), HOME: scratch, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_CEILING_DIRECTORIES: scratch, PM_AUTHOR: 'memory-consumer' };
  const archive = process.env.PM_MEMORY_CONSUMER_ARCHIVE;
  const receipt = archive === undefined
    ? execute(repository, ['pack', '--json', '--pack-destination', scratch, '--ignore-scripts'], 'npm', env)
    : readFileSync(join(archive, 'pack.json'), 'utf8');
  const packed = JSON.parse(receipt) as { filename: string; integrity: string; files: { path: string }[] }[];
  const allowed = /^(dist\/|docs\/sdk-adoption\.md$|manifest\.json$|package\.json$|README\.md$|ARCHITECTURE\.md$|LICENSE$|CHANGELOG\.md$)/;
  assert.ok(packed[0].files.every(file => allowed.test(file.path)), 'Packed file allowlist'); assert.ok(packed[0].files.some(file => file.path === 'dist/index.js'));
  assert.ok(packed[0].files.filter(file => file.path.startsWith('dist/')).every(file => existsSync(join(repository, file.path.replace(/^dist\//, '').replace(/\.(?:js|d\.ts)(?:\.map)?$/, '.ts')))), 'Every packed module requires current TypeScript source; remove obsolete generated outputs and rebuild');
  if (archive !== undefined) copyFileSync(join(archive, packed[0].filename), join(scratch, packed[0].filename));
  return { repository, scratch, manifest, env, packed };
}
/** Install the same captured bytes through either package manager, preserving the pinned SDK. */
export function installConsumer(fixture: ReturnType<typeof consumerFixture>, manager: string) {
  const { scratch, manifest, env, packed } = fixture;
  const consumer = join(scratch, manager); mkdirSync(consumer);
  writeFileSync(join(consumer, 'package.json'), JSON.stringify({ name: 'memory-consumer-fixture', private: true, type: 'module', dependencies: { 'pm-memory': `file:${join(scratch, packed[0].filename)}`, '@unbrained/pm-cli': manifest.devDependencies['@unbrained/pm-cli'] } }));
  execute(consumer, manager === 'npm' ? ['install', '--prefer-offline', '--ignore-scripts', '--no-audit', '--no-fund'] : ['install', '--ignore-scripts'], manager, env);
  return consumer;
}
