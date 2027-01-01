// Rows of bypassed nodes: a pull looks at the sources of a row instead of walking it at every node.
// The walk is the reference: with the short way switched off, random graphs must give the same
// values and run every node as often, also when nodes change others in the middle of a step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LGraph, LiteGraph, SEEDS, TYPES, allNodes, attempt, randomGraph, sameState, seeded } from './compile-graphs.mjs';

const { ExecutionEngine } = LiteGraph;
const walking = (run) => {
    const own = ExecutionEngine._wireOf;
    ExecutionEngine._wireOf = () => null;
    try { return run(); } finally { ExecutionEngine._wireOf = own; }
};

/** sets data, modes, properties and links of others in the middle of a step */
class Meddler {
    constructor() { this.addInput('in', 0); this.addOutput('done', LiteGraph.EVENT); this.addOutput('calls', 'number'); this.calls = 0; }
    onExecute() {
        this.calls++;
        this.setOutputData(1, this.calls);
        const nodes = this.graph._nodes, node = nodes[(this.id * 7 + this.calls * 3) % nodes.length];
        if (node === this) return;
        switch ((this.id + this.calls) % 6) {
            case 0: node.changeMode(this.calls % 4 ? LiteGraph.BYPASS : LiteGraph.ALWAYS); break;
            case 1: { const name = Object.keys(node.properties ?? {}).find((key) => typeof node.properties[key] === 'number'); if (name) node.setProperty(name, this.calls); break; }
            case 2: if (node.mode !== LiteGraph.BYPASS) node.setOutputData(0, this.calls); break;
            case 3: this.triggerSlot(0, 1); break;
            case 4: this.getInputData(0, true); break;
            default: if (this.calls === 5 && node.inputs?.length) node.disconnectInput(0);
        }
    }
}
test.before(() => { LiteGraph.createNode('math/noise').onExecute(); LiteGraph.registerNodeType('test/wire_meddler', Meddler); });
test.after(() => LiteGraph.unregisterNodeType('test/wire_meddler'));

/** most nodes bypassed, some on request between them, some feedback, events into some */
function wire(graph, random, pick) {
    const data = graph._nodes.flatMap((node) => (node.outputs ?? []).flatMap((slot, index) => (ExecutionEngine.isEventType(slot.type) ? [] : [[node, index]])));
    const events = graph._nodes.filter((node) => node.type === 'test/wire_meddler');
    for (const node of [...graph._nodes]) {
        if (!node.type.startsWith('graph/') && node.type !== 'test/wire_meddler') node.mode = pick([LiteGraph.BYPASS, LiteGraph.BYPASS, LiteGraph.BYPASS, LiteGraph.ON_REQUEST, LiteGraph.ALWAYS]);
        (node.inputs ?? []).forEach((slot, index) => {
            if (ExecutionEngine.isEventType(slot.type) || random() > 0.03) return;
            const [origin, from] = pick(data);
            if (origin !== node) origin.connect(from, node, index);
        });
        const origin = events.length && random() < 0.1 ? pick(events) : null;
        if (origin && origin.id < node.id) origin.connect(0, node, node.inputs.indexOf(node.addInput('do', LiteGraph.ACTION)));
    }
}

test('random graphs of mostly bypassed nodes give what walking the rows gives', () => {
    const original = Math.random;
    let short = 0, built = 0;
    const current = ExecutionEngine._currentWire;
    ExecutionEngine._currentWire = function (node) { const found = current.call(this, node); if (found) short++; return found; };
    try {
        for (let seed = 1; seed <= SEEDS; seed++) {
            const types = [...TYPES, ...Array(8).fill('test/wire_meddler')];
            // connecting a Watch runs its source at once, which may refuse its data: no graph then
            if (attempt(() => randomGraph(seed, { types, wire }))) continue;
            built++;
            const copies = [0, 1].map(() => {
                const graph = randomGraph(seed, { types, wire }), runs = new Map();
                graph.config.execution = 'ancestors';
                for (const node of allNodes(graph)) {
                    const { onExecute } = node;
                    if (onExecute) node.onExecute = function (...args) { runs.set(node.getPath(), (runs.get(node.getPath()) ?? 0) + 1); return onExecute.apply(this, args); };
                }
                return { graph, runs };
            });
            for (let step = 1; step <= 8; step++) {
                const errors = copies.map(({ graph }, index) => {
                    Math.random = seeded(seed + step);
                    const run = () => attempt(() => graph.step({ dt: 0.1, time: step * 0.1 }));
                    return index ? run() : walking(run);
                });
                assert.equal(errors[1], errors[0], `seed ${seed} step ${step}`);
                sameState(copies[0].graph, copies[1].graph, `seed ${seed} step ${step}`);
                assert.deepEqual([...copies[1].runs], [...copies[0].runs], `seed ${seed} step ${step} runs`);
            }
        }
    } finally { Math.random = original; ExecutionEngine._currentWire = current; }
    assert.ok(built > SEEDS * 0.9, `${built} graphs`);
    assert.ok(short > 1000, `the short way was used ${short} times`);
});

