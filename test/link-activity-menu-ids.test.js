import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { LLink } from '../src/llink.js';
import { RenderLink, LinkStyleRegistry } from '../src/linkrender.js';
import { MenuRegistry } from '../src/menus.js';

/** E1 activity link style and D2 menu item ids (M4 of the 2026-12-22 merged priorities). */

class Src { constructor() { this.addOutput('v', 'number'); } }
class Sink { constructor() { this.addInput('in', 'number'); } }

let dom;
let now = 10000;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    LiteGraph.registerNodeType('la/src', Src);
    LiteGraph.registerNodeType('la/sink', Sink);
});
beforeEach(() => {
    for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
    dom = new JSDOM('<main><div id="host"></div></main>');
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (t, k) => k in t ? t[k] : () => ({ width: 10 }), set: (t, k, v) => { t[k] = v; return true; } });
    now = 10000;
    jest.spyOn(LiteGraph, 'getTime').mockImplementation(() => now);
});
afterEach(() => {
    dom.window.close(); delete globalThis.window; delete globalThis.document;
    jest.restoreAllMocks();
    LiteGraph.settings.set('LiteGraph.Canvas.LinkStyles', ['labelled']);
    for (const id of ['LiteGraph.Canvas.LinkActivity', 'LiteGraph.Canvas.LinkActivity.Duration', 'LiteGraph.Canvas.LinkActivity.Color', 'LiteGraph.Canvas.LinkActivity.HoldTrue']) LiteGraph.settings.reset?.(id);
    LiteGraph.settings.set('LiteGraph.Canvas.LinkActivity', false);
});

function makeCanvas(graph = new LGraph()) {
    const element = document.createElement('canvas');
    element.width = 800; element.height = 600;
    document.getElementById('host').appendChild(element);
    return new LGraphCanvas(element, graph, { skip_render: true });
}

function linkedGraph() {
    const graph = new LGraph();
    const src = LiteGraph.createNode('la/src'); graph.add(src);
    const sink = LiteGraph.createNode('la/sink'); sink.pos = [300, 0]; graph.add(sink);
    src.connect(0, sink, 0);
    const link = Object.values(graph.links)[0];
    return { graph, src, sink, link };
}

const rl = (link) => new RenderLink({ a: [0, 0], b: [100, 0], link });
/** resolves the style for a link as one drawn frame would */
const frame = (canvas, link) => { canvas.frame += 1; return canvas.resolveLinkStyle(rl(link)); };

