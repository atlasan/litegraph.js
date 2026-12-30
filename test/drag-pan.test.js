import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { LGraphGroup } from '../src/lgraphgroup.js';

/**
 * Moving the view while dragging items (nodes, reroutes, a group): edge auto-pan
 * (`LiteGraph.Canvas.DragPan.Enabled`, `.Distance`, `.Acceleration`, `.Speed`) and Space panning
 * (`LiteGraph.Canvas.DragPan.SpacePan`). The dragged items stay under the pointer, and the drag
 * stays one undo step.
 */
const SETTINGS = ['LiteGraph.Canvas.SnapToItems', 'LiteGraph.Canvas.DragPan.Enabled', 'LiteGraph.Canvas.DragPan.Distance',
    'LiteGraph.Canvas.DragPan.Acceleration', 'LiteGraph.Canvas.DragPan.Speed', 'LiteGraph.Canvas.DragPan.SpacePan',
    'LiteGraph.Canvas.LinkPan.Acceleration', 'LiteGraph.Canvas.PanKey', 'LiteGraph.Canvas.AltDragClone',
    'LiteGraph.Canvas.AltDragCloneKeepInputs'];

let dom;
let frames;
let historyWas;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Src { constructor() { this.addOutput('out', 'number'); } }
    class Dst { constructor() { this.addInput('a', 'string'); this.addInput('b', 'number'); } }
    LiteGraph.registerNodeType('dp/src', Src);
    LiteGraph.registerNodeType('dp/dst', Dst);
});
beforeEach(() => {
    dom = new JSDOM('<main></main>');
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
        get: (target, k) => k in target ? target[k] : (k === 'start' || k === 'finish' ? undefined : () => ({ width: 0 })),
        set: (target, k, v) => { target[k] = v; return true; },
    });
    for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
    frames = new Map();
    let id = 0;
    window.requestAnimationFrame = (callback) => { frames.set(++id, callback); return id; };
    window.cancelAnimationFrame = (frame) => frames.delete(frame);
    historyWas = LiteGraph.actionHistory_enabled;
    LiteGraph.actionHistory_enabled = true;
    LiteGraph.settings.set('LiteGraph.Canvas.SnapToItems', false); // no alignment guides in the way
});
afterEach(() => {
    LiteGraph.actionHistory_enabled = historyWas;
    for (const id of SETTINGS) LiteGraph.settings.reset(id);
    dom.window.close(); delete globalThis.window; delete globalThis.document; jest.restoreAllMocks();
});

/** runs the animation frames waiting at `now` (ms) */
function tick(now) {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach((callback) => callback(now));
}

function setup() {
    const graph = new LGraph();
    const el = document.createElement('canvas');
    el.width = 1000; el.height = 800;
    document.querySelector('main').appendChild(el);
    const canvas = new LGraphCanvas(el, graph, { skip_render: true });
    canvas.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800, right: 1000, bottom: 800 });
    const src = LiteGraph.createNode('dp/src'); src.pos = [100, 100]; src.size = [160, 60]; graph.add(src);
    const dst = LiteGraph.createNode('dp/dst'); dst.pos = [400, 100]; dst.size = [160, 60]; graph.add(dst);
    canvas.visible_nodes = graph._nodes.slice();
    graph.onGraphChanged({ action: 'seed', doSave: true }); // history has no empty baseline
    return { graph, canvas, src, dst };
}

function ev(x, y, extra = {}) {
    return { clientX: x, clientY: y, which: 1, button: 0, buttons: 1, isPrimary: true, pointerId: 1,
        shiftKey: false, ctrlKey: false, altKey: false, metaKey: false,
        preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...extra };
}
const key = (canvas, type) => canvas.processKey({ ...ev(0, 0), type, code: 'Space', key: ' ', keyCode: 32, target: canvas.canvas });
const history = (graph) => graph.history.actionHistoryVersions.length;
/** where a graph point is on screen */
const screen = (canvas, [x, y]) => [(x + canvas.ds.offset[0]) * canvas.ds.scale, (y + canvas.ds.offset[1]) * canvas.ds.scale];

function press(canvas, x, y) {
    canvas.pointer.lastClick = null;
    canvas.processMouseDown(ev(x, y));
}

