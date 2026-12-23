import fs from 'node:fs';
import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { registerInterop } from '../src/extensions/interop.js';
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
        expect(Interop.formats().map((format) => format.id)).toEqual(['node-red', 'unreal']);
        LiteGraph.extensions.setEnabled('litegraph.interop.unreal', false);
        expect(Interop.formats().map((format) => format.id)).toEqual(['node-red']);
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
        expect(panel.querySelector('.interop-report').textContent).toMatch(/not a graph of Node-RED, Unreal Engine/);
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
