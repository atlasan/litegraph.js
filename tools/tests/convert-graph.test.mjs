// The graph file converter (tools/convert-graph.mjs): files to LiteGraph and back, the report,
// refusals and exit codes. Uses the built library.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const tool = path.join(root, 'tools', 'convert-graph.mjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'litegraph-convert-'));
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

const folder = () => fs.mkdtempSync(path.join(temp, 'case-'));
const run = (cwd, args, input) => spawnSync(process.execPath, [tool, ...args], { cwd, input, encoding: 'utf8' });
const json = (...file) => JSON.parse(fs.readFileSync(path.join(...file), 'utf8'));
const save = (dir, name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value));

const flow = (extra = {}) => [
  { id: 'a1', type: 'inject', name: 'Start', x: 100, y: 60, wires: [['b1']], ...extra },
  { id: 'b1', type: 'debug', name: 'Show', x: 300, y: 60, wires: [] },
];
const card = (id, x) => ({ id, type: 'text', text: id, x, y: 0, width: 250, height: 120 });
const board = { nodes: [card('a', 0), card('b', 400)], edges: [{ id: 'e', fromNode: 'a', toNode: 'b' }] };

test('a file becomes a LiteGraph file and, edited, the other editor\'s file again', () => {
  const dir = folder();
  save(dir, 'flows.json', flow());
  const read = run(dir, ['flows.json', '-o', 'graph.litegraph.json']);
  assert.equal(read.status, 0, read.stderr);
  assert.equal(read.stdout, '');
  assert.match(read.stderr, /flows\.json: node-red → litegraph, 2 nodes, 1 wire, /);
  const document = json(dir, 'graph.litegraph.json');
  assert.deepEqual(document.nodes.map((node) => node.type), ['interop/node-red', 'interop/node-red']);
  assert.equal(document.links.length, 1);
  assert.equal(run(dir, ['graph.litegraph.json', '-o', 'same.json']).status, 0);
  assert.deepEqual(json(dir, 'same.json'), flow());
  document.nodes[0].title = 'Go';
  save(dir, 'graph.litegraph.json', document);
  const back = run(dir, ['graph.litegraph.json']);
  assert.deepEqual(JSON.parse(back.stdout), [{ ...flow()[0], name: 'Go' }, flow()[1]]);
});

test('several files go to a folder by name; existing files are kept without --force', () => {
  const dir = folder();
  save(dir, 'flows.json', flow());
  save(dir, 'plan.canvas', board);
  assert.equal(run(dir, ['flows.json', 'plan.canvas', '-d', 'out']).status, 0);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'out')).sort(), ['flows.litegraph.json', 'plan.litegraph.json']);
  assert.equal(run(dir, ['out/flows.litegraph.json', 'out/plan.litegraph.json', '-d', 'back']).status, 0);
  assert.deepEqual(json(dir, 'back', 'plan.canvas'), board);
  save(dir, 'mine.json', { mine: true });
  const refused = run(dir, ['flows.json', '-o', 'mine.json']);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /mine\.json exists \(--force/);
  assert.deepEqual(json(dir, 'mine.json'), { mine: true });
  assert.equal(run(dir, ['flows.json', '-o', 'mine.json', '--force']).status, 0);
  assert.equal(json(dir, 'mine.json').nodes.length, 2);
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.endsWith('.tmp')), []);
  fs.mkdirSync(path.join(dir, 'other'));
  save(dir, 'other/flows.json', flow());
  const twice = run(dir, ['flows.json', 'other/flows.json', '-d', 'both', '--force']);
  assert.equal(twice.status, 1);
  assert.match(twice.stderr, /already written from another source/);
});

test('credentials are removed unless they are asked for', () => {
  const dir = folder();
  const secret = flow({ apiKey: 'k-123' });
  const clean = run(dir, ['-', '--to', 'node-red'], JSON.stringify(secret));
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(JSON.parse(clean.stdout)[0].apiKey, '');
  assert.match(clean.stderr, /Credentials were removed from Start/);
  assert.deepEqual(JSON.parse(run(dir, ['-', '--to', 'node-red', '--keep-secrets'], JSON.stringify(secret)).stdout), secret);
});

test('--check writes nothing and --json is one report per file', () => {
  const dir = folder();
  save(dir, 'flows.json', flow());
  save(dir, 'bad.json', { hello: '\u001b[31m' });
  const result = run(dir, ['flows.json', 'bad.json', 'missing.json', '--check', '--json', '-d', 'out']);
  assert.equal(result.status, 1);
  const [good, bad, missing] = JSON.parse(result.stdout);
  assert.deepEqual([good.ok, good.from, good.to, good.output, good.counts.nodes], [true, 'node-red', 'litegraph', null, 2]);
  assert.equal(bad.issues[0].code, 'unknown-format');
  assert.equal(missing.issues[0].code, 'file');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['bad.json', 'flows.json']);
});

test('what cannot be converted says why', () => {
  const dir = folder();
  save(dir, 'flows.json', flow());
  save(dir, 'own.json', { last_node_id: 1, last_link_id: 0, nodes: [{ id: 1, type: 'basic/const', pos: [0, 0] }], links: [], version: 0.4 });
  const fails = (args, status, pattern) => {
    const result = run(dir, args);
    assert.equal(result.status, status, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, pattern);
  };
  fails(['flows.json', '--to', 'n8n'], 1, /no counterpart in n8n/);
  fails(['own.json'], 1, /no nodes of another editor/);
  fails(['flows.json', '--set', 'LiteGraph.Loader.MaxNodes=1'], 1, /more than 1 \(LiteGraph\.Loader\.MaxNodes\)/);
  fails(['flows.json', '--to', 'unreal'], 2, /can be read, but not written/);
  fails(['flows.json', '--from', 'nope'], 2, /no such format/);
  fails(['flows.json', '--set', 'nope=1'], 2, /no such setting/);
  fails(['flows.json', '--set', 'LiteGraph.Loader.MaxNodes=many'], 2, /must be a number/);
  fails(['flows.json', 'own.json'], 2, /--out-dir/);
  fails([], 2, /no file given/);
  fails(['--bogus'], 2, /bogus/);
});

test('--list names the formats; lg convert is the same command', () => {
  const listed = run(root, ['--list', '--json']);
  const formats = JSON.parse(listed.stdout);
  assert.ok(['node-red', 'fbp', 'khr-interactivity', 'comfyui'].every((id) => formats.some((format) => format.id === id)));
  assert.deepEqual(formats.filter((format) => !format.write).map((format) => format.id), ['unreal']);
  const launcher = spawnSync(process.execPath, [path.join(root, 'tools', 'lg', 'lg.mjs'), 'convert', '--list', '--json'], { encoding: 'utf8' });
  assert.equal(launcher.stdout, listed.stdout);
});
