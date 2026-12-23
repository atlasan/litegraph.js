import { jest } from '@jest/globals';
import { LGraph } from '../src/lgraph.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/base.js';
import '../src/nodes/math.js';

beforeAll(() => LiteGraph.initialize());
afterEach(() => jest.restoreAllMocks());

const make = type => LiteGraph.createNode('math/' + type);

test('Average advances the ring once per sample and retains the newest values on resize', () => {
    const node = make('average');
    node.setProperty('samples', 2);
    const input = jest.spyOn(node, 'getInputData');
    const sample = value => {
        input.mockReturnValue(value);
        node.onExecute();
        return node.getOutputData(0);
    };
    expect([1, 2, 3, 4, 5].map(sample)).toEqual([0.5, 1.5, 2.5, 3.5, 4.5]);
    node.setProperty('samples', 3);
    expect(sample(6)).toBe(5);
    node.setProperty('samples', 2);
    expect(sample(7)).toBe(6.5);
    node.setProperty('custom', 99);
    node.setProperty('samples', Infinity);
    expect(node.properties.samples).toBe(2);
    expect(sample(8)).toBe(7.5);
    const restored = make('average');
    restored.configure(JSON.parse(JSON.stringify(node.serialize())));
    expect(restored.properties.samples).toBe(2);
    jest.spyOn(restored, 'getInputData').mockReturnValue(4);
    restored.onExecute();
    expect(restored.getOutputData(0)).toBe(2);
});

test('Converter treats numeric text as a scalar in numeric and vector outputs', () => {
    const graph = new LGraph();
    const node = graph.add(make('converter'));
    const source = graph.add(LiteGraph.createNode('basic/string'));
    source.connect(0, node, 0);
    node.addOutput('number', 'number');
    node.addOutput('vec3', 'vec3');
    node.connect(1, graph.add(LiteGraph.createNode('basic/watch')), 0);
    node.connect(2, graph.add(LiteGraph.createNode('basic/watch')), 0);
    source.setOutputData(0, '12.5');
    node.onExecute();
    expect(node.getOutputData(1)).toBe(12.5);
    expect(Array.from(node.getOutputData(2))).toEqual([12.5, 0, 0]);
    source.setOutputData(0, [10, 20, 30]);
    node.onExecute();
    expect(node.getOutputData(1)).toBe(10);
    expect(Array.from(node.getOutputData(2))).toEqual([10, 20, 30]);
});

test.each([
    [-1, 20, 10],
    [0.5, 5, 5],
    [1, 0, 0],
    [2, -10, 0],
])('Range clamps a descending interval while retaining extrapolation (%s)', (v, out, clamped) => {
    const node = make('range');
    node.setProperty('out_min', 10);
    node.setProperty('out_max', 0);
    node.setProperty('in', v);
    node.onExecute();
    node.onDrawBackground();
    expect(node.getOutputData(0)).toBe(out);
    expect(node.getOutputData(1)).toBe(clamped);
    expect(node.outputs[0].label).toBe(out.toFixed(3));
});

test.each([
    ['||', 0, 3, true],
    ['&&', 2, 0, false],
    ['&&', 2, 3, true],
])('Condition logical operator %s publishes complementary booleans', (OP, A, B, result) => {
    const node = make('condition');
    node.configure({ properties: { OP, A, B } });
    node.onExecute();
    expect(node.getOutputData(0)).toBe(result);
    expect(node.getOutputData(1)).toBe(!result);
});

test('an undefined wired increment leaves the total usable without taking the fallback', () => {
    const graph = new LGraph();
    const source = graph.add(LiteGraph.createNode('basic/const'));
    const node = graph.add(make('accumulate'));
    node.setProperty('increment', 5);
    node.setProperty('value', 10);
    source.connect(0, node, 0);
    source.setOutputData(0, undefined);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(10);
    source.setOutputData(0, 2);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(12);
    node.disconnectInput(0);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(17);
});

test('Noise uses one octave for a non-finite octave count', () => {
    const node = make('noise');
    node.setProperty('octaves', Infinity);
    node.setProperty('persistence', 1);
    const read = jest.spyOn(node.constructor, 'getValue').mockImplementation(() => {
        if (read.mock.calls.length > 4) throw Error('Octave loop did not finish');
        return 0.25;
    });
    node.onExecute();
    expect(read).toHaveBeenCalledTimes(1);
    expect(node.getOutputData(0)).toBe(0.25);
});