describe('edge auto-pan while dragging items', () => {
    test('a node dragged to the edge pans the view, stays under the pointer, and is one undo step', () => {
        const { canvas, graph, src } = setup();
        const before = history(graph);
        press(canvas, 150, 110); // grabbed 50, 10 from its corner
        canvas.processMouseMove(ev(170, 120));
        canvas.processMouseMove(ev(990, 300)); // inside the 48 px margin on the right
        expect(frames.size).toBe(1);
        tick(0);
        for (let t = 20; t <= 400; t += 20) tick(t);
        expect(canvas.ds.offset[0]).toBeLessThan(-50); // the view moved right (content left)
        expect(canvas.ds.offset[1]).toBe(0);
        const [x, y] = screen(canvas, src.pos);
        expect(x).toBeCloseTo(990 - 50, 2); // still under the pointer
        expect(y).toBeCloseTo(300 - 10, 2);
        canvas.processMouseUp(ev(990, 300, { buttons: 0 }));
        expect(frames.size).toBe(0); // the loop stops with the drag
        expect(Number.isInteger(src.pos[0])).toBe(true);
        expect(history(graph) - before).toBe(1);
        graph.actionHistoryBack();
        expect(Array.from(graph.getNodeById(src.id).pos)).toEqual([100, 100]);
    });

    test('the pan keeps going while the pointer is held there, faster past the edge', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.DragPan.Acceleration', 0); // full speed at once
        const speedAt = (clientX) => {
            const { canvas } = setup();
            press(canvas, 150, 110);
            canvas.processMouseMove(ev(170, 120));
            canvas.processMouseMove(ev(clientX, 300));
            tick(0);
            tick(20);
            const first = -canvas.ds.offset[0];
            tick(40);
            const second = -canvas.ds.offset[0];
            canvas.processMouseUp(ev(clientX, 300, { buttons: 0 }));
            expect(second).toBeCloseTo(first * 2, 2); // held still, it keeps panning
            return first / 0.02;
        };
        expect(speedAt(976)).toBeCloseTo(320, 2); // half way into the margin: half the speed
        expect(speedAt(1000)).toBeCloseTo(640, 2); // at the edge: the speed setting
        expect(speedAt(1048)).toBeCloseTo(1280, 2); // one margin past: twice
        expect(speedAt(1500)).toBeCloseTo(1280, 2); // no faster
        expect(speedAt(900)).toBeCloseTo(0, 5); // outside the margin
    });

    test('the left and top edges pan the other way', () => {
        const { canvas, src } = setup();
        press(canvas, 150, 110);
        canvas.processMouseMove(ev(170, 120));
        canvas.processMouseMove(ev(5, 5));
        for (let t = 0; t <= 200; t += 20) tick(t);
        expect(canvas.ds.offset[0]).toBeGreaterThan(0);
        expect(canvas.ds.offset[1]).toBeGreaterThan(0);
        const [x, y] = screen(canvas, src.pos);
        expect(x).toBeCloseTo(5 - 50, 2);
        expect(y).toBeCloseTo(5 - 10, 2);
        canvas.processMouseUp(ev(5, 5, { buttons: 0 }));
    });

    test('selected reroutes and nodes dragged by a reroute come along', () => {
        const { canvas, graph, src, dst } = setup();
        const reroute = graph.addReroute([300, 250], src.connect(0, dst, 1));
        canvas.selectNodes([src]);
        canvas.selectItem(reroute, true);
        press(canvas, 300, 250);
        canvas.processMouseMove(ev(310, 260));
        canvas.processMouseMove(ev(995, 260));
        for (let t = 0; t <= 200; t += 20) tick(t);
        expect(canvas.ds.offset[0]).toBeLessThan(0);
        expect(screen(canvas, reroute.pos)[0]).toBeCloseTo(995, 2);
        expect(screen(canvas, src.pos)[0]).toBeCloseTo(995 - 200, 2); // keeps its distance to the reroute
        canvas.processMouseUp(ev(995, 260, { buttons: 0 }));
        expect(frames.size).toBe(0);
    });

    test('a group dragged by its title pans the view and carries its nodes', () => {
        const { canvas, graph, src } = setup();
        const group = new LGraphGroup('G'); group.pos = [80, 40]; group.size = [220, 160]; graph.add(group);
        const before = history(graph);
        press(canvas, 90, 60);
        canvas.processMouseMove(ev(100, 70));
        canvas.processMouseMove(ev(100, 795));
        for (let t = 0; t <= 200; t += 20) tick(t);
        expect(canvas.ds.offset[1]).toBeLessThan(0);
        expect(screen(canvas, group.pos)[1]).toBeCloseTo(795 - 20, 2);
        expect(src.pos[1] - group.pos[1]).toBeCloseTo(60, 2);
        canvas.processMouseUp(ev(100, 795, { buttons: 0 }));
        expect(history(graph) - before).toBe(1);
    });

    test('off (Enabled, or a zero distance or speed): the view stays and no frame is requested', () => {
        for (const [id, value] of [['LiteGraph.Canvas.DragPan.Enabled', false], ['LiteGraph.Canvas.DragPan.Distance', 0], ['LiteGraph.Canvas.DragPan.Speed', 0]]) {
            LiteGraph.settings.set(id, value);
            const { canvas, src } = setup();
            press(canvas, 150, 110);
            canvas.processMouseMove(ev(170, 120));
            canvas.processMouseMove(ev(990, 300));
            expect(frames.size).toBe(0);
            expect(Array.from(canvas.ds.offset)).toEqual([0, 0]);
            canvas.processMouseUp(ev(990, 300, { buttons: 0 }));
            expect(Array.from(src.pos)).toEqual([940, 290]);
            LiteGraph.settings.reset(id);
        }
    });

    test('link-drag edge panning has its own settings, and grows past the edge the same way', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.DragPan.Enabled', false);
        LiteGraph.settings.set('LiteGraph.Canvas.LinkPan.Acceleration', 0);
        const { canvas, src } = setup();
        const out = src.getConnectionPos(false, 0);
        press(canvas, ...out);
        canvas.processMouseMove(ev(out[0] + 40, out[1]));
        canvas.processMouseMove(ev(1048, 300));
        tick(0);
        tick(20);
        expect(-canvas.ds.offset[0] / 0.02).toBeCloseTo(1280, 2);
        canvas.processMouseUp(ev(1048, 300, { buttons: 0 }));
        expect(frames.size).toBe(0);
    });
});

