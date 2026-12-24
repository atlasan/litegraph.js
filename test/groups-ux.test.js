import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { LGraphGroup } from '../src/lgraphgroup.js';
import { KeybindingRegistry } from '../src/keybindings.js';

// Group UX: title band / body / toggle hit-testing, body drag rules, space panning, title size by zoom.

let dom;
let calls;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Box { constructor() { this.addOutput('out', 'number'); } }
    LiteGraph.registerNodeType('gux/box', Box);
});
beforeEach(() => {
    dom = new JSDOM('<main></main>');
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    calls = [];
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
        get: (target, k) => k in target ? target[k] : (k === 'start' || k === 'finish' ? undefined : (...args) => { calls.push([k, ...args]); return { width: 0 }; }),
        set: (target, k, v) => { target[k] = v; return true; },
    });
    for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
});
const SETTINGS = ['BodyDrag', 'TitleScale', 'TitleMinPx', 'TitleMaxPx', 'HeaderToggle', 'TitleOverflow', 'TitleTooltip'];
afterEach(() => {
    for (const name of SETTINGS) LiteGraph.settings.reset?.('LiteGraph.Group.' + name);
    dom.window.close(); delete globalThis.window; delete globalThis.document; jest.restoreAllMocks();
});
const setGroup = (name, value) => LiteGraph.settings.set('LiteGraph.Group.' + name, value);

function setup() {
    const graph = new LGraph();
    const el = document.createElement('canvas');
    el.width = 1000; el.height = 800;
    document.querySelector('main').appendChild(el);
    const canvas = new LGraphCanvas(el, graph, { skip_render: true });
    const node = LiteGraph.createNode('gux/box'); node.pos = [120, 120]; node.size = [100, 40]; graph.add(node);
    const group = new LGraphGroup('Group title'); group.pos = [80, 40]; group.size = [400, 300]; graph.add(group);
    canvas.visible_nodes = graph._nodes.slice();
    return { graph, canvas, node, group };
}

