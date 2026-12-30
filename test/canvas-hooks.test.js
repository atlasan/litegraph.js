import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';

/**
 * Canvas interaction hooks (reroutes plan R5b): the way extensions take part in presses, link
 * drags, drops and menus. This file loads no extension, so only what it registers runs.
 */

let dom;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Src { constructor() { this.addOutput('out', 'number'); } }
    class Dst { constructor() { this.addInput('a', 'number'); } }
    LiteGraph.registerNodeType('hk/src', Src);
    LiteGraph.registerNodeType('hk/dst', Dst);
});
beforeEach(() => {
    dom = new JSDOM('<main></main>');
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
        get: (target, k) => k in target ? target[k] : () => ({ width: 0 }),
        set: (target, k, v) => { target[k] = v; return true; },
    });
    for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => { dom.window.close(); delete globalThis.window; delete globalThis.document; jest.restoreAllMocks(); });

function setup() {
    const graph = new LGraph();
    const el = document.createElement('canvas');
    el.width = 1000; el.height = 800;
    document.querySelector('main').appendChild(el);
    const canvas = new LGraphCanvas(el, graph, { skip_render: true });
    const src = LiteGraph.createNode('hk/src'); src.pos = [100, 100]; src.size = [160, 60]; graph.add(src);
    const dst = LiteGraph.createNode('hk/dst'); dst.pos = [500, 100]; dst.size = [160, 60]; graph.add(dst);
    canvas.visible_nodes = graph._nodes.slice();
    const link = src.connect(0, dst, 0);
    const reroute = graph.addReroute([300, 300], link);
    return { graph, canvas, src, dst, link, reroute };
}
function ev(x, y, extra = {}) {
    return { clientX: x, clientY: y, which: 1, button: 0, buttons: 1, isPrimary: true, pointerId: 1,
        shiftKey: false, ctrlKey: false, altKey: false, metaKey: false,
        preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...extra };
}
const click = (canvas, x, y) => {
    canvas.pointer.lastClick = null;
    canvas.processMouseDown(ev(x, y));
    canvas.processMouseUp(ev(x, y, { buttons: 0 }));
};

describe('canvas interaction hooks', () => {
    test('press handlers run by order, then registration; the first to return true claims the press', () => {
        const { canvas, reroute } = setup();
        const calls = [];
        canvas.addPressHandler('reroute', () => { calls.push('late'); return false; }, { order: 10 });
        canvas.addPressHandler('reroute', (hit, e, info) => {
            calls.push(['first', hit.kind, hit.reroute === reroute, Array.isArray(hit.pos), info.isDoubleClick, info.canvas === canvas]);
            return false;
        }, { order: -1 });
        canvas.addPressHandler('reroute', () => { calls.push('claim'); canvas.pointer.onClick = () => calls.push('clicked'); return true; });
        canvas.addPressHandler('wire', () => { calls.push('wire'); return true; });
        click(canvas, 300, 300);
        expect(calls).toEqual([['first', 'reroute', true, true, false, true], 'claim', 'clicked']);
        expect(canvas.selectedItems).toEqual([]); // claimed: the basic press did not select it
    });

    test('a throwing handler is logged and skipped; a disposer removes its handler', () => {
        const { canvas, reroute } = setup();
        const error = jest.spyOn(console, 'error').mockImplementation(() => {});
        canvas.addPressHandler('reroute', () => { throw new Error('boom'); });
        const dispose = canvas.addPressHandler('reroute', () => true);
        click(canvas, 300, 300);
        expect(error).toHaveBeenCalled();
        expect(canvas.selectedItems).toEqual([]);
        dispose();
        click(canvas, 300, 300);
        expect(canvas.selectedItems).toEqual([reroute]); // the basic press again
    });

    test('bad registrations are refused', () => {
        const { canvas } = setup();
        expect(() => canvas.addPressHandler('node', () => true)).toThrow(/unknown press kind/);
        expect(() => canvas.addLinkDropTarget({ hover() {} })).toThrow(TypeError);
        expect(() => canvas.addOverlay(null)).toThrow(TypeError);
    });

    test('a link drop target hovers, draws and takes the drop', () => {
        const { graph, canvas, src, reroute } = setup();
        const draw = jest.fn();
        const drop = jest.fn(() => { canvas.linkConnector.reset?.(); return true; });
        canvas.addLinkDropTarget({
            hover: (hit) => hit.kind === 'reroute' ? { id: hit.reroute.id } : null,
            drop: (hit, connector) => { drop(hit.kind, connector === canvas.linkConnector); return true; },
            draw,
        });
        const out = src.getConnectionPos(false, 0);
        canvas.processMouseDown(ev(out[0], out[1]));
        canvas.processMouseMove(ev(200, 250));
        expect(canvas._linkDropTarget).toBeFalsy();
        canvas.processMouseMove(ev(...reroute.pos));
        expect(canvas._linkDropTarget.state).toEqual({ id: reroute.id });
        canvas._drawOverlays({});
        expect(draw).toHaveBeenCalledWith({}, { id: reroute.id }, canvas);
        canvas.processMouseUp(ev(...reroute.pos, { buttons: 0 }));
        expect(drop).toHaveBeenCalledWith('reroute', true);
        expect(graph.floating_links.size).toBe(0);
    });

    test('link drag keys, overlays and context menu handlers', () => {
        const { canvas, src, reroute } = setup();
        const keys = [];
        canvas.addLinkDragKeyHandler((e) => { keys.push(e.key); return e.key === 'q'; });
        const out = src.getConnectionPos(false, 0);
        canvas.processMouseDown(ev(out[0], out[1]));
        canvas.processMouseMove(ev(200, 250));
        canvas.processKey({ type: 'keydown', key: 'q', target: canvas.canvas, preventDefault() {}, stopImmediatePropagation() {} });
        expect(keys).toEqual(['q']);
        expect(canvas.linkConnector.isConnecting).toBe(true);
        canvas.processKey({ type: 'keydown', key: 'Escape', target: canvas.canvas, preventDefault() {}, stopImmediatePropagation() {} });
        expect(canvas.linkConnector.isConnecting).toBe(false);

        const overlay = jest.fn();
        const off = canvas.addOverlay(overlay);
        canvas._drawOverlays({});
        off();
        canvas._drawOverlays({});
        expect(overlay).toHaveBeenCalledTimes(1);

        const menu = jest.fn(() => true);
        canvas.addContextMenuHandler(menu);
        canvas.processContextMenu(null, { canvasX: reroute.pos[0], canvasY: reroute.pos[1], clientX: 0, clientY: 0, preventDefault() {} });
        expect(menu).toHaveBeenCalledWith(expect.objectContaining({ kind: 'reroute' }), expect.anything());
    });
});

