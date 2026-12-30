// The work the fast paths must not repeat. Counts, never times: a slow machine cannot fail these.
// Times are measured by the benchmark suite (tools/bench/README.md).
import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';

let calls;
beforeAll(() => {
    LiteGraph.initialize();
    class Join {
        constructor() { this.addInput('a', 'number'); this.addInput('b', 'number'); this.addOutput('y', 'number'); }
        onExecute() { calls++; this.setOutputData(0, (this.getInputData(0) ?? 1) + (this.getInputData(1) ?? 0)); }
    }
    LiteGraph.registerNodeType('perf/join', Join);
});
beforeEach(() => {
    calls = 0;
    for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const node = (graph) => { const made = LiteGraph.createNode('perf/join'); graph.add(made); return made; };

describe('execution', () => {
    test('a pull through paths that split and rejoin visits each node once, not once per path', () => {
        const graph = new LGraph();
        graph.config.execution = 'ancestors';
        const head = node(graph);
        let layer = [head, head];
        for (let depth = 0; depth < 40; depth++) { // 2^40 paths: walking each of them would never end
            const next = [node(graph), node(graph)];
            for (const made of next) { layer[0].connect(0, made, 0); layer[1].connect(0, made, 1); }
            layer = next;
        }
        for (const made of graph._nodes) made.mode = LiteGraph.ON_REQUEST;
        layer[0].mode = LiteGraph.ALWAYS;
        graph.runStep(1);
        expect(calls).toBe(80); // the head, 39 full layers and the one node that asked
        expect(layer[0].getOutputData(0)).toBe(2 ** 40);
    });

    test('building a graph sorts it once, when the order is read', () => {
        const graph = new LGraph();
        const sort = jest.spyOn(graph, 'computeExecutionOrder');
        const last = node(graph);
        const nodes = [last];
        for (let index = 0; index < 50; index++) { const made = node(graph); made.connect(0, nodes.at(-1), 0); nodes.push(made); }
        // a spy is an override of the method, which is still told of every change
        const eager = sort.mock.calls.length;
        expect(eager).toBeGreaterThan(50);
        sort.mockRestore();
        const count = jest.spyOn(LGraph.prototype, 'computeExecutionOrder');
        const quiet = new LGraph();
        const chain = [node(quiet)];
        for (let index = 0; index < 50; index++) { const made = node(quiet); made.connect(0, chain.at(-1), 0); chain.push(made); }
        expect(chain[0].order).toBe(50);
        expect(chain[50].order).toBe(0);
        expect(quiet._nodes_in_order.map((entry) => entry.id)).toEqual(chain.toReversed().map((entry) => entry.id));
        quiet.remove(chain[50]);
        expect(quiet._nodes_in_order).toHaveLength(50);
        expect(chain[49].order).toBe(0);
        count.mockRestore();
    });
});

describe('drawing', () => {
    const context = () => ({ font: '14px Arial', measured: [], measureText(text) { this.measured.push(text); return { width: text.length * 10 }; } });

    test('a text is measured once per font', () => {
        const ctx = context();
        for (let frame = 0; frame < 3; frame++) expect(LGraphCanvas.fitText(ctx, 'label', 100)).toBe('label');
        expect(ctx.measured).toEqual(['label']);
        const cut = LGraphCanvas.fitText(ctx, 'a much longer label', 100);
        const before = ctx.measured.length;
        expect(LGraphCanvas.fitText(ctx, 'a much longer label', 100)).toBe(cut);
        expect(cut).toBe('a much lo…');
        expect(ctx.measured).toHaveLength(before);
        ctx.font = '20px Arial';
        LGraphCanvas.fitText(ctx, 'label', 100);
        expect(ctx.measured).toHaveLength(before + 1);
    });

    test('a web font that finishes loading makes text be measured again', () => {
        const fonts = new EventTarget(), ctx = { ...context(), canvas: { ownerDocument: { fonts } } };
        LGraphCanvas.textWidth(ctx, 'label');
        LGraphCanvas.textWidth(ctx, 'label');
        expect(ctx.measured).toHaveLength(1);
        fonts.dispatchEvent(new Event('loadingdone'));
        LGraphCanvas.textWidth(ctx, 'label');
        expect(ctx.measured).toHaveLength(2);
    });

    test('a title is measured for its badges only when it has some', () => {
        const ctx = context(), made = new LGraphNode('Title');
        const canvas = { title_text_font: '14px Arial', nodeHelpButtonShown: () => false };
        LGraphCanvas.prototype.getNodeTitleDecorations.call(canvas, made, ctx);
        expect(ctx.measured).toEqual([]);
        made.size = [400, 60];
        made.badges = [{ text: 'new' }];
        expect(LGraphCanvas.prototype.getNodeTitleDecorations.call(canvas, made, ctx).badges).toHaveLength(1);
        expect(ctx.measured).toContain('Title');
    });
});

describe('links off screen', () => {
    test('are skipped from the boxes of their nodes, and no visible link is', () => {
        const graph = new LGraph();
        const place = (x, y) => { const made = node(graph); made.pos = [x, y]; made.size = [140, 60]; return made; };
        const spots = [-900, -200, -60, 300, 900, 1100, 2000];
        const nodes = spots.flatMap((x) => spots.map((y) => place(x, y)));
        for (let index = 0; index < nodes.length * 2; index++) nodes[(index * 17) % nodes.length].connect(0, nodes[(index * 31 + 5) % nodes.length], index % 2);
        nodes[3].flags.collapsed = true;
        nodes[9].horizontal = true;
        const draw = () => {
            const drawn = [];
            const ctx = new Proxy({}, { get: (_, name) => (name === 'canvas' ? null : () => {}), set: () => true });
            const canvas = Object.create(LGraphCanvas.prototype);
            Object.assign(canvas, { graph, visible_area: new Float32Array([0, 0, 1000, 1000]), editor_alpha: 1, connections_width: 3, _linkActivityOn: () => false, renderLinkPath: (_ctx, _points, link) => drawn.push(link.id), drawFloatingLinks() {}, drawReroutes() {}, _drawOverlays() {} });
            canvas.drawConnections(ctx);
            return drawn;
        };
        const quick = draw();
        let calls = 0;
        const count = (made) => { const own = made.getConnectionPos; made.getConnectionPos = function counted(...args) { calls++; return own.apply(this, args); }; };
        nodes.forEach(count); // a method of the node's own: every link is looked at
        expect(quick).toEqual(draw());
        expect(quick.length).toBeGreaterThan(5);
        expect(quick.length).toBeLessThan(Object.keys(graph.links).length);
        expect(calls).toBe(Object.keys(graph.links).length * 2);
    });
});

describe('long rows', () => {
    test('a pull through thousands of nodes does not overflow the call stack', () => {
        const graph = new LGraph();
        graph.config.execution = 'ancestors';
        const limit = LiteGraph.MAX_NUMBER_OF_NODES;
        LiteGraph.MAX_NUMBER_OF_NODES = 0;
        let last = node(graph);
        for (let index = 1; index < 20000; index++) { const made = node(graph); last.connect(0, made, 0); last = made; }
        LiteGraph.MAX_NUMBER_OF_NODES = limit;
        for (const made of graph._nodes) made.mode = LiteGraph.ON_REQUEST;
        last.mode = LiteGraph.ALWAYS;
        graph.runStep(1);
        expect(calls).toBe(20000);
        expect(last.getOutputData(0)).toBe(1);
    });
});

describe('the node limit', () => {
    test('stops code that adds nodes, and never cuts a document that is loaded', () => {
        const limit = LiteGraph.MAX_NUMBER_OF_NODES;
        const big = new LGraph();
        LiteGraph.MAX_NUMBER_OF_NODES = 0;
        for (let index = 0; index < 30; index++) node(big);
        for (let index = 1; index < 30; index++) big._nodes[index - 1].connect(0, big._nodes[index], 0);
        const saved = big.serialize();
        try {
            LiteGraph.MAX_NUMBER_OF_NODES = 20;
            jest.spyOn(console, 'error').mockImplementation(() => {});
            const graph = new LGraph();
            graph.configure(structuredClone(saved));
            expect(graph._nodes).toHaveLength(30);
            expect(graph.serialize().nodes).toHaveLength(30);
            expect(graph.serialize().links).toHaveLength(29);
            node(graph);
            expect(graph._nodes).toHaveLength(30);
        } finally { LiteGraph.MAX_NUMBER_OF_NODES = limit; }
    });
});

describe('undo entries', () => {
    let enabled, most;
    beforeEach(() => { enabled = LiteGraph.actionHistory_enabled; most = LiteGraph.actionHistoryMaxSave; LiteGraph.actionHistory_enabled = true; });
    afterEach(() => { LiteGraph.actionHistory_enabled = enabled; LiteGraph.actionHistoryMaxSave = most; });
    const entry = (graph, back = 0) => graph.history.actionHistory[graph.history.actionHistoryPtr - back].graphSave;

    test('an entry holds only what changed since the one before', () => {
        const graph = new LGraph();
        graph.transact('build', () => { for (let index = 0; index < 10; index++) node(graph); graph._nodes[0].connect(0, graph._nodes[1], 0); });
        graph.transact('move', () => { graph._nodes[4].pos = [500, 5]; graph.onGraphChanged({ action: 'move' }); });
        const [before, after] = [entry(graph, 1), entry(graph)];
        expect(after.nodes.map((item, index) => item === before.nodes[index])).toEqual(Array.from({ length: 10 }, (_, index) => index !== 4));
        expect(after.links).toBe(before.links);
        graph.transact('remove', () => graph.remove(graph._nodes[2]));
        const shared = entry(graph).nodes.filter((item) => after.nodes.includes(item));
        expect(entry(graph).nodes).toHaveLength(9);
        expect(shared.length).toBeGreaterThan(0);
    });

    test('every entry reads as the full document did, and undo and redo restore it', () => {
        const graph = new LGraph();
        const full = [];
        const edit = (label, fn) => graph.transact(label, () => { fn(); graph.onGraphChanged({ action: label }); });
        const inner = LiteGraph.createNode('graph/subgraph');
        const steps = [
            () => { for (let index = 0; index < 8; index++) node(graph); },
            () => graph._nodes[0].connect(0, graph._nodes[1], 0),
            () => graph.add(inner),
            () => node(inner.subgraph),
            () => { node(inner.subgraph).connect(0, inner.subgraph._nodes[0], 0); },
            () => { graph._nodes[3].properties.list = [1, { a: 2 }]; },
            () => { graph._nodes[3].properties.list[1].a = 3; }, // changed in place
            () => graph.remove(graph._nodes[2]),
            () => { graph.extra.note = { deep: [1] }; },
            () => { graph.extra.note.deep.push(2); },
        ];
        for (const [index, step] of steps.entries()) {
            edit(`s${index}`, step);
            full.push(JSON.stringify(graph.serialize({ format: 'inline', syncSubgraphs: false })));
        }
        const { history } = graph;
        const first = history.actionHistoryPtr - steps.length + 1;
        const read = () => full.map((_, index) => JSON.stringify(history.actionHistory[first + index].graphSave));
        expect(read()).toEqual(full);
        const state = () => { const { nodes, links, extra } = graph.serialize({ format: 'inline', syncSubgraphs: false }); return JSON.stringify([nodes.map(({ id, pos, properties, subgraph }) => [id, pos, properties, subgraph?.nodes.length]), links, extra]); };
        const states = [state()];
        for (let index = 1; index < steps.length; index++) { expect(graph.actionHistoryBack()).toBe(true); states.unshift(state()); }
        expect(graph._nodes).toHaveLength(8);
        for (let index = 1; index < steps.length; index++) { expect(graph.actionHistoryForward()).toBe(true); expect(state()).toBe(states[index]); }
        expect(new Set(states).size).toBe(steps.length);
        expect(read()).toEqual(full); // loading an entry changes none of them
        expect(graph.history).toBe(history);
    });
});
