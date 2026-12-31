import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { ExecutionTrace } from '../src/executiontrace.js';
import '../src/subgraph.js';

let clock;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Work { constructor() { this.addInput('go', LiteGraph.ACTION); this.addOutput('done', LiteGraph.EVENT); this.properties = { cost: 5, fail: false }; }
        onExecute() { clock += this.properties.cost; if (this.properties.fail) throw new Error('broken'); }
        onAction() { clock += 1; this.triggerSlot(0); clock += 2; } }
    LiteGraph.registerNodeType('trace/work', Work);
});
beforeEach(() => {
    clock = 100;
    jest.spyOn(LiteGraph, 'getTime').mockImplementation(() => clock);
    jest.spyOn(performance, 'now').mockImplementation(() => clock);
    for (const level of ['info', 'debug', 'log', 'warn', 'error']) jest.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => { LiteGraph.setDispatchTap(null); jest.restoreAllMocks(); });

const work = (graph, properties = {}) => { const node = LiteGraph.createNode('trace/work'); Object.assign(node.properties, properties); graph.add(node); return node; };

test('records runs with their time, and nothing before start or after stop', () => {
    const graph = new LGraph();
    const a = work(graph, { cost: 3 }), b = work(graph, { cost: 7 });
    const trace = new ExecutionTrace(graph);
    graph.runStep();
    expect(trace.total).toBe(0);
    trace.start(); graph.runStep(); trace.stop();
    expect(LiteGraph.setDispatchTap(null)).toBeNull();
    graph.runStep();
    expect(trace.entries().map(({ kind, path, ms, selfMs, depth }) => [kind, path, ms, selfMs, depth]))
        .toEqual([['execute', a.getPath(), 3, 3, 1], ['execute', b.getPath(), 7, 7, 1]]);
    expect(trace.summary().map((row) => row.path)).toEqual([b.getPath(), a.getPath()]);
});

test('a node that calls others: its own time leaves theirs out, also for calls in a row', () => {
    const graph = new LGraph();
    const [a, b, c] = [work(graph), work(graph), work(graph)];
    a.connect(0, b, 0); b.connect(0, c, 0);
    const trace = new ExecutionTrace(graph).start();
    a.actionDo('go', null, {}); a.actionDo('go', null, {});
    trace.stop();
    const rows = trace.entries().map(({ path, depth, ms, selfMs }) => [path, depth, ms, selfMs]);
    const once = [[c.getPath(), 3, 3, 3], [b.getPath(), 2, 6, 3], [a.getPath(), 1, 9, 3]];
    expect(rows).toEqual([...once, ...once]);
    expect(trace.summary('ms')[0]).toMatchObject({ path: a.getPath(), actions: 2, ms: 18, selfMs: 6, maxMs: 9 });
});

test('keeps the last entries, counts them all, and a new limit keeps the newest', () => {
    const graph = new LGraph(); work(graph);
    const trace = new ExecutionTrace(graph, { limit: 3 }).start();
    for (let i = 0; i < 5; i++) graph.runStep();
    expect(trace.entries().map((e) => e.seq)).toEqual([3, 4, 5]);
    expect(trace.summary()[0].executions).toBe(5);
    trace.limit = 2; graph.runStep();
    expect(trace.entries().map((e) => e.seq)).toEqual([5, 6]);
    trace.limit = 4; graph.runStep();
    expect(trace.entries().map((e) => e.seq)).toEqual([5, 6, 7]);
    trace.clear(); expect([trace.total, trace.entries(), trace.summary()]).toEqual([0, [], []]);
    expect(() => { trace.limit = 0; }).toThrow(RangeError);
    trace.stop();
});

test('errors, refused calls and toJSON', () => {
    const graph = new LGraph(); graph.setErrorPolicy?.('continue');
    const node = work(graph, { fail: true });
    const trace = new ExecutionTrace(graph).start();
    try { graph.runStep(); } catch { /* the stop policy */ }
    LiteGraph.ExecutionEngine.drop(node, 'mode');
    trace.stop();
    expect(trace.summary()[0]).toMatchObject({ errors: 1, dropped: 1 });
    expect(JSON.parse(JSON.stringify(trace)).entries.map((e) => [e.kind, e.error, e.reason])).toEqual([['execute', 'broken', undefined], ['dropped', null, 'mode']]);
    expect(graph._events.has('event-dropped')).toBe(false);
});

test('other documents are left out, and subgraph nodes have their path', () => {
    const graph = new LGraph(), other = new LGraph();
    const outer = LiteGraph.createNode('graph/subgraph'); graph.add(outer);
    const inner = work(outer.subgraph); work(other);
    const trace = new ExecutionTrace(outer.subgraph).start();
    graph.runStep(); other.runStep(); trace.stop();
    expect(trace.graph).toBe(graph);
    expect(trace.entries().map((e) => e.path)).toEqual([inner.getPath(), outer.getPath()]);
    expect(trace.entries()[1].selfMs).toBe(0);
});

test('taps chain in any order of start, stop and setDispatchTap', () => {
    const graph = new LGraph(); work(graph);
    const before = jest.fn(); LiteGraph.setDispatchTap(before);
    const one = new ExecutionTrace(graph).start(), two = new ExecutionTrace(graph).start();
    graph.runStep();
    expect([one.total, two.total, before.mock.calls.length > 0]).toEqual([1, 1, true]);
    // someone puts theirs on top and passes on
    let below; const above = jest.fn((record) => below(record)); below = LiteGraph.setDispatchTap(above);
    one.stop(); two.stop();
    before.mockClear(); graph.runStep();
    expect([one.total, two.total, before.mock.calls.length > 0]).toEqual([1, 1, true]);
    one.start(); graph.runStep();
    expect(one.total).toBe(2);
    one.stop();
    expect(LiteGraph.setDispatchTap(null)).toBe(above);
});

test('records the copy a host runs, under the paths of the edited document', () => {
    const edited = new LGraph(), copy = new LGraph(), other = new LGraph();
    const outer = LiteGraph.createNode('graph/subgraph'); edited.add(outer); work(outer.subgraph);
    copy.configure(edited.serialize()); work(other);
    edited.isRunningCopy = jest.fn((graph) => graph === copy);
    const trace = new ExecutionTrace(edited).start();
    copy.runStep(); copy.runStep(); other.runStep();
    const node = copy._nodes[0].subgraph._nodes[0];
    LiteGraph.ExecutionEngine.drop(node, 'mode');
    trace.stop();
    expect(edited.isRunningCopy.mock.calls.map(([graph]) => graph)).toEqual([copy, other]);
    const row = trace.summary().find(({ path }) => path === outer.subgraph._nodes[0].getPath());
    expect(row).toMatchObject({ executions: 2, dropped: 1 });
    expect([edited, copy].map((graph) => graph._events.has('event-dropped'))).toEqual([false, false]);
    copy.runStep();
    expect(trace.summary().find(({ path }) => path === row.path).executions).toBe(2);
    const without = new ExecutionTrace(edited, { copies: false }).start();
    copy.runStep(); without.stop();
    expect(without.total).toBe(0);
});
