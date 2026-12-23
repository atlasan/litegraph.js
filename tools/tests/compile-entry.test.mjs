// The compile entry against the engine (decision 0015): the same graph, the same steps, the same
// values, compared after every step on every output, inner graphs included. Every built-in compiled
// form takes part; a form added without a place in the random graphs fails the coverage test.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { bundlePath } from '../local-build.mjs';

const require = createRequire(import.meta.url);
const { LiteGraph, LGraph } = require(path.resolve(bundlePath('build_node/litegraph.cjs')));
const { compileGraph, createCompiledStepper, BUILTIN_COMPILED_FORMS } = require(path.resolve(bundlePath('build_node/litegraph.compile.cjs')));
LiteGraph.debug_level = 0;

const seeded = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const VECTORS = { vec2: 'math3d/xy-to-vec2', vec3: 'math3d/xyz-to-vec3', vec4: 'math3d/xyzw-to-vec4' };
const TYPES = Object.keys(BUILTIN_COMPILED_FORMS).filter((type) => !type.startsWith('graph/'));
const covered = new Set();
const SEEDS = Number(process.env.COMPILE_SEEDS) || 60; // a wider sweep: COMPILE_SEEDS=1000

/** adds up to `count` random nodes; `sources` are [node, slot] pairs any input may use */
function fill(graph, random, count, sources, depth = 0) {
    const pick = (list) => list[Math.floor(random() * list.length)];
    const number = () => pick([0, -0, 1, -1, 0.5, -2.25, 3, 1e-3, 1e6]);
    const add = (type) => { const node = LiteGraph.createNode(type); graph.add(node); return node; };
    for (let index = 0; index < count; index++) {
        const inner = depth < 2 && random() < 0.06;
        const node = add(inner ? 'graph/subgraph' : index === 0 ? 'basic/time' : pick(TYPES));
        if (inner) {
            const inputs = ['a', 'b'].map((name) => { const io = LiteGraph.createNode('graph/input'); node.subgraph.add(io); io.setProperty('type', 'number'); io.setProperty('name', name); return [io, 0]; });
            const made = fill(node.subgraph, random, 8, inputs, depth + 1);
            const output = LiteGraph.createNode('graph/output');
            node.subgraph.add(output);
            output.setProperty('name', 'out');
            const [origin, from] = pick(made);
            origin.connect(from, output, 0);
            if (random() < 0.4) node.addInput('enabled', 'boolean');
        }
        for (const [name, value] of Object.entries(node.properties ?? {})) if (typeof value === 'number' && !['samples', 'precision', 'fontsize', 'glowSize', 'decimals'].includes(name)) node.setProperty(name, number());
        if (node.type === 'math/operation') node.setProperty('OP', pick(['+', '-', '*', '/', '%', '^', 'max', 'min']));
        if (node.type === 'math/condition') node.setProperty('OP', pick(['>', '<', '==', '!=', '<=', '>=', '||', '&&', 'none']));
        if (node.type === 'basic/CompareValues') node.setProperty('OP', pick(['==', '!=']));
        if (node.type === 'basic/string') node.setProperty('value', pick(['', '2', 'text']));
        if (node.type === 'math/converter') node.addOutput(pick(['number', 'vec2', 'vec3', 'vec4']), 0);
        if (node.type === 'math/compare') node.addOutput(pick(['A>B', 'A<B', 'A<=B', 'A>=B']), 'boolean');
        if (node.type === 'math/trigonometry' && random() < 0.5) { node.addOutput('cos', 'number'); node.addInput('amplitude', 'number'); }
        if (node.type === 'math/lerp' && random() < 0.5) node.addInput('f', 'number');
        const mode = random();
        if (mode < 0.45) node.mode = LiteGraph.ALWAYS;
        else if (mode < 0.52) node.mode = LiteGraph.BYPASS;
        else if (mode < 0.57) node.mode = LiteGraph.NEVER;
        (node.inputs ?? []).forEach((input, slot) => {
            if (input.type === LiteGraph.ACTION || random() < 0.2) return;
            let source = pick(sources.length ? sources : [[null]]);
            if (VECTORS[input.type] && random() < 0.9) source = pick(sources.filter(([origin, from]) => origin.outputs[from].type === input.type).concat([[add(VECTORS[input.type]), 0]]));
            source[0]?.connect(source[1], node, slot);
        });
        (node.outputs ?? []).forEach((output, slot) => { if (output.type !== LiteGraph.EVENT) sources.push([node, slot]); });
    }
    return sources;
}
function randomGraph(seed) {
    const graph = new LGraph(), original = Math.random;
    // connecting a Watch already runs its source: same random numbers and same time for both copies
    Math.random = seeded(seed);
    graph.setClock({ now: () => 0 });
    try { fill(graph, seeded(seed), 30, []); } finally { Math.random = original; graph.setClock(null); }
    return graph;
}