function ev(x, y, extra = {}) {
    return { clientX: x, clientY: y, which: 1, button: 0, buttons: 1, isPrimary: true, pointerId: 1,
        shiftKey: false, ctrlKey: false, altKey: false, metaKey: false,
        preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...extra };
}
function drag(canvas, points, extra = {}) {
    canvas.pointer.lastClick = null;
    const [first, ...rest] = points;
    canvas.processMouseDown(ev(first[0], first[1], extra));
    for (const [x, y] of rest) canvas.processMouseMove(ev(x, y, extra));
    const last = points[points.length - 1];
    canvas.processMouseUp(ev(last[0], last[1], { ...extra, buttons: 0 }));
}
function key(canvas, type) {
    canvas.processKey({ type, key: ' ', code: 'Space', keyCode: 32, target: canvas.canvas,
        ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false,
        preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
}

describe('hit-testing', () => {
    test('title band, body and toggle', () => {
        const { canvas, group } = setup();
        expect(canvas.isOverGroupTitle(group, 100, 50)).toBe(true);
        expect(canvas.isOverGroupTitle(group, 100, 40 + 24 * 1.4 + 1)).toBe(false);
        expect(canvas.isOverGroupTitle(group, 100, 200)).toBe(false);
        const [x, y, w, h] = canvas.getGroupToggleRect(group);
        expect([w, h]).toEqual([10, 10]); // node-pin size at scale 1
        expect(x + w).toBeLessThan(group.pos[0] + group.size[0]);
        expect(y).toBeGreaterThan(group.pos[1]);
        expect(y + h).toBeLessThan(group.pos[1] + canvas.getGroupTitleHeight(group));
    });

    test('the toggle is capped on screen and hidden when tiny', () => {
        const { canvas, group } = setup();
        canvas.ds.scale = 3;
        expect(canvas.getGroupToggleRect(group)[2] * 3).toBeCloseTo(14);
        canvas.ds.scale = 0.7;
        expect(canvas.getGroupToggleRect(group)[2] * 0.7).toBeCloseTo(7);
        canvas.ds.scale = 0.5;
        expect(canvas.getGroupToggleRect(group)).toBeNull();
        canvas.ds.scale = 1;
        setGroup('HeaderToggle', false);
        expect(canvas.getGroupToggleRect(group)).toBeNull();
    });

    test('the title is clipped left of the toggle', () => {
        const { canvas, group } = setup();
        canvas.visible_area = new Float32Array([-1e4, -1e4, 2e4, 2e4]);
        calls.length = 0;
        canvas.drawGroups(canvas.canvas, canvas.ctx);
        const toggle = canvas.getGroupToggleRect(group);
        const clip = calls.find(([k, x, y, w]) => k === 'rect' && x === group.pos[0] && y === group.pos[1] && w < group.size[0]);
        expect(clip).toBeTruthy();
        expect(clip[1] + clip[3]).toBeLessThan(toggle[0]);
    });
});

describe('drag rules', () => {
    test('the body pans the view by default', () => {
        const { canvas, group, node } = setup();
        drag(canvas, [[300, 250], [320, 260], [340, 270]]);
        expect(Array.from(group.pos)).toEqual([80, 40]);
        expect(Array.from(node.pos)).toEqual([120, 120]);
        expect(Array.from(canvas.ds.offset)).toEqual([40, 20]);
    });

    test('the title bar moves the group with its nodes', () => {
        const { canvas, group, node } = setup();
        drag(canvas, [[150, 50], [170, 60], [190, 70]]);
        expect(Array.from(group.pos)).toEqual([120, 60]);
        expect(Array.from(node.pos)).toEqual([160, 140]);
        expect(Array.from(canvas.ds.offset)).toEqual([0, 0]);
    });

    test('Alt on the body moves the group', () => {
        const { canvas, group, node } = setup();
        drag(canvas, [[300, 250], [320, 260], [340, 270]], { altKey: true });
        expect(Array.from(group.pos)).toEqual([120, 60]);
        expect(Array.from(node.pos)).toEqual([160, 140]);
    });

    test('BodyDrag "move" restores the legacy body drag', () => {
        const { canvas, group } = setup();
        setGroup('BodyDrag', 'move');
        drag(canvas, [[300, 250], [320, 260], [340, 270]]);
        expect(Array.from(group.pos)).toEqual([120, 60]);
        expect(Array.from(canvas.ds.offset)).toEqual([0, 0]);
    });

    test('Ctrl on the title moves the group alone; Ctrl on the body box-selects', () => {
        const { canvas, group, node } = setup();
        drag(canvas, [[150, 50], [170, 60], [190, 70]], { ctrlKey: true });
        expect(Array.from(group.pos)).toEqual([120, 60]);
        expect(Array.from(node.pos)).toEqual([120, 120]);
        drag(canvas, [[100, 100], [200, 150], [260, 200]], { ctrlKey: true });
        expect(Array.from(group.pos)).toEqual([120, 60]);
        expect(canvas.selectedItems).toContain(node);
    });

    test('the resize corner still resizes from the body', () => {
        const { canvas, group } = setup();
        drag(canvas, [[478, 338], [500, 360], [520, 380]]);
        expect(Array.from(group.size)).toEqual([440, 340]);
    });
});

describe('space panning', () => {
    test('the space key combo survives normalize', () => {
        expect(KeybindingRegistry.fromEvent({ key: ' ' })).toBe('space');
        expect(KeybindingRegistry.normalize(' ')).toBe(' ');
        expect(KeybindingRegistry.normalize('ctrl+space')).toBe('ctrl+ ');
    });

    test('space held: moving pans, a press pans even on a group title, release stops', () => {
        const { canvas, group } = setup();
        canvas.processMouseMove(ev(10, 10, { buttons: 0 })); // the pointer is somewhere
        key(canvas, 'keydown');
        expect(canvas.dragging_canvas).toBe(true);
        canvas.processMouseMove(ev(30, 20, { buttons: 0 }));
        expect(Array.from(canvas.ds.offset)).toEqual([20, 10]);
        drag(canvas, [[150, 50], [170, 60], [190, 70]]);
        expect(Array.from(group.pos)).toEqual([80, 40]);
        expect(Array.from(canvas.ds.offset)).toEqual([60, 30]);
        expect(canvas.dragging_canvas).toBe(true); // still held
        key(canvas, 'keyup');
        expect(canvas.dragging_canvas).toBe(false);
        canvas.processMouseMove(ev(60, 60, { buttons: 0 }));
        expect(Array.from(canvas.ds.offset)).toEqual([60, 30]);
    });

    test('losing focus ends space panning', () => {
        const { canvas } = setup();
        canvas.canvas.style.cursor = 'crosshair';
        key(canvas, 'keydown');
        expect(canvas.canvas.style.cursor).toBe('grab');
        canvas.canvas.dispatchEvent(new dom.window.FocusEvent('blur'));
        expect(canvas.dragging_canvas).toBe(false);
        expect(canvas.canvas.style.cursor).toBe('crosshair');
    });

    test('Space without legacy keyCode respects disabled panning and window blur', () => {
        const { canvas } = setup();
        const press = () => canvas.canvas.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'Space', key: ' ' }));
        canvas.allow_dragcanvas = false;
        press();
        expect(canvas.dragging_canvas).toBe(false);
        canvas.allow_dragcanvas = true;
        press();
        press();
        expect(canvas.dragging_canvas).toBe(true);
        window.dispatchEvent(new window.FocusEvent('blur'));
        expect(canvas.dragging_canvas).toBe(false);
        expect(canvas.canvas.style.cursor).toBe('');
    });
});

