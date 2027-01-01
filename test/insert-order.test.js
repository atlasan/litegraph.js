// Inserting many nodes works out the execution order once, and it is the same as before.
import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/lgraphcanvas.js';

class Step { constructor() { this.addInput('in', 'number'); this.addOutput('out', 'number'); } onExecute() { this.setOutputData(0, (this.getInputData(0) ?? 0) + 1); } }
/** five steps in a row, the last one first in the list */
const fragment = () => ({ nodes: Array.from({ length: 5 }, (_, i) => { const node = LiteGraph.createNode('order/step'); node.pos = [i * 100, 0]; return node.serialize(); }), links: [[1, 0, 0, 0], [2, 0, 1, 0], [3, 0, 2, 0], [4, 0, 3, 0]].map(([from, output, to, input]) => [from, output, to, input, null]) });

let graph;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    LiteGraph.registerNodeType('order/step', Step);
});
afterAll(() => LiteGraph.unregisterNodeType('order/step'));
beforeEach(() => { graph = new LGraph(); });
const order = () => graph._nodes_in_order.map((node) => node.id);

test('one update for the whole fragment, and later changes update as always', () => {
    const compute = jest.spyOn(graph, 'computeExecutionOrder');
    const { nodes } = graph.insertFragment(fragment());
    expect(compute).toHaveBeenCalledTimes(1);
    expect(order()).toEqual([...nodes].reverse().map((node) => node.id));
    expect(graph._nodes_executable).toHaveLength(5);
    nodes[0].disconnectInput(0);
    expect(compute.mock.calls.length).toBeGreaterThan(1);
});

test('a callback that steps the graph during the insert finds every node there is', () => {
    const seen = [];
    graph.onNodeAdded = () => { graph.runStep(); seen.push(graph._nodes_in_order.length); };
    graph.insertFragment(fragment());
    expect(seen).toEqual([1, 2, 3, 4, 5]);
});

test('an insert that throws leaves the order right', () => {
    graph.onNodeAdded = () => { if (graph._nodes.length === 3) throw new Error('stop'); };
    try { graph.insertFragment(fragment()); } catch { /* reported or thrown: the order counts */ }
    expect(order()).toHaveLength(graph._nodes.length);
    graph.onNodeAdded = null;
    graph.add(LiteGraph.createNode('order/step'));
    expect(order()).toHaveLength(graph._nodes.length);
});

test('a node inserted without wires runs too', () => {
    const { nodes } = graph.insertFragment({ ...fragment(), links: [] });
    graph.runStep();
    expect(order()).toHaveLength(5);
    expect(nodes.map((node) => node.outputs[0]._data)).toEqual([1, 1, 1, 1, 1]);
});

test('a saved document cannot stop the updates', () => {
    graph.configure({ ...new LGraph().serialize(), _order_held: true });
    graph.add(LiteGraph.createNode('order/step'));
    expect(order()).toHaveLength(1);
});
