// Node inventory: every registered type has an owner and a disposition, and keeps the slots,
// defaults and results that saved graphs rely on. Runs against build/litegraph_nodejs.full.js.
import test from 'node:test';
import assert from 'node:assert/strict';

import { loadCatalog } from '../node-reference.mjs';
import { captureBaseline, compareBaseline, encodeValue, readBaseline, readInventory, reconcile, scanRegistrations } from '../node-inventory.mjs';

for (const level of ['log', 'info', 'debug', 'warn', 'error']) console[level] = () => {}; // failures are asserted below
const catalog = await loadCatalog();
const baseline = readBaseline();

test('every registration in the bundle and the sources is in the inventory', () => {
    assert.deepEqual(reconcile(readInventory(), catalog.LiteGraph), []);
});

test('every pack declares the tier the inventory gives it', () => {
    const { packs } = readInventory();
    for (const manifest of catalog.LiteGraph.packs.list()) assert.equal(manifest.tier, packs[manifest.id]?.tier, manifest.id);
});

test('the inventory reports a type, a pack or a source registration it does not know', () => {
    const inventory = readInventory();
    delete inventory.packs['litegraph/logic'];
    delete inventory.unbundled['mysql/query'];
    inventory.types['math/gone'] = { tier: 'essential' };
    const problems = reconcile(inventory, catalog.LiteGraph).join('\n');
    assert.match(problems, /logic\/AND: pack litegraph\/logic has no inventory entry/);
    assert.match(problems, /mysql\/query: registered in .*nodejs_mysql\.js but in no bundle/);
    assert.match(problems, /math\/gone: exception for a type that is not registered/);
});

test('commented-out registrations are not counted', () => {
    assert.deepEqual(scanRegistrations('// registerNodeType("a/b", X);\n/* registerNodeType("a/c", X); */\nregisterNodeType( "a/d", X);'), ['a/d']);
});

test('types from before the node baseline keep their slots, defaults and results', async () => {
    assert.equal(Object.keys(baseline).length, 275);
    assert.deepEqual(compareBaseline(baseline, await captureBaseline(catalog)), []);
});

test('the comparison allows additions and reports changes', () => {
    const contract = (extra) => ({ 'a/b': { inputs: [['in', 'number']], outputs: [['out', 'number']], properties: { k: 1 }, widgets: [], mode: 0, results: [{ outputs: [1] }], ...extra } });
    const added = contract({ inputs: [['in', 'number'], ['min', 'number']], outputs: [['out', 'number'], ['valid', 'boolean']], properties: { k: 1, m: 0 }, results: [{ outputs: [1, true] }] });
    assert.deepEqual(compareBaseline(contract(), added), []);
    assert.equal(compareBaseline(contract(), {}).length, 1);
    assert.equal(compareBaseline(contract(), contract({ inputs: [['min', 'number'], ['in', 'number']] })).length, 1);
    assert.equal(compareBaseline(contract(), contract({ properties: { k: 2 } })).length, 1);
    assert.equal(compareBaseline(contract(), contract({ results: [{ outputs: [2] }] })).length, 1);
    assert.notDeepEqual(encodeValue(-0), encodeValue(0));
});