describe('Space while dragging items', () => {
    test('holding Space pans with the pointer and the dragged node stays with it; releasing moves it again', () => {
        const { canvas, graph, src } = setup();
        const before = history(graph);
        press(canvas, 150, 110);
        canvas.processMouseMove(ev(170, 120));
        expect(Array.from(src.pos)).toEqual([120, 110]);
        key(canvas, 'keydown');
        canvas.processMouseMove(ev(270, 170));
        canvas.processMouseMove(ev(370, 220));
        expect(Array.from(canvas.ds.offset)).toEqual([200, 100]); // the view followed the pointer
        expect(Array.from(src.pos)).toEqual([120, 110]); // the node stays in the graph...
        expect(screen(canvas, src.pos)).toEqual([320, 210]); // ...and under the pointer on screen
        expect(frames.size).toBe(0); // no edge pan away from the edge
        key(canvas, 'keyup');
        canvas.processMouseMove(ev(400, 230));
        expect(Array.from(src.pos)).toEqual([150, 120]); // moving again
        expect(Array.from(canvas.ds.offset)).toEqual([200, 100]);
        canvas.processMouseUp(ev(400, 230, { buttons: 0 }));
        expect(canvas.dragging_canvas).toBe(false);
        expect(history(graph) - before).toBe(1);
    });

    test('Space suspends the edge pan; the edge pan resumes when it is released', () => {
        const { canvas } = setup();
        press(canvas, 150, 110);
        canvas.processMouseMove(ev(170, 120));
        canvas.processMouseMove(ev(990, 300));
        for (let t = 0; t <= 100; t += 20) tick(t);
        key(canvas, 'keydown');
        const held = canvas.ds.offset[0];
        for (let t = 120; t <= 300; t += 20) tick(t);
        expect(canvas.ds.offset[0]).toBe(held);
        key(canvas, 'keyup');
        for (let t = 320; t <= 400; t += 20) tick(t);
        expect(canvas.ds.offset[0]).toBeLessThan(held);
        canvas.processMouseUp(ev(990, 300, { buttons: 0 }));
    });

    test('SpacePan off: Space does nothing during the drag', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.DragPan.SpacePan', false);
        const { canvas, src } = setup();
        press(canvas, 150, 110);
        canvas.processMouseMove(ev(170, 120));
        key(canvas, 'keydown');
        canvas.processMouseMove(ev(270, 170));
        expect(Array.from(canvas.ds.offset)).toEqual([0, 0]);
        expect(Array.from(src.pos)).toEqual([220, 160]);
        key(canvas, 'keyup');
        canvas.processMouseUp(ev(270, 170, { buttons: 0 }));
    });

    test('a group resize keeps its corner under the pointer during Space panning', () => {
        const { canvas, graph } = setup();
        const group = new LGraphGroup('G'); group.pos = [80, 40]; group.size = [220, 160]; graph.add(group);
        press(canvas, 296, 196); // the corner handle
        canvas.processMouseMove(ev(306, 206));
        const size = Array.from(group.size);
        key(canvas, 'keydown');
        canvas.processMouseMove(ev(406, 256));
        expect(Array.from(group.size)).toEqual(size);
        key(canvas, 'keyup');
        canvas.processMouseUp(ev(406, 256, { buttons: 0 }));
    });
});

