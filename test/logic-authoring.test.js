import { jest } from '@jest/globals';
import { LGraph } from '../src/lgraph.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/base.js';
import '../src/nodes/logic.js';

beforeAll(() => LiteGraph.initialize());
afterEach(() => jest.restoreAllMocks());

const make = type => LiteGraph.createNode('logic/' + type);

test.each([
    ['AND', [true, true, true], true],
    ['AND', [true, true, false], false],
    ['OR', [false, false, false], false],
    ['OR', [false, false, true], true],
    ['CompareBool', [false, 0, false], true],
    ['CompareBool', [null, true, true], false],
])('%s reads wired data and skips the dedicated execution input (%j)', (type, values, expected) => {
    const graph = new LGraph();
    const node = graph.add(make(type));
    const execSlot = node.addOnTriggerInput();
    node.addInputs(node.onGetInputs());
    const sources = values.map(() => graph.add(LiteGraph.createNode('basic/boolean')));
    const slots = [0, 1, 3];
    for (let i = 0; i < slots.length; i++) {
        expect(sources[i].connect(0, node, slots[i])).toBeTruthy();
    }

    const reopened = new LGraph();
    reopened.configure(JSON.parse(JSON.stringify(graph.serialize())));
    const loaded = reopened.getNodeById(node.id);
    expect(loaded.findInputSlot('onTrigger')).toBe(execSlot);
    sources.forEach((source, i) => reopened.getNodeById(source.id).setOutputData(0, values[i]));
    loaded.onExecute();
    expect(loaded.getOutputData(0)).toBe(expected);
});

test('Selector skips execution ports and publishes a selected linked undefined', () => {
    const graph = new LGraph();
    const node = graph.add(make('selector'));
    const selector = graph.add(LiteGraph.createNode('basic/const'));
    const value = graph.add(LiteGraph.createNode('basic/string'));
    node.addOnTriggerInput();
    node.addInput('E', 0);
    selector.connect(0, node, 0);
    value.connect(0, node, 6);
    selector.setOutputData(0, -1);
    value.setOutputData(0, 'last');
    node.onExecute();
    expect(node.selected).toBe(4);
    expect(node.getOutputData(0)).toBe('last');
    value.setOutputData(0, undefined);
    node.onExecute();
    expect(node.getOutputData(0)).toBeUndefined();
});

test('editing the saved sequence does not replace an unchanged wired list', () => {
    const graph = new LGraph();
    const node = graph.add(make('sequence'));
    const source = graph.add(LiteGraph.createNode('basic/string'));
    source.connect(0, node, 1);
    source.setOutputData(0, 'wired,second');
    node.onExecute();
    expect(node.getOutputData(0)).toBe('wired');
    node.setProperty('sequence', 'local,second');
    node.onExecute();
    expect(node.getOutputData(0)).toBe('wired');
    expect(node.properties.sequence).toBe('local,second');
});

test.each([[0, Infinity], [-Infinity, 2], [2 ** 53, 8]])(
    'FOR completes a non-finite or non-advancing range without dispatching a body (%s, %s)',
    (start, count) => {
        const node = new LGraph().add(make('CycleFOR'));
        jest.spyOn(node, 'getInputData').mockImplementation(slot => [start, count][slot]);
        const trigger = jest.spyOn(node, 'triggerSlot').mockImplementation(() => {
            if (trigger.mock.calls.length >= 12) node.onAction('break');
        });
        node.onAction('do');
        expect(trigger.mock.calls.map(([slot]) => slot)).toEqual([2]);
        expect(node.started).toBe(false);
    },
);

test('ForEach cannot resume an invalid invocation when data appears on a later execution', () => {
    const node = new LGraph().add(make('CycleForEach'));
    const input = jest.spyOn(node, 'getInputData').mockReturnValue(null);
    const trigger = jest.spyOn(node, 'triggerSlot').mockImplementation(() => {});
    node.onAction('do');
    input.mockReturnValue([42]);
    node.onExecute();
    expect(trigger).not.toHaveBeenCalled();
    node.onAction('do');
    expect(trigger.mock.calls.map(([slot]) => slot)).toEqual([0, 3]);
    expect(node.getOutputData(2)).toBe(42);
});

test('WHILE applies the default safety limit to a non-finite configured limit', () => {
    const node = new LGraph().add(make('CycleWHILE'));
    node.setProperty('cycleLimit', Infinity);
    const drop = jest.spyOn(LiteGraph.ExecutionEngine, 'drop').mockImplementation(() => {});
    const input = jest.spyOn(node, 'getInputData').mockReturnValue(true);
    // The test itself must terminate if the limit regresses.
    input.mockImplementation(() => input.mock.calls.length < 1100);
    const trigger = jest.spyOn(node, 'triggerSlot').mockImplementation(() => {});
    node.onAction('do', 'payload');
    expect(trigger).toHaveBeenCalledTimes(1000);
    expect(trigger.mock.calls.at(-1)).toEqual([2, 'payload']);
    expect(drop).toHaveBeenCalledWith(node, 'max-passes', expect.objectContaining({ setting: 'properties.cycleLimit' }));
});
