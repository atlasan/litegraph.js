import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { Editor, DraftAutosave } from '../src/litegraph-editor.js';
import '../src/nodes/base.js';
import '../src/nodes/events.js';
import '../src/nodes/interface.js';
import '../src/nodes/input.js';

// the editor feedback of 2026-12-24
let dom;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Exposed {
        constructor() {
            this.addInput('in', 'number');
            this.addOutput('out', 'number');
            this.addProperty('amount', 5, 'number');
            this.addProperty('label', 'hi', 'string');
            this.addProperty('own', 1, 'number');
            this.addWidget('number', 'own', 1, 'own');
        }
    }
    LiteGraph.registerNodeType('feedback/exposed', Exposed);
});
beforeEach(() => {
    dom = new JSDOM('<main></main>');
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
        get: (target, k) => k in target ? target[k] : (k === 'start' || k === 'finish' ? undefined : () => ({ width: 0 })),
        set: (target, k, v) => { target[k] = v; return true; },
    });
    LiteGraph.settings.setStorage({ load: () => ({}), save: () => {} });
    for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => { dom.window.close(); delete globalThis.window; delete globalThis.document; jest.restoreAllMocks(); });

function setup(type) {
    const graph = new LGraph();
    const el = document.createElement('canvas');
    document.querySelector('main').appendChild(el);
    const canvas = new LGraphCanvas(el, graph, { skip_render: true });
    const node = LiteGraph.createNode(type); node.pos = [100, 100]; graph.add(node);
    return { graph, canvas, node };
}
const ev = (x, y) => ({ clientX: x, clientY: y, which: 1, button: 0, buttons: 1, isPrimary: true, pointerId: 1,
    preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });

describe('search order', () => {
    const search = (text, sort) => LiteGraph.nodeSearch.search(text, { sort }).map(({ type }) => type);
    afterEach(() => LiteGraph.settings.reset('LiteGraph.Search.StrongFirst'));

    test.each(['relevance', 'az', 'category', 'recent', 'frequent'])('%s: the node named what was typed leads, also while typing', (sort) => {
        LiteGraph.nodeSearch.usage.record('basic/jsonparse');
        for (const text of ['button', 'butt']) expect(search(text, sort)[0]).toBe('widget/button');
        expect(search('button', sort)).toContain('basic/jsonparse');
    });

    test('off, the order alone decides', () => {
        LiteGraph.settings.set('LiteGraph.Search.StrongFirst', false);
        expect(search('button', 'category')[0]).toBe('basic/jsonparse');
    });
});