describe('title size by zoom', () => {
    test.each([[0.25, 48], [0.5, 24], [1, 24], [2, 24], [4, 12]])('scale %p: %p graph units (12..48 px)', (scale, size) => {
        const { canvas, group } = setup();
        canvas.ds.scale = scale;
        expect(canvas.getGroupTitleFontSize(group)).toBeCloseTo(size);
    });

    test('limits and the legacy setting', () => {
        const { canvas, group } = setup();
        canvas.ds.scale = 0.25;
        setGroup('TitleMinPx', 8);
        expect(canvas.getGroupTitleFontSize(group)).toBeCloseTo(32);
        setGroup('TitleScale', false);
        expect(canvas.getGroupTitleFontSize(group)).toBe(24);
        canvas.ds.scale = 4;
        expect(canvas.getGroupTitleFontSize(group)).toBe(24);
    });

    test('the title band follows the drawn size', () => {
        const { canvas, group } = setup();
        canvas.ds.scale = 0.25;
        expect(canvas.isOverGroupTitle(group, 100, 40 + 60)).toBe(true); // 48 * 1.4 = 67
        canvas.ds.scale = 1;
        expect(canvas.isOverGroupTitle(group, 100, 40 + 60)).toBe(false);
    });
});

test('group title overflow is opt-in and hovering restores the host canvas title on exit', () => {
    const { canvas, group } = setup();
    group.title = 'Long group title '.repeat(12);
    canvas.canvas.title = 'Host canvas';
    canvas.processMouseMove(ev(120, 48, { buttons: 0 }));
    expect(canvas.canvas.title).toBe(group.title);
    canvas.processMouseMove(ev(120, 90, { buttons: 0 }));
    expect(canvas.canvas.title).toBe('Host canvas');
    setGroup('TitleTooltip', false);
    canvas.processMouseMove(ev(120, 48, { buttons: 0 }));
    expect(canvas.canvas.title).toBe('Host canvas');

    canvas.visible_area.set([0, 0, 1000, 800]);
    calls.length = 0;
    canvas.drawGroups(canvas.canvas, canvas.ctx);
    expect(calls.some(([name]) => name === 'clip')).toBe(true);
    setGroup('TitleOverflow', true);
    calls.length = 0;
    canvas.drawGroups(canvas.canvas, canvas.ctx);
    expect(calls.some(([name]) => name === 'clip')).toBe(false);
    expect(calls.some(([name, text]) => name === 'fillText' && text === group.title)).toBe(true);
});

test.each([0.25, 1, 2])('node hover cards cancel canvas zoom at scale %p', (scale) => {
    const { canvas, node } = setup();
    node.tooltip = 'Hover help';
    canvas.ds.scale = scale;
    canvas.visible_area.set([0, 0, 1000 / scale, 800 / scale]);
    canvas.drawNodeTooltip(canvas.ctx, node);
    expect(calls).toContainEqual(['scale', 1 / scale, 1 / scale]);
    expect(calls.some(([name, text]) => name === 'fillText' && text === 'Hover help')).toBe(true);
});

