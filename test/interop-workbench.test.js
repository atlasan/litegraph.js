// Nodes of another editor created here: palettes, Interop.create, complete files and InteropWorkbench.
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { registerInterop } from '../src/extensions/interop.js';
import { Interop, interopSourceText } from '../src/extensions/interop_core.js';
import { InteropWorkbench } from '../src/extensions/interop_workbench.js';

const core = fs.readFileSync(new URL('../apps/compat/palettes/node-red-core.json', import.meta.url), 'utf8');
const small = (types, format = 'node-red') => ({ litegraph_palette: 1, format, types });
const codes = (result) => result.issues.map((issue) => issue.code);
const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

let dom, graph, canvas, removers, history;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    registerInterop();
});
beforeEach(() => {
    dom = new JSDOM('<main><header></header><nav></nav><canvas></canvas><aside></aside></main>');
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => ({ width: 40 }), set: () => true });
    history = LiteGraph.actionHistory_enabled;
    LiteGraph.actionHistory_enabled = true;
    graph = new LGraph();
    canvas = new LGraphCanvas(document.querySelector('canvas'), graph, { skip_render: true });
    removers = [Interop.addPalette(core)];
});
afterEach(() => {
    removers.forEach((remove) => remove());
    canvas.dispose();
    LiteGraph.actionHistory_enabled = history;
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
});
const make = (type, pos = [0, 0], options = {}) => Interop.create(graph, 'node-red', type, { pos, ...options }).node;
const written = (options = {}) => {
    const result = Interop.write(graph, { format: 'node-red', ...options });
    return { ...result, items: JSON.parse(result.text) };
};

describe('palettes', () => {
    it('lists the types, newest palette first for the same type, until it is removed', () => {
        expect(Interop.paletteTypes('node-red')).toHaveLength(48);
        let changes = 0;
        const stop = Interop.onChange(() => { changes++; });
        const remove = Interop.addPalette(small([{ type: 'inject', title: 'Mine' }]));
        expect(Interop.paletteType('node-red', 'inject').title).toBe('Mine');
        remove();
        remove();
        expect(Interop.paletteType('node-red', 'inject').title).toBe('inject');
        expect(changes).toBe(2);
        stop();
        Interop.addPalette(small([]))();
        expect(changes).toBe(2);
    });

    it('refuses what is not a palette', () => {
        for (const bad of ['no json', '[]', {}, { litegraph_palette: 1, format: 'node-red' }, small([null]), small([{ title: 'no type' }]), small([{ type: 'a', inputs: 1e9 }]), small(Array.from({ length: 5001 }, (_, i) => ({ type: `t${i}` })))]) {
            expect(() => Interop.addPalette(bad)).toThrow();
        }
        expect(Interop.paletteTypes('node-red')).toHaveLength(48);
    });

    it('gives a pasted flow the inputs its node types have', () => {
        const flow = '[{"id":"a","type":"inject","x":1,"y":1,"wires":[[]]},{"id":"b","type":"debug","x":200,"y":1,"wires":[]}]';
        const result = Interop.load(graph, flow, { format: 'node-red' });
        expect(graph._nodes.map((node) => node.inputs?.length ?? 0)).toEqual([0, 1]);
        expect(codes(result)).not.toContain('guessed-inputs');
    });
});

