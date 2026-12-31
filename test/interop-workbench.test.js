// Nodes of another editor created here: palettes, Interop.create, complete files and InteropWorkbench.
import fs from 'node:fs';
import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { registerInterop } from '../src/extensions/interop.js';
import { Interop, interopSourceText, copyInteropText } from '../src/extensions/interop_core.js';
import { smallGraphs } from './fixtures/interop/small-graphs.js';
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

describe('every format that can be written', () => {
    const ids = Object.keys(smallGraphs);
    const insert = (id, options = {}) => Interop.insert(canvas, JSON.stringify(smallGraphs[id].graph), { format: id, pos: [100, 100], ...options });
    const shape = (node) => [node.interop.type, node.title, [...new Set((node.inputs ?? []).map((slot) => slot.interop_port))], (node.outputs ?? []).map((slot) => slot.interop_port)];

    it('is all of them', () => {
        expect(ids.sort()).toEqual(Interop.formats().filter((format) => format.support.export).map((format) => format.id).sort());
    });

    it.each(ids)('%s: a written graph passes its own check', (id) => {
        insert(id);
        const { ok, issues } = Interop.write(graph, { format: id, verify: true });
        expect([ok, issues.map((issue) => issue.code)]).toEqual([true, []]);
    });

    it.each(ids)('%s: one node is kept without its wires and credentials, and made again with its ports', (id) => {
        insert(id, { keepSecrets: true });
        for (const node of graph._nodes.slice()) {
            const { ok, entry, issues } = Interop.keep(graph, [node]);
            expect([ok, issues.filter((issue) => issue.level === 'error')]).toEqual([true, []]);
            expect(JSON.stringify(entry)).not.toContain('pw-1');
            removers.push(Interop.addPalette(JSON.stringify(small([entry], id))));
            const target = new LGraph();
            const made = [Interop.create(target, id, entry.id, { pos: [0, 0] }), Interop.create(target, id, entry.id, { pos: [500, 0] })];
            expect(made.map((result) => [result.ok, result.nodes.length, shape(result.node)[0], shape(result.node)[2], shape(result.node)[3]])).toEqual(Array(2).fill([true, 1, shape(node)[0], shape(node)[2], shape(node)[3]]));
            const again = Interop.write(target, { format: id, complete: true, verify: true });
            expect(again.issues.filter((issue) => issue.code !== 'empty-field')).toEqual([]);
            expect(Interop.read(again.text, { format: id }).counts).toMatchObject({ nodes: 2, wires: 0 });
            expect(again.text).not.toContain('elsewhere');
        }
    });

    it.each(ids)('%s: several nodes are kept with the wires between them', (id) => {
        insert(id);
        const { entry } = Interop.keep(graph, graph._nodes.slice(), { title: 'Both' });
        expect([entry.title, entry.description]).toEqual(['Both', '2 nodes with their wires']);
        removers.push(Interop.addPalette(small([entry], id)));
        const target = new LGraph();
        for (const x of [0, 900]) expect(Interop.create(target, id, entry.id, { pos: [x, 0] }).ok).toBe(true);
        const again = Interop.write(target, { format: id, complete: true, verify: true });
        expect(again.issues).toEqual([]);
        expect(Interop.read(again.text, { format: id }).counts).toMatchObject({ nodes: 4, wires: 2 * smallGraphs[id].wires });
    });

    it('text with credentials is reported, and stays as it is', () => {
        insert('node-red', { keepSecrets: true });
        const { text, issues } = written();
        expect(text).toContain('pw-1');
        expect(issues.find((issue) => issue.code === 'secrets-included').message).toContain('password');
    });

    it('a writer that loses something is found out', () => {
        removers.push(Interop.registerFormat({ id: 'lossy', detect: () => 0, parse: (_text, json) => ({ nodes: json.map((key) => ({ key, type: 'x', title: key, pos: [0, 0], ports: [] })) }), write: (foreign) => JSON.stringify(foreign.nodes.slice(1).map((node) => node.key)) }));
        Interop.load(graph, '["a","b","c"]', { format: 'lossy' });
        expect(Interop.write(graph, { format: 'lossy' }).issues).toEqual([]);
        expect(Interop.write(graph, { format: 'lossy', verify: true }).issues.map((issue) => issue.message)).toEqual(['Read again, the text has 2 nodes and 0 wires, the graph 3 and 0']);
        for (const node of graph._nodes.slice(0, 2)) graph.remove(node);
        expect(codes(Interop.write(graph, { format: 'lossy', verify: true }))).toEqual(['not-verified']);
    });
});