test('widget tooltips fit the viewport and get shorter for short values', () => {
    const { canvas, node } = setup();
    canvas.ctx.measureText = text => ({ width: text.length * 7 });
    canvas.ds.scale = 0.5;
    canvas.visible_area.set([100, 200, 520, 400]);
    canvas.graph_mouse = [615, 595];
    const widget = canvas.over_widget = node.addWidget('text', 'Path', 'start/' + 'a'.repeat(5000) + '/file.json');
    const render = () => {
        calls.length = 0;
        canvas.drawNodeTooltip(canvas.ctx, node);
        const [, x, y, w, h] = calls.find(([name]) => name === 'roundRect');
        expect(x).toBeGreaterThanOrEqual(58);
        expect(y).toBeGreaterThanOrEqual(108);
        expect(x + w).toBeLessThanOrEqual(302);
        expect(y + h).toBeLessThanOrEqual(292);
        const text = calls.filter(([name]) => name === 'fillText').map(([, line]) => line);
        return { w, h, text };
    };
    // widgets use the canvas tooltip (style presets, max width); a long value wraps and is cut at nine lines
    const long = render();
    expect(long.text.slice(0, 2).join(' ')).toMatch(/^Path · "?start\//);
    expect(long.text.length).toBeLessThanOrEqual(9);
    widget.value = '';
    canvas.graph_mouse = [105, 205];
    const short = render();
    expect(short.text.join(' ')).toContain('Path');
    expect(short.h).toBeLessThan(long.h);
});

test('hover previews distinguish typed values and never evaluate object getters', () => {
    const { canvas, node } = setup();
    canvas.visible_area.set([0, 0, 800, 600]);
    const value = { count: 0, enabled: false, get expensive() { throw new Error('getter called'); } };
    value.self = value;
    canvas.drawLinkTooltip(canvas.ctx, { _pos: [300, 240], data: value, type: '*' });
    expect(calls.filter(([op]) => op === 'fillText').map(([, text]) => text)).toEqual(
        expect.arrayContaining(['object', 'count: 0', 'enabled: false', 'expensive: …', 'self: {…}']));
    canvas.over_widget = node.addWidget('toggle', 'Muted', false);
    canvas.drawNodeTooltip(canvas.ctx, node);
    expect(calls.some(([op, text]) => op === 'fillText' && /(^|· )false( ·|$)/.test(text))).toBe(true);
});

test('group moves snap with members, allow gradual release and clear alignment guides', () => {
    const { graph, canvas, node, group } = setup();
    const other = new LGraphGroup('Target'); other.pos = [180, 500]; other.size = [400, 200]; graph.add(other);
    canvas.processMouseDown(ev(150, 50));
    canvas.processMouseMove(ev(248, 75));
    expect(Array.from(group.pos)).toEqual([180, 65]);
    expect(Array.from(node.pos)).toEqual([220, 145]);
    expect(canvas._guides.guides[0].value).toBe(180);
    for (let x = 249; x <= 257; x++) canvas.processMouseMove(ev(x, 75));
    expect(group.pos[0]).toBe(187);
    canvas.processMouseUp(ev(257, 75, { buttons: 0 }));
    expect(canvas._guides).toBeNull();
    drag(canvas, [[257, 75], [248, 105]], { shiftKey: true });
    expect(group.pos[0]).toBe(178);
});

test('group resizing and node moves align with stationary bounds', () => {
    const { graph, canvas, group, node } = setup();
    const other = new LGraphGroup('Target'); other.pos = [200, 500]; other.size = [350, 200]; graph.add(other);
    drag(canvas, [[478, 338], [552, 370]]);
    expect(group.size[0]).toBe(470);
    drag(canvas, [[140, 130], [218, 180]]);
    expect(node.pos[0]).toBe(200);
});

test('Jump filters text annotations, selects a group by keyboard and leaves the graph untouched', () => {
    const { graph, canvas, group, node } = setup();
    node.type = 'extra/sticker';
    node.properties = { text: 'My landmark' };
    graph.markSaved();
    canvas.showJumpMenu();
    const search = document.querySelector('.lg-jump input');
    search.value = 'landmark'; search.oninput();
    expect(document.querySelectorAll('.lg-jump button')).toHaveLength(1);
    search.value = 'group title'; search.oninput();
    search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter' }));
    expect(canvas.selectedItems).toContain(group);
    expect(document.querySelector('.lg-jump')).toBeNull();
    expect(canvas.ds.offset[0]).toBe(220);
    expect(graph.isModified).toBe(false);
});

describe('hover cards and socket labels before a run', () => {
    function linked() {
        const ctx = setup();
        const target = LiteGraph.createNode('gux/box'); target.addInput('in', 'number');
        target.pos = [400, 120]; target.size = [100, 40]; ctx.graph.add(target);
        ctx.node.connect(0, target, 0);
        ctx.canvas.visible_area.set([0, 0, 1000, 800]);
        return { ...ctx, target };
    }

    test('a link with no value yet keeps the socket name and the card shows only the name', () => {
        const { graph, canvas, node, target } = linked();
        LiteGraph.settings.set('LiteGraph.Canvas.SocketValueDisplay', 'always');
        try {
            const link = graph.links[target.inputs[0].link];
            expect(link.data).toBeUndefined();
            expect(canvas.drawConnectedSlotValue(canvas.ctx, target, target.inputs[0], true, 0, [0, 10], 'in')).toBe(false);
            link.data = null;
            expect(canvas.drawConnectedSlotValue(canvas.ctx, target, target.inputs[0], true, 0, [0, 10], 'in')).toBe(false);
            link.data = 3;
            expect(canvas.drawConnectedSlotValue(canvas.ctx, target, target.inputs[0], true, 0, [0, 10], 'in')).toBe(true);
            expect(calls.some(([op, text]) => op === 'fillText' && /undefined|null/.test(String(text)))).toBe(false);
        } finally {
            LiteGraph.settings.reset?.('LiteGraph.Canvas.SocketValueDisplay');
        }
        expect(canvas.getSlotTooltipText({ node, output: node.outputs[0], slot: 0 })).toBe('out · number');
        node.setOutputData(0, null);
        expect(canvas.getSlotTooltipText({ node, output: node.outputs[0], slot: 0 })).toBe('out · number\nnull');
    });

    afterEach(() => LiteGraph.settings.reset?.('LiteGraph.Node.SocketCard'));

    test('a socket card sits beside the socket, outside the node, and off its row', () => {
        const { canvas, node, target } = linked();
        LiteGraph.settings.set('LiteGraph.Node.SocketCard', 'tooltip');
        for (const [owner, hit, outward] of [[node, { node, output: node.outputs[0], slot: 0 }, 1], [target, { node: target, input: target.inputs[0], slot: 0, link_pos: [0, 0] }, -1]]) {
            canvas.over_slot = hit;
            const [sx, sy] = owner.getConnectionPos(!!hit.input, 0);
            canvas.graph_mouse = [sx, sy];
            calls.length = 0;
            canvas.drawNodeTooltip(canvas.ctx, owner);
            const [, x, y, w, h] = calls.find(([name]) => name === 'roundRect');
            if (outward > 0) expect(x).toBeGreaterThan(sx); else expect(x + w).toBeLessThan(sx);
            expect(x + w <= owner.pos[0] || x >= owner.pos[0] + owner.size[0]).toBe(true);
            expect(y).toBeLessThan(sy);
            expect(y + h).toBeGreaterThan(sy);
        }
    });

    test('a card without room beside the socket goes above or below the socket row', () => {
        const { canvas, node } = linked();
        LiteGraph.settings.set('LiteGraph.Node.SocketCard', 'tooltip');
        canvas.visible_area.set([100, 0, 260, 800]);
        canvas.over_slot = { node, output: node.outputs[0], slot: 0 };
        const [sx, sy] = node.getConnectionPos(false, 0);
        canvas.graph_mouse = [sx, sy];
        canvas.drawNodeTooltip(canvas.ctx, node);
        const [, , y, , h] = calls.find(([name]) => name === 'roundRect');
        const half = LiteGraph.NODE_SLOT_HEIGHT / 2;
        expect(y + h <= sy - half || y >= sy + half).toBe(true);
        expect(canvas._tooltipBand(node, canvas.over_slot, null)).toEqual([sy - half, sy + half]);
        expect(canvas._tooltipBand(node, null, null)).toBeNull();
    });

    test('by default a socket shows the link centre value card beside it (LiteGraph.Node.SocketCard)', () => {
        const { canvas, node, target } = linked();
        const card = (owner, hit) => {
            canvas.over_slot = hit;
            calls.length = 0;
            canvas.drawNodeTooltip(canvas.ctx, owner);
            return { rect: calls.find(([name]) => name === 'roundRect'), text: calls.filter(([op]) => op === 'fillText').map(([, t]) => t) };
        };
        const before = card(node, { node, output: node.outputs[0], slot: 0 });
        expect(before.text).toEqual(expect.arrayContaining(['out', 'number']));
        expect(before.text.join(' ')).not.toMatch(/no value/); // no value yet: the name only
        const [sx] = node.getConnectionPos(false, 0);
        expect(before.rect[1]).toBeGreaterThan(sx); // beside the output, outside the node
        node.setOutputData(0, 4);
        expect(card(node, { node, output: node.outputs[0], slot: 0 }).text).toEqual(expect.arrayContaining(['out', '4']));
        const input = card(target, { node: target, input: target.inputs[0], slot: 0 });
        expect(input.rect[1] + input.rect[3]).toBeLessThan(target.getConnectionPos(true, 0)[0]); // left of the input
        LiteGraph.settings.set('LiteGraph.Node.SocketCard', 'tooltip');
        expect(card(node, { node, output: node.outputs[0], slot: 0 }).text.join(' ')).toContain('out · number');
    });

    test('no hover card while a context menu (the link insertion menu) is open', () => {
        const { canvas } = setup();
        expect(canvas._contextMenuOpen()).toBe(false);
        const menu = document.createElement('div'); menu.className = 'litecontextmenu';
        document.body.appendChild(menu);
        expect(canvas._contextMenuOpen()).toBe(true);
        menu.remove();
    });
});

test('Jump ranks whole and leading title matches first, names the group and says how many more there are', () => {
    const { graph, canvas, group } = setup();
    for (let i = 0; i < 130; i++) {
        const box = LiteGraph.createNode('gux/box');
        box.title = i === 129 ? 'Mixer' : 'Pre mixer ' + i;
        box.pos = [100 + (i % 3) * 10, 100]; box.size = [50, 30];
        graph.add(box);
    }
    group.recomputeInsideNodes();
    canvas.showJumpMenu();
    const search = document.querySelector('.lg-jump input');
    search.value = 'mixer'; search.oninput();
    const rows = [...document.querySelectorAll('.lg-jump button')];
    expect(rows).toHaveLength(100);
    expect(rows[0].textContent).toMatch(/^Mixer/);
    expect(rows[0].querySelector('small').textContent).toContain('· Group title');
    expect(document.querySelector('.lg-jump-more').textContent).toBe('30 more of 130; type to narrow');
    search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(document.querySelector('.lg-jump button.active')).toBe(rows[99]); // the "more" line is not a row
});

test('the link menu opens on a left or right click on the link centre and offers the current entries', () => {
    const { graph, canvas, node } = setup();
    const target = LiteGraph.createNode('gux/box'); target.addInput('in', 'number'); target.title = 'Sink';
    target.pos = [400, 120]; target.size = [100, 40]; graph.add(target);
    node.connect(0, target, 0);
    const link = graph.links[target.inputs[0].link];
    link._pos = new Float32Array([300, 140]);
    canvas.visible_links = [link];
    expect(canvas.getLinkCenterOnPos(302, 141)).toBe(link);
    expect(canvas.getLinkCenterOnPos(320, 141)).toBeNull();
    const labels = canvas.getLinkMenuOptions(link).map((entry) => entry?.content ?? null);
    expect(labels).toEqual(['Insert node…', 'Add reroute', null, 'Go to source · Box.out', 'Go to target · Sink.in', null, 'Delete link']);
    const menu = jest.spyOn(canvas, 'showLinkMenu').mockImplementation(() => false);
    canvas.processContextMenu(null, { canvasX: 303, canvasY: 139, clientX: 0, clientY: 0 });
    expect(menu).toHaveBeenCalledWith(link, expect.anything());
    menu.mockRestore();
    canvas.getLinkMenuOptions(link).at(-1).callback();
    expect(target.inputs[0].link).toBeNull();
});

test('a long context menu fits below its top edge and scrolls with the wheel without reaching the canvas', () => {
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 400 });
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 800 });
    const menu = new LiteGraph.ContextMenu(Array.from({ length: 60 }, (_, i) => 'Item ' + i), { event: { clientX: 100, clientY: 300, target: document.body } });
    const root = menu.root;
    expect(parseFloat(root.style.maxHeight)).toBeLessThanOrEqual(400 - parseFloat(root.style.top) - 4);
    Object.defineProperty(root, 'scrollHeight', { configurable: true, value: 1200 });
    Object.defineProperty(root, 'clientHeight', { configurable: true, value: 300 });
    const outside = jest.fn();
    document.body.addEventListener('wheel', outside);
    const wheel = new window.WheelEvent('wheel', { deltaY: 3, deltaMode: 1, bubbles: true, cancelable: true });
    root.firstElementChild.dispatchEvent(wheel);
    expect(root.scrollTop).toBe(60);
    expect(wheel.defaultPrevented).toBe(true);
    expect(outside).not.toHaveBeenCalled();
    menu.close();
});