describe('activity link style (E1)', () => {
    test('is registered, defines its settings and joins the High quality level', () => {
        expect(LiteGraph.linkStyles.list()).toContain('activity');
        expect(LiteGraph.settings.get('LiteGraph.Canvas.LinkActivity')).toBe(false);
        expect(LiteGraph.settings.getDefinition('LiteGraph.Canvas.LinkActivity').tooltip).toBeTruthy();
        expect(LiteGraph.settings.get('LiteGraph.Canvas.LinkActivity.Duration')).toBe(500);
        expect(LiteGraph._qualityOptions.get('LiteGraph.Canvas.LinkActivity')).toEqual({ low: false, high: true });
    });

    test('off by default: no resolver call, and the legacy event pulse stays', () => {
        const { graph, link } = linkedGraph();
        const canvas = makeCanvas(graph);
        LiteGraph.settings.set('LiteGraph.Canvas.LinkStyles', []);
        const spy = jest.fn(LiteGraph.linkStyles.get('activity'));
        const dispose = LiteGraph.linkStyles.register('activity', spy);
        try {
            link._last_time = now;
            graph._last_trigger_time = now;
            expect(frame(canvas, link)).toBeNull();
            expect(spy).not.toHaveBeenCalled();
            expect(canvas._linkActivityOn()).toBe(false);
        } finally { dispose(); }
    });

    test('the setting lights a triggered link, then it fades after the duration', () => {
        const { graph, link } = linkedGraph();
        const canvas = makeCanvas(graph);
        LiteGraph.settings.set('LiteGraph.Canvas.LinkStyles', []);
        LiteGraph.settings.set('LiteGraph.Canvas.LinkActivity', true);
        link._last_time = now;
        graph._last_trigger_time = now;
        const style = frame(canvas, link);
        expect(style.color).toBe(LiteGraph.settings.get('LiteGraph.Canvas.LinkActivity.Color'));
        expect(style.width).toBeGreaterThan(canvas.connections_width);
        expect(canvas._link_activity_until).toBe(now + 500);
        now += 499;
        expect(frame(canvas, link)?.color).toBeDefined();
        now += 2;
        expect(frame(canvas, link)).toBeNull();
    });

    test('a data link pulses when its value changes, not on first sight or while unchanged', () => {
        const { graph, src, link } = linkedGraph();
        const canvas = makeCanvas(graph);
        canvas.link_styles = ['activity'];
        graph.last_update_time = now; // the graph is running
        src.setOutputData(0, 1);
        expect(frame(canvas, link)).toBeNull(); // first sight
        now += 100; graph.last_update_time = now;
        expect(frame(canvas, link)).toBeNull(); // unchanged
        src.setOutputData(0, 2);
        expect(frame(canvas, link)?.color).toBeDefined();
        now += 600; graph.last_update_time = now;
        expect(frame(canvas, link)).toBeNull();
    });

    test('a link carrying true stays lit while the graph runs (HoldTrue)', () => {
        const { graph, src, link } = linkedGraph();
        const canvas = makeCanvas(graph);
        canvas.link_styles = ['activity'];
        graph.last_update_time = now;
        src.setOutputData(0, true);
        now += 5000; graph.last_update_time = now;
        expect(frame(canvas, link)?.color).toBeDefined();
        LiteGraph.settings.set('LiteGraph.Canvas.LinkActivity.HoldTrue', false);
        expect(frame(canvas, link)).toBeNull();
    });

    test('a host clock on another time base still pulses (stamps are compared, not timed)', () => {
        const { graph, link } = linkedGraph();
        const canvas = makeCanvas(graph);
        canvas.link_styles = ['activity'];
        // the host runs steps on engine time (nunuStudio: LiteGraph.getTime = engineTime * 1000)
        graph.last_update_time = 16; graph._last_trigger_time = 0; link._last_time = 0;
        expect(frame(canvas, link)).toBeNull(); // first sight: 16 is not on the drawing clock
        now += 16; graph.last_update_time = 32;
        expect(frame(canvas, link)).toBeNull(); // stepping, nothing carried
        now += 16; graph.last_update_time = 48; graph._last_trigger_time = 48; link._last_time = 48;
        expect(frame(canvas, link)?.color).toBeDefined(); // the event stamp changed
        now += 499;
        expect(frame(canvas, link)?.color).toBeDefined();
        now += 2;
        expect(frame(canvas, link)).toBeNull();
    });

    test('stamps from a per-graph clock ahead of the drawing clock are compared, never timed', () => {
        const { graph, src, link } = linkedGraph();
        const canvas = makeCanvas(graph);
        canvas.link_styles = ['activity'];
        const host = 5e9; // a graph clock far ahead of the drawing clock
        graph.last_update_time = host; link._last_time = host - 10;
        expect(frame(canvas, link)).toBeNull(); // a future stamp is not "recent": not running yet
        now += 16; graph.last_update_time = host + 8; src.setOutputData(0, 1);
        expect(frame(canvas, link)).toBeNull(); // stepping: first sight of the value
        now += 16; graph.last_update_time = host + 16; src.setOutputData(0, 7);
        expect(frame(canvas, link)?.color).toBeDefined(); // value changed while stepping
        now += 600; graph.last_update_time = host + 616;
        expect(frame(canvas, link)).toBeNull(); // faded on the drawing clock
        link._last_time = host + 616; graph._last_trigger_time = host + 616;
        expect(frame(canvas, link)?.color).toBeDefined(); // a new event stamp
    });

    test('a stopped graph costs nothing per link: the resolver returns before reading the link', () => {
        const { graph, link } = linkedGraph();
        const canvas = makeCanvas(graph);
        canvas.link_styles = ['activity'];
        graph.last_update_time = now - 60000;
        const reads = jest.fn();
        const probe = new Proxy(link, { get: (t, k) => { reads(k); return t[k]; } });
        expect(frame(canvas, probe)).toBeNull();
        expect(reads).not.toHaveBeenCalledWith('data');
        expect(reads).not.toHaveBeenCalledWith('_last_time');
    });

    test('activity replaces the legacy white event pulse in drawConnections', () => {
        const { graph, link } = linkedGraph();
        const canvas = makeCanvas(graph);
        canvas.ds.computeVisibleArea(canvas.viewport);
        const spy = jest.spyOn(canvas, 'renderLinkPath');
        link._last_time = now;
        graph._last_trigger_time = now;
        canvas.drawConnections(canvas.ctx ?? canvas.canvas.getContext('2d'));
        expect(spy.mock.calls.some((call) => call[5] === 'white')).toBe(true);
        spy.mockClear();
        LiteGraph.settings.set('LiteGraph.Canvas.LinkActivity', true);
        canvas.frame += 1;
        canvas.drawConnections(canvas.ctx ?? canvas.canvas.getContext('2d'));
        expect(spy.mock.calls.some((call) => call[5] === 'white')).toBe(false);
        expect(spy).toHaveBeenCalled();
    });

    test('LLink.last_time is the public, read-only view of the trigger time', () => {
        const link = new LLink(1, 'number', 1, 0, 2, 0);
        expect(link.last_time).toBe(0);
        link._last_time = 42;
        expect(link.last_time).toBe(42);
        expect(link.serialize()).toHaveLength(6);
    });

    test('defineSettings is idempotent', () => {
        expect(() => LinkStyleRegistry.defineSettings(LiteGraph)).not.toThrow();
    });
});

