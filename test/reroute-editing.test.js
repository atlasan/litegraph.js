import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { ComfyInterop } from '../src/extensions/comfy_interop.js';
import '../src/extensions/reroutes.js';
import { LinkConnector } from '../src/linkconnector.js';
import { RenderLink, linkWirePoints, linkWireBox, linkWireChunks, linkNearestOnPolyline } from '../src/linkrender.js';

/**
 * Reroutes and wire editing: the audit (plan step R0) and hit testing (R1).
 * See agents/plans/2026-12-19-reroutes-and-wire-editing.md.
 */

let dom;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Src { constructor() { this.addOutput('out', 'number'); } }
    class Dst { constructor() { this.addInput('a', 'string'); this.addInput('b', 'number'); this.addOutput('o', 'number'); } }
    LiteGraph.registerNodeType('re/src', Src);
    LiteGraph.registerNodeType('re/dst', Dst);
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
afterEach(() => { LiteGraph.settings.resetAll('LiteGraph.Canvas.Reroute.'); dom.window.close(); delete globalThis.window; delete globalThis.document; jest.restoreAllMocks(); });

const json = (value) => JSON.parse(JSON.stringify(value));

function setup() {
    const graph = new LGraph();
    const el = document.createElement('canvas');
    el.width = 1000; el.height = 800;
    document.querySelector('main').appendChild(el);
    const canvas = new LGraphCanvas(el, graph, { skip_render: true });
    const src = LiteGraph.createNode('re/src'); src.pos = [100, 100]; src.size = [160, 60]; graph.add(src);
    const dst = LiteGraph.createNode('re/dst'); dst.pos = [500, 100]; dst.size = [160, 60]; graph.add(dst);
    canvas.visible_nodes = graph._nodes.slice();
    return { graph, canvas, src, dst };
}

