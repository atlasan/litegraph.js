import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import dgram from 'node:dgram';
import { WebSocket } from 'ws';
import { io } from 'socket.io-client';
import { createRequire } from 'node:module';
import { bundlePath } from '../local-build.mjs';

const require = createRequire(import.meta.url);
const { LiteGraph, LGraph } = require(bundlePath('build_node/litegraph_nodejs.full.cjs'));
LiteGraph.logging_set_level(0);

async function fixture(type) {
    const graph = new LGraph();
    const node = LiteGraph.createNode(type);
    assert.ok(node, type);
    node.log = node.warn = node.error = () => {};
    node.properties.port = 0;
    node.properties.host = '127.0.0.1';
    graph.add(node);
    await graph.whenReady();
    return { graph, node };
}

test('graph stop closes WebSocket server and connected clients; graph can restart', { timeout: 5000 }, async () => {
    const { graph, node } = await fixture('network/server/websocket');
    let client;
    try {
        graph.start(100);
        node.startServer();
        const server = node.server;
        await once(server, 'listening');
        client = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
        await once(client, 'open');
        const closed = once(server, 'close');
        const disconnected = once(client, 'close');
        await graph.stopAsync();
        await Promise.all([closed, disconnected]);
        assert.equal(node.server, null);
        assert.equal(node.status, 'stopped');
        assert.equal(node._clients.size, 0);
        graph.start(100);
        node.startServer();
        const replacement = node.server;
        await once(replacement, 'listening');
        const removed = once(replacement, 'close');
        await graph.clearAsync();
        await removed;
        assert.equal(node.server, null);
    } finally { client?.terminate(); graph.clear(); }
});

test('editing a running WebSocket server port rebinds the current server', { timeout: 5000 }, async () => {
    const { graph, node } = await fixture('network/server/websocket');
    try {
        node.startServer();
        const original = node.server;
        await once(original, 'listening');
        const port = original.address().port;
        const closed = once(original, 'close');
        node.setProperty('port', port);
        await closed;
        const replacement = node.server;
        assert.notEqual(replacement, original);
        if (!replacement.address()) await once(replacement, 'listening');
        assert.equal(replacement.address().port, port);
        assert.equal(node.status, 'running');
    } finally { await graph.clearAsync(); }
});

test('UDP node receives loopback data and graph stop releases the socket', { timeout: 5000 }, async () => {
    const { graph, node } = await fixture('network/server/udp');
    const sender = dgram.createSocket('udp4');
    try {
        graph.start(100);
        node.startServer();
        const server = node.server;
        await once(server, 'listening');
        const received = once(server, 'message');
        sender.send(Buffer.from('{"value":42}'), server.address().port, '127.0.0.1');
        await received;
        assert.deepEqual(node.getOutputData(node.findOutputSlot('dataOut')), { value: 42 });
        assert.equal(node.status, 'running');
        const closed = once(server, 'close');
        await graph.stopAsync();
        await closed;
        assert.equal(node.server, null);
        assert.equal(node._retryTimer, null);
    } finally { sender.close(); graph.clear(); }
});

test('OSC Server publishes the datagram through its saved dataOut port', { timeout: 5000 }, async () => {
    const { graph, node } = await fixture('network/server/osc');
    const sender = dgram.createSocket('udp4');
    try {
        node.setProperty('open_host', '127.0.0.1');
        node.setProperty('open_port', 0);
        const OSC = LiteGraph.LibraryManager.getLib('osc-js');
        const received = new Promise(resolve => {
            node.triggerSlot = (slot, message) => {
                if (slot === 'onMessage') resolve(message);
            };
        });
        node.startServer();
        const socket = node.server.options.plugin.socket;
        if (node.status !== 'running') await once(socket, 'listening');
        sender.send(new OSC.Message('/example', 42).pack(), socket.address().port, '127.0.0.1');
        const message = await received;
        assert.equal(message.address, '/example');
        assert.deepEqual(message.args, [42]);
        assert.equal(node.getOutputData(node.findOutputSlot('dataOut')), message);
    } finally { sender.close(); await graph.clearAsync(); }
});

