import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { listCases, RUNNER_SCENARIOS, runSuite, SCENARIOS } from '../bench/core/suite.mjs';
import { loadLibrary } from '../bench/core/library.mjs';
import { budgetVerdicts, merge, mismatches, slower } from '../bench/core/report.mjs';

const root = pathToFileURL(path.join(import.meta.dirname, '../../')).href;

test('every benchmark scenario is declared completely and once', () => {
    const all = [...SCENARIOS, ...RUNNER_SCENARIOS];
    assert.equal(new Set(all.map(({ id }) => id)).size, all.length);
    for (const { id, title, unit, sizes } of all) assert.ok(/^[a-z]+\/[\w-]+$/.test(id) && title && unit && sizes.length, id);
    assert.deepEqual(listCases({ filter: 'engine/turn@1000' }).map(({ key }) => key), ['engine/turn@1000']);
});

test('the scenarios that need no page run, and every case gives a time', async () => {
    for (const level of ['log', 'info', 'debug', 'warn']) console[level] = () => {};
    const lib = await loadLibrary(root, 'src');
    const results = await runSuite(lib, { filter: 'engine/turn@100,engine/pull-lattice@4,events,subgraphs,model/create,model/set,compiled', samples: 3, maxMs: 5 });
    assert.ok(results.length > 8);
    for (const { key, error, ns } of results) assert.ok(!error && ns > 0, `${key}: ${error}`);
    const [skipped] = await runSuite(lib, { filter: 'canvas/pan' });
    assert.match(skipped.skipped, /canvas/);
});

test('the report finds different results, slower cases and allocation over budget', () => {
    const column = (base, ns, check) => merge({ label: 'node:src', variant: base ? 'ref' : 'now', base, runs: [{ results: [{ key: 'a@1', ns: ns * 2, check }] }, { results: [{ key: 'a@1', ns, check }] }] });
    const report = { columns: [column(true, 100, '1'), column(false, 200, '2')] };
    assert.equal(report.columns[0].cases['a@1'].ns, 100);
    assert.equal(mismatches(report).length, 1);
    assert.equal(slower(report, 1.3).length, 1);
    assert.equal(slower(report, 2.5).length, 0);
    const bytes = (value) => ({ columns: [{ cases: { 'a@1': { key: 'a@1', bytes: value } } }] });
    assert.equal(budgetVerdicts(bytes(1500), { bytes: { 'a@1': 1000 } }).length, 0);
    assert.equal(budgetVerdicts(bytes(1700), { bytes: { 'a@1': 1000 } }).length, 1);
});