const allNodes = (graph) => { const list = []; graph.visitNodes((node) => { list.push(node); }, { descend: 'instances' }); return list; };
// a node that throws is an equal result when both throw
const attempt = (run) => { try { run(); return null; } catch (error) { return String(error.message ?? error); } };

function sameState(reference, compiled, label) {
    const expected = allNodes(reference), actual = allNodes(compiled);
    assert.equal(actual.length, expected.length);
    expected.forEach((node, index) => {
        const twin = actual[index], where = `${label} ${node.type} ${node.getPath?.() ?? node.id}`;
        (node.outputs ?? []).forEach((output, slot) => {
            assert.deepStrictEqual(twin.getOutputValue(slot), node.getOutputValue(slot), `${where} output ${slot}`);
            (output.links ?? []).forEach((id, at) => assert.deepStrictEqual(twin.graph.links[twin.outputs[slot].links[at]].data, node.graph.links[id].data, `${where} link ${id}`));
        });
        assert.deepStrictEqual({ ...twin.properties, slot_id: 0, subgraph_id: 0 }, { ...node.properties, slot_id: 0, subgraph_id: 0 }, `${where} properties`);
        if (node.type === 'basic/watch') assert.deepStrictEqual(twin.value, node.value, `${where} shown value`);
    });
}

const outcome = { compiled: 0, refused: new Map() };
for (const model of ['ancestors', 'step', 'legacy']) {
    test(`random graphs give the engine's values (${model} model)`, () => {
        const original = Math.random;
        try {
            for (let seed = 1; seed <= SEEDS; seed++) {
                const reference = randomGraph(seed), compiled = randomGraph(seed);
                for (const graph of [reference, compiled]) { graph.config.execution = model; graph.catch_errors = false; }
                const plan = compileGraph(compiled);
                if (!plan.ok) { for (const { reason } of plan.issues) outcome.refused.set(reason, seed); continue; }
                outcome.compiled++;
                for (const node of allNodes(compiled)) covered.add(node.type);
                for (let step = 1; step <= 6; step++) {
                    const time = step * 0.125, label = `seed ${seed} step ${step}`;
                    Math.random = seeded(seed + step);
                    const expected = attempt(() => reference.step({ dt: 0.125, time }));
                    Math.random = seeded(seed + step);
                    const actual = attempt(() => plan.step(time));
                    assert.equal(actual, expected, label);
                    if (expected) break;
                    if (step % 2) continue; // some steps without a flush between them
                    plan.flush();
                    sameState(reference, compiled, label);
                }
            }
        } finally { Math.random = original; }
    });
}

test('the random graphs compile and cover every built-in form', () => {
    assert.equal(outcome.compiled, SEEDS * 3, `${outcome.compiled} of ${SEEDS * 3} compiled; refused: ${[...outcome.refused.keys()].join('; ')}`);
    assert.deepEqual(Object.keys(BUILTIN_COMPILED_FORMS).filter((type) => !covered.has(type)), []);
});

const small = () => {
    const graph = new LGraph();
    const nodes = ['basic/time', 'math/scale', 'math/tendTo'].map((type) => { const node = LiteGraph.createNode(type); graph.add(node); return node; });
    nodes[0].connect(1, nodes[1], 0);
    nodes[1].connect(0, nodes[2], 0);
    return { graph, nodes };
};