describe('Interop.create', () => {
    it('makes a node with the ports and settings of its type, in one undo step', () => {
        make('comment');
        const node = make('switch', [300, 40]);
        expect([node.type, node.title, node.inputs.length, node.outputs.length]).toEqual(['interop/node-red', 'switch', 1, 1]);
        expect(node.properties.property).toBe('payload');
        expect(Array.from(node.pos)).toEqual([300, 40]);
        graph.actionHistoryBack();
        expect(graph._nodes).toHaveLength(1);
    });

    it('says why it cannot', () => {
        const from = (id, type) => codes(Interop.create(graph, id, type));
        expect(from('nothing', 'x')).toEqual(['no-format']);
        expect(from('unreal', 'x')).toEqual(['cannot-create']);
        expect(from('node-red', 'x')).toEqual(['unknown-type']);
        canvas.read_only = true;
        expect(codes(Interop.create(canvas, 'node-red', 'inject'))).toEqual(['read-only']);
        expect(graph._nodes).toHaveLength(0);
    });

    it('does not share default values between nodes', () => {
        const [a, b] = [make('switch'), make('switch')];
        a.properties.rules.push({ t: 'x' });
        expect(b.properties.rules).not.toEqual(a.properties.rules);
        expect(Interop.paletteType('node-red', 'switch').fields.rules.value).not.toEqual(a.properties.rules);
    });

    it('puts a node on the tab it is dropped on, at the same place there', () => {
        Interop.load(graph, '[{"id":"t1","type":"tab","label":"One"},{"id":"n1","type":"inject","z":"t1","x":200,"y":100,"wires":[[]]}]', { format: 'node-red', pos: [500, 500] });
        const [first] = graph._nodes;
        make('debug', [first.pos[0], first.pos[1] + 100]);
        const { items } = written();
        const [inject, debug] = ['inject', 'debug'].map((type) => items.find((item) => item.type === type));
        expect(debug.z).toBe('t1');
        expect(debug.y).toBeGreaterThan(inject.y);
        expect(debug.x).toBe(inject.x);
    });

    it('follows the settings that decide ports and title', () => {
        const node = make('function');
        node.setProperty('outputs', 3);
        expect(node.outputs).toHaveLength(3);
        node.setProperty('name', 'Mine');
        expect(node.title).toBe('Mine');
        const choice = make('switch');
        choice.setProperty('rules', [{ t: 'true' }, { t: 'else' }]);
        expect([choice.outputs.length, choice.properties.outputs]).toEqual([2, 2]);
        const copy = new LGraph();
        copy.configure(JSON.parse(JSON.stringify(graph.serialize())));
        expect(copy._nodes.map((entry) => [entry.title, entry.outputs.length])).toEqual([['Mine', 3], ['switch', 2]]);
    });
});

describe('a complete file', () => {
    it('gives loose nodes a tab and reports what is missing', () => {
        const inject = make('inject', [-400, -300]);
        inject.connect(0, make('debug', [0, -300]), 0);
        make('mqtt in', [0, 0]).setProperty('broker', 'gone');
        const { items, issues } = written({ complete: true });
        const tab = items[0];
        expect(tab).toMatchObject({ type: 'tab', label: 'Flow' });
        for (const item of items.slice(1)) {
            expect(item.z).toBe(tab.id);
            expect(item.x).toBeGreaterThanOrEqual(100);
            expect(item.y).toBeGreaterThanOrEqual(60);
        }
        expect(items.find((item) => item.type === 'inject').wires).toEqual([[items.find((item) => item.type === 'debug').id]]);
        expect(issues.map((issue) => issue.code)).toContain('missing-config');
        expect(written().items.some((item) => item.type === 'tab')).toBe(false); // to paste, no tab is added
    });
});

