import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import '../src/extensions/keyboard_helper.js';

/**
 * keyboard_helper shortcuts: Ctrl+G groups the selection or, with nothing selected, adds an empty
 * group at the pointer (`LiteGraph.Canvas.GroupWithoutSelection`); holding a key and clicking places
 * the node mapped to it (`LiteGraph.Canvas.QuickNodes`, `.Enabled`).
 */
const SETTINGS = ['LiteGraph.Canvas.GroupWithoutSelection', 'LiteGraph.Canvas.QuickNodes', 'LiteGraph.Canvas.QuickNodes.Enabled'];
let dom;
let historyWas;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Num { constructor() { this.addOutput('out', 'number'); } }
    LiteGraph.registerNodeType('ks/num', Num);
});
beforeEach(() => {
    dom = new JSDOM('<main></main>');
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
        get: (target, k) => k in target ? target[k] : (k === 'start' || k === 'finish' ? undefined : () => ({ width: 0 })),
        set: (target, k, v) => { target[k] = v; return true; },
    });
    for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
    historyWas = LiteGraph.actionHistory_enabled;
    LiteGraph.actionHistory_enabled = true;
    LiteGraph.settings.set('LiteGraph.Canvas.QuickNodes', { 1: 'ks/num', w: 'ks/missing' });
});
afterEach(() => {
    LiteGraph.actionHistory_enabled = historyWas;
    for (const id of SETTINGS) LiteGraph.settings.reset(id);
    dom.window.close(); delete globalThis.window; delete globalThis.document; jest.restoreAllMocks();
});

function setup() {
    const graph = new LGraph();
    const el = document.createElement('canvas');
    el.width = 1000; el.height = 800;
    document.querySelector('main').appendChild(el);
    const canvas = new LGraphCanvas(el, graph, { skip_render: true });
    canvas.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800, right: 1000, bottom: 800 });
    LiteGraph.extensions.attachCanvas(canvas);
    graph.onGraphChanged({ action: 'seed', doSave: true }); // history has no empty baseline
    return { graph, canvas };
}
function ev(x, y, extra = {}) {
    return { clientX: x, clientY: y, which: 1, button: 0, buttons: 1, isPrimary: true, pointerId: 1,
        shiftKey: false, ctrlKey: false, altKey: false, metaKey: false,
        preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...extra };
}
const keyEvent = (type, key, extra = {}) => new dom.window.KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...extra });
function click(canvas, x, y) {
    canvas.pointer.lastClick = null;
    canvas.processMouseDown(ev(x, y));
    canvas.processMouseUp(ev(x, y, { buttons: 0 }));
}
const history = (graph) => graph.history.actionHistoryVersions.length;

describe('hold a key and click to place a node', () => {
    test('places the mapped node at the click, selects it, one undo step; releasing the key stops it', () => {
        const { canvas, graph } = setup();
        const before = history(graph);
        canvas.canvas.dispatchEvent(keyEvent('keydown', '1'));
        click(canvas, 300, 200);
        expect(graph._nodes).toHaveLength(1);
        const node = graph._nodes[0];
        expect(node.type).toBe('ks/num');
        expect(node.pos[0]).toBe(300);
        expect(node.pos[1]).toBe(200 + LiteGraph.NODE_TITLE_HEIGHT);
        expect(canvas.selected_nodes[node.id]).toBe(node);
        expect(history(graph) - before).toBe(1);
        document.dispatchEvent(keyEvent('keyup', '1'));
        click(canvas, 600, 500);
        expect(graph._nodes).toHaveLength(1);
        graph.actionHistoryBack();
        expect(graph._nodes).toHaveLength(0);
    });

    test('unmapped or unknown types, Ctrl+click, and the setting off leave the click alone', () => {
        const { canvas, graph } = setup();
        canvas.canvas.dispatchEvent(keyEvent('keydown', 'w')); // maps to a missing type
        click(canvas, 300, 200);
        document.dispatchEvent(keyEvent('keyup', 'w'));
        canvas.canvas.dispatchEvent(keyEvent('keydown', 'q')); // not mapped
        click(canvas, 300, 200);
        document.dispatchEvent(keyEvent('keyup', 'q'));
        canvas.canvas.dispatchEvent(keyEvent('keydown', '1'));
        canvas.pointer.lastClick = null;
        canvas.processMouseDown(ev(300, 200, { ctrlKey: true }));
        canvas.processMouseUp(ev(300, 200, { buttons: 0, ctrlKey: true }));
        LiteGraph.settings.set('LiteGraph.Canvas.QuickNodes.Enabled', false);
        click(canvas, 300, 200);
        expect(graph._nodes).toHaveLength(0);
    });

    test('window blur forgets held keys', () => {
        const { canvas, graph } = setup();
        canvas.canvas.dispatchEvent(keyEvent('keydown', '1'));
        window.dispatchEvent(new dom.window.Event('blur'));
        click(canvas, 300, 200);
        expect(graph._nodes).toHaveLength(0);
    });
});