describe('tooltip profiles (editor feedback plan, item 3)', () => {
    const KEYS = ['Node.TooltipMode', 'Node.TooltipWidgets', 'Node.TooltipSockets', 'Node.TooltipContent', 'Node.TooltipShowMode', 'Node.TooltipHelpButton', 'Canvas.LinkTooltip', 'Canvas.LinkTooltipStyle'];
    const set = (key, value) => LiteGraph.settings.set('LiteGraph.' + key, value);
    afterEach(() => { for (const key of KEYS) LiteGraph.settings.reset?.('LiteGraph.' + key); });

    test('triggers: hover (default), title, selected, selected-title, off; widgets and sockets on their own', () => {
        const { canvas, node } = setup();
        node.tooltip = 'Help';
        const onBody = [150, 130], onTitle = [150, 120 - LiteGraph.NODE_TITLE_HEIGHT / 2];
        const wanted = (mouse) => { canvas.graph_mouse = mouse; return canvas.tooltipWanted(node); };
        expect([wanted(onBody), wanted(onTitle)]).toEqual([true, true]);
        set('Node.TooltipMode', 'title');
        expect([wanted(onBody), wanted(onTitle)]).toEqual([false, true]);
        set('Node.TooltipMode', 'selected-title');
        expect(wanted(onTitle)).toBe(false);
        node.is_selected = true;
        expect([wanted(onBody), wanted(onTitle)]).toEqual([false, true]);
        set('Node.TooltipMode', 'off');
        expect(wanted(onTitle)).toBe(false);
        // a socket set to "hover" shows even with the node card off; "off" hides it with the node card on
        canvas.over_slot = { node, output: node.outputs[0], slot: 0 };
        expect(wanted(onBody)).toBe(false);
        set('Node.TooltipSockets', 'hover');
        expect(wanted(onBody)).toBe(true);
        set('Node.TooltipMode', 'hover'); set('Node.TooltipSockets', 'off');
        expect(wanted(onBody)).toBe(false);
    });

    test('content: full (default), short with the mode, short-full', () => {
        const { canvas, node } = setup();
        node.tooltip = 'Long help';
        expect(canvas.getNodeCardText(node)).toBe('Long help');
        set('Node.TooltipContent', 'short');
        expect(canvas.getNodeCardText(node)).toBe(`${node.title}\ngux/box`);
        set('Node.TooltipShowMode', true);
        node.mode = LiteGraph.NEVER;
        expect(canvas.getNodeCardText(node)).toBe(`${node.title}\ngux/box\nmode: Never`);
        set('Node.TooltipContent', 'short-full');
        expect(canvas.getNodeCardText(node).split('\n').at(-1)).toBe('Long help');
        expect(canvas.getNodeCardText(node, { full: true })).toBe('Long help');
    });

    test('the ? in the title shows the full description, whatever the triggers', () => {
        const { canvas, node } = setup();
        node.tooltip = 'Long help';
        expect(canvas.getNodeTitleDecorations(node, canvas.ctx).help).toBeNull();
        set('Node.TooltipHelpButton', true);
        set('Node.TooltipMode', 'off');
        set('Node.TooltipContent', 'short');
        const layout = node._title_decorations = canvas.getNodeTitleDecorations(node, canvas.ctx);
        const [x, y, w, h] = layout.help;
        canvas.graph_mouse = [node.pos[0] + x + w / 2, node.pos[1] + y + h / 2];
        canvas.visible_area.set([0, 0, 1000, 800]);
        expect(canvas.tooltipWanted(node)).toBe(true);
        calls.length = 0;
        canvas.drawNodeTooltip(canvas.ctx, node);
        expect(calls.some(([op, text]) => op === 'fillText' && text === 'Long help')).toBe(true);
        node.tooltip = '';
        expect(canvas.nodeHelpButtonShown(node)).toBe(false); // nothing to explain, no ?
    });

    test('link cards can be switched off or take the shared style', () => {
        const { canvas } = setup();
        canvas.visible_area.set([0, 0, 800, 600]);
        set('Canvas.LinkTooltipStyle', 'shared');
        set('Node.TooltipStyle', 'high-contrast');
        canvas.drawLinkTooltip(canvas.ctx, { _pos: [300, 240], data: 5, type: 'number' });
        expect(calls.some(([op]) => op === 'stroke')).toBe(false);
        LiteGraph.settings.reset?.('LiteGraph.Node.TooltipStyle');
    });
});