describe('keeping nodes', () => {
    it('works for a format that is only read, and refuses a mix or native nodes', () => {
        const text = fs.readFileSync(new URL('./fixtures/interop/unreal-event-graph.txt', import.meta.url), 'utf8');
        Interop.load(graph, text);
        const [first] = graph._nodes;
        const { ok, entry } = Interop.keep(graph, [first]);
        expect(ok).toBe(true);
        removers.push(Interop.addPalette(small([entry], 'unreal')));
        const target = new LGraph();
        const { node } = Interop.create(target, 'unreal', entry.id);
        expect([node.title, node.interop.raw]).toEqual([first.title, first.interop.raw]);
        expect(codes(Interop.keep(graph, [first, make('inject')]))).toEqual(['mixed-nodes']);
        expect(codes(Interop.keep(graph, []))).toEqual(['mixed-nodes']);
    });
});

describe('Node-RED tabs in a complete file', () => {
    it('a node without a tab goes to the tab of the nodes it is wired to, the others to a new one', () => {
        Interop.load(graph, JSON.stringify(smallGraphs['node-red'].graph), { format: 'node-red' });
        const [work] = graph._nodes;
        const near = make('change', [600, 400]);
        const next = make('debug', [900, 400]);
        // as after deleting the tab they came from
        for (const node of [near, next]) node.interop.raw.data.z = 'gone';
        work.connect(0, near, 0);
        near.connect(0, next, 0);
        make('inject', [0, 900]).interop.raw.data.z = 'gone';
        const { items } = written({ complete: true });
        expect(items.filter((item) => item.type === 'tab')).toHaveLength(2);
        expect(items.filter((item) => item.z === 't1').map((item) => item.type)).toEqual(['function', 'debug', 'change', 'debug']);
        expect(items.find((item) => item.type === 'inject').z).toBe(items.find((item) => item.label === 'Flow').id);
    });

    it('settings are missing by the rules of Node-RED', () => {
        removers.push(Interop.addPalette(small([{ type: 'server', config: true }, { type: 'user', inputs: 1, fields: {
            needed: { value: '', required: true }, server: { ref: 'server' }, spare: { ref: 'server', optional: true }, others: { value: [], ref: 'user[]' }, strange: { ref: 'nowhere' }, token: { value: 'reply.token' } } }])));
        const problems = () => written().issues.map((issue) => issue.message);
        const node = make('user');
        expect(problems()).toEqual(['user: needed is empty', 'user: server is empty']);
        node.setProperty('needed', '${NAME}');
        node.setProperty('server', 'gone');
        node.setProperty('others', ['gone']);
        expect(problems()).toEqual(['user: server names a server node that is not included']);
        delete node.properties.needed; // an older flow without the field
        node.setProperty('server', make('server').interop.key);
        expect(problems()).toEqual([]);
        expect(codes(Interop.read(written().text, { format: 'node-red' }))).not.toContain('secrets-removed');
        node.setProperty('token', 'abc');
        expect(problems()[0]).toContain('token');
    });

    it('names the types no loaded list has', () => {
        const { issues } = Interop.read('[{"id":"a","type":"inject","x":1,"y":1,"wires":[[]]},{"id":"b","type":"moment","x":200,"y":1,"wires":[[]]}]', { format: 'node-red' });
        expect(issues.find((issue) => issue.code === 'unknown-types').message).toBe('Not in a loaded node list: moment. They are kept as they are');
    });
});

describe('copying as the other editor\'s text', () => {
    let clipboard;
    beforeEach(() => {
        clipboard = '';
        LiteGraph.settings.set('LiteGraph.Interop.CopyAsHost', true);
        removers.push(() => LiteGraph.settings.reset('LiteGraph.Interop.CopyAsHost'));
        document.execCommand = (name) => {
            const event = new dom.window.Event(name, { cancelable: true });
            event.clipboardData = { setData: (_type, text) => { clipboard = text; } };
            document.dispatchEvent(event);
            return true;
        };
    });

    it('a copy of nodes of one editor is its text; a mix stays a LiteGraph copy', () => {
        const node = make('switch');
        canvas.selectNodes([node]);
        canvas.copyToClipboard();
        expect(JSON.parse(clipboard).map((entry) => entry.type)).toEqual(['switch']);
        clipboard = '';
        const own = LiteGraph.createNode('graph/subgraph');
        graph.add(own);
        canvas.selectNodes([node, own]);
        canvas.copyToClipboard();
        expect(clipboard).toBe(''); // CopyToSystemClipboard is off
        LiteGraph.settings.reset('LiteGraph.Interop.CopyAsHost');
        canvas.selectNodes([node]);
        canvas.copyToClipboard();
        expect(clipboard).toBe('');
    });

    it('copyInteropText takes the selection, or all, and says what it did', async () => {
        const [a] = [make('inject'), make('debug')];
        expect(await copyInteropText(canvas, 'node-red')).toMatchObject({ ok: true, copied: true, count: 2 });
        canvas.selectNodes([a]);
        expect(await copyInteropText(canvas, 'node-red')).toMatchObject({ copied: true, count: 1 });
        expect(JSON.parse(clipboard)).toHaveLength(1);
        document.execCommand = () => false;
        expect(await copyInteropText(canvas, 'node-red')).toMatchObject({ ok: true, copied: false });
    });
});

