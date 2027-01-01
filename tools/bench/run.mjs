#!/usr/bin/env node
// The LiteGraph performance suite. See tools/bench/README.md.
//
//   node tools/bench/run.mjs [--targets node:src,bun:src,firefox:src,runner:node] [--filter engine,canvas/pan]
//                            [--ref <git ref>] [--rounds 2] [--all] [--json <file>] [--fail-over 1.3]
//   node tools/bench/run.mjs --bytes [--check | --update-budgets]
//   node tools/bench/run.mjs --profile engine/turn@1000 [--targets node:src]
//   node tools/bench/run.mjs --report [file.json] [--html <file>]    a page of the last run and the runs before it
//   node tools/bench/run.mjs --list | --serve [port]
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { listCases, RUNNER_SCENARIOS } from './core/suite.mjs';
import { BUILDS, loadLibrary } from './core/library.mjs';
import { makeGraphs } from './packs/graphs.mjs';
import { budgetVerdicts, formatReport, merge, mismatches, slower } from './core/report.mjs';
import { renderHtml } from './core/html.mjs';
import { extractRef } from './core/refs.mjs';
import { summarizeProfile } from './core/profile.mjs';
import { openFirefox, pageUrl, serve } from './hosts/browser.mjs';
import { buildCompiled } from './hosts/compiled.mjs';
import { runRunner } from './hosts/runner.mjs';
import { buildRunner, RUNNER_MODES } from '../native/runner-build.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = path.join(root, '.lg/bench');
const local = path.join(root, '.lg/local-build');
const budgetFile = fileURLToPath(new URL('budgets.json', import.meta.url));
const args = process.argv.slice(2);
const has = (name) => args.includes(name);
const option = (name, fallback) => { const at = args.indexOf(name); return at >= 0 && args[at + 1] && !args[at + 1].startsWith('--') ? args[at + 1] : fallback; };
const stop = (message, code = 2) => { console.error(message); process.exit(code); };

// ---- the runs kept in .lg/bench/runs, oldest first; the last KEEP_RUNS stay ----
const KEEP_RUNS = 60, runsDir = path.join(out, 'runs');
const pastRuns = () => (existsSync(runsDir) ? readdirSync(runsDir).filter((name) => name.endsWith('.json')).sort() : []);
if (has('--report')) {
    const file = path.resolve(option('--report', path.join(out, 'latest.json')));
    if (!existsSync(file)) stop(`no result at ${path.relative(process.cwd(), file)}; run the suite first`);
    const page = path.resolve(option('--html', path.join(out, 'report.html')));
    writeFileSync(page, renderHtml(JSON.parse(readFileSync(file, 'utf8')), pastRuns().map((name) => JSON.parse(readFileSync(path.join(runsDir, name), 'utf8')))));
    console.log(path.relative(process.cwd(), page));
    process.exit(0);
}

const filter = option('--filter') ?? option('--profile');
const suite = { filter, all: has('--all'), bytes: has('--bytes'), samples: Number(option('--samples', 60)) };
const runnerCases = listCases(suite, RUNNER_SCENARIOS);
const cases = [...listCases(suite), ...runnerCases];
if (has('--list')) {
    for (const { key, scenario } of [...listCases({ filter, all: true }), ...listCases({ filter, all: true }, RUNNER_SCENARIOS)]) console.log(`${key.padEnd(32)} per ${scenario.unit.padEnd(11)} ${scenario.title}`);
    process.exit(0);
}
if (!cases.length) stop(`no scenario matches "${filter}"; --list shows them`);
mkdirSync(out, { recursive: true });

const baseOf = (dir, build) => (build === 'src' ? dir : dir === root ? local : dir);
const run = (command, argv, env) => new Promise((resolve) => execFile(command, argv, { env: { ...process.env, ...env }, maxBuffer: 1 << 28, timeout: 240000 }, (error, stdout, stderr) => {
    const line = stdout.split('\n').findLast((text) => text.startsWith('@bench '));
    resolve(line ? JSON.parse(line.slice(7)) : { error: (stderr.trim() || error?.message || 'no result').slice(-600), results: [] });
}));
const worker = fileURLToPath(new URL('hosts/process.mjs', import.meta.url));
const environment = (dir, build) => ({ LG_BENCH_BASE: pathToFileURL(path.join(baseOf(dir, build), '/')).href, LG_BENCH_BUILD: build, LG_BENCH_OPTIONS: JSON.stringify(suite) });

/**
 * Allocations, each case in a process of its own: after other cases in the same process V8 has other
 * code optimized, and the same case gave between 293 and 519 bytes. Bytes do not depend on the load,
 * so some run at the same time.
 */
