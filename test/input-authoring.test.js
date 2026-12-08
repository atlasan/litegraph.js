import { jest } from '@jest/globals';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/input.js';

const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
beforeAll(() => LiteGraph.initialize());
afterEach(() => {
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
    else delete globalThis.navigator;
});

function installNavigator(navigator) {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: navigator });
}

function createGamepadGraph() {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('input/gamepad'));
    const sink = graph.add(new LGraphNode());
    function connect(name) {
        let slot = node.findOutputSlot(name);
        if (slot === -1) {
            const [, type] = node.onGetOutputs().find(([output]) => output === name);
            node.addOutput(name, type);
            slot = node.findOutputSlot(name);
        }
        const type = node.outputs[slot].type;
        sink.addInput(type === LiteGraph.EVENT ? 'onTrigger' : name, type);
        node.connect(slot, sink, sink.inputs.length - 1);
        return () => node.getOutputData(slot);
    }
    return { graph, node, sink, connect };
}

function controller(index, pressed, axes = []) {
    const buttons = Array.from({ length: 17 }, (_, i) => Object.freeze({
        pressed: pressed.includes(i),
        value: i === 6 ? 0.75 : 0,
    }));
    return Object.freeze({ index, id: 'controller', connected: true, axes, buttons });
}

test('Gamepad keeps its ordered schema and reads standard axes, triggers and hat masks', () => {
    const { graph, node, connect } = createGamepadGraph();
    expect(node.outputs.map(({ name, type }) => [name, type])).toEqual([
        ['left_x_axis', 'number'], ['left_y_axis', 'number'], ['button_pressed', LiteGraph.EVENT],
    ]);
    expect(node.properties).toEqual({ gamepad_index: 0, threshold: 0.1 });
    expect(node.mode).toBe(LiteGraph.ALWAYS);

    const left = connect('left_axis');
    const right = connect('right_x_axis');
    const trigger = connect('trigger_left');
    const hat = connect('hat');
    const up = connect('hat_up');
    const rightHat = connect('hat_right');
    const pad = controller(4, [12, 15], [0.5, 0.05, -0.75, NaN]);
    const host = { webkitGetGamepads: jest.fn(() => [null, { connected: false }, null, null, pad]) };
    installNavigator(host);
    node.setProperty('gamepad_index', '1');
    graph.runStep(1);
    expect(host.webkitGetGamepads.mock.contexts[0]).toBe(host);
    expect(left()).toEqual(new Float32Array([0.5, 0]));
    expect([right(), trigger(), hat(), up(), rightHat()]).toEqual([-0.75, 0.75, 6, 4, 2]);
    expect(pad).not.toHaveProperty('xbox');
});

test('Gamepad publishes current data before named and generic button edges', () => {
    const { graph, sink, connect } = createGamepadGraph();
    const a = connect('a_button');
    connect('button_pressed');
    connect('a_button_event');
    const events = [];
    sink.onExecute = payload => events.push([payload, a()]);
    let pad = controller(0, [0, 12, 16]);
    installNavigator({ getGamepads: () => [pad] });
    graph.runStep(1);
    graph.runStep(1);
    expect(events).toEqual([[undefined, 1], ['a', 1], ['up', 1], ['home', 1]]);

    pad = controller(0, []);
    graph.runStep(1);
    pad = controller(0, [0]);
    graph.runStep(1);
    expect(events.slice(4)).toEqual([[undefined, 1], ['a', 1]]);
});

test('Gamepad neutralizes short, disconnected and blocked input without losing the next press', () => {
    const { graph, node, sink, connect } = createGamepadGraph();
    const left = connect('left_axis');
    const trigger = connect('trigger_left');
    const a = connect('a_button');
    connect('button_pressed');
    const events = [];
    sink.onExecute = payload => events.push(payload);

    const full = controller(0, [0, 16], [1]);
    let pad = full;
    installNavigator({ getGamepads: () => [pad] });
    graph.runStep(1);
    pad = { index: 0, id: full.id, axes: [], buttons: [{ pressed: true, value: 1 }] };
    graph.runStep(1);
    expect([trigger(), a()]).toEqual([0, 1]);
    expect(node._current_buttons[16]).toBe(0);

    installNavigator({ getGamepads() { throw new DOMException('blocked', 'SecurityError'); } });
    graph.runStep(1);
    expect([left(), trigger(), a()]).toEqual([new Float32Array(2), 0, 0]);
    expect(node._current_buttons).toEqual(new Uint8Array(17));
    installNavigator(undefined);
    graph.runStep(1);
    expect(a()).toBe(0);
    installNavigator({ getGamepads: () => [full] });
    graph.runStep(1);
    expect(events).toEqual(['a', 'home', 'a', 'home']);
});

test('Gamepad detects a press on a different controller and accepts legacy named event hints', () => {
    const { graph, node, sink, connect } = createGamepadGraph();
    connect('button_pressed');
    connect('a_button_event');
    const events = [];
    sink.onExecute = payload => events.push(payload);

    const hinted = { index: 0, id: 'first', buttons: [{ was_pressed: true, pressed: true }] };
    const second = controller(1, [0]);
    installNavigator({ getGamepads: () => [hinted, second] });
    graph.runStep(1);
    graph.runStep(1);
    expect(events).toEqual([undefined, 'a', undefined]);

    node.setProperty('gamepad_index', 1);
    graph.runStep(1);
    expect(events.slice(3)).toEqual([undefined, 'a']);
});
