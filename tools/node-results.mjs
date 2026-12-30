// What a node type gives on fixed inputs, as JSON that can be stored and compared.
//
// This module imports nothing, so a browser can run the same code: node-inventory.mjs compares the
// results with those captured before the node baseline work, and execution-parity/check.mjs those of
// Node.js with those of a browser.

// ---- values ---------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** JSON that keeps what plain JSON loses: undefined, NaN, infinities, -0, typed arrays, functions.
 *  Generated ids become a marker, so two captures of the same build are equal. */
export function encodeValue(value, depth = 0) {
    if (value === undefined) return { $: 'undefined' };
    if (typeof value === 'number') {
        if (Number.isFinite(value) && !Object.is(value, -0)) return value;
        return { $: Object.is(value, -0) ? '-0' : String(value) };
    }
    if (typeof value === 'string' && UUID.test(value)) return { $: 'uuid' };
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value !== 'object') return { $: typeof value };
    if (depth > 4) return { $: 'deep' };
    if (ArrayBuffer.isView(value)) return { $: value.constructor.name, values: Array.from(value, (v) => encodeValue(v, depth + 1)) };
    if (Array.isArray(value)) return value.map((v) => encodeValue(v, depth + 1));
    const proto = Object.getPrototypeOf(value);
    if (proto !== null && proto !== Object.prototype) return { $: proto.constructor?.name || 'object' };
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, encodeValue(v, depth + 1)]));
}

// ---- results --------------------------------------------------------------------------------

const VEC = [[1, 2, 3, 4], [0, 0, 0, 0], [-1, 0.5, 2, 1], [0, 1, 0, 0]];
const SAMPLES = {
    number: [6, 7, 0, -2.5],
    string: ['a,b,,c', ',', '', 'Ünï 3.14159'],
    boolean: [true, false, true, true],
    array: [[3, 1, 2], [], ['x', null, 0], [[1, 2], [3, 4]]],
    object: [{ a: 1, b: { c: 2 } }, {}, { a: null }, { b: 0 }],
    vec2: VEC.map((v) => v.slice(0, 2)),
    vec3: VEC.map((v) => v.slice(0, 3)),
    vec4: VEC,
    quat: [[0, 0, 0, 1], [0, 1, 0, 0], [0.5, 0.5, 0.5, 0.5], [0, 0, 1, 0]],
    any: [5, 'text', null, [1, 2]],
    json: ['{"a":1}', '[1,2]', 'not json', '0'],
};

function samplesFor({ name, type }) {
    if (name === 'json') return SAMPLES.json;
    const first = typeof type === 'string' ? type.toLowerCase().split(/[,|]/)[0] : 'any';
    return SAMPLES[first] ?? (first === 'mat4' ? null : SAMPLES.any);
}

// Not declared pure, but their results also follow from inputs and settings alone.
const ALSO_CAPTURED = new Set(['basic/array_append', 'basic/jsonparse', 'basic/length', 'basic/object', 'basic/set_array',
    'objects/get_property', 'objects/merge_objects', 'objects/object_keys', 'objects/set_property']);

// Types whose new nodes differ on purpose, as an older graph saved them: their results are captured
// as that graph loads, which is what must not change.
const SAVED_BEFORE = {
    'basic/jsonparse': { properties: {} }, // no on_invalid
    'math/clamp': { properties: { min: 0, max: 1 }, inputs: [{ name: 'in', type: 'number', link: null }] }, // no inputs for the limits
    // no inputs for the settings that now have a control
    'math/lerp': { properties: { f: 0.5 }, inputs: [{ name: 'A', type: 'number', link: null }, { name: 'B', type: 'number', link: null }] },
    'math/range': { properties: {}, inputs: [{ name: 'in', type: 'number', link: null }] },
    'math/scale': { properties: { factor: 1 }, inputs: [{ name: 'in', type: 'number', link: null }] },
    'string/toFixed': { properties: { precision: 0 }, inputs: [{ name: 'a', type: 'number', link: null }] },
};

/** Types whose result depends only on their inputs and settings, so it can be frozen. */
export function isResultCaptured(LiteGraph, type) {
    if (ALSO_CAPTURED.has(type)) return true;
    const def = LiteGraph.getNodeDefinition(type);
    return !!def?.execution?.pure && !def.execution.volatile && def.capabilities.length === 0;
}

/** Every saved choice of a type's list properties (operators, modes), as {property: [values]}. */
export function choicesOf(node) {
    const choices = {};
    for (const key of Object.keys(node.properties ?? {})) {
        const values = node.getPropertyInfo(key)?.values;
        const list = Array.isArray(values) ? values : values && typeof values === 'object' ? Object.values(values) : [];
        if (list.length > 1) choices[key] = list;
    }
    return choices;
}

