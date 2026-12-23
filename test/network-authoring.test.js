import { jest } from '@jest/globals';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/network.js';
import '../src/nodes/midi.js';

const globals = new Map();
function install(name, value) {
    if (!globals.has(name)) globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, value });
}
beforeAll(async () => {
    LiteGraph.initialize();
    await import('../src/nodes/libraries/socketio.js');
    await import('../src/nodes/libraries/osc.js');
});
afterEach(() => {
    jest.restoreAllMocks();
    for (const [name, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
    }
    globals.clear();
});

test('HTTP publishes text before ready, ignores replaced responses, and reports failures once', async () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('network/httprequest'));
    const calls = [];
    install('fetch', jest.fn((url, { signal }) => new Promise(resolve => calls.push({ url, signal, resolve }))));
    const events = [];
    jest.spyOn(node, 'trigger').mockImplementation(name => events.push([name, node.getOutputData(1)]));
    node.setProperty('url', '/first');
    const first = node.fetch();
    node.setProperty('url', '/second');
    const second = node.widgets[0].callback();
    expect(calls[0].signal.aborted).toBe(true);
    calls[0].resolve({ ok: true, text: async () => 'stale' });
    await first;
    expect(events).toHaveLength(0);
    calls[1].resolve({ ok: true, text: async () => '' });
    await second;
    expect(events).toEqual([['ready', '']]);

    jest.spyOn(LiteGraph, 'logDiagnostic').mockImplementation(() => {});
    const failure = node.fetch();
    calls[2].resolve({ ok: false, status: 404 });
    await failure;
    expect(events).toEqual([['ready', ''], ['error', null]]);
    const removed = node.fetch();
    graph.remove(node);
    expect(calls[3].signal.aborted).toBe(true);
    calls[3].resolve({ ok: true, text: async () => 'removed' });
    await removed;
    expect(events).toHaveLength(2);
});

test('WebSocket keeps MIDI wire compatibility and treats other class markers as data', () => {
    const node = LiteGraph.createNode('network/websocket');
    const events = jest.spyOn(node, 'triggerSlot').mockImplementation(() => {});
    const unknown = { object_class: 'LGraph', data: [] };
    node.receive(JSON.stringify({ type: 1, data: unknown }));
    expect(node.getOutputData(1)).toEqual(unknown);
    node.receive('null');
    expect(node.getOutputData(1)).toBeNull();
    node.receive(JSON.stringify({ type: 1, action: 'EV_1', data: { object_class: 'MIDIEvent', data: [144, 60, 127] } }));
    expect(node.getOutputData(1)).toBeInstanceOf(LiteGraph.MIDIEvent);
    expect(events.mock.calls.at(-1)).toEqual([3, node.getOutputData(1)]);
});

test('WebRTC exchanges offer and answer over graph wires and closes superseded peers', async () => {
    const peers = [];
    install('RTCPeerConnection', class {
        iceGatheringState = 'complete';
        constructor() { peers.push(this); }
        createDataChannel() { return { close: jest.fn(), readyState: 'open', send: jest.fn() }; }
        createOffer() { return Promise.resolve({ type: 'offer', sdp: 'offer' }); }
        createAnswer() { return Promise.resolve({ type: 'answer', sdp: 'answer' }); }
        setLocalDescription(description) { this.localDescription = description; return Promise.resolve(); }
        setRemoteDescription = jest.fn(async description => { this.remoteDescription = description; });
        close = jest.fn();
    });
    const graph = new LGraph();
    const first = graph.add(LiteGraph.createNode('network/webrtc'));
    const second = graph.add(LiteGraph.createNode('network/webrtc'));
    const events = jest.spyOn(second, 'triggerSlot').mockImplementation(() => {});
    first.connect(0, second, 2);
    second.connect(1, first, 3);
    first.onExecute();
    await first._signalTask;
    second.onExecute();
    await second._signalTask;
    first.onExecute();
    await first._signalTask;
    expect(peers).toHaveLength(2);
    expect(peers[0].remoteDescription).toEqual({ type: 'answer', sdp: 'answer' });
    expect(peers[1].remoteDescription).toEqual({ type: 'offer', sdp: 'offer' });
    second.onExecute();
    await second._signalTask;
    expect(peers[1].setRemoteDescription).toHaveBeenCalledTimes(1);

    const channel = peers[0].createDataChannel();
    peers[1].ondatachannel({ channel });
    channel.onmessage({ data: '{"value":0}' });
    expect(second.getOutputData(3)).toEqual({ value: 0 });
    expect(events).toHaveBeenCalledWith(2, { value: 0 });
    const stale = channel.onmessage;
    graph.remove(second);
    stale({ data: '"stale"' });
    expect(second.getOutputData(3)).toBeNull();
    expect(channel.close).toHaveBeenCalledTimes(1);
    expect(peers[1].close).toHaveBeenCalledTimes(1);
    graph.clear();
});

