import fs from 'node:fs';
import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { registerInterop } from '../src/extensions/interop.js';
import { reactFlowFormat } from '../src/extensions/interop_reactflow.js';
import { Interop, showInteropExport, showInteropImport, showInteropSource } from '../src/extensions/interop_core.js';

const fixture = (name) => fs.readFileSync(new URL(`./fixtures/interop/${name}`, import.meta.url), 'utf8');
const unrealText = fixture('unreal-event-graph.txt');
const redText = fixture('node-red-flows.txt');
const plain = (value) => JSON.parse(JSON.stringify(value));
const codes = (result) => result.issues.map((issue) => issue.code);

let dom, graph, canvas, removers;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    registerInterop();
    LiteGraph.registerNodeType('own/source', class { constructor() { this.addOutput('out', 'number'); } });
    LiteGraph.registerNodeType('own/target', class { constructor() { this.addInput('in', 'number'); } });
});
beforeEach(() => {
    dom = new JSDOM('<main><canvas></canvas></main>');
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => ({ width: 40 }), set: () => true });
    graph = new LGraph();
    canvas = new LGraphCanvas(document.querySelector('canvas'), graph, { skip_render: true });
    removers = [];
});
afterEach(() => {
    removers.forEach((remove) => remove());
    LiteGraph.settings.reset?.('LiteGraph.Interop.KeepSecrets');
    canvas.dispose();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    jest.restoreAllMocks();
});
const byKey = (key, from = graph) => from._nodes.find((node) => node.interop?.key === key);
const write = (options = {}, from = graph) => {
    const result = Interop.write(from, { format: 'node-red', ...options });
    return { ...result, items: result.ok ? JSON.parse(result.text) : null };
};
const item = (items, id) => items.find((entry) => entry.id === id);
const undoable = () => {
    const enabled = LiteGraph.actionHistory_enabled;
    LiteGraph.actionHistory_enabled = true;
    removers.push(() => { LiteGraph.actionHistory_enabled = enabled; });
};
/** a made-up format: one JSON object {toy: [...nodes], wires: [[from, to]]} */
const toy = (extra = {}) => ({
    id: 'toy',
    title: 'Toy',
    support: { import: 2, export: 2 },
    detect: (_text, json) => (json?.toy ? 1 : 0),
    parse: (_text, json) => ({
        nodes: json.toy.map((node, i) => ({ key: node.id, type: 'thing', title: node.id, pos: [i * 200, 0], ...node,
            ports: node.ports ?? [{ key: 'i', dir: 'in', name: 'in', type: 'a' }, { key: 'o', dir: 'out', name: 'out', type: 'b' }] })),
        edges: (json.wires ?? []).map(([from, to]) => ({ from: { node: from, port: 'o' }, to: { node: to, port: 'i' } })),
        groups: [],
    }),
    write: (foreign) => JSON.stringify({ toy: foreign.nodes.map((node) => node.key), wires: foreign.edges.map((edge) => [edge.from.node, edge.to.node]) }),
    ...extra,
});
const useToy = (extra) => removers.push(Interop.registerFormat(toy(extra)));

describe('shared', () => {
    test('registering is explicit, by format, and repeatable', () => {
        expect(registerInterop()).toEqual([]);
        expect(() => registerInterop({ only: ['nope'] })).toThrow(/nope/);
        expect(Interop.formats().map((format) => format.id)).toEqual(['drawflow', 'flowise', 'langflow', 'node-red', 'react-flow', 'rete', 'unreal']);
        LiteGraph.extensions.setEnabled('litegraph.interop.unreal', false);
        expect(Interop.formats().map((format) => format.id)).toEqual(['drawflow', 'flowise', 'langflow', 'node-red', 'react-flow', 'rete']);
        expect(Interop.read(unrealText).issues[0].code).toBe('unknown-format');
        LiteGraph.extensions.setEnabled('litegraph.interop.unreal', true);
        expect(Interop.read(unrealText).ok).toBe(true);
    });

    test('several wires into one input get a slot each and are written back', () => {
        useToy();
        const text = JSON.stringify({ toy: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], wires: [['a', 'c'], ['b', 'c']] });
        const result = Interop.insert(canvas, text);
        expect(result.counts).toMatchObject({ nodes: 3, wires: 2 });
        expect(byKey('c').inputs.map((input) => input.interop_port)).toEqual(['i', 'i']);
        expect(byKey('c').inputs.every((input) => input.link != null)).toBe(true);
        expect(JSON.parse(Interop.write(graph, { format: 'toy' }).text)).toEqual({ toy: ['a', 'b', 'c'], wires: [['a', 'c'], ['b', 'c']] });
    });

    test('inserting is one undo step, and redo brings the same graph back', () => {
        undoable();
        graph.add(LiteGraph.createNode('graph/subgraph'));
        graph.onGraphChanged({ action: 'test', doSave: true });
        Interop.insert(canvas, redText, { pos: [333, 77] });
        const after = write().items;
        expect(graph._nodes.length).toBeGreaterThan(10);
        graph.actionHistoryBack();
        expect(graph._nodes).toHaveLength(1);
        graph.actionHistoryForward();
        expect(write().items).toEqual(after);
    });

    test('a saved graph opens without the formats and still has everything', () => {
        useToy();
        Interop.insert(canvas, JSON.stringify({ toy: [{ id: 'a', properties: { x: 1 } }, { id: 'b' }], wires: [['a', 'b']] }));
        const saved = plain(graph.serialize());
        const type = LiteGraph.registered_node_types['interop/toy'];
        LiteGraph.unregisterNodeType('interop/toy');
        const without = new LGraph();
        without.configure(plain(saved));
        const resaved = plain(without.serialize());
        LiteGraph.registerNodeType('interop/toy', type);
        const again = new LGraph();
        again.configure(resaved);
        expect(byKey('a', again).properties).toEqual({ x: 1 });
        expect(JSON.parse(Interop.write(again, { format: 'toy' }).text)).toEqual({ toy: ['a', 'b'], wires: [['a', 'b']] });
    });

    test('refusals leave the graph alone and say why', () => {
        const refused = (text, options) => {
            const result = Interop.insert(canvas, text, options);
            expect(result).toMatchObject({ ok: false, inserted: false, nodes: [] });
            return result.issues.at(-1).code;
        };
        expect(refused('')).toBe('empty');
        expect(refused('hello')).toBe('unknown-format');
        expect(refused('[1,2]', { format: 'node-red' })).toBe('unreadable');
        expect(refused(redText, { format: 'nope' })).toBe('no-format');
        useToy({ parse: () => { throw new Error('boom'); } });
        expect(refused('{"toy":[]}')).toBe('unreadable');
        canvas.read_only = true;
        expect(refused(redText)).toBe('read-only');
        canvas.read_only = false;
        expect(graph._nodes).toHaveLength(0);
    });

    test('two formats that both recognise a text ask for a choice; the size limit holds', () => {
        useToy({ detect: () => 1 });
        expect(codes(Interop.read(redText))).toEqual(['ambiguous-format']);
        expect(Interop.read(redText, { format: 'node-red' }).ok).toBe(true);
        const max = LiteGraph.settings.get('LiteGraph.Loader.MaxNodes');
        LiteGraph.settings.set('LiteGraph.Loader.MaxNodes', 3);
        expect(codes(Interop.read(redText, { format: 'node-red' }))).toContain('too-many-nodes');
        LiteGraph.settings.set('LiteGraph.Loader.MaxNodes', max);
    });

    test('wires on a ring of reroutes and bad ports do not hang or throw', () => {
        useToy();
        const read = (value) => Interop.read(JSON.stringify(value));
        expect(read({ toy: [{ id: 'a', reroute: true }, { id: 'b', reroute: true }], wires: [['a', 'b'], ['b', 'a']] }).counts).toMatchObject({ nodes: 2, reroutes: 0 });
        expect(codes(read({ toy: [{ id: 'a' }, { id: 'b', ports: [] }], wires: [['a', 'b']] }))).toContain('missing-port');
        expect(codes(read({ toy: [{ id: 'a' }, { id: 'a' }] }))).toContain('duplicate-node');
    });
});