/** draws links once so `visible_links`, link centers and the hit cache are filled */
function drawLinks(canvas) {
    const ctx = canvas.canvas.getContext('2d');
    canvas.visible_area.set([-10000, -10000, 20000, 20000]);
    canvas.drawConnections(ctx);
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

// ComfyUI 0.4 workflow: one output feeds two inputs through a shared reroute (1), the second link
// goes on through its own reroute (2), and a floating chain (3) hangs off the same output.
function workflow04() {
    return {
        id: '0b7d4a2c-5555-4666-8777-888899990000',
        revision: 0,
        last_node_id: 3,
        last_link_id: 2,
        nodes: [
            { id: 1, type: 'CheckpointLoaderSimple', pos: [0, 0], size: [315, 98], flags: {}, order: 0, mode: 0,
                outputs: [{ name: 'MODEL', type: 'MODEL', links: [1, 2], slot_index: 0 }],
                properties: {}, widgets_values: ['model.safetensors'] },
            { id: 2, type: 'KSampler', pos: [600, 0], size: [315, 262], flags: {}, order: 1, mode: 0,
                inputs: [{ name: 'model', type: 'MODEL', link: 1 }],
                outputs: [{ name: 'LATENT', type: 'LATENT', links: null }],
                properties: {}, widgets_values: [1, 'fixed', 20, 8, 'euler', 'normal', 1] },
            { id: 3, type: 'KSampler', pos: [600, 400], size: [315, 262], flags: {}, order: 2, mode: 0,
                inputs: [{ name: 'model', type: 'MODEL', link: 2 }],
                outputs: [{ name: 'LATENT', type: 'LATENT', links: null }],
                properties: {}, widgets_values: [2, 'fixed', 20, 8, 'euler', 'normal', 1] },
        ],
        links: [[1, 1, 0, 2, 0, 'MODEL'], [2, 1, 0, 3, 0, 'MODEL']],
        groups: [],
        config: {},
        extra: {
            ds: { scale: 1, offset: [0, 0] },
            reroutes: [
                { id: 1, pos: [350, 50], linkIds: [1, 2] },
                { id: 2, parentId: 1, pos: [450, 420], linkIds: [2] },
                { id: 3, parentId: 1, pos: [400, 700], linkIds: [], floating: { slotType: 'output' } },
            ],
            linkExtensions: [{ id: 1, parentId: 1 }, { id: 2, parentId: 2 }],
        },
        floatingLinks: [{ id: 1, origin_id: 1, origin_slot: 0, target_id: -1, target_slot: -1, type: 'MODEL', parentId: 3 }],
        version: 0.4,
    };
}

describe('R0 audit: ComfyUI round trips', () => {
    test('0.4: shared, chained and floating reroutes come back byte-identical', () => {
        const graph = new LGraph();
        const original = workflow04();
        expect(ComfyInterop.importWorkflow(graph, json(original)).error).toBe(false);
        expect(graph.getRerouteChain(graph.links[2]).map((r) => r.id)).toEqual([1, 2]);
        expect(graph.floating_links.size).toBe(1);
        const out = json(ComfyInterop.exportWorkflow(graph));
        expect(out.extra.reroutes).toEqual(original.extra.reroutes);
        expect(out.extra.linkExtensions).toEqual(original.extra.linkExtensions);
        expect(out.floatingLinks).toEqual(original.floatingLinks);
        expect(out.links).toEqual(original.links);
        graph.clear();
    });

    test('version 1: the same document survives export and import twice', () => {
        const graph = new LGraph();
        ComfyInterop.importWorkflow(graph, workflow04());
        const v1 = json(ComfyInterop.exportWorkflow(graph, { version: 1 }));
        expect(v1.reroutes.map((r) => r.id)).toEqual([1, 2, 3]);
        expect(v1.floatingLinks).toHaveLength(1);
        const again = new LGraph();
        ComfyInterop.importWorkflow(again, v1);
        expect(json(ComfyInterop.exportWorkflow(again, { version: 1 }))).toEqual(v1);
        graph.clear(); again.clear();
    });

    test('reroutes inside a subgraph definition are kept through a version 1 round trip', () => {
        const graph = new LGraph();
        const a = LiteGraph.createNode('re/src'); a.pos = [0, 0]; graph.add(a);
        const b = LiteGraph.createNode('re/dst'); b.pos = [300, 0]; graph.add(b);
        graph.addReroute([150, 80], a.connect(0, b, 1));
        graph.convertToSubgraph([a, b]);
        const v1 = json(ComfyInterop.exportWorkflow(graph, { version: 1 }));
        const [definition] = v1.definitions.subgraphs;
        expect(definition.reroutes).toEqual([expect.objectContaining({ pos: [150, 80] })]);
        const again = new LGraph();
        ComfyInterop.importWorkflow(again, v1);
        expect(json(ComfyInterop.exportWorkflow(again, { version: 1 })).definitions).toEqual(v1.definitions);
        graph.clear(); again.clear();
    });

    test('legacy ComfyUI Reroute nodes load as nodes and save unchanged (R8 makes them run)', () => {
        const doc = workflow04();
        delete doc.extra.reroutes; delete doc.extra.linkExtensions; delete doc.floatingLinks;
        doc.nodes.push({ id: 4, type: 'Reroute', pos: [350, 40], size: [75, 26], flags: {}, order: 3, mode: 0,
            inputs: [{ name: '', type: '*', link: 3 }],
            outputs: [{ name: '', type: 'MODEL', links: [1], slot_index: 0 }],
            properties: { showOutputText: false, horizontal: false } });
        doc.nodes[0].outputs[0].links = [3, 2];
        doc.links = [[1, 4, 0, 2, 0, 'MODEL'], [2, 1, 0, 3, 0, 'MODEL'], [3, 1, 0, 4, 0, '*']];
        doc.last_node_id = 4; doc.last_link_id = 3;
        const graph = new LGraph();
        expect(ComfyInterop.importWorkflow(graph, json(doc)).error).toBe(false);
        expect(graph.getNodeById(4).type).toBe('Reroute');
        const out = json(ComfyInterop.exportWorkflow(graph));
        const strip = (d) => d.nodes.map(({ order: _order, ...node }) => node);
        expect(strip(out)).toEqual(strip(doc));
        expect(out.links).toEqual(doc.links);
        graph.clear();
    });
});

describe('R0 audit: canvas behaviour today (pinned until its step changes it)', () => {
    test('the link marker sits on the last segment of a rerouted link', () => {
        const { graph, canvas, src, dst } = setup();
        const link = src.connect(0, dst, 1);
        graph.addReroute([300, 300], link);
        drawLinks(canvas);
        const end = dst.getConnectionPos(true, 1);
        // between the reroute and the input, not between the output and the reroute
        expect(link._pos[0]).toBeGreaterThan(300);
        expect(link._pos[0]).toBeLessThan(end[0]);
    });

    test('a plain drag on a reroute moves it by default; it does not start a link', () => {
        const { graph, canvas, src, dst } = setup();
        const reroute = graph.addReroute([300, 300], src.connect(0, dst, 1));
        drag(canvas, [[300, 300], [320, 310], [340, 330]]);
        expect(Array.from(reroute.pos)).toEqual([340, 330]);
        expect(Object.keys(graph.links)).toHaveLength(1);
    });

    test('a held move that is put back keeps its reroutes (LinkConnector.holdMove / _restoreLinks)', () => {
        const { graph, src, dst } = setup();
        const link = src.connect(0, dst, 1);
        const r1 = graph.addReroute([300, 300], link);
        const r2 = graph.addReroute([400, 300], link);
        const connector = new LinkConnector();
        expect(connector.moveInputLink(dst, 1)).toBe(true);
        const dropped = connector.dropOnEmpty({ hold: true });
        expect(dropped.held).toBeTruthy();
        expect(dst.inputs[1].link).toBeNull();
        dropped.held.settle(true);
        const back = graph.links[dst.inputs[1].link];
        expect(graph.getRerouteChain(back).map((r) => r.id)).toEqual([r1.id, r2.id]);
        expect(graph.floating_links.size).toBe(0);
        expect(graph.isInTransaction).toBeFalsy();
    });

    // Problems P1–P7 of the plan, open until their step lands.
    test.todo('P1: the wire marker and a reroute are drawn differently (R6)');
    test.todo('P6: wire segments follow the direction to the next point (R6)');
});

describe('R1 hit testing: wire geometry', () => {
    const rl = () => new RenderLink({ a: [0, 0], b: [200, 100], startDir: LiteGraph.RIGHT, endDir: LiteGraph.LEFT });

    test('polyline routers give their corners; curves are sampled through point()', () => {
        const straight = LiteGraph.linkRouters.get('straight');
        expect(linkWirePoints(straight, rl())).toEqual(straight.polyline(rl()).map((p) => [p[0], p[1]]));
        const spline = LiteGraph.linkRouters.get('spline');
        const points = linkWirePoints(spline, rl(), 16);
        expect(points).toHaveLength(17);
        expect(points[0]).toEqual([0, 0]);
        expect(points[16]).toEqual([200, 100]);
        expect(points[8]).toEqual(spline.point(rl(), 0.5));
    });

    test('nearest point: distance, position and fraction along the wire', () => {
        const near = linkNearestOnPolyline([[0, 0], [100, 0], [100, 100]], 50, 10);
        expect(near.distance).toBeCloseTo(10);
        expect(near.pos).toEqual([50, 0]);
        expect(near.t).toBeCloseTo(0.25);
        expect(linkNearestOnPolyline([[0, 0], [100, 0], [100, 100]], 120, 100).t).toBeCloseTo(1);
        expect(linkWireBox([[0, 5], [10, -5], [4, 2]])).toEqual([0, -5, 10, 10]);
    });

    test('chunked search finds the same point as the full search, and skips far runs', () => {
        const spline = LiteGraph.linkRouters.get('spline');
        const points = linkWirePoints(spline, rl());
        const chunks = linkWireChunks(points);
        expect(chunks.map((c) => [c.from, c.to])).toEqual([[1, 5], [5, 9], [9, 13], [13, 17], [17, 21], [21, 25]]);
        for (const [x, y] of [[20, 4], [100, 55], [190, 97]]) {
            const full = linkNearestOnPolyline(points, x, y);
            const chunked = linkNearestOnPolyline(points, x, y, { chunks, within: 10 });
            expect(chunked.distance).toBeCloseTo(full.distance);
            expect(chunked.t).toBeCloseTo(full.t);
        }
        expect(linkNearestOnPolyline(points, 100, 500, { chunks, within: 10 }).distance).toBe(Infinity);
        expect(linkNearestOnPolyline(points, 100, 70, { within: 1 }).t).toBeNaN();
    });

    test('a point on the drawn spline is within a pixel of the sampled wire', () => {
        const spline = LiteGraph.linkRouters.get('spline');
        const points = linkWirePoints(spline, rl());
        for (const t of [0.1, 0.33, 0.5, 0.77]) {
            const [x, y] = spline.point(rl(), t);
            expect(linkNearestOnPolyline(points, x, y).distance).toBeLessThan(1);
        }
    });
});

describe('R1 hit testing: canvas.hitTest', () => {
    const wirePoint = (canvas, link, segment, t) => {
        const hit = canvas._wireHits.find((h) => h.link === link && h.segment === segment);
        return hit.router.point(hit.rl, t);
    };
    /** the point `d` graph units off the wire at t, along its normal */
    const offWire = (canvas, link, segment, t, d) => {
        const [x0, y0] = wirePoint(canvas, link, segment, t);
        const [x1, y1] = wirePoint(canvas, link, segment, t + 0.001);
        const len = Math.hypot(x1 - x0, y1 - y0);
        return [x0 - ((y1 - y0) / len) * d, y0 + ((x1 - x0) / len) * d];
    };

    test('slots, nodes, reroutes, markers, wires, groups and empty canvas', () => {
        const { graph, canvas, src, dst } = setup();
        const link = src.connect(0, dst, 1);
        const reroute = graph.addReroute([380, 300], link);
        drawLinks(canvas);
        const inp = dst.getConnectionPos(true, 1);
        expect(canvas.hitTest(inp[0], inp[1])).toMatchObject({ kind: 'slot', node: dst, slot: 1, isInput: true });
        const out = src.getConnectionPos(false, 0);
        expect(canvas.hitTest(out[0], out[1])).toMatchObject({ kind: 'slot', node: src, slot: 0, isInput: false });
        expect(canvas.hitTest(150, 130)).toEqual({ kind: 'node', node: src });
        expect(canvas.hitTest(386, 304)).toEqual({ kind: 'reroute', reroute }); // 7.2 px off: inside 9 px
        // a rerouted link has no centre marker (LiteGraph.Canvas.Reroute.LinkMarkers "reroutes"): the wire is there
        expect(link._markerHidden).toBe(true);
        expect(canvas.hitTest(link._pos[0], link._pos[1])).toMatchObject({ kind: 'wire', link, segment: 1 });
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.LinkMarkers', 'last');
        drawLinks(canvas);
        expect(canvas.hitTest(link._pos[0], link._pos[1])).toEqual({ kind: 'marker', link });
        LiteGraph.settings.reset('LiteGraph.Canvas.Reroute.LinkMarkers');

        expect(canvas.hitTest(...offWire(canvas, link, 0, 0.3, 3))).toMatchObject({ kind: 'wire', link, segment: 0 }); // origin -> reroute
        const [lx, ly] = wirePoint(canvas, link, 1, 0.85); // reroute -> input, away from the marker
        const last = canvas.hitTest(lx, ly);
        expect(last).toMatchObject({ kind: 'wire', link, segment: 1 });
        expect(last.t).toBeGreaterThan(0.7);
        expect(canvas.hitTest(...offWire(canvas, link, 0, 0.3, 12))).toEqual({ kind: 'canvas' });

        const group = new LiteGraph.LGraphGroup('g');
        group.pos = [700, 500]; group.size = [200, 200];
        graph.add(group);
        expect(canvas.hitTest(800, 600)).toEqual({ kind: 'group', group });
    });

    test('a node drawn over a wire wins over the wire', () => {
        const { graph, canvas, src, dst } = setup();
        const link = src.connect(0, dst, 1);
        drawLinks(canvas);
        const [x, y] = wirePoint(canvas, link, 0, 0.3);
        const cover = LiteGraph.createNode('re/src'); cover.pos = [x - 40, y - 30]; cover.size = [80, 60]; graph.add(cover);
        canvas.visible_nodes = graph._nodes.slice();
        expect(canvas.hitTest(x, y)).toEqual({ kind: 'node', node: cover });
    });

    test('grab sizes are screen pixels: zoomed out they grow in graph units; the settings change them', () => {
        const { graph, canvas, src, dst } = setup();
        const link = src.connect(0, dst, 1);
        const reroute = graph.addReroute([380, 300], link);
        drawLinks(canvas);
        const off10 = offWire(canvas, link, 0, 0.3, 10);
        expect(canvas.hitTest(...off10).kind).toBe('canvas');
        expect(canvas.hitTest(380, 314).kind).toBe('canvas');
        canvas.ds.scale = 0.5; // 6 px = 12 graph units, 9 px = 18
        expect(canvas.hitTest(...off10)).toMatchObject({ kind: 'wire', link });
        expect(canvas.hitTest(380, 314)).toEqual({ kind: 'reroute', reroute });
        canvas.ds.scale = 4; // zoomed in: never smaller than the drawn reroute
        expect(canvas.hitTest(385, 303)).toEqual({ kind: 'reroute', reroute });
        canvas.ds.scale = 1;
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.WireHitRadius', 12);
        try {
            expect(canvas.hitTest(...off10)).toMatchObject({ kind: 'wire', link });
        } finally { LiteGraph.settings.reset('LiteGraph.Canvas.Reroute.WireHitRadius'); }
        expect(LiteGraph.settings.getDefinition('LiteGraph.Canvas.Reroute.WireHitRadius')).toMatchObject({ type: 'number', unit: 'px', default: 6 });
    });

    test('a hover over 100 drawn links stays under a millisecond', () => {
        const { graph, canvas } = setup();
        for (let i = 0; i < 100; i++) {
            const a = LiteGraph.createNode('re/src'); a.pos = [0, i * 70]; a.size = [100, 50]; graph.add(a);
            const b = LiteGraph.createNode('re/dst'); b.pos = [900, ((i * 37) % 100) * 70]; b.size = [100, 50]; graph.add(b);
            const link = a.connect(0, b, 1);
            if (i % 3 === 0) graph.addReroute([450, i * 70 + 20], link);
        }
        canvas.visible_nodes = graph._nodes.slice();
        drawLinks(canvas);
        const hover = (i) => canvas.hitTest(200 + (i * 13) % 600, (i * 97) % 7000);
        for (let i = 0; i < 500; i++) hover(i); // wire samples are made on first use; let the JIT settle
        const runs = 1000;
        const start = performance.now();
        for (let i = 0; i < runs; i++) hover(i);
        expect((performance.now() - start) / runs).toBeLessThan(1); // about 0.3 ms in plain Node
    });
});

describe('R2 reroute gestures', () => {
    const history = (graph) => graph.history.actionHistoryVersions.length;
    let historyWas;
    beforeEach(() => { historyWas = LiteGraph.actionHistory_enabled; LiteGraph.actionHistory_enabled = true; });
    afterEach(() => {
        LiteGraph.actionHistory_enabled = historyWas;
        for (const id of ['LiteGraph.Canvas.Reroute.Drag', 'LiteGraph.Canvas.Reroute.DoubleClick']) LiteGraph.settings.reset(id);
    });
    const click = (canvas, x, y, extra = {}) => {
        canvas.processMouseDown(ev(x, y, extra));
        canvas.processMouseUp(ev(x, y, { ...extra, buttons: 0 }));
    };
    const doubleClick = (canvas, x, y) => { canvas.pointer.lastClick = null; click(canvas, x, y); click(canvas, x, y); };
    /** src feeds dst and a second input through a shared reroute (r1), then each link its own (r2, r3) */
    function fanOut() {
        const env = setup();
        const { graph, src, dst } = env;
        const other = LiteGraph.createNode('re/dst'); other.pos = [500, 400]; other.size = [160, 60]; graph.add(other);
        env.canvas.visible_nodes = graph._nodes.slice();
        const ab = src.connect(0, dst, 1);
        const ac = src.connect(0, other, 1);
        const r1 = graph.addReroute([300, 250], ab);
        graph.routeLink(ac, r1.id);
        const r2 = graph.addReroute([420, 200], ab);
        const r3 = graph.addReroute([420, 420], ac);
        graph.onGraphChanged({ action: 'seed', doSave: true }); // history has no empty baseline
        return { ...env, other, ab, ac, r1, r2, r3 };
    }

    test('a double click selects the chain through the reroute; the setting can make it remove it', () => {
        const { canvas, graph, r1, r2, r3 } = fanOut();
        doubleClick(canvas, ...r2.pos);
        expect(new Set(canvas.selectedItems)).toEqual(new Set([r1, r2]));
        expect(graph.reroutes.size).toBe(3);
        doubleClick(canvas, ...r1.pos); // the shared reroute: both links' chains
        expect(new Set(canvas.selectedItems)).toEqual(new Set([r1, r2, r3]));

        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.DoubleClick', 'remove');
        const before = history(graph);
        doubleClick(canvas, ...r3.pos);
        expect(graph.reroutes.has(r3.id)).toBe(false);
        expect(history(graph) - before).toBe(1);
    });

    test('the Drag setting swaps move and new link; Shift picks the other one', () => {
        const { canvas, graph, src, r2 } = fanOut();
        const extra = LiteGraph.createNode('re/dst'); extra.pos = [700, 600]; extra.size = [160, 60]; graph.add(extra);
        canvas.visible_nodes = graph._nodes.slice();
        const target = extra.getConnectionPos(true, 1);

        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.Drag', 'link');
        drag(canvas, [[...r2.pos], [440, 220], target]);
        const created = graph.links[extra.inputs[1].link];
        expect(created.origin_id).toBe(src.id);
        expect(created.parentId).toBe(r2.id);
        expect(Array.from(r2.pos)).toEqual([420, 200]);

        drag(canvas, [[420, 200], [430, 210], [450, 230]], { shiftKey: true }); // Shift: move
        expect(Array.from(r2.pos)).toEqual([450, 230]);
    });

    test('Alt+click removes one reroute and keeps its links, as one undo step', () => {
        const { canvas, graph, ab, r1, r2 } = fanOut();
        const before = history(graph);
        canvas.pointer.lastClick = null;
        click(canvas, ...r2.pos, { altKey: true });
        expect(graph.reroutes.has(r2.id)).toBe(false);
        expect(graph.getRerouteChain(graph.links[ab.id]).map((r) => r.id)).toEqual([r1.id]);
        expect(history(graph) - before).toBe(1);
        graph.actionHistoryBack();
        expect(graph.reroutes.has(r2.id)).toBe(true);
    });

    test('Delete removes selected reroutes and keeps links; Shift+Delete removes the links through them too', () => {
        const { canvas, graph, dst, other, ab, ac, r1, r2, r3 } = fanOut();
        canvas.selectItem(r2);
        LiteGraph.commands.execute('litegraph.edit.delete', LiteGraph.commands.contextFor(canvas));
        expect(graph.reroutes.has(r2.id)).toBe(false);
        expect(graph.links[ab.id]).toBeTruthy();

        canvas.selectItem(graph.reroutes.get(r3.id));
        const before = history(graph);
        LiteGraph.commands.execute('litegraph.edit.deleteWithLinks', LiteGraph.commands.contextFor(canvas));
        expect(graph.links[ac.id]).toBeUndefined();
        expect(other.inputs[1].link).toBeNull();
        expect(graph.reroutes.has(r3.id)).toBe(false);
        expect(graph.reroutes.has(r1.id)).toBe(true); // still used by the other link
        expect(dst.inputs[1].link).toBe(ab.id);
        expect(graph.floating_links.size).toBe(0);
        expect(history(graph) - before).toBe(1);
        expect(LiteGraph.keybindings?.list?.().some?.((b) => b.combo === 'shift+delete' && b.commandId === 'litegraph.edit.deleteWithLinks') ?? true).toBe(true);
    });

    test('the settings are structured options in the Canvas / Reroute group', () => {
        const defs = LiteGraph.settings.list('LiteGraph.Canvas.Reroute.');
        // the core keeps the hit radii; the reroute extension adds the rest, in its own order
        expect(defs.map((d) => d.id)).toEqual([
            'LiteGraph.Canvas.Reroute.WireHitRadius', 'LiteGraph.Canvas.Reroute.HitRadius',
            'LiteGraph.Canvas.Reroute.LinkMarkers', 'LiteGraph.Canvas.Reroute.Menu', 'LiteGraph.Canvas.Reroute.HoverCard',
            'LiteGraph.Canvas.Reroute.Drag', 'LiteGraph.Canvas.Reroute.FloatingDrag', 'LiteGraph.Canvas.Reroute.DoubleClick', 'LiteGraph.Canvas.Reroute.AltClick',
            'LiteGraph.Canvas.Reroute.DropOnReroute', 'LiteGraph.Canvas.Reroute.WireDrag', 'LiteGraph.Canvas.Reroute.MarkerDrag', 'LiteGraph.Canvas.Reroute.WireDoubleClick',
            'LiteGraph.Canvas.Reroute.WireMenu', 'LiteGraph.Canvas.Reroute.NodeOnWire', 'LiteGraph.Canvas.Reroute.Waypoints',
            'LiteGraph.Canvas.Reroute.WaypointKey', 'LiteGraph.Canvas.Reroute.ClickToConnectClick',
            'LiteGraph.Canvas.Reroute.ReleaseMenuReroute', 'LiteGraph.Canvas.Reroute.MenuNodeRoute',
            'LiteGraph.Canvas.Reroute.StraightenTo', 'LiteGraph.Canvas.Reroute.Shape', 'LiteGraph.Canvas.Reroute.RingSize', 'LiteGraph.Canvas.Reroute.Tangents',
            'LiteGraph.Canvas.Reroute.ChainHover', 'LiteGraph.Canvas.Reroute.FloatingHint', 'LiteGraph.Canvas.Reroute.Nub',
        ]);
        expect(LiteGraph.settings.getDefinition('LiteGraph.Canvas.Reroute.Drag')).toMatchObject({ type: 'combo', default: 'move' });
        expect(() => LiteGraph.settings.set('LiteGraph.Canvas.Reroute.Drag', 'fly')).toThrow(RangeError);
    });
});

describe('R3 dropping a link on a reroute', () => {
    const history = (graph) => graph.history.actionHistoryVersions.length;
    let historyWas;
    beforeAll(() => {
        class Str { constructor() { this.addOutput('s', 'string'); } }
        LiteGraph.registerNodeType('re/str', Str);
    });
    beforeEach(() => { historyWas = LiteGraph.actionHistory_enabled; LiteGraph.actionHistory_enabled = true; });
    afterEach(() => { LiteGraph.actionHistory_enabled = historyWas; });
    const add = (graph, canvas, type, x, y) => {
        const n = LiteGraph.createNode(type); n.pos = [x, y]; n.size = [160, 60]; graph.add(n);
        canvas.visible_nodes = graph._nodes.slice();
        return n;
    };
    /** src -> dst through r1 (shared) and r2; src -> other through r1 */
    function routed() {
        const env = setup();
        const { graph, canvas, src, dst } = env;
        const other = add(graph, canvas, 're/dst', 500, 400);
        const ab = src.connect(0, dst, 1);
        const ac = src.connect(0, other, 1);
        const r1 = graph.addReroute([300, 250], ab);
        graph.routeLink(ac, r1.id);
        const r2 = graph.addReroute([420, 200], ab);
        graph.onGraphChanged({ action: 'seed', doSave: true });
        const events = [];
        canvas.events?.on?.('link-drag-end', (e) => events.push(e.detail));
        return { ...env, other, ab, ac, r1, r2, events };
    }
    const chainIds = (graph, link) => graph.getRerouteChain(link).map((r) => r.id);

    test('from a free input: it is fed by the reroute\'s source, routed through it, in one undo step', () => {
        const { graph, canvas, src, r1, r2 } = routed();
        const third = add(graph, canvas, 're/dst', 700, 600);
        const before = history(graph);
        const inp = third.getConnectionPos(true, 1);
        drag(canvas, [inp, [inp[0] - 40, inp[1]], [...r2.pos]]);
        const made = graph.links[third.inputs[1].link];
        expect(made.origin_id).toBe(src.id);
        expect(chainIds(graph, made)).toEqual([r1.id, r2.id]);
        expect(history(graph) - before).toBe(1);
        graph.actionHistoryBack();
        expect(graph.getNodeById(third.id).inputs[1].link).toBeNull();
    });

    test('from another output: every link through the reroute is rewired, keeping its route', () => {
        const { graph, canvas, dst, other, ab, ac, r1, r2, events } = routed();
        const src2 = add(graph, canvas, 're/src', 100, 600);
        const out = src2.getConnectionPos(false, 0);
        const before = history(graph);
        drag(canvas, [out, [out[0] + 40, out[1]], [...r1.pos]]);
        const toDst = graph.links[dst.inputs[1].link];
        const toOther = graph.links[other.inputs[1].link];
        expect([toDst.origin_id, toOther.origin_id]).toEqual([src2.id, src2.id]);
        expect(chainIds(graph, toDst)).toEqual([r1.id, r2.id]);
        expect(chainIds(graph, toOther)).toEqual([r1.id]);
        expect(graph.links[ab.id]).toBeUndefined();
        expect(graph.links[ac.id]).toBeUndefined();
        expect(graph.floating_links.size).toBe(0);
        expect(history(graph) - before).toBe(1);
        expect(events.at(-1)).toMatchObject({ outcome: 'connected', target: graph.reroutes.get(r1.id) });
    });

    test('a type that does not fit is refused with a reason, and nothing changes', () => {
        const { graph, canvas, ab, r1, events } = routed();
        const str = add(graph, canvas, 're/str', 100, 600);
        const plan = canvas.linkConnector.startFromOutput(str, 0).planRerouteDrop(r1, graph);
        expect(plan).toMatchObject({ ok: false, count: 0 });
        expect(plan.reason).toMatch(/string/);
        canvas.linkConnector.cancel();
        const notices = jest.spyOn(canvas, 'showExecutionNotice').mockImplementation(() => {});
        const out = str.getConnectionPos(false, 0);
        const before = history(graph);
        drag(canvas, [out, [out[0] + 40, out[1]], [...r1.pos]]);
        expect(graph.links[ab.id]).toBeTruthy();
        expect(history(graph)).toBe(before);
        expect(notices).toHaveBeenCalledWith(expect.stringMatching(/string/), 2500);
        expect(events.at(-1)).toMatchObject({ outcome: 'rejected', reason: expect.stringMatching(/string/) });
    });

    test('a floating chain left on an input becomes a link again when an output is dropped on it', () => {
        const { graph, canvas, src, dst, other, r2 } = routed();
        other.disconnectInput(1);
        src.disconnectOutput(0); // the dst link goes from the output side: its chain stays on dst
        const [floating] = graph.floating_links.values();
        expect(floating).toMatchObject({ origin_id: -1, target_id: dst.id });
        const src2 = add(graph, canvas, 're/src', 100, 600);
        const out = src2.getConnectionPos(false, 0);
        drag(canvas, [out, [out[0] + 40, out[1]], [...r2.pos]]);
        const made = graph.links[dst.inputs[1].link];
        expect(made.origin_id).toBe(src2.id);
        expect(made.parentId).toBe(floating.parentId);
        expect(graph.floating_links.size).toBe(0);
    });

    test('a moved link dropped on a reroute its own output feeds is refused and goes back with its route', () => {
        const { graph, canvas, src, dst, ab, r1, r2 } = routed();
        canvas.showExecutionNotice = () => {};
        const inp = dst.getConnectionPos(true, 1);
        drag(canvas, [inp, [inp[0] - 40, inp[1]], [...r1.pos]], { shiftKey: true });
        const back = graph.links[dst.inputs[1].link];
        expect(back.origin_id).toBe(src.id);
        expect(chainIds(graph, back)).toEqual([r1.id, r2.id]);
        expect(canvas.linkConnector.lastRefusal).toMatch(/already feeds/);
        expect(graph.isInTransaction).toBeFalsy();
        expect(ab.id).toBeDefined();
    });

    test('while dragging over a reroute the canvas knows what a drop would do', () => {
        const { graph, canvas, r1 } = routed();
        const src2 = add(graph, canvas, 're/src', 100, 600);
        const out = src2.getConnectionPos(false, 0);
        canvas.pointer.lastClick = null;
        canvas.processMouseDown(ev(out[0], out[1]));
        canvas.processMouseMove(ev(out[0] + 40, out[1]));
        canvas.processMouseMove(ev(...r1.pos));
        expect(canvas._linkDropTarget?.state ?? null).toMatchObject({ reroute: r1, ok: true, count: 2, reason: 'Rewire 2 links to this output' });
        const ctx = { save() {}, restore() {}, beginPath() {}, arc: jest.fn(), fill() {}, stroke() {}, setLineDash() {}, fillText: jest.fn() };
        canvas._drawOverlays(ctx);
        expect(ctx.fillText).toHaveBeenCalledWith('Rewire 2 links to this output', r1.pos[0], r1.pos[1] - 17);
        canvas.processMouseMove(ev(800, 50));
        expect(canvas._linkDropTarget?.state ?? null).toBeNull();
        canvas.processMouseUp(ev(800, 50, { buttons: 0 }));
    });
});

describe('R4 adding reroutes on a wire', () => {
    const history = (graph) => graph.history.actionHistoryVersions.length;
    let historyWas;
    beforeEach(() => { historyWas = LiteGraph.actionHistory_enabled; LiteGraph.actionHistory_enabled = true; });
    afterEach(() => {
        LiteGraph.actionHistory_enabled = historyWas;
        for (const id of ['LiteGraph.Canvas.Reroute.WireDrag', 'LiteGraph.Canvas.Reroute.NodeOnWire']) LiteGraph.settings.reset(id);
    });
    const ids = (graph, link) => graph.getRerouteChain(link).map((r) => r.id);
    const wirePoint = (canvas, link, segment, t) => {
        const hit = canvas._wireHits.find((h) => h.link === link && h.segment === segment);
        return hit.router.point(hit.rl, t);
    };
    const click = (canvas, x, y, extra = {}) => {
        canvas.processMouseDown(ev(x, y, extra));
        canvas.processMouseUp(ev(x, y, { ...extra, buttons: 0 }));
    };
    /** src -> dst through r1, r2 */
    function routed() {
        const env = setup();
        const link = env.src.connect(0, env.dst, 1);
        const r1 = env.graph.addReroute([300, 300], link);
        const r2 = env.graph.addReroute([420, 260], link);
        env.graph.onGraphChanged({ action: 'seed', doSave: true });
        drawLinks(env.canvas);
        return { ...env, link, r1, r2 };
    }

    test('addReroute puts the new reroute in the asked segment; a shared one carries it to its other links', () => {
        const { graph, src, dst, link, r1, r2 } = routed();
        const a = graph.addReroute([200, 300], link, { segment: 0 });
        expect(ids(graph, link)).toEqual([a.id, r1.id, r2.id]);
        const b = graph.addReroute([360, 280], link, { segment: 2 });
        expect(ids(graph, link)).toEqual([a.id, r1.id, b.id, r2.id]);
        const c = graph.addReroute([480, 200], link);
        expect(ids(graph, link)).toEqual([a.id, r1.id, b.id, r2.id, c.id]);
        const other = LiteGraph.createNode('re/dst'); graph.add(other);
        const second = src.connect(0, other, 1);
        graph.routeLink(second, r1.id); // shares a and r1
        const d = graph.addReroute([150, 300], link, { segment: 0 });
        expect(ids(graph, second)).toEqual([d.id, a.id, r1.id]);
        expect(dst.inputs[1].link).toBe(link.id);
    });

    test('a double click on a wire adds a reroute in that segment, selected, as one undo step', () => {
        const { graph, canvas, link, r1, r2 } = routed();
        const [x, y] = wirePoint(canvas, link, 1, 0.5); // between r1 and r2
        const before = history(graph);
        canvas.pointer.lastClick = null;
        click(canvas, x, y);
        click(canvas, x, y);
        const chain = ids(graph, link);
        expect(chain).toHaveLength(3);
        expect([chain[0], chain[2]]).toEqual([r1.id, r2.id]);
        const added = graph.reroutes.get(chain[1]);
        expect(added.pos[0]).toBeCloseTo(x, -1);
        expect(canvas.selectedItems).toEqual([added]);
        expect(history(graph) - before).toBe(1);
        graph.actionHistoryBack();
        expect(graph.reroutes.size).toBe(2);
    });

    test('dragging a wire adds a reroute and drags it: one undo step (WireDrag reroute)', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.WireDrag', 'reroute');
        const { graph, canvas, link, r1 } = routed();
        const [x, y] = wirePoint(canvas, link, 0, 0.5); // origin -> r1
        const before = history(graph);
        drag(canvas, [[x, y], [x + 10, y + 20], [x + 30, y + 80]]);
        const chain = ids(graph, link);
        expect(chain).toHaveLength(3);
        expect(chain[1]).toBe(r1.id);
        const added = graph.reroutes.get(chain[0]);
        // placed at the nearest sampled point of the wire, then moved with the pointer
        expect(Math.hypot(added.pos[0] - (x + 30), added.pos[1] - (y + 80))).toBeLessThan(8);
        expect(history(graph) - before).toBe(1);
        expect(graph.isInTransaction).toBeFalsy();
        graph.actionHistoryBack();
        expect(graph.reroutes.size).toBe(2);
    });

    test('the centre marker: a drag adds a reroute in the last segment; Shift-drag moves the input end', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.LinkMarkers', 'last');
        const { graph, canvas, dst, link, r2 } = routed();
        const [mx, my] = link._pos;
        drag(canvas, [[mx, my], [mx + 10, my + 10], [mx + 20, my + 40]]);
        const chain = ids(graph, link);
        expect(chain[1]).toBe(r2.id);
        expect(chain).toHaveLength(3);
        drawLinks(canvas);
        const was = LiteGraph.release_link_on_empty_shows_menu;
        LiteGraph.release_link_on_empty_shows_menu = false;
        try {
            const [sx, sy] = graph.links[link.id]._pos;
            drag(canvas, [[sx, sy], [sx + 30, sy + 40], [sx + 60, sy + 300]], { shiftKey: true });
        } finally { LiteGraph.release_link_on_empty_shows_menu = was; }
        expect(dst.inputs[1].link).toBeNull();
    });

    test('WireDrag move-input moves the input end; off leaves the wire body to the canvas', () => {
        const { graph, canvas, dst, link } = routed();
        const [x, y] = wirePoint(canvas, link, 0, 0.5);
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.WireDrag', 'off');
        drag(canvas, [[x, y], [x + 10, y + 20], [x + 30, y + 80]]);
        expect(graph.reroutes.size).toBe(2);
        expect(dst.inputs[1].link).toBe(link.id);
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.WireDrag', 'move-input');
        canvas.ds.offset[0] = 0; canvas.ds.offset[1] = 0; // the drag above panned
        const was = LiteGraph.release_link_on_empty_shows_menu;
        LiteGraph.release_link_on_empty_shows_menu = false;
        try {
            drawLinks(canvas);
            drag(canvas, [[x, y], [x + 10, y + 20], [x + 30, y + 400]]);
        } finally { LiteGraph.release_link_on_empty_shows_menu = was; }
        expect(dst.inputs[1].link).toBeNull();
    });

    test('Alt+click on a wire deletes the link as one undo step', () => {
        const { graph, canvas, dst, link } = routed();
        const [x, y] = wirePoint(canvas, link, 0, 0.5);
        const before = history(graph);
        canvas.pointer.lastClick = null;
        click(canvas, x, y, { altKey: true });
        expect(dst.inputs[1].link).toBeNull();
        expect(history(graph) - before).toBe(1);
    });

    test('a right click on a wire opens the link menu with "Add reroute here" for that segment', () => {
        const { graph, canvas, link, r1, r2 } = routed();
        const [x, y] = wirePoint(canvas, link, 1, 0.5);
        const menu = jest.spyOn(canvas, 'showLinkMenu').mockImplementation(() => false);
        canvas.processContextMenu(null, { canvasX: x, canvasY: y, clientX: x, clientY: y, preventDefault() {} });
        expect(menu).toHaveBeenCalledWith(link, expect.anything(), expect.objectContaining({ segment: 1 }));
        const at = menu.mock.calls[0][2];
        const options = canvas.getLinkMenuOptions(link, at);
        expect(options.map((o) => o?.content).slice(0, 3)).toEqual(['Insert node…', 'Add reroute', 'Add reroute here']);
        options[2].callback();
        expect(ids(graph, link)).toEqual([r1.id, expect.any(Number), r2.id]);
        expect(canvas.getLinkMenuOptions(link).map((o) => o?.content)).not.toContain('Add reroute here');
    });

    test('NodeOnWire insert: a single unlinked node dropped on a wire goes into that link, where it was dropped', () => {
        const { graph, canvas, src, dst, link } = routed();
        const mid = LiteGraph.createNode('re/dst'); mid.pos = [200, 500]; mid.size = [120, 50]; graph.add(mid);
        canvas.visible_nodes = graph._nodes.slice();
        const [x, y] = wirePoint(canvas, link, 0, 0.5);
        const press = [mid.pos[0] + 60, mid.pos[1] + 30];
        drag(canvas, [press, [press[0] + 5, press[1] - 5], [x, y]]); // off by default: nothing
        expect(dst.inputs[1].link).toBe(link.id);
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.NodeOnWire', 'insert');
        mid.pos = [200, 500];
        canvas.deselectAllNodes();
        drawLinks(canvas);
        drag(canvas, [press, [press[0] + 5, press[1] - 5], [x, y]]);
        const into = graph.links[mid.inputs[1].link];
        const out = graph.links[dst.inputs[1].link];
        expect(into.origin_id).toBe(src.id);
        expect(out.origin_id).toBe(mid.id);
        // where it was dropped (alignment may snap it a few pixels), not moved to the link's middle
        expect(Math.abs(mid.pos[0] - (x - 60))).toBeLessThan(10);
        expect(Math.abs(mid.pos[1] - (y - 30))).toBeLessThan(10);
    });
});