describe('the look of a node', () => {
    const draw = (node) => {
        const calls = [];
        const ctx = new Proxy({}, { get: (_target, name) => (name === 'measureText' ? () => ({ width: 10 }) : (...args) => calls.push([name, ...args])), set: (_target, name, value) => { if (name === 'fillStyle') calls.push(['color', value]); return true; } });
        node.onDrawForeground(ctx, canvas);
        return calls;
    };
    const marks = (node) => draw(node).filter(([name]) => name === 'moveTo').length;

    it('a node that is off or bypassed looks so', () => {
        const node = make('debug');
        const veils = () => draw(node).filter(([name, color]) => name === 'color' && color.startsWith('rgba')).length;
        expect(veils()).toBe(0);
        for (const mode of [LiteGraph.NEVER, LiteGraph.BYPASS]) {
            node.mode = mode;
            expect(veils()).toBe(1);
        }
    });

    it('has the colour of the list, a mark while a setting is missing, and neither when it is off', () => {
        const node = make('mqtt in');
        expect(draw(node)[1]).toEqual(['color', Interop.paletteType('node-red', 'mqtt in').color]);
        expect(marks(node)).toBe(1);
        const broker = make('mqtt-broker');
        graph.transact('set', () => {
            node.setProperty('broker', broker.interop.key);
            node.setProperty('topic', 'a');
            graph.onGraphChanged({ action: 'propertyChanged' });
        });
        expect(marks(node)).toBe(0);
        graph.remove(broker);
        expect(marks(node)).toBe(1);
        LiteGraph.settings.set('LiteGraph.Interop.HostLook', false);
        removers.push(() => LiteGraph.settings.reset('LiteGraph.Interop.HostLook'));
        expect(draw(node)).toEqual([]);
        expect(node.serialize().color).toBeUndefined();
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

    it('a ComfyUI list loaded from a file: choices, the store, and what was left out', async () => {
        const info = fs.readFileSync(new URL('./fixtures/interop/comfyui-object-info.json', import.meta.url), 'utf8');
        const saved = [];
        const lists = { load: async () => saved.at(-1) ?? [], save: (all) => { saved.push(structuredClone(all)); } };
        const workbench = open({ format: 'comfyui', lists });
        await settle();
        expect(document.querySelector('nav').textContent).toContain('/object_info');
        await workbench._openPalette({ files: [{ name: 'mine.json', text: async () => info }], value: '' });
        await settle();
        expect(workbench.issues.map((issue) => issue.message)).toEqual([expect.stringContaining('PackWidgetNode'), expect.stringContaining('DynamicNode')]);
        expect(document.querySelector('.lg-interop-lists').textContent).toContain('mine.json');
        const node = workbench.create('KSampler', [0, 0]);
        workbench.tab = 'node';
        await settle();
        const select = field('scheduler');
        expect([...select.options].map((option) => option.textContent)).toEqual(['normal', 'karras', 'simple']);
        select.selectedIndex = 2;
        change(select, 'simple');
        expect(node.properties.scheduler).toBe('simple');
        workbench.dispose();
        expect(Interop.paletteType('comfyui', 'KSampler')).toBeNull();
        const again = open({ format: 'comfyui', lists });
        await settle();
        expect(Interop.paletteType('comfyui', 'KSampler')).not.toBeNull();
        button(document.querySelector('nav'), '×').click();
        await settle();
        expect([Interop.paletteType('comfyui', 'KSampler'), saved.at(-1)]).toEqual([null, []]);
        again.dispose();
    });

    it('a dropped ComfyUI file is opened by LiteGraph, except on the canvas of a workbench', () => {
        const text = JSON.stringify({ ...smallGraphs.comfyui.graph });
        const taken = () => canvas._emit('graph-text-dropped', { text, name: 'a.json', pos: [0, 0] }, { cancelable: true }).defaultPrevented;
        registerInterop({ canvas });
        expect(taken()).toBe(false);
        const workbench = open();
        expect(taken()).toBe(true);
        workbench.dispose();
    });

    it('a hidden type is known but not offered', () => {
        removers.push(Interop.addPalette(small([{ type: 'seen', inputs: 1 }, { type: 'own', config: true, hidden: true }])));
        const workbench = open();
        expect(Interop.paletteType('node-red', 'own').hidden).toBe(true);
        expect([...document.querySelectorAll('nav button[draggable]')].map((button) => button.textContent)).toEqual(expect.arrayContaining(['seen']));
        expect(button(document.querySelector('nav'), 'own')).toBeUndefined();
        workbench.dispose();
        expect(codes(Interop.read('[{"id":"a","type":"own"},{"id":"b","type":"seen","x":0,"y":0,"wires":[]}]', { format: 'node-red' }))).not.toContain('unknown-types');
    });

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
        expect(document.querySelectorAll('nav button[draggable]')).toHaveLength(48);
        expect(() => workbench.setFormat('nothing')).toThrow(RangeError);
        const remove = Interop.addPalette(small([{ type: 'extra' }]));
        expect(document.querySelectorAll('nav button[draggable]')).toHaveLength(49);
        workbench.dispose();
        workbench.dispose();
        remove();
        make('inject');
        await settle();
        for (const element of Object.values(parts())) expect([element.childElementCount, element.className]).toEqual([0, '']);
    });

    it('keeps nodes in the list, stores them, and forgets them', async () => {
        let store = null;
        const kept = { load: () => store, save: (text) => { store = text; } };
        const first = open({ kept });
        const node = make('function');
        node.setProperty('name', 'Mine');
        canvas.selectNodes([node]);
        await settle();
        button(document.querySelector('aside'), 'Keep in the node list').click();
        expect(document.querySelector('nav summary').textContent).toBe('Kept');
        first.dispose();
        expect(Interop.paletteTypes('node-red')).toHaveLength(48);
        const second = open({ kept });
        button(document.querySelector('nav'), 'Mine').click();
        expect(graph._nodes.map((entry) => entry.title)).toEqual(['Mine', 'Mine']);
        document.querySelector('nav [aria-label="Remove Mine from the list"]').click();
        expect(button(document.querySelector('nav'), 'Mine')).toBeUndefined();
        expect(JSON.parse(store)).toEqual([]);
        second.dispose();
        store = '{broken';
        const third = open({ kept });
        expect(third.issues[0].code).toBe('kept-nodes');
        expect(store).toBe('{broken');
    });

    it('says when kept nodes cannot be stored', () => {
        const workbench = open({ kept: { load: () => null, save: () => { throw new Error('full'); } } });
        canvas.selectNodes([make('inject')]);
        expect(workbench.keep()).not.toBeNull();
        expect(workbench.issues[0].message).toContain('full');
    });

    it('switches node lists on and off, and offers the one a graph needs', async () => {
        const load = jest.fn(async () => small([{ type: 'moment', title: 'Moment', inputs: 1, outputs: 1 }]));
        const workbench = open({ packs: [{ id: 'm', title: 'Moment', types: ['moment'], load }, { id: 'bad', title: 'Bad', load: () => Promise.reject(new Error('gone')) }] });
        expect(load).not.toHaveBeenCalled();
        Interop.load(graph, '[{"id":"b","type":"moment","x":200,"y":1,"wires":[[]]}]', { format: 'node-red' });
        button(document.querySelector('aside'), 'Report').click();
        button(document.querySelector('aside'), 'Turn on its node list').click();
        await settle();
        expect(workbench.activePacks).toEqual(['m']);
        expect(button(document.querySelector('nav'), 'Moment')).toBeDefined();
        expect(button(document.querySelector('aside'), 'Turn on its node list')).toBeUndefined();
        await workbench.setPack('m', false);
        expect(Interop.paletteType('node-red', 'moment')).toBeNull();
        await Promise.all([workbench.setPack('m', true), workbench.setPack('m', false)]);
        expect(workbench.activePacks).toEqual([]);
        await workbench.setPack('bad', true);
        expect(workbench.issues[0].message).toBe('Bad: gone');
        expect(workbench.wantedPacks).toEqual([]);
        await workbench.setPack('m', true);
        workbench.dispose();
        expect(Interop.paletteType('node-red', 'moment')).toBeNull();
    });
});

describe('the node lists of the compatibility editor', () => {
    const folder = new URL('../apps/compat/palettes/', import.meta.url);
    const index = JSON.parse(fs.readFileSync(new URL('index.json', folder), 'utf8'));

    it.each(index.map((pack) => [pack.id, pack]))('%s: every entry makes a node that is written and read again', (_id, pack) => {
        const palette = JSON.parse(fs.readFileSync(new URL(pack.file, folder), 'utf8'));
        expect(palette.format).toBe(pack.format);
        if (pack.types) expect(palette.types.map((entry) => entry.type)).toEqual(pack.types);
        removers.push(Interop.addPalette(palette));
        const target = new LGraph();
        for (const entry of palette.types) expect(Interop.create(target, pack.format, entry.id ?? entry.type, { pos: [0, 0] }).ok).toBe(true);
        const result = Interop.write(target, { format: pack.format, complete: true, verify: true });
        expect(result.issues.filter((issue) => issue.code !== 'empty-field')).toEqual([]);
        expect(Interop.read(result.text, { format: pack.format }).counts.nodes).toBe(palette.types.length);
    });
});
