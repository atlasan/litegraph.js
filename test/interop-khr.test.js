// Behaviour graphs of glTF files: KHR_interactivity read, edited and written.
import fs from 'node:fs';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/lgraphcanvas.js';
import { registerInterop } from '../src/extensions/interop.js';
import { Interop } from '../src/extensions/interop_core.js';
import { khrInteractivityPalette } from '../src/extensions/interop_khr.js';

const id = 'khr-interactivity';
/** On start a counter goes up by the sum of two numbers, a log says it, and a wheel turns. */
const behaviour = () => ({
    types: [{ signature: 'float' }, { signature: 'int' }, { signature: 'float3' }, { signature: 'bool' }],
    variables: [{ type: 0, value: [1.5], name: 'speed' }, { type: 1, value: [0], name: 'count' }, { type: 1 }],
    events: [{ id: 'checkout', values: { variant: { type: 1, value: [-1] } } }, {}],
    declarations: [{ op: 'event/onStart' }, { op: 'variable/get' }, { op: 'math/add' }, { op: 'variable/set' }, { op: 'debug/log' }, { op: 'pointer/set' }, { op: 'event/send' }],
    nodes: [
        { declaration: 0, flows: { out: { node: 3, socket: 'in' } } },
        { declaration: 1, configuration: { variable: { value: [1] } } },
        { declaration: 2, values: { a: { node: 1, socket: 'value' }, b: { type: 1, value: [2] } } },
        { declaration: 3, configuration: { variables: { value: [1] } }, values: { 1: { node: 2 } }, flows: { out: { node: 4 } } },
        { declaration: 4, configuration: { severity: { value: [0] }, message: { value: ['count is {n}, {{not}} a socket'] } }, values: { n: { node: 1, socket: 'value' } }, flows: { out: { node: 5, socket: 'in' } } },
        { declaration: 5, configuration: { pointer: { value: ['/nodes/[wheel]/scale'] }, type: { value: [2] } }, values: { wheel: { type: 1, value: [3] }, value: { type: 2, value: [1, 2, 3] } }, flows: { err: { node: 6 } } },
        { declaration: 6, configuration: { event: { value: [0] } }, values: { variant: { type: 1 } } },
    ],
});
const gltf = (graph = behaviour()) => ({
    asset: { version: '2.0', generator: 'test' }, extensionsUsed: ['KHR_interactivity'],
    extensions: { KHR_interactivity: { graphs: [graph], graph: 0 } },
    nodes: [{ name: 'wheel', extras: { apiKey: 'pw-1' } }],
});

let graph;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    registerInterop();
});
beforeEach(() => { graph = new LGraph(); });

const load = (json, options) => Interop.load(graph, JSON.stringify(json), options);
const write = (options = {}) => {
    const result = Interop.write(graph, { format: id, ...options });
    return { ...result, json: result.ok ? JSON.parse(result.text) : null, codes: result.issues.map((issue) => issue.code) };
};
const node = (type) => graph._nodes.find((entry) => entry.interop.type === type);
const slots = (list) => (list ?? []).map((slot) => [slot.name, slot.type]);
const connect = (from, output, to, input) => from.connect(from.findOutputSlot(output), to, to.findInputSlot(input));
const palette = () => Interop.addPalette(khrInteractivityPalette());
const create = (type) => Interop.create(graph, id, type, { pos: [0, 0] }).node;
/** the operation a place in the written list stands for */
const op = (json, at) => json.declarations[json.nodes[at].declaration].op;