async function runBytes(dir, build) {
    const waiting = cases.filter(({ scenario }) => !scenario.needs?.includes('canvas')).map(({ key }) => key), answers = [];
    await Promise.all(Array.from({ length: Math.max(1, Math.min(4, os.cpus().length >> 1)) }, async () => {
        for (let key = waiting.shift(); key; key = waiting.shift()) {
            const answer = await run('node', ['--expose-gc', '--min-semi-space-size=128', '--max-semi-space-size=128', worker], { ...environment(dir, build), LG_BENCH_OPTIONS: JSON.stringify({ ...suite, filter: key }) });
            answers.push(answer.error ? { ...answer, results: [{ key, error: answer.error }] } : answer);
        }
    }));
    const results = new Map(answers.flatMap((answer) => answer.results).map((result) => [result.key, result]));
    return { ...answers[0], results: cases.flatMap(({ key }) => results.get(key) ?? []) };
}

if (has('--serve')) {
    // /lib/ is the working tree; /ref/ the commit given with --ref
    const site = await serve({ lib: root, build: local, ...(option('--ref') ? { ref: extractRef(root, option('--ref'), path.join(out, 'refs')).dir } : {}) }, Number(option('--serve', 0)));
    console.log(`Open in any browser; the result is shown on the page and in window.benchResult:\n${pageUrl(site.url, 'lib', 'src', suite)}`);
    await new Promise(() => {});
}

if (has('--profile')) {
    const dir = path.join(out, 'profile');
    mkdirSync(dir, { recursive: true });
    const name = `${filter.replace(/[^\w.-]+/g, '_')}.cpuprofile`;
    const answer = await run('node', ['--cpu-prof', '--cpu-prof-interval', '200', '--cpu-prof-dir', dir, '--cpu-prof-name', name, worker], { ...environment(root, option('--build', 'src')), LG_BENCH_OPTIONS: JSON.stringify({ ...suite, samples: 1e6, maxMs: 2500 }) });
    if (answer.error) stop(answer.error);
    console.log(summarizeProfile(readFileSync(path.join(dir, name), 'utf8')));
    console.log(`\nprofile: ${path.relative(root, path.join(dir, name))} (opens in Chrome DevTools)`);
    process.exit(0);
}

// ---- targets: <runtime>:<build> ------------------------------------------------------------------
// runner:node+compiled measures the runner with a setting switched on; `+rate60` is a step rate, and any
// other setting is written out: runner:node+RUNNER_COMPILED=math/
const RUNNER_FLAGS = { compiled: { RUNNER_COMPILED: '1' }, graph: { RUNNER_COMPILED: 'graph' }, cold: { RUNNER_SPARE_WORKERS: '0' }, spare: { RUNNER_SPARE_WORKERS: '1' }, auto: { RUNNER_STEP_RATE: 'auto' }, request: { RUNNER_ON_REQUEST: '1' }, skip: { RUNNER_SKIP_UNCHANGED: '1' } };
function runnerFlag(flag) {
    const rate = /^rate([\d.]+)$/.exec(flag), setting = /^(RUNNER_\w+)=(.*)$/.exec(flag);
    if (rate) return { RUNNER_STEP_RATE: rate[1] };
    if (setting) return { [setting[1]]: setting[2] };
    return RUNNER_FLAGS[flag] ?? stop(`unknown runner option "${flag}" (${Object.keys(RUNNER_FLAGS).join(', ')}, rate<number>, RUNNER_NAME=value)`);
}
const targets = option('--targets', suite.bytes ? 'node:src' : 'node:src,bun:src,firefox:src').split(',').map((text) => {
    const [runtime, build = runtime === 'bun-compiled' ? 'headless' : runtime === 'runner' ? 'node' : 'src'] = text.split(':');
    if (runtime === 'runner') { // the build here is the runtime of the server
        const [host, ...flags] = build.split('+');
        if (!['node', 'bun', ...Object.keys(RUNNER_MODES)].includes(host)) stop(`unknown runner runtime "${host}" (node, bun, ${Object.keys(RUNNER_MODES).join(', ')})`);
        return { runtime, build, host, env: Object.assign({}, ...flags.map(runnerFlag)) };
    }
    if (!['node', 'bun', 'bun-compiled', 'firefox'].includes(runtime)) stop(`unknown runtime "${runtime}" (node, bun, bun-compiled, firefox, runner)`);
    if (!BUILDS.includes(build)) stop(`unknown build "${build}" (${BUILDS.join(', ')})`);
    if (build !== 'src' && !existsSync(path.join(local, 'build'))) stop('No local build. Run `bun run build` first.');
    if (suite.bytes && runtime !== 'node') stop('--bytes needs the node runtime');
    return { runtime, build };
});
const ref = option('--ref');
const variants = [{ name: 'now', dir: root }];
if (ref) { const base = extractRef(root, ref, path.join(out, 'refs')); variants.unshift({ name: base.name, dir: base.dir, base: true }); }
const rounds = suite.bytes ? 1 : Math.max(1, Number(option('--rounds', 2)));
const load = os.loadavg()[0];

