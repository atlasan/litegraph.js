// Two ways to run less (docs/guide.md, "Running only what is needed"): skipping On Request nodes that
// nothing before them changed, and running the pure nodes of a graph on request while it stays as
// saved. Without them is the reference: random graphs must give the same values, step by step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LGraph, LiteGraph, SEEDS, TYPES, allNodes, attempt, createCompiledStepper, randomGraph, same, sameState, seeded } from './compile-graphs.mjs';

const { ExecutionEngine } = LiteGraph;
/** runs `fn` with skipping off, and leaves what the other graphs are marked with alone */
const visiting = (fn) => {
    const { _regime, _epoch } = ExecutionEngine;
    Object.assign(ExecutionEngine, { _regime: 0, _epoch: 0 });
    try { return fn(); } finally { Object.assign(ExecutionEngine, { _regime, _epoch }); }
};
const skipping = (fn) => {
    ExecutionEngine.skipUnchanged = true;
    try { return fn(); } finally { ExecutionEngine.skipUnchanged = false; }
};
const withRandom = (seed, fn) => { const original = Math.random; Math.random = seeded(seed); try { return fn(); } finally { Math.random = original; } };

/** changes others in the middle of a step, and now and then sends a value again */
class Changer {
    constructor() { this.addInput('in', 0); this.addOutput('done', LiteGraph.EVENT); this.addOutput('held', 'number'); this.calls = 0; }
    onExecute() {
        this.calls++;
        this.setOutputData(1, Math.floor((this.id + this.calls) / 3));
        const nodes = this.graph._nodes, node = nodes[(this.id * 7 + this.calls * 3) % nodes.length];
        if (node instanceof Changer || node.type === this.type) return;
        switch ((this.id + this.calls) % 8) {
            case 0: node.changeMode([LiteGraph.ALWAYS, LiteGraph.ON_REQUEST, LiteGraph.BYPASS, LiteGraph.ON_REQUEST, LiteGraph.NEVER][this.calls % 5]); break;
            case 1: { const name = Object.keys(node.properties ?? {}).find((key) => typeof node.properties[key] === 'number'); if (name) node.setProperty(name, this.calls); break; }
            case 2: if (node.mode === LiteGraph.ALWAYS) node.setOutputData(0, this.calls); break;
            case 3: this.triggerSlot(0, 1); break;
            case 4: this.getInputData(0, true); break;
            case 5: ExecutionEngine.refresh(node); break;
            default: if (this.calls === 5 && node.inputs?.length) node.disconnectInput(0);
        }
    }
}
test.before(() => { LiteGraph.createNode('math/noise').onExecute(); LiteGraph.registerNodeType('test/changer', Changer); });
test.after(() => LiteGraph.unregisterNodeType('test/changer'));

/** mostly nodes on request, some feedback, events into some nodes */
function wire(graph, random, pick) {
    const data = graph._nodes.flatMap((node) => (node.outputs ?? []).flatMap((slot, index) => (ExecutionEngine.isEventType(slot.type) ? [] : [[node, index]])));
    const events = graph._nodes.filter((node) => node.type === 'test/changer');
    for (const node of [...graph._nodes]) {
        if (!node.type.startsWith('graph/') && node.type !== 'test/changer') node.mode = pick([LiteGraph.ON_REQUEST, LiteGraph.ON_REQUEST, LiteGraph.ON_REQUEST, LiteGraph.ON_REQUEST, LiteGraph.ALWAYS, LiteGraph.BYPASS]);
        (node.inputs ?? []).forEach((slot, index) => {
            if (ExecutionEngine.isEventType(slot.type) || random() > 0.03) return;
            const [origin, from] = pick(data);
            if (origin !== node) origin.connect(from, node, index);
        });
        const origin = events.length && random() < 0.1 ? pick(events) : null;
        if (origin && origin.id < node.id) origin.connect(0, node, node.inputs.indexOf(node.addInput('do', LiteGraph.ACTION)));
    }
}
const counted = (graph, runs = new Map()) => {
    for (const node of allNodes(graph)) {
        const { onExecute } = node;
        if (onExecute) node.onExecute = function (...args) { runs.set(node.getPath(), (runs.get(node.getPath()) ?? 0) + 1); return onExecute.apply(this, args); };
    }
    return runs;
};

