// Node inventory: every registered type has an owner and a disposition, and keeps the slots,
// defaults and results that saved graphs rely on. Runs against build/litegraph_nodejs.full.js.
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { loadCatalog } from '../node-reference.mjs';
import { captureBaseline, compareBaseline, readBaseline, readInventory, reconcile, scanRegistrations } from '../node-inventory.mjs';
import { compareHosts, encodeValue } from '../node-results.mjs';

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

test('the browser comparison allows the last digits of a number and nothing else', () => {
    assert.deepEqual(compareHosts({ a: [Math.sin(1)] }, { a: [Math.sin(1) + 1e-16] }), []);
    assert.deepEqual(compareHosts({ a: [1, 'x'] }, { a: [1.0001, 'x'] }), ['a.0: 1 and 1.0001']);
    assert.deepEqual(compareHosts({ a: null }, { a: { $: 'undefined' } }), ['a: null and {"$":"undefined"}']);
    assert.deepEqual(compareHosts({ a: [] }, { a: [0] }), ['a.0: undefined and 0']);
});

test('the compatibility page names everything that is not fully checked', () => {
    const page = fs.readFileSync(new URL('../../docs/compatibility.md', import.meta.url), 'utf8');
    const section = page.slice(page.indexOf('## What is not verified'), page.indexOf('## Rules for changes'));
    const inventory = readInventory();
    const packs = Object.entries(inventory.packs).filter(([, entry]) => entry.evidence && entry.evidence !== 'tested').map(([id]) => id);
    const families = Object.entries(inventory.unbundled).filter(([, entry]) => entry.evidence === 'source-only').map(([type]) => `${type.split('/')[0]}/*`);
    assert.deepEqual([...packs, ...new Set(families)].filter((name) => !section.includes(`\`${name}\``)), []);
});
