#!/usr/bin/env node
// Node inventory: who owns each registered type, and what saved graphs rely on.
//
//   node tools/node-inventory.mjs                 checks the built bundle against both records
//   node tools/node-inventory.mjs --capture <file> writes a behaviour capture of the current build
//
// Two records, reconciled by tools/tests/node-inventory.test.mjs:
//   tools/node-inventory.json                 the disposition of every type, by pack with exceptions
//   tools/fixtures/node-baseline.json         slots, defaults and results captured before the node
//                                             baseline work. Existing types must keep them; replace
//                                             it only after an explicit compatibility review.
//
// Both read the full Node.js bundle, so run `bun run build` (or `npm run build`) first.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createForReference, loadCatalog } from './node-reference.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const INVENTORY_FILE = path.join(ROOT, 'tools/node-inventory.json');
export const BASELINE_FILE = path.join(ROOT, 'tools/fixtures/node-baseline.json');

export const TIERS = ['essential', 'extended', 'specialist', 'demo', 'development', 'compatibility'];
export const DISPOSITIONS = ['keep', 'improve', 'move', 'derive', 'deprecate'];
// How far the runtime behaviour is checked: by tests that run the real thing, by tests that use
// stand-ins for a device or service (its note says what is not checked), or not at all.
export const EVIDENCE = ['tested', 'controlled', 'source-only'];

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

// ---- contracts ------------------------------------------------------------------------------

