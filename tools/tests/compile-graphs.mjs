// Random graphs for the compile entry's tests, and the comparison of a compiled copy with the engine's.
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { bundlePath } from '../local-build.mjs';

const require = createRequire(import.meta.url);
export const { LiteGraph, LGraph } = require(path.resolve(bundlePath('build_node/litegraph.cjs')));
export const { compileGraph, createCompiledStepper, BUILTIN_COMPILED_FORMS } = require(path.resolve(bundlePath('build_node/litegraph.compile.cjs')));
LiteGraph.debug_level = 0;

export const seeded = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const VECTORS = { vec2: 'math3d/xy-to-vec2', vec3: 'math3d/xyz-to-vec3', vec4: 'math3d/xyzw-to-vec4' };
export const TYPES = Object.keys(BUILTIN_COMPILED_FORMS).filter((type) => !type.startsWith('graph/'));
export const SEEDS = Number(process.env.COMPILE_SEEDS) || 60; // a wider sweep: COMPILE_SEEDS=1000

/**
 * Adds up to `count` random nodes; `sources` are [node, slot] pairs any input may use.
 * `options`: `types` to pick from, `wire(graph, random, pick)` to finish each graph.
 */
function fill(graph, random, count, sources, options, depth = 0) {
    const types = options.types ?? TYPES;
    const pick = (list) => list[Math.floor(random() * list.length)];
    const number = () => pick([0, -0, 1, -1, 0.5, -2.25, 3, 1e-3, 1e6]);
    const add = (type) => { const node = LiteGraph.createNode(type); graph.add(node); return node; };
    for (let index = 0; index < count; index++) {
        const inner = depth < 2 && random() < 0.06;
        const node = add(inner ? 'graph/subgraph' : index === 0 ? 'basic/time' : pick(types));
        if (inner) {
            const inputs = ['a', 'b'].map((name) => { const io = LiteGraph.createNode('graph/input'); node.subgraph.add(io); io.setProperty('type', 'number'); io.setProperty('name', name); return [io, 0]; });
            const made = fill(node.subgraph, random, 8, inputs, options, depth + 1);
            const output = LiteGraph.createNode('graph/output');
            node.subgraph.add(output);
            output.setProperty('name', 'out');
            const [origin, from] = pick(made);
            origin.connect(from, output, 0);
            if (random() < 0.4) node.addInput('enabled', 'boolean');
        }
        for (const [name, value] of Object.entries(node.properties ?? {})) if (typeof value === 'number' && !['samples', 'precision', 'fontsize', 'glowSize', 'decimals', 'octaves'].includes(name)) node.setProperty(name, number());
        if (node.type === 'math/operation') node.setProperty('OP', pick(['+', '-', '*', '/', '%', '^', 'max', 'min']));
        if (node.type === 'math/condition') node.setProperty('OP', pick(['>', '<', '==', '!=', '<=', '>=', '||', '&&', 'none']));
        if (node.type === 'basic/CompareValues') node.setProperty('OP', pick(['==', '!=']));
        if (node.type === 'basic/string') node.setProperty('value', pick(['', '2', 'text']));
        if (node.type === 'math/converter') node.addOutput(pick(['number', 'vec2', 'vec3', 'vec4']), 0);
        if (node.type === 'math/compare') node.addOutput(pick(['A>B', 'A<B', 'A<=B', 'A>=B']), 'boolean');
        if (node.type === 'math/trigonometry' && random() < 0.5) { node.addOutput('cos', 'number'); node.addInput('amplitude', 'number'); }
        if (node.type === 'math/lerp' && random() < 0.5) node.addInput('f', 'number');
        if ('on_invalid' in (node.properties ?? {})) {
            if (random() < 0.3) node.setProperty('on_invalid', pick(['recover', 'fallback', 'stop']));
            if (random() < 0.3) { node.addOutput('valid', 'boolean'); node.addOutput('error', 'string'); }
        }
        if (node.type === 'math/constant') node.setProperty('constant', pick(['pi', 'e', 'degree']));
        if (node.type === 'math/logarithm') node.setProperty('natural', random() < 0.5);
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
    options.wire?.(graph, random, pick);
    return sources;
}
export function randomGraph(seed, options = {}) {
    const graph = new LGraph(), original = Math.random;
    // connecting a Watch already runs its source: same random numbers and same time for both copies
    Math.random = seeded(seed);
    graph.setClock({ now: () => 0 });
    try { fill(graph, seeded(seed), 30, [], options); } finally { Math.random = original; graph.setClock(null); }
    return graph;
}

export const allNodes = (graph) => { const list = []; graph.visitNodes((node) => { list.push(node); }, { descend: 'instances' }); return list; };
// a node that throws is an equal result when both throw
export const attempt = (run) => { try { run(); return null; } catch (error) { return String(error.message ?? error); } };

/** deepStrictEqual, without its cost for the many values that are plainly the same */
export function same(actual, expected, where) { if (!Object.is(actual, expected)) assert.deepStrictEqual(actual, expected, where()); }

export function sameState(reference, compiled, label) {
    const expected = allNodes(reference), actual = allNodes(compiled);
    assert.equal(actual.length, expected.length);
    expected.forEach((node, index) => {
        const twin = actual[index], where = `${label} ${node.type} ${node.getPath?.() ?? node.id}`;
        (node.outputs ?? []).forEach((output, slot) => {
            same(twin.getOutputValue(slot), node.getOutputValue(slot), () => `${where} output ${slot}`);
            (output.links ?? []).forEach((id, at) => same(twin.graph.links[twin.outputs[slot].links[at]].data, node.graph.links[id].data, () => `${where} link ${id}`));
        });
        assert.deepStrictEqual({ ...twin.properties, slot_id: 0, subgraph_id: 0 }, { ...node.properties, slot_id: 0, subgraph_id: 0 }, `${where} properties`);
        if (node.type === 'basic/watch') assert.deepStrictEqual(twin.value, node.value, `${where} shown value`);
    });
}