test('the drag pan settings load from a settings file', () => {
    const file = { litegraph_settings: 1, values: {
        'LiteGraph.Canvas.DragPan.Enabled': false, 'LiteGraph.Canvas.DragPan.Distance': 80,
        'LiteGraph.Canvas.DragPan.Acceleration': 0, 'LiteGraph.Canvas.DragPan.Speed': 900, 'LiteGraph.Canvas.DragPan.SpacePan': false,
    } };
    const result = LiteGraph.settings.load(JSON.stringify(file), { strict: true });
    expect(result.refused).toEqual([]);
    expect(result.applied.sort()).toEqual(Object.keys(file.values).sort());
    expect(LiteGraph.settings.get('LiteGraph.Canvas.DragPan.Speed')).toBe(900);
    expect(LiteGraph.settings.load(JSON.stringify({ litegraph_settings: 1, values: { 'LiteGraph.Canvas.DragPan.Distance': 9999 } })).refused).toHaveLength(1);
});

describe('plain Space panning, with no item drag (regression)', () => {
    for (const dragPan of [true, false]) {
        test(`hold Space and move, or press and drag on empty canvas or a node, pans only the view (DragPan ${dragPan ? 'on' : 'off'})`, () => {
            LiteGraph.settings.set('LiteGraph.Canvas.DragPan.Enabled', dragPan);
            LiteGraph.settings.set('LiteGraph.Canvas.DragPan.SpacePan', dragPan);
            const { canvas, src } = setup();
            canvas.processMouseMove(ev(600, 400, { buttons: 0 }));
            key(canvas, 'keydown');
            expect(canvas.canvas.style.cursor).toBe('grab');
            canvas.processMouseMove(ev(630, 410, { buttons: 0 })); // hover: pans
            expect(Array.from(canvas.ds.offset)).toEqual([30, 10]);
            press(canvas, 630, 410); // empty canvas
            canvas.processMouseMove(ev(650, 430));
            canvas.processMouseMove(ev(670, 450));
            canvas.processMouseUp(ev(670, 450, { buttons: 0 }));
            expect(Array.from(canvas.ds.offset)).toEqual([70, 50]);
            const [x, y] = screen(canvas, [src.pos[0] + 50, src.pos[1] + 10]); // a press on the node
            press(canvas, x, y);
            canvas.processMouseMove(ev(x + 20, y + 20));
            canvas.processMouseMove(ev(x + 40, y + 40));
            canvas.processMouseUp(ev(x + 40, y + 40, { buttons: 0 }));
            expect(Array.from(canvas.ds.offset)).toEqual([110, 90]);
            expect(Array.from(src.pos)).toEqual([100, 100]); // the node did not move
            canvas.processMouseMove(ev(x + 50, y + 50, { buttons: 0 })); // still held: hover keeps panning
            expect(Array.from(canvas.ds.offset)).toEqual([120, 100]);
            key(canvas, 'keyup');
            canvas.processMouseMove(ev(x + 80, y + 80, { buttons: 0 }));
            expect(Array.from(canvas.ds.offset)).toEqual([120, 100]);
            expect(canvas.canvas.style.cursor.startsWith('grab')).toBe(false);
            expect(frames.size).toBe(0);
        });
    }
});

