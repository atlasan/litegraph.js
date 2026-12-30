import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/device.js';

/** The device nodes are in no bundle, so the catalog tests do not see them. */

const TYPES = ['Device/MobileOrientation', 'Device/BrowserInfo'];
let window;
const turn = () => {
    const event = new window.Event('deviceorientation');
    Object.assign(event, { alpha: 10, beta: 20, gamma: 30 });
    window.dispatchEvent(event);
};

beforeEach(() => { ({ window } = new JSDOM('')); globalThis.window = window; });
afterEach(() => { delete globalThis.window; delete globalThis.DeviceOrientationEvent; jest.restoreAllMocks(); });

test('both types publish what they build and need a browser', () => {
    for (const type of TYPES) {
        const def = LiteGraph.getNodeDefinition(type);
        expect(LiteGraph.checkNodeDefinition(type)).toEqual([]);
        expect(def.capabilities).toContain('browser');
        expect(def.pack.id).toBe('litegraph/device');
        expect([def.usage.length > 1, def.examples.length > 0]).toEqual([true, true]);
    }
});

test('orientation is read while the node is in the graph', () => {
    window.DeviceOrientationEvent = class {};
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode(TYPES[0]));
    turn();
    node.onExecute();
    expect([0, 1, 2].map((slot) => node.getOutputData(slot))).toEqual([10, 20, 30]);
    graph.remove(node);
    expect(node.orientationListener).toBeNull();
});

test('a permission granted after the node was removed does not start the sensor', async () => {
    let grant;
    window.DeviceOrientationEvent = globalThis.DeviceOrientationEvent = class {
        static requestPermission() { return new Promise((resolve) => { grant = resolve; }); }
    };
    const listen = jest.spyOn(window, 'addEventListener');
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode(TYPES[0]));
    graph.remove(node);
    grant('granted');
    await Promise.resolve();
    expect(listen.mock.calls.filter(([type]) => type === 'deviceorientation')).toEqual([]);
    expect(node.orientationListener).toBeNull();
});

test('without a sensor the angles stay 0', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const node = new LGraph().add(LiteGraph.createNode(TYPES[0]));
    node.onExecute();
    expect([0, 1, 2].map((slot) => node.getOutputData(slot))).toEqual([0, 0, 0]);
});
