import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';
import '../src/nodes/math.js';
import '../src/nodes/events.js';

/** What nodes do with data they cannot use (node baseline, phase 4): recover, fallback or stop. */

const json = (value) => JSON.parse(JSON.stringify(value));
const add = (graph, type, properties = {}) => {
    const node = graph.add(LiteGraph.createNode(type));
    for (const [name, value] of Object.entries(properties)) node.setProperty(name, value);
    return node;
};
/** a source whose value the test sets, so a step never replaces it */
class Source { constructor() { this.addOutput('out', 0); } }
let caught;

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    LiteGraph.registerNodeType('invalid/source', Source);
});
beforeEach(() => {
    for (const level of ['log', 'info', 'debug', 'warn', 'error']) jest.spyOn(console, level).mockImplementation(() => {});
    LiteGraph.throw_errors = false;
    caught = [];
});
afterEach(() => {
    jest.restoreAllMocks();
    LiteGraph.throw_errors = true;
    LiteGraph.actionHistory_enabled = false;
    LiteGraph.settings.set('LiteGraph.Execution.InvalidData', 'recover');
});

/** Multiply with B wired */
function product(config = {}, properties = {}) {
    const graph = new LGraph();
    Object.assign(graph.config, config);
    const source = add(graph, 'invalid/source');
    const node = add(graph, 'math/multiply', { A: 6, B: 7, ...properties });
    node.mode = LiteGraph.ALWAYS; // a pure node otherwise waits for a reader
    source.connect(0, node, 1);
    for (const type of ['invalid-data', 'invalid-data-cleared', 'node-error', 'graph-stopped']) graph.events.on(type, ({ detail }) => caught.push([type, detail]));
    const run = (value) => { source.setOutputData(0, value); graph.runStep(); return node.getOutputData(0); };
    return { graph, source, node, run };
}
const kinds = () => caught.map(([type]) => type);

/** JSON Parse with a text source, a log of its events and what they saw */
function parser(properties = {}, graph = new LGraph()) {
    const source = add(graph, 'invalid/source');
    const node = add(graph, 'basic/jsonparse', properties);
    source.connect(0, node, 1);
    node.addOutput('failed', LiteGraph.EVENT);
    node.addOutput('valid', 'boolean');
    node.addOutput('error', 'string');
    const events = [];
    const trigger = node.triggerSlot;
    node.triggerSlot = function (slot, ...rest) { events.push([this.outputs[slot].name, this.getOutputData(1)]); return trigger.call(this, slot, ...rest); };
    const parse = (text) => {
        events.length = 0;
        source.setOutputData(0, text);
        node.actionDo('parse');
        return { object: node.getOutputData(1), events: json(events.map(([name]) => name)), valid: node.getOutputData(3), error: node.getOutputData(4) };
    };
    return { graph, source, node, parse };
}

describe('recover (default)', () => {
    test('the result is cleared, reported once, and the next valid value clears the report', () => {
        const { graph, node, run } = product();
        expect(run(7)).toBe(42);
        expect(run('secret')).toBeUndefined();
        run('secret'); run('other');
        expect(kinds()).toEqual(['invalid-data']);
        expect(caught[0][1]).toMatchObject({ node, path: String(node.id), slot: 'B', expected: 'number', reason: 'expected number, got string', policy: 'recover', substituted: false });
        expect(JSON.stringify(graph.diagnostics.toJSON()) + JSON.stringify(node.getInvalidData())).not.toContain('secret');
        expect(graph.diagnostics.list({ source: 'invalid-data' })).toMatchObject([{ severity: 'warning', message: 'Multiply, B: expected number, got string; its result is cleared.' }]);
        expect(graph.getInvalidDataNodes()).toEqual([node]);
        expect(run(0)).toBe(0);
        expect(kinds()).toEqual(['invalid-data', 'invalid-data-cleared']);
        expect(graph.diagnostics.list({ source: 'invalid-data' })).toEqual([]);
        expect([node.properties.B, node.getInvalidData(), graph.getInvalidDataNodes()]).toEqual([7, [], []]);
    });

    test('a wire without a value is waiting, not invalid', () => {
        const { run } = product();
        run(7);
        expect([run(null), run(undefined)]).toEqual([undefined, undefined]);
        expect(caught).toEqual([]);
    });

    test('both operands report, and the optional outputs say so', () => {
        const { graph, node, run } = product();
        node.addOutput('valid', 'boolean');
        node.addOutput('error', 'string');
        run(2);
        expect([node.getOutputData(1), node.getOutputData(2)]).toEqual([true, '']);
        const other = add(graph, 'invalid/source');
        other.connect(0, node, 0);
        other.setOutputData(0, [1]);
        run(true);
        expect([node.getOutputData(1), node.getOutputData(2)]).toEqual([false, 'expected number, got array; expected number, got boolean']);
        other.setOutputData(0, 3);
        expect(run(4)).toBe(12);
        expect([node.getOutputData(1), node.getOutputData(2)]).toEqual([true, '']);
    });
});