let firefox = null;
if (targets.some(({ runtime }) => runtime === 'firefox')) {
    firefox = await openFirefox(Object.fromEntries(variants.flatMap(({ dir }, index) => [[`v${index}`, dir], [`b${index}`, baseOf(dir, 'bundle')]])));
    if (firefox.error) { console.error(`firefox skipped: ${firefox.error}`); firefox = null; }
}
let model = null;
if (targets.some(({ runtime }) => runtime === 'runner')) {
    const lib = await loadLibrary(pathToFileURL(path.join(root, '/')).href, 'src');
    model = { lib, graphs: makeGraphs(lib) };
}
const columns = [], binaries = {};
const started = performance.now();
try {
    for (const { runtime, build, host, env } of targets) for (const [index, variant] of variants.entries()) {
        const column = { label: `${runtime}:${build}`, variant: variant.name, base: !!variant.base, runs: [] };
        if (runtime === 'firefox' && !firefox) continue;
        if (runtime === 'bun-compiled') {
            const binary = buildCompiled(baseOf(variant.dir, build), path.join(out, `compiled-${index}`));
            if (binary.error) { console.error(`${column.label} skipped: ${binary.error}`); continue; }
            column.start = () => run(binary.file, [], { LG_BENCH_OPTIONS: JSON.stringify(suite) }); // its library is inside
        } else if (runtime === 'runner') {
            let server = host;
            if (host in RUNNER_MODES) {
                const file = path.join(out, `runner-${host}-${index}`);
                server = binaries[file] ??= await buildRunner(host, { outfile: file, dir: variant.dir });
                if (server.error) { console.error(`${column.label} skipped: ${server.error}`); continue; }
            }
            column.start = () => runRunner(variant.dir, server, runnerCases, model, env);
        }
        else if (runtime === 'firefox') column.start = () => firefox.run(`${build === 'src' ? 'v' : 'b'}${index}`, build, suite);
        else if (suite.bytes) column.start = () => runBytes(variant.dir, build);
        else column.start = () => run(runtime, [worker], environment(variant.dir, build));
        columns.push(column);
    }
    // interleaved, one process at a time: a slow minute of the machine hits every column alike
    for (let round = 0; round < rounds; round++) for (const column of round % 2 ? [...columns].reverse() : columns) {
        const answer = await column.start();
        if (answer.error) console.error(`${column.label} (${column.variant}): ${answer.error}`);
        column.runs.push(answer);
    }
} finally { await firefox?.close(); }

const report = {
    date: new Date().toISOString(), commit: spawnSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).stdout.trim(),
    dirty: !!spawnSync('git', ['-C', root, 'status', '--porcelain', 'src'], { encoding: 'utf8' }).stdout.trim(), ref: ref ?? null,
    node: process.version, cpu: os.cpus()[0]?.model, cpus: os.cpus().length, load, rounds, seconds: Math.round((performance.now() - started) / 1000),
    columns: columns.map((column) => merge(column)),
};
console.log(formatReport(report, cases));
const problems = [...mismatches(report), ...report.columns.flatMap((column) => Object.values(column.cases).filter((entry) => entry.error).map((entry) => `${column.label} ${entry.key}: ${entry.error}`))];
if (report.columns.some((column) => column.failed)) problems.push('a target did not finish');
if (has('--update-budgets')) {
    const bytes = Object.fromEntries(Object.values(report.columns[0].cases).filter((entry) => entry.bytes !== undefined).map((entry) => [entry.key, entry.bytes]));
    const previous = existsSync(budgetFile) ? JSON.parse(readFileSync(budgetFile, 'utf8')) : {};
    writeFileSync(budgetFile, `${JSON.stringify({ ...previous, node: process.version, bytes: { ...previous.bytes, ...bytes } }, null, 4)}\n`);
    console.log('budgets.json written');
} else if (has('--check')) problems.push(...budgetVerdicts(report, JSON.parse(readFileSync(budgetFile, 'utf8'))));
if (option('--fail-over')) problems.push(...slower(report, Number(option('--fail-over'))));
const file = path.resolve(option('--json', path.join(out, 'latest.json')));
writeFileSync(file, JSON.stringify(report, null, 1));
if (!suite.bytes) {
    mkdirSync(runsDir, { recursive: true });
    writeFileSync(path.join(runsDir, `${report.date.replace(/[:.]/g, '-')}-${report.commit}.json`), JSON.stringify(report));
    for (const name of pastRuns().slice(0, -KEEP_RUNS)) rmSync(path.join(runsDir, name));
}
for (const problem of problems) console.log(`PROBLEM ${problem}`);
console.log(`${problems.length ? `${problems.length} problems` : 'ok'}; ${report.seconds} s; ${path.relative(process.cwd(), file)}`);
process.exit(problems.length ? 1 : 0);
