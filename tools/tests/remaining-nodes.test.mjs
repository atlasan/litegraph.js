// Every node type of the full bundle explains itself, belongs to the right pack and takes nothing
// from the machine until it is used. The Essential families have their own tests in
// test/essential-nodes.test.js; runtime behaviour per family is in test/*-authoring.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';

import { loadCatalog, withBrowserStubs } from '../node-reference.mjs';
import { dispositionOf, readInventory } from '../node-inventory.mjs';

for (const level of ['log', 'info', 'debug', 'warn', 'error']) console[level] = () => {}; // failures are asserted below
const { LiteGraph, LGraph } = await loadCatalog();
const inventory = readInventory();
const types = Object.keys(LiteGraph.registered_node_types);
const packOf = (type) => LiteGraph.getNodeDefinition(type).pack?.id;
const remaining = types.filter((type) => dispositionOf(inventory, type, packOf(type)).tier !== 'essential');

test('every type publishes what it builds, and explains it', async () => {
    assert.ok(remaining.length > 190, `${remaining.length} types`);
    const problems = [];
    await withBrowserStubs(() => {
        for (const type of remaining) {
            const def = LiteGraph.getNodeDefinition(type);
            const say = (text) => problems.push(`${type}: ${text}`);
            LiteGraph.checkNodeDefinition(type).forEach(say);
            for (const part of ['title', 'description', 'usage']) if (!(def[part]?.length > 1)) say(`no ${part}`);
            if (!def.examples.length) say('no example');
            if (!def.search_aliases.length) say('no other name to find it by');
            if (!def.inputs || !def.outputs) say('slots are not declared');
            for (const slot of [...(def.inputs ?? []), ...(def.outputs ?? [])]) if (!slot.tooltip) say(`slot "${slot.name}" has no tooltip`);
            for (const [name, info] of Object.entries(def.properties ?? {})) if (!info.description) say(`property ${name} has no description`);
        }
    });
    assert.deepEqual(problems, []);
});

test('optional slots in a definition are those the node offers', async () => {
    const problems = [];
    await withBrowserStubs(() => {
        for (const type of remaining) {
            const def = LiteGraph.getNodeDefinition(type);
            const node = LiteGraph.createNode(type);
            for (const [list, offered] of [['inputs', node.onGetInputs?.()], ['outputs', node.onGetOutputs?.()]]) {
                const known = new Set((node[list] ?? []).map((slot) => slot.name));
                const expected = (offered ?? []).map(([name]) => name).filter((name) => !known.has(name)).sort();
                const declared = def[list].filter((slot) => slot.optional).map((slot) => slot.name).sort();
                if (JSON.stringify(expected) !== JSON.stringify(declared)) problems.push(`${type} ${list}: offers ${expected}, declares ${declared}`);
            }
        }
    });
    assert.deepEqual(problems, []);
});

test('worked examples give the results they show', async () => {
    const problems = [];
    let count = 0;
    const plain = (value) => (ArrayBuffer.isView(value) ? Array.from(value, (v) => Number(v.toFixed(6))) : value);
    await withBrowserStubs(() => {
        for (const type of remaining) {
            for (const example of LiteGraph.getNodeDefinition(type).examples) {
                if (typeof example === 'string') continue;
                count++;
                const graph = new LGraph();
                const node = graph.add(LiteGraph.createNode(type));
                for (const [name, value] of Object.entries(example.properties ?? {})) node.setProperty(name, value);
                for (const [name, value] of Object.entries(example.inputs ?? {})) {
                    const source = graph.add(LiteGraph.createNode('basic/data'));
                    const slot = node.findInputSlot(name);
                    source.outputs[0].type = node.inputs[slot].type;
                    assert.ok(source.connect(0, node, slot), `${type}: ${name} connects`);
                    source.setOutputData(0, structuredClone(value));
                }
                node.doExecute();
                for (const [name, value] of Object.entries(example.outputs)) {
                    const result = plain(node.getOutputData(node.findOutputSlot(name)));
                    if (JSON.stringify(result) !== JSON.stringify(value)) problems.push(`${type} ${name}: ${JSON.stringify(result)} instead of ${JSON.stringify(value)}`);
                }
            }
        }
    });
    assert.deepEqual(problems, []);
    assert.ok(count >= 18, `${count} worked examples`);
});

test('mixed packs are split by purpose and keep their type names', () => {
    const owned = (id) => types.filter((type) => packOf(type) === `litegraph/${id}`).sort();
    assert.deepEqual(owned('browser'), ['basic/alert', 'basic/download', 'basic/file']);
    assert.deepEqual(owned('scripting'), ['basic/script', 'objects/evaluate', 'objects/event_function', 'objects/method_widget']);
    assert.deepEqual(owned('math-tools'), ['math/average', 'math/formula', 'math/noise', 'math/smoothstep', 'math/spikes', 'math/tendTo']);
    assert.deepEqual(owned('object-tools'), ['objects/json_editor', 'objects/properties', 'objects/property_widget']);
    assert.deepEqual(owned('color'), ['color/palette']);
    assert.equal(types.filter((type) => type.startsWith('math3d/') && packOf(type) !== 'litegraph/math3d').length, 0);
    assert.equal(LiteGraph.getNodeDefinition('basic/alert').execution.default_mode, LiteGraph.ON_EVENT);
    assert.equal(LiteGraph.getNodeDefinition('math/noise').execution.pure, true);
    // a type of a pack has its tier, except those kept only for saved graphs
    for (const type of remaining) {
        const pack = packOf(type);
        if (inventory.types[type]?.tier === 'compatibility') continue;
        assert.equal(LiteGraph.packs.get(pack).tier, dispositionOf(inventory, type, pack).tier, type);
    }
});