describe('fallback', () => {
    test('the saved factor stands in and the substitution is reported', () => {
        const { graph, run } = product({ on_invalid_data: 'fallback' });
        expect(run('x')).toBe(42);
        expect(caught[0][1]).toMatchObject({ policy: 'fallback', substituted: true });
        expect(graph.diagnostics.list({ source: 'invalid-data' })[0].message).toContain('its fallback is used');
        expect(run(2)).toBe(12);
    });

    test('without a usable replacement the node recovers', () => {
        const { node, run } = product({ on_invalid_data: 'fallback' });
        node.properties.B = 'not a number';
        expect(run('x')).toBeUndefined();
        expect(node.getInvalidData()[0]).toMatchObject({ policy: 'fallback', substituted: false });
    });
});

describe('stop', () => {
    test.each(['stop', 'isolate', 'continue'])('the graph stops with on_error "%s", and the node is named', (on_error) => {
        const { graph, node, run } = product({ on_invalid_data: 'stop', on_error });
        run(7);
        graph.start(0, { manual: true });
        run('x');
        expect(graph.status).toBe(LGraph.STATUS_STOPPED);
        expect(node.getOutputData(0)).toBeUndefined();
        expect(node.fault).toBeNull();
        const errors = caught.filter(([type]) => type === 'node-error');
        expect(errors).toHaveLength(1);
        expect(errors[0][1]).toMatchObject({ node, path: String(node.id), policy: 'stop', error: { name: 'InvalidDataError' } });
        expect(caught.find(([type]) => type === 'graph-stopped')[1]).toMatchObject({ reason: 'error', node });
        // a new run reports afresh
        graph.start(0, { manual: true });
        expect(node.getInvalidData()).toEqual([]);
        expect(run(3)).toBe(18);
        graph.stop();
    });

    test('an exception in a node still follows on_error', () => {
        const { graph, node, run } = product({ on_invalid_data: 'stop', on_error: 'continue' });
        node.onExecute = () => { throw new Error('bug'); };
        graph.start(0, { manual: true });
        run(1);
        expect(graph.status).toBe(LGraph.STATUS_RUNNING);
        graph.stop();
    });

    test('it stops the whole document from inside a subgraph and from an event chain', () => {
        const graph = new LGraph();
        graph.config.on_invalid_data = 'stop';
        graph.config.on_error = 'continue';
        const outer = graph.add(LiteGraph.createNode('graph/subgraph'));
        const inner = add(outer.subgraph, 'math/multiply');
        inner.mode = LiteGraph.ALWAYS;
        const source = add(outer.subgraph, 'invalid/source');
        source.connect(0, inner, 0);
        source.setOutputData(0, 'x');
        graph.start(0, { manual: true });
        graph.runStep();
        expect(graph.status).toBe(LGraph.STATUS_STOPPED);
        expect(inner.getOutputData(0)).toBeUndefined();

        // the events of a Sequence: the second output does not fire
        const chain = new LGraph();
        chain.config.on_invalid_data = 'stop';
        const sequence = add(chain, 'events/sequence');
        const { node, source: text } = parser({}, chain);
        const counter = add(chain, 'events/counter');
        sequence.connect(0, node, 0);
        sequence.connect(1, counter, 0);
        text.setOutputData(0, '{bad');
        chain.start(0, { manual: true });
        sequence.actionDo('');
        expect(chain.status).toBe(LGraph.STATUS_STOPPED);
        expect(counter.num).toBe(0);
        text.setOutputData(0, '1');
        chain.start(0, { manual: true });
        sequence.actionDo('');
        expect(counter.num).toBe(1);
        chain.stop();
    });

    test('an asynchronous result stops the graph without throwing at nobody', async () => {
        const { graph, node } = product({ on_invalid_data: 'stop' });
        graph.start(0, { manual: true });
        await Promise.resolve();
        expect(node.reportInvalidData({ slot: 'B', reason: 'late' })).toBeUndefined();
        expect(graph.status).toBe(LGraph.STATUS_STOPPED);
        expect(kinds()).toEqual(['invalid-data', 'node-error', 'graph-stopped']);
    });
});