describe('basic nodes come first in search', () => {
    const search = (text, options) => LiteGraph.nodeSearch.search(text, options);
    const types = (text, options) => search(text, options).map(({ type }) => type);
    const score = (text, type) => search(text).find((result) => result.type === type).score;
    beforeAll(async () => { for (const name of ['math', 'strings', 'events']) await import(`../src/nodes/${name}.js`); });
    beforeEach(() => LiteGraph.nodeSearch.usage.clear({ favorites: true }));
    afterEach(() => {
        for (const id of ['CommonFirst', 'StrongFirst', 'Weights']) LiteGraph.settings.reset(`LiteGraph.Search.${id}`);
        LiteGraph.nodeSearch.usage.clear({ favorites: true });
    });

    test.each(['relevance', 'az', 'category'])('%s: "num" lists the number primitives before Length', (sort) => {
        expect(types('num', { sort }).slice(0, 2).sort()).toEqual(['basic/const', 'widget/number']);
        expect(types('num', { sort })).toContain('basic/length');
    });

    test('a definition declares it; only the words that match the name of the node count', () => {
        expect(LiteGraph.getNodeDefinition('basic/const').common).toBe(1);
        expect(LiteGraph.getNodeDefinition('math/add').common).toBe(0.25);
        expect(LiteGraph.getNodeDefinition('basic/length').common).toBe(0);
        const on = { number: score('number', 'math/add'), add: score('plus', 'math/add') };
        LiteGraph.settings.set('LiteGraph.Search.CommonFirst', false);
        expect(score('number', 'math/add')).toBe(on.number); // the tag of its pack
        expect(score('plus', 'math/add')).toBeLessThan(on.add); // an alias
    });

    test('an exact title and your own habits still win', () => {
        expect(types('switch')[0]).toBe('events/switch'); // Toggle has the alias
        LiteGraph.nodeSearch.usage.toggleFavorite('basic/length', true);
        for (let i = 0; i < 5; i++) LiteGraph.nodeSearch.usage.record('basic/length');
        expect(types('num').indexOf('basic/length')).toBeLessThan(types('num').indexOf('basic/const'));
    });

    test('the setting and the strict weights switch it off', () => {
        const before = () => types('num', { sort: 'category' })[0];
        expect(before()).toBe('basic/const');
        LiteGraph.settings.set('LiteGraph.Search.CommonFirst', false);
        expect(before()).toBe('basic/length');
        LiteGraph.settings.reset('LiteGraph.Search.CommonFirst');
        LiteGraph.settings.set('LiteGraph.Search.Weights', 'strict');
        expect(before()).toBe('basic/length');
    });

    test('declareNodeSearch sets it for any type; subclasses and presets do not inherit it', () => {
        class Base { static title = 'Zorp Base'; }
        class Child extends Base { static title = 'Zorp Child'; }
        LiteGraph.registerNodeType('feedback/zorp_base', Base);
        LiteGraph.registerNodeType('feedback/zorp_child', Child);
        LiteGraph.declareNodeSearch('feedback/zorp_base', { common: true });
        LiteGraph.refreshNodeDefinition('feedback/zorp_child');
        expect(LiteGraph.getNodeDefinition('feedback/zorp_base').common).toBe(1);
        expect(LiteGraph.getNodeDefinition('feedback/zorp_child').common).toBe(0);
        const preset = { id: 'p', title: 'Zorp Preset', type: 'feedback/zorp_base' };
        expect(LiteGraph.nodeSearch.providerDefinition({ id: 'x', kind: 'preset' }, preset).common).toBe(0);
        expect([true, 3, -1, 'yes', undefined, NaN].map((v) => LiteGraph.normalizeCommon(v))).toEqual([1, 1, 0, 0, 0, 0]);
    });
});

test('menu arrow keys skip separators', () => {
    const menu = new LiteGraph.ContextMenu([{ content: 'a' }, null, { content: 'b' }], { event: null }, dom.window);
    const press = (key) => menu.root.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true }));
    const selected = () => menu.root.querySelector('.selected').textContent;
    expect(selected()).toBe('a');
    press('ArrowDown'); expect(selected()).toBe('b');
    press('ArrowDown'); expect(selected()).toBe('a');
    press('ArrowUp'); expect(selected()).toBe('b');
    menu.close();
});