describe('reading and writing', () => {
    test('a file, its extension and one graph come back equal, also after saving', () => {
        for (const [text, format] of [[gltf()], [{ graphs: [behaviour()] }], [behaviour()]].map(([json]) => [JSON.stringify(json, null, 2), Interop.detect(JSON.stringify(json))[0]])) {
            expect(format).toMatchObject({ id });
            graph = new LGraph();
            expect(Interop.load(graph, text, { keepSecrets: true }).inserted).toBe(true);
            const saved = new LGraph();
            saved.configure(JSON.parse(JSON.stringify(graph.serialize())));
            const result = Interop.write(saved, { format: id, verify: true });
            expect(result.text).toBe(text);
            expect(result.issues.filter((issue) => issue.code !== 'secrets-included')).toEqual([]);
        }
    });

    test('sockets have the type of the specification, the settings and the tables', () => {
        load(behaviour());
        const E = LiteGraph.EVENT;
        expect(slots(node('event/onStart').outputs)).toEqual([['out', E], ['event', 'ref']]);
        expect(slots(node('variable/get').outputs)).toEqual([['value', 'int']]);
        expect(slots(node('variable/set').inputs)).toEqual([['in', E], ['count', 'int']]);
        expect(slots(node('debug/log').inputs).map(([name]) => name)).toEqual(['in', 'n']);
        expect(slots(node('pointer/set').inputs)).toEqual([['in', E], ['value', 'float3'], ['wheel', 'int']]);
        expect(slots(node('event/send').inputs)).toEqual([['in', E], ['variant', 'int']]);
        expect(node('variable/get').properties).toEqual({ variable: 'count' });
        expect(node('pointer/set').properties).toEqual({ pointer: '/nodes/[wheel]/scale', type: 'float3', wheel: 3, value: [1, 2, 3] });
        expect(node('event/send').properties).toEqual({ event: 'checkout', variant: null });
        expect(graph._nodes.flatMap((entry) => entry.inputs ?? []).filter((slot) => slot.link != null)).toHaveLength(7);
    });

    test('variables that share a name, or have none, keep apart', () => {
        const json = behaviour();
        json.variables[1].name = 'speed';
        load(json);
        expect(node('variable/get').properties.variable).toBe('speed#1');
        expect(write().json).toEqual(json);
    });

    test('credentials in the file are emptied, and reported when kept', () => {
        expect(load(gltf()).issues.map((issue) => issue.code)).toContain('secrets-removed');
        expect(write().text).not.toContain('pw-1');
        graph = new LGraph();
        load(gltf(), { keepSecrets: true });
        expect(write().codes).toContain('secrets-included');
    });

    test('of several graphs the chosen one is shown, the others are kept', () => {
        const other = { declarations: [{ op: 'math/Pi' }], nodes: [{ declaration: 0 }] };
        const json = { graphs: [other, behaviour()], graph: 1 };
        expect(load(json).issues.map((issue) => issue.code)).toContain('more-graphs');
        expect(graph._nodes).toHaveLength(7);
        expect(write().json).toEqual(json);
    });

    test('an operation of another extension has the sockets its declaration lists', () => {
        const json = { types: [{ signature: 'ref' }], declarations: [{ op: 'event/onSelect', extension: 'KHR_node_selectability', outputValueSockets: { selectedNode: { type: 0 } } }, { op: 'flow/cancelDelay' }],
            nodes: [{ declaration: 0, flows: { out: { node: 1 } } }, { declaration: 1, values: { delay: { node: 0, socket: 'selectedNode' } } }] };
        expect(load(json).issues.map((issue) => issue.code)).toContain('unknown-types');
        expect(slots(node('event/onSelect').outputs)).toEqual([['out', LiteGraph.EVENT], ['selectedNode', 'ref']]);
        expect(write().json).toEqual(json);
    });

    test('damaged files are refused or read with a report, never thrown at the caller', () => {
        const bad = (change) => { const json = behaviour(); change(json); graph = new LGraph(); return load(json); };
        expect(bad((json) => { json.nodes[0].declaration = 99; }).ok).toBe(false);
        expect(bad((json) => { json.nodes[0].flows.out.node = 99; }).issues.map((issue) => issue.code)).toContain('broken-wires');
        expect(bad((json) => { json.nodes[1].configuration.variable.value = [99]; }).ok).toBe(true);
        expect(bad((json) => { delete json.types; }).ok).toBe(true);
        expect(bad((json) => { json.nodes[2].values = { __proto__: null, constructor: { type: 0 } }; }).ok).toBe(true);
        expect(Interop.detect('{"nodes":[],"declarations":[]}')).toEqual([]);
        expect(Interop.read('{"extensions":{"KHR_interactivity":{"graphs":[]}}}', { format: id }).issues.at(-1).message).toContain('no nodes');
    });
});

