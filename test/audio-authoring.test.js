import { jest } from '@jest/globals';
import { LGraph } from '../src/lgraph.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/audio.js';

class AudioParamStub {
    constructor(value) { this.value = value; }
}

function nativeNode(fields = {}) {
    const destinations = new Set();
    return {
        ...fields,
        destinations,
        connect: jest.fn(target => destinations.add(target)),
        disconnect: jest.fn(target => {
            if (!destinations.delete(target)) throw new Error('Route did not exist');
        }),
    };
}

const voices = [];
const decoding = [];
function oneShot(fields) {
    let started = false;
    return nativeNode({
        ...fields,
        start: jest.fn(() => {
            if (started) throw new Error('One-shot node cannot restart');
            started = true;
        }),
        stop: jest.fn(),
    });
}
class AudioContextStub {
    destination = nativeNode();
    sampleRate = 48000;
    createGain() { return nativeNode({ gain: new AudioParamStub(1) }); }
    createConvolver() { return nativeNode({ buffer: null, normalize: true }); }
    createOscillator() {
        return oneShot({ frequency: new AudioParamStub(440), detune: new AudioParamStub(0), type: 'sine' });
    }
    createBufferSource() {
        const voice = oneShot({ playbackRate: new AudioParamStub(1) });
        voices.push(voice);
        return voice;
    }
    createMediaStreamSource(stream) { return nativeNode({ stream }); }
    createScriptProcessor() { return nativeNode({ onaudioprocess: null }); }
    decodeAudioData(data, complete, fail) { decoding.push({ data, complete, fail }); }
}

const globals = new Map();
function install(name, value) {
    if (!globals.has(name)) globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, value });
}