describe('R5 waypoints while dragging a link', () => {
    const history = (graph) => graph.history.actionHistoryVersions.length;
    let historyWas, menuWas;
    beforeEach(() => {
        historyWas = LiteGraph.actionHistory_enabled; LiteGraph.actionHistory_enabled = true;
        menuWas = LiteGraph.release_link_on_empty_shows_menu; LiteGraph.release_link_on_empty_shows_menu = false;
    });
    afterEach(() => {
        LiteGraph.actionHistory_enabled = historyWas;
        LiteGraph.release_link_on_empty_shows_menu = menuWas;
        for (const id of ['LiteGraph.Canvas.Reroute.Waypoints', 'LiteGraph.Canvas.ClickToConnect']) LiteGraph.settings.reset(id);
    });
    const ids = (graph, link) => graph.getRerouteChain(link).map((r) => r.id);
    const key = (canvas, k, extra = {}) => canvas.processKey({ type: 'keydown', key: k, target: canvas.canvas,
        preventDefault() {}, stopImmediatePropagation() {}, ...extra });
    function seeded() {
        const env = setup();
        env.graph.onGraphChanged({ action: 'seed', doSave: true });
        env.out = env.src.getConnectionPos(false, 0);
        env.inB = env.dst.getConnectionPos(true, 1);
        return env;
    }
    /** press on `from`, then for each point: move there and press R (null: just move), release on `to` */
    function dragWithWaypoints(canvas, from, points, to) {
        canvas.pointer.lastClick = null;
        canvas.processMouseDown(ev(from[0], from[1]));
        const placed = [];
        for (const [x, y] of points) {
            canvas.processMouseMove(ev(x, y));
            key(canvas, 'r');
            placed.push([x, y]);
        }
        if (to) {
            canvas.processMouseMove(ev(to[0], to[1]));
            canvas.processMouseUp(ev(to[0], to[1], { buttons: 0 }));
        }
        return placed;
    }

    test('R drops waypoints from an output: the link runs through them in order, as one undo step', () => {
        const { graph, canvas, src, dst, out, inB } = seeded();
        const before = history(graph);
        dragWithWaypoints(canvas, out, [[300, 300], [380, 240], [440, 320]], inB);
        const link = graph.links[dst.inputs[1].link];
        expect(link?.origin_id).toBe(src.id);
        const chain = graph.getRerouteChain(link);
        expect(chain.map((r) => Array.from(r.pos))).toEqual([[300, 300], [380, 240], [440, 320]]);
        expect(graph.floating_links.size).toBe(0);
        expect(history(graph)).toBe(before + 1);
        graph.actionHistoryBack();
        expect(graph.getNodeById(dst.id).inputs[1].link).toBe(null);
        expect(graph.reroutes.size).toBe(0);
    });

    test('from an input: the first waypoint is nearest the input', () => {
        const { graph, canvas, src, dst, out, inB } = seeded();
        dragWithWaypoints(canvas, inB, [[440, 320], [300, 300]], out);
        const link = graph.links[dst.inputs[1].link];
        expect(link?.origin_id).toBe(src.id);
        expect(graph.getRerouteChain(link).map((r) => Array.from(r.pos))).toEqual([[300, 300], [440, 320]]);
    });

    test('Escape removes the waypoints of that drag and leaves no undo step', () => {
        const { graph, canvas, dst, out } = seeded();
        const before = history(graph);
        dragWithWaypoints(canvas, out, [[300, 300], [380, 240]], null);
        expect(graph.reroutes.size).toBe(2);
        expect(canvas.linkConnector.waypoints).toHaveLength(2);
        key(canvas, 'Escape');
        canvas.processMouseUp(ev(380, 240, { buttons: 0 }));
        expect(graph.reroutes.size).toBe(0);
        expect(dst.inputs[1].link).toBe(null);
        expect(history(graph)).toBe(before);
    });

    test('a waypoint under the pointer is not a drop target, and the preview runs through the waypoints', () => {
        const { graph, canvas, out } = seeded();
        dragWithWaypoints(canvas, out, [[300, 300]], null);
        canvas.processMouseMove(ev(302, 301));
        expect(canvas._linkDropTarget?.state ?? null).toBe(null);
        const render = jest.spyOn(canvas, 'renderLink');
        canvas.drawFrontCanvas();
        const from = render.mock.calls.map((call) => Array.from(call[1]).map(Math.round));
        expect(from).toContainEqual(Array.from(out).map(Math.round));
        expect(from).toContainEqual([300, 300]);
        key(canvas, 'Escape');
        canvas.processMouseUp(ev(302, 301, { buttons: 0 }));
        expect(graph.reroutes.size).toBe(0);
    });

    test('dropped on empty space, the waypoints stay as a floating chain on the output', () => {
        const { graph, canvas, src, out } = seeded();
        const before = history(graph);
        dragWithWaypoints(canvas, out, [[300, 300], [380, 240]], [450, 450]);
        expect(graph.reroutes.size).toBe(2);
        const [floating] = graph.floating_links.values();
        expect(floating).toMatchObject({ origin_id: src.id, origin_slot: 0, target_id: -1 });
        expect(graph.getRerouteChain(floating).map((r) => Array.from(r.pos))).toEqual([[300, 300], [380, 240]]);
        expect(history(graph)).toBe(before + 1);
        // and it saves as a ComfyUI floating link
        expect(json(graph.serialize()).floatingLinks).toHaveLength(1);
    });

    test('a held drop: a node connected from the menu takes the waypoint route', () => {
        const { graph, src, dst } = seeded();
        const before = history(graph);
        const connector = new LinkConnector();
        connector.startFromOutput(src, 0);
        const w1 = connector.addWaypoint([300, 300], graph);
        const w2 = connector.addWaypoint([380, 240], graph);
        const dropped = connector.dropOnEmpty({ hold: true });
        expect(dropped.route).toBe(w2.id);
        expect(dropped.held).toBeTruthy();
        const link = src.connect(0, dst, 1);
        dropped.held.settle(false, [link]);
        expect(ids(graph, link)).toEqual([w1.id, w2.id]);
        expect(graph.floating_links.size).toBe(0);
        expect(history(graph)).toBe(before + 1);
    });

    test('"Add reroute here" extends the dropped route and keeps it as a floating chain', () => {
        const { graph, src, dst } = seeded();
        const connector = new LinkConnector();
        connector.startFromInput(dst, 1);
        const w1 = connector.addWaypoint([440, 320], graph);
        const dropped = connector.dropOnEmpty();
        const extra = LinkConnector.addRerouteToDropped(graph, dropped, [300, 300]);
        expect(dropped.keep).toBe(true);
        const [floating] = graph.floating_links.values();
        expect(floating).toMatchObject({ target_id: dst.id, target_slot: 1, origin_id: -1 });
        expect(graph.getRerouteChain(floating).map((r) => r.id)).toEqual([extra.id, w1.id]);
        // without waypoints it starts a chain
        const plain = new LinkConnector();
        plain.startFromOutput(src, 0);
        const d2 = plain.dropOnEmpty();
        const r = LinkConnector.addRerouteToDropped(graph, d2, [200, 400]);
        const chains = [...graph.floating_links.values()].map((f) => graph.getRerouteChain(f).map((x) => x.id));
        expect(chains).toContainEqual([r.id]);
    });

    test('the release menu offers "Add reroute here"', () => {
        LiteGraph.release_link_on_empty_shows_menu = true;
        const { graph, canvas, src, out } = seeded();
        drag(canvas, [out, [450, 450]]);
        const item = [...document.querySelectorAll('.litemenu-entry')].find((el) => el.textContent === 'Add reroute here');
        expect(item).toBeTruthy();
        item.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
        const [floating] = graph.floating_links.values();
        expect(floating).toMatchObject({ origin_id: src.id, origin_slot: 0 });
        expect(graph.getRerouteChain(floating).map((r) => Array.from(r.pos))).toEqual([[450, 450]]);
    });

    test('dropped on a reroute, the waypoints join its route (tap from an input)', () => {
        const { graph, canvas, src, dst, out } = seeded();
        const tapped = src.connect(0, dst, 1);
        const r = graph.addReroute([300, 200], tapped);
        const other = LiteGraph.createNode('re/dst'); other.pos = [500, 400]; other.size = [160, 60]; graph.add(other);
        canvas.visible_nodes = graph._nodes.slice();
        const inB2 = other.getConnectionPos(true, 1);
        dragWithWaypoints(canvas, inB2, [[420, 420]], r.pos);
        const link = graph.links[other.inputs[1].link];
        expect(link?.origin_id).toBe(src.id);
        expect(graph.getRerouteChain(link).map((x) => x.id)).toEqual([r.id, graph.getRerouteChain(link)[1].id]);
        expect(Array.from(graph.getRerouteChain(link)[1].pos)).toEqual([420, 420]);
        expect(ids(graph, tapped)).toEqual([r.id]);
        void out;
    });

    test('click to connect: a click on empty canvas drops a waypoint; a double click ends the link there', () => {
        const { graph, canvas, src, out, inB, dst } = seeded();
        const click = (x, y) => {
            canvas.processMouseDown(ev(x, y));
            canvas.processMouseUp(ev(x, y, { buttons: 0 }));
        };
        canvas.pointer.lastClick = null;
        click(out[0], out[1]); // picks up a wire
        expect(canvas.linkConnector.isConnecting).toBe(true);
        canvas.pointer.lastClick = null;
        click(300, 300);
        canvas.pointer.lastClick = null;
        click(380, 240);
        expect(canvas.linkConnector.waypoints).toHaveLength(2);
        canvas.pointer.lastClick = null;
        click(inB[0], inB[1]);
        const link = graph.links[dst.inputs[1].link];
        expect(graph.getRerouteChain(link).map((r) => Array.from(r.pos))).toEqual([[300, 300], [380, 240]]);

        canvas.pointer.lastClick = null;
        click(out[0], out[1]);
        canvas.pointer.lastClick = null;
        click(250, 500);
        click(250, 500); // double click: no waypoint there, the link ends on empty space
        expect(canvas.linkConnector.isConnecting).toBe(false);
        const chains = [...graph.floating_links.values()].filter((f) => f.origin_id === src.id).map((f) => graph.getRerouteChain(f).map((r) => Array.from(r.pos)));
        expect(chains).toEqual([]);
    });

    test('setting Waypoints off: R does nothing', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.Waypoints', false);
        const { graph, canvas, dst, out, inB } = seeded();
        dragWithWaypoints(canvas, out, [[300, 300]], inB);
        expect(graph.reroutes.size).toBe(0);
        expect(dst.inputs[1].link).not.toBe(null);
    });
});