describe('who decides', () => {
    test('node, then document, then setting, then recover; unknown values are skipped', () => {
        const { graph, node } = product();
        expect(node.getInvalidDataPolicy()).toBe('recover');
        LiteGraph.settings.set('LiteGraph.Execution.InvalidData', 'stop');
        expect([node.getInvalidDataPolicy(), graph.getInvalidDataPolicy()]).toEqual(['stop', 'stop']);
        graph.config.on_invalid_data = 'fallback';
        expect(node.getInvalidDataPolicy()).toBe('fallback');
        node.setProperty('on_invalid', 'recover');
        expect([node.getInvalidDataPolicy(), graph.getInvalidDataPolicy()]).toEqual(['recover', 'fallback']);
        graph.config.on_invalid_data = 'whatever';
        node.setProperty('on_invalid', 'nonsense');
        expect(node.getInvalidDataPolicy()).toBe('stop');
    });

    test('the host has the last word, also over an imported node', () => {
        const attach = (invalidData) => {
            const parts = product({ on_invalid_data: 'fallback' });
            LiteGraph.profiles.attach(parts.graph, { policy: { invalidData } });
            return parts;
        };
        try {
            const locked = attach({ allow: ['stop'] });
            locked.node.setProperty('on_invalid', 'recover');
            expect(locked.node.getInvalidDataPolicy()).toBe('stop');
            const { graph, node } = attach({ allow: ['recover', 'fallback'], default: 'recover' });
            node.setProperty('on_invalid', 'stop');
            expect(node.getInvalidDataPolicy()).toBe('fallback'); // the document's choice, which is allowed
            delete graph.config.on_invalid_data;
            expect(node.getInvalidDataPolicy()).toBe('recover');
            const old = graph.add(LiteGraph.createNode('basic/jsonparse'));
            old.configure({ properties: {} });
            expect([old.properties.on_invalid, old.getInvalidDataPolicy()]).toEqual(['keep', 'recover']);
        } finally { LiteGraph.profiles.active = false; }
    });

    test('a misspelt host rule is refused', () => {
        for (const invalidData of [{ allow: ['ignore'] }, { allow: [] }, { allow: ['keep'] }, { default: 'keep' }, { allow: ['stop'], default: 'recover' }, { alow: ['stop'] }, 'stop', null]) {
            expect(() => LiteGraph.profiles.resolveProfile('all', { invalidData })).toThrow(/invalidData must be/);
        }
    });
});

