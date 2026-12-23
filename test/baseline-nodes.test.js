import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';
import '../src/nodes/events.js';
import '../src/nodes/math.js';
import '../src/nodes/math3d.js';
import '../src/nodes/logic.js';

/** The reviewed nodes of the node baseline: what they publish is what they build, and a graph survives editing. */

const PILOT = ['math/multiply', 'math/operation', 'math/clamp', 'basic/const', 'events/sequence', 'basic/jsonparse'];
const json = (value) => JSON.parse(JSON.stringify(value));
const add = (graph, type, properties = {}) => {
    const node = graph.add(LiteGraph.createNode(type));
    for (const [name, value] of Object.entries(properties)) node.setProperty(name, value);
    return node;
};
const reopen = (graph) => new LGraph(json(graph.serialize()));
const feed = (graph, node, slot, value) => {
    const source = graph.getNodeById(node.inputs[slot].link != null ? graph.links[node.inputs[slot].link].origin_id : add(graph, 'basic/data').id);
    if (node.inputs[slot].link == null) {
        source.outputs[0].type = node.inputs[slot].type;
        expect(source.connect(0, node, slot)).toBeTruthy();
    }
    source.setOutputData(0, value);
};
const run = (node, slot = 0) => { node.doExecute(); return node.getOutputData(slot); };

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
});
beforeEach(() => { for (const level of ['log', 'info', 'debug', 'warn']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); LiteGraph.actionHistory_enabled = false; });

test.each(PILOT)('%s publishes what it builds, and teaches its use', (type) => {
    expect(LiteGraph.checkNodeDefinition(type)).toEqual([]);
    const def = LiteGraph.getNodeDefinition(type);
    const { desc, usage } = LiteGraph.registered_node_types[type]; // what older hosts read
    expect([desc, usage]).toEqual([def.description, def.usage]);
    for (const part of ['title', 'description', 'usage']) expect(def[part].length).toBeGreaterThan(4);
    expect(def.examples.length).toBeGreaterThan(0);
    for (const slot of [...def.inputs, ...def.outputs]) expect(slot.tooltip).toBeTruthy();
    for (const info of Object.values(def.properties)) expect(info.description).toBeTruthy();
});

test.each(PILOT.filter((type) => !['events/sequence', 'basic/jsonparse'].includes(type)))('%s: its published example is true', (type) => {
    for (const example of LiteGraph.getNodeDefinition(type).examples) {
        const graph = new LGraph();
        const node = add(graph, type, example.properties);
        for (const [name, value] of Object.entries(example.inputs ?? {})) feed(graph, node, node.findInputSlot(name), value);
        node.doExecute();
        for (const [name, value] of Object.entries(example.outputs)) expect(node.getOutputData(node.findOutputSlot(name))).toEqual(value);
    }
});

describe('Multiply', () => {
    test('is the first result for its name and its symbols', () => {
        for (const query of ['multiply', 'Multiply', 'product', 'times', '*', '×']) {
            const found = LiteGraph.nodeSearch.search(query).map((entry) => entry.type);
            expect([query, found[0]]).toEqual([query, 'math/multiply']);
            expect(found.filter((type) => type === 'math/multiply')).toHaveLength(1);
        }
    });

    test('agrees with Operation on numbers', () => {
        const graph = new LGraph();
        const fixed = add(graph, 'math/multiply'), general = add(graph, 'math/operation', { OP: '*' });
        for (const [a, b] of [[6, 7], [-2.5, 4], [0, 5], [-0, 3], [1e308, 10], [NaN, 1], [Infinity, 0]]) {
            for (const node of [fixed, general]) { node.setProperty('A', a); node.setProperty('B', b); }
            expect(run(fixed)).toBe(run(general));
        }
    });

    test('create, wire, edit, save, reopen, disconnect', () => {
        const graph = new LGraph();
        const node = add(graph, 'math/multiply', { A: 6, B: 7 });
        const reader = add(graph, 'basic/watch');
        node.connect(0, reader, 0);
        graph.runStep();
        expect(reader.getInputData(0)).toBe(42);
        feed(graph, node, 1, 0);
        expect([run(node), node.properties.B, node.widgets.find((widget) => widget.name === 'B').value]).toEqual([0, 7, 7]);
        const again = reopen(graph).getNodeById(node.id);
        expect([again.inputs.length, again.widgets.length, again.properties.B]).toEqual([2, 2, 7]);
        again.disconnectInput(1);
        expect(run(again)).toBe(42);
        const copy = again.clone();
        expect([copy.properties.A, copy.properties.B, copy.inputs.length]).toEqual([6, 7, 2]);
    });
});

