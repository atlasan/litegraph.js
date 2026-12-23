import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import '../src/nodes/logic.js';
import '../src/nodes/objects.js';
import '../src/nodes/network.js';
import '../src/nodes/graphics.js';

beforeAll(() => LiteGraph.initialize());
afterEach(() => { jest.restoreAllMocks(); delete globalThis.document; });
const mark = profile => ({ version: 1, profile });
const oldDocument = type => ({ version: 0.4, litegraph_version: '0.18.1', litegraph_modes: 2, config: {}, nodes: [{ id: 'old', type, pos: [91, 73], size: [220, 90], mode: LiteGraph.ALWAYS, properties: {} }], links: [] });
const load = (type, profile) => { const graph = new LGraph(); graph.configure(oldDocument(type), false, {compatibilityProfile: profile}); return [graph, graph.getNodeById('old')]; };

const historical=JSON.parse(fs.readFileSync(new URL('./fixtures/node-base-compatibility/historical-policies.json',import.meta.url),'utf8'));

test.each(['legacy','current'])('WebSocket Stop preserves selected lifetime; removal always releases: %s', profile => {
    const [graph,node]=load('network/websocket',profile);const socket={close:jest.fn(),onmessage:jest.fn()};node._ws=socket;
    graph.start(0, {manual:true});graph.stop();expect(socket.close).toHaveBeenCalledTimes(profile==='legacy'?0:1);
    graph.remove(node);expect(socket.close).toHaveBeenCalledTimes(1);expect(socket.onmessage).toBeNull();
});

test.each(['legacy','current'])('WebRTC Stop preserves selected lifetime; reconfigure always releases: %s', profile => {
    const [graph,node]=load('network/webrtc',profile);const peer={close:jest.fn()};const channel={close:jest.fn()};node.peerConnection=peer;node.dataChannel=channel;
    graph.start(0, {manual:true});graph.stop();expect(peer.close).toHaveBeenCalledTimes(profile==='legacy'?0:1);
    node.configure(node.serialize());expect(peer.close).toHaveBeenCalledTimes(1);expect(channel.close).toHaveBeenCalledTimes(1);
});

test('removing a legacy containing subgraph closes its persistent descendant', async () => {
    const graph=new LGraph();const outer=graph.add(LiteGraph.createNode('graph/subgraph'));const node=outer.subgraph.add(LiteGraph.createNode('network/websocket'));
    node.litegraph_compatibility=mark('legacy');const socket={close:jest.fn()};node._ws=socket;
    await graph.removeAsync(outer);expect(socket.close).toHaveBeenCalledTimes(1);expect(outer.subgraph._nodes).toContain(node);
});

test('a legacy live connection can notify while stopped, but a retired callback cannot notify after removal', () => {
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,'WebSocket');
    class Socket { constructor(){this.readyState=1;} close(){this.closed=true;} }
    Object.defineProperty(globalThis,'WebSocket',{configurable:true,value:Socket});
    try {
        const [graph,node]=load('network/websocket','legacy');node.properties.runOnServerToo=true;node.properties.auto_reconnect=false;
        node.connectSocket();const socket=node._ws;const message=socket.onmessage;const receive=jest.spyOn(node,'receive');
        graph.start(0,{manual:true});graph.stop();message({data:JSON.stringify({type:0,channel:1,data:42})});
        expect(receive).toHaveBeenCalledTimes(1);expect(socket.closed).toBeUndefined();
        graph.remove(node);message({data:JSON.stringify({type:0,channel:1,data:99})});
        expect(receive).toHaveBeenCalledTimes(1);expect(socket.closed).toBe(true);
    } finally { if(descriptor)Object.defineProperty(globalThis,'WebSocket',descriptor);else delete globalThis.WebSocket; }
});

test('explicit owner disposal releases legacy sessions without clearing saved nodes or configuration', async () => {
    const [graph,node]=load('network/websocket','legacy');const socket={close:jest.fn()};node._ws=socket;
    graph.start(0,{manual:true});graph.stop();expect(socket.close).not.toHaveBeenCalled();
    const before=graph.serialize();await graph.releaseResources();
    expect(socket.close).toHaveBeenCalledTimes(1);expect(graph.getNodeById('old')).toBe(node);
    expect(graph.serialize()).toEqual(before);await graph.releaseResources();expect(socket.close).toHaveBeenCalledTimes(1);
});

test('legacy Stop retains live host decoders, while owner disposal retires callbacks', async () => {
    const [graph,node]=load('network/websocket','legacy');const data={object_class:'Point',x:3};
    node.registerObjectDecoder('Point',()=>42);graph.start(0,{manual:true});graph.stop();
    expect(node.decodeObject(data)).toBe(42);await graph.releaseResources();expect(node.decodeObject(data)).toBe(data);
});