describe('JSON Parse', () => {
    test('recover: valid, malformed, valid', () => {
        const { parse, node } = parser();
        expect(parse('{"a": 1}')).toEqual({ object: { a: 1 }, events: ['done'], valid: true, error: '' });
        const bad = parse('{"a": private}');
        expect(bad).toMatchObject({ object: undefined, events: ['failed'], valid: false });
        expect(bad.error).toMatch(/^not valid JSON( \(at character \d+\))?$/);
        expect(parse('null')).toEqual({ object: null, events: ['done'], valid: true, error: '' });
        expect(node.getInvalidData()).toEqual([]);
        // no text: it waits
        expect(parse('')).toEqual({ object: undefined, events: [], valid: true, error: '' });
    });

    test('fallback: a configured value, a new copy each time', () => {
        const { parse } = parser({ on_invalid: 'fallback', fallback: '{"items": []}' });
        parse('1');
        const first = parse('bad');
        expect(first).toMatchObject({ object: { items: [] }, events: ['done'], valid: false });
        first.object.items.push(1);
        expect(parse('bad').object).toEqual({ items: [] });
        expect(parse('2')).toMatchObject({ object: 2, valid: true });
        const broken = parser({ on_invalid: 'fallback', fallback: 'also bad' });
        expect(broken.parse('bad')).toMatchObject({ object: undefined, events: ['failed'] });
    });

    test('a graph from before keeps its last result until it is upgraded; saving changes nothing', () => {
        LiteGraph.actionHistory_enabled = true;
        const { graph } = parser();
        const old = json(graph.serialize());
        const saved = old.nodes.find((node) => node.type === 'basic/jsonparse');
        saved.properties = {};
        let loaded = new LGraph(old);
        const at = () => loaded.getNodeById(saved.id);
        const parse = (text) => { loaded.getNodeById(old.nodes[0].id).setOutputData(0, text); at().actionDo('parse'); return at().getOutputData(1); };
        for (let round = 0; round < 2; round++) {
            expect([parse('[1]'), parse('bad'), parse('')]).toEqual([[1], [1], [1]]);
            expect(loaded.getInvalidDataNodes()).toEqual([]);
            loaded = new LGraph(json(loaded.serialize()));
        }
        expect(at().clone().properties.on_invalid).toBe('keep');
        expect(loaded.getNodeUpgrades()).toMatchObject([{ path: String(saved.id), id: 'json-parse-clear-invalid' }]);
        loaded.getNodeById(old.nodes[0].id).setPos?.(5, 5);
        loaded.onGraphChanged({ action: 'first', doSave: true });
        expect(loaded.upgradeNodes()).toEqual([{ path: String(saved.id), type: 'basic/jsonparse', id: 'json-parse-clear-invalid' }]);
        expect([loaded.getNodeUpgrades(), loaded.upgradeNodes()]).toEqual([[], []]);
        expect([parse('[1]'), parse('bad')]).toEqual([[1], undefined]);
        loaded.actionHistoryBack();
        expect(at().properties.on_invalid).toBe('keep');
        loaded.actionHistoryForward();
        expect(at().properties.on_invalid).toBe('inherit');
    });
});

test('upgrades reach nested graphs, and a filter chooses', () => {
    const graph = new LGraph();
    const outer = graph.add(LiteGraph.createNode('graph/subgraph'));
    const inner = add(outer.subgraph, 'basic/jsonparse', { on_invalid: 'keep' });
    const top = add(graph, 'basic/jsonparse', { on_invalid: 'keep' });
    expect(graph.getNodeUpgrades({ deep: false }).map((item) => item.path)).toEqual([String(top.id)]);
    expect(graph.upgradeNodes({ filter: (node) => node === inner })).toEqual([expect.objectContaining({ path: `${outer.id}:${inner.id}` })]);
    expect([inner.properties.on_invalid, top.properties.on_invalid]).toEqual(['inherit', 'keep']);
});

test('getValidInput needs to know what is valid', () => {
    const { node } = product();
    expect(() => node.getValidInput('B', { expected: 'colour' })).toThrow(/needs an accept function/);
    expect(node.getValidInput('B', { expected: 'even number', accept: (value) => value % 2 === 0, property: 'A' })).toBeUndefined();
});