/** Runs `run` with a repeatable Math.random (math/noise fills a table from it once per session). */
export function withSeededRandom(run) {
    const random = Math.random;
    let state = 1;
    Math.random = () => (state = (state * 48271) % 2147483647) / 2147483647;
    try { return run(); } finally { Math.random = random; }
}

/**
 * Runs one type on fixed inputs: disconnected, then four wired cases, firing its actions after each
 * step. Each wired case runs again with its wires carrying nothing (malformed text on a JSON wire),
 * which records whether the type keeps or clears its last result.
 */
export function captureResults({ LiteGraph, LGraph }, type, properties = {}) {
    const cases = [];
    const create = () => {
        const node = LiteGraph.createNode(type);
        new LGraph().add(node);
        if (SAVED_BEFORE[type]) node.configure(structuredClone(SAVED_BEFORE[type]));
        for (const [key, value] of Object.entries(properties)) node.setProperty(key, value);
        return node;
    };
    const outputs = (node) => (node.outputs ?? []).map((slot) => encodeValue(slot._data));
    const run = (node) => {
        try {
            node.onExecute?.();
            for (const slot of node.inputs ?? []) if (slot.type === LiteGraph.ACTION) node.onAction?.(slot.name);
            return outputs(node);
        } catch (error) { return { error: error.name }; }
    };
    cases.push({ inputs: null, outputs: run(create()) });
    for (let index = 0; index < 4; index++) {
        const node = create();
        const graph = node.graph;
        const sources = [];
        const inputs = (node.inputs ?? []).map((slot, position) => {
            const samples = slot.type === LiteGraph.ACTION ? null : samplesFor(slot);
            if (!samples) return { $: 'open' };
            const source = LiteGraph.createNode('basic/data');
            graph.add(source);
            source.outputs[0].type = slot.type;
            if (!source.connect(0, node, position)) return { $: 'open' };
            const value = structuredClone(samples[(index + position) % samples.length]);
            source.setOutputData(0, value);
            sources.push([source, slot.name === 'json' ? '{' : undefined]);
            return encodeValue(value);
        });
        if (!sources.length) break;
        const result = run(node);
        for (const [source, empty] of sources) source.setOutputData(0, empty);
        cases.push({ inputs, outputs: result, emptied: run(node) });
    }
    return cases;
}

/** The results of every type that can be frozen, with each saved choice: {type: {results, choices}}. */
export function captureAllResults(catalog) {
    const { LiteGraph } = catalog;
    const all = {};
    for (const type of Object.keys(LiteGraph.registered_node_types).sort()) {
        if (!isResultCaptured(LiteGraph, type)) continue;
        withSeededRandom(() => {
            const entry = all[type] = { results: captureResults(catalog, type) };
            for (const [key, values] of Object.entries(choicesOf(LiteGraph.createNode(type)))) {
                for (const value of values) ((entry.choices ??= {})[key] ??= []).push([encodeValue(value), captureResults(catalog, type, { [key]: value })]);
            }
        });
    }
    return all;
}

/** The outputs of every worked example with values, of the types that need nothing from the host: {type: [outputs]}. */
export function captureExamples({ LiteGraph, LGraph }) {
    const all = {};
    for (const type of Object.keys(LiteGraph.registered_node_types).sort()) {
        const def = LiteGraph.getNodeDefinition(type);
        if (def.capabilities.length) continue;
        for (const example of def.examples) {
            if (typeof example === 'string') continue;
            const node = LiteGraph.createNode(type);
            const graph = new LGraph();
            graph.add(node);
            for (const [name, value] of Object.entries(example.properties ?? {})) node.setProperty(name, value);
            for (const [name, value] of Object.entries(example.inputs ?? {})) {
                const source = LiteGraph.createNode('basic/data');
                graph.add(source);
                source.outputs[0].type = node.inputs[node.findInputSlot(name)].type;
                source.connect(0, node, node.findInputSlot(name));
                source.setOutputData(0, structuredClone(value));
            }
            node.doExecute();
            (all[type] ??= []).push(node.outputs.map((slot) => encodeValue(slot._data)));
        }
    }
    return all;
}

/**
 * Differences between the same capture on two hosts. JavaScript leaves the last digits of functions
 * such as sin and pow to the engine, so numbers may differ by a few parts in 10^14.
 */
export function compareHosts(a, b, at = '') {
    if (Object.is(a, b)) return [];
    if (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-14 * Math.max(1, Math.abs(a), Math.abs(b))) return [];
    if (a && b && typeof a === 'object' && typeof b === 'object') {
        return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((key) => compareHosts(a[key], b[key], at ? `${at}.${key}` : key));
    }
    return [`${at}: ${JSON.stringify(a)} and ${JSON.stringify(b)}`];
}
