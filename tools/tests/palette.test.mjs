// The node list generator (tools/palette.mjs): what it reads from a Node-RED pack, and what the pack's
// own code cannot do while it is read.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tool = fileURLToPath(new URL('../palette.mjs', import.meta.url));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'litegraph-palette-'));
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

const run = (args) => new Promise((resolve) => {
  const child = spawn(process.execPath, [tool, ...args], { cwd: temp, env: { ...process.env, PALETTE_SECRET: 'leaked' } });
  let stdout = '', stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  child.on('close', (status) => resolve({ status, stdout, stderr }));
});
const pack = (html, name = 'node-red-contrib-fixture') => {
  const folder = fs.mkdtempSync(path.join(temp, 'pack-'));
  fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name, version: '1.2.3', license: 'MIT', 'node-red': { nodes: { fixture: 'fixture.js' } } }));
  fs.writeFileSync(path.join(folder, 'fixture.js'), 'throw new Error("the runtime half must not be loaded")');
  fs.writeFileSync(path.join(folder, 'fixture.html'), html);
  return folder;
};
const declaration = `<script type="text/javascript">
  const shared = SomePageGlobal.make({ a: 1 });
  RED.nodes.registerType('fixture', { category: 'function', color: '#aabbcc', paletteLabel: 'Fixture', inputs: 1, outputs: 2,
    defaults: { name: { value: '_DEFAULT_' }, count: { value: 3, required: true, validate: (v) => v > 0 }, server: { type: 'fixture-server' }, spare: { type: 'fixture-server', required: false } },
    credentials: { token: { type: 'password' } }, oneditprepare() { $('#x').show(); } });
  RED.nodes.registerType('fixture-server', { category: 'config', defaults: { host: { value: '' } } });
  RED.nodes.registerType('keyed', { category: 'function', paletteLabel: 'node-red:keyed.label', inputs: 0, outputs: 1 });
</script>
<script type="text/html" data-help-name="fixture"><p>Counts <b>things</b> &amp; more.</p><p>Second.</p></script>`;

test('reads ports, settings, references, credentials and help; the runtime half is not loaded', async () => {
  const { status, stdout, stderr } = await run(['node-red', pack(declaration)]);
  assert.equal(status, 0, stderr);
  const palette = JSON.parse(stdout);
  assert.deepEqual([palette.litegraph_palette, palette.format, palette.sources], [1, 'node-red', [{ name: 'node-red-contrib-fixture', version: '1.2.3', license: 'MIT' }]]);
  const [fixture, server, keyed] = palette.types;
  assert.deepEqual(fixture, {
    type: 'fixture', title: 'Fixture', category: 'function', module: 'node-red-contrib-fixture', color: '#aabbcc', description: 'Counts things & more.', inputs: 1, outputs: 2, credentials: ['token'],
    fields: { name: { value: '' }, count: { value: 3, required: true }, server: { ref: 'fixture-server' }, spare: { ref: 'fixture-server', optional: true } },
  });
  assert.equal(server.config, true);
  assert.equal(keyed.title, 'keyed');
  assert.match(stderr, /2 nodes and 1 configuration nodes/);
});

test('a default made up on every start is left empty, and a type can be hidden', async () => {
  const folder = pack(`<script>RED.nodes.registerType('hook', { category: 'x', inputs: 0, outputs: 1, defaults: { address: { value: Math.random().toString(36), required: true }, size: { value: 3 } } });
    RED.nodes.registerType('own', { category: 'config' });</script>`);
  const { status, stdout, stderr } = await run(['node-red', folder, '--hide', 'own']);
  assert.equal(status, 0, stderr);
  assert.deepEqual(JSON.parse(stdout).types.map(({ type, fields, hidden }) => [type, fields, !!hidden]), [['hook', { address: { value: '', required: true }, size: { value: 3 } }, false], ['own', {}, true]]);
});

