// The debugger changes nothing: random graphs with events, subgraphs and every mode give the same
// values with breakpoints that stop and go on all the time as without them, on the engine and compiled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LGraph, LiteGraph, SEEDS, TYPES, allNodes, attempt, createCompiledStepper, randomGraph, sameState, seeded } from './compile-graphs.mjs';

const { ExecutionDebugger } = LiteGraph;
const EVENT_TYPES = ['events/sequence', 'events/counter', 'events/timer', 'events/trigger', 'events/stepper', 'events/waitAll', 'basic/data_store', 'logic/CycleFOR', 'logic/IF', 'basic/variable'];

function wire(graph, random, pick) {
    const isEvent = (slot) => slot.type === LiteGraph.EVENT || slot.type === LiteGraph.ACTION;
    for (const node of [...graph._nodes]) {
        if (node.type === 'events/timer') node.setProperty('interval', pick([100, 250]));
        (node.inputs ?? []).forEach((slot, index) => {
            if (!isEvent(slot) || random() < 0.4) return;
            const earlier = graph._nodes.filter((origin) => origin.id < node.id).flatMap((origin) => (origin.outputs ?? []).flatMap((output, from) => (isEvent(output) ? [[origin, from]] : [])));
            if (earlier.length) { const [origin, from] = pick(earlier); origin.connect(from, node, index); }
        });
    }
}

/** the same random numbers, clock and shared variables for both runs */
function play(seed, options) {
    const original = Math.random;
    Math.random = seeded(seed + 7);
    // a Variable for all graphs or the whole page would bring its value along from the other run
    for (const store of [LiteGraph.Globals, globalThis]) delete store.myname;
    try { return run(seed, options); } finally { Math.random = original; }
}

function run(seed, { compiled, watched }) {
    const graph = randomGraph(seed, { types: [...TYPES, ...EVENT_TYPES, ...EVENT_TYPES], wire }), random = seeded(seed + 1);
    graph.status = LGraph.STATUS_RUNNING;
    graph.setClock({ now: () => 0 });
    const stepper = compiled ? createCompiledStepper(graph) : graph;
    const nodes = allNodes(graph);
    const debug = watched ? new ExecutionDebugger(graph, { values: seed % 2 ? 'all' : 'breakpoints', valueLength: 40 }) : null;
    let stops = 0;
    debug?.events.on('paused', () => { stops++; });
    const errors = [];
    for (let step = 0; step < 8; step++) {
        // added one by one, so that compiled nodes go back to the engine in the middle of the run
        const at = nodes[Math.floor(random() * nodes.length)], every = 1 + Math.floor(random() * 2);
        if (debug) { debug.addBreakpoint(at, { every }); debug.addWatch(nodes[step % nodes.length], 'output', nodes[step % nodes.length].outputs?.[0]?.name ?? 'none'); }
        const first = nodes.find((node) => (node.inputs ?? []).some((slot) => slot.type === LiteGraph.ACTION));
        errors.push(attempt(() => first?.actionDo(first.inputs.find((slot) => slot.type === LiteGraph.ACTION).name, step)));
        debug?.resume();
        errors.push(attempt(() => stepper.step({ dt: 0.1, time: step * 0.1 })));
        debug?.resume();
        if (graph.status !== LGraph.STATUS_RUNNING) break;
    }
    stepper.flush?.();
    debug?.detach();
    return { graph, errors, stops };
}

for (const compiled of [false, true]) {
    test(`random graphs: breakpoints do not change values (${compiled ? 'compiled' : 'engine'})`, () => {
        let stops = 0;
        for (let seed = 1; seed <= Math.ceil(SEEDS / 2); seed++) {
            const reference = play(seed, { compiled, watched: false }), debugged = play(seed, { compiled, watched: true });
            assert.deepEqual(debugged.errors, reference.errors, `seed ${seed}: errors`);
            sameState(reference.graph, debugged.graph, `seed ${seed}`);
            stops += debugged.stops;
        }
        assert.ok(stops > SEEDS, `it stopped ${stops} times`);
        assert.equal(LiteGraph._debug_gate, null);
        assert.equal(LiteGraph.setDispatchTap(null), null);
    });
}

test('a breakpoint takes a compiled node back to the engine, and a paused graph does not step', () => {
    const graph = new LGraph();
    graph.status = LGraph.STATUS_RUNNING;
    const time = LiteGraph.createNode('basic/time'), sum = LiteGraph.createNode('math/operation');
    graph.add(time); graph.add(sum);
    sum.mode = LiteGraph.ALWAYS;
    sum.setProperty('B', 3); time.connect(1, sum, 0);
    const stepper = createCompiledStepper(graph);
    stepper.step({ dt: 1, time: 2 });
    const debug = new ExecutionDebugger(graph);
    debug.addBreakpoint(sum);
    stepper.step({ dt: 1, time: 4 });
    assert.equal(graph.paused, true);
    assert.deepEqual(debug.moment.hit.outputs[0], { name: '=', text: '7', value: 7 });
    stepper.step({ dt: 1, time: 5 });
    assert.equal(debug.hits.length, 1);
    debug.resume(); stepper.step({ dt: 1, time: 5 });
    assert.equal(debug.hits.length, 2);
    debug.detach();
});

test('a debugger from one copy of the library stops graphs made by another: a page may mix bundles', async () => {
    const { LGraph: SourceGraph } = await import('../../src/lgraph.js');
    const { ExecutionDebugger: SourceDebugger } = await import('../../src/executiondebugger.js');
    for (const [Graph, Debugger] of [[LGraph, SourceDebugger], [SourceGraph, ExecutionDebugger]]) {
        const graph = new Graph();
        graph.status = Graph.STATUS_RUNNING;
        const counter = LiteGraph.createNode('events/counter');
        graph.add(counter);
        const debug = new Debugger(graph);
        debug.addBreakpoint(counter);
        counter.actionDo('inc');
        counter.actionDo('inc');
        assert.deepEqual([graph.paused, counter.num, debug.held.length], [true, 1, 1]);
        debug.detach();
        assert.equal(LiteGraph._debug_gate, null);
    }
});