describe('every reroute behaviour can be switched off or changed (settings)', () => {
    let menuWas;
    const ids = ['WaypointKey', 'ClickToConnectClick', 'WireDoubleClick', 'WireMenu', 'AltClick', 'DropOnReroute', 'ReleaseMenuReroute', 'MenuNodeRoute', 'Waypoints']
        .map((name) => 'LiteGraph.Canvas.Reroute.' + name);
    beforeEach(() => { menuWas = LiteGraph.release_link_on_empty_shows_menu; LiteGraph.release_link_on_empty_shows_menu = false; });
    afterEach(() => { LiteGraph.release_link_on_empty_shows_menu = menuWas; for (const id of ids) LiteGraph.settings.reset(id); });
    const key = (canvas, k) => canvas.processKey({ type: 'keydown', key: k, target: canvas.canvas, preventDefault() {}, stopImmediatePropagation() {} });
    const click = (canvas, x, y, extra = {}) => {
        canvas.pointer.lastClick = null;
        canvas.processMouseDown(ev(x, y, extra));
        canvas.processMouseUp(ev(x, y, { ...extra, buttons: 0 }));
    };
    const offWire = (canvas, link) => {
        const hit = canvas._wireHits.find((h) => h.link === link);
        return hit.router.point(hit.rl, 0.3); // away from the centre marker
    };

    test('every Canvas / Reroute setting has a name, a tooltip, a type and a valid default', () => {
        for (const def of LiteGraph.settings.list('LiteGraph.Canvas.Reroute.')) {
            expect(def.name?.length).toBeGreaterThan(3);
            expect(def.tooltip?.length).toBeGreaterThan(20);
            expect(['boolean', 'combo', 'number', 'text']).toContain(def.type ?? typeof def.default);
            if (def.type === 'combo') {
                const values = def.options.map((o) => o.value ?? o);
                expect(values).toContain(def.default);
                for (const option of def.options) expect(typeof (option.text ?? option)).toBe('string');
            }
        }
    });

    test('WaypointKey: another key, or none', () => {
        const { graph, canvas, src } = setup();
        const out = src.getConnectionPos(false, 0);
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.WaypointKey', 'Insert');
        canvas.processMouseDown(ev(out[0], out[1]));
        canvas.processMouseMove(ev(300, 300));
        key(canvas, 'r');
        expect(graph.reroutes.size).toBe(0);
        key(canvas, 'Insert');
        expect(graph.reroutes.size).toBe(1);
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.WaypointKey', '');
        canvas.processMouseMove(ev(350, 300));
        key(canvas, 'Insert');
        expect(graph.reroutes.size).toBe(1);
        key(canvas, 'Escape');
        canvas.processMouseUp(ev(350, 300, { buttons: 0 }));
        expect(graph.reroutes.size).toBe(0);
    });

    test('ClickToConnectClick end: a click on empty canvas ends the link there', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.ClickToConnectClick', 'end');
        const { graph, canvas, src } = setup();
        const out = src.getConnectionPos(false, 0);
        click(canvas, out[0], out[1]);
        expect(canvas.linkConnector.isConnecting).toBe(true);
        click(canvas, 300, 300);
        expect(canvas.linkConnector.isConnecting).toBe(false);
        expect(graph.reroutes.size).toBe(0);
    });

    test('WireDoubleClick, AltClick and WireMenu off leave the wire to the canvas', () => {
        const { graph, canvas, src, dst } = setup();
        const link = src.connect(0, dst, 1);
        drawLinks(canvas);
        const [x, y] = offWire(canvas, link);
        for (const id of ['WireDoubleClick', 'AltClick', 'WireMenu']) LiteGraph.settings.set('LiteGraph.Canvas.Reroute.' + id, false);
        click(canvas, x, y, { altKey: true });
        expect(graph.links[link.id]).toBe(link);
        canvas.processMouseDown(ev(x, y)); canvas.processMouseUp(ev(x, y, { buttons: 0 }));
        canvas.processMouseDown(ev(x, y)); canvas.processMouseUp(ev(x, y, { buttons: 0 }));
        expect(graph.reroutes.size).toBe(0);
        const linkMenu = jest.spyOn(canvas, 'showLinkMenu').mockImplementation(() => {});
        try { canvas.processContextMenu(null, ev(x, y, { button: 2, canvasX: x, canvasY: y })); } catch { /* the canvas menu needs a full DOM */ }
        expect(linkMenu).not.toHaveBeenCalled();
    });

    test('AltClick off: Alt+click on a reroute keeps it', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.AltClick', false);
        const { graph, canvas, src, dst } = setup();
        const link = src.connect(0, dst, 1);
        const r = graph.addReroute([300, 300], link);
        click(canvas, 300, 300, { altKey: true });
        expect(graph.reroutes.has(r.id)).toBe(true);
    });

    test('DropOnReroute off: a link dropped on a reroute is a drop on empty space', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.DropOnReroute', false);
        const { graph, canvas, src, dst } = setup();
        const link = src.connect(0, dst, 1);
        const r = graph.addReroute([300, 300], link);
        const other = LiteGraph.createNode('re/dst'); other.pos = [500, 400]; other.size = [160, 60]; graph.add(other);
        canvas.visible_nodes = graph._nodes.slice();
        drag(canvas, [other.getConnectionPos(true, 1), [400, 350], [...r.pos]]);
        expect(other.inputs[1].link).toBe(null);
        expect(canvas._linkDropTarget?.state ?? null).toBe(null);
    });

    test('ReleaseMenuReroute off: no "Add reroute here" entry', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.ReleaseMenuReroute', false);
        const { canvas, src, dst } = setup();
        src.connect(0, dst, 1);
        const menu = jest.spyOn(LiteGraph, 'ContextMenu').mockImplementation(() => {});
        canvas.showLinkReleaseAction('context-menu', { node: src, output: src.outputs[0] }, ev(300, 300));
        const [items] = menu.mock.calls[0];
        expect(items.filter(Boolean).map((i) => i.content)).not.toContain('Add reroute here');
    });

    test('MenuNodeRoute off: a node connected from the release menu gets a direct link; the waypoints stay floating', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.MenuNodeRoute', false);
        LiteGraph.release_link_on_empty_shows_menu = true;
        const { graph, canvas, src, dst } = setup();
        const out = src.getConnectionPos(false, 0);
        const shown = jest.spyOn(canvas, 'showLinkReleaseAction').mockImplementation(function () { this._linkReleaseShown = true; return true; });
        canvas.processMouseDown(ev(out[0], out[1]));
        canvas.processMouseMove(ev(300, 300));
        key(canvas, 'r');
        canvas.processMouseMove(ev(420, 420));
        canvas.processMouseUp(ev(420, 420, { buttons: 0 }));
        expect(shown).toHaveBeenCalled();
        expect(canvas._heldMove).toBeTruthy();
        const link = src.connect(0, dst, 1); // what the menu would do
        canvas._heldMove.finish(); // the menu closed
        expect(link.parentId).toBeUndefined();
        expect(graph.floating_links.size).toBe(1);
    });
});

