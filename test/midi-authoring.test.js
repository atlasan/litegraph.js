import { jest } from '@jest/globals';
import { LGraph } from '../src/lgraph.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/midi.js';

const make = type => LiteGraph.createNode('midi/' + type);
const originalGlobals = new Map();
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const message = bytes => new LiteGraph.MIDIEvent(bytes);

function install(name, value) {
    originalGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, value });
}

beforeAll(() => LiteGraph.initialize());
afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    for (const [name, descriptor] of originalGlobals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
    }
    originalGlobals.clear();
});

test('MIDI messages decode channels and short messages, and Event emits independent packets', () => {
    const node = make('event');
    const trigger = jest.spyOn(node, 'trigger').mockImplementation(() => {});
    node.setProperty('cmd', 'note off');
    node.setProperty('channel', 7);
    node.setProperty('value1', 42);
    node.onAction('send');
    node.setProperty('value1', 43);
    node.onAction('send');
    const first = trigger.mock.calls[0][1];
    expect(Array.from(first.data)).toEqual([0x87, 42, 1]);
    expect(first).toMatchObject({ cmd: 0x80, channel: 7, cmd_str: 'note off' });
    expect(first.toHexString()).toBe('87 2a 1');
    first.setup([0xc7, 5]);
    expect(Array.from(first.data)).toEqual([0xc7, 5, 0]);
    expect(first.toHexString()).toBe('c7 5 0');
    expect(message([0x97, 60, 0]).cmd).toBe(0x80);
    expect(() => node.onAction('assign', {})).not.toThrow();
});

test('Transpose, Quantize and Play recognize notes on every channel', () => {
    const transpose = make('transpose');
    const quantize = make('quantize');
    const instrument = { play: jest.fn() };
    install('AudioSynth', class { createInstrument() { return instrument; } });
    const played = make('play');
    const transposed = jest.spyOn(transpose, 'trigger');
    const quantized = jest.spyOn(quantize, 'trigger');
    const on = message([0x96, 69, 100]);
    const off = message([0x86, 69, 0]);
    transpose.setProperty('amount', -100);
    transpose.onAction('in', on);
    expect(Array.from(transposed.mock.calls[0][1].data)).toEqual([0x96, 0, 100]);
    expect(on.data[1]).toBe(69);
    quantize.setProperty('scale', 'G#');
    quantize.onAction('note', on);
    quantize.onAction('note', off);
    expect(quantized.mock.calls.map(([, event]) => Array.from(event.data))).toEqual([
        [0x96, 68, 100], [0x86, 68, 0],
    ]);
    played.onAction('note', on);
    played.onAction('note', off);
    expect(played.instrument.play).toHaveBeenCalledTimes(1);
    expect(played.instrument.play).toHaveBeenCalledWith('A', 4, 1, 0.5);
});

test('Web MIDI uses actual port IDs, publishes before dispatch, and removes stopped subscriptions', async () => {
    const input = new EventTarget();
    input.connection = 'closed';
    input.open = jest.fn(async () => {});
    input.close = jest.fn(async () => {});
    const output = { send: jest.fn() };
    const access = new EventTarget();
    access.inputs = new Map([['opaque-input', input]]);
    access.outputs = new Map([['opaque-output', output]]);
    const pending = [];
    const request = jest.fn(() => new Promise(resolve => { pending.push(resolve); }));
    install('navigator', { requestMIDIAccess: request });
    const graph = new LGraph();
    const node = make('input');
    const rejected = make('input');
    expect(request).not.toHaveBeenCalled();
    graph.add(node);
    graph.add(rejected);
    node.onStart();
    rejected.onStart();
    await flush();
    // Both interfaces requested access. Remove the second before either reply arrives.
    graph.remove(rejected);
    pending[1](access);
    pending[0](access);
    await flush();
    expect(rejected._midi).toBeNull();
    request.mockResolvedValue(access);
    const second = graph.add(make('input'));
    second.onStart();
    const sender = graph.add(make('output'));
    sender.addOutput('on_midi', LiteGraph.EVENT);
    const sent = jest.spyOn(sender, 'trigger');
    await flush();
    const received = jest.spyOn(node, 'trigger').mockImplementation((name, event) => {
        if (name === 'on_midi') expect(node.getOutputData(1)).toBe(event);
    });
    const event = new Event('midimessage');
    event.data = Uint8Array.of(0x93, 60, 80);
    input.dispatchEvent(event);
    expect(received.mock.calls[0][0]).toBe('on_midi');
    expect(node._midi.state.note[60]).toBe(80);
    await node.onStop();
    input.dispatchEvent(event);
    expect(received).toHaveBeenCalledTimes(2);
    expect(second.getOutputData(1).data[1]).toBe(60);
    expect(input.open).toHaveBeenCalledTimes(1);
    expect(input.close).not.toHaveBeenCalled();
    await second.onStop();
    expect(input.close).toHaveBeenCalledTimes(1);
    const program = message([0xc3, 10]);
    sender.onAction('send', program);
    expect(Array.from(output.send.mock.calls[0][0])).toEqual([0xc3, 10]);
    expect(sent.mock.calls[0].slice(0, 2)).toEqual(['on_midi', program]);
    graph.clear();
});

test('MIDI file replacement ignores stale results and assembles channel status bytes', () => {
    const graph = new LGraph();
    const node = graph.add(make('fromFile'));
    const requests = [];
    jest.spyOn(LiteGraph, 'fetchFile').mockImplementation((url, _type, complete) => requests.push([url, complete]));
    const parse = jest.fn(() => ({ tracks: 1, track: [{ event: [
        { type: 0xc, channel: 3, data: 0, deltaTime: 0 },
        { type: 0x9, channel: 4, data: [60, 100], deltaTime: 0 },
    ] }] }));
    install('MidiParser', { parse });
    const emitted = jest.spyOn(node, 'trigger');
    node.setProperty('url', 'old.mid');
    node.setProperty('url', 'new.mid');
    requests[0][1](new ArrayBuffer(1));
    expect(parse).not.toHaveBeenCalled();
    requests[1][1](new ArrayBuffer(1));
    node.onExecute();
    node.onExecute();
    expect(emitted.mock.calls.map(([, event]) => Array.from(event.data))).toEqual([
        [0xc3, 0, 0], [0x94, 60, 100],
    ]);
    node.setProperty('url', 'third.mid');
    graph.remove(node);
    requests[2][1](new ArrayBuffer(1));
    expect(parse).toHaveBeenCalledTimes(1);
});

test('Generator cancels detached timers and Keys releases its held pitch on an outside mouse-up', () => {
    jest.useFakeTimers({ doNotFake: ['performance'] });
    const graph = new LGraph();
    const generator = graph.add(make('generator'));
    const generated = jest.spyOn(generator, 'trigger');
    generator.setProperty('notes', ' , invalid ');
    generator.onAction('generate');
    expect(generated).not.toHaveBeenCalled();
    generator.setProperty('notes', 'A');
    generator.onAction('generate');
    graph.remove(generator);
    jest.runOnlyPendingTimers();
    expect(generated).toHaveBeenCalledTimes(1);

    const keys = make('keys');
    const events = jest.spyOn(keys, 'trigger');
    expect(keys.onMouseDown(null, [-5, 75])).toBe(false);
    expect(keys.onMouseDown(null, [10, 75])).toBe(true);
    keys.setProperty('start_octave', 3);
    keys.onMouseUp(null, [500, -20]);
    expect(events.mock.calls.map(([, event]) => Array.from(event.data))).toEqual([
        [0x90, 41, 100], [0x80, 41, 100],
    ]);
});