describe('Unreal Engine', () => {
    test('nodes, pins, wires, reroutes and comments', () => {
        const result = Interop.insert(canvas, unrealText, { pos: [0, 0] });
        expect(result).toMatchObject({ ok: true, format: 'unreal', counts: { nodes: 3, wires: 2, groups: 1, reroutes: 1 } });
        expect(graph._nodes.map((node) => node.title)).toEqual(['Event Begin Play', 'Print String', 'Get Hold Time']);
        const print = byKey('K2Node_CallFunction_0');
        expect(print.inputs.map((input) => input.label ?? input.name)).toEqual(['exec', 'InString: Hello, (world) "quoted"', 'Duration']);
        expect(print.getInputNode(0).title).toBe('Event Begin Play');
        expect(print.getInputNode(2).title).toBe('Get Hold Time');
        const reroute = graph.getLinkReroutes?.(graph.links[print.inputs[0].link]) ?? [...graph.reroutes.values()];
        expect(reroute).toHaveLength(1);
        expect(graph._groups[0].title).toBe('Say <b>hello</b>'); // text, never markup
        expect(graph._groups[0].color).toBe('#ff0000');
        expect(codes(result)).toEqual(['outside-wires']); // the wire to a Branch that was not copied
        expect(print.interop.raw).toMatch(/^Begin Object[\s\S]*PrintString[\s\S]*End Object$/);
    });

    test('is not written back yet, and says so', () => {
        Interop.insert(canvas, unrealText);
        expect(Interop.writable(graph)).toEqual([]);
        expect(codes(Interop.write(graph, { format: 'unreal' }))).toEqual(['read-only-format']);
    });

    test('broken text does not throw', () => {
        for (let cut = 0; cut < unrealText.length; cut += 97) expect(() => Interop.read(unrealText.slice(0, cut))).not.toThrow();
        expect(Interop.read('Begin Object K2Node_\n'.repeat(5000)).ok).toBe(false);
    });
});

describe('Node-RED', () => {
    test('unchanged flows are written back equal, also after a save and at another place', () => {
        const result = Interop.insert(canvas, redText, { pos: [333, 77], keepSecrets: true });
        expect(result.ok).toBe(true);
        expect(write().items).toEqual(JSON.parse(redText));
        const reopened = new LGraph();
        reopened.configure(plain(graph.serialize()));
        expect(write({}, reopened).items).toEqual(JSON.parse(redText));
        for (const thing of [...graph._nodes, ...graph._groups]) {
            thing.pos[0] += 250;
            thing.pos[1] -= 40;
        }
        expect(write().items).toEqual(JSON.parse(redText));
    });

    test('credentials are removed on reading unless asked for', () => {
        const result = Interop.insert(canvas, redText);
        expect(result.issues.find((issue) => issue.code === 'secrets-removed').message).toMatch(/Local.*KeepSecrets|KeepSecrets/);
        expect(JSON.stringify(graph.serialize())).not.toMatch(/hunter2|env-secret/);
        expect(write().text).not.toMatch(/hunter2|env-secret/);
        LiteGraph.settings.set('LiteGraph.Interop.KeepSecrets', true);
        expect(JSON.stringify(Interop.read(redText).fragment)).toMatch(/hunter2/);
    });

    test('edits: title, settings, place, mode and wires', () => {
        Interop.insert(canvas, redText);
        byKey('sw1').title = 'Odd?';
        byKey('in2').properties.repeat = '5';
        byKey('odd').pos[0] += 14; // 10 units in Node-RED
        byKey('odd').pos[1] += 20;
        byKey('dbg').mode = LiteGraph.ALWAYS;
        byKey('in1').mode = LiteGraph.NEVER;
        byKey('in1').disconnectOutput(0);
        byKey('odd').connect(0, byKey('dbg'), 0); // the input is taken: the wire gets a slot of its own
        const { items } = write();
        expect(item(items, 'sw1')).toMatchObject({ name: 'Odd?', wires: [['inst'], ['dbg', 'elsewhere']] });
        expect(item(items, 'in2')).toMatchObject({ name: 'Every minute', repeat: '5', wires: [['sw1', 'dbg']] });
        expect(item(items, 'odd')).toMatchObject({ x: 700, y: 210, wires: [['dbg']] });
        expect(item(items, 'dbg')).not.toHaveProperty('d');
        expect(item(items, 'in1')).toMatchObject({ d: true, wires: [[]] });
        expect(item(items, 'in1').name).toBe('');
        expect(item(items, 'loop').wires).toEqual([['loop', 'dbg']]);
    });

    test('copies get new ids, and wires follow them', () => {
        Interop.insert(canvas, redText);
        canvas.selectNodes([byKey('sw1'), byKey('inst'), byKey('loop')]);
        canvas.insertFragment(canvas.serializeSelection(), [2000, 2000]);
        const { items } = write();
        expect(new Set(items.map((entry) => entry.id)).size).toBe(items.length);
        const switches = items.filter((entry) => entry.type === 'switch');
        const instances = items.filter((entry) => entry.type === 'subflow:sub1');
        expect(switches).toHaveLength(2);
        const copy = switches.find((entry) => entry.id !== 'sw1');
        expect(copy.wires[0]).toEqual([instances.find((entry) => entry.id !== 'inst').id]);
        const loop = items.find((entry) => entry.type === 'delay' && entry.id !== 'loop');
        expect(loop.wires[0]).toEqual([loop.id]);
        expect(item(items, 'loop').wires).toEqual([['loop', 'dbg']]);
    });

    test('a copy of everything is a second, complete set of flows', () => {
        Interop.insert(canvas, redText); // leaves all of it selected
        canvas.insertFragment(canvas.serializeSelection(), [2000, 2000]);
        const { items } = write();
        const ids = new Set(items.map((entry) => entry.id));
        expect(items).toHaveLength(26);
        expect(ids.size).toBe(26);
        for (const type of ['tab', 'subflow', 'group', 'function']) expect(items.filter((entry) => entry.type === type)).toHaveLength(2);
        const referenced = items.flatMap((entry) => [entry.z, entry.g, ...(entry.nodes ?? []), ...(entry.wires ?? []).flat(),
            ...[...(entry.in ?? []), ...(entry.out ?? [])].flatMap((port) => port.wires.map((wire) => wire.id))]).filter((id) => id !== undefined && id !== 'elsewhere');
        expect(referenced.filter((id) => !ids.has(id))).toEqual([]);
        const inside = items.filter((entry) => entry.type === 'function').map((entry) => [entry.z, entry.id]);
        for (const [z, id] of inside) expect(item(items, z).in[0].wires).toEqual([{ id }]);
        const originals = JSON.parse(redText).map((entry) => entry.id);
        expect(item(items, 'grp1')).toEqual(item(JSON.parse(redText), 'grp1'));
        const copiedGroup = items.find((entry) => entry.type === 'group' && entry.id !== 'grp1');
        expect(copiedGroup.nodes.some((id) => originals.includes(id))).toBe(false);
    });

    test('a selection is written alone, with what it leaves out reported', () => {
        Interop.insert(canvas, redText);
        const result = write({ nodes: [byKey('in1'), byKey('inst')], groups: [] });
        expect(result.items.map((entry) => entry.id)).toEqual(['in1', 'inst']);
        expect(result.items[0].wires).toEqual([[]]);
        expect(codes(result)).toEqual(expect.arrayContaining(['wire-left-out', 'no-definition']));
    });

    test('subflow wiring is rebuilt from the graph', () => {
        Interop.insert(canvas, redText);
        byKey('sub1#in0').disconnectOutput(0);
        expect(item(write().items, 'sub1')).toMatchObject({ in: [{ x: 40, y: 40, wires: [] }], out: [{ wires: [{ id: 'sfn', port: 0 }] }] });
    });

    test('function code is only data', () => {
        const text = JSON.stringify([{ id: 'f', type: 'function', func: 'globalThis.pwned = true', x: 1, y: 1, wires: [[]], __proto__x: 1 }]);
        Interop.insert(canvas, text);
        graph.runStep();
        expect(globalThis.pwned).toBeUndefined();
        expect(byKey('f').properties.func).toBe('globalThis.pwned = true');
    });
});

