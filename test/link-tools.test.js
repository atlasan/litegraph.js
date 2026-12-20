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

function socketMenu(node, side, index = 0) {
    const slot = { slot: index, [side]: node[side + 's'][index] };
    return LiteGraph.menus.collect('slot', LiteGraph.commands.contextFor(canvas, { node, slot }));
}
function nameOutput(node, text) {
    socketMenu(node, 'output').find(o => o.content.includes('output') && !o.submenu).callback();
    canvas.prompt_box.querySelector('input').value = text;
    canvas.prompt_box.querySelector('button').click();
}
const choices = (node, side = 'input') => socketMenu(node, side).find(o => o.submenu)?.submenu.options ?? [];
const action = name => LiteGraph.commands.execute('litegraph.links.' + name, LiteGraph.commands.contextFor(canvas));

test('duplicate output names bind by identity, survive rename, clipboard and reload', () => {
    const second = add(10, 300), sink = add(500, 300);
    nameOutput(source, 'gain');
    nameOutput(second, 'gain');
    const options = choices(sink);
    expect(options).toHaveLength(2);
    expect(options[0].content).not.toBe(options[1].content);
    options.find(o => o.content.includes('#' + second.id + ' ')).callback();
    const bound = graph.links[sink.inputs[0].link];
    expect(bound).toMatchObject({ origin_id: second.id, hidden: true });
    nameOutput(second, 'volume');
    expect(graph.links[sink.inputs[0].link]).toBe(bound);
    reveal();
    expect(canvas.resolveLinkStyle({ link: bound }).label).toBe('volume');
    canvas.selectNodes([second, sink]);
    canvas.insertFragment(canvas.serializeSelection(), [10, 600]);
    const pasted = Object.values(graph.links).find(l => l.hidden && l !== bound);
    expect(pasted.origin_id).not.toBe(second.id);
    expect(graph.getNodeById(pasted.origin_id).outputs[0].linkName).toBe('volume');
    const saved = new LGraph(JSON.parse(JSON.stringify(graph.serialize())));
    expect(saved.getNodeById(second.id).outputs[0].linkName).toBe('volume');
    expect(saved.links[bound.id]).toMatchObject({ origin_id: second.id, target_id: sink.id });
    nameOutput(second, '');
    expect(second.outputs[0].linkName).toBeUndefined();
    expect(graph.links[bound.id]).toBe(bound);
});

test('one rebind preserves route, explicit caption and visibility, refuses incompatible and stale choices', () => {
    const next = add(10, 300), wrong = add(10, 500);
    wrong.outputs[0].type = 'string';
    nameOutput(next, '<gain>');
    nameOutput(wrong, 'bad');
    graph.setLinkPresentation(link, { hidden: true, label: 'custom' });
    const route = graph.addReroute([350, 240], link);
    expect(choices(target)).toHaveLength(1);
    expect(choices(target)[0].content).not.toContain('<gain>');
    const stale = choices(target)[0];
    nameOutput(next, 'volume');
    stale.callback();
    expect(graph.links[link.id]).toBe(link);
    target.addInput('other', 'number');
    const notice = jest.spyOn(canvas, 'showExecutionNotice').mockImplementation(() => {});
    target.onBeforeConnectInput = () => 1;
    choices(target)[0].callback();
    expect(graph.links[link.id]).toBe(link);
    expect(target.inputs[1].link).toBeNull();
    expect(notice).toHaveBeenCalled();
    delete target.onBeforeConnectInput;
    menu('Rebind to named output…').submenu.options[0].callback();
    expect(graph.links[target.inputs[0].link]).toMatchObject({
        origin_id: next.id, label: 'custom', hidden: true, parentId: route.id,
    });
    expect(graph.floating_links.size).toBe(0);
});

test('moving an output name carries every destination in one undo step', () => {
    const enabled = LiteGraph.actionHistory_enabled;
    LiteGraph.actionHistory_enabled = true;
    try {
        const second = add(500, 300), next = add(10, 300);
        source.connect(0, second, 0).hidden = true;
        nameOutput(source, 'gain');
        const before = graph.history.actionHistoryPtr;
        choices(next, 'output')[0].callback();
        expect(graph.history.actionHistoryPtr).toBe(before + 1);
        expect(next.outputs[0].linkName).toBe('gain');
        expect(source.outputs[0].linkName).toBeUndefined();
        expect(Object.values(graph.links).map(l => l.origin_id)).toEqual([next.id, next.id]);
        graph.actionHistoryBack();
        expect(graph.getNodeById(source.id).outputs[0].linkName).toBe('gain');
        expect(Object.values(graph.links).map(l => l.origin_id)).toEqual([source.id, source.id]);
    } finally { LiteGraph.actionHistory_enabled = enabled; }
});

test('a late veto rolls back the entire name transfer', () => {
    const second = add(500, 300), next = add(10, 300);
    source.connect(0, second, 0);
    nameOutput(source, 'gain');
    jest.spyOn(canvas, 'showExecutionNotice').mockImplementation(() => {});
    second.onConnectInput = () => false;
    const before = JSON.parse(JSON.stringify(graph.serialize()));
    choices(next, 'output')[0].callback();
    expect(graph.getNodeById(source.id).outputs[0].linkName).toBe('gain');
    expect(graph.getNodeById(next.id).outputs[0].linkName).toBeUndefined();
    expect(graph.serialize().links).toEqual(before.links);
});

