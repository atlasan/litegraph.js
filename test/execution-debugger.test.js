// ExecutionDebugger: breakpoints that pause after the chain, held events, step and resume, watches
// (roadmap FLW-16, agents/plans/2027-01-02-flow-debugger.md).
import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { ExecutionDebugger } from '../src/executiondebugger.js';
import { ExecutionTrace } from '../src/executiontrace.js';
import { previewValue } from '../src/tracevalues.js';
import '../src/subgraph.js';

let log;
const made = [];
const debuggerFor = (...args) => { const debug = new ExecutionDebugger(...args); made.push(debug); return debug; };
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    /** adds one to what it gets and passes the event on */
    class Link { constructor() { this.addInput('go', LiteGraph.ACTION); this.addInput('v', 'number'); this.addOutput('then', LiteGraph.EVENT); this.addOutput('v', 'number'); this.properties = { password: 'secret' }; }
        onAction(action, param) { const v = (this.getInputData(1) ?? 0) + 1; log.push(`${this.title}=${v}`); this.setOutputData(1, v); this.triggerSlot(0, param); log.push(`/${this.title}`); } }
    Link.title = 'Link';
    class Tick { constructor() { this.addOutput('n', 'number'); this.n = 0; } onExecute() { this.setOutputData(0, ++this.n); log.push(`${this.title}${this.n}`); } }
    class Read { constructor() { this.addInput('n', 'number'); } onExecute() { log.push(`${this.title}<${this.getInputData(0)}`); } }
    LiteGraph.registerNodeType('dbg/link', Link); LiteGraph.registerNodeType('dbg/tick', Tick); LiteGraph.registerNodeType('dbg/read', Read);
});
beforeEach(() => { log = []; for (const level of ['info', 'debug', 'log', 'warn', 'error']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => { for (const debug of made.splice(0)) debug.detach(); LiteGraph.setDispatchTap(null); jest.restoreAllMocks(); });

const add = (graph, type, title) => { const node = LiteGraph.createNode(`dbg/${type}`); node.title = title; graph.add(node); return node; };
const run = (graph) => { graph.status = LGraph.STATUS_RUNNING; return graph; };
function chain(model) {
    const graph = new LGraph();
    if (model) graph.setExecutionModel(model);
    const [a, b, c] = ['a', 'b', 'c'].map((name) => add(graph, 'link', name));
    for (const [from, to] of [[a, b], [b, c]]) { from.connect(0, to, 0); from.connect(1, to, 1); }
    return { graph: run(graph), a, b, c };
}
const values = (list) => Object.fromEntries(list.map(({ name, text }) => [name, text]));
const free = (debug) => { debug.detach(); expect(LiteGraph._debug_gate).toBeNull(); expect(LiteGraph.setDispatchTap(null)).toBeNull(); };

test('the chain ends, then the graph pauses, with the values of that moment', () => {
    const { graph, a, b } = chain();
    const debug = debuggerFor(graph), paused = [];
    debug.events.on('paused', ({ detail }) => { expect(graph.paused).toBe(true); paused.push(detail); });
    expect([debug.active, LiteGraph._debug_gate]).toEqual([false, null]);
    debug.addBreakpoint(b);
    a.actionDo('go', { from: 'test' });
    expect(log).toEqual(['a=1', 'b=2', 'c=3', '/c', '/b', '/a']);
    expect(paused).toHaveLength(1);
    const { hit, calls, reason } = debug.moment;
    expect([reason, hit.path, hit.kind, hit.action, hit.count]).toEqual(['breakpoint', b.getPath(), 'action', 'go', 1]);
    expect([values(hit.inputs), values(hit.outputs), hit.param.text]).toEqual([{ v: '1' }, { v: '2' }, '{from: "test"}']);
    expect(values(hit.properties).password).toBe('•••');
    // in the order they began, each with its own values
    expect(calls.map(({ title, values: kept }) => [title, values(kept.inputs).v, values(kept.outputs).v])).toEqual([['a', 'undefined', '1'], ['b', '1', '2'], ['c', '2', '3']]);
    expect(debug.resume()).toBe(true);
    expect([graph.paused, debug.paused, debug.moment]).toEqual([false, false, null]);
    free(debug);
});

test.each(['legacy', 'step', 'strict', 'event', 'ancestors'])('%s: same order and values as without a debugger', (model) => {
    const play = (watched) => {
        log = [];
        const { graph, a, b, c } = chain(model);
        const tick = add(graph, 'tick', 't'), read = add(graph, 'read', 'r');
        tick.connect(0, read, 0);
        const debug = watched ? debuggerFor(graph) : null;
        if (debug) { debug.addBreakpoint(b); debug.addBreakpoint(read); debug.addWatch(c, 'output', 'v'); }
        for (let i = 0; i < 4; i++) {
            a.actionDo('go'); debug?.resume();
            graph.runStep(); debug?.resume();
        }
        if (debug) { expect(debug.hits.length).toBeGreaterThan(4); free(debug); }
        return [log, c.getOutputData(1), tick.n];
    };
    expect(play(true)).toEqual(play(false));
});

test('the step that hit it ends, and the loop then stands still until resume', () => {
    const graph = run(new LGraph()), tick = add(graph, 'tick', 't'), read = add(graph, 'read', 'r');
    tick.connect(0, read, 0);
    const debug = debuggerFor(graph);
    debug.addBreakpoint(tick);
    graph.step({ dt: 0.1 }); graph.step({ dt: 0.1 });
    expect(log).toEqual(['t1', 'r<1']);
    expect(debug.step()).toBe(true); // one real step, with a hit in it
    expect([log.slice(2), debug.moment.reason, graph.paused]).toEqual([['t2', 'r<2'], 'breakpoint', true]);
    debug.removeBreakpoint(tick);
    expect([graph.paused, debug.active]).toEqual([true, true]); // removing it does not let the graph go on
    debug.step();
    expect([debug.moment.reason, debug.moment.hit, debug.moment.calls.map((call) => call.title)]).toEqual(['step', null, ['t', 'r']]);
    debug.resume();
    expect([graph.paused, debug.active, LiteGraph._debug_gate]).toEqual([false, false, null]);
});

test('events from outside wait, step takes one, resume runs the rest in order until the next stop', () => {
    const { graph, a, b, c } = chain(), other = add(graph, 'link', 'o');
    const debug = debuggerFor(graph);
    debug.addBreakpoint(b);
    a.actionDo('go'); log = [];
    other.actionDo('go'); c.actionDo('go'); a.actionDo('go'); other.triggerSlot(0); other.actionDo('go');
    expect([log, debug.held.map((item) => item.title)]).toEqual([[], ['o', 'c', 'a', 'o', 'o']]);
    debug.step();
    expect([log, debug.held.length, debug.moment.reason, graph.paused]).toEqual([['o=1', '/o'], 4, 'step', true]);
    log = []; debug.resume();
    expect(log.filter((line) => !line.startsWith('/'))).toEqual(['c=3', 'a=1', 'b=2', 'c=3']);
    expect([debug.paused, debug.held.length]).toEqual([true, 2]);
    log = []; graph.resume(); // the graph's own resume does the same
    expect([log, debug.held.length, graph.paused]).toEqual([['o=1', '/o'], 0, false]);
    free(debug);
});

test('events can run or be dropped while it is paused, and only so many wait', () => {
    const { graph, a, b, c } = chain();
    const dropped = []; graph.events.on('event-dropped', ({ detail }) => dropped.push(detail.reason));
    const debug = debuggerFor(graph, { heldEvents: 1 });
    debug.addBreakpoint(b); a.actionDo('go'); log = [];
    c.actionDo('go'); c.actionDo('go');
    expect([log, debug.held.length, debug.lost, dropped]).toEqual([[], 1, 1, ['paused']]);
    debug.configure({ events: 'drop' }); c.actionDo('go');
    expect([log, debug.lost]).toEqual([[], 2]);
    debug.configure({ events: 'run' }); c.actionDo('go');
    expect(log).toEqual(['c=3', '/c']);
    free(debug);
    // a plain pause is as before
    graph.pause(); log = []; c.actionDo('go'); graph.resume();
    expect(log).toEqual(['c=3', '/c']);
});

test('every Nth time, a condition on an input, log only, off', () => {
    const graph = run(new LGraph()), tick = add(graph, 'tick', 't'), read = add(graph, 'read', 'r');
    tick.connect(0, read, 0);
    const debug = debuggerFor(graph), stops = [];
    debug.events.on('paused', ({ detail }) => { stops.push(detail.hit.inputs[0].value); });
    const steps = (count) => { stops.length = 0; for (let i = 0; i < count; i++) { graph.runStep(); debug.resume(); } return [...stops]; };
    debug.addBreakpoint(read, { every: 3 });
    expect(steps(7)).toEqual([3, 6]);
    debug.addBreakpoint(read, { every: 1, when: { input: 'n', is: 'above', value: 9 } });
    expect(steps(4)).toEqual([10, 11]);
    debug.addBreakpoint(read, { when: { input: 'n', is: 'equals', value: '13' } });
    expect(steps(4)).toEqual([13]);
    debug.addBreakpoint(read, { when: null, log: true });
    const before = debug.hits.length;
    expect([steps(3), debug.hits.length - before]).toEqual([[], 3]);
    debug.addBreakpoint(read, { log: false, enabled: false });
    expect([steps(2), debug.active]).toEqual([[], false]);
    debug.addBreakpoint(read, { enabled: true }); debug.configure({ enabled: false });
    expect([steps(2), debug.active]).toEqual([[], false]);
    expect(() => debug.addBreakpoint(read, { every: 0 })).toThrow(RangeError);
    expect(() => debug.addBreakpoint(read, { when: { input: 'n', is: 'like', value: 1 } })).toThrow(RangeError);
    expect(() => debug.configure({ events: 'later' })).toThrow(RangeError);
    expect(() => debug.configure({ hold: true })).toThrow(TypeError);
});

test('inside a subgraph: the document pauses', () => {
    const graph = new LGraph(), sub = LiteGraph.createNode('graph/subgraph');
    graph.add(sub);
    const inner = add(sub.subgraph, 'tick', 'inner'), after = add(graph, 'tick', 'after');
    run(graph);
    const debug = debuggerFor(graph);
    debug.addBreakpoint(inner);
    graph.runStep();
    expect([log.includes('inner1'), log.includes('after1'), graph.paused, debug.moment.hit.path]).toEqual([true, true, true, `${sub.id}:${inner.id}`]);
    expect(after.n).toBe(1);
    free(debug);
});

test('stop, and a node that is gone, leave nothing waiting', () => {
    const { graph, a, b, c } = chain();
    const debug = debuggerFor(graph);
    debug.addBreakpoint(b); a.actionDo('go'); c.actionDo('go');
    const gone = add(graph, 'link', 'gone'); gone.actionDo('go'); graph.remove(gone);
    debug.step(); log = []; debug.step(); // `gone` is skipped: this is a graph step
    expect([log, debug.lost]).toEqual([[], 1]);
    c.actionDo('go'); graph.stop();
    expect([debug.held.length, debug.paused, debug.moment]).toEqual([0, false, null]);
    free(debug);
});

test('a stopped graph is not paused, but its values are kept', () => {
    const { graph, a, b } = chain(); graph.status = LGraph.STATUS_STOPPED;
    const debug = debuggerFor(graph);
    debug.addBreakpoint(b); a.actionDo('go');
    expect([graph.paused, debug.paused, debug.moment.paused, debug.moment.hit.inputs[0].value]).toEqual([false, false, false, 1]);
    free(debug);
});

test('undo brings a node back with its breakpoint', async () => {
    const graph = run(new LGraph()); add(graph, 'tick', 'first');
    graph.transact('first', () => {});
    graph.beforeChange(); graph.afterChange();
    const tick = add(graph, 'tick', 't'), path = tick.getPath();
    const debug = debuggerFor(graph);
    debug.addBreakpoint(tick);
    const saved = graph.serialize();
    graph.remove(tick);
    graph.runStep(); expect(debug.hits).toHaveLength(0);
    graph.configure(saved); run(graph);
    expect(graph.resolvePath(path)).not.toBe(tick);
    graph.runStep();
    expect(debug.hits.map((hit) => hit.path)).toEqual([path]);
    free(debug);
});

test('the copy a host runs stops, at the same paths, and its own step is used', () => {
    const { graph, a } = chain();
    graph.status = LGraph.STATUS_STOPPED;
    graph.isRunningCopy = (other) => other.copyOf === graph;
    const debug = debuggerFor(graph);
    debug.addBreakpoint(a);
    const copy = new LGraph(); copy.configure(graph.serialize()); copy.copyOf = graph; run(copy);
    const steps = []; copy.debugStep = () => { steps.push(copy.paused); copy.step({ dt: 0.5 }); };
    copy.resolvePath(a.getPath()).actionDo('go');
    expect([copy.paused, graph.paused, debug.moment.hit.graph]).toEqual([true, false, copy]);
    copy.resolvePath(a.getPath()).actionDo('go');
    expect(debug.held).toHaveLength(1);
    debug.step(); debug.step();
    expect([steps, copy.paused, debug.held.length]).toEqual([[false], true, 0]);
    copy.stop();
    expect([debug.paused, debug.hits[0].graph, debug._roots.size]).toEqual([false, null, 1]);
    run(copy); copy.resolvePath(a.getPath()).actionDo('go'); // started again: found again
    expect(copy.paused).toBe(true);
    debug.configure({ copies: false });
    expect(copy.paused).toBe(false);
    free(debug);
});

test('watches keep the last values, equal ones once with their count', () => {
    const graph = run(new LGraph()), tick = add(graph, 'tick', 't'), read = add(graph, 'read', 'r');
    tick.connect(0, read, 0);
    const debug = debuggerFor(graph, { watchValues: 2 });
    debug.addWatch(tick, 'output', 'n'); debug.addWatch(read, 'input', 'n');
    for (let i = 0; i < 3; i++) graph.runStep();
    tick.onExecute = () => {}; graph.runStep();
    expect(debug.listWatches().map((watch) => watch.values.map(({ value, count }) => [value, count]))).toEqual([[[2, 1], [3, 2]], [[2, 1], [3, 2]]]);
    expect(graph.paused).toBe(false);
    free(debug);
});

test('stored and loaded; an entry that is not valid is left out', () => {
    const { graph, a, b } = chain();
    const debug = debuggerFor(graph);
    debug.addBreakpoint(b, { every: 2, when: { input: 'v', is: 'below', value: 5 } }); debug.addWatch(a, 'output', 'v');
    const stored = JSON.parse(JSON.stringify(debug));
    const second = debuggerFor(graph).load({ breakpoints: [...stored.breakpoints, { path: '9', every: -1 }, {}], watches: stored.watches });
    expect(second.toJSON()).toEqual(stored);
    debug.detach(); free(second);
});

test('a phase of the host waits while the debugger has paused the graph', () => {
    const { graph, a, b } = chain();
    LiteGraph.phases.has('dbg') || LiteGraph.registerPhase('dbg');
    const walk = jest.spyOn(graph, 'visitNodes');
    const debug = debuggerFor(graph);
    debug.addBreakpoint(b); a.actionDo('go'); walk.mockClear();
    graph.runPhase('dbg'); expect(walk).not.toHaveBeenCalled();
    debug.resume(); graph.runPhase('dbg'); expect(walk).toHaveBeenCalled();
    free(debug);
});

test('a trace with values beside a debugger, and another tap below and above', () => {
    const { graph, a } = chain(), seen = [];
    LiteGraph.setDispatchTap((record) => seen.push(Object.keys(record)));
    const trace = new ExecutionTrace(graph, { values: 3 }).start(), debug = debuggerFor(graph);
    debug.addBreakpoint(a);
    a.actionDo('go', 'abcdef');
    expect(trace.entries()[0].values.param).toEqual({ text: 'abc…' });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((keys) => !keys.includes('begun'))).toBe(true);
    debug.detach(); trace.stop();
    expect(LiteGraph.setDispatchTap(null)).not.toBeNull();
});

test('previews are short, safe and taken at once', () => {
    const cyclic = { name: 'x', token: 'abc', list: [1, { deep: [2] }], get bad() { throw new Error('ran'); } }; cyclic.self = cyclic;
    const { text } = previewValue(cyclic, 400);
    expect(text).toContain('name: "x", token: "•••", list: [1, {deep: […]}], bad: (getter), self: {');
    expect(previewValue(new Float32Array(4), 50).text).toBe('Float32Array(4) [0, 0, 0, 0]');
    expect(previewValue(Array.from({ length: 1e6 }, (_, i) => i), 20).text).toHaveLength(21);
    expect([previewValue(NaN), previewValue(undefined), previewValue('long text', 4)]).toEqual([{ text: 'NaN', value: NaN }, { text: 'undefined', value: undefined }, { text: 'long…' }]);
});

test('a host frame of several calls is not split by a pause', () => {
    const { graph, a, b } = chain(), debug = debuggerFor(graph);
    debug.addBreakpoint(b);
    const frame = () => LiteGraph.runHostFrame(() => {
        b.actionDo('go', 1);
        expect([graph.paused, debug.pause(), debug.step()]).toEqual([false, false, false]);
        a.actionDo('go', 2);
        return 7;
    });
    expect(frame()).toBe(7);
    expect([graph.paused, debug.moment.hits.length]).toEqual([true, 2]);
    graph.debugStep = frame;
    debug.step();
    expect([graph.paused, debug.moment.hits.length]).toEqual([true, 2]);
    free(debug);
});