describe('dialogs and menus', () => {
    test('paste dialog: report first, then one click adds', () => {
        jest.useFakeTimers({ doNotFake: ['performance'] });
        removers.push(() => jest.useRealTimers());
        const panel = showInteropImport(canvas);
        const area = panel.querySelector('textarea');
        const add = [...panel.querySelectorAll('button')].find((button) => button.textContent === 'Add to graph');
        const type = (text) => {
            area.value = text;
            area.dispatchEvent(new dom.window.Event('input'));
            jest.advanceTimersByTime(200);
        };
        expect(add.disabled).toBe(true);
        type('hello');
        expect(add.disabled).toBe(true);
        expect(panel.querySelector('.interop-report').textContent).toMatch(/not a graph of Drawflow, .*Unreal Engine/);
        type(unrealText.replace('ReceiveBeginPlay', '<img src=x>'));
        expect(panel.querySelector('.interop-report').textContent).toMatch(/^Unreal Engine: 3 nodes, 2 wires/);
        expect(panel.querySelector('img')).toBeNull();
        add.click();
        expect(graph._nodes).toHaveLength(3);
        expect(document.getElementById('interop-import-panel')).toBeNull();
    });

    test('copy and original data dialogs show text; menus follow the graph', () => {
        const entries = () => LiteGraph.menus.collect('canvas', { canvas, graph }).map((entry) => entry?.content);
        expect(entries()).toContain('Paste from another editor…');
        expect(entries()).not.toContain('Copy as Node-RED…');
        Interop.insert(canvas, redText, { select: false });
        expect(entries()).toContain('Copy as Node-RED…');
        const all = showInteropExport(canvas, 'node-red').querySelector('textarea');
        expect(all.readOnly).toBe(true);
        expect(JSON.parse(all.value)).toHaveLength(13);
        canvas.selectNodes([byKey('in1')]);
        expect(JSON.parse(showInteropExport(canvas, 'node-red').querySelector('textarea').value)).toHaveLength(1);
        expect(showInteropSource(canvas, byKey('sfn')).querySelector('textarea').value).toMatch(/msg\.payload \*= 2/);
    });

    test('the paste command is off on a read-only canvas', () => {
        const can = () => LiteGraph.commands.isEnabled('litegraph.interop.paste', LiteGraph.commands.contextFor(canvas));
        expect(can()).toBe(true);
        canvas.read_only = true;
        expect(can()).toBe(false);
        canvas.read_only = false;
    });
});

describe('what the graph core reports', () => {
    test('several links into one input load with a warning', () => {
        const data = { last_node_id: 3, last_link_id: 2, version: 0.4, groups: [], config: {}, extra: {},
            nodes: [1, 2, 3].map((id) => ({ id, type: 'x/y', pos: [id * 200, 0], size: [100, 40], flags: {}, mode: 0,
                inputs: id === 3 ? [{ name: 'i', type: 0, link: 2 }] : [], outputs: id === 3 ? [] : [{ name: 'o', type: 0, links: [id] }] })),
            links: [[1, 1, 0, 3, 0, 0], [2, 2, 0, 3, 0, 0]] };
        const result = LiteGraph.validateGraphData(data);
        expect(result.ok).toBe(true);
        expect(result.data.links).toHaveLength(2);
        expect(result.report.issues.filter((issue) => issue.code === 'input-has-several-links')).toHaveLength(1);
    });

    test('a fragment with unknown types says which it left out', () => {
        const log = jest.spyOn(LiteGraph, 'logDiagnostic').mockImplementation(() => {});
        const base = { pos: [0, 0], size: [10, 10] };
        const result = canvas.insertFragment({ nodes: [{ ...base, type: 'no/such' }, { ...base, type: 'graph/subgraph' }], links: [] }, [0, 0]);
        expect(result.skipped).toEqual(['no/such']);
        expect(result.nodes).toHaveLength(1);
        expect(log).toHaveBeenCalledWith('warn', 'graph/paste', expect.stringMatching(/no\/such/));
    });

    test('dropping several files reads each of them once', () => {
        const names = [];
        const node = new LiteGraph.LGraphNode('drop');
        node.onDropFile = () => {};
        node.onDropData = (_data, name) => { names.push(name); };
        graph.add(node);
        jest.spyOn(graph, 'getNodeOnPos').mockReturnValue(node);
        dom.window.FileReader.prototype.readAsText = function() { this.onload({ target: { result: 'x' } }); };
        dom.window.FileReader.prototype.readAsArrayBuffer = dom.window.FileReader.prototype.readAsText;
        globalThis.FileReader = dom.window.FileReader;
        removers.push(() => { delete globalThis.FileReader; });
        const files = ['a.txt', 'b.txt', 'c.txt'].map((name) => ({ name, type: 'text/plain' }));
        canvas.processDrop({ preventDefault() {}, clientX: 5, clientY: 5, dataTransfer: { types: ['Files'], files, getData: () => '' } });
        expect(names).toEqual(['a.txt', 'b.txt', 'c.txt']);
    });
});