function box(from, to, extra = {}) {
    const event = ([clientX, clientY]) => ({ clientX, clientY, which: 1, button: 0, buttons: 1,
        isPrimary: true, pointerId: 1, ctrlKey: true, altKey: true, preventDefault() {}, stopPropagation() {},
        stopImmediatePropagation() {}, ...extra });
    canvas.processMouseDown(event(from));
    canvas.processMouseMove(event(to));
    canvas.processMouseUp({ ...event(to), buttons: 0 });
}
function drawWires() {
    canvas.visible_area.set([-1000, -1000, 4000, 4000]);
    canvas.computeVisibleNodes();
    canvas.visible_links.length = 0;
    canvas._wireHits.length = 0;
    canvas.drawConnections(canvas.canvas.getContext('2d'));
}

test('reverse marquee crosses several segments once, excludes hidden links, and bulk deletion undoes once', () => {
    const enabled = LiteGraph.actionHistory_enabled;
    LiteGraph.actionHistory_enabled = true;
    try {
        const branch = source.connect(0, add(500, 350), 0);
        const hidden = source.connect(0, add(500, 250), 0);
        graph.setLinkPresentation(hidden, { hidden: true });
        graph.addReroute([320, 220], link);
        graph.onGraphChanged({ action: 'baseline' });
        drawWires();
        box([440, 425], [210, 65]);
        expect(new Set(canvas.selectedItems)).toEqual(new Set([link, branch]));
        expect(canvas.resolveLinkStyle({ link }).width).toBe(5);
        expect(other.isItemSelected(link)).toBe(false);
        expect(action('hide').result).toBe(2);
        expect(action('show').result).toBe(2);
        const before = graph.history.actionHistoryPtr;
        canvas.deleteSelected();
        expect(Object.values(graph.links)).toEqual([hidden]);
        expect(graph.history.actionHistoryPtr).toBe(before + 1);
        graph.actionHistoryBack();
        expect(Object.keys(graph.links)).toHaveLength(3);
        expect(graph.links[link.id].parentId).toBeDefined();
    } finally { LiteGraph.actionHistory_enabled = enabled; }
});

test('Ctrl-click toggles a wire, disabling releases selection, menus, gestures and pending actions', () => {
    nameOutput(source, 'gain');
    const sink = add(500, 300);
    const stale = choices(sink)[0];
    drawWires();
    const mid = Array.from(link._pos);
    box(mid, mid, { altKey: false });
    expect(canvas.selectedItems).toEqual([link]);
    box(mid, mid, { altKey: false });
    expect(canvas.selectedItems).toEqual([]);
    menu('Select link').callback();
    LiteGraph.extensions.setEnabled(tools, false);
    expect(canvas.selectedItems).toEqual([]);
    expect(socketMenu(source, 'output')).toEqual([]);
    expect(action('delete').executed).toBe(false);
    stale.callback();
    expect(sink.inputs[0].link).toBeNull();
    box([200, 80], [430, 200]);
    expect(canvas.isItemSelected(link)).toBe(false);
    LiteGraph.extensions.setEnabled(tools, true);
    expect(choices(sink)).toHaveLength(1);
});

test('wire intersection ignores empty corners and bulk commands leave selected nodes alone', () => {
    const branch = source.connect(0, add(500, 300), 0);
    const router = { polyline: () => [[200, 200], [400, 400]] };
    canvas._wireHits.push({ link, router }, { link: branch, router });
    expect(canvas.linksInRectangle([205, 370, 20, 20])).toEqual([]);
    expect(canvas.linksInRectangle([280, 290, 40, 10])).toEqual([link, branch]);
    canvas.selectItem(source);
    canvas.selectItem(link, true);
    canvas.selectItem(branch, true);
    const items = canvas.getCanvasMenuOptions();
    const picker = items.find(o => o?.content === 'Selected links (2)');
    expect(picker.submenu.options[0].submenu.options.some(o => o?.content.startsWith('Go to target'))).toBe(true);
    canvas.read_only = true;
    expect(action('delete').executed).toBe(false);
    canvas.read_only = false;
    expect(action('delete').result).toBe(2);
    expect(canvas.selectedItems).toEqual([source]);
    expect(graph.getNodeById(source.id)).toBe(source);
});

test('wire selection works independently of Reroute editing and clears when the graph changes', () => {
    LiteGraph.extensions.setEnabled('litegraph.reroutes', false);
    try {
        drawWires();
        box([220, 75], [430, 175]);
        expect(canvas.selectedItems).toEqual([link]);
        expect(canvas.groupSelected()).toBeNull();
        const before = graph.revision;
        canvas.moveSelected(5, 5);
        expect(graph.revision).toBe(before);
        canvas.setGraph(new LGraph());
        expect(canvas.selectedItems).toEqual([]);
    } finally { LiteGraph.extensions.setEnabled('litegraph.reroutes', true); }
});