describe('R5b the reroute extension switched off: the core keeps basic, compatible reroutes', () => {
    const NAME = 'litegraph.reroutes';
    let menuWas, historyWas;
    beforeEach(() => {
        menuWas = LiteGraph.release_link_on_empty_shows_menu; LiteGraph.release_link_on_empty_shows_menu = false;
        historyWas = LiteGraph.actionHistory_enabled; LiteGraph.actionHistory_enabled = true;
        expect(LiteGraph.extensions.setEnabled(NAME, false)).toBe(true);
    });
    afterEach(() => {
        LiteGraph.release_link_on_empty_shows_menu = menuWas;
        LiteGraph.actionHistory_enabled = historyWas;
        LiteGraph.extensions.setEnabled(NAME, true);
        LiteGraph.settings.reset('LiteGraph.Canvas.Reroute.DoubleClick');
    });
    const click = (canvas, x, y, extra = {}) => {
        canvas.processMouseDown(ev(x, y, extra));
        canvas.processMouseUp(ev(x, y, { ...extra, buttons: 0 }));
    };
    const doubleClick = (canvas, x, y) => { canvas.pointer.lastClick = null; click(canvas, x, y); click(canvas, x, y); };
    const key = (canvas, k) => canvas.processKey({ type: 'keydown', key: k, target: canvas.canvas, preventDefault() {}, stopImmediatePropagation() {} });
    const wireAt = (canvas, link, t = 0.3) => {
        const hit = canvas._wireHits.find((h) => h.link === link);
        return hit.router.point(hit.rl, t);
    };
    function routed() {
        const env = setup();
        const link = env.src.connect(0, env.dst, 1);
        const r = env.graph.addReroute([300, 300], link);
        drawLinks(env.canvas);
        return { ...env, link, r };
    }

    test('the extension is a toggleable one with an enable setting, and switching it off is a setting', () => {
        expect(LiteGraph.extensions.isEnabled(NAME)).toBe(false);
        expect(LiteGraph.settings.get('LiteGraph.Extensions.litegraph.reroutes.Enabled')).toBe(false);
        const def = LiteGraph.settings.getDefinition('LiteGraph.Extensions.litegraph.reroutes.Enabled');
        expect(def).toMatchObject({ type: 'boolean', default: true });
        expect(def.tooltip).toBeTruthy();
    });

    test('its settings leave the Settings tab and keep their stored values for when it comes back', () => {
        expect(LiteGraph.settings.list('LiteGraph.Canvas.Reroute.').map((d) => d.id)).toEqual([
            'LiteGraph.Canvas.Reroute.WireHitRadius', 'LiteGraph.Canvas.Reroute.HitRadius',
            'LiteGraph.Canvas.Reroute.LinkMarkers', 'LiteGraph.Canvas.Reroute.Menu', 'LiteGraph.Canvas.Reroute.HoverCard']);
        LiteGraph.extensions.setEnabled(NAME, true);
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.DoubleClick', 'none');
        LiteGraph.extensions.setEnabled(NAME, false);
        LiteGraph.extensions.setEnabled(NAME, true);
        expect(LiteGraph.settings.list('LiteGraph.Canvas.Reroute.')).toHaveLength(27);
        expect(LiteGraph.settings.get('LiteGraph.Canvas.Reroute.DoubleClick')).toBe('none');
        LiteGraph.extensions.setEnabled(NAME, false);
    });

    test('ComfyUI 0.4 and version 1 documents round trip unchanged', () => {
        const graph = new LGraph();
        const original = workflow04();
        expect(ComfyInterop.importWorkflow(graph, json(original)).error).toBe(false);
        const out = json(ComfyInterop.exportWorkflow(graph));
        expect(out.extra.reroutes).toEqual(original.extra.reroutes);
        expect(out.extra.linkExtensions).toEqual(original.extra.linkExtensions);
        expect(out.floatingLinks).toEqual(original.floatingLinks);
        const v1 = json(ComfyInterop.exportWorkflow(graph, { version: 1 }));
        const again = new LGraph();
        ComfyInterop.importWorkflow(again, v1);
        expect(json(ComfyInterop.exportWorkflow(again, { version: 1 }))).toEqual(v1);
        graph.clear(); again.clear();
    });

    test('reroutes load, save and draw; a drag moves one, a double click only selects', () => {
        const { graph, canvas, link, r } = routed();
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.DoubleClick', 'remove'); // an extension setting: ignored when off
        doubleClick(canvas, 300, 300);
        expect(graph.reroutes.has(r.id)).toBe(true);
        expect(canvas.selectedItems).toEqual([r]);
        canvas.pointer.lastClick = null;
        drag(canvas, [[300, 300], [310, 310], [330, 340]]);
        expect(Array.from(r.pos)).toEqual([330, 340]);
        expect(graph.getRerouteChain(link).map((x) => x.id)).toEqual([r.id]);
        const saved = json(graph.serialize());
        const again = new LGraph(); again.configure(saved);
        expect(again.reroutes.size).toBe(1);
    });

    test('Shift-drag from a reroute starts a new link from the output feeding it', () => {
        const { graph, canvas, src, r } = routed();
        const other = LiteGraph.createNode('re/dst'); other.pos = [500, 400]; other.size = [160, 60]; graph.add(other);
        canvas.visible_nodes = graph._nodes.slice();
        drag(canvas, [[300, 300], [320, 330], other.getConnectionPos(true, 1)], { shiftKey: true });
        const made = graph.links[other.inputs[1].link];
        expect(made.origin_id).toBe(src.id);
        expect(made.parentId).toBe(r.id);
    });

    test('Alt+click keeps a reroute; a wire double click or Alt+click changes nothing; a wire drag pans', () => {
        const { graph, canvas, dst, link, r } = routed();
        canvas.pointer.lastClick = null;
        click(canvas, 300, 300, { altKey: true });
        expect(graph.reroutes.has(r.id)).toBe(true);
        const [x, y] = wireAt(canvas, link);
        doubleClick(canvas, x, y);
        canvas.pointer.lastClick = null;
        click(canvas, x, y, { altKey: true });
        expect(graph.reroutes.size).toBe(1);
        expect(dst.inputs[1].link).toBe(link.id);
        const offset = Array.from(canvas.ds.offset);
        drag(canvas, [[x, y], [x + 10, y + 20], [x + 30, y + 80]]);
        expect(graph.reroutes.size).toBe(1);
        expect(Array.from(canvas.ds.offset)).not.toEqual(offset);
    });

    test('the centre marker: a click opens the link menu, a drag moves the target end', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.LinkMarkers', 'last');
        const { canvas, dst, link } = routed();
        const linkMenu = jest.spyOn(canvas, 'showLinkMenu').mockImplementation(() => false);
        const [mx, my] = link._pos;
        canvas.pointer.lastClick = null;
        click(canvas, mx, my);
        expect(linkMenu).toHaveBeenCalled();
        drawLinks(canvas);
        drag(canvas, [[mx, my], [mx + 30, my + 40], [mx + 60, my + 300]]);
        expect(dst.inputs[1].link).toBeNull();
    });

    test('a link dropped on a reroute is a drop on empty space; R adds no waypoint', () => {
        const { graph, canvas, r } = routed();
        const other = LiteGraph.createNode('re/dst'); other.pos = [500, 400]; other.size = [160, 60]; graph.add(other);
        canvas.visible_nodes = graph._nodes.slice();
        canvas.processMouseDown(ev(...other.getConnectionPos(true, 1)));
        canvas.processMouseMove(ev(400, 350));
        key(canvas, 'r');
        canvas.processMouseMove(ev(...r.pos));
        expect(canvas._linkDropTarget).toBeFalsy();
        canvas.processMouseUp(ev(...r.pos, { buttons: 0 }));
        expect(other.inputs[1].link).toBeNull();
        expect(graph.reroutes.size).toBe(1);
    });

    test('click to connect: a click on empty canvas ends the link, with no waypoint', () => {
        const { graph, canvas, src } = setup();
        const out = src.getConnectionPos(false, 0);
        canvas.pointer.lastClick = null;
        click(canvas, out[0], out[1]);
        expect(canvas.linkConnector.isConnecting).toBe(true);
        canvas.pointer.lastClick = null;
        click(canvas, 300, 300);
        expect(canvas.linkConnector.isConnecting).toBe(false);
        expect(graph.reroutes.size).toBe(0);
    });

    test('no "Add reroute here" in the link or release menus; Shift+Delete is inactive', () => {
        const { canvas, src, link } = routed();
        const at = { pos: wireAt(canvas, link), segment: 0 };
        expect(canvas.getLinkMenuOptions(link, at).filter(Boolean).map((o) => o.content)).not.toContain('Add reroute here');
        const menu = jest.spyOn(LiteGraph, 'ContextMenu').mockImplementation(() => {});
        canvas.showLinkReleaseAction('context-menu', { node: src, output: src.outputs[0] }, ev(300, 300));
        expect(menu.mock.calls[0][0].filter(Boolean).map((i) => i.content)).not.toContain('Add reroute here');
        expect(LiteGraph.extensions.isCommandInactive('litegraph.edit.deleteWithLinks')).toBe(true);
    });

    test('switched back on, the canvases made while it was off get the advanced gestures', () => {
        const { graph, canvas, link } = routed();
        LiteGraph.extensions.setEnabled(NAME, true);
        const [x, y] = wireAt(canvas, link);
        doubleClick(canvas, x, y);
        expect(graph.reroutes.size).toBe(2);
    });
});