describe('a modifier as the pan key (LiteGraph.Canvas.PanKey)', () => {
    const ctrl = (canvas, type, extra = {}) => canvas.processKey({ ...ev(0, 0), type, code: 'ControlLeft', key: 'Control', keyCode: 17,
        ctrlKey: type === 'keydown', target: canvas.canvas, ...extra });

    test('off by default: holding Ctrl does not pan', () => {
        const { canvas } = setup();
        canvas.processMouseMove(ev(600, 400, { buttons: 0 }));
        ctrl(canvas, 'keydown');
        canvas.processMouseMove(ev(630, 410, { buttons: 0, ctrlKey: true }));
        expect(Array.from(canvas.ds.offset)).toEqual([0, 0]);
        expect(canvas._space_pan).toBeFalsy();
    });

    test('Space or Ctrl: holding Ctrl pans on hover and on a drag, Space still pans, release stops', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.PanKey', 'space,ctrl');
        const { canvas, src } = setup();
        canvas.processMouseMove(ev(600, 400, { buttons: 0 }));
        ctrl(canvas, 'keydown');
        ctrl(canvas, 'keydown', { repeat: true });
        expect(canvas.canvas.style.cursor).toBe('grab');
        canvas.processMouseMove(ev(630, 410, { buttons: 0, ctrlKey: true }));
        expect(Array.from(canvas.ds.offset)).toEqual([30, 10]);
        const [x, y] = screen(canvas, [src.pos[0] + 50, src.pos[1] + 10]); // a Ctrl press on a node pans too
        canvas.pointer.lastClick = null;
        canvas.processMouseDown(ev(x, y, { ctrlKey: true }));
        canvas.processMouseMove(ev(x + 20, y + 20, { ctrlKey: true }));
        canvas.processMouseUp(ev(x + 20, y + 20, { buttons: 0, ctrlKey: true }));
        expect(Array.from(canvas.ds.offset)).toEqual([50, 30]);
        expect(Array.from(src.pos)).toEqual([100, 100]);
        ctrl(canvas, 'keyup');
        expect(canvas._space_pan).toBe(false);
        canvas.processMouseMove(ev(x + 60, y + 60, { buttons: 0 }));
        expect(Array.from(canvas.ds.offset)).toEqual([50, 30]);
        key(canvas, 'keydown'); // Space still pans
        canvas.processMouseMove(ev(x + 70, y + 70, { buttons: 0 }));
        expect(Array.from(canvas.ds.offset)).toEqual([60, 40]);
        key(canvas, 'keyup');
    });

    test('Ctrl pressed during a node drag pans and the node stays under the pointer', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.PanKey', 'space,ctrl');
        const { canvas, src } = setup();
        press(canvas, 150, 110);
        canvas.processMouseMove(ev(170, 120));
        const pos = Array.from(src.pos);
        ctrl(canvas, 'keydown');
        canvas.processMouseMove(ev(230, 160, { ctrlKey: true }));
        expect(Array.from(canvas.ds.offset)).toEqual([60, 40]);
        expect(Array.from(src.pos)).toEqual(pos); // stays in the graph, so under the pointer on screen
        ctrl(canvas, 'keyup');
        canvas.processMouseMove(ev(260, 160));
        canvas.processMouseUp(ev(260, 160, { buttons: 0 }));
        expect(src.pos[0]).toBeCloseTo(pos[0] + 30, 0);
    });

    test('a combination does not pan: Ctrl with Shift, or Shift when only Ctrl is chosen', () => {
        LiteGraph.settings.set('LiteGraph.Canvas.PanKey', 'space,ctrl');
        const { canvas } = setup();
        ctrl(canvas, 'keydown', { shiftKey: true });
        expect(canvas._space_pan).toBeFalsy();
        canvas.processKey({ ...ev(0, 0), type: 'keydown', code: 'ShiftLeft', key: 'Shift', keyCode: 16, shiftKey: true, target: canvas.canvas });
        expect(canvas._space_pan).toBeFalsy();
    });

    test('the setting loads from a settings file and refuses unknown keys', () => {
        const ok = LiteGraph.settings.load(JSON.stringify({ litegraph_settings: 1, values: { 'LiteGraph.Canvas.PanKey': 'space,shift' } }), { strict: true });
        expect(ok.refused).toEqual([]);
        expect(LiteGraph.settings.get('LiteGraph.Canvas.PanKey')).toBe('space,shift');
        expect(LiteGraph.settings.load(JSON.stringify({ litegraph_settings: 1, values: { 'LiteGraph.Canvas.PanKey': 'f' } })).refused).toHaveLength(1);
    });
});