test('random graphs give the same values when unchanged nodes are skipped', () => skipping(() => {
    // not those that count their runs: see 'runs once per step' below
    const types = [...TYPES.filter((type) => ExecutionEngine.isDeterministic(type) || ['basic/time', 'basic/watch'].includes(type)), ...Array(5).fill('test/changer')];
    let built = 0, visited = 0, skipped = 0, settled = 0;
    const own = ExecutionEngine._isSettled;
    ExecutionEngine._isSettled = function (node) { const found = own.call(this, node); if (found) settled++; return found; };
    try {
        for (let seed = 1; seed <= SEEDS; seed++) {
            if (attempt(() => randomGraph(seed, { types, wire }))) continue; // connecting a Watch runs its source, which may refuse
            built++;
            const [reference, graph] = [0, 1].map(() => randomGraph(seed, { types, wire }));
            for (const one of [reference, graph]) one.config.execution = 'ancestors';
            const before = counted(reference), after = counted(graph);
            for (let step = 1; step <= 12; step++) {
                const run = (one) => withRandom(seed + step, () => attempt(() => one.step({ dt: 0.1, time: Math.ceil(step / 3) * 0.1 })));
                const expected = visiting(() => run(reference));
                assert.equal(run(graph), expected, `seed ${seed} step ${step}`);
                sameState(reference, graph, `seed ${seed} step ${step}`);
            }
            for (const [path, count] of after) assert.ok(count <= before.get(path), `seed ${seed}: ${path} ran ${count} times, not ${before.get(path)}`);
            for (const count of before.values()) visited += count;
            for (const count of after.values()) skipped += count;
        }
    } finally { ExecutionEngine._isSettled = own; }
    assert.ok(built > SEEDS * 0.9, `${built} graphs`);
    assert.ok(settled > SEEDS * 20 && skipped < visited, `${settled} nodes skipped, ${skipped} runs for ${visited}`);
}));

const pick = (graph, type, mode, properties = {}) => { const node = LiteGraph.createNode(type); graph.add(node); node.mode = mode; Object.assign(node.properties, properties); return node; };
/** source -> `length` operations that add 1 -> reader */
const row = (length, mode = LiteGraph.ON_REQUEST) => {
    const graph = new LGraph(), seen = [];
    const source = pick(graph, 'math/operation', LiteGraph.ALWAYS), nodes = [];
    source.value = 1;
    source.onExecute = function () { this.setOutputData(0, this.value); };
    let last = source;
    for (let index = 0; index < length; index++) { const node = pick(graph, 'math/operation', mode, { OP: '+', B: 1 }); last.connect(0, node, 0); nodes.push(last = node); }
    const reader = pick(graph, 'basic/watch', LiteGraph.ALWAYS);
    last.connect(0, reader, 0);
    reader.onExecute = function () { seen.push(this.getInputData(0)); };
    const step = () => { graph.step({ dt: 0.1 }); return seen.at(-1); };
    return { graph, source, nodes, reader, step };
};

test('a step does not look at a row that nothing changed, and sees every kind of change', () => skipping(() => {
    const { graph, source, nodes, step } = row(50);
    assert.equal(step(), 51);
    let looks = 0;
    const { isFresh } = ExecutionEngine;
    ExecutionEngine.isFresh = function (node) { looks++; return isFresh.call(this, node); };
    try { assert.equal(step(), 51); } finally { ExecutionEngine.isFresh = isFresh; }
    assert.equal(looks, 0, 'the source sent the same number again');
    source.value = 2;
    assert.equal(step(), 52);
    nodes[10].setProperty('B', 11);
    assert.equal(step(), 62);
    nodes[20].changeMode(LiteGraph.BYPASS);
    assert.equal(step(), 61);
    nodes[20].changeMode(LiteGraph.ON_REQUEST);
    assert.equal(step(), 62);
    nodes[30].properties.B = 101; // written directly: seen after touch
    assert.equal(step(), 62);
    ExecutionEngine.touch(nodes[30]);
    assert.equal(step(), 162);
    nodes[40].disconnectInput(0);
    nodes[40].setProperty('A', 0);
    assert.equal(step(), 10);
    ExecutionEngine.skipUnchanged = false;
    nodes[45].properties.B = 2;
    assert.equal(step(), 11);
    ExecutionEngine.skipUnchanged = true;
    nodes[45].properties.B = 3; // before the first step with it
    assert.equal(step(), 12);
    assert.ok(graph.iteration > 0);
}));

test('an object sent again counts as changed, a result that stays the same ends the work', () => skipping(() => {
    const { source, nodes, step } = row(3);
    let runs = 0;
    nodes[0].onExecute = function () { this.setOutputData(0, this.getInputData(0).list.length); };
    const { onExecute } = nodes[1];
    nodes[1].onExecute = function () { runs++; onExecute.call(this); };
    source.value = { list: [1] };
    assert.equal(step(), 3);
    source.value.list.push(2);
    assert.equal(step(), 4);
    source.value = { list: [5, 6] };
    assert.equal(step(), 4);
    assert.equal(runs, 2);
}));

test('a node that is not pure runs once per step, not again for the same value sent twice', () => {
    for (const [mode, expected] of [[visiting, 2], [skipping, 1]]) mode(() => {
        const { source, nodes, reader, graph } = row(1);
        let runs = 0;
        nodes[0].type = 'test/undeclared';
        nodes[0].onExecute = function () { runs++; this.setOutputData(0, this.getInputData(0)); };
        const middle = pick(graph, 'math/operation', LiteGraph.ON_REQUEST, { OP: '+', B: 1 });
        source.connect(0, middle, 0);
        middle.connect(0, nodes[0], 0);
        reader.onExecute = function () { source.setOutputData(0, source.value); this.getInputData(0, true); };
        graph.step({ dt: 0.1 });
        assert.equal(runs, expected);
    });
});

