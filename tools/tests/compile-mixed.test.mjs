// Mixed graphs against the engine (native compilation plan, A6): the engine steps, and runs of nodes
// that only compute are compiled. Random graphs with events, state, feedback, queued work, nodes that
// edit their neighbours in the middle of a step and nodes that throw must give the engine's values,
// before a flush for every node the engine runs, after it for all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LGraph, LiteGraph, SEEDS, TYPES, allNodes, attempt, createCompiledStepper, randomGraph, same, sameState, seeded } from './compile-graphs.mjs';

const GRAPHS = Math.ceil(SEEDS / 2); // of each kind
const ENGINE_TYPES = ['math/noise', 'math/spikes', 'math/formula', 'basic/object', 'basic/variable', 'string/toString', 'string/concatenate',
    'events/trigger', 'events/sequence', 'events/waitAll', 'events/stepper', 'events/filter', 'events/branch', 'events/counter', 'events/timer',
    'events/semaphore', 'events/once', 'basic/data_store', 'events/switch', 'logic/IF', 'logic/CycleFOR', 'widget/button', 'Reroute'];

/** changes a neighbour in the middle of a step, from its turn or an event */
class Meddler {
    constructor() { this.addInput('do', LiteGraph.ACTION); this.addInput('in', 'number'); this.addOutput('done', LiteGraph.EVENT); this.addOutput('calls', 'number'); this.properties = { every: 3 }; this.calls = 0; }
    onExecute() { this.meddle(); }
    onAction() { this.meddle(); this.triggerSlot(0, this.calls); }
    meddle() {
        this.calls++;
        this.setOutputData(1, this.calls);
        if (this.calls % Math.max(2, Math.abs(this.properties.every)) !== 1) return;
        const nodes = this.graph._nodes, node = nodes[(this.id * 7 + this.calls) % nodes.length];
        const name = Object.keys(node.properties ?? {}).find((key) => typeof node.properties[key] === 'number');
        if (this.calls % 2 || !name) node.mode = [LiteGraph.ALWAYS, LiteGraph.BYPASS, LiteGraph.ON_REQUEST, LiteGraph.NEVER][(this.id + this.calls) % 4];
        else node.setProperty(name, this.calls);
    }
}
/** throws now and then; compiled when it can be */
class Thrower {
    static def = { compile: { closure: (node, io) => { const a = io.in(0), out = io.out(0); return (v) => { v[out] = Thrower.check(v[a]); }; } } };
    static check(value) { if (Math.abs(Number(value)) % 4 > 3) throw new Error(`cannot take ${value}`); return Number(value) + 1; }
    constructor() { this.addInput('in', 'number'); this.addOutput('out', 'number'); }
    onExecute() { this.setOutputData(0, Thrower.check(this.getInputData(0))); }
}
/** counts its runs, compiled or not */
class Counts {
    static def = { compile: { closure: (node, io) => { const out = io.out(0); return (v) => { v[out] = ++node.runs; }; } } };
    constructor() { this.addOutput('runs', 'number'); this.runs = 0; }
    onExecute() { this.setOutputData(0, ++this.runs); }
}
const EXTRA = { 'test/meddler': Meddler, 'test/thrower': Thrower, 'test/counts': Counts };
test.before(() => { LiteGraph.createNode('math/noise').onExecute(); for (const [name, type] of Object.entries(EXTRA)) LiteGraph.registerNodeType(name, type); }); // noise fills its shared random table once
test.after(() => { for (const name of Object.keys(EXTRA)) LiteGraph.unregisterNodeType(name); });