describe('the system clipboard (Ctrl+V)', () => {
    const PASTE = 'LiteGraph.Interop.PasteDetection';
    const COPY = 'LiteGraph.Interop.CopyToSystemClipboard';
    let system; // what the pretend system clipboard holds
    beforeEach(() => {
        system = '';
        LiteGraph.settings.set(PASTE, true);
        LiteGraph.settings.set(COPY, true);
        removers.push(() => { for (const id of [PASTE, COPY]) LiteGraph.settings.reset(id); });
        jest.spyOn(console, 'warn').mockImplementation(() => {});
        jest.spyOn(canvas, 'showExecutionNotice').mockImplementation(() => null);
        LGraphCanvas._clipboard = null;
        document.execCommand = (name) => {
            const event = new dom.window.Event(name, { cancelable: true });
            event.clipboardData = { setData: (_type, text) => { system = text; } };
            document.dispatchEvent(event);
            return true;
        };
        canvas.graph_mouse = [500, 400];
    });
    const press = (key, extra = {}) => {
        const event = new dom.window.KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true, ...extra });
        canvas.canvas.dispatchEvent(event);
        return event;
    };
    const pasteEvent = (text = system) => {
        const event = new dom.window.Event('paste', { bubbles: true, cancelable: true });
        event.clipboardData = { getData: () => text };
        canvas.canvas.dispatchEvent(event);
        return event;
    };
    /** what a browser does: the paste event follows a key nobody prevented */
    const ctrlV = (text) => { if (!press('v').defaultPrevented) return pasteEvent(text); return null; };
    const native = () => {
        const node = LiteGraph.createNode('own/source');
        graph.add(node);
        return node;
    };

    test('a graph of another editor lands at the pointer, as one undo step', () => {
        undoable();
        graph.transact('baseline', () => graph.onGraphChanged({ action: 'baseline' }));
        expect(ctrlV(redText).defaultPrevented).toBe(true);
        expect(graph._nodes.length).toBeGreaterThan(1);
        expect(graph._nodes.every((node) => node.type === 'interop/node-red')).toBe(true);
        graph.actionHistoryBack();
        expect(graph._nodes).toHaveLength(0);
    });

    test('off: the key is handled as before and no paste event is awaited', () => {
        LiteGraph.settings.set(PASTE, false);
        canvas.selectNodes([native()]);
        press('c');
        expect(press('v').defaultPrevented).toBe(true);
        expect(graph._nodes).toHaveLength(2);
        expect(pasteEvent(redText).defaultPrevented).toBe(false);
        expect(graph._nodes).toHaveLength(2);
    });

    test('the newest copy wins, whichever side it came from', async () => {
        system = redText;
        ctrlV();
        const count = graph._nodes.length;
        canvas.selectNodes([native()]);
        press('c');
        await null;
        expect(JSON.parse(system).litegraph_fragment).toBe(1);
        ctrlV();
        expect(graph._nodes).toHaveLength(count + 2);
        expect(graph._nodes.at(-1).type).toBe('own/source');
        ctrlV(unrealText);
        expect(graph._nodes.at(-1).type).toBe('interop/unreal');
    });

    test('a copy that did not reach the system clipboard still outdates the text pasted before', async () => {
        document.execCommand = () => false;
        ctrlV(redText);
        const count = graph._nodes.length;
        canvas.selectNodes([native()]);
        press('c');
        await null;
        ctrlV(redText);
        expect(graph._nodes).toHaveLength(count + 2);
    });

    test('other text, an empty clipboard or no paste event at all: our own clipboard', () => {
        canvas.selectNodes([native()]);
        press('c');
        ctrlV('just some words');
        ctrlV('');
        expect(graph._nodes).toHaveLength(3);
        jest.useFakeTimers({ doNotFake: ['performance'] });
        try {
            expect(press('v').defaultPrevented).toBe(false);
            jest.advanceTimersByTime(1000);
            expect(graph._nodes).toHaveLength(4);
            expect(pasteEvent(redText).defaultPrevented).toBe(false); // too late: ignored, not pasted twice
            expect(graph._nodes).toHaveLength(4);
        } finally { jest.useRealTimers(); }
    });

    test('copying nothing leaves the system clipboard alone', () => {
        system = 'kept';
        press('c');
        expect(system).toBe('kept');
    });

    test('nodes copied on another site are checked, linked and pasted; bad ones are refused', () => {
        const a = native();
        const b = LiteGraph.createNode('own/target');
        graph.add(b);
        a.connect(0, b, 0);
        canvas.selectNodes([a, b]);
        const fragment = plain(canvas.serializeSelection());
        fragment.links.push(['x', 0, 1, 0], [0, 0, 99, 0], null);
        ctrlV(JSON.stringify(fragment));
        expect(graph._nodes).toHaveLength(4);
        expect(graph._nodes[3].getInputNode(0)).toBe(graph._nodes[2]);
        expect(graph.validateLinks().ok).toBe(true);
        ctrlV(JSON.stringify({ litegraph_fragment: 1, nodes: [{ type: 7 }, 'x'], links: [], groups: [] }));
        expect(graph._nodes).toHaveLength(4);
        expect(canvas.showExecutionNotice).toHaveBeenLastCalledWith(expect.stringMatching(/^Not pasted/));
    });

    test('a recognised text that cannot be read opens the dialog with the reason', () => {
        removers.push(Interop.registerFormat(toy({ parse: () => { throw new Error('broken'); } })));
        ctrlV('{"toy": []}');
        const panel = document.getElementById('interop-import-panel');
        expect(panel.querySelector('textarea').value).toBe('{"toy": []}');
        expect(panel.querySelector('.interop-report').textContent).toContain('broken');
        expect(graph._nodes).toHaveLength(0);
    });

    test('Ctrl+Shift+V, a text field and a read-only canvas do not wait for a paste event', () => {
        press('v', { shiftKey: true });
        expect(pasteEvent(redText).defaultPrevented).toBe(false);
        const field = document.body.appendChild(document.createElement('input'));
        field.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true, cancelable: true }));
        expect(pasteEvent(redText).defaultPrevented).toBe(false);
        canvas.read_only = true;
        press('v');
        expect(pasteEvent(redText).defaultPrevented).toBe(false);
        expect(graph._nodes).toHaveLength(0);
    });
});

describe('host policy', () => {
    const PASTE = 'LiteGraph.Interop.PasteDetection';
    test('locked pasting covers Ctrl+V, the dialog and Interop.insert', () => {
        LiteGraph.settings.set(PASTE, true);
        removers.push(() => LiteGraph.settings.reset(PASTE));
        jest.spyOn(canvas, 'showExecutionNotice').mockImplementation(() => null);
        LiteGraph.profiles.attach(graph, { policy: { actions: { paste: false } } });
        canvas.canvas.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true, cancelable: true }));
        const event = new dom.window.Event('paste', { cancelable: true });
        event.clipboardData = { getData: () => redText };
        document.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
        const refused = Interop.insert(canvas, redText);
        expect(refused).toMatchObject({ ok: false, inserted: false });
        expect(codes(refused)).toContain('not-allowed');
        const panel = showInteropImport(canvas, { text: redText });
        [...panel.querySelectorAll('button')].find((entry) => entry.textContent === 'Add to graph').click();
        expect(panel.textContent).toContain('The host does not allow pasting');
        expect(graph._nodes).toHaveLength(0);
    });
});

