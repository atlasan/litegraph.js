import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { listCases, RUNNER_SCENARIOS, runSuite, SCENARIOS } from '../bench/core/suite.mjs';
import { loadLibrary } from '../bench/core/library.mjs';
import { renderHtml } from '../bench/core/html.mjs';
import { budgetVerdicts, curves, duration, formatReport, merge, mismatches, ratio, slower } from '../bench/core/report.mjs';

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
    const results = await runSuite(lib, { filter: 'engine/turn@100,engine/pull-lattice@4,events,subgraphs,families,editor/search,model/create,model/set,compiled,jobs', samples: 3, maxMs: 5 });
    assert.ok(results.length > 8);
    for (const { key, error, ns } of results) assert.ok(!error && ns > 0, `${key}: ${error}`);
    // every version of a job computes what its plain code computes
    assert.deepEqual(mismatches({ columns: [merge({ label: 'node:src', variant: 'now', runs: [{ results }] })] }), []);
    assert.equal(results.find(({ key }) => key === 'jobs/sensor-compiled@8').counters.compiled, 41);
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
    // one slow round is not a slow case: the middle round must be slower too
    const rounds = (base, list) => merge({ label: 'node:src', variant: base ? 'ref' : 'now', base, runs: list.map((ns) => ({ results: [{ key: 'a@1', ns }] })) });
    assert.equal(slower({ columns: [rounds(true, [100, 210, 220]), rounds(false, [150, 200, 230])] }, 1.3).length, 0);
    assert.equal(slower({ columns: [rounds(true, [100, 110, 120]), rounds(false, [150, 160, 230])] }, 1.3).length, 1);
    const bytes = (value) => ({ columns: [{ cases: { 'a@1': { key: 'a@1', bytes: value } } }] });
    assert.equal(budgetVerdicts(bytes(1500), { bytes: { 'a@1': 1000 } }).length, 0);
    assert.equal(budgetVerdicts(bytes(1700), { bytes: { 'a@1': 1000 } }).length, 1);
});

test('a job is reported as times its plain code, and another result than the plain code is a problem', () => {
    const results = [{ key: 'jobs/a-plain@1', unit: 'job', ns: 200, check: '1' }, { key: 'jobs/a-graph@1', unit: 'job', ns: 9000, check: '1', plain: 'jobs/a-plain@1' }];
    const report = (list) => ({ date: '2026-01-01T00:00', commit: 'abc1234', node: 'v22', cpu: 'cpu', cpus: 8, load: 1, rounds: 1, columns: [merge({ label: 'node:src', variant: 'now', runs: [{ results: list }] })] });
    const cases = results.map(({ key }) => ({ key, scenario: { unit: 'job' } }));
    assert.match(formatReport(report(results), cases), /times plain[^]*jobs\/a-graph@1[^\n]*9\.00 µs[^\n]*45x/);
    assert.match(renderHtml(report(results)), /Times plain[^]*45×/);
    assert.ok(!formatReport(report(results.slice(0, 1)), cases).includes('times plain'));
    assert.deepEqual(mismatches(report(results)), []);
    assert.match(mismatches(report([results[0], { ...results[1], check: '2' }])).join(), /jobs\/a-graph@1: another result than jobs\/a-plain@1/);
    assert.deepEqual([1.04, 64.6, 1234].map(ratio), ['1.0x', '65x', '1200x']);
});

test('sizes of one scenario become a curve, which says how the time grows', async () => {
    assert.ok(!listCases().some(({ key }) => key.startsWith('growth/')), 'only on request');
    assert.ok(!listCases({ bytes: true, filter: 'growth' }).length);
    const entry = (line, size, ns, like) => ({ key: `growth/${line}@${size}`, unit: 'node', ns, check: `${size}`, curve: { group: 'Rows', line, size }, ...(like ? { like: `growth/${like}@${size}` } : {}) });
    const sizes = [10, 100, 1000, 10000];
    // time per node: the same at every size, and growing with the size after a fixed cost
    const results = [...sizes.map((size) => entry('flat', size, 50)), ...sizes.map((size) => entry('square', size, size, 'flat'))];
    const report = { date: '2026-01-01T00:00', commit: 'abc1234', node: 'v22', cpu: 'cpu', cpus: 8, load: 1, rounds: 1, columns: [merge({ label: 'node:src', variant: 'now', runs: [{ results }] })] };
    const [{ group, lines }] = curves(report.columns[0]);
    assert.deepEqual([group, ...lines.map(({ line, doubling }) => `${line} ${doubling.toFixed(2)}`)], ['Rows', 'flat 2.00', 'square 4.00']);
    assert.match(formatReport(report, []), /square \|.*4\.0x, steep/);
    assert.match(renderHtml(report), /square, 1000 nodes: 1\.00 µs per node/);
    assert.deepEqual([999.4, 999.7, 999800].map(duration), ['999 ns', '1.00 µs', '1.00 ms']);
    assert.deepEqual(mismatches(report), []);
    results.at(-1).check = 'other';
    assert.match(mismatches({ columns: [merge({ label: 'node:src', runs: [{ results }] })] })[0], /square@10000: another result than growth\/flat@10000/);
});

test('every version of a growing graph computes the same, and the compiled ones compile', async () => {
    for (const level of ['log', 'info', 'debug', 'warn']) console[level] = () => {};
    const results = await runSuite(await loadLibrary(root, 'src'), { filter: '/^growth\\/.*@100$/', samples: 1, maxMs: 1, warmMs: 1 });
    assert.equal(results.length, 41);
    for (const { key, error, ns } of results) assert.ok(!error && ns > 0, `${key}: ${error}`);
    assert.deepEqual(mismatches({ columns: [merge({ label: 'node:src', variant: 'now', runs: [{ results }] })] }), []);
    const compiled = (id) => results.find(({ key }) => key === `growth/${id}@100`).counters;
    assert.deepEqual(compiled('deep-all-request-compiled'), { nodes: 100, compiled: 100 });
    assert.deepEqual(compiled('deep-all-request-reader'), { nodes: 100, compiled: 99 }); // all but the reader
});

test('the HTML report shows the change and the trend, and escapes what it prints', () => {
    const run = (date, ns, extra = {}) => ({ date, commit: 'abc1234', ref: 'v1', node: 'v22', cpu: 'cpu', cpus: 8, load: 1, rounds: 2, columns: [
        merge({ label: 'node:src', variant: 'v1', base: true, runs: [{ results: [{ key: 'a/b@1', unit: 'node', ns: 400 }] }] }),
        merge({ label: 'node:src', variant: 'now', base: false, runs: [{ results: [{ key: 'a/b@1', unit: 'node', ns }, { key: 'a/c@1', error: '<script>' }] }] }),
    ], ...extra });
    const past = [run('2026-01-01T00:00', 300), run('2026-01-02T00:00', 250), run('2026-01-03T00:00', 200), run('2026-01-03T00:00', 9, { cpu: 'another' })];
    const page = renderHtml(past[2], past);
    assert.match(page, /2\.00×/);
    assert.match(page, /3 runs, from 300 ns to 200 ns/);
    assert.ok(!page.includes('<script>'));
});
