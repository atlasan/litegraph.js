// lg setup (tools/lg/setup.mjs): the checks with stand-in probes, the dependency comparison with a
// fake node_modules, and the fix flow: --check reports only, --yes runs automatic fixes but never
// the Bun installer without --install-bun. Runs on Node (npm run test:integration) and Bun (bun test).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { diagnose, dependencyState, installCommand, bunInstallCommand, summarize, nextSteps, runSetup } from '../lg/setup.mjs';
import { parseArgs } from '../lg/core.mjs';
import { terminal, stripAnsi } from '../lg/term.mjs';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'litegraph-setup-'));
test.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));

function fakeRoot({ installed = {}, nvmrc = '22' } = {}) {
  const root = fs.mkdtempSync(path.join(tempRoot, 'repo-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'x', version: '1.2.3' }));
  fs.writeFileSync(path.join(root, '.nvmrc'), nvmrc + '\n');
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ packages: {
    '': { devDependencies: { a: '^1.0.0', b: '^2.0.0' }, optionalDependencies: { c: '^3.0.0' } },
    'node_modules/a': { version: '1.0.1' }, 'node_modules/b': { version: '2.0.0' }, 'node_modules/c': { version: '3.0.0' },
  } }));
  for (const [name, version] of Object.entries(installed)) {
    fs.mkdirSync(path.join(root, 'node_modules', name), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules', name, 'package.json'), JSON.stringify({ name, version }));
  }
  return root;
}

const capture = () => {
  let out = '';
  const stream = { write: (text) => { out += text; } };
  return { term: terminal({ color: false, unicode: false, out: stream, err: stream }), text: () => stripAnsi(out) };
};
const versions = { bun: '1.5.0', node: '22.23.4', npm: '10.9.9', python3: 'Python 3.12.3', python: 'Python 3.12.3', git: 'git version 2.43.0' };
const probeWith = (missing = []) => (command) => (missing.includes(command) ? null : versions[command]?.replace(/^Python |^git version /, '') ?? null);
const noFirefox = () => ({ executable: null, reason: 'no Firefox found' });

test('dependencies: missing, differing from the lock, optional left out', () => {
  assert.deepEqual(dependencyState(fakeRoot()), { lockfile: true, missing: ['a', 'b'], stale: [], optionalMissing: ['c'], total: 3 });
  const stale = dependencyState(fakeRoot({ installed: { a: '1.0.0', b: '2.0.0' } }));
  assert.deepEqual(stale.stale, ['a 1.0.0 (lock 1.0.1)']);
  assert.deepEqual(dependencyState(fakeRoot({ installed: { a: '1.0.1', b: '2.0.0', c: '3.0.0' } })).missing, []);
  assert.equal(dependencyState(path.join(tempRoot, 'nowhere')).lockfile, false);
});

test('install and Bun installer commands', () => {
  assert.deepEqual(installCommand(true), ['bun', 'install', '--frozen-lockfile', '--ignore-scripts']);
  assert.deepEqual(installCommand(false), ['npm', 'ci', '--ignore-scripts']);
  assert.match(bunInstallCommand('linux').display, /curl -fsSL https:\/\/bun\.sh\/install \| bash/);
  assert.match(bunInstallCommand('win32').display, /irm bun\.sh\/install\.ps1 \| iex/);
});

test('diagnose: Bun missing is a warning with an installer fix that never runs by itself; no node_modules fails', () => {
  const root = fakeRoot();
  const report = diagnose({ root, env: {}, platform: 'linux', run: probeWith(['bun']), firefox: noFirefox });
  const byId = Object.fromEntries(report.checks.map((check) => [check.id, check]));
  // the launcher's own runtime is always found; under Bun the bun probe is skipped
  if (!process.versions.bun) {
    assert.equal(byId.bun.status, 'warn');
    assert.equal(byId.bun.fix.auto, false);
    assert.deepEqual(byId.deps.fix.argv, ['npm', 'ci', '--ignore-scripts']);
  }
  assert.equal(byId.deps.status, 'fail');
  assert.equal(byId.firefox.status, 'info');
  assert.equal(byId.build.status, 'info');
  assert.equal(summarize(report.checks).ready, false);
});

test('diagnose: a Node version other than .nvmrc is a warning; missing Python fails', () => {
  const root = fakeRoot({ installed: { a: '1.0.1', b: '2.0.0' }, nvmrc: '20' });
  const report = diagnose({ root, env: { NVM_DIR: '/x' }, platform: 'linux', run: probeWith(['python3']), firefox: noFirefox });
  const byId = Object.fromEntries(report.checks.map((check) => [check.id, check]));
  assert.equal(byId.node.status, 'warn');
  assert.equal(byId.node.hint, 'nvm install && nvm use');
  assert.equal(byId.python.status, 'fail');
  assert.equal(byId.deps.status, 'ok');
  assert.match(byId.deps.detail, /optional not installed: c/);
});

test('next steps lead with Bun, or npm without it', () => {
  assert.equal(nextSteps({ bun: '1.5.0' })[0][0], 'bun run check');
  assert.equal(nextSteps({ bun: null })[0][0], 'npm run check');
});

test('lg setup options parse; doctor and init are aliases', () => {
  assert.deepEqual(parseArgs(['doctor', '--check']).command, 'setup');
  assert.equal(parseArgs(['init']).command, 'setup');
  const { options } = parseArgs(['setup', '-y', '--install-bun']);
  assert.equal(options.yes, true);
  assert.equal(options.installBun, true);
});

test('runSetup: --check only reports; --yes runs automatic fixes and leaves the Bun installer alone', async () => {
  const marker = path.join(tempRoot, 'ran.txt');
  const write = (tag) => [process.execPath, '-e', `require('fs').appendFileSync(${JSON.stringify(marker)}, ${JSON.stringify(tag + '\n')})`];
  let fixed = false;
  const report = () => ({
    version: '1.2.3', runtime: { launcher: 'node', platform: 'linux-x64' }, found: { bun: null }, nvmrc: '22',
    checks: [
      { id: 'bun', label: 'Bun', status: 'warn', detail: 'not found', fix: { title: 'Install Bun', argv: write('bun'), display: 'install bun', auto: false, network: true } },
      fixed ? { id: 'deps', label: 'dependencies', status: 'ok', detail: 'match' }
        : { id: 'deps', label: 'dependencies', status: 'fail', detail: 'not installed', fix: { title: 'Install', argv: write('deps'), display: 'install deps', auto: true, network: true } },
    ],
  });
  const diagnoseFn = () => { const r = report(); if (fs.existsSync(marker)) fixed = true; return fixed ? report() : r; };

  let c = capture();
  assert.equal(await runSetup({ term: c.term, options: { check: true } }, { diagnoseFn, interactive: false }), false);
  assert.ok(!fs.existsSync(marker));
  assert.match(c.text(), /1 to fix before the gate can run/);

  c = capture();
  assert.equal(await runSetup({ term: c.term, options: { yes: true } }, { diagnoseFn, interactive: false }), true);
  assert.deepEqual(fs.readFileSync(marker, 'utf8').trim().split('\n'), ['deps']);
  assert.match(c.text(), /Install Bun: install bun/);
  assert.match(c.text(), /Ready\./);
  assert.match(c.text(), /npm run check/);

  c = capture();
  assert.equal(await runSetup({ term: c.term, options: { json: true, check: true } }, { diagnoseFn, interactive: false }), true);
  assert.equal(JSON.parse(c.text()).summary.ready, true);
});
