// Regression: editing a property from the node's Properties menu threw "choices.map is not a
// function" when its choices were not an array (basic/variable's varname choices are a function).
import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { PanelBuilder } from '../src/panels.js';
import '../src/nodes/base.js';

let dom, graph, canvas;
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
    canvas.dispose();
    graph.clear();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    jest.restoreAllMocks();
});

const options = (dialog) => [...dialog.querySelectorAll('datalist option, select option')].map((o) => o.value);

describe('property choices of every shape', () => {
    test('normalizeChoices accepts arrays, objects, sources and functions, and never throws', () => {
        expect(PanelBuilder.normalizeChoices(['a', 2])).toEqual([{ value: 'a', label: '' }, { value: '2', label: '' }]);
        expect(PanelBuilder.normalizeChoices([{ value: 'x', label: 'X' }])).toEqual([{ value: 'x', label: 'X' }]);
        expect(PanelBuilder.normalizeChoices({ litegraph: 0, graph: 1 })).toEqual([{ value: 'litegraph', label: '0' }, { value: 'graph', label: '1' }]);
        expect(PanelBuilder.normalizeChoices((ctx) => [ctx.name], { name: 'n' })).toEqual([{ value: 'n', label: '' }]);
        expect(PanelBuilder.normalizeChoices(() => ({ k: 'v' }))).toEqual([{ value: 'k', label: 'v' }]);
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        expect(PanelBuilder.normalizeChoices(() => { throw new Error('boom'); })).toEqual([]);
        expect(warn).toHaveBeenCalled();
        expect(PanelBuilder.normalizeChoices('no such source')).toEqual([]);
        expect(PanelBuilder.normalizeChoices(42)).toEqual([]);
        expect(PanelBuilder.normalizeChoices(null)).toEqual([]);
    });

    test('basic/variable: varname (function choices) opens its prompt with suggestions', () => {
        const a = graph.add(LiteGraph.createNode('basic/variable'));
        a.properties.varname = 'speed';
        const b = graph.add(LiteGraph.createNode('basic/variable'));
        let dialog;
        expect(() => { dialog = canvas.showEditPropertyValue(b, 'varname'); }).not.toThrow();
        expect(dialog).toBeTruthy();
        expect(options(dialog)).toContain('speed');
    });

    test('basic/variable: type (array enum) and container (object enum) open a select', () => {
        const node = graph.add(LiteGraph.createNode('basic/variable'));
        const type = canvas.showEditPropertyValue(node, 'type');
        expect(options(type)).toEqual(['any', 'number', 'string', 'boolean', 'array', 'object']);
        expect(type.querySelector('select').value).toBe('any');
        type.close();

        const container = canvas.showEditPropertyValue(node, 'container');
        const select = container.querySelector('select');
        expect(options(container)).toContain('graph');
        expect(select.value).toBe('litegraph');
        select.value = 'graph';
        select.dispatchEvent(new dom.window.Event('change'));
        expect(node.properties.container).toBe(1);
    });

    test('a prompt takes object, string-source and function choices', () => {
        for (const choices of [{ one: 1, two: 2 }, () => ['one', 'two'], new Set(['one', 'two'])]) {
            let dialog;
            expect(() => { dialog = canvas.prompt('Pick', '', () => {}, undefined, { multiline: false, choices }); }).not.toThrow();
            expect(options(dialog)).toEqual(['one', 'two']);
            dialog.close();
        }
    });

    test('an enum whose values are a function opens a select', () => {
        const node = graph.add(LiteGraph.createNode('basic/const'));
        node.properties.mode = 'b';
        node.constructor['@mode'] = { type: 'enum', values: () => ['a', 'b'] };
        try {
            const dialog = canvas.showEditPropertyValue(node, 'mode');
            expect(options(dialog)).toEqual(['a', 'b']);
            expect(dialog.querySelector('select').value).toBe('b');
        } finally {
            delete node.constructor['@mode'];
        }
    });
});