describe('Ctrl+G', () => {
    test('with nothing selected adds an empty group at the pointer, one undo step', () => {
        const { canvas, graph } = setup();
        canvas.graph_mouse[0] = 120; canvas.graph_mouse[1] = 80;
        const before = history(graph);
        canvas.canvas.dispatchEvent(keyEvent('keydown', 'g', { ctrlKey: true, code: 'KeyG' }));
        expect(graph._groups).toHaveLength(1);
        expect(Array.from(graph._groups[0].pos)).toEqual([120, 80]);
        expect(history(graph) - before).toBe(1);
    });

    test('with a selection wraps it; the setting off leaves an empty selection alone', () => {
        const { canvas, graph } = setup();
        const node = LiteGraph.createNode('ks/num'); node.pos = [100, 100]; graph.add(node);
        canvas.selectNodes([node]);
        canvas.canvas.dispatchEvent(keyEvent('keydown', 'g', { ctrlKey: true, code: 'KeyG' }));
        expect(graph._groups).toHaveLength(1);
        expect(graph._groups[0].pos[0]).toBeLessThan(100);
        for (const item of [...canvas.selectedItems]) canvas.deselectItem(item);
        expect(canvas.selectedItems).toHaveLength(0);
        LiteGraph.settings.set('LiteGraph.Canvas.GroupWithoutSelection', false);
        canvas.canvas.dispatchEvent(keyEvent('keydown', 'g', { ctrlKey: true, code: 'KeyG' }));
        expect(graph._groups).toHaveLength(1);
    });
});

test('the shortcut settings load from a settings file', () => {
    const file = { litegraph_settings: 1, values: {
        'LiteGraph.Canvas.GroupWithoutSelection': false, 'LiteGraph.Canvas.QuickNodes.Enabled': false,
        'LiteGraph.Canvas.QuickNodes': { 9: 'ks/num' },
    } };
    const result = LiteGraph.settings.load(JSON.stringify(file), { strict: true });
    expect(result.refused).toEqual([]);
    expect(LiteGraph.settings.get('LiteGraph.Canvas.QuickNodes')).toEqual({ 9: 'ks/num' });
});

describe('quick nodes honour the node filter', () => {
    beforeAll(() => {
        class Shade { constructor() { this.addOutput('out', 'vec4'); } }
        Shade.filter = 'shader';
        LiteGraph.registerNodeType('ks/shade', Shade);
    });

    test('a filtered graph skips plain keys whose type it does not accept', () => {
        const { canvas, graph } = setup();
        graph.filter = 'shader';
        canvas.canvas.dispatchEvent(keyEvent('keydown', '1'));
        click(canvas, 300, 200);
        expect(graph._nodes).toHaveLength(0);
    });

    test('a map under the filter name places its types there, and only there', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.QuickNodes', { 1: 'ks/num', 2: 'ks/shade', shader: { 1: 'ks/shade' } });
        const { canvas, graph } = setup();
        graph.filter = 'shader';
        canvas.canvas.dispatchEvent(keyEvent('keydown', '1'));
        click(canvas, 300, 200);
        expect(graph._nodes.map((node) => node.type)).toEqual(['ks/shade']);

        const plain = setup();
        plain.canvas.canvas.dispatchEvent(keyEvent('keydown', '2'));
        click(plain.canvas, 300, 200);
        expect(plain.graph._nodes).toHaveLength(0); // a shader type in an ordinary graph
        document.dispatchEvent(keyEvent('keyup', '2'));
        plain.canvas.canvas.dispatchEvent(keyEvent('keydown', '1'));
        click(plain.canvas, 300, 200);
        expect(plain.graph._nodes.map((node) => node.type)).toEqual(['ks/num']);
    });

    test('a canvas filter wins over its graph', () => {
        const { canvas, graph } = setup();
        canvas.filter = 'shader';
        canvas.canvas.dispatchEvent(keyEvent('keydown', '1'));
        click(canvas, 300, 200);
        expect(graph._nodes).toHaveLength(0);
    });
});
