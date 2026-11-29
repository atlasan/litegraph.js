import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';

/**
 * Promoted widgets (Wave 3b, step 8): an interface input linked to an inner widget input shows that
 * widget on the subgraph node; the value belongs to the instance. Cases adapted from the ideas of
 * Comfy-Org/litegraph.js @ ea0e1a8 (MIT), test/subgraph/SubgraphWidgetPromotion.test.ts.
 */

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Src { constructor() { this.addOutput('v', 'number'); this.addProperty('v', 3); } onExecute() { this.setOutputData(0, this.properties.v); } }
    // reads its property (not getWidgetValue): the promoted value must reach it anyway
    class Scale {
        constructor() {
            this.addInput('x', 'number');
            this.addOutput('y', 'number');
            this.addOutput('raw', 'number');
            this.addProperty('k', 2);
            this.addProperty('offset', 0);
            this.addWidget('number', 'k', 2, null, { property: 'k', precision: 0 });
            this.addWidget('number', 'offset', 0, null, { property: 'offset', precision: 0 });
        }
        onExecute() {
            const x = this.getInputData(0) ?? 0;
            this.setOutputData(0, x * this.properties.k + this.properties.offset);
            this.setOutputData(1, x);
        }
    }
    class Sink { constructor() { this.addInput('in', 'number'); this.value = undefined; } onExecute() { this.value = this.getInputData(0); } }
    for (const [type, cls] of Object.entries({ src: Src, scale: Scale, sink: Sink })) LiteGraph.registerNodeType(`sgp/${type}`, cls);
});
beforeEach(() => { for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

const make = (graph, type, x = 0, y = 0) => { const n = LiteGraph.createNode(type.includes('/') ? type : `sgp/${type}`); n.pos = [x, y]; graph.add(n); return n; };
const run = (graph, steps = 3) => { for (let i = 0; i < steps; i++) graph.runStep(1); };
const scaleOf = (sub) => sub.subgraph._nodes.find((n) => n.type === 'sgp/scale');

/** two linked instances of [x * k], each fed by 3, each into a sink */
function twins() {
    const graph = new LGraph();
    const src = make(graph, 'src'), scale = make(graph, 'scale', 200), sinkA = make(graph, 'sink', 400);
    src.connect(0, scale, 0); scale.connect(0, sinkA, 0);
    const a = graph.convertToSubgraph([scale]);
    graph.serialize();
    const b = a.clone(); b.pos = [200, 300]; graph.add(b);
    const sinkB = make(graph, 'sink', 400, 300);
    src.connect(0, b, 0); b.connect(0, sinkB, 0);
    return { graph, src, a, b, sinkA, sinkB };
}

test('promoting an inner widget shows it on the instance; its value drives the inner node', () => {
    const { graph, a, sinkA } = twins();
    expect(a.promoteWidget(scaleOf(a), 'k')).toBe(true);
    expect(a.isWidgetPromoted(scaleOf(a), 'k')).toBe(true);
    expect(a.inputs.map((i) => i.name)).toEqual(['x', 'k']);
    expect(a.inputs[1].widget).toEqual({ name: 'k' });
    const widget = a.widgets.find((w) => w.name === 'k');
    expect(widget.type).toBe('number');
    expect(widget.value).toBe(2);
    widget.value = 5;
    run(graph);
    expect(sinkA.value).toBe(15);
    expect(a.promoteWidget(scaleOf(a), 'k')).toBe(false); // already promoted
    const io = a.subgraph._nodes.find((n) => n.type === 'graph/input' && n.properties.name === 'k');
    expect(io.properties.value).toBe(2);
    expect(io.widgets.find((w) => w.name === 'Value').value).toBe(2); // the boundary node shows the default too
});

test('linked instances each own their value; the definition keeps the default', () => {
    const { graph, a, b, sinkA, sinkB } = twins();
    a.promoteWidget(scaleOf(a), 'k');
    a.widgets.find((w) => w.name === 'k').value = 5;
    a.commitDefinition();
    const wb = b.widgets.find((w) => w.name === 'k');
    expect(wb.value).toBe(2);
    run(graph);
    expect([sinkA.value, sinkB.value]).toEqual([15, 6]);
    const definition = graph.subgraphs.get(a.properties.subgraph_id);
    const inner = definition.nodes.find((n) => n.type === 'sgp/scale');
    expect(inner.properties.k).toBe(2);
    const doc = graph.serialize({ format: 'definitions' });
    expect(doc.nodes.find((n) => n.id === a.id).widgets_values).toEqual([5]);
    expect(doc.nodes.find((n) => n.id === b.id).widgets_values).toEqual([2]);
    const loaded = new LGraph();
    loaded.configure(JSON.parse(JSON.stringify(doc)));
    expect(loaded.getNodeById(a.id).widgets.find((w) => w.name === 'k').value).toBe(5);
    run(loaded);
    expect(loaded._nodes.filter((n) => n.type === 'sgp/sink').map((n) => n.value)).toEqual([15, 6]);
});

test.each(['commit', 'save'])('renamed and reordered linked ports keep wires and widget values after %s and reopen', (action) => {
    const { graph, src, a, b, sinkA, sinkB } = twins();
    a.promoteWidget(scaleOf(a), 'k');
    a.promoteWidget(scaleOf(a), 'offset');
    const raw = a.exposeSlot(scaleOf(a), 1, true);
    a.commitDefinition();
    const widget = (node, name) => node.widgets.find((item) => item.name === name);
    widget(a, 'k').value = 5;
    widget(a, 'offset').value = 1;
    widget(b, 'k').value = 7;
    widget(b, 'offset').value = 4;

    const rawSinkA = make(graph, 'sink');
    const rawSinkB = make(graph, 'sink');
    a.connect(1, rawSinkA, 0);
    b.connect(1, rawSinkB, 0);
    const definitionId = a.properties.subgraph_id;
    const original = a.getDefinition();
    const ids = (ports) => ports.map((slot) => slot.id);
    const inputIds = ids(original.inputs);
    const outputIds = ids(original.outputs);

    const factor = a.subgraph._nodes.find((node) => node.type === 'graph/input' && node.properties.name === 'k');
    factor.setProperty('name', 'factor');
    raw.setProperty('name', 'original');
    expect(a.moveInterfaceSlot(true, 'offset', -1)).toBe(true);
    expect(a.moveInterfaceSlot(true, 'offset', -1)).toBe(true);
    expect(a.moveInterfaceSlot(false, 'original', -1)).toBe(true);
    let saved;
    if (action === 'commit') expect(a.commitDefinition()).toBe(true);
    else saved = JSON.parse(JSON.stringify(graph.serialize({ format: 'definitions' })));

    const expectInstances = (model) => {
        const definition = model.subgraphs.get(definitionId);
        expect(ids(definition.inputs)).toEqual([inputIds[2], inputIds[0], inputIds[1]]);
        expect(ids(definition.outputs)).toEqual([outputIds[1], outputIds[0]]);
        run(model);
        for (const [instance, scaled, originalSink, values, result] of [
            [a, sinkA, rawSinkA, [1, 5], 16],
            [b, sinkB, rawSinkB, [4, 7], 25],
        ]) {
            const node = model.getNodeById(instance.id);
            expect(node.properties.subgraph_id).toBe(definitionId);
            expect(node.inputs.map((slot) => slot.name)).toEqual(['offset', 'x', 'factor']);
            expect(node.outputs.map((slot) => slot.name)).toEqual(['original', 'y']);
            expect(node.widgets.map((item) => [item.name, item.value])).toEqual([['offset', values[0]], ['factor', values[1]]]);
            expect(model.links[node.inputs[1].link]).toMatchObject({ origin_id: src.id, target_id: node.id, target_slot: 1 });
            expect(model.links[node.outputs[0].links[0]]).toMatchObject({ origin_id: node.id, origin_slot: 0, target_id: originalSink.id });
            expect(model.links[node.outputs[1].links[0]]).toMatchObject({ origin_id: node.id, origin_slot: 1, target_id: scaled.id });
            expect(model.getNodeById(scaled.id).value).toBe(result);
            expect(model.getNodeById(originalSink.id).value).toBe(3);
        }
        expect(model.validateLinks().ok).toBe(true);
    };
    expectInstances(graph);
    const reopened = new LGraph();
    saved ??= JSON.parse(JSON.stringify(graph.serialize({ format: 'definitions' })));
    expect(reopened.configure(saved)).toBe(false);
    expectInstances(reopened);
});

test('undo and redo preserve promoted values and the redone interface can still be committed', () => {
    const { graph, a, b } = twins();
    a.promoteWidget(scaleOf(a), 'k');
    a.promoteWidget(scaleOf(a), 'offset');
    expect(a.commitDefinition()).toBe(true);
    a.widgets.find((widget) => widget.name === 'k').value = 5;
    a.widgets.find((widget) => widget.name === 'offset').value = 1;
    b.widgets.find((widget) => widget.name === 'k').value = 7;
    b.widgets.find((widget) => widget.name === 'offset').value = 4;

    const snapshot = (id) => graph.getNodeById(id).widgets.map((widget) => [widget.name, widget.value]);
    const wasEnabled = LiteGraph.actionHistory_enabled;
    LiteGraph.actionHistory_enabled = true;
    try {
        graph.onGraphChanged({ action: 'baseline' });
        expect(a.moveInterfaceSlot(true, 'offset', -1)).toBe(true);
        expect(graph.actionHistoryBack()).toBe(true);
        expect(snapshot(a.id)).toEqual([['k', 5], ['offset', 1]]);
        expect(graph.actionHistoryForward()).toBe(true);
        expect(snapshot(a.id)).toEqual([['offset', 1], ['k', 5]]);
        expect(snapshot(b.id)).toEqual([['k', 7], ['offset', 4]]);
        expect(graph.getNodeById(a.id).commitDefinition()).toBe(true);
        expect(snapshot(b.id)).toEqual([['offset', 4], ['k', 7]]);
        expect(graph.validateLinks().ok).toBe(true);
    } finally {
        LiteGraph.actionHistory_enabled = wasEnabled;
    }
});

test('undo and redo from the open subgraph preserves the outer sockets and controls', () => {
    const { graph, a, b, src } = twins();
    a.promoteWidget(scaleOf(a), 'k');
    a.promoteWidget(scaleOf(a), 'offset');
    expect(a.commitDefinition()).toBe(true);
    a.widgets.find((widget) => widget.name === 'k').value = 5;
    a.widgets.find((widget) => widget.name === 'offset').value = 1;
    src.connect(0, a, a.findInputSlot('k'));
    const innerGraph = a.subgraph;
    const inputLink = a.inputs[a.findInputSlot('k')].link;
    const baselineOrder = a.inputs.map((slot) => slot.name);
    const wasEnabled = LiteGraph.actionHistory_enabled;
    LiteGraph.actionHistory_enabled = true;
    try {
        innerGraph.onGraphChanged({ action: 'baseline' });
        expect(a.moveInterfaceSlot(true, 'offset', -1)).toBe(true);
        expect(innerGraph.actionHistoryBack()).toBe(true);
        expect(a.inputs.map((slot) => slot.name)).toEqual(baselineOrder);
        expect(a.inputs[a.findInputSlot('k')].link).toBe(inputLink);
        expect(innerGraph.actionHistoryForward()).toBe(true);
        expect(a.inputs.map((slot) => slot.name)).toEqual(['x', 'offset', 'k']);
        expect(a.widgets.map((widget) => [widget.name, widget.value])).toEqual([['offset', 1], ['k', 5]]);
        expect(a.inputs[a.findInputSlot('k')].link).toBe(inputLink);
        expect(graph.validateLinks().ok).toBe(true);
        expect(a.commitDefinition()).toBe(true);
        expect(b.inputs.map((slot) => slot.name)).toEqual(['x', 'offset', 'k']);
    } finally {
        LiteGraph.actionHistory_enabled = wasEnabled;
    }
});

test('saving an enclosing definition writes updated ports on both nested linked instances', () => {
    const { graph, a, b } = twins();
    a.promoteWidget(scaleOf(a), 'k');
    a.promoteWidget(scaleOf(a), 'offset');
    expect(a.commitDefinition()).toBe(true);
    const parent = graph.convertToSubgraph([a, b]);
    const instances = (node) => node.subgraph._nodes.filter((child) => child.type === 'graph/subgraph');
    const [first, sibling] = instances(parent);
    first.widgets.find((widget) => widget.name === 'k').value = 5;
    sibling.widgets.find((widget) => widget.name === 'k').value = 7;
    graph.serialize();

    expect(first.moveInterfaceSlot(true, 'offset', -1)).toBe(true);
    const saved = JSON.parse(JSON.stringify(graph.serialize()));
    const reopened = new LGraph();
    expect(reopened.configure(saved)).toBe(false);
    expect(instances(reopened.getNodeById(parent.id)).map((node) => node.widgets.map((widget) => [widget.name, widget.value])))
        .toEqual([[['offset', 0], ['k', 5]], [['offset', 0], ['k', 7]]]);
});

test('a link into the promoted input wins over the widget', () => {
    const { graph, src, a, sinkA } = twins();
    a.promoteWidget(scaleOf(a), 'k');
    a.widgets.find((w) => w.name === 'k').value = 5;
    const four = make(graph, 'src', 0, 500); four.properties.v = 4;
    four.connect(0, a, a.findInputSlot('k'));
    run(graph);
    expect(sinkA.value).toBe(12);
    void src;
});

test('unpromoting removes the widget and the interface input', () => {
    const { a } = twins();
    a.promoteWidget(scaleOf(a), 'k');
    expect(a.unpromoteWidget(scaleOf(a), 'k')).toBe(true);
    expect(a.widgets?.some((w) => w.name === 'k')).toBe(false);
    expect(a.inputs.map((i) => i.name)).toEqual(['x']);
    expect(a.isWidgetPromoted(scaleOf(a), 'k')).toBe(false);
});

test('a ComfyUI-style instance applies its stored widgets_values', () => {
    const id = 'promo-0000-4000-8000-000000000001';
    const doc = {
        nodes: [{ id: 1, type: id, pos: [0, 0], size: [200, 80], flags: {}, mode: 0, properties: {},
            inputs: [{ name: 'k', type: 'number', link: null, widget: { name: 'k' } }], outputs: [{ name: 'y', type: 'number', links: null }], widgets_values: [7] }],
        links: [],
        definitions: { subgraphs: [{
            id, version: 1, name: 'Scaled', inputNode: { id: -10, bounding: [-200, 0, 120, 60] }, outputNode: { id: -20, bounding: [400, 0, 120, 60] },
            inputs: [{ id: 'in-k', name: 'k', type: 'number', linkIds: [3] }], outputs: [{ id: 'out-y', name: 'y', type: 'number', linkIds: [4] }],
            nodes: [{ id: 2, type: 'sgp/scale', pos: [0, 0], size: [140, 60], flags: {}, mode: 0, properties: { k: 2 }, widgets_values: [2],
                inputs: [{ name: 'x', type: 'number', link: null }, { name: 'k', type: 'number', link: 3, widget: { name: 'k' } }], outputs: [{ name: 'y', type: 'number', links: [4] }] }],
            links: [{ id: 3, origin_id: -10, origin_slot: 0, target_id: 2, target_slot: 1, type: 'number' }, { id: 4, origin_id: 2, origin_slot: 0, target_id: -20, target_slot: 0, type: 'number' }],
        }] },
    };
    const graph = new LGraph();
    expect(graph.configure(JSON.parse(JSON.stringify(doc)))).toBe(false);
    const node = graph.getNodeById(1);
    expect(node.widgets.map((w) => [w.name, w.value])).toEqual([['k', 7]]);
    expect(graph.serialize({ format: 'definitions' }).nodes[0].widgets_values).toEqual([7]);
    expect(graph.serialize({ format: 'definitions' }).definitions.subgraphs[0].nodes[0].properties.k).toBe(2);
});

test('a function node keeps its own widgets first; promoted values round-trip', () => {
    const { graph, a } = twins();
    a.promoteWidget(scaleOf(a), 'k');
    a.commitDefinition();
    const fn = make(graph, 'graph/function', 0, 600);
    fn.setDefinition(a.properties.subgraph_id);
    expect(fn.widgets.map((w) => w.name)).toEqual(['function', 'call', 'k']);
    fn.widgets.find((w) => w.name === 'k').value = 10;
    const loaded = new LGraph();
    loaded.configure(JSON.parse(JSON.stringify(graph.serialize())));
    const copy = loaded.getNodeById(fn.id);
    expect(copy.widgets.find((w) => w.name === 'k').value).toBe(10);
    loaded.getNodeById(graph._nodes.find((n) => n.type === 'sgp/src').id).connect(0, copy, copy.findInputSlot('x'));
    loaded.runStep(1);
    copy.call();
    expect(copy.getOutputData(copy.findOutputSlot('y'))).toBe(30);
});

test('inside a subgraph, the node menu offers to promote and unpromote widgets', () => {
    const dom = new JSDOM('<main></main>');
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (t, k) => k in t ? t[k] : () => ({ width: 0 }), set: (t, k, v) => { t[k] = v; return true; } });
    try {
        const { graph, a } = twins();
        const el = document.createElement('canvas'); document.querySelector('main').appendChild(el);
        const canvas = new LGraphCanvas(el, graph, { skip_render: true });
        canvas.openSubgraph(a.subgraph);
        const entry = canvas.getNodeMenuOptions(scaleOf(a)).find((o) => o?.content === 'Promote widget "k"');
        expect(entry).toBeTruthy();
        entry.callback();
        expect(a.widgets.some((w) => w.name === 'k')).toBe(true);
        expect(canvas.getNodeMenuOptions(scaleOf(a)).some((o) => o?.content === 'Unpromote widget "k"')).toBe(true);
    } finally { dom.window.close(); delete globalThis.window; delete globalThis.document; }
});

test('a promoted input carries explicit undefined and recovers its instance value', () => {
    const { graph, a } = twins();
    a.promoteWidget(scaleOf(a), 'k');
    const widget = a.widgets.find((w) => w.name === 'k');
    widget.value = 5;
    const upstream = make(graph, 'src');
    upstream.connect(0, a, a.findInputSlot('k'));
    upstream.setOutputData(0, undefined);
    a._pushInputs();
    const boundary = a.subgraph._nodes.find((n) => n.type === 'graph/input' && n.properties.name === 'k');
    boundary.onExecute();
    expect(boundary.getOutputData(0)).toBeUndefined();
    expect(scaleOf(a).properties.k).toBeUndefined();
    expect(widget.value).toBe(5);
    upstream.disconnectOutput(0);
    a._pushInputs();
    expect(scaleOf(a).properties.k).toBe(5);
});