/** What a saved document depends on: slot order, names and types, property defaults, widget order, mode. */
export async function captureContract(LiteGraph, type) {
    const node = await createForReference(LiteGraph, type);
    if (!node) return null;
    const slots = (list) => (list ?? []).map((slot) => [slot.name ?? '', encodeValue(slot.type)]);
    const properties = {};
    for (const [key, value] of Object.entries(node.properties ?? {})) properties[key] = encodeValue(value);
    return {
        inputs: slots(node.inputs),
        outputs: slots(node.outputs),
        properties,
        widgets: (node.widgets ?? []).map((widget) => [widget.name, widget.type]),
        mode: node.mode,
    };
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

// Defaults of new nodes changed after a compatibility review. A saved node keeps the value it has.
const REVIEWED_DEFAULTS = {
    'basic/const': { min: -Number.MAX_SAFE_INTEGER }, // signed by default, 2026-12-23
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
function withSeededRandom(run) {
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

export async function captureBaseline(catalog) {
    const { LiteGraph } = catalog;
    const types = {};
    for (const type of Object.keys(LiteGraph.registered_node_types).sort()) {
        types[type] = await captureContract(LiteGraph, type);
        if (!types[type] || !isResultCaptured(LiteGraph, type)) continue;
        withSeededRandom(() => {
            types[type].results = captureResults(catalog, type);
            for (const [key, values] of Object.entries(choicesOf(LiteGraph.createNode(type)))) {
                for (const value of values) ((types[type].choices ??= {})[key] ??= []).push([encodeValue(value), captureResults(catalog, type, { [key]: value })]);
            }
        });
    }
    return types;
}

/**
 * Differences that would change a saved graph. New trailing slots, properties and widgets are
 * additions and pass; a removed, renamed, retyped or reordered one does not.
 */
export function compareBaseline(before, after) {
    const problems = [];
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const compareCases = (label, old, now) => old?.forEach((entry, index) => {
        for (const key of ['outputs', 'emptied']) {
            const was = entry[key];
            // an appended output does not change the results of the earlier ones
            const is = Array.isArray(was) && Array.isArray(now?.[index]?.[key]) ? now[index][key].slice(0, was.length) : now?.[index]?.[key];
            if (!same(was, is)) problems.push(`${label}: case ${index} ${key} was ${JSON.stringify(was)}, is ${JSON.stringify(is)}`);
        }
    });
    for (const [type, old] of Object.entries(before)) {
        const now = after[type];
        if (!now) { problems.push(`${type}: no longer registered or created`); continue; }
        for (const list of ['inputs', 'outputs', 'widgets']) {
            old[list].forEach((entry, index) => {
                if (!same(entry, now[list][index])) problems.push(`${type}: ${list}[${index}] was ${JSON.stringify(entry)}, is ${JSON.stringify(now[list][index])}`);
            });
        }
        for (const [key, value] of Object.entries(old.properties)) {
            if (!same(value, now.properties[key]) && !(key in (REVIEWED_DEFAULTS[type] ?? {}) && same(REVIEWED_DEFAULTS[type][key], now.properties[key]))) problems.push(`${type}: default ${key} was ${JSON.stringify(value)}, is ${JSON.stringify(now.properties[key])}`);
        }
        if (old.mode !== now.mode) problems.push(`${type}: mode was ${old.mode}, is ${now.mode}`);
        compareCases(type, old.results, now.results);
        for (const [key, choices] of Object.entries(old.choices ?? {})) {
            for (const [value, cases] of choices) {
                const current = now.choices?.[key]?.find((choice) => same(choice[0], value));
                if (current) compareCases(`${type} ${key}=${JSON.stringify(value)}`, cases, current[1]);
                else problems.push(`${type}: ${key} no longer offers ${JSON.stringify(value)}`);
            }
        }
    }
    return problems;
}

// ---- registrations in the sources -----------------------------------------------------------

/** Literal registrations in a source text, without commented-out ones. Names made in a loop (`math/${type}`) are found in the bundle only. */
export function scanRegistrations(text) {
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    return [...code.matchAll(/(?:registerNodeType|defineNodeType|defineDataNode)\(\s*["'`]([^"'`]+)["'`]\s*[,)]/g)].map((match) => match[1]).filter((type) => !type.includes('${'));
}

/** Every literal registration under src/ and apps/editor, as {type: [files]}. */
export function sourceRegistrations() {
    const found = {};
    const visit = (dir) => {
        for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
            const file = `${dir}/${entry.name}`;
            if (entry.isDirectory()) { if (entry.name !== 'node_modules') visit(file); continue; }
            if (!/\.(js|mjs|html)$/.test(entry.name)) continue;
            for (const type of scanRegistrations(fs.readFileSync(path.join(ROOT, file), 'utf8'))) {
                const files = (found[type] ??= []);
                if (!files.includes(file)) files.push(file);
            }
        }
    };
    visit('src');
    visit('apps/editor');
    return found;
}

// ---- dispositions ---------------------------------------------------------------------------

export const readInventory = () => JSON.parse(fs.readFileSync(INVENTORY_FILE, 'utf8'));
export const readBaseline = () => JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'));

/** The review record of one type: its pack's entry with the type's own exceptions on top. */
export function dispositionOf(inventory, type, pack) {
    const base = inventory.packs[pack] ?? inventory.unbundled[type];
    if (!base) return null;
    const { note: _note, ...defaults } = base;
    return { ...defaults, ...(base.note && inventory.unbundled[type] ? { note: base.note } : {}), ...inventory.types[type] };
}

/** Problems between the inventory, the bundle and the sources; empty when every type is accounted for. */
export function reconcile(inventory, LiteGraph, sources = sourceRegistrations()) {
    const problems = [];
    const registered = Object.keys(LiteGraph.registered_node_types);
    for (const type of registered) {
        const pack = LiteGraph.getNodeDefinition(type).pack?.id;
        const entry = dispositionOf(inventory, type, pack);
        if (!entry) { problems.push(`${type}: pack ${pack} has no inventory entry`); continue; }
        if (!TIERS.includes(entry.tier)) problems.push(`${type}: unknown tier ${entry.tier}`);
        if (!DISPOSITIONS.includes(entry.disposition)) problems.push(`${type}: unknown disposition ${entry.disposition}`);
        if (inventory.unbundled[type]) problems.push(`${type}: listed as unbundled but the bundle registers it`);
    }
    for (const type of Object.keys(inventory.types)) {
        if (!registered.includes(type) && !inventory.unbundled[type]) problems.push(`${type}: exception for a type that is not registered`);
    }
    for (const [id, entry] of Object.entries(inventory.packs)) {
        if (!LiteGraph.packs.get(id)) problems.push(`${id}: inventory pack is not in the bundle`);
        if (!TIERS.includes(entry.tier)) problems.push(`${id}: unknown tier ${entry.tier}`);
        if (entry.tier !== 'essential' && !EVIDENCE.includes(entry.evidence)) problems.push(`${id}: say how its behaviour is checked (${EVIDENCE.join(', ')})`);
    }
    for (const [type, files] of Object.entries(sources)) {
        if (!registered.includes(type) && !inventory.unbundled[type]) problems.push(`${type}: registered in ${files.join(', ')} but in no bundle and not in the inventory`);
    }
    for (const [type, entry] of Object.entries(inventory.unbundled)) {
        if (!sources[type]) problems.push(`${type}: unbundled entry without a source registration`);
        else if (!sources[type].includes(entry.source)) problems.push(`${type}: source is ${sources[type].join(', ')}, not ${entry.source}`);
        if (!EVIDENCE.includes(entry.evidence)) problems.push(`${type}: say how its behaviour is checked (${EVIDENCE.join(', ')})`);
        if (!entry.note) problems.push(`${type}: an unbundled type needs a note that explains it`);
    }
    return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    for (const level of ['log', 'info', 'debug', 'warn', 'error']) console[level] = () => {};
    const catalog = await loadCatalog();
    const current = await captureBaseline(catalog);
    const at = process.argv.indexOf('--capture');
    let problems = [];
    if (at > 0) {
        const lines = Object.entries(current).map(([type, entry]) => `${JSON.stringify(type)}: ${JSON.stringify(entry)}`);
        fs.writeFileSync(path.resolve(process.argv[at + 1]), `{\n${lines.join(',\n')}\n}\n`);
    } else {
        problems = [...reconcile(readInventory(), catalog.LiteGraph), ...compareBaseline(readBaseline(), current)];
    }
    const results = Object.values(current).filter((entry) => entry?.results).length;
    process.stdout.write(`${problems.map((problem) => `  ${problem}\n`).join('')}node inventory: ${Object.keys(current).length} types, ${results} with captured results, ${problems.length} problems\n`);
    process.exit(problems.length ? 1 : 0);
}