describe('R5d fewer reroutes: the reroutes are the markers, a floating chain drag connects', () => {
    let menuWas;
    beforeEach(() => { menuWas = LiteGraph.release_link_on_empty_shows_menu; LiteGraph.release_link_on_empty_shows_menu = false; });
    afterEach(() => { LiteGraph.release_link_on_empty_shows_menu = menuWas; });
    const ids = (graph, link) => graph.getRerouteChain(link).map((r) => r.id);
    const wirePoint = (canvas, link, segment, t) => {
        const hit = canvas._wireHits.find((h) => h.link === link && h.segment === segment);
        return hit.router.point(hit.rl, t);
    };
    function routed() {
        const env = setup();
        const link = env.src.connect(0, env.dst, 1);
        const r1 = env.graph.addReroute([300, 300], link);
        const r2 = env.graph.addReroute([420, 260], link);
        drawLinks(env.canvas);
        return { ...env, link, r1, r2 };
    }
    /** src's output with a floating chain r1 -> r2 left by a disconnected input */
    function floatingFromOutput() {
        const env = routed();
        env.dst.disconnectInput(1);
        expect(env.graph.floating_links.size).toBe(1);
        const other = LiteGraph.createNode('re/dst'); other.pos = [600, 400]; other.size = [160, 60]; env.graph.add(other);
        env.canvas.visible_nodes = env.graph._nodes.slice();
        return { ...env, other };
    }

    test('a rerouted wire draws no centre circles; a direct link keeps its marker', () => {
        const { graph, canvas, src, link, r1, r2 } = routed();
        const arcs = [];
        const midpoints = () => arcs.filter(([x, y, r]) => r === 5 && ![r1, r2].some((rr) => rr.pos[0] === x && rr.pos[1] === y));
        const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] : (k === 'arc' ? (x, y, r) => arcs.push([Math.round(x), Math.round(y), r]) : () => ({ width: 0 })), set: (t, k, v) => { t[k] = v; return true; } });
        canvas.visible_area.set([-10000, -10000, 20000, 20000]);
        canvas.drawConnections(ctx);
        expect(midpoints()).toEqual([]); // only the reroutes themselves are circles
        expect(link._markerHidden).toBe(true);
        const other = LiteGraph.createNode('re/dst'); other.pos = [500, 500]; graph.add(other);
        const direct = src.connect(0, other, 1);
        arcs.length = 0;
        canvas.drawConnections(ctx);
        expect(direct._markerHidden).toBe(false);
        expect(midpoints()).toHaveLength(1);
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.LinkMarkers', 'all');
        arcs.length = 0;
        canvas.drawConnections(ctx);
        expect(midpoints()).toHaveLength(4); // 3 segments + the direct link
    });

    test('a drag on a wire pans and adds nothing; a double click adds one; the marker drag of a direct link adds one', () => {
        const { graph, canvas, src, dst, link } = routed();
        const [x, y] = wirePoint(canvas, link, 0, 0.5);
        const offset = Array.from(canvas.ds.offset);
        drag(canvas, [[x, y], [x + 10, y + 20], [x + 30, y + 80]]);
        expect(graph.reroutes.size).toBe(2);
        expect(Array.from(canvas.ds.offset)).not.toEqual(offset);
        canvas.ds.offset[0] = 0; canvas.ds.offset[1] = 0;
        drawLinks(canvas);
        const [dx, dy] = wirePoint(canvas, link, 0, 0.5);
        canvas.pointer.lastClick = null;
        for (let i = 0; i < 2; i++) { canvas.processMouseDown(ev(dx, dy)); canvas.processMouseUp(ev(dx, dy, { buttons: 0 })); }
        expect(graph.reroutes.size).toBe(3);
        const other = LiteGraph.createNode('re/dst'); other.pos = [500, 500]; other.size = [160, 60]; graph.add(other);
        canvas.visible_nodes = graph._nodes.slice();
        const direct = src.connect(0, other, 1);
        drawLinks(canvas);
        const [mx, my] = direct._pos;
        drag(canvas, [[mx, my], [mx + 10, my + 10], [mx + 20, my + 40]]);
        expect(ids(graph, graph.links[direct.id])).toHaveLength(1);
        expect(dst.inputs[1].link).toBe(link.id);
    });

    test('a right click on a reroute opens the link menu, with Select chain and Remove reroute', () => {
        const { graph, canvas, link, r1, r2 } = routed();
        const shown = jest.spyOn(LiteGraph, 'ContextMenu').mockImplementation(() => {});
        canvas.processContextMenu(null, { canvasX: r2.pos[0], canvasY: r2.pos[1], clientX: 0, clientY: 0, preventDefault() {} });
        const [items, options] = shown.mock.calls[0];
        expect(options.title).toBe('Reroute · link');
        const names = items.filter(Boolean).map((i) => i.content);
        expect(names.slice(0, 2)).toEqual(['Insert node…', 'Add reroute']);
        expect(names).not.toContain('Add reroute here');
        expect(names).toEqual(expect.arrayContaining(['Remove reroutes', 'Delete link', 'Select chain', 'Remove reroute']));
        items.find((i) => i?.content === 'Remove reroute').callback();
        expect(ids(graph, link)).toEqual([r1.id]);

        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.Menu', false);
        shown.mockClear();
        const canvasMenu = jest.spyOn(canvas, 'showRerouteMenu');
        try { canvas.processContextMenu(null, { canvasX: r1.pos[0], canvasY: r1.pos[1], clientX: 0, clientY: 0, preventDefault() {} }); } catch { /* the canvas menu needs a full DOM */ }
        expect(canvasMenu).not.toHaveBeenCalled();
    });

    test('a shared reroute: one submenu per link', () => {
        const { graph, canvas, src, r1 } = routed();
        const other = LiteGraph.createNode('re/dst'); other.title = 'Other'; graph.add(other);
        const second = src.connect(0, other, 1);
        graph.routeLink(second, r1.id);
        const items = canvas.getRerouteMenuOptions(r1);
        const links = items.filter((i) => i?.has_submenu);
        expect(links).toHaveLength(2);
        expect(links[1].content).toBe('Link to Other.b');
        expect(links[1].submenu.options.filter(Boolean).map((i) => i.content)).toContain('Delete link');
    });

    test('hovering a reroute shows the card of its link', () => {
        const { canvas, link, r1 } = routed();
        canvas.processMouseMove(ev(...r1.pos, { buttons: 0 }));
        expect(canvas.over_link_center).toBe(link);
        expect(canvas.over_link_reroute).toBe(r1);
        canvas._startLinkDrag(() => true);
        expect(canvas.over_link_reroute).toBeNull();
        canvas.linkConnector.reset?.();
        canvas.processMouseMove(ev(...r1.pos, { buttons: 0 }));
        expect(canvas.over_link_reroute).toBe(r1);
        canvas.processMouseMove(ev(900, 700, { buttons: 0 }));
        expect(canvas.over_link_center).toBeNull();
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.HoverCard', false);
        canvas.processMouseMove(ev(...r1.pos, { buttons: 0 }));
        expect(canvas.over_link_center).toBeNull();
    });

    test('dragging a floating chain from an output connects to an input through the whole chain', () => {
        const { graph, canvas, src, other, r1, r2 } = floatingFromOutput();
        drag(canvas, [[...r1.pos], [400, 350], other.getConnectionPos(true, 1)]);
        const made = graph.links[other.inputs[1].link];
        expect(made.origin_id).toBe(src.id);
        expect(ids(graph, made)).toEqual([r1.id, r2.id]);
        expect(graph.floating_links.size).toBe(0);
        expect(Array.from(r1.pos)).toEqual([300, 300]); // not moved
    });

    test('connect-here: only the chain up to the dragged reroute; move: drags it', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.FloatingDrag', 'connect-here');
        const { graph, canvas, other, r1 } = floatingFromOutput();
        drag(canvas, [[...r1.pos], [400, 350], other.getConnectionPos(true, 1)]);
        expect(ids(graph, graph.links[other.inputs[1].link])).toEqual([r1.id]);

        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.FloatingDrag', 'move');
        const env = floatingFromOutput();
        drag(env.canvas, [[...env.r2.pos], [430, 270], [450, 290]]);
        expect(Array.from(env.r2.pos)).toEqual([450, 290]);
    });

    test('dragging a floating chain on an input connects it from an output', () => {
        const { graph, canvas, src, dst, link, r1, r2 } = routed();
        src.disconnectOutput(0);
        expect(dst.inputs[1].link).toBeNull();
        expect(graph.floating_links.size).toBe(1);
        const source = LiteGraph.createNode('re/src'); source.pos = [100, 400]; source.size = [160, 60]; graph.add(source);
        canvas.visible_nodes = graph._nodes.slice();
        drag(canvas, [[...r2.pos], [300, 380], source.getConnectionPos(false, 0)]);
        const made = graph.links[dst.inputs[1].link];
        expect(made?.origin_id).toBe(source.id);
        expect(ids(graph, made)).toEqual([r1.id, r2.id]);
        expect(graph.floating_links.size).toBe(0);
        expect(link.id).not.toBe(made.id);
    });
});

describe('autoconnect uses free inputs and never replaces a link', () => {
    test('free outputs first, no replaced links; ReplaceLinks brings the old behaviour back', async () => {
        await import('../src/extensions/autoconnect.js');
        const graph = new LGraph();
        class Two { constructor() { this.addOutput('a', 'number'); this.addOutput('b', 'number'); } }
        class One { constructor() { this.addInput('x', 'number'); } }
        LiteGraph.registerNodeType('ac/two', Two);
        LiteGraph.registerNodeType('ac/one', One);
        const from = LiteGraph.createNode('ac/two'); graph.add(from);
        const to = LiteGraph.createNode('ac/one'); graph.add(to);
        const keep = LiteGraph.createNode('ac/two'); graph.add(keep);
        const sink = LiteGraph.createNode('ac/one'); graph.add(sink);
        from.connect(0, sink, 0); // output a already feeds another node
        const made = graph.autoConnectNodes(from, to, { replace: false, freeOutputsFirst: true });
        expect(made).toHaveLength(1);
        expect(graph.links[to.inputs[0].link].origin_slot).toBe(1); // b, the free output
        const before = to.inputs[0].link;
        expect(graph.autoConnectNodes(keep, to, { replace: false })).toEqual([]);
        expect(to.inputs[0].link).toBe(before);
        graph.autoConnectNodes(keep, to); // legacy default: replaces
        expect(graph.links[to.inputs[0].link].origin_id).toBe(keep.id);
        expect(LiteGraph.settings.get('LiteGraph.AutoConnect.ReplaceLinks')).toBe(false);
    });
});