describe('draw cost of hooks (M2 performance)', () => {
    test('a hook removed or added during a run does not change that run; the next run sees it', () => {
        const { canvas } = setup();
        const calls = [];
        let disposeB;
        canvas.addOverlay(() => { calls.push('a'); disposeB(); canvas.addOverlay(() => calls.push('c')); });
        disposeB = canvas.addOverlay(() => calls.push('b'));
        canvas._runHooks('overlay', (h) => { h.handler(); return false; });
        expect(calls).toEqual(['a', 'b']);
        calls.length = 0;
        disposeB = () => {};
        canvas._runHooks('overlay', (h) => { h.handler(); return false; });
        expect(calls).toEqual(['a', 'c']);
    });

    test('a link style whose active() is false is not called for any link that frame', () => {
        const { canvas, link } = setup();
        let on = false;
        const handler = jest.fn(() => ({ color: '#f00' }));
        const active = jest.fn(() => on);
        canvas.link_styles = [];
        canvas.addLinkStyle(handler, { active });
        const rl = { link, type: 'number' };
        expect(canvas.resolveLinkStyle(rl)).toBeNull();
        expect(canvas.resolveLinkStyle(rl)).toBeNull();
        expect(handler).not.toHaveBeenCalled();
        expect(active).toHaveBeenCalledTimes(1); // once per frame, not per link
        on = true;
        canvas.frame += 1;
        expect(canvas.resolveLinkStyle(rl)).toEqual(expect.objectContaining({ color: '#f00' }));
        expect(handler).toHaveBeenCalledTimes(1);
    });

    test('drawing reroutes builds the reroute map once, and skips off-screen reroutes', () => {
        const { canvas, graph, link } = setup();
        for (let i = 0; i < 5; i++) graph.addReroute([320 + i * 10, 320], link);
        const far = graph.addReroute([90000, 90000], link);
        const drawn = [];
        canvas.addRerouteRenderer((ctx, reroute) => { drawn.push(reroute.id); canvas.getRerouteFlow(reroute); return true; });
        canvas.ds.offset = [0, 0]; canvas.ds.scale = 1;
        canvas.visible_area.set([0, 0, 1000, 800]);
        const spy = jest.spyOn(graph, 'getRerouteLinkIds');
        canvas.drawReroutes(canvas.ctx ?? canvas.canvas.getContext('2d'));
        expect(spy).toHaveBeenCalledTimes(1);
        expect(drawn).toHaveLength(6);
        expect(drawn).not.toContain(far.id);
        expect(canvas._drawRerouteLinkIds).toBeNull();
    });
});