test('a new graph compiles with its default modes: ON_REQUEST nodes run when a consumer needs them', () => {
    const { graph, nodes } = small();
    assert.equal(nodes[1].mode, LiteGraph.ON_REQUEST);
    const plan = compileGraph(graph);
    assert.ok(plan.ok, JSON.stringify(plan.issues));
    plan.step(2);
    assert.equal(plan.value(nodes[2]), 2);
    assert.equal(plan.value(nodes[2].id), 2);
    assert.equal(graph.links[nodes[2].inputs[0].link].data ?? null, null, 'links are left alone until flush');
    plan.flush();
    assert.equal(nodes[2].getInputData(0), 2);
});

test('an edit makes the plan stale', () => {
    const edits = {
        property: ({ nodes }) => nodes[1].setProperty('factor', 3),
        'value typed into a slot': ({ nodes }) => { nodes[3].inputs[0].localValue = 5; },
        'direct property write': ({ nodes }) => { nodes[1].properties.factor = 3; },
        mode: ({ nodes }) => { nodes[1].mode = LiteGraph.NEVER; },
        disconnect: ({ nodes }) => nodes[2].disconnectInput(0),
        add: ({ graph }) => graph.add(LiteGraph.createNode('math/abs')),
        remove: ({ graph, nodes }) => graph.remove(nodes[2]),
        'node hook': ({ nodes }) => nodes[1].onHook('onExecute', () => {}),
        'replaced onExecute': ({ nodes }) => { nodes[1].onExecute = () => {}; },
        'graph hook': ({ graph }) => { graph.onAfterStep = () => {}; },
        'step listener': ({ graph }) => graph.events.on('execution-step', () => {}),
        'execution model': ({ graph }) => { graph.config.execution = 'step'; },
    };
    for (const [name, edit] of Object.entries(edits)) {
        const context = small(), unwired = LiteGraph.createNode('math/lerp');
        context.graph.add(unwired);
        unwired.mode = LiteGraph.ALWAYS;
        context.nodes.push(unwired);
        const plan = compileGraph(context.graph);
        plan.step(1);
        assert.ok(plan.isCurrent(), `${name}: running does not make the plan stale`);
        edit(context);
        assert.equal(plan.isCurrent(), false, name);
    }
});

test('a graph that cannot be compiled is refused with every node and reason', () => {
    const reasons = (change) => { const context = small(); change(context); const plan = compileGraph(context.graph); assert.equal(plan.ok, false); return plan.issues.map(({ type, reason }) => `${type}: ${reason}`); };
    const add = (graph, type) => { const node = LiteGraph.createNode(type); graph.add(node); return node; };
    assert.deepEqual(reasons(({ graph }) => { add(graph, 'basic/object'); add(graph, 'math/spikes'); }), ['basic/object: no compiled form', 'math/spikes: no compiled form']);
    assert.deepEqual(reasons(({ graph }) => { add(graph, 'basic/console'); }), ['basic/console: mode On Event']);
    assert.deepEqual(reasons(({ nodes }) => { nodes[1].onHook('onExecute', () => {}); }), ['math/scale: has execution hooks']);
    assert.deepEqual(reasons(({ nodes }) => { nodes[1].onExecute = () => {}; }), ['math/scale: no compiled form']);
    assert.deepEqual(reasons(({ graph }) => { graph.onExecuteStep = () => {}; }), ['null: the graph has step hooks']);
    assert.match(reasons(({ graph }) => { const [a, b] = [add(graph, 'math/tendTo'), add(graph, 'math/tendTo')]; a.connect(0, b, 0); b.connect(0, a, 0); }).join(), /feedback/);
    assert.match(reasons(({ graph }) => { graph.config.execution = 'missing-model'; }).join(), /unavailable/);
});

