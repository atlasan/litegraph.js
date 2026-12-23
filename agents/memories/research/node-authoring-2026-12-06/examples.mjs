// Investigation-only new-node examples. Run from repository root; no production imports.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { LiteGraph } = await import(pathToFileURL(path.resolve('src/litegraph.js')));
const { LGraph } = await import(pathToFileURL(path.resolve('src/lgraph.js')));
const { LGraphNode } = await import(pathToFileURL(path.resolve('src/lgraphnode.js')));
LiteGraph.initialize();
class Gain {
    static inputProperties = { gain: 'gain' };
    static def = { title: 'Gain', description: 'Multiply a numeric value by a gain.', usage: 'Wire value; set or wire gain (default 1). Missing or nonfinite data yields undefined.', execution: { pure: true } };
    constructor() { this.addInput('value', 'number'); this.addInput('gain', 'number'); this.addOutput('value', 'number'); this.addProperty('gain', 1, 'number'); }
    onExecute() { const value = this.getInputData(0), gain = this.getInputOrProperty('gain'); this.setOutputData(0, Number.isFinite(value) && Number.isFinite(gain) ? value * gain : undefined); }
}
class Counter {
    static def = { title: 'Counter', description: 'Count step actions; reset restores zero.', usage: 'Runtime count survives stop/start; clone and reopen begin at zero.' };
    constructor() { this.mode = LiteGraph.ON_EVENT; this.addInput('step', LiteGraph.ACTION); this.addInput('reset', LiteGraph.ACTION); this.addOutput('count', 'number'); this.addOutput('changed', LiteGraph.EVENT); this._count = 0; }
    onExecute() { this.setOutputData(0, this._count); }
    onAction(action, _param, options) { if (action !== 'step' && action !== 'reset') return; this._count = action === 'reset' ? 0 : this._count + 1; this.setOutputData(0, this._count); this.triggerSlot(1, this._count, null, options); }
}
class Gate {
    static inputProperties = { enabled: 'enabled' };
    static def = { title: 'Gate', description: 'Forward an action payload only while enabled.', usage: 'Set or wire enabled; only boolean true passes. Payload and call options are forwarded unchanged.' };
    constructor() { this.mode = LiteGraph.ON_EVENT; this.addInput('send', LiteGraph.ACTION); this.addInput('enabled', 'boolean'); this.addOutput('sent', LiteGraph.EVENT); this.addProperty('enabled', true, 'boolean'); }
    onAction(action, param, options) { if (action === 'send' && this.getInputOrProperty('enabled') === true) this.triggerSlot(0, param, null, options); }
}
class TextRequest {
    static inputProperties = { url: 'url' };
    static def = { title: 'Text request', description: 'Load text on an explicit action.', usage: 'Retains last success. Stop/remove cancels; load explicitly retries. Requires fetch and AbortController.' };
    constructor() {
        this.mode = LiteGraph.ON_EVENT; this.addInput('load', LiteGraph.ACTION); this.addInput('url', 'string');
        this.addOutput('text', 'string'); this.addOutput('loaded', LiteGraph.EVENT); this.addOutput('failed', LiteGraph.EVENT);
        this.addProperty('url', '', 'string'); this._epoch = 0; this._controller = null; this._pending = false; this._text = undefined;
    }
    onExecute() { this.setOutputData(0, this._text); }
    onAction(action, _param, options) { if (action === 'load') this.load(options); }
    load(options) {
        this.cancel(); const owner = this.graph, epoch = this._epoch, url = this.getInputOrProperty('url');
        if (!owner || typeof url !== 'string' || !url) return;
        const controller = this._controller = new AbortController(); this._pending = true;
        this._task = fetch(url, { signal: controller.signal }).then(response => { if (!response.ok) throw new Error('Request failed'); return response.text(); })
            .then(text => { if (epoch !== this._epoch || this.graph !== owner) return; this._text = text; this.setOutputData(0, text); this.triggerSlot(1, text, null, options); })
            .catch(_error => { if (epoch !== this._epoch || this.graph !== owner) return; this.triggerSlot(2, 'Text request failed', null, options); })
            .finally(() => { if (epoch === this._epoch) { this._pending = false; this._controller = null; } });
    }
    cancel() { this._epoch++; this._controller?.abort(); this._controller = null; this._pending = false; }
    onStop() { this.cancel(); }
    onRemoved() { this.cancel(); }
    onConfigure() { this.cancel(); }
}
class Readout {
    static def = { title: 'Readout', description: 'Display a finite numeric input.', usage: 'Run to observe; missing or invalid values display an em dash. Drawing never pulls upstream.' };
    constructor() { this.addInput('value', 'number'); this._text = '—'; }
    onExecute() { const value = this.getInputData(0), text = Number.isFinite(value) ? String(value) : '—'; if (text !== this._text) { this._text = text; this.setDirtyCanvas(true, false); } }
    onDrawForeground(ctx) { ctx.fillText(this._text, 8, 24); }
}
for (const [name, ctor] of Object.entries({ gain: Gain, counter: Counter, gate: Gate, request: TextRequest, readout: Readout })) LiteGraph.registerNodeType(`authoring/${name}`, ctor);
const checked = [];
for (const model of ['legacy', 'ancestors']) {
    const graph = new LGraph(); graph.config.execution = model;
    const source = graph.add(new LGraphNode()); source.addOutput('value', 'number'); source.onExecute = function () { this.setOutputData(0, 3); };
    const gain = graph.add(LiteGraph.createNode('authoring/gain')), display = graph.add(LiteGraph.createNode('authoring/readout'));
    source.connect(0, gain, 0); gain.connect(0, display, 0); gain.setProperty('gain', 2); graph.runStep(1, true); assert.equal(display._text, '6');
    const wire = graph.add(new LGraphNode()); wire.addOutput('value', 'number'); wire.connect(0, gain, 1); wire.setOutputData(0, undefined); gain.onExecute(); assert.equal(gain.getOutputData(0), undefined); assert.equal(gain.properties.gain, 2);
    gain.disconnectInput(1); gain.onExecute(); assert.equal(gain.getOutputData(0), 6);
    const copy = LiteGraph.createNode('authoring/gain'); copy.configure(JSON.parse(JSON.stringify(gain.serialize()))); assert.equal(copy.properties.gain, 2);
    const counter = graph.add(LiteGraph.createNode('authoring/counter'));
    const sink = graph.add(new LGraphNode()); sink.mode = LiteGraph.ON_EVENT; sink.addInput('event', LiteGraph.ACTION); sink.addInput('count', 'number');
    const seen = []; sink.onAction = (_action, param, options) => seen.push([param, sink.getInputData(1), options.marker]); counter.connect(1, sink, 0); counter.connect(0, sink, 1);
    counter.actionDo('step', null, { marker: 'scope' }); assert.deepEqual(seen, [[1, 1, 'scope']]); counter.actionDo('step'); assert.equal(counter._count, 2);
    graph.status = LGraph.STATUS_RUNNING; graph.stop();
    assert.equal(counter._count, 2);
    const restored = LiteGraph.createNode('authoring/counter'); restored.configure(JSON.parse(JSON.stringify(counter.serialize()))); assert.equal(restored._count, 0);
    const gate = graph.add(LiteGraph.createNode('authoring/gate')); gate.connect(0, sink, 0);
    for (const payload of [false, 0, null, undefined]) { gate.actionDo('send', payload, { marker: 'gate' }); assert.equal(seen.at(-1)[0], payload); }
    const before = seen.length; gate.setProperty('enabled', false); gate.actionDo('send', 1); assert.equal(seen.length, before);
    const jsonBefore = JSON.stringify(graph.serialize()), painted = []; display.onDrawForeground({ fillText: (...args) => painted.push(args) }); display.onDrawForeground({ fillText: () => {} }); assert.equal(JSON.stringify(graph.serialize()), jsonBefore); assert.equal(painted[0][0], '6');
    graph.clear(); checked.push(`${model}: gain/wired undefined/fallback/reopen; counter publication/options/runtime reset; gate falsy payloads; cached draw`);
}
const graph = new LGraph(), request = graph.add(LiteGraph.createNode('authoring/request'));
const pending = [], oldFetch = globalThis.fetch;
globalThis.fetch = () => new Promise(resolve => pending.push(resolve));
try {
    request.setProperty('url', 'old'); request.load({}); const oldTask = request._task;
    request.setProperty('url', 'new'); request.load({}); const newTask = request._task;
    pending[1]({ ok: true, text: async () => 'new' }); await newTask;
    pending[0]({ ok: true, text: async () => 'old' }); await oldTask; assert.equal(request._text, 'new');
    request.load({}); const removedTask = request._task; graph.remove(request); pending[2]({ ok: true, text: async () => 'late' }); await removedTask; assert.equal(request._text, 'new');
    assert.equal(JSON.stringify(request.serialize()).includes('_controller'), false); checked.push('request: reverse completion; ignored abort after removal; transient resource exclusion');
} finally { globalThis.fetch = oldFetch; graph.clear(); }
process.stdout.write(JSON.stringify({ checked, limits: 'Deterministic source-level examples, no browser/host or complete mode matrix.' }, null, 2) + '\n');
