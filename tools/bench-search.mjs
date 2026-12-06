#!/usr/bin/env node
// Node search benchmark and golden table (agents/plans/2026-12-04-node-search.md, step 1).
//
//   node tools/bench-search.mjs                 benchmark: built-in catalog + synthetic types
//   node tools/bench-search.mjs --golden        golden ranking table (test/fixtures/node-search-golden.json)
//   node tools/bench-search.mjs --types 5000    number of synthetic types (default 1000)
//   node tools/bench-search.mjs --json          machine-readable output
//
// "Per keystroke" = one LiteGraph.nodeSearch.search() call for each prefix of a typed query
// ("c", "cl", "cla", ...), which is what the search box does after its debounce. The first pass is
// reported apart (cold: definitions without slots are probed once). The canvas's own result loop in
// showSearchBox needs a DOM and is not measured here. Runs on Node 22 or Bun from src/, no build.
import { performance } from 'node:perf_hooks';
import { LiteGraph } from '../src/litegraph.js';
import { loadGolden, loadCatalog, runCase, evaluate } from './search-golden.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : fallback; };

const quiet = (fn) => { const { log, warn, info } = console; console.log = console.warn = console.info = () => {}; try { return fn(); } finally { Object.assign(console, { log, warn, info }); } };

const golden = loadGolden();
const catalog = await quiet(() => loadCatalog(LiteGraph, golden.modules));
LiteGraph.initialize();

if (flag('--golden')) {
    const rows = golden.cases.map((testCase) => {
        const verdict = evaluate(testCase, runCase(LiteGraph, testCase, catalog));
        return { id: testCase.id, status: testCase.status, step: testCase.step ?? null, ok: verdict.ok, why: verdict.why };
    });
    if (flag('--json')) {
        console.log(JSON.stringify(rows, null, 2));
    } else {
        for (const row of rows) {
            const mark = row.ok ? 'ok  ' : 'FAIL';
            const note = row.status === 'target' ? ` [target, step ${row.step}]` : '';
            console.log(`${mark} ${row.id}${note}${row.why ? `\n       ${row.why}` : ''}`);
        }
        const pass = rows.filter((r) => r.ok).length;
        const unexpected = rows.filter((r) => r.ok !== (r.status === 'pass'));
        console.log(`\n${pass}/${rows.length} cases pass; ${unexpected.length} differ from their status${unexpected.length ? `: ${unexpected.map((r) => r.id).join(', ')}` : ''}`);
    }
    process.exit(0);
}

// ---- synthetic catalog --------------------------------------------------------------------------

const WORDS = ['add', 'blend', 'clamp', 'color', 'convert', 'curve', 'delay', 'filter', 'gain', 'grid', 'image', 'join', 'lerp', 'load',
    'mask', 'matrix', 'merge', 'noise', 'normal', 'offset', 'parse', 'pick', 'random', 'remap', 'rotate', 'sample', 'scale', 'select',
    'shader', 'split', 'string', 'switch', 'text', 'texture', 'timer', 'transform', 'trigger', 'value', 'vector', 'wave'];
const CATEGORIES = ['synth/math', 'synth/math/vector', 'synth/image', 'synth/image/filters', 'synth/text', 'synth/logic', 'synth/events', 'synth/io'];
const SLOT_TYPES = ['number', 'string', 'boolean', 'vec3', 'image', 'array', 'object', '*'];

/** deterministic pseudo-random numbers, so runs are comparable */
function rng(seed) {
    let state = seed >>> 0;
    return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32; };
}

