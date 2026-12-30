import { jest } from '@jest/globals';
import { LGraph } from '../src/lgraph.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/base.js';
import '../src/nodes/strings.js';

beforeAll(() => LiteGraph.initialize());
afterEach(() => jest.restoreAllMocks());

const make = type => LiteGraph.createNode('string/' + type);

test.each([[-2, 0], [101, 100], [2.8, 2]])('To Fixed can execute after reopening a saved precision of %s', (precision, digits) => {
    const node = make('toFixed');
    node.configure({ properties: { precision } });
    const copy = make('toFixed');
    copy.configure(JSON.parse(JSON.stringify(node.serialize())));
    const read = copy.getInputData.bind(copy);
    jest.spyOn(copy, 'getInputData').mockImplementation((slot) => slot === 0 ? 1.25 : read(slot));
    copy.onExecute();
    expect(copy.getOutputData(0)).toBe((1.25).toFixed(digits));
    expect(copy.properties.precision).toBe(precision);
});

test('To Table clears rows and links on input loss and recovers when data returns', () => {
    const graph = new LGraph();
    const source = graph.add(LiteGraph.createNode('basic/string'));
    const table = graph.add(make('toTable'));
    const sink = graph.add(LiteGraph.createNode('basic/watch'));
    expect(source.connect(0, table, 0)).toBeTruthy();
    expect(table.connect(0, sink, 0)).toBeTruthy();
    source.setOutputData(0, 'a,b\r\nc,d');
    table.onExecute();
    expect(sink.getInputData(0)).toEqual([['a', 'b'], ['c', 'd']]);
    expect(table.getOutputData(1)).toBe(2);

    for (const value of ['', undefined]) {
        source.setOutputData(0, value);
        table.onExecute();
        expect(sink.getInputData(0)).toBeNull();
        expect(table.getOutputData(1)).toBe(0);
    }
    source.setOutputData(0, 'a,b\r\nc,d');
    table.onExecute();
    expect(table.getOutputData(1)).toBe(2);

    table.disconnectInput(0);
    table.onExecute();
    expect(sink.getInputData(0)).toBeNull();
    expect(table.getOutputData(1)).toBe(0);
});

test('a saved Split workflow retains its named ports, nullish fallback and blank separator behavior', () => {
    const graph = new LGraph();
    const source = graph.add(LiteGraph.createNode('basic/string'));
    const separator = graph.add(LiteGraph.createNode('basic/string'));
    const split = graph.add(make('split'));
    split.setProperty('separator', ';');
    expect(source.connect(0, split, 0)).toBeTruthy();
    expect(separator.connect(0, split, 1)).toBeTruthy();
    const reopened = new LGraph();
    reopened.configure(JSON.parse(JSON.stringify(graph.serialize())));
    const node = reopened.getNodeById(split.id);
    expect(node.inputs.map(({ name, type }) => [name, type])).toEqual([['str', 'string,array'], ['separator', 'string']]);
    expect(node.outputs[0].name).toBe('out');
    reopened.getNodeById(source.id).setOutputData(0, 'one;two three');

    const wired = reopened.getNodeById(separator.id);
    wired.setOutputData(0, undefined);
    node.onExecute();
    expect(node.getOutputData(0)).toEqual(['one', 'two three']);
    wired.setOutputData(0, '');
    node.onExecute();
    expect(node.getOutputData(0)).toEqual(['one;two', 'three']);
    expect(node.properties.separator).toBe(';');
});