describe('exposed properties can be taken back', () => {
    const [INPUT, , WIDGET] = [0, 1, 2];

    test('input: removed with its link; the value stays and the slots after it keep their links', () => {
        const { graph, canvas, node } = setup('feedback/exposed');
        const act = (name, side) => canvas.getValueExposureOptions(node, name)[side];
        act('amount', INPUT).callback();
        act('label', INPUT).callback();
        const number = LiteGraph.createNode('basic/const'), text = LiteGraph.createNode('basic/string');
        graph.add(number); graph.add(text);
        number.connect(0, node, 1);
        text.connect(0, node, 2);
        expect(act('amount', INPUT)).toMatchObject({ content: 'Remove input', disabled: false, tooltip: 'Remove this input and its links' });
        act('amount', INPUT).callback();
        expect(node.inputs.map(({ name }) => name)).toEqual(['in', 'label']);
        expect(node.widgets.map(({ name }) => name)).toEqual(['own', 'label']);
        expect(node.properties.amount).toBe(5);
        expect(graph.links[node.inputs[1].link].target_slot).toBe(1);
        expect(act('amount', INPUT)).toMatchObject({ content: 'Input', disabled: false });
    });

    test('widget: removed, stays removed after a reload, and an input of the property stays', () => {
        const { graph, canvas, node } = setup('feedback/exposed');
        node.exposeSlotValue(true, 'amount');
        node.bindPropertyWidget('label');
        canvas.getValueExposureOptions(node, 'amount')[WIDGET].callback();
        canvas.getValueExposureOptions(node, 'label')[WIDGET].callback();
        const check = (n) => {
            expect(n.widgets.map(({ name }) => name)).toEqual(['own']);
            expect(n.inputs.map(({ name }) => name)).toEqual(['in', 'amount']);
            expect(n.properties).toMatchObject({ amount: 5, label: 'hi' });
        };
        check(node);
        check(new LGraph(JSON.parse(JSON.stringify(graph.serialize()))).getNodeById(node.id));
    });

    test('what belongs to the node type stays', () => {
        const { canvas, node } = setup('feedback/exposed');
        expect(canvas.getValueExposureOptions(node, 'own')[WIDGET]).toMatchObject({ disabled: true, tooltip: 'This widget is part of the node' });
        expect(node.removePropertyWidget('own')).toBe(false);
        expect(node.unexposeSlotValue(true, 'in')).toBe(false);
    });

    test('Expose all becomes Remove once everything is exposed', () => {
        const { canvas, node } = setup('feedback/exposed');
        const widgets = () => canvas.getBulkExposureOptions(node)[WIDGET];
        widgets().callback();
        expect(node.widgets).toHaveLength(3);
        expect(widgets().content).toBe('Remove widgets');
        widgets().callback();
        expect(node.widgets.map(({ name }) => name)).toEqual(['own']);
        canvas.getBulkExposureOptions(node)[INPUT].callback();
        canvas.getBulkExposureOptions(node)[INPUT].callback();
        expect(node.inputs.map(({ name }) => name)).toEqual(['in']);
    });
});

describe('smallest size', () => {
    afterEach(() => LiteGraph.settings.reset('LiteGraph.Node.ResizeLimit'));
    const shrink = (canvas, node) => {
        canvas.visible_nodes = [node];
        node.size = [200, 200];
        canvas.pointer.lastClick = null;
        canvas.processMouseDown(ev(node.pos[0] + 199, node.pos[1] + 199));
        canvas.processMouseMove(ev(node.pos[0] + 5, node.pos[1] + 5));
        canvas.processMouseUp({ ...ev(node.pos[0] + 5, node.pos[1] + 5), buttons: 0 });
        return [...node.size];
    };

    test('free, sockets or content; the node’s own choice wins and is saved', () => {
        const { graph, canvas, node } = setup('feedback/exposed');
        for (const name of ['b', 'c', 'd']) node.addInput(name, 'number');
        const free = shrink(canvas, node);
        LiteGraph.settings.set('LiteGraph.Node.ResizeLimit', 'slots');
        const slots = shrink(canvas, node);
        const last = node.getConnectionPos(true, 3)[1] - node.pos[1];
        expect(free[1]).toBeLessThan(last);
        expect(slots[1]).toBeGreaterThanOrEqual(last + 4);
        LiteGraph.settings.set('LiteGraph.Node.ResizeLimit', 'content');
        const content = shrink(canvas, node);
        expect(content[1]).toBeGreaterThan(slots[1]);
        canvas.setNodesResizeLimit([node], 'free');
        expect(shrink(canvas, node)).toEqual(free);
        expect(new LGraph(graph.serialize()).getNodeById(node.id).getResizeLimit()).toBe('free');
        canvas.setNodesResizeLimit([node], 'content'); // grows a node below its limit
        expect(node.size[1]).toBe(content[1]);
        canvas.setNodesResizeLimit([node], undefined);
        expect(node.flags).not.toHaveProperty('resize_limit');
    });
});

