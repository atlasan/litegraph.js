// The scenario catalog and the loop that runs it. Shared by every host.
//
// A scenario is `{id, title, sizes, quick?, needs?, unit, setup(ctx, size)}`; `setup` returns
// `{run, ops?, before?, check?, counters?, teardown?}`. `curve: {group, line}` draws its sizes as one
// line of a chart, `like` names the scenario whose result it must repeat, and `onRequest` leaves it out
// of a run without a filter. See tools/bench/README.md to add one.
import engine from '../scenarios/engine.mjs';
import events from '../scenarios/events.mjs';
import subgraphs from '../scenarios/subgraphs.mjs';
import model from '../scenarios/model.mjs';
import history from '../scenarios/history.mjs';
import compiled from '../scenarios/compiled.mjs';
import jobs from '../scenarios/jobs.mjs';
import families from '../scenarios/families.mjs';
import growth from '../scenarios/growth.mjs';
import editor from '../scenarios/editor.mjs';
import canvas from '../scenarios/canvas.mjs';
import runner from '../scenarios/runner.mjs';
import { registerProbePack } from '../packs/probe.mjs';
import { makeGraphs } from '../packs/graphs.mjs';
import { measure, measureBytes, measureFrames } from './measure.mjs';

export const SCENARIOS = [...engine, ...events, ...subgraphs, ...model, ...history, ...compiled, ...jobs, ...families, ...growth, ...editor, ...canvas];
/** driven from outside the library (hosts/runner.mjs), only by the runner targets */
export const RUNNER_SCENARIOS = runner;

const has = {
    canvas: (lib) => typeof document === 'object' && !!lib.LGraphCanvas,
    compile: (lib) => !!lib.compile?.compileGraph,
};

/** `engine`, `engine/pull`: a prefix; `canvas/pan@900`: one case; `/regular expression/` */
export function selects(filter, key) {
    if (!filter) return true;
    return filter.split(',').some((part) => (/^\/.*\/$/.test(part) ? new RegExp(part.slice(1, -1)).test(key) : (part.includes('@') ? key === part : key.startsWith(part))));
}

/** the cases of a run: one per scenario and size */
export function listCases({ filter, all = false, bytes = false } = {}, scenarios = SCENARIOS) {
    return scenarios.filter((scenario) => !(bytes && scenario.timeOnly) && !(scenario.onRequest && !filter && !all)).flatMap((scenario) => scenario.sizes
        .filter((size, index) => all || filter?.includes('@') || index < (scenario.quick ?? scenario.sizes.length))
        .map((size) => ({ key: `${scenario.id}@${size}`, scenario, size })))
        .filter(({ key }) => selects(filter, key));
}

/**
 * Runs one size of every curve for a moment, untimed. The JavaScript engine compiles for the calls it has
 * seen, so the first version measured was up to four times faster than the same one later; an application
 * mixes them. An error here shows again, with its case, when that case is timed.
 */
async function mix(lib, cases, { warmMs = 30 }) {
    const seen = new Set();
    for (const { scenario, size } of cases) {
        if (!scenario.curve || seen.has(scenario) || (scenario.needs ?? []).some((need) => !has[need](lib))) continue;
        seen.add(scenario);
        try {
            const { run, teardown } = await scenario.setup({ ...lib, graphs: makeGraphs(lib) }, size);
            for (const end = performance.now() + warmMs; performance.now() < end;) run();
            teardown?.();
        } catch { /* reported by the timed run */ }
    }
}

/**
 * Runs the selected cases on a loaded library.
 * @param {object} lib - loadLibrary()
 * @param {{filter?: string, all?: boolean, bytes?: boolean, memory?: Function, samples?: number, maxMs?: number, warmMs?: number, mount?: Element}} options
 * @returns {Promise<Array<{key, unit, ns?, medianNs?, spread?, bytes?, check?, counters?, skipped?, error?}>>}
 */
export async function runSuite(lib, options = {}) {
    registerProbePack(lib.LiteGraph);
    const results = [], cases = listCases(options);
    await mix(lib, cases, options);
    for (const { key, scenario, size } of cases) {
        if (!options.bytes) await new Promise((resolve) => setTimeout(resolve)); // a page that never pauses cannot be asked how far it is
        const missing = (scenario.needs ?? []).filter((need) => !has[need](lib));
        if (missing.length) { results.push({ key, skipped: `needs ${missing.join(', ')}` }); continue; }
        lib.LiteGraph.actionHistory_enabled = false;
        const ctx = { ...lib, graphs: makeGraphs(lib), mount: options.mount };
        let prepared = null;
        try {
            prepared = await scenario.setup(ctx, size);
            const { run, before, ops = 1 } = prepared;
            const result = { key, unit: scenario.unit, ...(scenario.base ? { plain: `${scenario.base}@${size}` } : {}), ...(scenario.like ? { like: `${scenario.like}@${size}` } : {}), ...(scenario.curve ? { curve: { ...scenario.curve, size } } : {}) };
            // the first run gives the value every target must agree on
            before?.();
            const first = run();
            if (prepared.check) result.check = String(prepared.check(first));
            if (options.bytes) result.bytes = Math.round(measureBytes(run, { ops, before, memory: options.memory }));
            else if (scenario.paced) Object.assign(result, await measureFrames(run, { before }));
            else Object.assign(result, measure(run, { ops, before, samples: options.samples, ...scenario.timing, ...(options.maxMs ? { maxMs: options.maxMs } : {}), ...(options.warmMs ? { warmMs: options.warmMs } : {}) }));
            if (prepared.counters) result.counters = prepared.counters();
            results.push(result);
        } catch (error) {
            results.push({ key, error: `${error?.message ?? error}` });
        } finally {
            prepared?.teardown?.();
        }
    }
    return results;
}
