import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import '../src/extensions/link_tools.js';
import '../src/extensions/reroutes.js';

let dom, graph, source, target, link, canvas, other;
const tools = 'litegraph.link_tools';
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Step { constructor() { this.addInput('in', 'number'); this.addOutput('out', 'number'); } }
    LiteGraph.registerNodeType('lt/step', Step);
});
function add(x, y) {
    const n = LiteGraph.createNode('lt/step');
    n.pos = [x, y];
    graph.add(n);
    return n;
}
beforeEach(() => {
    dom = new JSDOM('<main><canvas></canvas><canvas></canvas></main>');
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({ fillText: jest.fn() }, {
        get: (t, key) => key in t ? t[key] : () => ({ width: 40 }),
    });
    graph = new LGraph();
    [canvas, other] = [...document.querySelectorAll('canvas')].map(el => new LGraphCanvas(el, graph, { skip_render: true }));
    source = add(10, 100);
    target = add(500, 100);
    link = source.connect(0, target, 0);
});
afterEach(() => {
    LiteGraph.extensions.setEnabled(tools, true);
    canvas.dispose();
    other.dispose();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    jest.restoreAllMocks();
});
const menu = name => canvas.getLinkMenuOptions(link).find(o => o?.content === name);
const reveal = () => LiteGraph.commands.execute('litegraph.links.reveal', LiteGraph.commands.contextFor(canvas));

test('names, undo, read-only and stale dialogs', () => {
    const enabled = LiteGraph.actionHistory_enabled;
    LiteGraph.actionHistory_enabled = true;
    try {
        graph.onGraphChanged({ action: 'baseline' });
        menu('Name link…').callback();
        const dialog = canvas.prompt_box;
        dialog.querySelector('input').value = 'gain';
        dialog.querySelector('button').click();
        expect(canvas.resolveLinkStyle({ link }).label).toBe('gain');
        const before = graph.history.actionHistoryPtr;
        menu('Hide link').callback();
        expect(graph.history.actionHistoryPtr).toBe(before + 1);
        graph.actionHistoryBack();
        link = graph.links[link.id];
        expect(link.label).toBe('gain');
        expect(link.hidden).toBeUndefined();
        const stale = menu('Hide link');
        canvas.read_only = true;
        expect(menu('Hide link')).toBeUndefined();
        stale.callback();
        expect(link.hidden).toBeUndefined();
        canvas.read_only = false;
        menu('Rename link…').callback();
        LiteGraph.extensions.setEnabled(tools, false);
        expect(canvas.prompt_box).toBeNull();
        stale.callback();
        expect(link.hidden).toBeUndefined();
    } finally { LiteGraph.actionHistory_enabled = enabled; }
});

test('view-local reveal, toggle and disposal preserve saved intent and the other extension', () => {
    menu('Hide link').callback();
    const before = graph.revision;
    expect(canvas.resolveLinkStyle({ link }).visible).toBe(false);
    expect(reveal().result).toBe(true);
    expect(canvas.resolveLinkStyle({ link })?.visible).not.toBe(false);
    expect(other.resolveLinkStyle({ link }).visible).toBe(false);
    LiteGraph.extensions.setEnabled(tools, false);
    expect(other.resolveLinkStyle({ link })?.visible).not.toBe(false);
    expect(reveal().executed).toBe(false);
    expect(menu('Show link')).toBeUndefined();
    expect(LiteGraph.extensions.isEnabled('litegraph.reroutes')).toBe(true);
    LiteGraph.extensions.setEnabled(tools, true);
    expect(canvas.resolveLinkStyle({ link }).visible).toBe(false);
    expect(graph.revision).toBe(before);
    menu('Show link').callback();
    expect(graph.serialize().extra.linkPresentation).toBeUndefined();
});

test('badge opens the original link, fan-out stacks and paste remaps by identity', () => {
    graph.setLinkPresentation(link, { hidden: true, label: 'gain' });
    canvas.visible_area.set([-1000, -1000, 4000, 4000]);
    const ctx = canvas.canvas.getContext('2d');
    canvas.drawConnections(ctx);
    expect(canvas.visible_links).not.toContain(link);
    const [text, x, y] = ctx.fillText.mock.calls.find(call => call[0] === 'gain');
    expect(text).toBe('gain');
    const show = jest.spyOn(canvas, 'showLinkMenu').mockImplementation(() => {});
    expect(canvas._runPressHandlers({kind: 'overlay', pos: [x,y]}, {}, false)).toBe(true);
    canvas.pointer.onClick();
    expect(show).toHaveBeenCalledWith(link, {});
    graph.setLinkPresentation(source.connect(0, add(500, 300), 0), { hidden: true, label: 'gain' });
    canvas.drawConnections(ctx);
    expect(ctx.fillText.mock.calls.some(call => call[0] === 'gain · 2 links')).toBe(true);
    canvas.selectNodes([source, target]);
    canvas.insertFragment(canvas.serializeSelection(), [50, 500]);
    expect(Object.values(graph.links).filter(l => l.hidden && l.label === 'gain')).toHaveLength(3);
});

test('a shared handle stays interactive until its last branch hides, reveal respects type filters', () => {
    canvas.visible_area.set([-1000, -1000, 4000, 4000]);
    const ctx = canvas.canvas.getContext('2d');
    const route = graph.addReroute([350, 240], link);
    const sibling = source.connect(0, add(500, 300), 0);
    sibling.parentId = route.id;
    canvas.link_styles = ['hidden'];
    graph.setLinkPresentation(link, { hidden: true });
    canvas.drawConnections(ctx);
    expect(canvas.hitTest(...route.pos).kind).toBe('reroute');
    graph.setLinkPresentation(sibling, { hidden: true });
    canvas.drawConnections(ctx);
    expect(canvas.hitTest(...route.pos).kind).not.toBe('reroute');
    reveal();
    canvas.drawConnections(ctx);
    expect(canvas.hitTest(...route.pos).kind).toBe('reroute');
    const key = 'LiteGraph.Canvas.HiddenLinkTypes';
    const original = LiteGraph.settings.get(key);
    try {
        LiteGraph.settings.set(key, ['number']);
        canvas.frame++;
        expect(canvas.resolveLinkStyle({ link, type: 'number' }).visible).toBe(false);
    } finally { LiteGraph.settings.set(key, original); }
});
