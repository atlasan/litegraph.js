import library = require('@litegraph/litegraph');
import nodeLibrary = require('@litegraph/litegraph/node');
const graph: library.LGraph = new nodeLibrary.LGraph();
const node = library.LiteGraph.createNode('basic/const');
if (node) graph.add(node);
graph.runStep(1, true, 1);
void graph.clearAsync();

import core = require('@litegraph/litegraph/core');
const coreGraph: library.LGraph = new core.LGraph();
void coreGraph.clearAsync();

const socket = library.LiteGraph.createNode<library.WebSocketClientNode>('network/websocket')!;
const dispose: () => void = socket.registerObjectDecoder('Packet', data => ({ value: data.value }));
const peer = library.LiteGraph.createNode<library.WebRTCNode>('network/webrtc')!;
const task: Promise<void> = peer.handleAnswer('{"type":"answer","sdp":"fixture"}');
peer.setupDataChannel();
void dispose; void task;