describe('Clamp', () => {
    /** as saved before the limits had inputs */
    const old = () => {
        const graph = new LGraph();
        const node = add(graph, 'math/clamp', { min: -5, max: 5 });
        const data = json(graph.serialize());
        Object.assign(data.nodes[0], { size: [80, 30], inputs: [data.nodes[0].inputs[0]] });
        delete data.nodes[0].widgets_values;
        return new LGraph(data).getNodeById(node.id);
    };

    test('a graph from before keeps its node, its limits and its size', () => {
        let node = old();
        for (let round = 0; round < 2; round++) {
            expect([node.inputs.map((slot) => slot.name), node.widgets, Array.from(node.size)]).toEqual([['in'], [], [80, 30]]);
            feed(node.graph, node, 0, 9);
            expect(run(node)).toBe(5);
            node = reopen(node.graph).getNodeById(node.id);
        }
    });

    test.each([['max'], ['min', 'max'], ['max', 'min']])('exposing %s %s on it reuses the saved setting, once', (...names) => {
        let node = old();
        for (const name of [...names, ...names]) node.exposeSlotValue(true, name);
        for (let round = 0; round < 2; round++) {
            expect(node.inputs.map((slot) => slot.name)).toEqual(['in', ...names]);
            expect(node.widgets.map((widget) => [widget.name, widget.value]).sort()).toEqual([['max', 5], ['min', -5]].filter(([name]) => names.includes(name)));
            node = reopen(node.graph).getNodeById(node.id);
        }
        const slot = node.findInputSlot('max');
        feed(node.graph, node, 0, 9);
        feed(node.graph, node, slot, 0);
        expect([run(node), node.properties.max]).toEqual([0, 5]);
        node.disconnectInput(slot);
        expect(run(node)).toBe(5);
    });

    test('limits can be wired; without a value the last output stays; max wins over min', () => {
        const graph = new LGraph();
        const node = add(graph, 'math/clamp', { min: 0, max: 10 });
        feed(graph, node, 0, 12);
        expect(run(node)).toBe(10);
        feed(graph, node, 2, 11);
        expect(run(node)).toBe(11);
        feed(graph, node, 2, null);
        expect(run(node)).toBe(11);
        feed(graph, node, 2, -3);
        expect(run(node)).toBe(-3);
    });
});

test('Const Number keeps its editing options, negative values and old numeric texts', () => {
    const graph = new LGraph();
    const node = add(graph, 'basic/const', { min: -10, max: 10, step: 0.5, precision: 2, value: -3.5 });
    const again = reopen(graph).getNodeById(node.id);
    expect(again.widgets[0].options).toMatchObject({ min: -10, max: 10, step: 0.5, precision: 2 });
    expect([again.widgets[0].value, run(again)]).toEqual([-3.5, -3.5]);
    again.properties.value = '2.25';
    expect(run(again)).toBe(2.25);
    const data = json(graph.serialize());
    data.nodes[0].properties = { value: '-4' }; // from before the options
    expect(run(new LGraph(data).getNodeById(node.id))).toBe(-4);
});

describe('Sequence', () => {
    const setup = () => {
        LiteGraph.actionHistory_enabled = true;
        const graph = new LGraph();
        const node = add(graph, 'events/sequence');
        const targets = [0, 1, 2].map(() => add(graph, 'events/counter'));
        graph.onGraphChanged({ action: 'start', doSave: true });
        return { graph, node, targets };
    };
    const ports = (node) => node.outputs.map((slot) => slot.links?.length ?? 0);

    test('ports grow with the wires, and one undo takes back the wire and its new port', () => {
        const { graph, node, targets } = setup();
        node.connect(0, targets[0], 0);
        node.connect(1, targets[1], 0);
        expect(ports(graph.getNodeById(node.id))).toEqual([1, 1, 0]);
        graph.actionHistoryBack();
        expect(ports(graph.getNodeById(node.id))).toEqual([1, 0]);
        graph.actionHistoryForward();
        expect(ports(graph.getNodeById(node.id))).toEqual([1, 1, 0]);
    });

    test('a freed port in the middle keeps the others in place, and the order holds after reopening', () => {
        const { graph, node, targets } = setup();
        targets.forEach((target, index) => node.connect(index, target, 0));
        node.disconnectOutput(1);
        expect(ports(node)).toEqual([1, 0, 1, 0]);
        for (const current of [graph, reopen(graph)]) {
            const order = [];
            for (const target of targets) current.getNodeById(target.id).onAction = () => order.push(target.id);
            const sequence = current.getNodeById(node.id);
            expect(ports(sequence)).toEqual([1, 0, 1, 0]);
            sequence.actionDo('');
            expect(order).toEqual([targets[0].id, targets[2].id]);
        }
        const copy = node.clone();
        expect([copy.outputs.length, ports(copy).reduce((a, b) => a + b)]).toEqual([4, 0]);
    });

    test('inside a subgraph it survives saving, and the definition states how it grows', () => {
        const graph = new LGraph();
        const outer = graph.add(LiteGraph.createNode('graph/subgraph'));
        const node = add(outer.subgraph, 'events/sequence');
        [0, 1].forEach((slot) => node.connect(slot, add(outer.subgraph, 'events/counter'), 0));
        const inner = reopen(graph).getNodeById(outer.id).subgraph.getNodeById(node.id);
        expect(ports(inner)).toEqual([1, 1, 0]);
        expect(LiteGraph.getNodeDefinition('events/sequence').dynamic).toEqual({
            inputs: { type: LiteGraph.ACTION, pattern: '', min: 2 }, outputs: { type: LiteGraph.EVENT, pattern: '', min: 2 },
        });
    });
});
