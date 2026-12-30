import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';

beforeAll(() => LiteGraph.initialize());
afterEach(() => jest.restoreAllMocks());

function run(node, inputs) {
    jest.spyOn(node, 'getInputData').mockImplementation(slot => inputs[slot]);
    node.onExecute();
}

test.each([-2, -1, 0.5, 99, NaN, undefined, null])('slot readers tolerate invalid index %s', slot => {
    const node = LiteGraph.createNode('basic/cast');
    expect(node.getInputData(slot)).toBeUndefined();
    expect(node.getInputDataType(slot)).toBeNull();
    expect(node.getInputInfo(slot)).toBeNull();
    expect(node.getInputLink(slot)).toBeNull();
    expect(node.getInputNode(slot)).toBeNull();
    expect(node.getOutputData(slot)).toBeNull();
    expect(node.getOutputInfo(slot)).toBeNull();
    expect(node.getOutputNodes(slot)).toBeNull();
    expect(node.isInputConnected(slot)).toBe(false);
    expect(node.isOutputConnected(slot)).toBe(false);
});

test('named type lookup handles missing slots and detached inputs', () => {
    const node = LiteGraph.createNode('basic/cast');
    expect(node.getInputData('missing')).toBeUndefined();
    expect(node.getInputDataType('missing')).toBeNull();
    node.inputs[0].link = 10;
    expect(node.getInputDataType('in')).toBeNull();
    expect(node.getInputLink(0)).toBeNull();
    expect(node.getInputNode(0)).toBeNull();
});

test('connection predicates return booleans and connected undefined wins over property fallback', () => {
    const graph = new LGraph();
    const source = graph.add(LiteGraph.createNode('basic/const'));
    const target = graph.add(LiteGraph.createNode('basic/CompareValues'));
    source.connect(0, target, 0);
    source.setOutputData(0, undefined);
    expect(source.isOutputConnected(0)).toBe(true);
    expect(target.isInputConnected(0)).toBe(true);
    expect(target.getInputOrProperty('A')).toBeUndefined();
    target.disconnectInput(0);
    expect(target.getInputOrProperty('A')).toBe(1);
    expect(source.isOutputConnected(0)).toBe(false);
});

test('number editor options normalize precision and retain valid bounds through serialization', () => {
    const node = LiteGraph.createNode('basic/const');
    node.setProperty('precision', 3.8);
    node.setProperty('max', 10);
    expect(node.properties.precision).toBe(3);
    expect(node.widget.options.precision).toBe(3);
    expect(node.widget.options.max).toBe(10);
    node.setProperty('precision', 50);
    expect(node.properties.precision).toBe(12);
    node.setProperty('step', 0);
    expect(node.properties.step).toBe(1);
    node.setProperty('precision', NaN);
    expect(node.properties.precision).toBe(12);
    const copy = LiteGraph.createNode('basic/const');
    copy.configure(JSON.parse(JSON.stringify(node.serialize())));
    expect(copy.widget.options.max).toBe(10);
    expect(copy.widget.options.precision).toBe(12);
});

test('persistent arrays initialize, retain mutations, reset on edit and restore after loading', () => {
    const node = LiteGraph.createNode('basic/array');
    node.configure({ properties: { persistent: true, value: '1, 2' } });
    node.onExecute();
    const array = node.getOutputData(0);
    expect(array).toEqual([1, 2]);
    array.push(3);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(array);
    expect(node.getOutputData(1)).toBe(3);
    node.setProperty('value', '[4]');
    node.onExecute();
    expect(node.getOutputData(0)).toEqual([4]);
    const copy = LiteGraph.createNode('basic/array');
    copy.configure(JSON.parse(JSON.stringify(node.serialize())));
    copy.onExecute();
    expect(copy.getOutputData(0)).toEqual([4]);
    node.setProperty('value', 'invalid');
    node.onExecute();
    expect(node.getOutputData(0)).toEqual([4]);
    expect(node.boxcolor).toBe('red');
});

test('nonpersistent arrays reset mutations each execution and accept blank input', () => {
    const node = LiteGraph.createNode('basic/array');
    node.setProperty('value', '[1]');
    node.onExecute();
    node.getOutputData(0).push(2);
    node.onExecute();
    expect(node.getOutputData(0)).toEqual([1]);
    node.setProperty('value', '');
    node.onExecute();
    expect(node.getOutputData(0)).toEqual([]);
});

test('array length and setter clear stale output after input loss', () => {
    const length = LiteGraph.createNode('basic/array_length');
    run(length, [[1, 2]]);
    expect(length.getOutputData(0)).toBe(2);
    run(length, [null]);
    expect(length.getOutputData(0)).toBeNull();
    const setter = LiteGraph.createNode('basic/set_array');
    const array = [undefined];
    run(setter, [array, 7]);
    expect(array).toEqual([7]);
    run(setter, [null, 8]);
    expect(setter.getOutputData(0)).toBeNull();
    setter.setProperty('index', -1);
    run(setter, [array, 8]);
    expect(array).toEqual([7]);
    expect(Object.hasOwn(array, '-1')).toBe(false);
});

test.each([
    [{ a: undefined }, { b: undefined }, false],
    [{ a: 1 }, { a: 1 }, true],
    [1, '1', false],
    [null, {}, false],
    [null, null, true],
    [{ a: {} }, { a: {} }, false],
])('comparison equality and inequality are complementary (%j, %j)', (A, B, equal) => {
    const node = LiteGraph.createNode('basic/CompareValues');
    node.setProperty('A', A);
    node.setProperty('B', B);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(equal);
    expect(node.getOutputData(1)).toBe(!equal);
    node.setProperty('OP', '!=');
    node.onExecute();
    expect(node.getOutputData(0)).toBe(!equal);
    expect(node.getOutputData(1)).toBe(equal);
});

test('global variables use the host global object', () => {
    const node = LiteGraph.createNode('basic/variable');
    node.setProperty('container', node.constructor.GLOBALSCOPE);
    expect(node.getContainer()).toBe(globalThis);
});

test('JSON data ignores unrelated property edits and script C is an optional input', () => {
    const node = LiteGraph.createNode('basic/data');
    node.setProperty('value', '{"x":1}');
    node.setProperty('custom', 'false');
    node.onExecute();
    expect(node.getOutputData(0)).toEqual({ x: 1 });
    expect(node.widget.value).toBe('{"x":1}');
    expect(LiteGraph.createNode('basic/script').onGetInputs()).toEqual([['C', 0]]);
    expect(() => LiteGraph.createNode('basic/alert').configure({})).not.toThrow();
});

test('every Basics node has actionable help and a stable serializable type', () => {
    const types = Object.keys(LiteGraph.registered_node_types).filter(type => type.startsWith('basic/'));
    expect(types.length).toBeGreaterThan(20);
    for (const type of types) {
        const node = LiteGraph.createNode(type);
        expect(node.constructor.desc.length).toBeGreaterThan(15);
        expect(node.constructor.usage.length).toBeGreaterThan(30);
        expect(node.serialize().type).toBe(type);
    }
});