test('Number: the control sits below widgets added for its properties', () => {
    const { canvas, node } = setup('widget/number');
    const draw = () => { const moves = []; node.onDrawForeground(new Proxy({}, { get: (_t, k) => k === 'translate' ? (_x, y) => moves.push(y) : () => {}, set: () => true })); return moves; };
    expect(draw()).toEqual([]);
    canvas.getBulkExposureOptions(node)[2].callback();
    const rows = node.widgets.filter((widget) => !widget.options.collapsedOnly).length;
    const top = 30 + rows * (LiteGraph.NODE_WIDGET_HEIGHT + 4);
    expect(rows).toBe(3);
    expect(draw()).toEqual([top, -top]);
    expect(node.size[1]).toBeGreaterThanOrEqual(top + 60);
    expect(node.onMouseDown(ev(150, 150), [50, 50], canvas)).toBeUndefined(); // a press on the widgets does not step
});

test('a removed node takes its card along', () => {
    const { graph, canvas, node } = setup('feedback/exposed');
    canvas.node_over = node; canvas.over_slot = { node, slot: 0 };
    graph.remove(node);
    expect([canvas.node_over, canvas.over_slot]).toEqual([null, null]);
});

describe('unsaved draft bar', () => {
    const memory = () => { const data = new Map(); return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) }; };
    const editor = (storage) => {
        const graph = new LGraph();
        const host = Object.assign(Object.create(Editor.prototype), { graph, graphcanvas: {}, root: document.querySelector('main') });
        host.setupAutosave(storage);
        return host;
    };
    const old = { time: 1, doc: { ...JSON.parse('{"links":[],"groups":[]}'), nodes: [{ id: 1, type: 'basic/const', pos: [0, 0], size: [100, 30] }] } };

    test('goes away after a few edits; the earlier draft survives them and can be restored from the menu', () => {
        const storage = memory();
        storage.setItem(DraftAutosave.KEY, JSON.stringify(old));
        const host = editor(storage);
        const menu = () => LiteGraph.menus.contribute('canvas', { canvas: host.graphcanvas }, []).find((item) => item?.content?.startsWith('Restore earlier'));
        expect(host.draft_bar.isConnected).toBe(true);
        expect(menu()).toBeUndefined();
        for (let i = 0; i < 3; i++) host.graph.add(LiteGraph.createNode('basic/string'));
        expect(host.draft_bar).toBeNull();
        host.autosave.save(); // overwrites the stored draft
        expect(host.autosave.load().doc.nodes.map(({ type }) => type)).not.toContain('basic/const');
        host.autosave.dispose();

        menu().callback();
        host.draft_bar.querySelector('button').click();
        expect(host.graph._nodes.map(({ type }) => type)).toEqual(['basic/const']);
        expect(menu()).toBeUndefined();
        expect(host.autosave.loadKept()).toBeNull();
        host.autosave.dispose();
    });

    test('Discard after edits keeps the draft of the present work', () => {
        const storage = memory();
        storage.setItem(DraftAutosave.KEY, JSON.stringify(old));
        const host = editor(storage);
        host.graph.add(LiteGraph.createNode('basic/string'));
        host.autosave.save();
        host.draft_bar.querySelectorAll('button')[1].click();
        expect(host.autosave.load().doc.nodes).toHaveLength(1);
        expect(host.autosave.loadKept()).toBeNull();
        host.autosave.dispose();
    });
});

describe('Live mode', () => {
    test.each(['widget/combo', 'widget/color', 'widget/internal_slider'])('%s draws its control opaque', (type) => {
        const { canvas, node } = setup(type);
        const alphas = [];
        canvas.drawNodeWidgets = () => { alphas.push(canvas.editor_alpha); };
        canvas.live_mode = true;
        canvas.editor_alpha = 0.009; // where the fade into Live mode ends
        canvas.drawNode(node, canvas.ctx ?? canvas.canvas.getContext('2d'));
        expect(alphas).toEqual([1]);
        expect(canvas.editor_alpha).toBe(0.009);
    });
});