describe('dropped files', () => {
    beforeEach(() => { globalThis.FileReader = dom.window.FileReader; });
    afterEach(() => { delete globalThis.FileReader; });
    const drop = async (name, text, onDropItem = null) => {
        canvas.onDropItem = onDropItem;
        const file = new dom.window.File([text], name);
        canvas.processDrop({ preventDefault() {}, clientX: 50, clientY: 60, dataTransfer: { types: ['Files'], files: [file] } });
        await new Promise((done) => setTimeout(done, 30));
        return document.getElementById('interop-import-panel');
    };
    const button = (panel, label) => [...panel.querySelectorAll('button')].find((entry) => entry.textContent === label);

    test('a foreign graph offers to add it or to replace the graph, each as one undo step', async () => {
        undoable();
        const own = LiteGraph.createNode('own/source');
        graph.transact('own', () => { graph.add(own); });
        button(await drop('flows.json', redText), 'Add to graph').click();
        expect(graph._nodes.length).toBeGreaterThan(2);
        expect(graph._nodes).toContain(own);
        const panel = await drop('flows.txt', redText);
        const before = graph._nodes.length;
        button(panel, 'Replace graph').click();
        expect(graph._nodes.every((node) => node.type === 'interop/node-red')).toBe(true);
        expect(graph._nodes).toHaveLength(before - 1);
        expect(graph.validateLinks().ok).toBe(true);
        graph.actionHistoryBack();
        expect(graph._nodes).toHaveLength(before);
    });

    test('the host opens other files as before, once; a taken file is not opened', async () => {
        const opened = [];
        const host = (e) => { canvas.offerDroppedGraph(e.dataTransfer.files[0], [0, 0], (text) => opened.push(text)); };
        expect(await drop('graph.json', '{"nodes":[],"links":[]}', host)).toBeNull();
        expect(opened).toEqual(['{"nodes":[],"links":[]}']);
        expect(await drop('flows.json', redText, host)).not.toBeNull();
        expect(opened).toHaveLength(1);
    });

    test.each([['create', 'Replace graph'], ['import', 'Replace graph'], ['create', 'Add to graph']])('a host policy without "%s" refuses "%s", says why, and keeps the graph', async (action, label) => {
        const own = LiteGraph.createNode('own/source');
        graph.add(own);
        LiteGraph.profiles.attach(graph, { profile: 'all', policy: { actions: { [action]: false }, reason: 'Exam.' } });
        const panel = await drop('flows.json', redText);
        button(panel, label).click();
        expect(graph._nodes).toEqual([own]);
        expect(panel.textContent).toContain('The host does not allow');
    });

    test('LiteGraph.Interop.FileDrop off: nothing is offered', async () => {
        LiteGraph.settings.set('LiteGraph.Interop.FileDrop', false);
        removers.push(() => LiteGraph.settings.reset('LiteGraph.Interop.FileDrop'));
        expect(await drop('flows.json', redText)).toBeNull();
    });
});

test('the node menu copies one node when it is not selected', () => {
    Interop.insert(canvas, redText, { select: false });
    canvas.deselectAllNodes();
    const node = byKey(JSON.parse(redText).find((entry) => entry.type === 'inject').id);
    const entry = LiteGraph.menus.collect('node', { canvas, graph, node }).find((item) => item?.content === 'Copy as Node-RED…');
    entry.callback();
    const text = document.querySelector('#interop-export-panel textarea').value;
    expect(JSON.parse(text).filter((written) => written.wires)).toHaveLength(1);
});