test('Socket.IO closes replaced sockets and publishes null payloads', async () => {
    const sockets = [];
    const io = () => {
        const socket = { on: jest.fn(), onAny: handler => { socket.receive = handler; }, emit: jest.fn(), disconnect: jest.fn() };
        sockets.push(socket);
        return socket;
    };
    jest.spyOn(LiteGraph.LibraryManager, 'loadLibrary').mockResolvedValue(io);
    const node = LiteGraph.createNode('network/socketio');
    await node.ready;
    node._io_client = io;
    jest.spyOn(LiteGraph, 'isBrowser').mockReturnValue(true);
    jest.spyOn(node, 'triggerSlot').mockImplementation(() => {});
    node.connectSocket();
    node.setProperty('url', 'http://127.0.0.1:3031');
    expect(sockets[0].disconnect).toHaveBeenCalledTimes(1);
    sockets[0].receive('obsolete', 1);
    expect(node.getOutputData(1)).toBeUndefined();
    sockets[1].receive('current', null);
    expect(node.getOutputData(1)).toBe('current');
    expect(node.getOutputData(2)).toBeNull();
    node.onRemoved();
    expect(sockets[1].disconnect).toHaveBeenCalledTimes(1);
});

test('OSC client receives address messages and closes the original client on endpoint edits', async () => {
    const clients = [];
    class OSC {
        constructor() { clients.push(this); }
        handlers = new Map();
        on(name, callback) { this.handlers.set(name, callback); }
        open = jest.fn();
        close = jest.fn();
    }
    const global = LiteGraph.getGlobalVariable.bind(LiteGraph);
    jest.spyOn(LiteGraph, 'getGlobalVariable').mockImplementation(key => key === 'OSC' ? OSC : global(key));
    jest.spyOn(LiteGraph, 'isBrowser').mockReturnValue(true);
    jest.spyOn(LiteGraph.LibraryManager, 'loadLibrary').mockResolvedValue(OSC);
    const node = LiteGraph.createNode('browser/network/osc_client');
    await node.ready;
    const graph = new LGraph();
    // Install a data sink to exercise the normal publish path without requiring an OSC service.
    const sink = new LGraphNode();
    sink.addInput('data', 'object');
    graph.add(node);
    graph.add(sink);
    node.connect(1, sink, 0);
    node.connectOSC();
    node.setProperty('port', 9000);
    expect(clients[0].close).toHaveBeenCalledTimes(1);
    expect(clients[1].open).toHaveBeenCalledWith({ host: '127.0.0.1', port: 9000 });
    clients[0].handlers.get('*')({ address: '/stale' });
    expect(sink.getInputData(0)).toBeUndefined();
    clients[1].handlers.get('*')({ address: '/example' });
    expect(sink.getInputData(0)).toEqual({ address: '/example' });
    graph.remove(node);
    expect(clients[1].close).toHaveBeenCalledTimes(1);
});