describe('menu item ids (D2)', () => {
    const ids = (options) => options.filter(Boolean).map((item) => item.id);

    test('built-in canvas and node items carry stable ids; labels are unchanged', () => {
        const { graph, src } = linkedGraph();
        const canvas = makeCanvas(graph);
        const canvasMenu = canvas.getCanvasMenuOptions();
        expect(ids(canvasMenu)).toEqual(expect.arrayContaining(['canvas.add-node', 'canvas.search', 'canvas.add-group', 'canvas.insert-subgraph', 'canvas.shortcuts']));
        expect(canvasMenu.find((item) => item?.id === 'canvas.add-node').content).toBe('Add Node');
        const nodeMenu = canvas.getNodeMenuOptions(src);
        expect(ids(nodeMenu)).toEqual(expect.arrayContaining(['node.rename', 'node.details', 'node.collapse', 'node.properties', 'node.mode', 'node.live', 'node.slots', 'node.appearance', 'node.clone', 'node.to-subgraph', 'node.remove']));
        const appearance = nodeMenu.find((item) => item?.id === 'node.appearance').submenu.options;
        expect(ids(appearance)).toEqual(expect.arrayContaining(['node.pin', 'node.colors', 'node.shapes', 'node.tooltip', 'node.resize']));
        for (const menu of [canvasMenu, nodeMenu]) {
            const all = ids(menu).filter(Boolean);
            expect(new Set(all).size).toBe(all.length);
        }
    });

    test('a command item takes the command id unless it gives its own', () => {
        const registry = new MenuRegistry(LiteGraph.commands);
        registry.register('canvas', () => [{ command: 'litegraph.canvas.shortcuts' }, { command: 'litegraph.canvas.shortcuts', id: 'mine' }, { id: 'plain', content: 'Plain' }]);
        expect(ids(registry.collect('canvas', LiteGraph.commands.contextFor(makeCanvas())))).toEqual(['litegraph.canvas.shortcuts', 'mine', 'plain']);
    });

    test('menus.hide removes items by id, globally or for one canvas, and its disposer restores them', () => {
        const { graph, src } = linkedGraph();
        const canvas = makeCanvas(graph);
        const other = makeCanvas(new LGraph());
        const undo = LiteGraph.menus.hide(['canvas.search', 'canvas.insert-subgraph'], { canvas });
        try {
            expect(ids(canvas.getCanvasMenuOptions())).not.toContain('canvas.search');
            expect(ids(canvas.getCanvasMenuOptions())).not.toContain('canvas.insert-subgraph');
            expect(ids(other.getCanvasMenuOptions())).toContain('canvas.search');
        } finally { undo(); }
        expect(ids(canvas.getCanvasMenuOptions())).toContain('canvas.search');

        const undoGlobal = LiteGraph.menus.hide('node.pin');
        try {
            const appearance = canvas.getNodeMenuOptions(src).find((item) => item?.id === 'node.appearance').submenu.options;
            expect(ids(appearance)).not.toContain('node.pin');
            expect(LiteGraph.menus.isHidden('node.pin')).toBe(true);
        } finally { undoGlobal(); }
        expect(LiteGraph.menus.isHidden('node.pin')).toBe(false);
    });

    test('hiding collapses the separators it leaves behind', () => {
        const registry = new MenuRegistry(LiteGraph.commands);
        const undo = registry.hide(['b']);
        const options = [{ id: 'a' }, null, { id: 'b' }, null, { id: 'c' }];
        registry.contribute('canvas', {}, options);
        expect(options).toEqual([{ id: 'a' }, null, { id: 'c' }]);
        undo();
    });

    test('ContextMenu exposes the id as data-menu-id', () => {
        const menu = LiteGraph.ContextMenu([{ id: 'x.one', content: 'One' }, null], {});
        expect(menu.root.querySelector('[data-menu-id="x.one"]')).not.toBeNull();
        menu.close();
    });
});