function registerSynthetic(count) {
    const random = rng(42);
    const pick = (list) => list[Math.floor(random() * list.length)];
    const slots = (n) => Array.from({ length: n }, (_, i) => ({ name: `s${i}`, type: pick(SLOT_TYPES) }));
    const types = [];
    for (let i = 0; i < count; i++) {
        const words = [pick(WORDS), pick(WORDS), ...(random() < 0.4 ? [pick(WORDS)] : [])];
        const category = pick(CATEGORIES);
        const type = `${category}/${words.join('_')}_${i}`;
        const def = {
            display_name: words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' '),
            description: `${pick(WORDS)} the ${pick(WORDS)} with a ${pick(WORDS)}`,
            search_aliases: random() < 0.3 ? [pick(WORDS)] : [],
            category,
        };
        const inputs = slots(1 + Math.floor(random() * 3));
        const outputs = slots(1 + Math.floor(random() * 2));
        // 80% declare their slots; the rest add them in the constructor (probed by i:/o: filters)
        const declared = random() < 0.8;
        if (declared) Object.assign(def, { inputs, outputs });
        class Synthetic {
            static def = def;
            constructor() {
                if (declared) return;
                for (const slot of inputs) this.addInput(slot.name, slot.type);
                for (const slot of outputs) this.addOutput(slot.name, slot.type);
            }
        }
        LiteGraph.registerNodeType(type, Synthetic);
        types.push(type);
    }
    return types;
}

// ---- measurement --------------------------------------------------------------------------------

const QUERIES = ['clamp', 'vector scale', 'rand', 'texture blend', 'i:number', 'o:string scale', 'c:synth/math add', 'trnsform', 'xyz'];

function keystrokes(query) {
    const out = [];
    for (let i = 1; i <= query.length; i++) {
        const text = query.slice(0, i);
        if (!text.endsWith(' ') && !text.endsWith(':')) out.push(text);
    }
    return out;
}

function percentile(sorted, p) {
    return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

function measure(label, types, context = null) {
    const time = (text) => { const start = performance.now(); const n = LiteGraph.nodeSearch.search(text, { types, context }).length; return { ms: performance.now() - start, n }; };
    const cold = QUERIES.map((q) => time(q).ms);
    const samples = [];
    const results = {};
    for (let round = 0; round < 5; round++) {
        for (const query of QUERIES) {
            for (const text of keystrokes(query)) {
                const { ms, n } = time(text);
                samples.push(ms);
                if (round === 0 && text === query) results[query] = n;
            }
        }
    }
    samples.sort((a, b) => a - b);
    return {
        label, types: types.length, keystrokes: samples.length,
        cold_first_query_ms: +cold[0].toFixed(2), cold_total_ms: +cold.reduce((a, b) => a + b, 0).toFixed(2),
        p50_ms: +percentile(samples, 0.5).toFixed(3), p95_ms: +percentile(samples, 0.95).toFixed(3), max_ms: +samples[samples.length - 1].toFixed(3),
        results,
    };
}

const synthetic = quiet(() => registerSynthetic(Number(option('--types', 1000))));
const reports = [
    measure('built-in catalog', catalog),
    measure(`synthetic ${synthetic.length}`, synthetic),
    measure('both', [...catalog, ...synthetic]),
    // typing while a link is dragged from a number output (step 5: slot grades per result)
    measure('both, from number', [...catalog, ...synthetic], { from: 'output', type: 'number' }),
];

if (flag('--json')) {
    console.log(JSON.stringify({ runtime: typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`, reports }, null, 2));
} else {
    console.log(`runtime: ${typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`}`);
    console.log('set               types  keystrokes  cold first  cold total   p50 ms   p95 ms   max ms');
    for (const r of reports) {
        console.log(`${r.label.padEnd(16)} ${String(r.types).padStart(6)} ${String(r.keystrokes).padStart(11)} ${String(r.cold_first_query_ms).padStart(11)} ${String(r.cold_total_ms).padStart(11)} ${String(r.p50_ms).padStart(8)} ${String(r.p95_ms).padStart(8)} ${String(r.max_ms).padStart(8)}`);
    }
    console.log(`\nresult counts (full query, synthetic set): ${Object.entries(reports[1].results).map(([q, n]) => `"${q}" ${n}`).join(', ')}`);
}
