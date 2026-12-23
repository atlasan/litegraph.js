import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bundlePath } from '../local-build.mjs';

// A saved graph (tools/fixtures/headless/clock-graph.json: time, arithmetic, a running total and a
// subgraph) stepped on a host clock (graph.setClock, graph.step) gives the same lines from the
// headless entry, ESM and CommonJS, as from the existing Node entries.
const fixtures = fileURLToPath(new URL('../fixtures/headless/', import.meta.url));
const expected = fs.readFileSync(path.join(fixtures, 'clock-graph.expected.jsonl'), 'utf8').trim().split('\n');

function run(bundle) {
  // one process per bundle: every bundle shares the one LiteGraph of its realm
  const result = spawnSync(process.execPath, [path.join(fixtures, 'run.mjs'), bundlePath(bundle)], { encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, `${bundle}: ${result.stderr}`);
  return result.stdout.trim().split('\n');
}

for (const bundle of ['build/litegraph.headless.js', 'build_node/litegraph.headless.cjs', 'build_node/litegraph.cjs', 'build/litegraph.full.js']) {
  test(`the saved clock graph runs deterministically from ${bundle}`, () => {
    assert.deepEqual(run(bundle), expected);
  });
}

test('the golden lines follow the host clock, not the wall clock', () => {
  const lines = expected.map((line) => JSON.parse(line));
  assert.equal(lines.length, 12);
  lines.forEach((line, index) => {
    assert.equal(line.time, index * 0.125); // the first step has dt 0, then 125 ms per step
    assert.deepEqual(line.outputs.Time, [index * 125, index * 0.125]);
    assert.deepEqual(line.outputs.Wave, [index * 0.5]); // the inner graph reads the same timing
  });
  assert.deepEqual(lines.at(-1).outputs['Running total'], [16.5]);
});

test('defineNodeType builds the same node, controls and saved values without widget classes', () => {
  const code = `
    for (const level of ['log', 'info', 'debug', 'warn']) console[level] = () => {};
    const { LiteGraph, LGraph } = require(process.argv[1]);
    LiteGraph.defineNodeType('t/n', { display_name: 'N',
      properties: { a: { default: 1, type: 'number' }, m: { default: 'x', values: ['x', 'y'] }, s: 2 },
      inputs: [{ name: 'a', type: 'number', property: 'a' }, { name: 'm', type: 'string', property: 'm' }, { name: 's', type: 'number', property: 's', widget: 'slider' }],
      outputs: [{ name: 'out', type: 'number' }] }, { onExecute() { this.sum = this.getInputOrProperty('a') + this.getInputOrProperty('s'); } });
    const graph = new LGraph(); const node = LiteGraph.createNode('t/n'); graph.add(node); node.setProperty('a', 5);
    const loaded = new LGraph(JSON.parse(JSON.stringify(graph.serialize())))._nodes[0]; loaded.onExecute();
    const saved = loaded.serialize();
    process.stdout.write(JSON.stringify({ check: LiteGraph.checkNodeDefinition('t/n'), result: loaded.sum, inputs: saved.inputs, controls: loaded.widgets.map((w) => [w.name, w.type, w.value]), properties: saved.properties }));
    process.exit(0);`;
  const [headless, full] = ['build_node/litegraph.headless.cjs', 'build_node/litegraph.cjs'].map((bundle) => {
    const result = spawnSync(process.execPath, ['-e', code, bundlePath(bundle)], { encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  });
  assert.deepEqual(headless, full);
  assert.deepEqual([headless.check, headless.result, headless.controls.map((c) => c[2]), headless.properties], [[], 7, [5, 'x', 2], { a: 5, m: 'x', s: 2 }]);
});