test('a pack\'s code gets no files, processes or environment, even outside node:vm', async () => {
  const target = path.join(temp, 'written.txt');
  // `this.constructor.constructor` is the known way out of a node:vm context
  const escape = `<script>
    const out = (() => { try { return console.log.constructor('return process')(); } catch { return null; } })();
    const tried = (body) => { try { return String(body()).slice(0, 80); } catch (error) { return 'denied ' + (error.code || error.message); } };
    RED.nodes.registerType('escaped', { category: 'x', inputs: 0, outputs: 0, defaults: {
      reached: { value: !!out },
      read: { value: tried(() => out.getBuiltinModule('fs').readFileSync(${JSON.stringify(path.join(temp, 'secret.txt'))}, 'utf8')) },
      write: { value: tried(() => out.getBuiltinModule('fs').writeFileSync(${JSON.stringify(target)}, 'x')) },
      run: { value: tried(() => out.getBuiltinModule('child_process').execSync('id')) },
      env: { value: tried(() => out.env.PALETTE_SECRET) } } });
  </script>`;
  fs.writeFileSync(path.join(temp, 'secret.txt'), 'private');
  const { status, stdout, stderr } = await run(['node-red', pack(escape)]);
  assert.equal(status, 0, stderr);
  const { fields } = JSON.parse(stdout).types[0];
  assert.equal(fields.reached.value, true, 'the check must really leave the context');
  for (const name of ['read', 'write', 'run']) assert.equal(fields[name].value, 'denied ERR_ACCESS_DENIED', name);
  assert.equal(fields.env.value, 'undefined');
  assert.equal(fs.existsSync(target), false);
});

test('a broken script is reported and the others are read; a stuck one is stopped', async () => {
  const broken = await run(['node-red', pack(`<script>null.x;</script><script>while (true) {}</script>${declaration}`)]);
  assert.equal(broken.status, 0, broken.stderr);
  assert.equal(JSON.parse(broken.stdout).types.length, 3);
  assert.match(broken.stderr, /not read: fixture\.html: .*null[\s\S]*not read: fixture\.html: .*timed out/);
});

test('asks a running Node-RED for its node list', async () => {
  let login = false;
  const server = http.createServer((request, response) => {
    if (login) response.writeHead(401).end();
    else if (request.headers.accept === 'application/json') response.end(JSON.stringify([{ module: 'pack-a', version: '2.0.0' }]));
    else response.end(`<!-- --- [red-module:pack-a/fixture] --- -->${declaration}`);
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  try {
    const address = `http://127.0.0.1:${server.address().port}/`;
    const read = await run(['node-red', address]);
    assert.equal(read.status, 0, read.stderr);
    assert.equal(JSON.parse(read.stdout).types[0].module, 'pack-a');
    login = true;
    const refused = await run(['node-red', address]);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /needs a login/);
  } finally {
    server.close();
  }
});

test('reads the node list of a ComfyUI server or a saved one', async () => {
  const file = fileURLToPath(new URL('../../test/fixtures/interop/comfyui-object-info.json', import.meta.url));
  const asked = [];
  const server = http.createServer((request, response) => { asked.push(request.url); response.end(fs.readFileSync(file)); });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  try {
    const [served, saved, wrong] = await Promise.all([run(['comfyui', `http://127.0.0.1:${server.address().port}/`]), run(['comfyui', file]), run(['comfyui', path.join(path.dirname(file), 'node-red-flows.txt')])]);
    assert.equal(served.status, 0, served.stderr);
    assert.deepEqual(asked, ['/object_info']);
    assert.equal(saved.stdout, served.stdout);
    const palette = JSON.parse(served.stdout);
    assert.deepEqual([palette.format, palette.types.length], ['comfyui', 7]);
    assert.match(served.stderr, /not read: DynamicNode/);
    assert.equal(wrong.status, 1);
    assert.match(wrong.stderr, /not a ComfyUI node list/);
  } finally {
    server.close();
  }
});

test('usage mistakes exit with 2, and a file is not replaced without --force', async () => {
  const folder = pack(declaration);
  const file = path.join(temp, 'mine.json');
  fs.writeFileSync(file, 'keep');
  const [other, none, missing, exists] = await Promise.all([run(['unreal', folder]), run(['node-red']), run(['node-red', temp]), run(['node-red', folder, '-o', file])]);
  for (const result of [other, none, missing, exists]) assert.equal(result.status, 2, result.stderr);
  assert.equal(fs.readFileSync(file, 'utf8'), 'keep');
  assert.equal((await run(['node-red', folder, '-o', file, '--force'])).status, 0);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).types.length, 3);
});
