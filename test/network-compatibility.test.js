import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import '../src/nodes/network.js';
import '../src/nodes/midi.js';

const graphs = [];
let rtcDescriptor;
const turn = () => new Promise(resolve => setImmediate(resolve));
const description = (type, sdp = type) => JSON.stringify({ type, sdp });
const deferred = () => {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
};
const channel = () => ({ close: jest.fn(), send: jest.fn(), readyState: 'open' });

function node(type) {
    const graph = new LGraph();
    graphs.push(graph);
    return graph.add(LiteGraph.createNode('network/' + type));
}

function peers() {
    const created = [];
    class Peer {
        iceGatheringState = 'complete';
        constructor() { created.push(this); }
        createOffer = jest.fn(async () => ({ type: 'offer', sdp: 'local-offer' }));
        createAnswer = jest.fn(async () => ({ type: 'answer', sdp: 'local-answer' }));
        createDataChannel = jest.fn(channel);
        setRemoteDescription = jest.fn(async value => { this.remoteDescription = value; });
        setLocalDescription = jest.fn(async value => { this.localDescription = value; });
        close = jest.fn();
    }
    Object.defineProperty(globalThis, 'RTCPeerConnection', { configurable: true, value: Peer });
    return created;
}

beforeAll(() => LiteGraph.initialize());
beforeEach(() => {
    rtcDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'RTCPeerConnection');
    jest.spyOn(LiteGraph, 'logDiagnostic').mockImplementation(() => {});
});
afterEach(() => {
    for (const graph of graphs.splice(0)) graph.clear();
    if (rtcDescriptor) Object.defineProperty(globalThis, 'RTCPeerConnection', rtcDescriptor);
    else delete globalThis.RTCPeerConnection;
    jest.restoreAllMocks();
});

test('old WebRTC helper calls await the shared signaling queue and warn once per helper across nodes', async () => {
    const created = peers();
    const answerer = node('webrtc');
    const offer = description('offer');
    const first = answerer.handleOffer(offer);
    expect(first).toBeInstanceOf(Promise);
    expect(answerer.handleOffer(offer)).toBe(first);
    await first;
    expect(created[0].setRemoteDescription).toHaveBeenCalledTimes(1);
    expect(answerer.getOutputData(1)).toBe(description('answer', 'local-answer'));

    const initiator = node('webrtc');
    initiator.setProperty('stunServer', 'stun:fixture');
    initiator.createPeerConnection();
    const answer = description('answer');
    const done = initiator.handleAnswer(answer);
    expect(done).toBeInstanceOf(Promise);
    expect(initiator.handleAnswer(answer)).toBe(done);
    await done;
    expect(created[1].localDescription.type).toBe('offer');
    expect(created[1].remoteDescription).toEqual({ type: 'answer', sdp: 'answer' });
    await node('webrtc').handleOffer(description('offer', 'another-peer'));
    await node('webrtc').handleAnswer(answer); // no peer: still a settled Promise
    const deprecations = LiteGraph.logDiagnostic.mock.calls.filter(call => call[1] === 'deprecated');
    expect(deprecations).toHaveLength(2);
    expect(deprecations.map(call => call[2])).toEqual([
        expect.stringContaining('WebRTC.handleOffer'), expect.stringContaining('WebRTC.handleAnswer'),
    ]);
});

test('handleOffer does not settle before deferred remote SDP, answer creation and local SDP complete', async () => {
    const created = peers();
    const answerer = node('webrtc');
    answerer.createPeerConnection(false);
    const peer = created[0];
    const remote = deferred(), answer = deferred(), local = deferred();
    peer.setRemoteDescription.mockReturnValue(remote.promise);
    peer.createAnswer.mockReturnValue(answer.promise);
    peer.setLocalDescription.mockImplementation(value => {
        peer.localDescription = value;
        return local.promise;
    });
    const task = answerer.handleOffer(description('offer'));
    const settled = jest.fn();
    task.then(settled);
    await turn();
    expect(peer.setRemoteDescription).toHaveBeenCalledTimes(1);
    expect(peer.createAnswer).not.toHaveBeenCalled();
    remote.resolve();
    await turn();
    expect(peer.createAnswer).toHaveBeenCalledTimes(1);
    expect(settled).not.toHaveBeenCalled();
    answer.resolve({ type: 'answer', sdp: 'deferred' });
    await turn();
    expect(peer.setLocalDescription).toHaveBeenCalledTimes(1);
    expect(settled).not.toHaveBeenCalled();
    local.resolve();
    await task;
    expect(answerer.getOutputData(1)).toBe(description('answer', 'deferred'));
});