test('the setting switches it, and a compiled stepper beside it gives the same values', () => {
    LiteGraph.settings.set('LiteGraph.Execution.SkipUnchanged', true);
    try {
        assert.equal(ExecutionEngine.skipUnchanged, true);
        const { graph, source, nodes, step } = row(10);
        nodes[5].onExecute = function () { this.setOutputData(0, this.getInputData(0) + 1); }; // no compiled form: stays on the engine
        assert.equal(step(), 11);
        const stepper = createCompiledStepper(graph);
        for (const value of [1, 4, 4, 9]) { source.value = value; stepper.step({ dt: 0.1 }); stepper.flush(); assert.equal(nodes.at(-1).getOutputValue(0), value + 10); }
        nodes[2].setProperty('B', 5);
        stepper.step({ dt: 0.1 });
        stepper.flush();
        assert.equal(nodes.at(-1).getOutputValue(0), 23);
        stepper.release?.();
        assert.equal(step(), 23);
    } finally { LiteGraph.settings.set('LiteGraph.Execution.SkipUnchanged', false); }
    assert.equal(ExecutionEngine.skipUnchanged, false);
});

for (const [name, mode] of [['visited', visiting], ['skipped when unchanged', skipping]]) {
    test(`random graphs give what is read the same values when pure nodes run on request (${name})`, () => mode(() => {
        // a random number depends on the order of the runs
        const types = TYPES.filter((type) => !['math/rand', 'math/noise'].includes(type));
        let switched = 0;
        for (let seed = 1; seed <= SEEDS; seed++) {
            if (attempt(() => randomGraph(seed, { types }))) continue;
            const [reference, graph] = [0, 1].map(() => randomGraph(seed, { types }));
            for (const one of [reference, graph]) one.config.execution = 'ancestors';
            const saved = JSON.stringify(graph.serialize().nodes.map((node) => node.mode));
            const pure = ExecutionEngine.runPureOnRequest(graph), moved = new Set(pure.nodes);
            switched += moved.size;
            assert.equal(JSON.stringify(pure.asSaved(() => graph.serialize()).nodes.map((node) => node.mode)), saved);
            for (const node of moved) assert.equal(node.mode, LiteGraph.ON_REQUEST);
            for (let step = 1; step <= 6; step++) {
                const run = (one) => attempt(() => one.step({ dt: 0.1, time: step * 0.1 }));
                if (visiting(() => run(reference))) break; // a node that refuses its data may not be read at all
                assert.equal(run(graph), null, `seed ${seed} step ${step}`);
                const expected = allNodes(reference);
                allNodes(graph).forEach((node, index) => {
                    if (node.mode === LiteGraph.ON_REQUEST) return; // runs when something reads it
                    const where = () => `seed ${seed} step ${step} ${node.type} ${node.getPath()}`;
                    (node.outputs ?? []).forEach((_, slot) => same(node.getOutputValue(slot), expected[index].getOutputValue(slot), where));
                    if (node.mode === LiteGraph.ALWAYS) (node.inputs ?? []).forEach((_, slot) => same(node.getInputData(slot), expected[index].getInputData(slot), where));
                });
            }
        }
        assert.ok(switched > SEEDS * 5, `${switched} nodes`);
    }));
}

test('only pure Always nodes run on request, and not those on a loop, with events, or read in a phase', () => {
    const graph = new LGraph();
    const add = (mode = LiteGraph.ALWAYS, type = 'math/operation') => pick(graph, type, mode, { OP: '+', B: 1 });
    const plain = add(), never = add(LiteGraph.NEVER), bypassed = add(LiteGraph.BYPASS), volatile = add(LiteGraph.ALWAYS, 'math/rand'), watch = add(LiteGraph.ALWAYS, 'basic/watch');
    const before = add(), first = add(), second = add(), behind = add();
    before.connect(0, first, 1);
    first.connect(0, second, 0);
    second.connect(0, first, 0);
    second.connect(0, behind, 0);
    behind.connect(0, watch, 0);
    const pure = ExecutionEngine.runPureOnRequest(graph);
    assert.deepEqual(new Set(pure.nodes), new Set([plain, before, behind]));
    assert.deepEqual([never, bypassed, volatile, watch, first].map(({ mode }) => mode), [LiteGraph.NEVER, LiteGraph.BYPASS, LiteGraph.ALWAYS, LiteGraph.ALWAYS, LiteGraph.ALWAYS]);
    behind.changeMode(LiteGraph.NEVER); // changed since: saved as it is now
    const modes = () => Object.fromEntries(graph.serialize().nodes.map(({ id, mode }) => [id, mode]));
    assert.deepEqual([modes()[plain.id], pure.asSaved(modes)[plain.id], pure.asSaved(modes)[behind.id]], [LiteGraph.ON_REQUEST, LiteGraph.ALWAYS, LiteGraph.NEVER]);
    assert.equal(plain.mode, LiteGraph.ON_REQUEST);
    pure.restore();
    assert.equal(plain.mode, LiteGraph.ALWAYS);
    graph.config.execution = 'step'; // a model that does not pull
    assert.equal(ExecutionEngine.runPureOnRequest(graph).nodes.length, 0);
});
