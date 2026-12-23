import {jest} from '@jest/globals';
import {LiteGraph} from '../src/litegraph.js';
import {LGraph} from '../src/lgraph.js';
import {LGraphNode} from '../src/lgraphnode.js';
import '../src/nodes/network.js';
import '../src/subgraph.js';

beforeAll(() => LiteGraph.initialize());
const empty = () => ({nodes: [], links: []});
const mark = {version: 1, profile: 'current'};

test.each([false, true])('replacement retires old transport and permits exact ID reuse: keep_old=%s', keep => {
    const graph = new LGraph();
    const old = graph.add(LiteGraph.createNode('network/websocket'));
    const socket = {close: jest.fn()}; old._ws = socket;
    const doc = old.serialize(); doc.properties.url = ''; doc.pos = [91, 73];
    graph.configure({nodes: [doc], links: [], config: {litegraph_compatibility: mark}}, keep);
    const replacement = graph.getNodeById(doc.id);
    expect(replacement).not.toBe(old); expect(graph._nodes).toEqual([replacement]);
    expect(replacement.id).toBe(doc.id); expect(Array.from(replacement.pos)).toEqual([91, 73]);
    expect(replacement.inputs.map(slot => [slot.name, slot.type])).toEqual(doc.inputs.map(slot => [slot.name, slot.type]));
    expect(old.graph).toBeNull(); expect(old._ws).toBeNull(); expect(socket.close).toHaveBeenCalledTimes(1);
    graph.clear();
});

test('kept configuration retains graph identity, settings, clock and running schedule without replaying lifecycle', () => {
    const graph = new LGraph(); graph.config.hostSetting = 'retained'; graph.vars.host = 42;
    const old = graph.add(new LGraphNode('old')); const removed = old.onRemoved = jest.fn(() => graph.remove(old));
    const stopped = graph.onStopEvent = jest.fn(); const played = graph.onPlayEvent = jest.fn();
    graph.start(0, {manual: true});
    const id = graph.id, start = graph.starttime, revision = graph.revision;
    graph.configure(empty(), true);
    expect(graph.id).toBe(id); expect(graph.starttime).toBe(start); expect(graph.revision).toBe(revision);
    expect(graph.config.hostSetting).toBe('retained'); expect(graph.vars.host).toBe(42);
    expect(graph.status).toBe(LGraph.STATUS_RUNNING); expect(played).toHaveBeenCalledTimes(1); expect(stopped).not.toHaveBeenCalled();
    expect(removed).toHaveBeenCalledTimes(1); expect(graph.getNodeById(old.id)).toBeUndefined();
    expect(graph._nodes).toEqual([]); graph.stop();
});

test('kept replacement detaches groups and clears omitted obsolete links and routes', () => {
    const graph = new LGraph(); const node = graph.add(new LGraphNode('old'));
    const group = new LiteGraph.LGraphGroup('old group'); graph.add(group);
    graph.links.stale = {origin_id: node.id}; graph.reroutes.set('stale', {}); graph.floating_links.set('stale', {});
    graph.configure({nodes: []}, true);
    expect(group.graph).toBeNull(); expect(node.graph).toBeNull();
    expect(graph.links).toEqual({}); expect(graph.reroutes.size).toBe(0); expect(graph.floating_links.size).toBe(0);
});

test('kept replacement observes async descendant retirement even when another owner throws', async () => {
    const graph = new LGraph(); const outer = graph.add(LiteGraph.createNode('graph/subgraph'));
    const child = outer.subgraph.add(new LGraphNode('async owner')); let finish;
    child._releaseResources = () => new Promise(resolve => {finish = resolve;});
    const bad = graph.add(new LGraphNode('throwing owner')); bad.onRemoved = () => {throw new Error('retire failed');};
    expect(() => graph.configure(empty(), true)).toThrow('retire failed');
    expect(graph._nodes).toEqual([]); expect(graph.getNodeById(bad.id)).toBeUndefined(); expect(bad.graph).toBeNull();
    let idle = false; const pending = graph.whenIdle().then(() => {idle = true;});
    await Promise.resolve(); expect(idle).toBe(false); finish(); await pending; expect(idle).toBe(true);
    expect(outer.subgraph._nodes).toContain(child);
});

test('invalid kept imports refuse before retiring the existing owner', () => {
    const graph = new LGraph(); const node = graph.add(new LGraphNode('preserved')); node.onRemoved = jest.fn();
    const result = graph.configureValidated({nodes: [], config: {litegraph_compatibility: {version: 2, profile: 'legacy'}}}, {keep_old: true});
    expect(result.ok).toBe(false); expect(graph._nodes).toEqual([node]); expect(node.onRemoved).not.toHaveBeenCalled();
});

test('kept replacement cancels an obsolete pending start without starting the replacement', async () => {
    const graph = new LGraph(); const node = graph.add(new LGraphNode('loading'));
    let ready; node.initialization_state = 'loading'; node.ready = new Promise(resolve => {ready = resolve;});
    const pending = graph.startAsync(0, {manual: true}); await Promise.resolve();
    graph.configure(empty(), true); node.initialization_state = 'ready'; ready(node);
    expect(await pending).toBe(false); expect(graph.status).toBe(LGraph.STATUS_STOPPED);
    expect(node.graph).toBeNull(); expect(graph._nodes).toEqual([]);
});