describe('Alt + drag clones a node (LiteGraph.Canvas.AltDragClone)', () => {
    const altDrag = (canvas, extra = {}) => {
        canvas.pointer.lastClick = null;
        canvas.processMouseDown(ev(450, 110, { altKey: true, ...extra }));
        canvas.processMouseMove(ev(470, 130, { altKey: true, ...extra }));
        canvas.processMouseMove(ev(500, 300, { altKey: true, ...extra }));
        canvas.processMouseUp(ev(500, 300, { altKey: true, ...extra }));
    };

    test('on by default: the copy is added and dragged, the original stays', () => {
        const { canvas, graph, dst } = setup();
        const was = [...dst.pos];
        altDrag(canvas);
        expect(graph._nodes.length).toBe(3);
        const copy = graph._nodes[2];
        expect(copy.type).toBe('dp/dst');
        expect([...dst.pos]).toEqual(was);
        expect(copy.pos[1]).toBeGreaterThan(was[1] + 100);
    });

    test('with Shift the copy keeps the input links; KeepInputs off leaves it unconnected', () => {
        const { canvas, graph, src, dst } = setup();
        src.connect(0, dst, 1);
        altDrag(canvas, { shiftKey: true });
        expect(graph._nodes[2].inputs[1].link).not.toBeNull();
        LiteGraph.settings.set('LiteGraph.Canvas.AltDragCloneKeepInputs', false);
        altDrag(canvas, { shiftKey: true });
        expect(graph._nodes[3].inputs[1].link).toBeNull();
    });

    test('off: Alt + drag moves the node itself; the legacy flag overrides the setting', () => {
        const { canvas, graph, dst } = setup();
        LiteGraph.settings.set('LiteGraph.Canvas.AltDragClone', false);
        altDrag(canvas);
        expect(graph._nodes.length).toBe(2);
        expect(dst.pos[1]).toBeGreaterThan(200);
        const legacy = LiteGraph.alt_drag_do_clone_nodes;
        LiteGraph.alt_drag_do_clone_nodes = true;
        dst.pos = [400, 100];
        try {
            altDrag(canvas);
            expect(graph._nodes.length).toBe(3);
        } finally {
            LiteGraph.alt_drag_do_clone_nodes = legacy;
        }
    });

    test('is one undo step, with or without the input links, and closes its transaction', () => {
        for (const shiftKey of [false, true]) {
            const { canvas, graph, src, dst } = setup();
            src.connect(0, dst, 1);
            const before = history(graph);
            canvas.pointer.lastClick = null;
            canvas.processMouseDown(ev(450, 110, { altKey: true, shiftKey }));
            canvas.processMouseMove(ev(470, 130, { altKey: true, shiftKey }));
            canvas.processMouseMove(ev(500, 300, { altKey: true, shiftKey }));
            canvas.processMouseUp(ev(500, 300, { altKey: true, shiftKey }));
            expect(graph._nodes).toHaveLength(3);
            expect(graph.isInTransaction).toBe(false);
            expect(history(graph) - before).toBe(1);
            graph.actionHistoryBack();
            expect(graph._nodes).toHaveLength(2);
        }
    });

    test('a press without a drag and a cancelled drag are one undo step too', () => {
        for (const end of ['click', 'cancel']) {
            const { canvas, graph } = setup();
            const before = history(graph);
            canvas.pointer.lastClick = null;
            canvas.processMouseDown(ev(450, 110, { altKey: true }));
            if (end === 'cancel') {
                canvas.processMouseMove(ev(500, 300, { altKey: true }));
                canvas.pointer.cancel();
            } else canvas.processMouseUp(ev(450, 110, { altKey: true }));
            expect(graph.isInTransaction).toBe(false);
            expect(graph._nodes).toHaveLength(3);
            expect(history(graph) - before).toBe(1);
        }
    });

    test('with node dragging off, the copy is still one undo step', () => {
        const { canvas, graph } = setup();
        canvas.allow_dragnodes = false;
        const before = history(graph);
        canvas.pointer.lastClick = null;
        canvas.processMouseDown(ev(450, 110, { altKey: true }));
        expect(graph.isInTransaction).toBe(false);
        canvas.processMouseUp(ev(450, 110, { altKey: true }));
        expect(graph._nodes).toHaveLength(3);
        expect(history(graph) - before).toBe(1);
    });
});