describe('InteropWorkbench', () => {
    const parts = () => ({ toolbar: document.querySelector('header'), palette: document.querySelector('nav'), inspector: document.querySelector('aside') });
    const open = (options) => {
        const workbench = new InteropWorkbench(canvas, { ...parts(), format: 'node-red', ...options });
        removers.push(() => workbench.dispose());
        return workbench;
    };
    const button = (parent, text) => [...parent.querySelectorAll('button')].find((entry) => entry.textContent === text);
    const field = (name) => document.querySelector(`aside [data-focus="field:${name}"]`);
    const change = (input, value) => {
        input.value = value;
        input.dispatchEvent(new dom.window.Event('change'));
    };

    it('creates a node from the searched list and edits its settings with undo', async () => {
        open();
        const search = document.querySelector('nav input');
        search.value = 'switch';
        search.dispatchEvent(new dom.window.Event('input'));
        button(document.querySelector('nav'), 'switch').click();
        const [node] = graph._nodes;
        await settle();
        change(field('name'), 'Choose');
        expect(node.title).toBe('Choose');
        await settle();
        change(field('rules'), '[{"t":"true"},{"t":"else"}]');
        expect(node.outputs).toHaveLength(2);
        await settle();
        change(field('rules'), '[{');
        expect(field('rules').getAttribute('aria-invalid')).toBe('true');
        expect(node.properties.rules).toHaveLength(2);
        graph.actionHistoryBack();
        expect(graph._nodes[0].outputs).toHaveLength(1);
        graph.actionHistoryBack();
        expect(graph._nodes[0].title).toBe('switch');
    });

    it('offers the configuration nodes of the graph and keeps an unknown one', async () => {
        open();
        const broker = make('mqtt-broker', [0, 200]);
        broker.setProperty('name', 'Home');
        const node = make('mqtt in');
        node.setProperty('broker', 'gone');
        canvas.selectNodes([node]);
        await settle();
        expect([...field('broker').options].map((option) => option.textContent)).toEqual(['none', 'Home', 'gone (not in this graph)']);
        expect(field('broker').value).toBe('gone');
        change(field('broker'), broker.interop.key);
        expect(node.properties.broker).toBe(broker.interop.key);
        canvas.selectNodes([broker]);
        await settle();
        expect(document.querySelector('aside').textContent).toContain('never stored here: user, password');
    });

    it('shows the original data and the report', async () => {
        const workbench = open();
        const node = make('mqtt in');
        canvas.selectNodes([node]);
        button(document.querySelector('aside'), 'Original').click();
        expect(document.querySelector('aside pre').textContent).toBe(interopSourceText(node));
        node.setProperty('broker', 'gone');
        button(document.querySelector('aside'), 'Report').click();
        expect(document.querySelector('aside [data-level="warn"]').textContent).toContain('broker names a mqtt-broker');
        expect(JSON.parse(workbench.exportFile().text)[0].type).toBe('tab');
    });

    it('shows foreign text as text, never as markup', async () => {
        const nasty = '<img src=x onerror=alert(1)>';
        removers.push(Interop.addPalette(small([{ type: nasty, title: nasty, description: nasty, category: nasty, color: 'url(http://x)', fields: { [nasty]: { value: nasty } } }])));
        const workbench = open();
        expect(workbench.create(nasty)).not.toBeNull();
        await settle();
        expect(document.querySelector('nav').textContent).toContain(nasty);
        expect(document.querySelector('aside').textContent).toContain(nasty);
        expect(document.querySelector('img')).toBeNull();
        expect(document.querySelector('main').innerHTML).not.toContain('http://x');
    });

    it('does not cover one new node with the next', () => {
        const workbench = open();
        const [a, b] = [workbench.create('inject'), workbench.create('inject')];
        expect(Array.from(a.pos)).not.toEqual(Array.from(b.pos));
    });

    it('follows formats and palettes, and leaves nothing behind', async () => {
        const workbench = open({ format: 'unreal' });
        expect(document.querySelector('nav').textContent).toContain('No node list for this editor yet');
        workbench.setFormat('node-red');
        expect(document.querySelectorAll('nav button')).toHaveLength(48);
        expect(() => workbench.setFormat('nothing')).toThrow(RangeError);
        const remove = Interop.addPalette(small([{ type: 'extra' }]));
        expect(document.querySelectorAll('nav button')).toHaveLength(49);
        workbench.dispose();
        workbench.dispose();
        remove();
        make('inject');
        await settle();
        for (const element of Object.values(parts())) expect([element.childElementCount, element.className]).toEqual([0, '']);
    });
});
