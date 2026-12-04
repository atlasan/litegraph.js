// Golden ranking cases for node search (agents/plans/2026-12-04-node-search.md, step 1).
//
// Shared by test/node-search-golden.test.js and tools/bench-search.mjs. The cases are in
// test/fixtures/node-search-golden.json; `runCase` is the one place that turns a case into a search
// call, so later steps (connection context, providers) change it here only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const GOLDEN_PATH = path.join(ROOT, 'test/fixtures/node-search-golden.json');

/** @returns {{modules: string[], cases: object[]}} */
export function loadGolden() {
    return JSON.parse(fs.readFileSync(GOLDEN_PATH, 'utf8'));
}

/**
 * Imports the built-in node modules the cases search over (from src/, so no build is needed).
 * @returns {Promise<string[]>} the registered types after loading
 */
export async function loadCatalog(LiteGraph, modules = loadGolden().modules) {
    for (const name of modules) await import(pathToFileURL(path.join(ROOT, `src/nodes/${name}.js`)).href);
    return Object.keys(LiteGraph.registered_node_types);
}

/** The slot type a context names: `event` is LiteGraph.EVENT. */
function contextType(LiteGraph, type) {
    return type === 'event' ? String(LiteGraph.EVENT) : type;
}

/**
 * Runs one case. Today a connection context becomes an `i:` / `o:` filter, which is what the
 * search box's slot-type filter does (step 5 replaces this with ranked compatibility).
 * @returns {string[]} the result types, best first
 */
export function runCase(LiteGraph, testCase, types) {
    let query = testCase.query ?? '';
    const context = testCase.context;
    if (context) {
        const prefix = context.from === 'output' ? 'i' : 'o';
        query = `${query} ${prefix}:${contextType(LiteGraph, context.type)}`.trim();
    }
    return LiteGraph.nodeSearch.search(query, { types }).map((result) => result.type);
}

/**
 * Checks a case's expectation against its results.
 * @returns {{ok: boolean, why: string}}
 */
export function evaluate(testCase, results) {
    const rank = (type) => results.indexOf(type);
    const shown = (n) => results.slice(0, n).join(', ') || '(no results)';
    if (testCase.first) {
        const ok = results[0] === testCase.first;
        return { ok, why: ok ? '' : `wanted ${testCase.first} first (rank ${rank(testCase.first)}), got ${shown(3)}` };
    }
    if (testCase.top) {
        const within = testCase.within ?? testCase.top.length;
        const missing = testCase.top.filter((type) => { const at = rank(type); return at < 0 || at >= within; });
        return { ok: !missing.length, why: missing.length ? `${missing.join(', ')} not in top ${within}; got ${shown(within)}` : '' };
    }
    if (testCase.order) {
        const ranks = testCase.order.map(rank);
        const ok = ranks.every((at) => at >= 0) && ranks.every((at, i) => i === 0 || ranks[i - 1] < at);
        return { ok, why: ok ? '' : `wanted order ${testCase.order.join(' < ')}, ranks ${ranks.join(', ')} (-1 = missing)` };
    }
    if (testCase.absent) {
        const within = testCase.within ?? results.length;
        const at = rank(testCase.absent);
        const ok = at < 0 || at >= within;
        return { ok, why: ok ? '' : `${testCase.absent} at rank ${at}, wanted none in top ${within}` };
    }
    throw new Error(`case ${testCase.id}: no expectation`);
}
