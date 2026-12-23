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

import headless = require('@litegraph/litegraph/headless');
import compiled = require('@litegraph/litegraph/compile');
const headlessGraph: library.LGraph = new headless.LGraph();
headlessGraph.setClock({ now: () => 0 }).step({ dt: 0.125 });
const headlessCanvas: typeof library.LGraphCanvas | null = headless.LiteGraph.LGraphCanvas;
void headlessCanvas;
const refusedOrPlan = compiled.compileGraph(headlessGraph);
if (!refusedOrPlan.ok) for (const { node, reason } of refusedOrPlan.issues) void [node, reason.length];

const socket = library.LiteGraph.createNode<library.WebSocketClientNode>('network/websocket')!;
const dispose: () => void = socket.registerObjectDecoder('Packet', data => ({ value: data.value }));
const peer = library.LiteGraph.createNode<library.WebRTCNode>('network/webrtc')!;
const task: Promise<void> = peer.handleAnswer('{"type":"answer","sdp":"fixture"}');
peer.setupDataChannel();
void dispose; void task;
