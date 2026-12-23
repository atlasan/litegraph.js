import { jest } from '@jest/globals';
import { LGraph } from '../src/lgraph.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/base.js';
import '../src/nodes/events.js';

beforeAll(() => LiteGraph.initialize());
afterEach(() => jest.restoreAllMocks());

const make = type => LiteGraph.createNode('events/' + type);

test.each([
    [false, [2, 0, 1, 0, 2, 1]],
    [true, [0, 1, 2, 1]],
])('Trigger preserves branch-before-change ordering with only_on_change=%s', (onlyOnChange, expected) => {
    const node = make('trigger');
    node.setProperty('only_on_change', onlyOnChange);
    const input = jest.spyOn(node, 'getInputData');
    const send = jest.spyOn(node, 'triggerSlot').mockImplementation(() => {});
    const payload = { data: false };
    const options = { action_call: 'same-call' };
    for (const value of [0, true, true, false]) {
        input.mockReturnValue(value);
        node.onExecute(payload, options);
    }
    expect(send.mock.calls).toEqual(expected.map(slot => [slot, payload, null, options]));
});

test('WaitAll ignores dedicated exec ports and preserves the surviving arrival after input removal', () => {
    const graph = new LGraph();
    const node = graph.add(make('waitAll'));
    node.addOnTriggerInput();
    node.addInput('', LiteGraph.ACTION);
    const send = jest.spyOn(node, 'triggerSlot').mockImplementation(() => {});
    node.onAction('', 'first', {}, 0);
    node.onAction('', 'third', {}, 3);
    node.removeInput(0);
    const options = { action_call: 'complete' };
    node.onAction('', false, options, 0);
    expect(send.mock.calls).toEqual([[0, false, null, options]]);
    node.onAction('', 'new round', {}, 0);
    expect(send).toHaveBeenCalledTimes(1);
});

test('Counter publishes the new count before emitting the execution change event', () => {
    const node = make('counter');
    node.setProperty('doCountExecution', true);
    const seen = [];
    jest.spyOn(node, 'trigger').mockImplementation((name, value) => seen.push([name, value, node.getOutputData(1)]));
    node.onExecute();
    node.onAction('inc');
    expect(seen).toEqual([['change', 1, 1], ['change', 2, 2]]);
});

test('Timer publishes optional tick before the event and keeps dedicated exec indices after reopen', () => {
    const graph = new LGraph();
    const timer = graph.add(make('timer'));
    const execSlot = timer.addOnExecutedOutput();
    timer.addOutput('tick', 'boolean');
    const saved = JSON.parse(JSON.stringify(graph.serialize()));
    const reopened = new LGraph();
    reopened.configure(saved);
    const instance = reopened.getNodeById(timer.id);
    expect(instance.findOutputSlot('onExecuted')).toBe(execSlot);
    expect(instance.findOutputSlot('tick')).toBe(2);

    const ticks = [];
    jest.spyOn(instance, 'trigger').mockImplementation((event, payload) => {
        ticks.push([event, payload, instance.getOutputData(2)]);
    });
    reopened.elapsed_time = 0.02;
    instance.onExecute();
    instance.onExecute();
    expect(ticks).toEqual([['on_tick', 'tick', true]]);
    expect(instance.getOutputData(2)).toBe(false);
    expect(instance.getOutputData(execSlot)).toBeUndefined();
});

test('Delay applies each step only to already queued items and rejects invalid durations', () => {
    const graph = new LGraph();
    const delay = graph.add(make('delay'));
    delay.setProperty('time_in_ms', 1);
    const seen = [];
    jest.spyOn(delay, 'trigger').mockImplementation((_output, payload) => {
        seen.push(payload);
        if (payload === 'first') delay.onAction('event', 'second');
    });
    delay.onAction('event', 'first');
    graph.elapsed_time = 0.01;
    delay.onExecute();
    expect(seen).toEqual(['first']);
    delay.onExecute();
    expect(seen).toEqual(['first', 'second']);
    delay.setProperty('time_in_ms', Infinity);
    delay.onAction('event', 'invalid');
    expect(delay._pending).toEqual([]);
});

test('Data Store excludes a transient cyclic value from saves and preserves ordinary persisted data', () => {
    const stored = LiteGraph.createNode('basic/data_store');
    const value = {};
    value.self = value;
    stored.setProperty('data', value);
    stored.setProperty('serialize', false);
    const saved = JSON.parse(JSON.stringify(stored.serialize()));
    expect(saved.properties).toEqual({ data: null, serialize: false });
    expect(stored.properties.data).toBe(value);

    stored.setProperty('data', { count: 0 });
    stored.setProperty('serialize', true);
    const restored = LiteGraph.createNode('basic/data_store');
    restored.configure(JSON.parse(JSON.stringify(stored.serialize())));
    expect(restored.properties.data).toEqual({ count: 0 });
});

test.each([
    ['waitAll', 'inputs'],
    ['stepper', 'outputs'],
])('%s Add Port button is one undoable editor action', (type, ports) => {
    const history = LiteGraph.actionHistory_enabled;
    LiteGraph.actionHistory_enabled = true;
    try {
        const graph = new LGraph();
        const node = graph.add(make(type));
        const count = node[ports].length;
        node.widgets.find(widget => widget.name === '+').callback();
        expect(node[ports]).toHaveLength(count + 1);
        expect(graph.actionHistoryBack()).not.toBe(false);
        expect(graph.getNodeById(node.id)[ports]).toHaveLength(count);
        expect(graph.actionHistoryForward()).not.toBe(false);
        expect(graph.getNodeById(node.id)[ports]).toHaveLength(count + 1);
    } finally { LiteGraph.actionHistory_enabled = history; }
});