/** event links, some modes that only an event runs, some feedback, and events into subgraphs */
function wire(graph, random, pick) {
    const isEvent = (slot) => slot.type === LiteGraph.EVENT || slot.type === LiteGraph.ACTION;
    const events = graph._nodes.flatMap((node) => (node.outputs ?? []).flatMap((slot, index) => (isEvent(slot) ? [[node, index]] : [])));
    const data = graph._nodes.flatMap((node) => (node.outputs ?? []).flatMap((slot, index) => (isEvent(slot) ? [] : [[node, index]])));
    for (const node of [...graph._nodes]) {
        if (node.type === 'events/timer') node.setProperty('interval', pick([100, 125, 300]));
        if (node.type === 'graph/subgraph' && random() < 0.3) node.addInput('run', LiteGraph.ACTION);
        if (events.length && random() < 0.06) { node.mode = pick([LiteGraph.ON_TRIGGER, LiteGraph.ON_EVENT]); node.addOnTriggerInput?.(); }
        // calculations in Always mode, which an event refreshes before it reads them
        else if (LiteGraph.ExecutionEngine.isDeterministic(node) && random() < 0.25) node.mode = LiteGraph.ALWAYS;
        (node.inputs ?? []).forEach((slot, index) => {
            // events go forward only: a loop of them grows without bound, on the engine too
            const earlier = isEvent(slot) ? events.filter(([origin]) => origin.id < node.id) : data;
            const source = earlier.length && random() < (isEvent(slot) ? 0.45 : 0.02) ? pick(earlier) : null;
            if (source && source[0] !== node) source[0].connect(source[1], node, index);
        });
        if (node.type === 'basic/variable') node.properties.container = 1; // the default is shared by both copies
        if (node.type === 'logic/CycleFOR') { node.disconnectInput(1); node.inputs[1].localValue = 3; }
    }
}

/** what a host sees of the nodes the engine runs, without a flush */
function sameLive(reference, actual, compiled, label) {
    const twins = allNodes(actual);
    allNodes(reference).forEach((node, index) => {
        const twin = twins[index];
        if (compiled(twin)) return;
        const where = `${label} live ${node.type} ${node.getPath?.() ?? node.id}`;
        (node.outputs ?? []).forEach((_, slot) => same(twin.getOutputValue(slot), node.getOutputValue(slot), () => `${where} output ${slot}`));
        for (const name of ['calls', 'num', 'mode']) same(twin[name], node[name], () => `${where} ${name}`);
        assert.equal(!!twin._fault, !!node._fault, `${where} fault`);
    });
}

const seen = { mixed: 0, compiled: 0, engine: 0, compiledNodes: 0, nodes: 0 };
function compare(seed, types, policy, scope) {
    const copies = [randomGraph(seed, { types, wire }), randomGraph(seed, { types, wire })];
    const [reference, actual] = copies;
    for (const graph of copies) { graph.config.execution = 'ancestors'; graph.config.on_error = policy; graph.config.always_values = seed % 4 ? 'at-once' : 'next-step'; }
    let now = 0;
    for (const graph of copies) graph.setClock({ now: () => now });
    const stepper = createCompiledStepper(actual, scope);
    for (let step = 1; step <= 10; step++) {
        const time = now = step * 0.125, label = `seed ${seed} step ${step}`;
        if (step === 5 || step === 8) for (const graph of copies) { // the host acts between steps
            const random = seeded(seed * 31 + step), node = graph._nodes[Math.floor(random() * graph._nodes.length)];
            Math.random = seeded(seed + step);
            attempt(() => (step === 5 ? node.actionDo?.('host', 1) : node.triggerSlot?.(0, 1)));
        }
        const results = copies.map((graph, index) => {
            Math.random = seeded(seed + step);
            const host = { dt: 0.125, time };
            let result;
            const error = attempt(() => { result = index ? stepper.step(host) : graph.step(host); });
            return { result, error, status: graph.status, faults: [...graph._faults ?? []].length };
        });
        // a graph compiled as a whole hands the error to its caller
        if (stepper.mode === 'compiled' && results[1].error) return;
        assert.deepEqual(results[1], results[0], label);
        if (scope) for (const node of allNodes(actual)) if (scope.left(node)) assert.ok(!stepper.runs(node), `${label}: ${node.type} is compiled`);
        if (!scope) {
            seen[stepper.mode]++;
            seen.nodes += allNodes(actual).length;
            seen.compiledNodes += stepper.compiledNodes;
        }
        sameLive(reference, actual, (node) => stepper.runs(node), label);
        for (const node of allNodes(actual)) node.outputs?.forEach((_, slot) => { if (node.graph === actual) stepper.value(node, slot); });
        if (step % 3 === 1 && results[0].status !== LGraph.STATUS_STOPPED) continue;
        stepper.flush();
        sameState(reference, actual, label);
        if (results[0].result === false && policy === 'stop' && reference.last_error) return;
    }
}

