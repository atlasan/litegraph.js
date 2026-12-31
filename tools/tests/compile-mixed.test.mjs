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
const EXTRA = { 'test/meddler': Meddler, 'test/thrower': Thrower };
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
    for (const graph of copies) { graph.config.execution = 'ancestors'; graph.config.on_error = policy; }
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
