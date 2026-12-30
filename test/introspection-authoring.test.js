import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import '../src/nodes/litegraph_nodes.js';

beforeAll(() => LiteGraph.initialize());
afterEach(() => jest.restoreAllMocks());

test('introspection references are live, not serialized, and graph identity follows removal/re-add/load', () => {
    const graph = new LGraph();
    const lib = graph.add(LiteGraph.createNode('litegraph/litegraph'));
    const node = graph.add(LiteGraph.createNode('litegraph/graph'));
    expect(node.inputs.map(({ name }) => name)).toEqual(['start', 'stop', 'step']);
    expect(node.outputs.map(({ name }) => name)).toEqual(['ref', 'stepped']);
    expect(node.getOutputData(0)).toBe(graph);
    lib.onExecute(); expect(lib.getOutputData(0)).toBe(LiteGraph);
    const saved = JSON.parse(JSON.stringify(graph.serialize()));
    graph.remove(node);
    expect(node.getOutputData(0)).toBeUndefined();
    expect(() => node.onAction('step')).not.toThrow();
    const other = new LGraph(); other.add(node);
    expect(node.getOutputData(0)).toBe(other);
    const copy = new LGraph(); copy.configure(saved);
    expect(copy.getNodeById(node.id).getOutputData(0)).toBe(copy);
    graph.clear(); other.clear(); copy.clear();
});

test('manual graph step calls both phases once, publishes before stepped and guards callback recursion', () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('litegraph/graph'));
    const other = graph.add(LiteGraph.createNode('litegraph/graph'));
    const sink = graph.add(new LGraphNode());
    sink.addInput('event', LiteGraph.ACTION);
    node.connect(1, sink, 0);
    const phases = [], values = [];
    sink.onAction = () => values.push(node.getOutputData(0));
    graph.onBeforeStep = () => { phases.push('before'); other.onAction('step'); };
    graph.onAfterStep = () => phases.push('after');
    node.onAction('step');
    expect(graph.iteration).toBe(1);
    expect(phases).toEqual(['before', 'after']);
    // Legacy delivery can leave the event queued until the next graph dispatch.
    sink.executePendingActions();
    expect(values).toEqual([graph]);
    graph.clear();
});

test('a self-step event cannot recursively advance an active graph and start/stop still delegate', () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('litegraph/graph'));
    const execute = node.onExecute.bind(node);
    node.onExecute = () => { node.onAction('step'); execute(); };
    node.onAction('step');
    expect(graph.iteration).toBe(1);
    const start = jest.spyOn(graph, 'start').mockImplementation(() => {});
    const stop = jest.spyOn(graph, 'stop').mockImplementation(() => {});
    node.onAction('start'); node.onAction('stop');
    expect(start).toHaveBeenCalledTimes(1); expect(stop).toHaveBeenCalledTimes(1);
    graph.clear();
});
