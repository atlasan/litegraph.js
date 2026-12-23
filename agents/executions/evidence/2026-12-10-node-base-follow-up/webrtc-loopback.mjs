// Native same-browser WebRTC loopback acceptance; no external STUN/TURN.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const root = path.resolve(process.argv[2] || '.');
const load = name => import(pathToFileURL(path.join(root, name)).href);
const { createEditorApp } = await load('apps/editor/server.js');
const { findFirefox, launchFirefox } = await load('tools/browser/firefox-bidi.mjs');
const app = createEditorApp();
app.get('/network-review', (_req, res) => res.send('<!doctype html><script src="/vendor/gl-matrix-min.js"></script>'));
const server = app.listen(0, '127.0.0.1');
let browser;
try {
    await new Promise(resolve => server.once('listening', resolve));
    browser = await launchFirefox(findFirefox());
    const { context } = await browser.send('browsingContext.create', { type: 'tab' });
    await browser.send('browsingContext.navigate', { context, url: `http://127.0.0.1:${server.address().port}/network-review`, wait: 'complete' });
    const response = await browser.send('script.evaluate', { target: { context }, awaitPromise: true, expression: `(async () => {
        const { LiteGraph, LGraph, LGraphNode } = await import('/build/litegraph.full.js');
        const graph = new LGraph();
        const offerer = graph.add(LiteGraph.createNode('network/webrtc'));
        const answerer = graph.add(LiteGraph.createNode('network/webrtc'));
        for (const node of [offerer, answerer]) {
            node.setProperty('stunServer', '');
            node.setProperty('turnServer', '');
        }
        offerer.connect(0, answerer, 2);
        answerer.connect(1, offerer, 3);
        const events = [];
        const sink = graph.add(new LGraphNode());
        sink.addInput('received', LiteGraph.ACTION);
        sink.onAction = (_action, data) => events.push([data, answerer.getOutputData(3)]);
        answerer.connect(2, sink, 0);
        const wait = async (condition, name) => {
            const started = Date.now();
            while (!condition()) {
                if (Date.now() - started > 15000) throw new Error('Timed out: ' + name);
                await new Promise(resolve => setTimeout(resolve, 20));
            }
        };
        try {
            graph.start(20);
            await wait(() => offerer.dataChannel?.readyState === 'open' && answerer.dataChannel?.readyState === 'open', 'native channels');
            for (const value of [false, 0, null, {value: 'native'}]) {
                const count = events.length;
                offerer.onAction('send', value);
                await wait(() => events.length > count, 'message');
                if (JSON.stringify(events.at(-1)) !== JSON.stringify([value, value])) throw new Error('Data/event mismatch');
            }
            const peer = offerer.peerConnection;
            const channel = offerer.dataChannel;
            const late = answerer.dataChannel.onmessage;
            graph.stop();
            late({data: '"obsolete"'});
            if (offerer.peerConnection || answerer.peerConnection || peer.signalingState !== 'closed') throw new Error('Stop did not detach peers');
            await wait(() => channel.readyState === 'closed', 'native channel close completion');
            if (events.length !== 4 || answerer.getOutputData(3) !== null) throw new Error('Stale callback published: ' + JSON.stringify({events, output: answerer.getOutputData(3), last: answerer._lastReceivedData}));
            graph.start(20);
            await wait(() => offerer.dataChannel?.readyState === 'open' && answerer.dataChannel?.readyState === 'open', 'restart channels');
            if (offerer.peerConnection === peer) throw new Error('Restart reused closed peer');
            offerer.onAction('send', 'restarted');
            await wait(() => events.length === 5, 'restart message');
            return JSON.stringify({nativeLoopback: true, messages: events, stopClosed: true, restartReacquired: true});
        } finally { graph.stop(); graph.clear(); }

    })()` });
    assert.equal(response.type, 'success', JSON.stringify(response.exceptionDetails));
    console.log(response.result.value);
} finally {
    await browser?.close();
    server.close();
}