describe('R6 drawing: rings with a flow arrow, smooth curves, the hovered route, hints and a link handle', () => {
    const NAME = 'litegraph.reroutes';
    /** src -> dst.b through r1, r2 */
    function routed() {
        const env = setup();
        const link = env.src.connect(0, env.dst, 1);
        const r1 = env.graph.addReroute([300, 300], link);
        const r2 = env.graph.addReroute([420, 260], link);
        env.canvas._wireHits = [];
        drawLinks(env.canvas);
        return { ...env, link, r1, r2 };
    }
    /** a 2D context that records calls */
    function recorder() {
        const calls = [];
        const ctx = new Proxy({ globalAlpha: 1, lineWidth: 1 }, {
            get: (t, k) => k in t ? t[k] : (...args) => { calls.push([k, ...args]); return { width: 40 }; },
            set: (t, k, v) => { t[k] = v; return true; },
        });
        return { ctx, calls, arcs: () => calls.filter((c) => c[0] === 'arc').map(([, x, y, r]) => [Math.round(x), Math.round(y), r]) };
    }
    /** draws the links again, as a new frame (the wire hits are per frame) */
    const redraw = (canvas) => { canvas._wireHits = []; drawLinks(canvas); };
    const segmentDirs = (canvas, link) => canvas._wireHits.filter((h) => h.link === link).sort((a, b) => a.segment - b.segment).map((h) => [h.rl.startDir, h.rl.endDir]);

    test('pathTangents: from the point before to the point after, [1, 0] where they coincide', () => {
        expect(LGraphCanvas.pathTangents([[0, 0], [5, 5], [10, 0]])).toEqual([[1, 0]]);
        const [t] = LGraphCanvas.pathTangents([[0, 0], [5, 5], [0, 10]]);
        expect(t[0]).toBeCloseTo(0); expect(t[1]).toBeCloseTo(1);
        expect(LGraphCanvas.pathTangents([[3, 3], [9, 9], [3, 3]])).toEqual([[1, 0]]);
        expect(LGraphCanvas.pathTangents([[0, 0], [1, 1]])).toEqual([]);
    });

    test('the spline router takes direction vectors; [1, 0] draws as LiteGraph.RIGHT', () => {
        const router = LiteGraph.linkRouters.get('spline');
        expect(router.vectorDirs).toBe(true);
        const a = [0, 0], b = [200, 100];
        const byEnum = router.point(new RenderLink({ a, b, startDir: LiteGraph.RIGHT, endDir: LiteGraph.LEFT }), 0.3);
        const byVector = router.point(new RenderLink({ a, b, startDir: [1, 0], endDir: [-1, 0] }), 0.3);
        expect(byVector[0]).toBeCloseTo(byEnum[0]); expect(byVector[1]).toBeCloseTo(byEnum[1]);
        const right = router.point(new RenderLink({ a, b, startDir: LiteGraph.RIGHT, endDir: LiteGraph.LEFT }), 0.1);
        const down = router.point(new RenderLink({ a, b, startDir: [0, 2], endDir: [-1, 0] }), 0.1);
        expect(down[1]).toBeGreaterThan(right[1]); // leaves downwards
        expect(down[0]).toBeLessThan(right[0]);
    });

    test('curves pass smoothly through reroutes: each inner end follows the neighbours (Tangents)', () => {
        const { canvas, src, dst, link, r1, r2 } = routed();
        const [t1, t2] = LGraphCanvas.pathTangents([src.getConnectionPos(false, 0), r1.pos, r2.pos, dst.getConnectionPos(true, 1)]);
        const dirs = segmentDirs(canvas, link);
        expect(dirs).toHaveLength(3);
        expect(dirs[0][0]).toBe(LiteGraph.RIGHT); // the slots keep their directions
        expect(dirs[2][1]).toBe(LiteGraph.LEFT);
        expect(dirs[0][1]).toEqual([-t1[0], -t1[1]]);
        expect(dirs[1][0]).toEqual(t1);
        expect(dirs[1][1]).toEqual([-t2[0], -t2[1]]);
        expect(dirs[2][0]).toEqual(t2);
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.Tangents', 'horizontal');
        redraw(canvas);
        expect(segmentDirs(canvas, link)).toEqual([[LiteGraph.RIGHT, LiteGraph.LEFT], [LiteGraph.RIGHT, LiteGraph.LEFT], [LiteGraph.RIGHT, LiteGraph.LEFT]]);
    });

    test('linear and straight links keep their corners', () => {
        const { canvas, link } = routed();
        canvas.links_render_mode = LiteGraph.LINEAR_LINK;
        redraw(canvas);
        expect(segmentDirs(canvas, link).flat().every((d) => typeof d === 'number')).toBe(true);
    });

    test('getRerouteFlow: the neighbours and the direction toward the input', () => {
        const { canvas, src, r1, r2 } = routed();
        const flow = canvas.getRerouteFlow(r1);
        expect(flow.prev).toEqual(src.getConnectionPos(false, 0));
        expect(flow.next).toEqual(r2.pos);
        expect(flow.floating).toBe(false);
        expect(Math.hypot(...flow.dir)).toBeCloseTo(1);
        expect(canvas.getRerouteFlow({ id: 999, pos: [0, 0] })).toBeNull();
    });

    test('a reroute is a ring with an arrow (Shape, RingSize); dot: the classic dot', () => {
        const { canvas, r1 } = routed();
        let rec = recorder();
        canvas.drawReroutes(rec.ctx);
        expect(rec.arcs()).toContainEqual([300, 300, 6]);
        expect(rec.calls.some((c) => c[0] === 'closePath')).toBe(true); // the arrow
        expect(canvas.reroute_draw_radius).toBe(13);
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.RingSize', 10);
        rec = recorder();
        canvas.drawReroutes(rec.ctx);
        expect(rec.arcs()).toContainEqual([300, 300, 10]);
        canvas.ds.scale = 4;
        expect(canvas._rerouteHitRadius()).toBe(17); // the ring and its handle can be grabbed
        canvas.ds.scale = 1;
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.Shape', 'dot');
        rec = recorder();
        canvas.drawReroutes(rec.ctx);
        expect(rec.arcs()).toContainEqual([300, 300, 5]);
        expect(canvas.reroute_draw_radius).toBe(0);
        r1.selected = true;
        rec = recorder();
        canvas.drawReroutes(rec.ctx);
        expect(rec.arcs()).toContainEqual([300, 300, 7]);
    });

    test('hovering a reroute highlights the links through it along their path (ChainHover)', () => {
        const { canvas, r1 } = routed();
        canvas.dirty_bgcanvas = false;
        canvas.processMouseMove(ev(...r1.pos, { buttons: 0 }));
        expect(canvas.over_reroute).toBe(r1);
        expect(canvas.dirty_bgcanvas).toBe(true); // the links and reroutes are redrawn with the highlight
        let rec = recorder();
        canvas._drawOverlays(rec.ctx);
        expect(rec.calls.filter((c) => c[0] === 'bezierCurveTo')).toHaveLength(3);
        expect(rec.arcs().map(([x, y]) => [x, y])).toContainEqual([420, 260]); // the other reroute of the chain is ringed
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.ChainHover', false);
        rec = recorder();
        canvas._drawOverlays(rec.ctx);
        expect(rec.calls.filter((c) => c[0] === 'bezierCurveTo')).toHaveLength(0);
        canvas.processMouseMove(ev(900, 700, { buttons: 0 }));
        expect(canvas.over_reroute).toBeNull();
    });

    test('an unconnected reroute shows what it can do (FloatingHint)', () => {
        const { canvas, dst, r1 } = routed();
        dst.disconnectInput(1);
        canvas.over_reroute = r1;
        const hint = () => { const rec = recorder(); canvas._drawOverlays(rec.ctx); return rec.calls.filter((c) => c[0] === 'fillText').map((c) => c[1]); };
        expect(hint()).toEqual(['Unconnected route: drag to connect, or drop a link here']);
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.FloatingDrag', 'move');
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.DropOnReroute', false);
        expect(hint()).toEqual(['Unconnected route: Shift-drag to connect']);
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.FloatingHint', false);
        expect(hint()).toEqual([]);
    });

    test('the link handle on a hovered ring starts a link from the source through the reroute (Nub)', () => {
        const { graph, canvas, src, r1 } = routed();
        const other = LiteGraph.createNode('re/dst'); other.pos = [600, 400]; other.size = [160, 60]; graph.add(other);
        canvas.visible_nodes = graph._nodes.slice();
        const dir = canvas.getRerouteFlow(r1).dir;
        const nub = [r1.pos[0] + dir[0] * 10, r1.pos[1] + dir[1] * 10];
        canvas.processMouseMove(ev(...r1.pos, { buttons: 0 }));
        let rec = recorder();
        canvas.drawReroutes(rec.ctx);
        expect(rec.arcs()).toContainEqual([Math.round(nub[0]), Math.round(nub[1]), 3]);
        expect(canvas.hitTest(...nub).kind).toBe('reroute'); // the handle is part of the reroute
        drag(canvas, [nub, [500, 420], other.getConnectionPos(true, 1)]);
        const made = graph.links[other.inputs[1].link];
        expect(made.origin_id).toBe(src.id);
        expect(graph.getRerouteChain(made).map((r) => r.id)).toEqual([r1.id]);
        expect(r1.pos).toEqual([300, 300]);
        // off: no handle, the ring's grab area shrinks to the ring, and a drag on the ring moves it
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.Nub', false);
        redraw(canvas);
        expect(canvas.reroute_draw_radius).toBe(7);
        expect(canvas.hitTest(...nub).kind).not.toBe('reroute');
        drag(canvas, [[303, 303], [323, 323]]);
        expect(r1.pos).toEqual([320, 320]);
    });

    test('a floating chain draws no centre circle, even with one reroute (LinkMarkers all: legacy circles)', () => {
        const { graph, canvas, dst, r2 } = routed();
        graph.removeReroute(r2.id);
        dst.disconnectInput(1);
        expect(graph.floating_links.size).toBe(1);
        let rec = recorder();
        canvas.drawFloatingLinks(rec.ctx);
        expect(rec.calls.some((c) => c[0] === 'bezierCurveTo')).toBe(true);
        expect(rec.arcs()).toEqual([]);
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.LinkMarkers', 'all');
        rec = recorder();
        canvas.ds.scale = 1;
        canvas.drawFloatingLinks(rec.ctx);
        expect(rec.arcs()).toHaveLength(1);
    });

    test('with the extension off: the classic dot and directions, no hover overlay', () => {
        const { canvas, link, r1 } = routed();
        expect(LiteGraph.extensions.setEnabled(NAME, false)).toBe(true);
        try {
            redraw(canvas);
            expect(segmentDirs(canvas, link)).toEqual([[LiteGraph.RIGHT, LiteGraph.LEFT], [LiteGraph.RIGHT, LiteGraph.LEFT], [LiteGraph.RIGHT, LiteGraph.LEFT]]);
            const rec = recorder();
            canvas.drawReroutes(rec.ctx);
            expect(rec.arcs()).toContainEqual([300, 300, 5]);
            expect(canvas.reroute_draw_radius).toBe(0);
            canvas.over_reroute = r1;
            const overlay = recorder();
            canvas._drawOverlays(overlay.ctx);
            expect(overlay.calls).toEqual([]);
        } finally {
            LiteGraph.extensions.setEnabled(NAME, true);
        }
    });
});

