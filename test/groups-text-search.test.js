// Groups, multi-line text and search synonyms (agents/plans/2026-12-19-groups-text-and-search.md).
import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { LGraphGroup } from '../src/lgraphgroup.js';
import { TextWidget } from '../src/widgets.js';
import { NodeSearch } from '../src/nodesearch.js';
import { loadGolden, loadCatalog } from '../tools/search-golden.mjs';

let dom;
let catalog = [];
beforeAll(async () => {
    catalog = await loadCatalog(LiteGraph, loadGolden().modules);
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Box { constructor() { this.addOutput('out', 'number'); } }
    LiteGraph.registerNodeType('gts/box', Box);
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
afterEach(() => { dom.window.close(); delete globalThis.window; delete globalThis.document; jest.restoreAllMocks(); });

const SETTINGS = ['LiteGraph.Group.TitleOverlay', 'LiteGraph.Group.TitleOverlayDrag', 'LiteGraph.Group.FarBodyDrag', 'LiteGraph.Group.FarZoom',
    'LiteGraph.Group.MultilineTitle', 'LiteGraph.Group.TitleMaxLines', 'LiteGraph.Node.MultilineTitle', 'LiteGraph.Widget.TextLines', 'LiteGraph.Search.Synonyms', 'LiteGraph.Group.MenuPosition'];
let saved;
let historyWas;
beforeEach(() => {
    saved = Object.fromEntries(SETTINGS.map((id) => [id, LiteGraph.settings.get(id)]));
    historyWas = LiteGraph.actionHistory_enabled;
    LiteGraph.actionHistory_enabled = true;
});
afterEach(() => {
    for (const [id, value] of Object.entries(saved)) LiteGraph.settings.set(id, value);
    LiteGraph.actionHistory_enabled = historyWas;
});
const history = (graph) => graph.history.actionHistoryVersions.length;

function setup(scale = 1) {
    const graph = new LGraph();
    const el = document.createElement('canvas');
    el.width = 1000; el.height = 800;
    document.querySelector('main').appendChild(el);
    const canvas = new LGraphCanvas(el, graph, { skip_render: true });
    canvas.ds.scale = scale;
    canvas.ds.offset[0] = 0; canvas.ds.offset[1] = 0;
    const node = LiteGraph.createNode('gts/box'); node.pos = [200, 200]; node.size = [160, 60]; graph.add(node);
    const group = new LGraphGroup('G'); group.pos = [100, 100]; group.size = [600, 400]; graph.add(group);
    canvas.visible_nodes = graph._nodes.slice();
    canvas.visible_area = new Float32Array([0, 0, 5000, 5000]);
    return { graph, canvas, node, group };
}

function ev(x, y, extra = {}) {
    return { clientX: x, clientY: y, which: 1, button: 0, buttons: 1, isPrimary: true, pointerId: 1,
        shiftKey: false, ctrlKey: false, altKey: false, metaKey: false,
        preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...extra };
}
/** a drag between graph-space points (converted to screen with the canvas scale) */
function drag(canvas, points, extra = {}) {
    const s = canvas.ds.scale;
    canvas.pointer.lastClick = null;
    const [first, ...rest] = points;
    canvas.processMouseDown(ev(first[0] * s, first[1] * s, extra));
    for (const [x, y] of rest) canvas.processMouseMove(ev(x * s, y * s, extra));
    const last = points[points.length - 1];
    canvas.processMouseUp(ev(last[0] * s, last[1] * s, { ...extra, buttons: 0 }));
}

describe('zoomed-out group dragging', () => {
    test('far body drag is off by default: the body pans the view', () => {
        const { canvas, group } = setup(0.3);
        drag(canvas, [[600, 450], [650, 470], [700, 500]]);
        expect(Array.from(group.pos)).toEqual([100, 100]);
    });

    test('with LiteGraph.Group.FarBodyDrag, a body press below FarZoom moves the group and its nodes in one undo step', () => {
        LiteGraph.settings.set('LiteGraph.Group.FarBodyDrag', true);
        const { canvas, graph, group, node } = setup(0.3);
        graph.onGraphChanged({ action: 'seed', doSave: true }); // the first saved change has no baseline
        const before = history(graph);
        drag(canvas, [[600, 450], [650, 470], [700, 500]]);
        expect(Array.from(group.pos)).toEqual([200, 150]);
        expect(Array.from(node.pos)).toEqual([300, 250]);
        expect(history(graph) - before).toBe(1);
    });

    test('far body drag leaves nodes alone, and does nothing above FarZoom', () => {
        LiteGraph.settings.set('LiteGraph.Group.FarBodyDrag', true);
        const { canvas, node, group } = setup(0.3);
        expect(canvas.getGroupFarDragTarget(250, 220, node)).toBeNull();
        expect(canvas.getGroupFarDragTarget(600, 450)).toBe(group);
        canvas.ds.scale = 0.8;
        expect(canvas.getGroupFarDragTarget(600, 450)).toBeNull();
        LiteGraph.settings.set('LiteGraph.Group.FarZoom', 1);
        expect(canvas.getGroupFarDragTarget(600, 450)).toBe(group);
    });

    test('a press on the big overlaid title moves the group, even over a node; TitleOverlayDrag off makes it display only', () => {
        LiteGraph.settings.set('LiteGraph.Group.TitleOverlay', true);
        const { canvas, node, group } = setup(0.4);
        expect(canvas.drawGroupTitleOverlays(canvas.ctx)).toBe(1);
        const [{ rect }] = canvas._groupOverlayRects;
        const centre = [rect[0] + rect[2] / 2, rect[1] + rect[3] / 2];
        expect(canvas.getGroupFarDragTarget(...centre, node)).toBe(group);
        LiteGraph.settings.set('LiteGraph.Group.TitleOverlayDrag', false);
        expect(canvas.getGroupFarDragTarget(...centre, node)).toBeNull();
        LiteGraph.settings.set('LiteGraph.Group.TitleOverlay', false);
        canvas.drawGroupTitleOverlays(canvas.ctx);
        expect(canvas._groupOverlayRects).toBeNull();
    });
});

describe('group menu, panel and properties', () => {
    test('"Edit group…" comes first, "Title" second; it opens the group panel', () => {
        const { canvas, group } = setup();
        const items = canvas.getGroupMenuOptions(group);
        expect(items.slice(0, 2).map((item) => item.content)).toEqual(['Edit group…', 'Title']);
        const panel = items[0].callback();
        expect(panel?.id).toBe('group-panel');
        expect(canvas.group_panel).toBe(panel);
        expect([...panel.querySelectorAll('.lg-row')].map((row) => row.dataset.property)).toEqual(expect.arrayContaining(['Title', 'Color', 'Font size']));
        expect(panel.querySelector('[data-property="Title"] textarea')).not.toBeNull();
        canvas.closePanels();
        expect(canvas.group_panel).toBeNull();
    });

    test('right-clicking a group body puts Edit Group and Select nodes first (MenuPosition "bottom": last)', () => {
        const { canvas, group } = setup();
        LGraphCanvas.active_canvas = canvas;
        const menus = [];
        jest.spyOn(LiteGraph, 'ContextMenu').mockImplementation((items) => { menus.push(items); return {}; });
        const at = { canvasX: 600, canvasY: 450, clientX: 600, clientY: 450, preventDefault() {}, stopPropagation() {} };
        canvas.processContextMenu(null, at);
        expect(menus[0].slice(0, 3).map((item) => item?.content ?? null)).toEqual(['Edit Group', 'Select nodes', null]);
        expect(menus[0][0].submenu.options[0].content).toBe('Edit group…');
        menus[0][1].callback();
        expect(canvas.selectedItems).toEqual(expect.arrayContaining(group._nodes));
        LiteGraph.settings.set('LiteGraph.Group.MenuPosition', 'bottom');
        canvas.processContextMenu(null, at);
        expect(menus[1].slice(-2).map((item) => item?.content)).toEqual(['Edit Group', 'Select nodes']);
    });

    test('group properties round trip; a group without properties serializes as before', () => {
        const group = new LGraphGroup('P');
        expect('properties' in group.serialize()).toBe(false);
        expect(group.setProperty('owner', 'ana')).toBe(true);
        expect(group.setProperty('owner', 'ana')).toBe(false);
        const copy = new LGraphGroup();
        copy.configure(group.serialize());
        expect(copy.properties).toEqual({ owner: 'ana' });
        expect(copy.extra_fields).toEqual({});
        expect(copy.removeProperty('owner')).toBe(true);
        expect('properties' in copy.serialize()).toBe(false);
        group.onPropertyChanged = () => false;
        expect(group.setProperty('owner', 'bo')).toBe(false);
        expect(group.properties.owner).toBe('ana');
    });
});

describe('multi-line titles and the shared prompt', () => {
    test('a title with line breaks draws each line and grows the title band, up to TitleMaxLines', () => {
        const { canvas, group } = setup();
        const one = canvas.getGroupTitleHeight(group);
        group.title = 'First\nSecond\nThird';
        expect(canvas.getGroupTitleHeight(group)).toBeCloseTo(one + 2 * canvas.getGroupTitleFontSize(group));
        const wrap = jest.spyOn(LiteGraph, 'canvasFillTextMultiline');
        canvas.drawGroups(canvas.canvas, canvas.ctx);
        expect(wrap.mock.results[0].value.lines.map((line) => line.trim())).toEqual(['First', 'Second', 'Third']);
        LiteGraph.settings.set('LiteGraph.Group.TitleMaxLines', 2);
        expect(canvas.getGroupTitleHeight(group)).toBeCloseTo(one + canvas.getGroupTitleFontSize(group));
        canvas.drawGroups(canvas.canvas, canvas.ctx);
        expect(wrap.mock.results[1].value.lines).toHaveLength(2);
    });

    test('canvasFillTextMultiline keeps line breaks and still wraps on spaces', () => {
        const ctx = { fillText: jest.fn(), measureText: (text) => ({ width: text.length * 10 }) };
        const out = LiteGraph.canvasFillTextMultiline(ctx, 'a b c d\nnext', 0, 0, 45, 12);
        expect(out.lines.map((line) => line.trim())).toEqual(['a b', 'c d', 'next']);
        expect(LiteGraph.canvasFillTextMultiline(ctx, '  single  ', 0, 0, 100, 12).lines).toEqual(['single']);
    });

    test('the group title editor is a textarea (Enter adds a line, Ctrl+Enter applies) in one undo step', () => {
        const { canvas, graph, group } = setup();
        graph.onGraphChanged({ action: 'seed', doSave: true });
        const before = history(graph);
        LGraphCanvas.active_canvas = canvas;
        const dialog = LGraphCanvas.onShowNodeInfoEditor({}, null, null, null, group);
        const area = dialog.querySelector('textarea');
        expect(area).not.toBeNull();
        area.value = 'Line one\nLine two';
        const key = (extra) => area.dispatchEvent(new dom.window.KeyboardEvent('keydown', { keyCode: 13, bubbles: true, ...extra }));
        key({});
        expect(group.title).toBe('G');
        key({ ctrlKey: true });
        expect(group.title).toBe('Line one\nLine two');
        expect(history(graph) - before).toBe(1);
        graph.actionHistoryBack();
        expect(graph._groups[0].title).toBe('G');
    });

    test('node titles stay one line unless LiteGraph.Node.MultilineTitle is on; MultilineTitle off makes group titles one line', () => {
        const { canvas, node, group } = setup();
        LGraphCanvas.active_canvas = canvas;
        expect(LGraphCanvas.onShowNodeInfoEditor({}, null, null, null, node).querySelector('input')).not.toBeNull();
        LiteGraph.settings.set('LiteGraph.Node.MultilineTitle', true);
        expect(LGraphCanvas.onShowNodeInfoEditor({}, null, null, null, node).querySelector('textarea')).not.toBeNull();
        LiteGraph.settings.set('LiteGraph.Group.MultilineTitle', false);
        expect(LGraphCanvas.onShowNodeInfoEditor({}, null, null, null, group).querySelector('input')).not.toBeNull();
        // a number field is never multi-line
        expect(LGraphCanvas.onShowNodeInfoEditor({ property: 'font_size', type: 'Number' }, null, null, null, group).querySelector('input')).not.toBeNull();
    });
});

describe('multi-line text widget and Const String', () => {
    test('a one-line text widget has no computeSize, as before; a multi-line one reports its rows', () => {
        const node = LiteGraph.createNode('gts/box');
        const plain = node.addWidget('text', 'a', 'x');
        expect(plain).toBeInstanceOf(TextWidget);
        expect(plain.computeSize).toBeUndefined();
        const multi = node.addWidget('text', 'b', 'x', null, { multiline: true });
        expect(multi.computeSize).toBeUndefined(); // LiteGraph.Widget.TextLines defaults to 1
        LiteGraph.settings.set('LiteGraph.Widget.TextLines', 3);
        expect(multi.computeSize(200)[1]).toBe(3 * LiteGraph.NODE_WIDGET_HEIGHT);
        multi.options.lines = 5;
        expect(multi.getTextRows()).toBe(5);
        const custom = () => [10, 99];
        multi.computeSize = custom;
        expect(multi.computeSize).toBe(custom);
    });

    test('Const String: the multiline property switches the widget and grows the node; it survives a reload', () => {
        const graph = new LGraph();
        const node = LiteGraph.createNode('basic/string');
        graph.add(node);
        const h = node.size[1];
        node.setProperty('multiline', true);
        expect(node.widget.options.multiline).toBe(true);
        expect(node.widget.getTextRows()).toBe(4);
        expect(node.size[1]).toBeGreaterThan(h);
        const copy = new LGraph();
        copy.configure(graph.serialize());
        expect(copy._nodes[0].widget.options.multiline).toBe(true);
        copy._nodes[0].setProperty('multiline', false);
        expect(copy._nodes[0].widget.getTextRows()).toBe(1);
    });
});

describe('search synonyms and core coverage', () => {
    const search = (q) => LiteGraph.nodeSearch.search(q, { types: catalog }).map((r) => r.type);

    test('string and text find each other; list finds arrays; synonyms rank below direct matches', () => {
        expect(search('string')).toContain('widget/text');
        expect(search('text')).toContain('basic/string');
        expect(search('text').indexOf('basic/string')).toBeLessThan(5);
        expect(search('list')).toContain('basic/array');
        expect(search('float')[0]).toBe('basic/const');
        expect(search('float')).toContain('math/abs');
    });

    test('LiteGraph.Search.Synonyms off searches only the words typed', () => {
        LiteGraph.settings.set('LiteGraph.Search.Synonyms', false);
        expect(search('string')).not.toContain('widget/text');
    });

    test('registerSynonyms merges groups', () => {
        NodeSearch.registerSynonyms(['gizmo', 'string']);
        expect(NodeSearch.synonymsOf('gizmo')).toEqual(expect.arrayContaining(['string', 'text']));
        expect(search('gizmo')).toContain('basic/string');
    });

    test('every core node has a description and at least one tag', () => {
        const defs = catalog.map((type) => LiteGraph.getNodeDefinition(type));
        expect(catalog.filter((type, i) => !defs[i]?.description)).toEqual([]);
        expect(catalog.filter((type, i) => !(defs[i]?.tags ?? []).length)).toEqual([]);
    });
});
