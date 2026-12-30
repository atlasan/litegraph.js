import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { ExecutionEngine } from '../src/execution.js';
import { GraphDiagnostics } from '../src/diagnostics.js';
import '../src/subgraph.js';
import '../src/nodes/base.js';

// Diagnostics store, host runtime contract C4 (agents/plans/2026-12-07-host-runtime-contract.md)

const disposers = [];
const track = (dispose) => { disposers.push(dispose); return dispose; };
const tick = () => new Promise((resolve) => queueMicrotask(resolve));

class Thrower {
    constructor() { this.addOutput('out', 'number'); this.throwing = true; }
    onExecute() { if (this.throwing) throw new Error('boom'); this.setOutputData(0, 1); }
}
class Plain { constructor() { this.addInput('in', 'number'); this.addOutput('out', 'number'); } }
class XrNode { static capabilities = ['diag-xr']; constructor() { this.addOutput('pose', 'object'); } }

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    LiteGraph.registerNodeType('diag/thrower', Thrower);
    LiteGraph.registerNodeType('diag/plain', Plain);
    LiteGraph.registerNodeType('diag/xr', XrNode);
});
beforeEach(() => { for (const level of ['info', 'debug', 'log', 'warn', 'error']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => {
    jest.restoreAllMocks();
    while (disposers.length) disposers.pop()();
});

const make = (graph, type) => graph.add(LiteGraph.createNode(type));
const changes = (graph) => {
    const seen = [];
    graph.events.on('diagnostics-changed', ({ detail }) => seen.push(detail));
    return seen;
};

describe('the store', () => {
    test('exists only once read; one per document, shared by inner graphs; stepping allocates none', () => {
        const graph = new LGraph();
        const sub = make(graph, 'graph/subgraph');
        make(graph, 'diag/plain');
        graph.start(0, { manual: true });
        graph.runStep(); graph.runStep();
        expect(graph._diagnostics).toBeUndefined();
        expect(graph.events.has('node-error')).toBe(false);
        const store = graph.diagnostics;
        expect(store).toBeInstanceOf(GraphDiagnostics);
        expect(sub.subgraph.diagnostics).toBe(store);
        expect(graph.diagnostics).toBe(store);
        graph.stop();
    });

    test('report adds, a repeat counts without an event, clear(source) removes; most severe first', async () => {
        const graph = new LGraph();
        const store = graph.diagnostics;
        const seen = changes(graph);
        store.report({ code: 'a', message: 'note', severity: 'info' });
        const warn = store.report({ source: 'mine', code: 'b', message: 'careful' });
        store.report({ source: 'mine', code: 'c', message: 'broken', severity: 'error', path: '4' });
        await tick();
        expect(seen).toHaveLength(1); // coalesced
        expect(seen[0].counts).toEqual({ error: 1, warning: 1, info: 1 });
        expect(store.list().map((e) => e.code)).toEqual(['c', 'b', 'a']);
        expect(warn).toMatchObject({ source: 'mine', severity: 'warning', path: null, count: 1 });

        expect(store.report({ source: 'mine', code: 'b', message: 'careful' })).toBe(warn);
        expect(warn.count).toBe(2);
        await tick();
        expect(seen).toHaveLength(1); // a repeat emits nothing

        expect(store.list({ path: '4' }).map((e) => e.code)).toEqual(['c']);
        expect(store.clear('mine')).toBe(2);
        await tick();
        expect(seen).toHaveLength(2);
        expect(store.list().map((e) => e.code)).toEqual(['a']);
        expect(() => store.report({ code: 'x', message: 'y', severity: 'fatal' })).toThrow(TypeError);
        expect(() => store.report({ message: 'y' })).toThrow(TypeError);
    });

    test('toJSON is plain data: no nodes, a fix keeps only its label', () => {
        const graph = new LGraph();
        const node = make(graph, 'diag/plain');
        graph.diagnostics.report({ code: 'x', message: 'm', node, fix: { label: 'Do it', run() {} } });
        const json = graph.diagnostics.toJSON().filter((e) => e.code === 'x');
        expect(json).toEqual([{ id: expect.any(Number), code: 'x', severity: 'warning', source: 'host', path: node.getPath(), message: 'm', count: 1, fix: { label: 'Do it' } }]);
        expect(JSON.parse(JSON.stringify(json))).toEqual(json);
    });
});

describe('feeds', () => {
    test('node-error under isolate: one entry with a Clear fault fix; running it clears the entry', async () => {
        const graph = new LGraph();
        graph.config.on_error = 'isolate';
        const thrower = make(graph, 'diag/thrower');
        const store = graph.diagnostics;
        graph.start(0, { manual: true });
        graph.runStep(); graph.runStep();
        const [entry] = store.list({ source: 'node-error' });
        expect(entry).toMatchObject({ code: 'node-error', severity: 'error', path: thrower.getPath(), node: thrower, fix: { label: 'Clear fault' } });
        expect(entry.message).toContain('boom');
        thrower.throwing = false;
        entry.fix.run();
        expect(thrower.fault).toBeNull();
        expect(store.list({ source: 'node-error' })).toEqual([]);
        graph.stop();
    });

    test('node-error under stop stays until the graph starts again', () => {
        const graph = new LGraph();
        const thrower = make(graph, 'diag/thrower');
        const store = graph.diagnostics;
        graph.start(0, { manual: true });
        expect(() => graph.runStep()).toThrow('boom');
        expect(store.list({ source: 'node-error' })).toHaveLength(1);
        thrower.throwing = false;
        graph.start(0, { manual: true });
        expect(store.list({ source: 'node-error' })).toEqual([]);
        graph.stop();
    });

    test('a removed node takes its runtime entries with it', async () => {
        const graph = new LGraph();
        graph.config.on_error = 'continue';
        const thrower = make(graph, 'diag/thrower');
        graph.diagnostics;
        graph.start(0, { manual: true });
        graph.runStep();
        expect(graph.diagnostics.size).toBe(1);
        graph.stop();
        graph.remove(thrower);
        await tick();
        expect(graph.diagnostics.list({ source: 'node-error' })).toEqual([]);
    });

    test('event-dropped: one entry per node and reason, counted; a muted target is not kept', () => {
        const graph = new LGraph();
        const node = make(graph, 'diag/plain');
        const store = graph.diagnostics;
        ExecutionEngine.drop(node, 'reentry');
        ExecutionEngine.drop(node, 'reentry');
        ExecutionEngine.drop(node, 'mode');
        const entries = store.list({ source: 'event-dropped' });
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({ key: 'reentry', path: node.getPath(), count: 2, severity: 'warning' });
    });

    test('missing nodes: one error per type; registering the type and running the fix clears it', async () => {
        const source = new LGraph();
        LiteGraph.registerNodeType('diag/gone', Plain);
        make(source, 'diag/gone'); make(source, 'diag/gone');
        const data = source.serialize();
        LiteGraph.unregisterNodeType('diag/gone');

        const graph = new LGraph();
        const store = graph.diagnostics;
        graph.configure(data);
        let [entry] = store.list({ source: 'missing-nodes' });
        expect(entry).toMatchObject({ code: 'missing-node', key: 'diag/gone', severity: 'error', paths: [expect.any(String), expect.any(String)] });
        expect(entry.message).toContain('(2 nodes)');
        expect(entry.fix).toBeUndefined();

        LiteGraph.registerNodeType('diag/gone', Plain);
        track(() => LiteGraph.unregisterNodeType('diag/gone'));
        store.refresh('missing-nodes');
        [entry] = store.list({ source: 'missing-nodes' });
        expect(entry.fix.label).toBe('Reload as diag/gone');
        entry.fix.run();
        await tick();
        expect(store.list({ source: 'missing-nodes' })).toEqual([]);
    });

    test('capabilities: one info per missing capability for the whole document, not per node', async () => {
        let available = false;
        track(LiteGraph.registerCapability('diag-xr', { probe: () => available, description: 'test XR' }));
        const graph = new LGraph();
        const sub = make(graph, 'graph/subgraph');
        const nodes = [make(graph, 'diag/xr'), make(graph, 'diag/xr'), make(sub.subgraph, 'diag/xr')];
        const store = graph.diagnostics;
        const entries = store.list({ source: 'capabilities' });
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({ code: 'missing-capability', key: 'diag-xr', severity: 'info' });
        expect([...entries[0].paths].sort()).toEqual(nodes.map((n) => n.getPath()).sort());
        available = true;
        store.refresh();
        expect(store.list({ source: 'capabilities' })).toEqual([]);
    });

    test('execution: an unavailable model is an error; choosing an available one clears it', async () => {
        const graph = new LGraph();
        make(graph, 'diag/plain');
        graph.config = { ...graph.config, execution: 'no-such-model' };
        const store = graph.diagnostics;
        expect(store.list({ source: 'execution' })).toEqual([expect.objectContaining({ code: 'execution-blocked', severity: 'error' })]);
        graph.setExecutionModel('legacy');
        await tick();
        expect(store.list({ source: 'execution', code: 'execution-blocked' })).toEqual([]);
    });

    test('load: a repaired document reports info entries; loading another document clears them', () => {
        const source = new LGraph();
        make(source, 'diag/plain');
        const data = source.serialize();
        data.nodes[0].pos = ['left', 'top'];
        const graph = new LGraph();
        const store = graph.diagnostics;
        const result = graph.configureValidated(data, { source: 'test' });
        expect(result.ok).toBe(true);
        const entries = store.list({ source: 'load' });
        expect(entries.length).toBeGreaterThan(0);
        expect(entries.every((e) => e.message.startsWith('Repaired when loaded: '))).toBe(true);
        graph.configure(source.serialize());
        expect(store.list({ source: 'load' })).toEqual([]);
    });

    test('a refused document keeps its entries until the next load', () => {
        const graph = new LGraph();
        const store = graph.diagnostics;
        const result = graph.configureValidated({ nodes: 'no' }, { source: 'test' });
        expect(result.ok).toBe(false);
        expect(store.list({ source: 'load', severity: 'error' }).length).toBeGreaterThan(0);
        graph.configure(new LGraph().serialize());
        expect(store.list({ source: 'load' })).toEqual([]);
    });
});

describe('providers', () => {
    test('a host provider runs after document changes; an entry it stops returning is cleared', async () => {
        const graph = new LGraph();
        const node = make(graph, 'diag/plain');
        const store = graph.diagnostics;
        const seen = changes(graph);
        store.setProvider('host', (g) => {
            const out = [];
            g.visitNodes((n) => { if (!n.properties.bound) out.push({ code: 'unbound', node: n, message: `${n.title} is not bound` }); });
            return out;
        });
        expect(store.list({ source: 'host' })).toEqual([expect.objectContaining({ code: 'unbound', path: node.getPath(), source: 'host' })]);
        node.properties.bound = true;
        store.refresh('host');
        expect(store.list({ source: 'host' })).toEqual([]);
        node.properties.bound = false;
        make(graph, 'diag/plain'); // a document change reruns providers within the microtask
        await tick(); await tick();
        expect(store.list({ source: 'host' })).toHaveLength(2);
        expect(seen.length).toBeGreaterThan(0);
        expect(store.listProviders()).toEqual(['missing-nodes', 'execution', 'capabilities', 'references', 'host']);
        store.setProvider('host', null);
        expect(store.list({ source: 'host' })).toEqual([]);
    });

    test('without a diagnostics-changed listener, providers wait for the next read', async () => {
        const graph = new LGraph();
        let runs = 0;
        graph.diagnostics.setProvider('host', () => { runs++; return []; });
        make(graph, 'diag/plain'); make(graph, 'diag/plain');
        await tick(); await tick();
        expect(runs).toBe(0);
        graph.diagnostics.list();
        expect(runs).toBe(1);
        graph.diagnostics.list();
        expect(runs).toBe(1); // nothing changed since
    });

    test('a failing provider becomes an error entry instead of throwing', () => {
        const graph = new LGraph();
        graph.diagnostics.setProvider('bad', () => { throw new Error('nope'); });
        expect(graph.diagnostics.list({ source: 'bad' })).toEqual([expect.objectContaining({ code: 'provider-failed', severity: 'error' })]);
    });

    test('dispose stops listening; the next read makes a new store', () => {
        const graph = new LGraph();
        const store = graph.diagnostics;
        store.dispose();
        expect(graph.events.has('node-error')).toBe(false);
        expect(graph.diagnostics).not.toBe(store);
    });
});