const row = (length, mode) => {
    const limit = LiteGraph.MAX_NUMBER_OF_NODES, graph = new LGraph();
    LiteGraph.MAX_NUMBER_OF_NODES = length + 100;
    try {
        const nodes = Array.from({ length: length + 2 }, (_, index) => {
            const node = LiteGraph.createNode('math/operation');
            Object.assign(node.properties, { OP: '+', B: 1 });
            graph.add(node);
            node.mode = index === 0 ? mode : index > length ? LiteGraph.ALWAYS : LiteGraph.BYPASS;
            return node;
        });
        nodes.slice(1).forEach((node, index) => nodes[index].connect(0, node, 0));
        return { graph, nodes };
    } finally { LiteGraph.MAX_NUMBER_OF_NODES = limit; }
};

for (const [name, mode] of [['in every step', 'ALWAYS'], ['on request', 'ON_REQUEST']]) {
    test(`a row of 3000 bypassed nodes is pulled once, its source runs ${name}`, () => {
        const { graph, nodes } = row(3000, LiteGraph[mode]);
        let lookups = 0;
        const { getNodeById } = graph;
        graph.getNodeById = function (...args) { lookups++; return getNodeById.apply(this, args); };
        for (const value of [1, 7]) {
            nodes[0].setProperty('A', value);
            graph.step({ dt: 0.1 });
            assert.equal(nodes.at(-1).getOutputValue(0), value + 2);
        }
        assert.ok(lookups < 30 * nodes.length, `${lookups / nodes.length} lookups per node`);
    });
}

// what a pull in the middle of a step changes behind nodes that took their turn
for (const [name, change] of [
    ['a source, by another input of the same node', ({ source }) => source.setOutputData(0, 50)],
    ['a property that an unwired input passes on', ({ first }) => first.setProperty('B', 50)],
    ['a mode', ({ first }) => first.changeMode(LiteGraph.NEVER)],
]) {
    test(`a row of bypassed nodes follows a change within the step: ${name}`, () => {
        const values = [walking, (run) => run()].map((way) => {
            const graph = new LGraph(), seen = [];
            const add = (mode, type = 'math/operation') => { const node = LiteGraph.createNode(type); graph.add(node); node.mode = mode; return node; };
            const source = add(LiteGraph.ALWAYS), first = add(LiteGraph.BYPASS), second = add(LiteGraph.BYPASS), third = add(LiteGraph.BYPASS), changer = add(LiteGraph.ON_REQUEST);
            source.onExecute = function () { this.setOutputData(0, 1); };
            if (name.includes('source')) source.connect(0, first, 0);
            first.connect(0, second, 0);
            second.connect(0, third, 0);
            changer.connect(0, third, 1);
            changer.onExecute = function () { this.setOutputData(0, 0); if (graph.iteration > 0) change({ source, first }); };
            for (let index = 0; index < 2; index++) {
                const reader = add(LiteGraph.ALWAYS);
                third.connect(0, reader, 0);
                reader.onExecute = function () { seen.push(this.getInputData(0)); };
            }
            for (let step = 0; step < 3; step++) way(() => graph.step({ dt: 0.1 }));
            return seen;
        });
        assert.deepEqual(values[1], values[0]);
    });
}