test('a node type declares its own form, and an override does not inherit it', () => {
    class Twice {
        static def = { compile: { closure: (node, io) => { const a = io.in(0), out = io.out(0); return (v) => { v[out] = v[a] * 2; }; } } };
        constructor() { this.addInput('in', 'number'); this.addOutput('out', 'number'); }
        onExecute() { this.setOutputData(0, this.getInputData(0) * 2); }
    }
    class Thrice extends Twice { onExecute() { this.setOutputData(0, this.getInputData(0) * 3); } }
    class Clamp { constructor() { this.addInput('in', 'number'); this.addOutput('out', 'number'); } onExecute() { this.setOutputData(0, 'mine'); } }
    const clamp = LiteGraph.registered_node_types['math/clamp'];
    try {
        LiteGraph.registerNodeType('test/twice', Twice);
        LiteGraph.registerNodeType('test/thrice', Thrice);
        LiteGraph.registerNodeType('math/clamp', Clamp);
        const compile = (type) => { const { graph, nodes } = small(); const node = LiteGraph.createNode(type); graph.add(node); nodes[2].connect(0, node, 0); node.mode = LiteGraph.ALWAYS; return [compileGraph(graph), node]; };
        const [plan, node] = compile('test/twice');
        assert.ok(plan.ok, JSON.stringify(plan.issues));
        plan.step(4);
        assert.equal(plan.value(node), 8);
        assert.equal(compile('test/thrice')[0].issues[0].reason, 'no compiled form');
        assert.equal(compile('math/clamp')[0].issues[0].reason, 'no compiled form', 'a host type under a built-in name');
    } finally {
        LiteGraph.unregisterNodeType('test/twice');
        LiteGraph.unregisterNodeType('test/thrice');
        LiteGraph.packs.open({ id: 'litegraph/math', version: LiteGraph.VERSION, title: 'Math', builtin: true });
        LiteGraph.registerNodeType('math/clamp', clamp);
        LiteGraph.packs.close('litegraph/math');
    }
});

test('the stepper gives the engine\'s values across edits, and falls back while a graph is not eligible', () => {
    const reference = small(), stepped = small(), log = [];
    const stepper = createCompiledStepper(stepped.graph, { onChange: ({ compiled }) => log.push(compiled) });
    const edits = {
        3: ({ nodes }) => nodes[1].setProperty('factor', 4),
        5: ({ graph, nodes }) => { const node = LiteGraph.createNode('math/noise'); graph.add(node); nodes[2].connect(0, node, 0); node.mode = LiteGraph.ALWAYS; },
        7: ({ graph }) => graph.remove(graph._nodes.at(-1)),
        9: ({ nodes }) => { nodes[1].mode = LiteGraph.BYPASS; },
        11: ({ nodes }) => nodes[1].disconnectInput(0),
    };
    for (let step = 1; step <= 13; step++) {
        for (const context of [reference, stepped]) edits[step]?.(context);
        assert.equal(stepper.step({ dt: 0.25 }), reference.graph.step({ dt: 0.25 }));
        assert.equal(stepped.graph.globaltime, reference.graph.globaltime);
        assert.equal(stepper.compiled, step < 5 || step > 6, `step ${step}`);
        assert.deepStrictEqual(stepper.value(stepped.nodes[2]), reference.nodes[2].getOutputValue(0), `step ${step}`);
        stepper.flush();
        sameState(reference.graph, stepped.graph, `step ${step}`);
    }
    assert.deepEqual(log, [true, true, false, true, true, true], 'compiled once per edit, not per step');
});

test('the saved clock graph gives its golden lines compiled', () => {
    const fixtures = fileURLToPath(new URL('../fixtures/headless/', import.meta.url));
    const graph = new LGraph();
    assert.ok(graph.configureValidated(JSON.parse(fs.readFileSync(path.join(fixtures, 'clock-graph.json'), 'utf8')), { source: 'test' }).ok);
    let now = 0;
    graph.setClock({ now: () => now });
    const stepper = createCompiledStepper(graph);
    for (const line of fs.readFileSync(path.join(fixtures, 'clock-graph.expected.jsonl'), 'utf8').trim().split('\n').map((text) => JSON.parse(text))) {
        now += 125;
        stepper.step();
        assert.ok(stepper.compiled, JSON.stringify(stepper.issues));
        stepper.flush();
        const outputs = {};
        graph.visitNodes((node) => { outputs[node.title] = (node.outputs ?? []).map((_, slot) => node.getOutputValue(slot) ?? null); });
        assert.deepEqual(outputs, line.outputs);
        assert.equal(graph.globaltime, line.time);
    }
});