describe('editing', () => {
    test('what a damaged file gets repaired is said, and a sound file gets nothing', () => {
        const mend = (change) => {
            const json = behaviour();
            change(json);
            graph = new LGraph();
            const read = load(json);
            const result = write();
            return { ...result, read: read.issues.map((issue) => issue.code), said: result.issues.map((issue) => issue.message).join('\n') };
        };
        expect(mend(() => {}).codes).not.toContain('repaired');

        const missing = mend((json) => { delete json.nodes[2].values.b; });
        expect(missing.said).toMatch(/1 input\(s\) were missing or had another type.*math\/add: b \(int\)/);
        expect(missing.json.nodes[2].values.b).toEqual({ type: 1 });
        expect(mend((json) => { json.nodes[2].values.b.type = 9; }).said).toMatch(/math\/add: b \(int\)/);

        const early = mend((json) => { json.nodes.push(json.nodes[1]); json.nodes[2].values.a.node = 7; });
        expect(early.read).toContain('wrong-order');

        for (const value of [[], [0.5]]) {
            const nameless = mend((json) => { json.nodes[1].configuration.variable.value = value; });
            expect(nameless.codes).toContain('empty-field');
            expect(nameless.json.variables).toHaveLength(3);
        }
    });

    test('a value, a setting and a title change only themselves', () => {
        load(behaviour());
        node('math/add').setProperty('b', 7);
        node('debug/log').setProperty('severity', 2);
        node('math/add').title = 'Up';
        const want = behaviour();
        want.nodes[2].values.b.value = [7];
        want.nodes[2].extras = { litegraph: { title: 'Up' } };
        want.nodes[4].configuration.severity.value = [2];
        expect(write().json).toEqual(want);
        const again = new LGraph();
        Interop.load(again, write().text);
        expect(again._nodes[2].title).toBe('Up');
    });

    test('places are written for all nodes once one moved, and read again', () => {
        load(behaviour());
        node('math/add').pos[1] += 400;
        const { json, text } = write();
        expect(json.nodes.every((entry) => entry.extras.litegraph.pos.length === 2)).toBe(true);
        const again = new LGraph();
        Interop.load(again, text);
        const offsets = (from) => from._nodes.map((entry) => [entry.pos[0] - from._nodes[0].pos[0], entry.pos[1] - from._nodes[0].pos[1]]);
        expect(offsets(again)).toEqual(offsets(graph));
        expect(Interop.write(again, { format: id }).text).toBe(text);
    });

    test('nodes are sorted so that every wire leads forward', () => {
        palette();
        load(behaviour());
        const constant = create('math/Pi');
        const log = node('debug/log');
        log.setProperty('message', '{n} {pi}');
        connect(constant, 'value', log, 'pi');
        const { json, codes } = write();
        expect(codes).toEqual([]);
        json.nodes.forEach((entry, at) => {
            for (const value of Object.values(entry.values ?? {})) if ('node' in value) expect(value.node).toBeLessThan(at);
            for (const flow of Object.values(entry.flows ?? {})) expect(flow.node).toBeGreaterThan(at);
        });
        expect(json.nodes).toHaveLength(8);
        const at = json.nodes.findIndex((_entry, i) => op(json, i) === 'debug/log');
        expect(op(json, json.nodes[at].values.pi.node)).toBe('math/Pi');
        expect(json.variables).toEqual(behaviour().variables);
    });

    test('an input that loses its wire gets its value, else the default of its type', () => {
        load(behaviour());
        const add = node('math/add');
        add.disconnectInput(add.findInputSlot('a'));
        expect(write().json.nodes[2].values.a).toEqual({ type: 1 });
        add.setProperty('a', 5);
        expect(write().json.nodes[2].values.a).toEqual({ type: 1, value: [5] });
        add.setProperty('a', 'five');
        expect([write().json.nodes[2].values.a, write().codes]).toEqual([{ type: 1 }, ['bad-value']]);
    });

    test('a loop is cut, a second way out of a flow is left out, and both are said', () => {
        load(behaviour());
        connect(node('pointer/set'), 'out', node('variable/set'), 'in');
        connect(node('event/onStart'), 'out', node('debug/log'), 'in');
        const { json, codes } = write();
        expect(codes.sort()).toEqual(['loop', 'one-flow']);
        expect(json.nodes).toEqual(behaviour().nodes);
    });

    test('wires of other types than an input takes are reported', () => {
        load(behaviour());
        const add = node('math/add');
        const wheel = node('pointer/set');
        wheel.inputs[wheel.findInputSlot('value')].type = 0;
        connect(add, 'value', wheel, 'value');
        expect(write().issues[0]).toMatchObject({ code: 'type-mismatch', message: 'pointer/set: value is float3, but its wire brings int' });
    });

    test('settings change the sockets; wired ones stay', () => {
        palette();
        load(behaviour());
        const names = (type) => node(type).inputs.map((slot) => slot.name);
        node('pointer/set').setProperty('pointer', '/nodes/{wheel}/children/[n]');
        expect(slots(node('pointer/set').inputs).slice(2)).toEqual([['wheel', 'ref'], ['n', 'int']]);
        node('variable/set').setProperty('variables', ['speed']);
        expect(names('variable/set')).toEqual(['in', 'count', 'speed']); // count is wired
        node('variable/set').disconnectInput(1);
        node('variable/set').setProperty('variables', ['speed', '#2']);
        expect(names('variable/set')).toEqual(['in', 'speed', '#2']);
        expect(slots(node('variable/set').inputs)[1]).toEqual(['speed', 'float']);
        node('variable/set').setProperty('speed', 4);
        expect(write().json.nodes.find((_entry, at) => op(write().json, at) === 'variable/set')).toMatchObject({ configuration: { variables: { value: [0, 2] } }, values: { 0: { type: 0, value: [4] }, 2: { type: 1 } } });
        const choose = create('flow/switch');
        choose.setProperty('cases', [3, 4, 5]);
        expect(choose.outputs.map((slot) => slot.name)).toEqual(['default', '3', '4', '5']);
        const split = create('flow/sequence');
        split.setProperty('outputs', ['a']);
        expect(split.outputs.map((slot) => slot.name)).toEqual(['a']);
        const wait = create('flow/waitAll');
        wait.setProperty('inputFlows', 3);
        expect(wait.inputs.map((slot) => slot.name)).toEqual(['0', '1', 'reset', '2']);
    });

    test('a copy shares the variables of its file; nodes of another file bring theirs', () => {
        load(gltf());
        const other = { types: [{ signature: 'bool' }], variables: [{ type: 0, name: 'count' }], declarations: [{ op: 'variable/get' }], nodes: [{ declaration: 0, configuration: { variable: { value: [0] } } }] };
        load(other);
        graph.insertFragment({ nodes: [node('variable/get').serialize()] }, [900, 900]);
        const { json, codes } = write();
        const written = json.extensions.KHR_interactivity.graphs[0];
        expect(written.variables).toEqual([...behaviour().variables, { type: 3, name: 'count' }]);
        expect(written.declarations).toEqual(behaviour().declarations);
        expect(written.nodes.filter((_entry, at) => op(written, at) === 'variable/get').map((entry) => entry.configuration.variable.value[0]).sort()).toEqual([1, 1, 3]);
        expect(codes).toContain('same-name');
    });
});