describe('interactive node tooltip (editor feedback plan, item 4)', () => {
    afterEach(() => { LiteGraph.settings.reset?.('LiteGraph.Node.TooltipInteractive'); LiteGraph.actionHistory_enabled = false; });

    test('off by default; a DOM card that edits title and description, one undo step each; Escape closes', () => {
        const { graph, canvas, node } = setup();
        expect(LiteGraph.settings.get('LiteGraph.Node.TooltipInteractive')).toBe(false);
        node.tooltip = 'Old help';
        LiteGraph.actionHistory_enabled = true;
        graph.transact('baseline', () => { node.pos[0] += 1; graph.onGraphChanged({ action: 'baseline' }); });
        const card = canvas.showInteractiveTooltip(node);
        expect(card.querySelector('.lg-tooltip-body').textContent).toBe('Old help');
        expect(canvas.showInteractiveTooltip(node)).toBe(card); // the same node keeps its card
        // the pointer inside the card keeps it while the canvas hides tooltips
        card.dispatchEvent(new window.Event('pointerenter'));
        canvas.hideInteractiveTooltip();
        expect(card.isConnected).toBe(true);
        card.querySelector('.lg-tooltip-edit').click();
        const [title, text] = card.querySelectorAll('.lg-tooltip-input');
        title.value = 'Renamed'; text.value = 'New help';
        [...card.querySelectorAll('button')].find((b) => b.textContent === 'Save').click();
        expect([node.title, node.tooltip]).toEqual(['Renamed', 'New help']);
        expect(card.querySelector('.lg-tooltip-title').textContent).toBe('Renamed');
        graph.actionHistoryBack();
        expect(graph.getNodeById(node.id).tooltip).toBe('Old help');
        graph.actionHistoryBack();
        expect(graph.getNodeById(node.id).title).not.toBe('Renamed');
        card.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
        expect(card.isConnected).toBe(false);
        expect(canvas._tipCard).toBeNull();
    });
});