test('a flavour offers the new packs wherever it offered their types before', () => {
    const flavor = (id) => new Set(LiteGraph.packs.listFlavors().find((entry) => entry.id === id).packs);
    const split = { basic: ['browser', 'scripting'], math: ['math-tools', 'math3d'], objects: ['object-tools', 'scripting'], graphics: ['color'] };
    for (const id of ['scripting', 'media', 'web']) {
        const packs = flavor(id);
        for (const [from, added] of Object.entries(split)) {
            if (packs.has(`litegraph/${from}`)) for (const pack of added) assert.ok(packs.has(`litegraph/${pack}`), `${id} has ${pack}`);
        }
    }
});

test('specialist types say what they need, and a graph reports what is missing', () => {
    const free = new Set([ // specialist by purpose, with no host requirement of their own
        'basic/script', 'objects/evaluate', 'objects/event_function', 'objects/method_widget',
    ]);
    const silent = remaining.filter((type) => dispositionOf(inventory, type, packOf(type)).tier === 'specialist'
        && !free.has(type) && !LiteGraph.getNodeDefinition(type).capabilities.length);
    assert.deepEqual(silent, []);
    const graph = new LGraph();
    const missing = (type) => {
        graph.clear();
        graph.add(new LiteGraph.registered_node_types[type]());
        return graph.checkCapabilities({ runtime: new Set(['node', 'sys', 'network']) }).map((issue) => issue.capability).sort();
    };
    assert.deepEqual(missing('basic/alert'), ['browser', 'dom']);
    assert.deepEqual(missing('input/gamepad'), ['browser']);
    assert.deepEqual(missing('basic/file'), []);
    assert.deepEqual(missing('sys/fileRead'), []);
});

test('creating, adding and removing a node opens no device, connection or process', async () => {
    const used = [];
    const trap = (name) => function trapped() { used.push(`${current}: ${name}`); throw new Error(`${name} is not allowed here`); };
    let current = '';
    const replaced = {
        fetch: trap('fetch'), WebSocket: trap('WebSocket'), RTCPeerConnection: trap('RTCPeerConnection'), EventSource: trap('EventSource'), alert: trap('alert'),
        navigator: { userAgent: 'test', platform: 'test', getGamepads: () => [], requestMIDIAccess: trap('requestMIDIAccess'), mediaDevices: { getUserMedia: trap('getUserMedia') } },
    };
    const saved = Object.fromEntries(Object.keys(replaced).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    for (const [key, value] of Object.entries(replaced)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    const before = process.getActiveResourcesInfo().length;
    try {
        await withBrowserStubs(() => {
            for (const type of types) {
                current = type;
                const graph = new LGraph();
                const node = LiteGraph.createNode(type);
                assert.ok(node, `${type} is created`);
                try { graph.add(node); graph.remove(node); } catch { /* a trap recorded it */ }
            }
        });
        await new Promise((resolve) => setTimeout(resolve, 20));
        assert.deepEqual(used, []);
        assert.ok(process.getActiveResourcesInfo().length <= before + 1, `open handles: ${process.getActiveResourcesInfo()}`);
    } finally {
        for (const [key, desc] of Object.entries(saved)) if (desc) Object.defineProperty(globalThis, key, desc); else delete globalThis[key];
    }
});

test('search finds a node by the title it shows on the canvas', () => {
    const lost = Object.entries(LiteGraph.registered_node_types).filter(([type, node]) => {
        const def = LiteGraph.getNodeDefinition(type);
        return !def.hidden && node.title && node.title !== def.title && !LiteGraph.nodeSearch.search(node.title).slice(0, 8).some((found) => found.type === type);
    }).map(([type, node]) => `${type}: ${node.title}`);
    assert.deepEqual(lost, []);
});

test('open(id) adds late types to a pack that was closed', () => {
    class Late { constructor() { this.addOutput('out', 'number'); } }
    LiteGraph.packs.open('litegraph/color');
    try { LiteGraph.registerNodeType('late-test/late', Late); } finally { LiteGraph.packs.close('litegraph/color'); }
    try {
        assert.equal(packOf('late-test/late'), 'litegraph/color');
        assert.throws(() => LiteGraph.packs.open('nobody/none'), /Unknown pack/);
    } finally { LiteGraph.unregisterNodeType('late-test/late'); }
});