describe('building a graph here', () => {
    test('from the node list, as a complete file with new variables and events', () => {
        palette();
        const start = create('event/onStart'), add = create('math/add'), get = create('variable/get'), set = create('variable/set'), send = create('event/send');
        get.setProperty('variable', 'score');
        set.setProperty('variables', ['score']);
        send.setProperty('event', 'won');
        connect(start, 'out', set, 'in');
        connect(get, 'value', add, 'a');
        connect(add, 'value', set, 'score');
        connect(set, 'out', send, 'in');
        const { json, codes } = write({ complete: true, verify: true });
        expect(codes.sort()).toEqual(['event-added', 'variable-added']);
        expect(json).toMatchObject({ asset: { version: '2.0' }, extensionsUsed: ['KHR_interactivity'] });
        const made = json.extensions.KHR_interactivity.graphs[0];
        expect(made.variables).toEqual([{ name: 'score', type: 0, value: [0] }]);
        expect(made.events).toEqual([{ name: 'won' }]);
        expect(made.types).toEqual([{ signature: 'float' }]);
        const sum = made.nodes.find((_entry, at) => op(made, at) === 'math/add');
        expect(sum.values).toEqual({ a: { node: expect.any(Number), socket: 'value' }, b: { type: 0, value: [0] } });
    });

    test('one number stands for a whole vector when its neighbour is one', () => {
        palette();
        const axis = create('math/combine3'), scale = create('math/mul');
        connect(axis, 'value', scale, 'a');
        scale.setProperty('b', 2);
        const { json } = write();
        expect(json.nodes[1].values.b).toEqual({ type: json.types.findIndex((type) => type.signature === 'float3'), value: [2, 2, 2] });
    });

    test('the node list has every operation, with a value for each input, and is the one the page offers', () => {
        const list = khrInteractivityPalette();
        expect(list.types).toHaveLength(new Set(list.types.map((entry) => entry.type)).size);
        palette();
        for (const { type } of list.types) expect([type, !!create(type)]).toEqual([type, true]);
        const { codes, issues } = write({ complete: true, verify: true });
        expect([codes.filter((code) => code !== 'empty-field'), issues.filter((issue) => issue.level === 'error')]).toEqual([[], []]);
        const file = JSON.parse(fs.readFileSync(new URL('../apps/compat/palettes/khr-interactivity.json', import.meta.url), 'utf8'));
        expect(file).toEqual(list);
    });

    test('a needed setting is missed', () => {
        palette();
        const get = create('variable/get');
        expect(Interop.paletteType(id, 'variable/get').fields.variable.required).toBe(true);
        get.setProperty('variable', '');
        expect(write().codes).toContain('empty-field');
    });
});

test('a graph with more nodes than LiteGraph takes is refused whole', () => {
    const before = LiteGraph.MAX_NUMBER_OF_NODES;
    LiteGraph.MAX_NUMBER_OF_NODES = 5;
    try {
        const { inserted, issues } = load(behaviour());
        expect([inserted, graph._nodes.length, issues.at(-1).code]).toEqual([false, 0, 'too-many-nodes']);
    } finally {
        LiteGraph.MAX_NUMBER_OF_NODES = before;
    }
});