describe('React Flow and tools built on it', () => {
    const put = (source, options = {}) => Interop.insert(canvas, JSON.stringify(source), { pos: [310, 70], ...options });
    const out = (format, options = {}) => {
        const result = Interop.write(graph, { format, ...options });
        if (!result.ok) throw new Error(result.issues[0].message);
        return { ...result, json: JSON.parse(result.text) };
    };
    const copyAll = () => {
        canvas.selectNodes(graph._nodes.slice());
        return canvas.insertFragment(canvas.serializeSelection(), [3000, 3000]).nodes;
    };
    const plainFlow = () => ({
        nodes: [
            { id: 'box', type: 'group', position: { x: 100, y: 50 }, style: { width: 400, height: 200 }, data: { label: 'Area' } },
            { id: '1', type: 'input', position: { x: 10, y: 20 }, parentId: 'box', extent: 'parent', data: { label: 'Start', speed: 3 } },
            { id: '2', position: { x: 200, y: 20.5 }, parentId: 'box', data: { label: 'Middle' }, measured: { width: 150, height: 40 } },
            { id: '3', type: 'fancy', position: { x: 700, y: 90 }, data: { title: 'End', nested: { apiKey: 'k-1' } } },
        ],
        edges: [
            { id: 'a', source: '1', target: '2', animated: true },
            { id: 'b', source: '2', target: '3', sourceHandle: null, targetHandle: 'left', label: 'go' },
            { id: 'c', source: '1', target: '3', targetHandle: 'left' },
            { id: 'gone', source: '3', target: 'elsewhere' },
        ],
        viewport: { x: 1, y: 2, zoom: 0.5 },
    });

    test('a flow comes back equal after saving and opening, with parents, handles, viewport and outside wires', () => {
        const source = plainFlow();
        const result = put(source, { keepSecrets: true });
        expect(result.format).toBe('react-flow');
        expect(codes(result)).toEqual(['outside-wires', 'guessed-ports']);
        expect(byKey('3').inputs.map((input) => input.interop_port)).toEqual(['left', 'left']);
        expect(byKey('1').title).toBe('Start');
        expect(byKey('1').properties).toEqual({ speed: 3 });
        const area = graph._groups.find((group) => group.title === 'Area');
        expect(byKey('1').pos[0]).toBeGreaterThan(area.pos[0]); // positions are absolute here
        const again = new LGraph();
        again.configure(plain(graph.serialize()));
        expect(JSON.parse(Interop.write(again, { format: 'react-flow' }).text)).toEqual(source);
    });

    test('edits: settings, titles, moves inside and with a parent, new and removed wires', () => {
        const source = plainFlow();
        put(source, { keepSecrets: true });
        byKey('1').properties.speed = 9;
        byKey('3').title = 'Finish';
        byKey('2').pos[0] += 40;
        byKey('2').disconnectInput(0);
        byKey('3').connect(0, byKey('2'), 0);
        const { json } = out('react-flow');
        expect(json.nodes[1].data).toEqual({ label: 'Start', speed: 9 });
        expect(json.nodes[3].data).toEqual({ title: 'Finish', nested: { apiKey: 'k-1' } });
        expect(json.nodes[2].position).toEqual({ x: 240, y: 21 });
        expect(json.nodes[1].position).toEqual(source.nodes[1].position);
        expect(json.edges).toEqual([...source.edges.slice(1), { id: 'e3-2', source: '3', target: '2' }]);
        const area = graph._groups.find((group) => group.title === 'Area');
        area.recomputeInsideNodes();
        area.move(100, 0); // carries its children: only the parent changes in the file
        const moved = out('react-flow').json;
        expect(moved.nodes[0].position.x).toBe(200);
        expect(moved.nodes[1].position).toEqual(source.nodes[1].position);
    });

    test('a child exported without its parent stands on its own', () => {
        put(plainFlow());
        const result = out('react-flow', { nodes: [byKey('1')], groups: [] });
        expect(codes(result)).toContain('parent-left-out');
        expect(result.json.nodes[0]).toMatchObject({ id: '1', position: { x: 110, y: 70 } });
        expect(result.json.nodes[0]).not.toHaveProperty('parentId');
    });

    test('credentials are emptied by default and named in the report', () => {
        const result = put(plainFlow());
        expect(result.issues.find((issue) => issue.code === 'secrets-removed').message).toContain('End (apiKey)');
        expect(JSON.stringify(graph.serialize())).not.toContain('k-1');
    });

    test('a tool with its own node shape is a small profile', () => {
        removers.push(Interop.registerFormat(reactFlowFormat({ id: 'my-tool', title: 'My tool', certainty: 0.9,
            knows: (item) => item.data?.kind !== undefined, name: (item) => item.data.kind,
            ports: (item) => item.data.pins.map((pin) => ({ key: pin, dir: 'in', type: 'pin' })) })));
        expect(put({ nodes: [{ id: 'x', position: { x: 0, y: 0 }, data: { kind: 'Mixer', pins: ['a', 'b'] } }], edges: [] }).format).toBe('my-tool');
        expect(byKey('x')).toMatchObject({ title: 'Mixer', type: 'interop/my-tool' });
        expect(byKey('x').inputs.map((input) => input.name)).toEqual(['a', 'b']);
    });

    const quote = (value) => JSON.stringify(value).replaceAll('"', 'œ');
    const langflow = () => {
        const sourceHandle = { dataType: 'ChatInput', id: 'ChatInput-aaaaa', name: 'message', output_types: ['Message'] };
        const targetHandle = { fieldName: 'input_value', id: 'Model-bbbbb', inputTypes: ['Message'], type: 'str' };
        return { id: 'f1', name: 'My flow', description: '', data: { viewport: { x: 0, y: 0, zoom: 1 },
            nodes: [
                { id: 'ChatInput-aaaaa', type: 'genericNode', position: { x: 0, y: 0 }, data: { id: 'ChatInput-aaaaa', type: 'ChatInput', node: { display_name: 'Chat Input',
                    template: { _type: 'Component', code: { type: 'code', value: 'x = 1', show: true } }, outputs: [{ name: 'message', display_name: 'Message', types: ['Message'], selected: 'Message' }] } } },
                { id: 'Model-bbbbb', type: 'genericNode', position: { x: 500, y: 10 }, data: { id: 'Model-bbbbb', type: 'Model', node: { display_name: 'Model',
                    template: { input_value: { display_name: 'Input', type: 'str', input_types: ['Message'], show: true, value: '' }, temperature: { type: 'float', show: true, value: 0.1 },
                        api_key: { type: 'str', show: true, password: true, load_from_db: false, value: 'sk-1' }, other_key: { type: 'str', show: true, password: true, load_from_db: true, value: 'MY_VARIABLE' } },
                    outputs: [{ name: 'text', types: ['Message'], selected: 'Message' }] } } },
                { id: 'note-c', type: 'noteNode', position: { x: 0, y: 400 }, data: { id: 'note-c', type: 'note', node: { description: '# Read me\nmore', template: {} } } },
            ],
            edges: [{ source: 'ChatInput-aaaaa', target: 'Model-bbbbb', sourceHandle: quote(sourceHandle), targetHandle: quote(targetHandle), data: { sourceHandle, targetHandle },
                id: `xy-edge__ChatInput-aaaaa${quote(sourceHandle)}-Model-bbbbb${quote(targetHandle)}` }] } };
    };

    test('Langflow: ports, settings and notes come from inside the nodes; the file comes back equal', () => {
        const result = put(langflow(), { keepSecrets: true });
        expect(result.format).toBe('langflow');
        expect(result.issues).toEqual([]);
        expect(graph._groups[0].title).toBe('My flow');
        expect(byKey('Model-bbbbb').inputs.map(({ name, type }) => [name, type])).toEqual([['Input', 'Message']]);
        expect(byKey('Model-bbbbb').properties.temperature).toBe(0.1);
        expect(byKey('ChatInput-aaaaa').properties).toEqual({}); // code stays in the original data
        expect(byKey('note-c').title).toBe('Read me');
        expect(out('langflow').json).toEqual(langflow());
    });

    test('Langflow: secrets go, names of stored variables stay; edits land in the template', () => {
        put(langflow());
        byKey('Model-bbbbb').properties.temperature = 0.7;
        byKey('Model-bbbbb').properties.nope = 1;
        byKey('note-c').properties.note = 'Changed';
        const result = out('langflow');
        const { template } = result.json.data.nodes[1].data.node;
        expect([template.temperature.value, template.api_key.value, template.other_key.value]).toEqual([0.7, '', 'MY_VARIABLE']);
        expect(result.json.data.nodes[2].data.node.description).toBe('Changed');
        expect(codes(result)).toEqual(['unknown-setting']);
    });

    test('Langflow: a wire drawn here has the handles Langflow writes; copies get their own ids everywhere', () => {
        const source = langflow();
        put(source, { keepSecrets: true });
        byKey('Model-bbbbb').disconnectInput(0);
        expect(out('langflow').json.data.edges).toEqual([]);
        byKey('ChatInput-aaaaa').connect(0, byKey('Model-bbbbb'), 0);
        copyAll();
        const { nodes, edges } = out('langflow').json.data;
        expect(nodes).toHaveLength(6);
        expect(edges).toHaveLength(2);
        const drawn = edges.find((edge) => edge.source === 'ChatInput-aaaaa');
        expect(drawn).toEqual(source.data.edges[0]);
        const copy = edges.find((edge) => edge !== drawn);
        expect(nodes.find((node) => node.id === copy.source).data.id).toBe(copy.source);
        expect(JSON.stringify(copy)).not.toMatch(/aaaaa|bbbbb/);
        expect(copy.data.targetHandle.id).toBe(copy.target);
    });

    const flowise = () => {
        const node = (id, label, x, data) => ({ id, type: 'customNode', position: { x, y: 0 }, positionAbsolute: { x, y: 0 }, width: 300, height: 200,
            data: { id, label, name: id.replace(/_\d+$/, ''), inputParams: [], inputAnchors: [], inputs: {}, outputAnchors: [{ id: `${id}-output-${label}-Tool`, name: label, label, type: 'Tool | Base' }], outputs: {}, ...data } });
        const edge = (from, label, to, port) => ({ source: from, sourceHandle: `${from}-output-${label}-Tool`, target: to, targetHandle: `${to}-input-${port}`, type: 'buttonedge', id: `${from}-${from}-output-${label}-Tool-${to}-${to}-input-${port}` });
        return { description: 'd', nodes: [
            node('calc_0', 'Calc', 0), node('web_0', 'Web', 0, { credential: 'uuid-1' }),
            node('agent_0', 'Agent', 600, { inputAnchors: [{ id: 'agent_0-input-tools-Tool', name: 'tools', label: 'Tools', type: 'Tool', list: true }, { id: 'agent_0-input-memory-Base', name: 'memory', label: 'Memory', type: 'Base' }],
                inputParams: [{ id: 'agent_0-input-prompt-string', name: 'prompt', label: 'Prompt', type: 'string' }],
                inputs: { tools: ['{{calc_0.data.instance}}', '{{web_0.data.instance}}'], memory: '', prompt: 'Hi' } }),
        ], edges: [edge('calc_0', 'Calc', 'agent_0', 'tools-Tool'), edge('web_0', 'Web', 'agent_0', 'tools-Tool')] };
    };

    test('Flowise: the file comes back equal, and only parameters are settings', () => {
        const result = put(flowise(), { keepSecrets: true });
        expect(result.format).toBe('flowise');
        expect(byKey('agent_0').properties).toEqual({ prompt: 'Hi' });
        expect(byKey('agent_0').inputs.map(({ name }) => name)).toEqual(['Tools', 'Memory', 'Tools']);
        expect(out('flowise').json).toEqual(flowise());
    });

    test('Flowise: wiring also updates the values that name the source nodes, in copies too', () => {
        put(flowise());
        const agent = byKey('agent_0');
        agent.disconnectInput(agent.inputs.findIndex((input) => input.link !== null && agent.getInputNode(agent.inputs.indexOf(input)) === byKey('calc_0')));
        byKey('calc_0').connect(0, agent, 1);
        const copies = copyAll();
        const { nodes, edges } = out('flowise').json;
        expect(nodes[1].data.credential).toBe('');
        const inputs = nodes.filter((node) => node.data.name === 'agent').map((node) => node.data.inputs);
        expect(inputs[0]).toEqual({ tools: ['{{web_0.data.instance}}'], memory: '{{calc_0.data.instance}}', prompt: 'Hi' });
        expect(copies).toHaveLength(3);
        const id = (name) => nodes.filter((node) => node.data.name === name)[1].id;
        expect(inputs[1]).toEqual({ tools: [`{{${id('web')}.data.instance}}`], memory: `{{${id('calc')}.data.instance}}`, prompt: 'Hi' });
        expect(edges).toHaveLength(4);
        for (const edge of edges) {
            expect(edge.id).toBe(`${edge.source}-${edge.sourceHandle}-${edge.target}-${edge.targetHandle}`);
            expect(nodes.find((node) => node.id === edge.target).data.inputAnchors.map((anchor) => anchor.id)).toContain(edge.targetHandle);
        }
    });

    test('other JSON is not taken for a flow', () => {
        for (const other of [{ nodes: [], links: [] }, { nodes: [], edges: [] }, { nodes: [{ id: 1, x: 0, y: 0, type: 'text' }], edges: [{ fromNode: 'a', toNode: 'b' }] },
            { nodes: [{ id: 'a', position: [0, 0] }], connections: {} }, plain(graph.serialize())]) {
            expect(Interop.detect(JSON.stringify(other)).map((entry) => entry.id)).toEqual([]);
        }
        expect(Interop.read(redText).format).toBe('node-red');
    });
});