describe('group title overlay (editor feedback plan, item 6)', () => {
    afterEach(() => { for (const name of ['TitleOverlay', 'TitleOverlayMinZoom', 'TitleOverlayMaxZoom']) LiteGraph.settings.reset?.('LiteGraph.Group.' + name); });

    test('off by default; between the zoom levels the title is drawn over the members, without changing hit tests', () => {
        const { canvas, group } = setup();
        group.recomputeInsideNodes();
        canvas.visible_area.set([0, 0, 2000, 1600]);
        canvas.ds.scale = 0.4;
        const titles = () => { calls.length = 0; canvas.drawGroupTitleOverlays(canvas.ctx); return calls.filter(([op, text]) => op === 'fillText' && text === group.title); };
        expect(titles()).toEqual([]);
        setGroup('TitleOverlay', true);
        const [[, , x, y]] = titles();
        // centred on the member node (box at [120,120], 100×40, title band above)
        expect(x).toBe(170);
        expect(y).toBe((120 - LiteGraph.NODE_TITLE_HEIGHT + 160) / 2);
        canvas.ds.scale = 1;
        expect(titles()).toEqual([]);
        canvas.ds.scale = 0.1; // fully zoomed out: shown (TitleOverlayMinZoom 0)
        expect(titles()).toHaveLength(1);
        setGroup('TitleOverlayMinZoom', 0.2);
        expect(titles()).toEqual([]);
        canvas.ds.scale = 0.4;
        expect(canvas.graph.getGroupOnPos(170, 140)).toBe(group); // hit testing unchanged
        expect(canvas.graph.getNodeOnPos(170, 140)).toBeTruthy();
    });
});