describe('R7 reroute commands and keys', () => {
    const NAME = 'litegraph.reroutes';
    const history = (graph) => graph.history.actionHistoryVersions.length;
    let historyWas;
    beforeEach(() => { historyWas = LiteGraph.actionHistory_enabled; LiteGraph.actionHistory_enabled = true; });
    afterEach(() => { LiteGraph.actionHistory_enabled = historyWas; });
    /** src -> dst.b through r1, r2 */
    function routed() {
        const env = setup();
        const link = env.src.connect(0, env.dst, 1);
        const r1 = env.graph.addReroute([300, 300], link);
        const r2 = env.graph.addReroute([420, 260], link);
        env.canvas._wireHits = [];
        drawLinks(env.canvas);
        return { ...env, link, r1, r2 };
    }
    const run = (canvas, id) => LiteGraph.commands.execute(id, LiteGraph.commands.contextFor(canvas, { source: 'test' }));
    const key = (canvas, k) => canvas.processKey({ type: 'keydown', key: k, code: 'Key' + k.toUpperCase(), target: canvas.canvas, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
    const select = (canvas, items) => items.forEach((item, i) => canvas.selectItem(item, i > 0));

    test('the commands are registered with their keys', () => {
        const ids = LiteGraph.commands.list({ category: 'reroute' }).map((c) => c.id).sort();
        expect(ids).toEqual(['litegraph.reroute.convertNodes', 'litegraph.reroute.convertToNodes', 'litegraph.reroute.insert', 'litegraph.reroute.removeOnLinks', 'litegraph.reroute.selectChain', 'litegraph.reroute.straighten']);
        expect(LiteGraph.keybindings.combosFor('litegraph.reroute.straighten')).toEqual(['q']);
        expect(LiteGraph.keybindings.combosFor('litegraph.reroute.insert')).toEqual(['r']);
        expect(LiteGraph.keybindings.combosFor('litegraph.reroute.selectChain')).toEqual([]);
    });

    test('Straighten (Q) lines the selected reroutes up with their source, as one undo step', () => {
        const { graph, canvas, src, r1, r2 } = routed();
        const y = Math.round(src.getConnectionPos(false, 0)[1]);
        graph.addReroute([0, 0]); // an earlier history entry (the first change has no baseline)
        select(canvas, [r1, r2]);
        const before = history(graph);
        expect(run(canvas, 'litegraph.reroute.straighten').executed).toBe(true);
        expect(r1.pos).toEqual([300, y]);
        expect(r2.pos).toEqual([420, y]);
        expect(history(graph) - before).toBe(1);
        graph.actionHistoryBack();
        expect(graph.reroutes.get(r1.id).pos).toEqual([300, 300]);
    });

    test('Straighten to the target side; a single reroute takes its neighbour, not the slot', () => {
        const { graph, canvas, dst, r1, r2 } = routed();
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.StraightenTo', 'target');
        select(canvas, [r2]);
        run(canvas, 'litegraph.reroute.straighten');
        expect(r2.pos[1]).toBe(Math.round(dst.getConnectionPos(true, 1)[1]));
        expect(r1.pos).toEqual([300, 300]);
        LiteGraph.settings.set('LiteGraph.Canvas.Reroute.StraightenTo', 'source');
        select(canvas, [r2]);
        expect(graph.straightenReroutes([r2.id])).toEqual([r2.id]);
        expect(r2.pos[1]).toBe(300); // the point before it is r1
    });

    test('the key Q straightens the hovered reroute when nothing is selected', () => {
        const { canvas, src, r1 } = routed();
        canvas.deselectAll?.();
        canvas.processMouseMove(ev(...r1.pos, { buttons: 0 }));
        expect(canvas.over_reroute).toBe(r1);
        key(canvas, 'q');
        expect(r1.pos[1]).toBe(Math.round(src.getConnectionPos(false, 0)[1]));
    });

    test('a floating chain straightens from the end it has', () => {
        const { graph, dst, r1, r2 } = routed();
        dst.disconnectInput(1);
        expect(graph.floating_links.size).toBe(1);
        expect(graph.straightenReroutes([r1.id, r2.id], { to: 'target' }).sort()).toEqual([r1.id, r2.id].sort());
        expect(r1.pos[1]).toBe(r2.pos[1]);
    });

    test('Select chain selects every reroute on the links through the selected one', () => {
        const { canvas, r1, r2 } = routed();
        select(canvas, [r1]);
        run(canvas, 'litegraph.reroute.selectChain');
        expect(canvas.selectedItems).toEqual(expect.arrayContaining([r1, r2]));
    });

    test('Remove the reroutes on links: the link is direct again; shared reroutes stay for the others', () => {
        const { graph, canvas, src, link, r1, r2 } = routed();
        const other = LiteGraph.createNode('re/dst'); other.pos = [500, 400]; graph.add(other);
        const second = src.connect(0, other, 1);
        graph.routeLink(second, r1.id); // r1 is shared, r2 only on the first link
        select(canvas, [r2]);
        const result = run(canvas, 'litegraph.reroute.removeOnLinks');
        expect(result.result).toEqual([r2.id]);
        expect(link.parentId).toBeUndefined();
        expect(graph.reroutes.has(r1.id)).toBe(true);
        expect(graph.getRerouteChain(second).map((r) => r.id)).toEqual([r1.id]);
        expect(graph.links[link.id]).toBe(link);
        // a selected node: all its links
        canvas.selectNode(other);
        run(canvas, 'litegraph.reroute.removeOnLinks');
        expect(second.parentId).toBeUndefined();
        expect(graph.reroutes.size).toBe(0);
    });

    test('Insert (R) adds a reroute on the wire under the pointer; elsewhere it says so', () => {
        const { graph, canvas, link } = routed();
        const hit = canvas._wireHits.find((h) => h.link === link && h.segment === 2);
        const [x, y] = hit.router.point(hit.rl, 0.5);
        canvas.graph_mouse = [x, y];
        key(canvas, 'r');
        expect(graph.reroutes.size).toBe(3);
        expect(graph.getRerouteChain(link)).toHaveLength(3);
        canvas.graph_mouse = [-500, -500];
        canvas.showExecutionNotice = jest.fn();
        run(canvas, 'litegraph.reroute.insert');
        expect(canvas.showExecutionNotice).toHaveBeenCalledWith('Point at a wire to insert a reroute', 2000);
        expect(graph.reroutes.size).toBe(3);
    });

    test('the reroute menu offers Straighten', () => {
        const { canvas, src, r1 } = routed();
        const items = canvas.getRerouteMenuOptions(r1).filter(Boolean);
        const entry = items.find((i) => i.content === 'Straighten reroute (Q)');
        expect(entry).toBeTruthy();
        entry.callback();
        expect(r1.pos[1]).toBe(Math.round(src.getConnectionPos(false, 0)[1]));
    });

    test('with the extension off, the commands and keys are inactive', () => {
        const { canvas, r1 } = routed();
        expect(LiteGraph.extensions.setEnabled(NAME, false)).toBe(true);
        try {
            select(canvas, [r1]);
            expect(LiteGraph.extensions.isCommandInactive('litegraph.reroute.straighten')).toBe(true);
            key(canvas, 'q');
            expect(r1.pos).toEqual([300, 300]);
        } finally {
            LiteGraph.extensions.setEnabled(NAME, true);
        }
    });
});

describe('R8 legacy Reroute nodes: load, run, convert to native reroutes and back', () => {
    const history = (graph) => graph.history.actionHistoryVersions.length;
    let historyWas;
    beforeAll(() => {
        class Num { constructor() { this.addOutput('n', 'number'); } onExecute() { this.setOutputData(0, 42); } }
        class Take { constructor() { this.addInput('n', 'number'); this.value = null; } onExecute() { this.value = this.getInputData(0); } }
        LiteGraph.registerNodeType('re8/num', Num);
        LiteGraph.registerNodeType('re8/take', Take);
    });
    beforeEach(() => { historyWas = LiteGraph.actionHistory_enabled; LiteGraph.actionHistory_enabled = true; });
    afterEach(() => { LiteGraph.actionHistory_enabled = historyWas; LiteGraph.settings.reset('LiteGraph.Compat.RerouteNodesOnLoad'); });

    const add = (graph, type, pos) => { const node = LiteGraph.createNode(type); node.pos = pos; graph.add(node); return node; };
    /** num -> RN1 -> RN2 -> take1, and RN2 -> take2 through a native reroute */
    function legacy() {
        const graph = new LGraph();
        const num = add(graph, 're8/num', [0, 0]);
        const rn1 = add(graph, 'Reroute', [200, 40]);
        const rn2 = add(graph, 'Reroute', [400, 40]);
        const take1 = add(graph, 're8/take', [600, 0]);
        const take2 = add(graph, 're8/take', [600, 200]);
        num.connect(0, rn1, 0);
        rn1.connect(0, rn2, 0);
        rn2.connect(0, take1, 0);
        const toTake2 = rn2.connect(0, take2, 0);
        const native = graph.addReroute([520, 180], toTake2);
        return { graph, num, rn1, rn2, take1, take2, native };
    }
    const routeOf = (graph, node) => {
        const link = graph.links[node.inputs[0].link];
        return { origin: graph.getNodeById(link.origin_id).type, chain: graph.getRerouteChain(link).map((r) => r.pos) };
    };

    test('"Reroute" is a built-in, hidden pass-through node type', () => {
        const ctor = LiteGraph.registered_node_types.Reroute;
        expect(ctor).toBeTruthy();
        expect(ctor.skip_list).toBe(true);
        const node = LiteGraph.createNode('Reroute');
        expect(node.inputs.map((i) => i.type)).toEqual(['*']);
        expect(node.outputs.map((o) => o.type)).toEqual(['*']);
        expect(node.size).toEqual([75, 26]);
        expect(node.properties).toEqual({ showOutputText: false, horizontal: false });
    });

    test('it takes the type of its source, through other Reroute nodes', () => {
        const { graph, rn1, rn2 } = legacy();
        expect(rn1.outputs[0].type).toBe('number');
        expect(rn2.outputs[0].type).toBe('number');
        for (const id of rn2.outputs[0].links) expect(graph.links[id].type).toBe('number');
    });

    test('a graph runs through Reroute nodes', () => {
        const { graph, take1, take2 } = legacy();
        graph.runStep(1);
        expect(take1.value).toBe(42);
        expect(take2.value).toBe(42);
    });

    test('on load the saved type is kept, and the document saves unchanged', () => {
        const { graph, rn2 } = legacy();
        rn2.outputs[0].type = 'SAVED';
        const data = json(graph.serialize());
        const loaded = new LGraph();
        loaded.configure(json(data));
        expect(loaded.getNodeById(rn2.id).outputs[0].type).toBe('SAVED');
        expect(json(loaded.serialize())).toEqual(data);
    });

    test('Convert Reroute nodes to native reroutes: every route kept, as one undo step', () => {
        const { graph, rn1, rn2, take1, take2, native } = legacy();
        add(graph, 're8/num', [0, 400]); // an earlier history entry
        const canvas = new LGraphCanvas(document.createElement('canvas'), graph, { skip_render: true });
        const centre = (n) => [Math.round(n.pos[0] + n.size[0] / 2), Math.round(n.pos[1] + n.size[1] / 2)];
        const [c1, c2] = [centre(rn1), centre(rn2)];
        const before = history(graph);
        const result = LiteGraph.commands.execute('litegraph.reroute.convertNodes', LiteGraph.commands.contextFor(canvas));
        expect(result.result).toHaveLength(2);
        expect(history(graph) - before).toBe(1);
        expect(graph._nodes.some((n) => n.type === 'Reroute')).toBe(false);
        expect(routeOf(graph, take1)).toEqual({ origin: 're8/num', chain: [c1, c2] });
        expect(routeOf(graph, take2)).toEqual({ origin: 're8/num', chain: [c1, c2, native.pos] });
        expect(graph.getRerouteLinkIds().get(graph.getRerouteChain(graph.links[take1.inputs[0].link])[1].id)).toHaveLength(2); // shared
        graph.runStep(1);
        expect(take2.value).toBe(42);
        graph.actionHistoryBack();
        expect(graph._nodes.filter((n) => n.type === 'Reroute')).toHaveLength(2);
    });

    test('and back: native reroutes become Reroute nodes on the same routes', () => {
        const { graph, take1, take2, native } = legacy();
        graph.convertRerouteNodes();
        const chain = graph.getRerouteChain(graph.links[take1.inputs[0].link]);
        const made = graph.convertReroutesToNodes(chain);
        expect(made).toHaveLength(2);
        expect(made.every((n) => n.type === 'Reroute')).toBe(true);
        const feed = (node) => graph.getNodeById(graph.links[node.inputs[0].link].origin_id);
        expect(feed(take1)).toBe(made[1]);
        expect(feed(take2)).toBe(made[1]);
        expect(feed(made[1])).toBe(made[0]);
        expect(feed(made[0]).type).toBe('re8/num');
        expect(graph.getRerouteChain(graph.links[take2.inputs[0].link])).toEqual([native]);
        expect(graph.reroutes.size).toBe(1);
        expect(made[0].outputs[0].type).toBe('number');
        graph.runStep(1);
        expect(take1.value).toBe(42);
    });

    test('a Reroute node connected on one side becomes a floating chain', () => {
        const graph = new LGraph();
        const num = add(graph, 're8/num', [0, 0]);
        const take = add(graph, 're8/take', [600, 0]);
        const a = add(graph, 'Reroute', [200, 0]);
        const b = add(graph, 'Reroute', [400, 0]);
        num.connect(0, a, 0);
        b.connect(0, take, 0);
        graph.convertRerouteNodes();
        expect(graph._nodes).toHaveLength(2);
        const ends = [...graph.floating_links.values()].map((f) => graph.getFloatingLinkEnd(f)).map((e) => [e.node.type, e.isOutput]);
        expect(ends.sort()).toEqual([['re8/num', true], ['re8/take', false]]);
        expect(graph.reroutes.size).toBe(2);
    });

    test('LiteGraph.Compat.RerouteNodesOnLoad convert: they load as native reroutes', () => {
        const { graph } = legacy();
        const data = json(graph.serialize());
        const kept = new LGraph();
        kept.configure(json(data));
        expect(kept._nodes.filter((n) => n.type === 'Reroute')).toHaveLength(2);
        LiteGraph.settings.set('LiteGraph.Compat.RerouteNodesOnLoad', 'convert');
        const converted = new LGraph();
        converted.configure(json(data));
        expect(converted._nodes.some((n) => n.type === 'Reroute')).toBe(false);
        expect(converted.reroutes.size).toBe(3);
    });

    test('menus: the node offers Convert to a native reroute, a reroute Convert to a Reroute node', () => {
        const { graph, rn2, take1 } = legacy();
        const canvas = new LGraphCanvas(document.createElement('canvas'), graph, { skip_render: true });
        const entry = rn2.getExtraMenuOptions(canvas).find((o) => o.content === 'Convert to a native reroute');
        entry.callback();
        expect(graph.getNodeById(rn2.id)).toBeFalsy();
        const reroute = graph.getRerouteChain(graph.links[take1.inputs[0].link])[0];
        const back = canvas.getRerouteMenuOptions(reroute).filter(Boolean).find((o) => o.content === 'Convert to a Reroute node');
        back.callback();
        expect(graph._nodes.filter((n) => n.type === 'Reroute')).toHaveLength(2);
    });
});