beforeAll(() => LiteGraph.initialize());
beforeEach(() => {
    voices.length = decoding.length = 0;
    install('AudioContext', AudioContextStub);
    install('AudioParam', AudioParamStub);
});
afterEach(() => {
    jest.restoreAllMocks();
    for (const [name, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
    }
    globals.clear();
});

const add = (graph, name) => graph.add(LiteGraph.createNode('audio/' + name));

test('Audio routing keeps concurrent destinations and releases duplicate destination routes independently', () => {
    const graph = new LGraph();
    const source = add(graph, 'gain');
    const mixer = add(graph, 'mixer');
    const speakerA = add(graph, 'destination');
    const speakerB = add(graph, 'destination');

    source.connect(0, mixer, 0);
    source.connect(0, mixer, 2);
    source.connect(0, speakerA, 0);
    source.connect(0, speakerB, 0);
    expect(source.audionode.connect.mock.calls.map(([target]) => target)).toEqual([
        mixer.audionode1, mixer.audionode2, speakerA.audionode,
    ]);

    mixer.disconnectInput(0);
    speakerA.disconnectInput(0);
    expect(source.audionode.destinations.has(speakerA.audionode)).toBe(true);
    expect(source.audionode.destinations.has(mixer.audionode2)).toBe(true);
    graph.remove(source);
    expect(source.audionode.destinations.size).toBe(0);
    expect(source.audionode.disconnect).toHaveBeenCalledTimes(3);
});

test('Oscillator creates a new native voice on restart and reuses the saved graph link', () => {
    const graph = new LGraph();
    const oscillator = add(graph, 'oscillator');
    const gain = add(graph, 'gain');
    oscillator.setProperty('frequency', 220);
    oscillator.connect(0, gain, 0);
    const links = [...oscillator.outputs[0].links];
    const first = oscillator.audionode;
    oscillator.onStart();
    oscillator.onStop();
    oscillator.onStart();
    const second = oscillator.audionode;
    expect(second).not.toBe(first);
    expect(first.start).toHaveBeenCalledTimes(1);
    expect(first.stop).toHaveBeenCalledTimes(1);
    expect(first.destinations.size).toBe(0);
    expect(second.start).toHaveBeenCalledTimes(1);
    expect(second.frequency.value).toBe(220);
    expect(second.destinations.has(gain.audionode)).toBe(true);
    expect(oscillator.outputs[0].links).toEqual(links);
    graph.remove(oscillator);
    expect(second.stop).toHaveBeenCalledTimes(1);
});

test('Source and Convolver ignore stale decode results, and Source owns each voice once', () => {
    const requests = [];
    install('XMLHttpRequest', class {
        status = 200;
        response = new ArrayBuffer(4);
        abort = jest.fn();
        open(_method, url) { this.url = url; }
        send() { requests.push(this); }
    });
    const graph = new LGraph();
    const source = add(graph, 'source');
    source.addOutput('buffer', 'audiobuffer');
    source.setProperty('src', 'first.wav');
    requests[0].onload();
    source.setProperty('src', 'second.wav');
    const currentBuffer = {};
    decoding[0].complete({ stale: true });
    source.onExecute();
    expect(source.getOutputData(1)).toBeNull();
    requests[1].onload();
    decoding[1].complete(currentBuffer);
    source.onExecute();
    expect(source.getOutputData(1)).toBe(currentBuffer);

    source.onAction('Play');
    expect(source._audionodes).toHaveLength(1);
    const ended = voices[0].onended;
    ended();
    expect(source._audionodes).toHaveLength(0);
    expect(voices[0].destinations.size).toBe(0);
    source.onAction('Play');
    source.onAction('Stop');
    expect(voices[1].stop).toHaveBeenCalledTimes(1);
    expect(voices[1].destinations.size).toBe(0);

    const convolver = add(graph, 'convolver');
    convolver.setProperty('impulse_src', 'room.wav');
    requests[2].onload();
    graph.remove(convolver);
    decoding[2].complete({ room: true });
    expect(convolver.audionode.buffer).toBeNull();
    expect(requests[0].abort).toHaveBeenCalledTimes(1);
    expect(requests[2].abort).toHaveBeenCalledTimes(1);
});

test('Microphone stops every track in obsolete and active streams', async () => {
    const replies = [];
    const getUserMedia = jest.fn(() => new Promise(resolve => replies.push(resolve)));
    install('navigator', { mediaDevices: { getUserMedia } });
    const graph = new LGraph();
    const mic = add(graph, 'media_source');
    mic.onStart();
    mic.onStop();
    mic.onStart();
    const oldTracks = [{ stop: jest.fn() }, { stop: jest.fn() }];
    replies[0]({ getTracks: () => oldTracks });
    await Promise.resolve();
    for (const track of oldTracks) expect(track.stop).toHaveBeenCalledTimes(1);
    expect(mic.audiosource_node).toBeNull();

    const currentTracks = [{ stop: jest.fn() }, { stop: jest.fn() }];
    replies[1]({ getTracks: () => currentTracks });
    await Promise.resolve();
    const active = mic.audiosource_node;
    mic.onAction('Stop');
    mic.setProperty('gain', 0.8);
    expect(mic.audionode.gain.value).toBe(0);
    mic.onAction('Play');
    expect(mic.audionode.gain.value).toBe(0.8);
    graph.remove(mic);
    expect(active.destinations.size).toBe(0);
    for (const track of currentTracks) expect(track.stop).toHaveBeenCalledTimes(1);
});

test('Audio Script bypasses disabled code even if an earlier callback was compiled', () => {
    const graph = new LGraph();
    const node = add(graph, 'script');
    const previous = LiteGraph.allow_scripts;
    const input = Float32Array.of(0.25, 0.5);
    const output = new Float32Array(2);
    const buffer = data => ({ numberOfChannels: 1, getChannelData: () => data });
    const event = { inputBuffer: buffer(input), outputBuffer: buffer(output) };
    try {
        LiteGraph.allow_scripts = false;
        node.setProperty('code', 'this.onaudioprocess = event => event.outputBuffer.getChannelData(0).fill(1);');
        node.onStart();
        node.audionode.onaudioprocess(event);
        expect(output).toEqual(input);
        LiteGraph.allow_scripts = true;
        node.audionode.onaudioprocess(event);
        expect(output).toEqual(Float32Array.of(1, 1));
        LiteGraph.allow_scripts = false;
        node.audionode.onaudioprocess(event);
        expect(output).toEqual(input);
    } finally {
        LiteGraph.allow_scripts = previous;
    }
});

test('Audio Signal clamps to edge bins and clears a missing spectrum', () => {
    const graph = new LGraph();
    const node = add(graph, 'signal');
    const read = jest.spyOn(node, 'getInputData').mockReturnValue(Uint8Array.of(25, 50, 100, 255));
    node.setProperty('band', -1);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(25 / 255);
    node.setProperty('band', 18000);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(1);
    read.mockReturnValue(null);
    node.onExecute();
    expect(node.getOutputData(0)).toBeNull();
});