describe('snapping looks only nearby (SnapRange, SnapMaxItems)', () => {
    afterEach(() => { for (const key of ['SnapRange', 'SnapMaxItems']) LiteGraph.settings.reset?.('LiteGraph.Canvas.' + key); });

    test('a far node with the same edge is ignored; within range only the nearest are compared', () => {
        const { graph, canvas, node } = setup();
        canvas.visible_area.set([0, 0, 0, 0]); // no viewport filter
        const add = (x, y) => { const other = LiteGraph.createNode('gux/box'); other.pos = [x, y]; other.size = [100, 40]; graph.add(other); return other; };
        add(1500, 1000); // same left edge as the dragged node after a 1380 px move: out of range
        let targets = canvas._alignmentTargets(new Set([node]));
        // moving the node near x=1500 far away from its row: snaps (the far node is in range there)
        expect(canvas._alignDrag(node, targets, { shiftKey: false }, 1382, 870)[0]).toBe(1380);
        // the same edge, 1000 px below: out of range, no snap
        expect(canvas._alignDrag(node, targets, { shiftKey: false }, 1382, 0)[0]).toBe(1382);
        // a crowd: only the nearest SnapMaxItems are compared
        for (let i = 0; i < 40; i++) add(400 + i * 3, 200 + i * 2);
        targets = canvas._alignmentTargets(new Set([node]));
        LiteGraph.settings.set('LiteGraph.Canvas.SnapMaxItems', 5);
        expect(canvas._nearbyTargets(targets, [300, 200, 100, 40]).length).toBe(5);
        LiteGraph.settings.set('LiteGraph.Canvas.SnapMaxItems', 0);
        expect(canvas._nearbyTargets(targets, [300, 200, 100, 40]).length).toBe(41); // the crowd and the setup's group
    });
});
