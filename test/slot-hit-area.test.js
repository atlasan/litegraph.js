import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import '../src/nodes/events.js';

const MARGIN = 'LiteGraph.Canvas.SlotHitMargin';
const TOUCH = 'LiteGraph.Canvas.SlotHitMarginTouch';
let dom;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Shapes {
        constructor() {
            this.addInput('dot', 'number');
            this.addInput('box', 'number', { shape: LiteGraph.BOX_SHAPE });
            this.addInput('arrow', 'number', { shape: LiteGraph.ARROW_SHAPE });
            this.addInput('grid', 'array');
            this.addOutput('out', 'number');
        }
    }
    LiteGraph.registerNodeType('hit/shapes', Shapes);
});
beforeEach(() => {
    dom = new JSDOM('<main></main>');
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
        get: (target, k) => k in target ? target[k] : (k === 'start' || k === 'finish' ? undefined : () => ({ width: 0 })),
        set: (target, k, v) => { target[k] = v; return true; },
    });
    for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => {
    for (const id of [MARGIN, TOUCH]) LiteGraph.settings.reset(id);
    dom.window.close(); delete globalThis.window; delete globalThis.document; jest.restoreAllMocks();
});

function setup(type) {
    const graph = new LGraph();
    const el = document.createElement('canvas');
    el.width = 1000; el.height = 800;
    document.querySelector('main').appendChild(el);
    const canvas = new LGraphCanvas(el, graph, { skip_render: true });
    const node = LiteGraph.createNode(type); node.pos = [100, 100]; graph.add(node);
    canvas.visible_nodes = graph._nodes.slice();
    return { graph, canvas, node };
}
const ev = (x, y, extra = {}) => ({ clientX: x, clientY: y, which: 1, button: 0, buttons: 1, isPrimary: true, pointerId: 1,
    preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...extra });

/** what a press at an offset from a slot starts */
function press(canvas, node, isInput, slot, dx, dy, extra) {
    const [x, y] = node.getConnectionPos(isInput, slot);
    canvas.pointer.lastClick = null;
    canvas.processMouseDown(ev(x + dx, y + dy, extra));
    const started = canvas.resizing_node ? 'resize'
        : canvas.connecting_output ? 'output ' + canvas.connecting_slot
            : canvas.connecting_input ? 'input ' + canvas.connecting_slot : null;
    canvas.linkConnector.reset();
    canvas.resizing_node = null;
    canvas.pointer.reset?.();
    return started;
}

test('Sequence: a press hits a socket on its drawing, not in the middle of the node', () => {
    const { canvas, node } = setup('events/sequence');
    expect(press(canvas, node, true, 0, 0, 0)).toBe('input 0');
    expect(press(canvas, node, true, 0, 5, 5)).toBe('input 0');
    expect(press(canvas, node, false, 0, -5, 0)).toBe('output 0');
    // 10 units in from the edge was both a press on the output and on the input
    expect(press(canvas, node, true, 0, 10, 0)).toBeNull();
    expect(press(canvas, node, false, 0, -10, 0)).toBeNull();
});

test('a press calls the click hook of one slot only', () => {
    const { canvas, node } = setup('events/sequence');
    const calls = [];
    node.onInputClick = (i) => calls.push('in ' + i);
    node.onOutputClick = (i) => calls.push('out ' + i);
    press(canvas, node, true, 1, 0, -2);
    press(canvas, node, false, 1, 0, -2);
    expect(calls).toEqual(['in 1', 'out 1']);
});

test('a socket drawn over the resize corner wins; the corner beside it still resizes', () => {
    const { canvas, node } = setup('events/sequence');
    expect(press(canvas, node, false, 1, 0, 3)).toBe('output 1');
    expect(press(canvas, node, false, 1, 0, 9)).toBe('resize');
});

test('the margin is a setting; the nearest socket wins where areas overlap', () => {
    const { canvas, node } = setup('events/sequence');
    LiteGraph.settings.set(MARGIN, 0);
    expect(press(canvas, node, true, 0, 3, 0)).toBe('input 0');
    expect(press(canvas, node, true, 0, 5, 0)).toBeNull();
    LiteGraph.settings.set(MARGIN, 10);
    expect(press(canvas, node, true, 0, 10, 0)).toBe('input 0');
    expect(press(canvas, node, true, 0, 0, 9)).toBe('input 1');
});

test('a finger gets more room than a mouse', () => {
    const { canvas, node } = setup('events/sequence');
    expect(press(canvas, node, true, 0, 9, 0)).toBeNull();
    expect(press(canvas, node, true, 0, 9, 0, { pointerType: 'touch' })).toBe('input 0');
    LiteGraph.settings.set(TOUCH, 0); // the mouse margin is the minimum
    expect(press(canvas, node, true, 0, 9, 0, { pointerType: 'touch' })).toBeNull();
    expect(press(canvas, node, true, 0, 5, 0, { pointerType: 'touch' })).toBe('input 0');
});

test('getSlotDrawBounds is the box each shape is drawn in', () => {
    const { node } = setup('hit/shapes');
    const bounds = (i) => node.getSlotDrawBounds(true, node.inputs[i]);
    expect([0, 1, 2, 3].map(bounds)).toEqual([[-4, -4, 4, 4], [-5.5, -4.5, 8.5, 5.5], [-4, -6, 8, 6], [-4, -4, 4, 4]]);
    node.horizontal = true;
    expect(bounds(1)).toEqual([-4.5, -7.5, 5.5, 6.5]);
});

test('hitTest agrees with a press; a dragged link keeps its wider drop area', () => {
    const { canvas, node } = setup('hit/shapes');
    const [x, y] = node.getConnectionPos(true, 0);
    expect(canvas.hitTest(x + 3, y)).toMatchObject({ kind: 'slot', slot: 0, isInput: true });
    expect(canvas.hitTest(x + 20, y).kind).toBe('node');
    canvas.linkConnector.startFromOutput(node, 0);
    expect(canvas.hitTest(x + 20, y)).toMatchObject({ kind: 'slot', slot: 0, isInput: true });
    canvas.linkConnector.reset();
});
