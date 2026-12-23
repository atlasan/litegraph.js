import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import '../src/nodes/base.js';

let dom, graph, canvas, history;
beforeAll(() => LiteGraph.initialize());
beforeEach(() => {
    history = LiteGraph.actionHistory_enabled;
    LiteGraph.actionHistory_enabled = true;
    dom = new JSDOM('<main><canvas></canvas></main>', { pretendToBeVisual: true });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => ({ measureText: text => ({ width: String(text).length * 7 }) });
    jest.spyOn(LGraphCanvas.prototype, 'draw').mockImplementation(() => {});
    graph = new LGraph();
    canvas = new LGraphCanvas(document.querySelector('canvas'), graph, { skip_render: true });
});
afterEach(() => {
    canvas.dispose();
    graph.clear();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    LiteGraph.actionHistory_enabled = history;
    jest.restoreAllMocks();
});

function subject() {
    const node = graph.add(LiteGraph.createNode('basic/const'));
    const native = node.onPropertyChanged;
    node.onPropertyChanged = function (name, value, previous) {
        if (name === 'value' || name === 'scrub') {
            if (value < 0) return false;
            this.properties[name] = Math.floor(value);
        }
        return native.call(this, name, this.properties[name], previous);
    };
    graph.onGraphChanged({ action: 'Saved baseline' });
    return node;
}

function edit(path, node, value) {
    if (path === 'widget') return canvas.applyWidgetValue(node, node.widget, value);
    if (path === 'dialog') {
        const dialog = canvas.showEditPropertyValue(node, 'value');
        dialog.querySelector('input').value = String(value);
        dialog.querySelector('button').click();
        return;
    }
    const panel = canvas.showShowNodePanel(node);
    const input = panel.querySelector('[data-section="properties"] .lg-row[data-property="value"] input');
    expect(input).not.toBeNull();
    input.value = String(value);
    input.dispatchEvent(new dom.window.Event('input'));
    input.dispatchEvent(new dom.window.Event('blur'));
    panel.close();
}

test.each(['widget', 'dialog', 'details'])(
    '%s records only an accepted normalized edit and preserves a single undo/redo', path => {
        const node = subject();
        const events = [];
        graph.events.on('node-property-changed', event => events.push(event.detail.value));
        const baseline = graph.history.actionHistoryVersions.length;
        edit(path, node, 2.8);
        expect(node.properties.value).toBe(2);
        expect(node.widget.value).toBe(2);
        expect(events).toEqual([2]);
        expect(graph.history.actionHistoryVersions).toHaveLength(baseline + 1);
        const revision = graph.revision;
        edit(path, node, 2.9); // normalized back to the accepted value
        edit(path, node, -1); // veto
        expect(node.properties.value).toBe(2);
        expect(node.widget.value).toBe(2);
        expect(events).toEqual([2]);
        expect(graph.revision).toBe(revision);
        expect(graph.history.actionHistoryVersions).toHaveLength(baseline + 1);
        expect(graph.actionHistoryBack()).toBe(true);
        expect(graph.getNodeById(node.id).properties.value).toBe(1);
        expect(graph.getNodeById(node.id).widget.value).toBe(1);
        expect(graph.actionHistoryForward()).toBe(true);
        expect(graph.getNodeById(node.id).properties.value).toBe(2);
        expect(graph.getNodeById(node.id).widget.value).toBe(2);
    },
);

test('programmatic setters retain their public return and do not silently create undo entries', () => {
    const node = subject();
    const entries = graph.history.actionHistoryVersions.length;
    const revision = graph.revision;
    expect(node.setProperty('value', 2.8)).toBeUndefined();
    expect(node.properties.value).toBe(2);
    expect(node.setProperty('value', 2.9)).toBeUndefined();
    expect(node.setProperty('value', -1)).toBeUndefined();
    expect(node.properties.value).toBe(2);
    expect(graph.revision).toBe(revision);
    expect(graph.history.actionHistoryVersions).toHaveLength(entries);
});

test.each([
    { samples: [2.8, 2.9, -1], accepted: 2, entries: 1 },
    { samples: [1.8, -1], accepted: 1, entries: 0 },
])('Details drag $samples records only its accepted changes', ({ samples, accepted, entries }) => {
    const node = subject();
    node.addProperty('scrub', 1, 'number', { widget: 'slider', min: -10, max: 10 });
    graph.onGraphChanged({ action: 'Saved slider baseline' });
    const baseline = graph.history.actionHistoryVersions.length;
    const revision = graph.revision;
    const panel = canvas.showShowNodePanel(node);
    const range = panel.querySelector('.lg-row[data-property="scrub"] input[type="range"]');
    expect(range).not.toBeNull();
    for (const value of samples) {
        range.value = String(value);
        range.dispatchEvent(new dom.window.Event('input'));
    }
    range.dispatchEvent(new dom.window.Event('change'));
    panel.close();
    expect(node.properties.scrub).toBe(accepted);
    expect(graph.isInTransaction).toBe(false);
    expect(graph.revision).toBe(revision + entries);
    expect(graph.history.actionHistoryVersions).toHaveLength(baseline + entries);
    if (entries) {
        expect(graph.actionHistoryBack()).toBe(true);
        expect(graph.getNodeById(node.id).properties.scrub).toBe(1);
        expect(graph.actionHistoryForward()).toBe(true);
        expect(graph.getNodeById(node.id).properties.scrub).toBe(accepted);
    }
});
