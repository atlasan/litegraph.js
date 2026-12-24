// Slots are filled with the colour of their declared or resolved type (LiteGraph.Canvas.SlotTypeColors).
import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import '../src/nodes/base.js';

let dom, graph, canvas;
const colors = LGraphCanvas.link_type_colors;
beforeAll(() => LiteGraph.initialize());
beforeEach(() => {
    dom = new JSDOM('<main><canvas></canvas></main>', { pretendToBeVisual: true });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => ({ measureText: text => ({ width: String(text).length * 7 }) });
    jest.spyOn(LGraphCanvas.prototype, 'draw').mockImplementation(() => {});
    graph = new LGraph();
    canvas = new LGraphCanvas(document.querySelector('canvas'), graph, { skip_render: true });
});
afterEach(() => {
    LiteGraph.settings.reset('LiteGraph.Canvas.SlotTypeColors');
    canvas.dispose();
    graph.clear();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    jest.restoreAllMocks();
});

describe('slot colours by type', () => {
    test('a typed Variable fills its slots with its type colour, darker while unconnected', () => {
        const node = graph.add(LiteGraph.createNode('basic/variable'));
        node.setProperty('type', 'string');
        expect(canvas.slotFillColor(node, node.inputs[0], true)).toBe(LGraphCanvas.dimColor(colors.string));
        expect(LGraphCanvas.dimColor('#77F')).toMatch(/^#[0-9a-f]{6}$/);
        const watch = graph.add(LiteGraph.createNode('basic/watch'));
        node.connect(0, watch, 0);
        expect(canvas.slotFillColor(node, node.outputs[0], false)).toBe(colors.string);
    });

    test('a Variable of any type takes the type of its link, else of its value', () => {
        const source = graph.add(LiteGraph.createNode('basic/const'));
        source.outputs[0].type = 'boolean';
        const node = graph.add(LiteGraph.createNode('basic/variable'));
        expect(canvas.slotFillColor(node, node.inputs[0], true)).toBe(canvas.default_connection_color.input_off);
        source.connect(0, node, 0);
        expect(canvas.slotFillColor(node, node.inputs[0], true)).toBe(colors.boolean);
        node.outputs[0]._data = [1, 2];
        const watch = graph.add(LiteGraph.createNode('basic/watch'));
        node.connect(0, watch, 0);
        expect(canvas.slotFillColor(node, node.outputs[0], false)).toBe(colors.array);
    });

    test('explicit colours win, and the setting off gives the classic colours', () => {
        const node = graph.add(LiteGraph.createNode('basic/variable'));
        node.setProperty('type', 'number');
        node.inputs[0].color_off = '#123456';
        expect(canvas.slotFillColor(node, node.inputs[0], true)).toBe('#123456');
        LiteGraph.settings.set('LiteGraph.Canvas.SlotTypeColors', false);
        expect(canvas.slotFillColor(node, node.outputs[0], false)).toBe(canvas.default_connection_color.output_off);
    });
});
