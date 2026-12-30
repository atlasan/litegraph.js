// Script runner (tools/run-scripts.mjs): which package manager runs the package scripts, the argv
// it builds, and a real run under Bun and npm. Runs on Node (npm run test:integration) and Bun (bun test).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { packageManager, scriptArgv, parseEntry, onPath } from '../run-scripts.mjs';

const RUNNER = fileURLToPath(new URL('../run-scripts.mjs', import.meta.url));
const never = () => false;
const always = () => true;

test('package manager: LG_PM, then the one that started us, then Bun on PATH, then npm', () => {
  assert.equal(packageManager({ env: { LG_PM: 'npm', npm_execpath: '/x/bun' }, has: always }).name, 'npm');
  assert.throws(() => packageManager({ env: { LG_PM: 'yarn' } }), /LG_PM must be bun or npm/);

  const bun = packageManager({ env: { npm_execpath: '/home/u/.bun/bin/bun', npm_config_user_agent: 'bun/1.5.0 npm/? node/v24' }, has: never });
  assert.deepEqual(bun, { name: 'bun', command: '/home/u/.bun/bin/bun', prefix: [], source: 'npm_execpath' });

  const npm = packageManager({ env: { npm_execpath: '/n/lib/node_modules/npm/bin/npm-cli.js', npm_config_user_agent: 'npm/10.9.9 node/v22' }, execPath: '/n/bin/node', has: always });
  assert.deepEqual(npm, { name: 'npm', command: '/n/bin/node', prefix: ['/n/lib/node_modules/npm/bin/npm-cli.js'], source: 'npm_execpath' });

  assert.equal(packageManager({ env: { npm_execpath: 'C:\\bun\\bun.exe' }, has: never }).name, 'bun');
  assert.equal(packageManager({ env: {}, has: always }).name, 'bun');
  assert.deepEqual(packageManager({ env: {}, has: never }), { name: 'npm', command: 'npm', prefix: [], source: 'default' });
  assert.equal(packageManager({ env: {}, platform: 'win32', has: never }).command, 'npm.cmd');
});

test('argv: npm takes the script arguments after --, Bun passes them on', () => {
  const bun = { name: 'bun', command: 'bun', prefix: [] };
  const npm = { name: 'npm', command: 'node', prefix: ['npm-cli.js'] };
  assert.deepEqual(scriptArgv(bun, 'lint', ['--quiet']), ['bun', 'run', 'lint', '--quiet']);
  assert.deepEqual(scriptArgv(npm, 'lint', ['--quiet']), ['node', 'npm-cli.js', 'run', 'lint', '--', '--quiet']);
  assert.deepEqual(scriptArgv(npm, 'build'), ['node', 'npm-cli.js', 'run', 'build']);
  assert.deepEqual(parseEntry('  test   --runInBand '), { script: 'test', args: ['--runInBand'] });
});

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'litegraph-run-scripts-'));
  const record = "require('fs').appendFileSync('order.txt', process.argv.slice(1).join(' ') + ' ' + (process.env.npm_config_user_agent || '').split('/')[0] + '\\n')";
  const script = (name) => `node -e "${record}" ${name}`;
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    private: true,
    scripts: {
      one: script('one'), two: script('two'), fail: 'node -e "process.exit(3)"',
      all: `node ${JSON.stringify(RUNNER)} "one --flag" two`, stops: `node ${JSON.stringify(RUNNER)} one fail two`,
      both: `node ${JSON.stringify(RUNNER)} --parallel one two`,
    },
  }));
  return dir;
}

const posix = process.platform !== 'win32';
for (const pm of ['npm', 'bun']) {
  test(`a real run under ${pm}: in order, with arguments, stops at the first failure`, { skip: !posix || !onPath(pm) || !onPath('node'), timeout: 60000 }, () => {
    const dir = project();
    try {
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('npm_') && key !== 'LG_PM'));
      const run = (name) => spawnSync(pm, ['run', name], { cwd: dir, env, encoding: 'utf8' });
      assert.equal(run('all').status, 0);
      assert.deepEqual(fs.readFileSync(path.join(dir, 'order.txt'), 'utf8').trim().split('\n'), [`one --flag ${pm}`, `two ${pm}`]);
      fs.rmSync(path.join(dir, 'order.txt'));
      assert.notEqual(run('stops').status, 0);
      assert.deepEqual(fs.readFileSync(path.join(dir, 'order.txt'), 'utf8').trim().split('\n'), [`one ${pm}`]);
      fs.rmSync(path.join(dir, 'order.txt'));
      assert.equal(run('both').status, 0);
      assert.deepEqual(fs.readFileSync(path.join(dir, 'order.txt'), 'utf8').trim().split('\n').sort(), [`one ${pm}`, `two ${pm}`]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}