for (const [name, extra, policy] of [
    ['engine nodes and events', [], 'stop'],
    ['nodes that edit others within a step', ['test/meddler', 'test/meddler'], 'stop'],
    ['errors that stop the graph', ['test/thrower', 'test/thrower'], 'stop'],
    ['errors that isolate a node', ['test/thrower', 'test/thrower', 'test/meddler'], 'isolate'],
    ['errors that are passed over', ['test/thrower', 'test/thrower', 'test/meddler'], 'continue'],
]) {
    test(`mixed random graphs give the engine's values: ${name}`, () => {
        const original = Math.random, known = Object.keys(LiteGraph.registered_node_types);
        const types = [...TYPES, ...ENGINE_TYPES, ...ENGINE_TYPES, ...extra].filter((type) => known.includes(type));
        const failures = [];
        try {
            for (let seed = 1; seed <= GRAPHS; seed++) {
                try { compare(seed, types, policy); } catch (error) { failures.push(error); }
            }
        } finally { Math.random = original; }
        if (failures.length) throw new Error(`${failures.length} of ${GRAPHS} graphs differ; first: ${failures[0].stack}\n${failures.slice(1, 8).map((error) => error.message.split('\n')[0]).join('\n')}`);
    });
}

// the same graphs with only some nodes compiled; `left` says which must stay on the engine
const everyThird = (node) => node.id % 3 === 0;
for (const [name, scope] of [
    ['a family of types', { include: 'math/', left: (node) => !/^math\/|^graph\//.test(node.type) }],
    ['all but some types', { exclude: ['math/operation', 'basic/'], left: (node) => /^math\/operation$|^basic\//.test(node.type) }],
    ['a pack without some nodes', { include: { packs: 'litegraph/math' }, exclude: everyThird, left: everyThird }],
    ['nodes picked by a function', { include: everyThird, left: () => false }],
]) {
    test(`random graphs give the engine's values with chosen nodes compiled: ${name}`, () => {
        const original = Math.random;
        try { for (let seed = 1; seed <= GRAPHS; seed++) compare(seed, [...TYPES, ...ENGINE_TYPES].filter((type) => type in LiteGraph.registered_node_types), 'stop', scope); }
        finally { Math.random = original; }
    });
}

test('an event after a compiled step does not run an ALWAYS node again as if it never ran', () => {
    const build = () => {
        const graph = new LGraph(), add = (type, mode) => { const node = LiteGraph.createNode(type); graph.add(node); if (mode != null) node.mode = mode; return node; };
        const total = add('test/counts'), reader = add('math/condition', LiteGraph.ALWAYS);
        add('basic/variable'); // stays on the engine: a mixed graph
        total.connect(0, reader, 0);
        return { graph, total, reader };
    };
    const reference = build(), actual = build(), stepper = createCompiledStepper(actual.graph);
    for (let step = 1; step <= 4; step++) {
        reference.graph.step({ dt: 0.1 });
        stepper.step({ dt: 0.1 });
        assert.equal(stepper.mode, 'mixed');
        if (step === 2) for (const { reader } of [reference, actual]) reader.actionDo('host');
    }
    stepper.flush();
    assert.deepEqual([actual.total.runs, actual.total.getOutputValue(0)], [4, 4]);
    assert.equal(reference.total.runs, 4);
});

test('the random graphs do run mixed', () => {
    assert.ok(seen.mixed > seen.engine * 2, JSON.stringify(seen));
    assert.ok(seen.compiledNodes > seen.nodes * 0.15, JSON.stringify(seen));
});

const mixedGraph = () => {
    const graph = new LGraph(), nodes = {};
    const add = (name, type, mode) => { const node = nodes[name] = LiteGraph.createNode(type); graph.add(node); if (mode != null) node.mode = mode; return node; };
    add('time', 'basic/time'); add('scale', 'math/scale'); add('smooth', 'math/tendTo');
    add('timer', 'events/timer'); add('counter', 'events/counter'); add('sum', 'math/operation');
    nodes.time.connect(1, nodes.scale, 0);
    nodes.scale.connect(0, nodes.smooth, 0);
    nodes.timer.setProperty('interval', 100);
    nodes.timer.connect(0, nodes.counter, 0);
    nodes.counter.connect(1, nodes.sum, 0);
    nodes.smooth.connect(0, nodes.sum, 1);
    nodes.sum.mode = LiteGraph.ALWAYS;
    return { graph, nodes };
};

test('the stepper compiles what it can around events, and says what stays on the engine', () => {
    const { graph, nodes } = mixedGraph(), reference = mixedGraph(), states = [];
    const stepper = createCompiledStepper(graph, { onChange: (state) => states.push(state) });
    for (let step = 0; step < 8; step++) {
        stepper.step({ dt: 0.05 });
        reference.graph.step({ dt: 0.05 });
        assert.equal(stepper.value(nodes.sum), reference.nodes.sum.getOutputValue(0));
    }
    assert.ok(stepper.value(nodes.sum) > 2, 'the counter counts');
    assert.equal(states.length, 1, 'compiled once');
    assert.deepEqual([stepper.mode, stepper.compiled, stepper.compiledNodes], ['mixed', false, 4]);
    assert.deepEqual(['time', 'scale', 'smooth', 'timer', 'counter', 'sum'].map((name) => stepper.runs(nodes[name])), [true, true, true, false, false, true]);
    assert.deepEqual(stepper.issues.map(({ type }) => type), ['events/timer', 'events/counter']);
    const whole = createCompiledStepper(mixedGraph().graph, { mixed: false });
    whole.step({ dt: 0.05 });
    assert.equal(whole.mode, 'engine');
});

test('include and exclude choose single nodes, types, packs or whole subgraphs', () => {
    const names = ['time', 'scale', 'smooth', 'sum'];
    const run = (options) => {
        const { graph, nodes } = mixedGraph(), reference = mixedGraph();
        for (const copy of [nodes, reference.nodes]) copy.scale.mode = LiteGraph.ALWAYS;
        const stepper = createCompiledStepper(graph, typeof options === 'function' ? options(nodes) : options);
        for (let step = 0; step < 4; step++) { stepper.step({ dt: 0.05 }); reference.graph.step({ dt: 0.05 }); }
        assert.equal(stepper.value(nodes.sum), reference.nodes.sum.getOutputValue(0));
        return { stepper, nodes, ran: names.filter((name) => stepper.runs(nodes[name])) };
    };
    assert.deepEqual(run((nodes) => ({ include: { nodes: nodes.scale.id } })).ran, ['scale']);
    assert.deepEqual(run((nodes) => ({ include: { nodes: [nodes.scale, String(nodes.sum.id)] } })).ran, ['scale', 'sum']);
    assert.deepEqual(run({ include: ['math/'], exclude: 'math/tendTo' }).ran, ['scale', 'sum']);
    assert.deepEqual(run({ include: { packs: ['litegraph/math', 'litegraph/math-tools'] } }).ran, ['scale', 'smooth', 'sum']);
    assert.deepEqual(run({ include: [] }).ran, []);
    // a node on request belongs to the node that reads it: alone it stays with an engine reader
    const { graph, nodes } = mixedGraph(), alone = createCompiledStepper(graph, { include: { nodes: nodes.scale } });
    alone.step({ dt: 0.05 });
    assert.equal(alone.runs(nodes.scale), false);
    assert.match(alone.issues.find(({ type }) => type === 'math/scale').reason, /reads it on request/);
    assert.equal(run({ include: 'math/', mixed: false }).stepper.mode, 'engine');
    const { stepper } = run({ exclude: 'math/scale' });
    assert.deepEqual(stepper.issues.find(({ type }) => type === 'math/scale').reason, 'left out by include or exclude');
    assert.throws(() => run({ include: { type: 'math/' } }), /not type/);
    assert.throws(() => run({ include: 5 }), /not number/);

    // a subgraph: taken along when it is chosen, compiled as one when all in it may, in parts otherwise
    const nested = (options) => {
        const graph = new LGraph(), sub = LiteGraph.createNode('graph/subgraph'), time = LiteGraph.createNode('basic/time'), scale = LiteGraph.createNode('math/scale'), out = LiteGraph.createNode('graph/output');
        graph.add(sub); for (const node of [time, scale, out]) sub.subgraph.add(node);
        out.setProperty('name', 'out'); time.connect(1, scale, 0); scale.connect(0, out, 0); scale.mode = out.mode = LiteGraph.ALWAYS;
        const stepper = createCompiledStepper(graph, options(sub, scale));
        stepper.step({ dt: 0.05 }); stepper.step({ dt: 0.05 });
        assert.equal(stepper.value(sub, 0), 0.1);
        return [stepper.mode, stepper.runs(sub), stepper.runs(time), stepper.runs(scale)];
    };
    assert.deepEqual(nested((sub) => ({ include: { nodes: sub } })), ['compiled', true, true, true]);
    assert.deepEqual(nested(() => ({ include: ['math/', 'basic/'] })), ['compiled', true, true, true]);
    assert.deepEqual(nested((sub, scale) => ({ include: { nodes: scale.getPath() } })), ['mixed', false, false, true]);
    assert.deepEqual(nested((sub) => ({ include: { nodes: sub }, exclude: 'math/' })), ['mixed', false, false, false]); // only the output node: scale reads time on request
    assert.deepEqual(nested(() => ({ exclude: 'graph/subgraph' })), ['engine', false, false, false]);
});

test('a model that does not pull, and a graph with step hooks, stay on the engine', () => {
    for (const change of [(graph) => { graph.config.execution = 'step'; }, (graph) => { graph.config.execution = 'legacy'; }, (graph) => { graph.onAfterStep = () => {}; }]) {
        const { graph } = mixedGraph(), stepper = createCompiledStepper(graph);
        change(graph);
        stepper.step({ dt: 0.05 });
        assert.equal(stepper.mode, 'engine');
    }
});

test('a host can go back to graph.step() at any time', () => {
    const { graph, nodes } = mixedGraph(), reference = mixedGraph(), stepper = createCompiledStepper(graph);
    for (let step = 0; step < 12; step++) {
        if (step % 5 < 3) stepper.step({ dt: 0.05 }); else { stepper.flush(); graph.step({ dt: 0.05 }); }
        reference.graph.step({ dt: 0.05 });
        assert.equal(stepper.value(nodes.sum), reference.nodes.sum.getOutputValue(0), `step ${step}`);
    }
});

test('a graph edited in every step rests on the engine for a while', () => {
    const { graph, nodes } = mixedGraph(), states = [], stepper = createCompiledStepper(graph, { onChange: ({ mode }) => states.push(mode) });
    for (let step = 0; step < 15; step++) { nodes.scale.setProperty('factor', step); stepper.step({ dt: 0.05 }); }
    assert.equal(stepper.mode, 'engine');
    assert.match(stepper.issues[0].reason, /changes in every step/);
    assert.ok(states.length < 8, `compiled ${states.length} times in 15 steps`);
    for (let step = 0; step < 20; step++) stepper.step({ dt: 0.05 });
    assert.equal(stepper.mode, 'mixed', 'and is compiled again when it settles');
});

/** a source without a compiled form, `length` nodes that add 1 on request, and what `finish` adds */
function longRow(length, finish) {
    class Source { constructor() { this.addOutput('out', 'number'); this.value = 0; } onExecute() { this.setOutputData(0, this.value); } }
    class Reader { constructor() { this.addInput('in', 'number'); } onExecute() { this.read = this.getInputData(0); } }
    LiteGraph.registerNodeType('test/row_source', Source);
    LiteGraph.registerNodeType('test/row_reader', Reader);
    const limit = LiteGraph.MAX_NUMBER_OF_NODES, graph = new LGraph();
    LiteGraph.MAX_NUMBER_OF_NODES = length + 100;
    const add = (type, mode, properties) => {
        const node = LiteGraph.createNode(type);
        Object.assign(node.properties, properties);
        graph.add(node);
        node.mode = mode;
        return node;
    };
    try {
        const source = add('test/row_source', LiteGraph.ALWAYS);
        let last = source;
        for (let index = 0; index < length; index++) {
            const node = add('math/operation', LiteGraph.ON_REQUEST, { OP: '+', B: 1 });
            last.connect(0, node, 0);
            last = node;
        }
        return { graph, source, last, ...finish(add, last) };
    } finally {
        LiteGraph.MAX_NUMBER_OF_NODES = limit;
        for (const type of ['test/row_source', 'test/row_reader']) LiteGraph.unregisterNodeType(type);
    }
}

// the row used to be looked through again for every node that left it (34 s for 1000 nodes), and
// 10000 nodes overflowed the call stack
const ROW = 10000;
for (const [name, finish, compiled] of [
    ['a reader on the engine takes the whole row along', (add, last) => {
        const reader = add('test/row_reader', LiteGraph.ALWAYS);
        last.connect(0, reader, 0);
        return { values: () => [reader.read], expected: (value) => [value + ROW] };
    }, 0],
    ['compiled readers with an engine node between them', (add, last) => {
        const readers = [1, 2].map((B) => {
            const node = add('math/operation', LiteGraph.ALWAYS, { OP: '*', B });
            last.connect(0, node, 0);
            const after = add('test/row_reader', LiteGraph.ALWAYS); // ends the region
            node.connect(0, after, 0);
            return after;
        });
        return { values: () => readers.map((node) => node.read), expected: (value) => [value + ROW, 2 * (value + ROW)] };
    }, ROW + 2],
    ['nobody reads the row', () => ({ values: () => [], expected: () => [] }), 0],
]) {
    test(`a row of ${ROW} on-request nodes compiles without looking through it again: ${name}`, () => {
        const { graph, source, values, expected } = longRow(ROW, finish), stepper = createCompiledStepper(graph);
        let lookups = 0;
        const { getNodeById } = graph;
        graph.getNodeById = function (...args) { lookups++; return getNodeById.apply(this, args); };
        for (const value of [3, 4]) {
            source.value = value;
            stepper.step({ dt: 0.1 });
            assert.deepEqual(values(), expected(value));
        }
        assert.equal(stepper.compiledNodes, compiled);
        assert.ok(lookups < 50 * ROW, `${lookups / ROW} lookups per node`);
    });
}

test(`a row of ${ROW} on-request nodes compiles as a whole`, () => {
    const { graph, source, end } = longRow(ROW, (add, last) => {
        const node = add('math/operation', LiteGraph.ALWAYS, { OP: '*', B: 2 });
        last.connect(0, node, 0);
        return { end: node };
    });
    graph.remove(source); // nothing is left for the engine
    graph._nodes[0].setProperty('A', 5);
    const stepper = createCompiledStepper(graph);
    stepper.step({ dt: 0.1 });
    assert.equal(stepper.mode, 'compiled');
    assert.equal(stepper.value(end), 2 * (5 + ROW));
});
