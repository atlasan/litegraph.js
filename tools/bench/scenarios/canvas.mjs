// The canvas in a real browser: redraw, pan, pointer and editing gestures on a grid document.
// `calls` counts 2D context calls per redraw: the same on every machine.
export function countCalls(run, byName = null) {
    const proto = CanvasRenderingContext2D.prototype;
    const saved = new Map();
    let calls = 0;
    for (const name of Object.getOwnPropertyNames(proto)) {
        const own = Object.getOwnPropertyDescriptor(proto, name);
        if (typeof own.value !== 'function') continue;
        saved.set(name, own);
        proto[name] = function count(...args) { calls++; if (byName) byName[name] = (byName[name] ?? 0) + 1; return own.value.apply(this, args); };
    }
    try { run(); } finally { for (const [name, own] of saved) Object.defineProperty(proto, name, own); }
    return calls;
}

function view({ LGraphCanvas, graphs, mount }, count, { scale = 1, types, reroutes = false } = {}) {
    const { graph, nodes } = graphs.document(count, types ? { types } : {});
    if (reroutes) {
        let turn = 0;
        for (const link of Object.values(graph.links)) if (turn++ % 10 === 0) {
            const a = graph.getNodeById(link.origin_id), b = graph.getNodeById(link.target_id);
            graph.addReroute([(a.pos[0] + b.pos[0]) / 2 + 100, (a.pos[1] + b.pos[1]) / 2 + 30], link);
        }
    }
    const element = document.createElement('canvas');
    element.width = 1600;
    element.height = 1000;
    element.tabIndex = 0;
    mount.append(element);
    const canvas = new LGraphCanvas(element, graph);
    canvas.stopRendering();
    canvas.ds.scale = scale;
    canvas.ds.offset = [40, 80];
    canvas.draw(true, true);
    const send = (type, x, y, buttons = 0) => element.dispatchEvent(new PointerEvent(type, {
        clientX: element.getBoundingClientRect().left + x, clientY: element.getBoundingClientRect().top + y,
        bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: 'mouse', button: type === 'pointermove' ? -1 : 0, buttons,
    }));
    return { graph, nodes, canvas, send, teardown: () => { canvas.dispose?.(); element.remove(); } };
}
const draw = (scale, options) => (ctx, size) => {
    const { canvas, teardown } = view(ctx, size, { scale, ...options });
    const run = () => canvas.draw(true, true);
    return { run, counters: () => ({ calls: countCalls(run), visible: canvas.visible_nodes?.length }), teardown };
};
/** a 2D context that draws nothing: what is left is the library's own work per frame */
function blankContext(canvas) {
    const state = { canvas, font: '10px sans-serif', fillStyle: '#000000', strokeStyle: '#000000', globalAlpha: 1, lineWidth: 1, textAlign: 'start', textBaseline: 'alphabetic', shadowColor: 'rgba(0, 0, 0, 0)' };
    for (const name of Object.getOwnPropertyNames(CanvasRenderingContext2D.prototype)) {
        if (typeof Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, name).value === 'function') state[name] = () => {};
    }
    state.measureText = (text) => ({ width: String(text).length * 7 });
    return state;
}
const library = (scale) => (ctx, size) => {
    const { canvas, teardown } = view(ctx, size, { scale });
    canvas.ctx = blankContext(canvas.canvas);
    canvas.bgctx = blankContext(canvas.bgcanvas);
    return { run: () => canvas.draw(true, true), teardown };
};
const needs = ['canvas'];

export default [
    { id: 'canvas/redraw', title: 'Redraw at zoom 1', unit: 'frame', paced: true, sizes: [900, 5000], needs, setup: draw(1) },
    { id: 'canvas/library', title: 'Redraw at zoom 1 without raster work (no-op 2D context)', unit: 'frame', sizes: [900, 5000], needs, setup: library(1) },
    { id: 'canvas/library-far', title: 'Redraw the overview without raster work', unit: 'frame', sizes: [900], needs, setup: library(0.35) },
    { id: 'canvas/redraw-far', title: 'Redraw the overview at zoom 0.35', unit: 'frame', paced: true, sizes: [900], needs, setup: draw(0.35) },
    { id: 'canvas/redraw-widgets', title: 'Redraw nodes full of widgets', unit: 'frame', paced: true, sizes: [900], needs, setup: draw(1, { types: ['bench/widgets'] }) },
    { id: 'canvas/redraw-reroutes', title: 'Redraw with a reroute on every tenth link', unit: 'frame', paced: true, sizes: [900], needs, setup: draw(1, { reroutes: true }) },
    {
        id: 'canvas/pan', title: 'Pan by a few pixels and redraw', unit: 'frame', paced: true, sizes: [900], needs,
        setup(ctx, size) {
            const { canvas, teardown } = view(ctx, size);
            let turn = 0;
            return { run: () => { canvas.ds.offset[0] += turn++ % 100 < 50 ? -3 : 3; canvas.draw(true, true); }, teardown };
        },
    },
    {
        id: 'canvas/live', title: 'Step the graph and redraw the nodes, as a running editor does', unit: 'frame', paced: true, sizes: [900], needs,
        setup(ctx, size) {
            const { canvas, graph, teardown } = view(ctx, size);
            return { run: () => { graph.step({ dt: 0.016 }); canvas.draw(true, false); }, teardown };
        },
    },
    {
        id: 'canvas/pointer', title: 'Move the pointer over the graph, no button', unit: 'move', sizes: [900, 5000], needs,
        setup(ctx, size) {
            const { send, teardown } = view(ctx, size);
            let turn = 0;
            return { run: () => { turn++; send('pointermove', 50 + (turn * 37) % 1500, 50 + (turn * 23) % 900); }, teardown };
        },
    },
    {
        id: 'canvas/drag', title: 'Drag a node and redraw', unit: 'frame', paced: true, sizes: [900], needs,
        setup(ctx, size) {
            const { canvas, nodes, send, teardown } = view(ctx, size);
            const at = canvas.ds.convertOffsetToCanvas([nodes[0].pos[0] + 60, nodes[0].pos[1] - 12]);
            send('pointermove', at[0], at[1]);
            send('pointerdown', at[0], at[1], 1);
            let turn = 0;
            return {
                run: () => { turn++; send('pointermove', at[0] + 20 + (turn * 7) % 200, at[1] + 20 + (turn * 5) % 120, 1); canvas.draw(); },
                check: () => nodes[0].pos[0] !== 0,
                teardown: () => { send('pointerup', at[0], at[1]); teardown(); },
            };
        },
    },
    {
        id: 'canvas/select-all', title: 'Select every node, then none', unit: 'pair', sizes: [900], needs,
        setup(ctx, size) {
            const { canvas, teardown } = view(ctx, size);
            return { run: () => { canvas.selectNodes(); canvas.deselectAllNodes(); }, teardown };
        },
    },
];