test('stop and removal cancel a failed server retry', { timeout: 5000 }, async () => {
    for (const cleanup of ['stop', 'clear']) {
        const { graph, node } = await fixture('network/server/websocket');
        let attempts = 0;
        node.properties.retryTimeout = 25;
        node._createServer = () => { attempts++; throw new Error('simulated bind failure'); };
        try {
            graph.start(100);
            node.startServer();
            assert.ok(node._retryTimer);
            graph[cleanup]();
            await new Promise((resolve) => setTimeout(resolve, 60));
            assert.equal(attempts, 1);
            assert.equal(node._retryTimer, null);
            assert.equal(node.server, null);
        } finally { graph.clear(); }
    }
});

test('Socket.IO server constructor is independent of a loaded client global', { timeout: 5000 }, async () => {
    await LiteGraph.LibraryManager.loadLibrary('io');
    const { graph, node } = await fixture('network/server/socketio');
    try {
        node.startServer();
        assert.ok(node.server instanceof LiteGraph.LibraryManager.getLib('socket.io'));
        const httpServer = node.server.httpServer;
        if (!httpServer.listening) await once(httpServer, 'listening');
        const closed = once(httpServer, 'close');
        await graph.clearAsync();
        await closed;
        assert.equal(node.server, null);
    } finally { graph.clear(); }
});

test('Socket.IO tolerates a socket reset after an unrelated HTTP upgrade', { timeout: 5000 }, async () => {
    const { graph, node } = await fixture('network/server/socketio');
    try {
        node.startServer();
        const httpServer = node.server.httpServer;
        if (!httpServer.listening) await once(httpServer, 'listening');
        // Drive the public HTTP upgrade event, then simulate the peer resetting
        // the connection before Engine.IO's delayed destruction of this socket.
        const socket = new EventEmitter();
        socket.writable = true;
        socket.bytesWritten = 0;
        httpServer.emit('upgrade', { url: '/unrelated-upgrade' }, socket, Buffer.alloc(0));
        socket.writable = false;
        assert.doesNotThrow(() => socket.emit('error', Object.assign(new Error('peer reset'), { code: 'ECONNRESET' })));
    } finally { await graph.clearAsync(); }
});

for (const transport of ['polling', 'websocket']) {
    test(`Socket.IO exchanges events over ${transport} and closes with the graph`, { timeout: 8000 }, async () => {
        const { graph, node } = await fixture('network/server/socketio');
        let client;
        try {
            node.startServer();
            const httpServer = node.server.httpServer;
            if (!httpServer.listening) await once(httpServer, 'listening');
            client = io(`http://127.0.0.1:${httpServer.address().port}`, {
                transports: [transport], reconnection: false, timeout: 2000,
            });
            await Promise.race([
                once(client, 'connect'),
                once(client, 'connect_error').then(([error]) => { throw error; }),
            ]);
            assert.equal(client.io.engine.transport.name, transport);
            const payload = { value: 42, transport };
            const echoed = once(client, 'dependency-probe');
            client.emit('dependency-probe', payload);
            assert.deepEqual(await echoed, [[payload]]);
            const echoedMessages = [];
            client.on('message', data => echoedMessages.push(data));
            const message = once(client, 'message');
            client.emit('message', payload);
            assert.deepEqual(await message, [payload]);
            const barrier = once(client, 'dependency-probe');
            client.emit('dependency-probe', payload);
            await barrier;
            assert.deepEqual(echoedMessages, [payload]);
            const disconnected = once(client, 'disconnect');
            await graph.clearAsync();
            await disconnected;
            assert.equal(httpServer.listening, false);
            assert.equal(node.server, null);
        } finally { client?.disconnect(); await graph.clearAsync(); }
    });
}