test.each(['stop', 'remove', 'replace'].flatMap(action => ['resolve', 'reject'].map(completion => ({ action, completion }))))(
    'old helper $completion after $action cannot publish from the retired peer', async ({ action, completion }) => {
        const created = peers();
        const answerer = node('webrtc');
        answerer.createPeerConnection(false);
        const old = created[0];
        const remote = deferred();
        old.setRemoteDescription.mockReturnValue(remote.promise);
        const task = answerer.handleOffer(description('offer', 'old'));
        await turn();
        if (action === 'stop') {
            answerer.graph.start(0, { manual: true });
            answerer.graph.stop();
        } else if (action === 'remove') answerer.graph.remove(answerer);
        else {
            answerer.setProperty('stunServer', 'stun:new');
            await answerer.handleOffer(description('offer', 'new'));
            expect(answerer.getOutputData(1)).toBe(description('answer', 'local-answer'));
        }
        if (completion === 'resolve') remote.resolve();
        else remote.reject(new Error('retired peer failed'));
        await task;
        expect(old.close).toHaveBeenCalledTimes(1);
        expect(old.createAnswer).not.toHaveBeenCalled();
        if (action !== 'replace') expect(answerer.getOutputData(1)).toBeNull();
        else expect(answerer.peerConnection).toBe(created[1]);
        expect(LiteGraph.logDiagnostic.mock.calls.filter(call => call[1] === 'network/webrtc')).toEqual([]);
    },
);

test('helper errors remain caught and ICE output waits for the current peer to gather', async () => {
    const created = peers();
    const answerer = node('webrtc');
    await expect(answerer.handleOffer('not-json')).resolves.toBeUndefined();
    expect(created[0].setRemoteDescription).not.toHaveBeenCalled();
    expect(LiteGraph.logDiagnostic).toHaveBeenCalledWith('warn', 'network/webrtc', 'WebRTC signaling failed', expect.any(SyntaxError));
    const peer = created[0];
    peer.iceGatheringState = 'gathering';
    await answerer.handleOffer(description('offer'));
    expect(answerer.getOutputData(1)).toBeUndefined();
    peer.iceGatheringState = 'complete';
    peer.onicecandidate({ candidate: null });
    expect(answerer.getOutputData(1)).toBe(description('answer', 'local-answer'));
});

test('setupDataChannel keeps the zero-argument host form, closes replaced channels and ignores their callbacks', () => {
    const receiver = node('webrtc');
    expect(() => receiver.setupDataChannel()).not.toThrow();
    const first = channel();
    receiver.dataChannel = first;
    receiver.setupDataChannel();
    receiver.setupDataChannel(first);
    expect(first.close).not.toHaveBeenCalled();
    const lateMessage = first.onmessage;
    const second = channel();
    receiver.dataChannel = second; // historical host assignment must not lose ownership of first
    receiver.setupDataChannel();
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(second.close).not.toHaveBeenCalled();
    lateMessage({ data: '"obsolete"' });
    expect(receiver.getOutputData(3)).toBeUndefined();
    const sink = receiver.graph.add(new LGraphNode());
    sink.addInput('value', 0);
    sink.addInput('received', LiteGraph.ACTION);
    sink.onAction = jest.fn(() => expect(sink.getInputData(0)).toBe(false));
    receiver.connect(3, sink, 0);
    receiver.connect(2, sink, 1);
    second.onmessage({ data: 'false' });
    expect(sink.onAction).toHaveBeenCalledTimes(1);
    receiver.graph.remove(receiver);
    expect(second.close).toHaveBeenCalledTimes(1);
});

test('unknown wire classes never invoke global constructors; approved decoders are local to one live node', () => {
    const receiver = node('websocket'), other = node('websocket');
    class ApprovedPacket {
        constructor(value) { this.value = value; }
        read() { return this.value; }
    }
    const construct = jest.fn();
    Object.defineProperty(LiteGraph, 'CompatibilityPacket', { configurable: true, value: construct });
    try {
        const packet = { type: 1, data: { object_class: 'CompatibilityPacket', value: 42 } };
        receiver.receive(JSON.stringify(packet));
        expect(receiver.getOutputData(1)).toEqual(packet.data);
        const decode = jest.fn(data => {
            if (typeof data.value !== 'number' || !Number.isFinite(data.value)) throw new TypeError('Expected a finite value');
            return new ApprovedPacket(data.value);
        });
        const dispose = receiver.registerObjectDecoder('CompatibilityPacket', decode);
        receiver.receive(JSON.stringify(packet));
        expect(receiver.getOutputData(1)).toBeInstanceOf(ApprovedPacket);
        expect(receiver.getOutputData(1).read()).toBe(42);
        other.receive(JSON.stringify(packet));
        expect(other.getOutputData(1)).toEqual(packet.data);
        expect(construct).not.toHaveBeenCalled();
        dispose();
        dispose();
        receiver.receive(JSON.stringify(packet));
        expect(receiver.getOutputData(1)).toEqual(packet.data);
    } finally { delete LiteGraph.CompatibilityPacket; }
});

