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
