import fs from 'node:fs';
import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';
import '../src/nodes/events.js';
import '../src/nodes/interface.js';
import * as declarative from '../apps/node-pack/declarative.js';
import * as manual from '../apps/node-pack/manual.js';
import { manifest } from '../apps/node-pack/manifest.js';

/** The pack of docs/node-packs.md, in both authoring styles: one contract, one example graph. */

const STYLES = [['declarative', declarative], ['manual', manual]];
const TYPES = ['acme/multiply', 'acme/calculate', 'acme/any_event'];
const json = (value) => JSON.parse(JSON.stringify(value));
const example = JSON.parse(fs.readFileSync(new URL('../apps/node-pack/graph.json', import.meta.url), 'utf8'));
const titled = (graph, title) => graph._nodes.find((node) => node.title === title);
let dispose = null;
const add = (graph, type) => { const node = LiteGraph.createNode(type); graph.add(node); return node; };
/** wires a node of plain data to an input and returns it */
const feed = (graph, node, slot, value) => { const source = add(graph, 'basic/cast'); source.connect(0, node, slot); source.setOutputData(0, value); return source; };

beforeAll(async () => { LiteGraph.initialize(); await LiteGraph.LibraryManager.ready; });
beforeEach(() => { for (const level of ['log', 'info', 'debug', 'warn']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => { dispose?.(); dispose = null; jest.restoreAllMocks(); });

test('both styles publish the same definitions and build the same nodes', () => {
    const [first, second] = STYLES.map(([, style]) => {
        dispose = style.register(LiteGraph);
        const seen = TYPES.map((type) => {
            expect(LiteGraph.checkNodeDefinition(type)).toEqual([]);
            const node = LiteGraph.createNode(type);
            return json({ def: LiteGraph.getNodeDefinition(type), slots: [node.inputs, node.outputs], properties: node.properties, widgets: node.widgets?.map((w) => [w.type, w.name, w.value]), title: node.title });
        });
        dispose();
        return seen;
    });
    expect(first).toEqual(second);
});

describe.each(STYLES)('%s', (_name, style) => {
    beforeEach(() => { dispose = style.register(LiteGraph); });

    test('the pack owns its types, search finds each once, and the disposer takes them out', () => {
        for (const type of TYPES) expect(LiteGraph.packs.packOf(type)).toMatchObject({ id: manifest.id, version: manifest.version });
        for (const text of ['multiply acme', 'product acme', 'times acme', '* acme']) {
            expect(LiteGraph.nodeSearch.search(text).filter((found) => found.type === 'acme/multiply')).toHaveLength(1);
        }
        const graph = new LGraph();
        graph.configure(json(example));
        const saved = json(graph.serialize());
        dispose();
        expect(TYPES.some((type) => LiteGraph.registered_node_types[type])).toBe(false);
        // without the pack the document says what is missing, and saves back unchanged
        const without = new LGraph();
        without.configure(json(saved));
        expect(without.getMissingNodes().map((entry) => entry.pack?.id ?? entry.pack)).toEqual(expect.arrayContaining([manifest.id]));
        expect(json(without.serialize()).nodes.find((node) => node.type === 'acme/multiply').properties).toEqual(saved.nodes.find((node) => node.type === 'acme/multiply').properties);
    });

    test('the example graph gives its results, before and after saving', () => {
        let graph = new LGraph();
        graph.configure(json(example));
        for (let round = 0; round < 2; round++) {
            expect(graph.getMissingNodes()).toEqual([]);
            graph.runStep();
            expect(titled(graph, 'Product').value).toBe(42);
            expect(titled(graph, 'Half').value).toBe(21);
            const copy = new LGraph();
            copy.configure(json(graph.serialize()));
            graph = copy;
        }
    });

    test('Multiply keeps its own values under a wire', () => {
        const graph = new LGraph(), node = add(graph, 'acme/multiply');
        node.setProperty('A', 6);
        node.setProperty('B', 7);
        const source = feed(graph, node, 1, 0);
        const result = () => { node.onExecute(); return node.getOutputData(0); };
        expect(result()).toBe(0);
        source.setOutputData(0, null); // waiting is not an error
        expect(result()).toBeUndefined();
        expect(graph.getInvalidDataNodes()).toEqual([]);
        node.disconnectInput(1);
        expect(result()).toBe(42);
    });

    test('Calculate: every operation, and a problem that is reported and clears', () => {
        const graph = new LGraph(), node = add(graph, 'acme/calculate');
        feed(graph, node, 0, 9);
        const b = feed(graph, node, 1, 2);
        const result = (operation) => { node.setProperty('operation', operation); node.onExecute(); return node.getOutputData(0); };
        expect(['add', 'subtract', 'multiply', 'divide'].map(result)).toEqual([11, 7, 18, 4.5]);
        b.setOutputData(0, 0);
        expect(result('divide')).toBeUndefined();
        expect(graph.getInvalidDataNodes()).toEqual([node]);
        b.setOutputData(0, 3);
        expect(result('divide')).toBe(3);
        expect(graph.getInvalidDataNodes()).toEqual([]);
    });

    test('Any Event: a free input, a source readable by the listener, a wait that ends with the graph', () => {
        const graph = new LGraph(), node = add(graph, 'acme/any_event'), counter = add(graph, 'events/counter');
        const buttons = [0, 1].map((slot) => { const button = add(graph, 'events/sequence'); button.connect(0, node, slot); return button; });
        node.connect(0, counter, 0);
        expect(node.inputs.map((slot) => slot.name)).toEqual(['in_1', 'in_2', 'in_3']);
        const seen = [];
        counter.onAction = () => seen.push(node.getOutputData(1));
        buttons[1].triggerSlot(0, 'x');
        buttons[0].triggerSlot(0, 'x');
        expect(seen).toEqual(['in_2', 'in_1']);

        node.setProperty('quiet_ms', 100);
        const step = (seconds) => { graph.elapsed_time = seconds; node.onExecute(); };
        buttons[0].triggerSlot(0);
        buttons[1].triggerSlot(0);
        step(0.06);
        expect(seen).toHaveLength(2);
        step(0.06);
        expect(seen.slice(2)).toEqual(['in_2']); // one event for the two
        buttons[0].triggerSlot(0);
        node.onStop();
        step(1);
        expect(seen).toHaveLength(3);

        const copy = new LGraph();
        copy.configure(json(graph.serialize()));
        expect(copy.getNodeById(node.id).inputs).toHaveLength(3);
        node.disconnectInput(1);
        expect(node.inputs).toHaveLength(2);
    });
});