describe('Rete v1 and Drawflow', () => {
    const put = (source, options = {}) => Interop.insert(canvas, JSON.stringify(source), { pos: [310, 70], ...options });
    const out = (format, options = {}) => {
        const result = Interop.write(graph, { format, ...options });
        if (!result.ok) throw new Error(result.issues[0].message);
        return { ...result, json: JSON.parse(result.text) };
    };
    const copyAll = () => {
        canvas.selectNodes(graph._nodes.slice());
        return canvas.insertFragment(canvas.serializeSelection(), [3000, 3000]).nodes;
    };
    const reopened = (format) => {
        const again = new LGraph();
        again.configure(plain(graph.serialize()));
        return JSON.parse(Interop.write(again, { format }).text);
    };

    const rete = () => ({ id: 'demo@0.1.0', nodes: {
        1: { id: 1, data: { num: 3, apiKey: 'k-1' }, inputs: {}, outputs: { num: { connections: [{ node: 3, input: 'a', data: { hello: 1 } }, { node: 3, input: 'b', data: {} }] } }, position: [80.5, 200], name: 'Number' },
        3: { id: 3, data: {}, inputs: { a: { connections: [{ node: 1, output: 'num', data: { hello: 1 } }] }, b: { connections: [{ node: 1, output: 'num', data: {} }] } }, outputs: { sum: { connections: [] } }, position: [500, 240.25], name: 'Add' },
    }, comments: [{ text: 'Hi', position: [0, 0], links: [1], type: 'frame' }] });

    test('Rete: a file comes back equal after saving and opening, with its comments and wire data', () => {
        const result = put(rete(), { keepSecrets: true });
        expect(result.format).toBe('rete');
        expect(codes(result)).toEqual(['comments-kept']);
        expect(byKey('3')).toMatchObject({ title: 'Add', type: 'interop/rete' });
        expect(byKey('3').inputs.map((input) => input.name)).toEqual(['a', 'b']);
        expect(reopened('rete')).toEqual(rete());
    });

    test('Rete: edits reach both ends of a wire; titles, bends and an off state do not exist there', () => {
        put(rete());
        byKey('1').properties.num = 7;
        byKey('1').title = 'Seven';
        byKey('3').mode = LiteGraph.NEVER;
        byKey('3').pos[0] += 20;
        byKey('3').disconnectInput(1);
        graph.addReroute([400, 200], graph.links[byKey('3').inputs[0].link]);
        const result = out('rete');
        const { nodes } = result.json;
        expect(nodes[1]).toMatchObject({ name: 'Number', data: { num: 7, apiKey: '' }, position: [80.5, 200] });
        expect(nodes[1].outputs.num.connections).toEqual([{ node: 3, input: 'a', data: { hello: 1 } }]);
        expect(nodes[3].inputs.b.connections).toEqual([]);
        expect(nodes[3].position).toEqual([520, 240.25]);
        expect(codes(result).sort()).toEqual(['bends-left-out', 'mode-left-out', 'title-left-out']);
        byKey('1').connect(0, byKey('3'), 1);
        expect(out('rete').json.nodes[3].inputs.b.connections).toEqual([{ node: 1, output: 'num', data: {} }]);
    });

    test('Rete: copies get the next free numbers and are wired to each other', () => {
        put(rete());
        copyAll();
        const { nodes } = out('rete').json;
        const [number, add] = Object.keys(nodes).filter((id) => !['1', '3'].includes(id));
        expect(nodes[number]).toMatchObject({ id: Number(number), name: 'Number' });
        expect(nodes[number].outputs.num.connections.map((entry) => entry.node)).toEqual([Number(add), Number(add)]);
        expect(nodes[add].inputs.a.connections[0].node).toBe(Number(number));
        expect(nodes[1].outputs.num.connections.map((entry) => entry.node)).toEqual([3, 3]);
    });

    test('Rete: one node alone keeps the id of its file, without wires to nodes that stay behind', () => {
        put(rete());
        const { json } = out('rete', { nodes: [byKey('3')], groups: [] });
        expect(Object.keys(json)).toEqual(['id', 'nodes']);
        expect(json.id).toBe('demo@0.1.0');
        expect(json.nodes[3].inputs.a.connections).toEqual([]);
    });

    test('wires listed at one end, twice, to the node itself or to a missing node stay as they were', () => {
        const source = { id: 'demo@0.1.0', nodes: {
            1: { id: 1, data: {}, inputs: { x: { connections: [{ node: 1, output: 'o', data: {} }] } }, outputs: { o: { connections: [{ node: 2, input: 'i', data: {} }, { node: 2, input: 'i', data: {} }, { node: 9, input: 'i', data: {} }, { node: 1, input: 'x', data: {} }] } }, position: [0, 0], name: 'A' },
            2: { id: 2, data: {}, inputs: { i: { connections: [] }, j: { connections: [{ node: 1, output: 'o', data: {} }] } }, outputs: {}, position: [300, 0], name: 'B' },
        } };
        const result = put(source);
        expect(codes(result).sort()).toEqual(['one-sided-wires', 'outside-wires', 'self-wire']);
        expect(result.counts.wires).toBe(2);
        expect(reopened('rete')).toEqual(source);
        byKey('2').disconnectInput(0);
        expect(out('rete').json.nodes[1].outputs.o.connections.map((entry) => entry.node)).toEqual([9, 1]);
    });

    const box = (id, x, y, inputs, outputs, extra = {}) => ({ id, name: `kind${id}`, data: { value: id }, class: 'k', html: '<img src=x onerror=alert(1)>', typenode: false, inputs, outputs, pos_x: x, pos_y: y, ...extra });
    const drawflow = () => ({ drawflow: { Home: { data: {
        1: box(1, 10, 20, {}, { output_1: { connections: [{ node: '2', output: 'input_1', points: [{ pos_x: 250.5, pos_y: 90 }, { pos_x: 300, pos_y: 140 }] }, { node: '3', output: 'input_1' }] } }),
        2: box(2, 400, 20, { input_1: { connections: [{ node: '1', input: 'output_1' }] } }, { output_1: { connections: [{ node: '3', output: 'input_1' }] } }),
        3: box(3, 800, 20, { input_1: { connections: [{ node: '1', input: 'output_1' }, { node: '2', input: 'output_1' }] } }, {}),
    } }, Other: { data: { 4: box(4, 10, 20, { input_1: { connections: [] } }, {}) } }, Empty: { data: {} } } });

    test('Drawflow: modules are groups, bends are reroutes, HTML stays text; the file comes back equal', () => {
        const result = put(drawflow());
        expect(result.format).toBe('drawflow');
        expect(result.counts).toEqual({ nodes: 4, wires: 3, groups: 3, reroutes: 2 });
        expect(graph._groups.map((group) => group.title)).toEqual(['Home', 'Other', 'Empty']);
        expect(byKey('4').pos[1]).toBeGreaterThan(byKey('1').pos[1] + 100); // same place in its own module
        expect(byKey('3').inputs.map((input) => input.interop_port)).toEqual(['input_1', 'input_1']);
        const [home, other] = graph._groups;
        expect(other.pos[1]).toBeGreaterThan(home.pos[1] + home.size[1]);
        for (const reroute of graph.reroutes.values()) expect(home.isPointInside(...reroute.pos)).toBe(true);
        expect(document.querySelector('img')).toBeNull();
        expect(reopened('drawflow')).toEqual(drawflow());
    });

    test('Drawflow: bends that move, are added or go are written; moving everything changes nothing', () => {
        put(drawflow());
        for (const node of graph._nodes) node.pos[0] += 50;
        for (const reroute of graph.reroutes.values()) reroute.pos[0] += 50;
        for (const group of graph._groups) group._bounding[0] += 50;
        expect(out('drawflow').json).toEqual(drawflow());
        const link = graph.links[byKey('2').inputs[0].link];
        const [first, second] = graph.getRerouteChain(link);
        second.pos[1] += 30;
        graph.addReroute([first.pos[0] + 5, first.pos[1]], link);
        const points = () => out('drawflow').json.drawflow.Home.data[1].outputs.output_1.connections[0].points;
        expect(points()).toEqual([{ pos_x: 250.5, pos_y: 90 }, { pos_x: 300, pos_y: 170 }, expect.objectContaining({ pos_y: 90 })]);
        expect(Math.abs(points()[2].pos_x - 255.5)).toBeLessThanOrEqual(1);
        for (const reroute of graph.getRerouteChain(link)) graph.removeReroute(reroute.id);
        expect(points()).toBeUndefined();
    });

    test('Drawflow: new wires use text ids; a wire between modules is left out; copies stay in their module', () => {
        put(drawflow());
        byKey('2').disconnectInput(0);
        byKey('1').connect(0, byKey('2'), 0);
        byKey('1').connect(0, byKey('4'), 0);
        const result = out('drawflow');
        expect(codes(result)).toEqual(['other-module']);
        const { Home, Other } = result.json.drawflow;
        expect(Home.data[2].inputs.input_1.connections).toEqual([{ node: '1', input: 'output_1' }]);
        expect(Home.data[1].outputs.output_1.connections).toContainEqual({ node: '2', output: 'input_1' });
        expect(Other.data[4].inputs.input_1.connections).toEqual([]);
        copyAll();
        const { drawflow: copied } = out('drawflow').json;
        expect([Home, Other].map((module) => Object.keys(module.data).length)).toEqual([3, 1]);
        expect([copied.Home, copied.Other].map((module) => Object.keys(module.data).length)).toEqual([6, 2]);
        expect(Object.entries(copied.Home.data).every(([key, node]) => node.id === Number(key))).toBe(true);
    });

    test('Drawflow: the same id in two modules, text ids, lists instead of maps, and no position', () => {
        const source = { name: 'Saved', token: 'secret-1', drawflow: {
            Home: { data: { 1: box(1, 0, 0, [], { output_1: { connections: [] } }), 'a-b': box('a-b', 200, 0, {}, {}, { data: [] }) } },
            Two: { data: { 1: { ...box(1, null, null, {}, {}), name: '' } } },
        } };
        const result = put(source);
        expect(codes(result)).toEqual(['no-position', 'secrets-removed']);
        expect(graph._nodes.map((node) => node.interop.key)).toEqual(['1', 'a-b', 'Two/1']);
        expect(reopened('drawflow')).toEqual({ ...source, token: '' });
        copyAll();
        const { Home, Two } = out('drawflow').json.drawflow;
        const added = Object.keys(Home.data).filter((key) => key !== '1' && key !== 'a-b');
        expect(added).toHaveLength(2);
        expect(added.some((key) => /^\d+$/.test(key))).toBe(true);
        expect(Object.keys(Two.data).every((key) => /^\d+$/.test(key))).toBe(true);
    });

    test('a graph inside another file is found; several are reported', () => {
        const source = { name: 'Spell', graph: rete(), backup: rete() };
        const result = put(source, { keepSecrets: true });
        expect(codes(result)).toContain('more-graphs');
        expect(graph._groups[0].title).toBe('Spell');
        expect(reopened('rete')).toEqual(source);
    });

    test('other JSON is not taken for either', () => {
        for (const other of [{ nodes: {} }, { id: 'x', nodes: { 1: { type: 'a', position: [0, 0] } } }, { drawflow: {} }, { drawflow: { Home: { data: {} } } }, { drawflow: { Home: { data: { 1: 5 } } } }, plain(graph.serialize())]) {
            const ids = Interop.detect(JSON.stringify(other)).map((entry) => entry.id);
            expect(ids).not.toContain('rete');
            expect(ids).not.toContain('drawflow');
        }
    });
});