test.each([false, 0, '', null, undefined])('an approved decoder publishes %p before its named event', decoded => {
    const receiver = node('websocket');
    receiver.registerObjectDecoder('Packet', () => decoded);
    const seen = [];
    receiver.triggerSlot = (slot, value) => seen.push([slot, value, receiver.getOutputData(1)]);
    receiver.receive(JSON.stringify({ type: 1, action: 'EV_1', data: { object_class: 'Packet' } }));
    expect(seen).toEqual([[0, decoded, decoded], [3, decoded, decoded]]);
});

test('registration validates host callbacks, isolates replacement disposers and respects type/room filtering', () => {
    const receiver = node('websocket');
    expect(() => receiver.registerObjectDecoder('', () => {})).toThrow(TypeError);
    expect(() => receiver.registerObjectDecoder('Packet', 'return value')).toThrow(TypeError);
    const first = jest.fn(() => 1), second = jest.fn(() => 2);
    const disposeFirst = receiver.registerObjectDecoder('Packet', first);
    const disposeSecond = receiver.registerObjectDecoder('Packet', second);
    disposeFirst();
    const data = { object_class: 'Packet' };
    receiver.setProperty('room', 'mine');
    receiver.receive({ type: 1, room: 'other', data });
    receiver.receive({ type: 0, room: 'mine', data });
    expect(second).not.toHaveBeenCalled();
    expect(receiver.getOutputData(1)).toBe(data);
    receiver.receive({ type: 1, room: 'mine', data });
    expect(second).toHaveBeenCalledTimes(1);
    expect(receiver.getOutputData(1)).toBe(2);
    expect(first).not.toHaveBeenCalled();
    disposeSecond();
});

test.each(['constructor', '__proto__', 'toString'])('unapproved inherited-looking marker %s stays plain data', marker => {
    const receiver = node('websocket');
    const data = { object_class: marker, value: 1 };
    receiver.receive(JSON.stringify({ type: 1, data }));
    expect(receiver.getOutputData(1)).toEqual(data);
});

test('decoder errors and asynchronous results fall back once without publishing a later result', async () => {
    const receiver = node('websocket');
    const packet = { type: 1, data: { object_class: 'Packet' } };
    receiver.registerObjectDecoder('Packet', () => { throw new Error('decoder failed'); });
    receiver.receive(packet);
    receiver.receive(packet);
    expect(receiver.getOutputData(1)).toBe(packet.data);
    expect(LiteGraph.logDiagnostic).toHaveBeenCalledTimes(1);
    receiver.registerObjectDecoder('Packet', () => Promise.reject(new Error('unsupported async decoder')));
    receiver.receive(packet);
    await turn();
    expect(receiver.getOutputData(1)).toBe(packet.data);
    expect(LiteGraph.logDiagnostic).toHaveBeenCalledTimes(2);
    const later = deferred();
    receiver.registerObjectDecoder('Packet', () => later.promise);
    receiver.receive(packet);
    later.resolve('must not be published');
    await turn();
    expect(receiver.getOutputData(1)).toBe(packet.data);
});

test('decoders survive Stop but are not restored from documents, cloned or retained after removal', () => {
    const receiver = node('websocket');
    const decode = jest.fn(() => 'approved');
    receiver.registerObjectDecoder('Packet', decode);
    receiver.graph.start(0, { manual: true });
    receiver.graph.stop();
    const packet = { type: 1, data: { object_class: 'Packet' } };
    receiver.receive(packet);
    expect(receiver.getOutputData(1)).toBe('approved');
    const saved = JSON.parse(JSON.stringify(receiver.serialize()));
    expect(JSON.stringify(saved)).not.toContain('approved');
    saved.properties.objectDecoders = { Packet: 'return "untrusted"' };
    const reopened = node('websocket');
    reopened.configure(saved);
    reopened.receive(packet);
    expect(reopened.getOutputData(1)).toBe(packet.data);
    const clone = receiver.clone();
    clone.receive(packet);
    expect(clone.getOutputData(1)).toBe(packet.data);
    receiver.graph.remove(receiver);
    receiver.receive(packet);
    expect(receiver.getOutputData(1)).toBe(packet.data);
    expect(decode).toHaveBeenCalledTimes(1);
});