test('controls can be created before LiteGraph.initialize() has set the node class', () => {
    const kept = LiteGraph.LGraphNode;
    LiteGraph.LGraphNode = null;
    try {
        for (const type of ['button', 'toggle', 'number', 'knob', 'hslider', 'progress']) {
            const ctor = LiteGraph.registered_node_types['widget/' + type];
            expect(ctor.prototype.computeSize.call(Object.assign(Object.create(ctor.prototype), { flags: {}, title: 'x' }))).toHaveLength(2);
        }
    } finally {
        LiteGraph.LGraphNode = kept;
    }
});

describe('Live mode: controls', () => {
    afterEach(() => LiteGraph.settings.reset('LiteGraph.Canvas.LiveShow'));
    const shown = (type) => { const { canvas, node } = setup(type); return [canvas.isNodeShownLive(node), canvas.liveDrawsWholeNode(node)]; };

    test('nodes with something to operate show whole; nodes in the middle of the graph do not', () => {
        for (const type of ['basic/const', 'basic/boolean', 'basic/string', 'events/counter', 'widget/combo']) expect([type, ...shown(type)]).toEqual([type, true, true]);
        expect(shown('basic/variable')).toEqual([false, false]);
        expect(shown('basic/fallback')).toEqual([false, false]); // its editor belongs to an input
        expect(shown('widget/knob')).toEqual([true, false]); // draws its own control
    });

    test('the choice of the node and the setting win', () => {
        const { canvas, node } = setup('basic/const');
        node.flags.live = false;
        expect(canvas.isNodeShownLive(node)).toBe(false);
        delete node.flags.live;
        LiteGraph.settings.set('LiteGraph.Canvas.LiveShow', 'displays');
        expect(canvas.liveDrawsWholeNode(node)).toBe(false);
        LiteGraph.settings.set('LiteGraph.Canvas.LiveShow', 'marked');
        expect(shown('widget/knob')).toEqual([false, false]);
        node.flags.live = true;
        expect(canvas.isNodeShownLive(node)).toBe(true);
    });
});

describe('collapsed nodes', () => {
    test('show what the node or the setting says', () => {
        const { canvas, node, graph } = setup('basic/const');
        node.flags.collapsed = true;
        node.setProperty('value', 5);
        node.title = 'speed';
        const text = (shows) => { canvas.setNodesCollapsedShow([node], shows); return [!!canvas.getCollapsedWidget(node), canvas.getCollapsedNodeText(node)]; };
        expect(text(undefined)).toEqual([true, '5']);
        expect(node.flags).not.toHaveProperty('collapsed_show');
        expect(canvas._collapsedLabel(node)).toBe('speed');
        expect([text('title'), text('value'), text('title-value')]).toEqual([[false, 'speed'], [false, '5'], [false, 'speed: 5']]);
        expect(graph.serialize().nodes[0].flags.collapsed_show).toBe('title-value');
        node.setProperty('value', 0.1 + 0.2);
        expect(canvas.getCollapsedNodeText(node)).toBe('speed: 0.3');
        node.title = 'Const Number';
        expect(canvas._collapsedLabel(node)).toBe('');
        delete node.flags.collapsed_show;
        LiteGraph.settings.set('LiteGraph.Node.CollapsedShow', 'title');
        try { expect(canvas.getCollapsedWidget(node)).toBeNull(); } finally { LiteGraph.settings.reset('LiteGraph.Node.CollapsedShow'); }
    });

    test('a node without a value shows its title, and editor works for any type', () => {
        const { canvas, node } = setup('feedback/exposed');
        node.flags.collapsed = true;
        const automatic = canvas.getCollapsedNodeText(node);
        node.flags.collapsed_show = 'title-value';
        expect(canvas.getCollapsedNodeText(node)).toBe(automatic);
        expect(canvas.getCollapsedWidget(node)).toBeNull();
        node.flags.collapsed_show = 'editor';
        expect(canvas.getCollapsedWidget(node)?.name).toBe('own');
    });
});
