#!/usr/bin/env node
// Native compilation audit: builds litegraph and a graph every way we care about, checks that all
// of them behave alike, measures them, and compares with the committed baseline.
//
//   node tools/native/audit.mjs [--quick] [--update-baseline] [--upstream] [--json]
//   node tools/native/audit.mjs status        progress of the plan's steps, from the plan document
//
// Needs the local build (`bun run build`) and Bun 1.5 or newer; without them it exits 2. Behaviour,
// sizes and compiler findings decide the result. Timings are ratios taken in one interleaved run
// (the fastest of several rounds) with wide budgets, because absolute times depend on the machine;
// on a busy machine (load above the CPU count) they are only reported. A "gap" is a known
// limitation tied to a plan step: it does not fail, and the report says when it has closed.
// Writes .lg/native/report.md, report.json and history.jsonl (all ignored by git).
// Exit code: 0 ok, 1 a check failed, 2 cannot run.
import { execFile, spawn, spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RUNNER_ENTRIES, RUNNER_MODES, stagePage } from './runner-build.mjs';
import { isTiming, parseExplain, planProgress, verdict } from './core.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.join(root, '.lg/native');
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const planFile = path.join(root, 'agents/plans/2026-12-23-native-compilation.md');
const baselineFile = path.join(here, 'baseline.json');

if (args[0] === 'status') {
    const progress = planProgress(readFileSync(planFile, 'utf8'));
    for (const { track, steps } of progress.tracks) {
        console.log(`\n${track}: ${steps.filter((step) => step.status === 'done').length}/${steps.length} done`);
        for (const step of steps) console.log(`  ${step.id}  ${step.status.padEnd(12)} ${step.title}`);
    }
    if (progress.waiting.length) console.log(`\nWaiting for a decision: ${progress.waiting.map((step) => `${step.id} ${step.title}`).join(', ')}`);
    console.log(`Next: ${progress.next ? `${progress.next.id} ${progress.next.title}` : 'nothing open'}`);
    process.exit(0);
}

const bundle = path.join(root, '.lg/local-build/build/litegraph.headless.js');
const nodeBundle = path.join(root, '.lg/local-build/build_node/litegraph_nodejs.full.cjs');
const compileBundle = path.join(root, '.lg/local-build/build/litegraph.compile.js');
const cannot = (message) => { console.error(message); process.exit(2); };
if (![bundle, nodeBundle, compileBundle].every(existsSync)) cannot('No local build. Run `bun run build` first.');
const bun = spawnSync('bun', ['--revision'], { encoding: 'utf8' }).stdout?.trim();
if (!bun || spawnSync('bun', ['compile', '--help'], { encoding: 'utf8' }).status !== 0) cannot(`bun compile is not available (${bun || 'no bun'}); Bun 1.5 or newer is needed.`);

mkdirSync(out, { recursive: true });
const file = (name) => path.join(out, name);
const started = performance.now();
const busy = !has('--quick') && os.loadavg()[0] > os.cpus().length; // read before the builds below raise it
const results = [];
const record = (id, title, outcome) => { results.push({ id, title, ...outcome }); if (!has('--json')) console.log(`${outcome.status.toUpperCase().padEnd(5)} ${title}${outcome.detail ? `: ${outcome.detail}` : ''}`); };
const run = (command, argv, options = {}) => new Promise((resolve) => execFile(command, argv, { maxBuffer: 1 << 28, timeout: 120000, ...options }, (error, stdout, stderr) => resolve({ code: error ? error.code ?? 1 : 0, stdout, stderr })));

// ---- generated entries ---------------------------------------------------------------------------
const { LiteGraph, LGraph } = await import(pathToFileURL(bundle).href);
LiteGraph.debug_level = 0;
const { makeGraph } = await import('./bench-graph.mjs');
const { compileGraph: emitGraph } = await import('./emit.mjs');
const NODES = 100;
const source = (name) => JSON.stringify(path.join(here, name));
const library = `import { LiteGraph, LGraph } from ${JSON.stringify(bundle)};\nLiteGraph.debug_level = 0;\n`;
const { graph: bench, last } = makeGraph({ LiteGraph, LGraph }, NODES);
writeFileSync(file('bench-graph.json'), JSON.stringify(bench.serialize()));
writeFileSync(file('step.mjs'), emitGraph(bench.serialize(), 'js', last.id));
writeFileSync(file('load.mjs'), `import fs from "node:fs";\n${library}
const graph = new LGraph();
const result = graph.configureValidated(JSON.parse(fs.readFileSync(process.argv[2], "utf8")), { source: "audit" });
if (!result.ok) throw new Error(JSON.stringify(result.report));
let now = 0;
graph.setClock({ now: () => now });
for (let index = 0; index < 12; index++) {
    now += 125;
    graph.step();
    const outputs = {};
    graph.visitNodes((node) => { outputs[node.title] = (node.outputs ?? []).map((_, slot) => node.getOutputValue(slot) ?? null); });
    console.log(JSON.stringify({ step: index + 1, time: graph.globaltime, outputs }));
}
`);
const engineEntry = (model) => `const { graph, last } = makeGraph({ LiteGraph, LGraph }, ${NODES});
graph.config.execution = ${model};
let now = 0;
graph.setClock({ now: () => now });
measure((time) => { now = time * 1000; graph.step(); return last.getOutputValue(0); }, ${NODES}, Number(process.argv[2]));
`;
writeFileSync(file('engine.mjs'), `${library}import { makeGraph } from ${source('bench-graph.mjs')};\nimport { measure } from ${source('measure.mjs')};\n${engineEntry('process.argv[3]')}`);
writeFileSync(file('plan.mjs'), `${library}import { makeGraph } from ${source('bench-graph.mjs')};\nimport { measure } from ${source('measure.mjs')};\nimport { compileGraph } from ${JSON.stringify(compileBundle)};
const { graph, last } = makeGraph({ LiteGraph, LGraph }, ${NODES});
const plan = compileGraph(graph);
if (!plan.ok) throw new Error(JSON.stringify(plan.issues));
measure((time) => { plan.step(time); return plan.value(last, 0); }, ${NODES}, Number(process.argv[2]));
`);
writeFileSync(file('emitted.mjs'), `import { graphStep } from "./step.mjs";\nimport { measure } from ${source('measure.mjs')};\nmeasure(graphStep, ${NODES}, Number(process.argv[2]));\n`);

// ---- builds, a few at a time ---------------------------------------------------------------------
stagePage();
const builds = {
    'load-aot': ['compile', '--explain=json', file('load.mjs')],
    'load-trim': ['compile', '--trim', file('load.mjs')],
    'load-packed': ['build', '--compile', file('load.mjs')],
    'load-locked': ['compile', '--disallow-code-generation-from-strings', file('load.mjs')],
    runner: [...RUNNER_MODES.aot, ...RUNNER_ENTRIES],
    'runner-packed': [...RUNNER_MODES.packed, ...RUNNER_ENTRIES],
    'runner-bytecode': [...RUNNER_MODES.bytecode, ...RUNNER_ENTRIES],
    'runner-locked': [...RUNNER_MODES.aot, '--disallow-code-generation-from-strings', ...RUNNER_ENTRIES],
    ...(has('--quick') ? {} : { 'engine-aot': ['compile', file('engine.mjs')], 'plan-aot': ['compile', file('plan.mjs')], 'emitted-aot': ['compile', file('emitted.mjs')] }),
};
const built = {};
const queue = Object.entries(builds);
await Promise.all(Array.from({ length: Math.min(4, os.cpus().length) }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
        const [name, argv] = next;
        const result = await run('bun', [...argv, '--outfile', file(name)], { cwd: root });
        built[name] = { ...result, ok: result.code === 0 && existsSync(file(name)) };
    }
}));
for (const name of Object.keys(builds)) if (!built[name].ok) record(`build.${name}`, `Build ${name}`, { status: 'fail', detail: built[name].stderr.trim().split('\n').slice(-3).join(' ').slice(0, 300) });

// ---- behaviour -----------------------------------------------------------------------------------
const fixture = path.join(root, 'tools/fixtures/headless/clock-graph.json');
const golden = readFileSync(path.join(root, 'tools/fixtures/headless/clock-graph.expected.jsonl'), 'utf8');
const loaders = { node: ['node', file('load.mjs')], 'bun run': ['bun', file('load.mjs')], 'bun build --compile': [file('load-packed')], 'bun compile': [file('load-aot')], 'bun compile --trim': [file('load-trim')], 'bun compile, no code generation': [file('load-locked')] };
const outputs = await Promise.all(Object.entries(loaders).map(async ([name, [command, ...argv]]) => [name, await run(command, [...argv, fixture])]));
const wrong = outputs.filter(([, result]) => result.code !== 0 || result.stdout !== golden).map(([name]) => name);
record('behaviour.golden', 'The saved graph gives the golden lines in every build', wrong.length ? { status: 'fail', detail: `differs: ${wrong.join(', ')}` } : { status: 'pass', detail: `${outputs.length} builds` });

/** starts a runner binary and drives it over HTTP and WebSocket; returns what went wrong */
async function driveRunner(binary, port, env, steady = false) {
    const { WebSocket } = createRequire(path.join(root, 'package.json'))('ws');
    const workflows = file('workflows');
    mkdirSync(workflows, { recursive: true });
    copyFileSync(fixture, path.join(workflows, 'clock.json'));
    writeFileSync(path.join(workflows, 'denied.json'), JSON.stringify({ nodes: [{ id: 1, type: 'sys/runCommand', pos: [0, 0], size: [100, 50], flags: {}, order: 0, mode: 0, inputs: [], outputs: [], properties: {} }], links: [], version: 0.4 }));
    const child = spawn(binary, [], { cwd: out, env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(port), ...env(workflows) } });
    let log = '';
    let exited = false;
    child.stdout.on('data', (data) => { log += data; });
    child.stderr.on('data', (data) => { log += data; });
    child.on('exit', () => { exited = true; });
    const http = await import('node:http');
    const get = (url, headers = {}) => new Promise((resolve) => http.get({ host: '127.0.0.1', port, path: url, headers }, (response) => { response.resume(); resolve(response.statusCode); }).on('error', () => resolve(0)));
    const problems = [];
    try {
        for (let turn = 0; turn < 60 && !exited && await get('/api/list_files') !== 200; turn++) await new Promise((resolve) => setTimeout(resolve, 100));
        if (exited || await get('/api/list_files') !== 200) return [`does not start: ${log.split('\n').find((line) => /error|EROFS/i.test(line)) ?? 'no answer'}`];
        if (await get('/') !== 200) problems.push('the page is not served');
        if (await get('/app.js') !== 200 || await get('/build/litegraph.full.js') !== 200) problems.push('a script of the page is not served');
        if (await get('/%2e%2e/server/index.js') === 200 || await get('/..%2f..%2f..%2fetc/passwd') === 200) problems.push('a file outside the page is served');
        if (await get('/api/list_files', { host: 'evil.example' }) !== 403) problems.push('a foreign Host is accepted');
        const foreign = await new Promise((resolve) => { const socket = new WebSocket(`ws://127.0.0.1:${port}`, { origin: 'http://evil.example' }); socket.on('open', () => { socket.terminate(); resolve(true); }); socket.on('error', () => resolve(false)); });
        if (foreign) problems.push('a foreign Origin is accepted');
        const socket = new WebSocket(`ws://127.0.0.1:${port}`);
        await new Promise((resolve, reject) => { socket.on('open', resolve); socket.on('error', reject); });
        let id = 0;
        const ask = (type, data) => new Promise((resolve) => {
            const requestId = String(++id);
            const timer = setTimeout(() => resolve({ type: 'timeout' }), 8000);
            const listen = (message) => { const packet = JSON.parse(message); if (packet.requestId !== requestId) return; clearTimeout(timer); socket.off('message', listen); resolve(packet); };
            socket.on('message', listen);
            socket.send(JSON.stringify({ type, requestId, data }));
        });
        const opened = await ask('open_graph', { file: 'clock.json' });
        if (opened.type !== 'graph_opened') problems.push(`open: ${opened.data?.message ?? opened.type}`);
        for (const [action, expected] of [['start', 'running'], ['stop', 'stopped']]) {
            const answer = await ask('control_graph', { graphId: 'clock.json', action });
            if (answer.data?.status !== expected) problems.push(`${action}: ${answer.data?.message ?? answer.data?.status ?? answer.type}`);
            if (action !== 'start' || !steady) continue;
            const from = performance.now();
            await new Promise((resolve) => setTimeout(resolve, 1000));
            const { data } = await ask('control_graph', { graphId: 'clock.json', action: 'status' });
            const rate = data.iteration / ((performance.now() - from) / 1000);
            if (data.stepsPerSecond !== 60 || !(rate > 45 && rate < 75)) problems.push(`${rate.toFixed(1)} steps a second at a rate of 60 (${data.stepsPerSecond})`);
            if (/ignored|stopped at|Cannot find/.test(log)) problems.push(log.trim().split('\n').at(-1));
        }
        const denied = await ask('open_graph', { file: 'denied.json' });
        if (denied.type !== 'error' || !/not allowed/.test(denied.data?.message)) problems.push('sys/runCommand is not refused');
        socket.terminate();
    } catch (error) { problems.push(error.message); }
    finally {
        if (!exited) { const done = new Promise((resolve) => child.on('exit', resolve)); child.kill('SIGTERM'); const timer = setTimeout(() => child.kill('SIGKILL'), 3000); await done; clearTimeout(timer); }
    }
    return problems;
}
const withFolder = (workflows) => ({ WORKFLOWS_DIR: workflows });
const { freePort } = await import('../browser/firefox-bidi.mjs');
// compiled graphs (another embedded bundle), a step rate and the spare worker, in each kind of executable
const withSettings = (workflows) => ({ WORKFLOWS_DIR: workflows, RUNNER_COMPILED: '1', RUNNER_STEP_RATE: '60' });
const [compiled, plain, locked, ...settings] = await Promise.all([[file('runner'), withFolder], [file('runner'), () => ({})], [file('runner-locked'), withFolder],
    ...['runner', 'runner-packed', 'runner-bytecode'].map((name) => [file(name), withSettings, true])].map(async ([binary, env, steady]) => driveRunner(binary, await freePort(), env, steady)));
const unsettled = settings.flatMap((problems, index) => problems.map((problem) => `${['aot', 'packed', 'bytecode'][index]}: ${problem}`));
record('runner.settings', 'Runner executables of all three kinds run compiled graphs at a step rate', unsettled.length ? { status: 'fail', detail: unsettled.join('; ') } : { status: 'pass', detail: 'aot, packed, bytecode' });
record('runner.compiled', 'The compiled runner runs a graph and refuses a foreign Host, a foreign Origin and a denied node', compiled.length ? { status: 'fail', detail: compiled.join('; ') } : { status: 'pass' });
const gap = (id, step, title, problems) => record(id, title, problems.length ? { status: 'gap', step, detail: `${step}: ${problems.join('; ').slice(0, 160)}` } : { status: 'pass', closed: step, detail: `closes plan step ${step}` });
record('runner.defaults', 'The compiled runner starts without WORKFLOWS_DIR, with its workflows beside it', plain.length ? { status: 'fail', detail: plain.join('; ') } : { status: 'pass' });
gap('runner.lockdown', 'B3', 'The compiled runner starts with code generation disabled', locked);

// ---- compiler findings, size, time ---------------------------------------------------------------
const values = {};
const explain = built['load-aot'].ok ? parseExplain(built['load-aot'].stdout + built['load-aot'].stderr) : null;
if (explain) { values['explain.causes'] = explain.causes; values['explain.inLoop'] = explain.inLoop; writeFileSync(file('explain-top.json'), JSON.stringify(explain.top, null, 1)); }
for (const [name, id] of [['load-aot', 'size.compiled'], ['load-trim', 'size.trimmed'], ['runner', 'size.runner']]) if (built[name].ok) values[`${id}MB`] = Number((statSync(file(name)).size / 1e6).toFixed(1));

if (!has('--quick')) {
    const measureStart = (command, argv) => { const start = performance.now(); spawnSync(command, argv, { stdio: 'ignore' }); return performance.now() - start; };
    const start = { bun: [], compiled: [] };
    for (let turn = 0; turn < 7; turn++) {
        start.bun.push(measureStart('bun', [file('load.mjs'), fixture]));
        start.compiled.push(measureStart(file('load-aot'), [fixture]));
    }
    const cases = {
        engine: ['bun', file('engine.mjs'), '200', 'ancestors'], legacy: ['bun', file('engine.mjs'), '200', 'legacy'], engineAot: [file('engine-aot'), '200', 'ancestors'],
        plan: ['bun', file('plan.mjs'), '150'], planAot: [file('plan-aot'), '150'], emitted: ['bun', file('emitted.mjs'), '150'], emittedAot: [file('emitted-aot'), '150'],
    };
    const times = Object.fromEntries(Object.keys(cases).map((name) => [name, []]));
    const checksums = new Set();
    for (let round = 0; round < 3; round++) for (const [name, [command, ...argv]] of Object.entries(cases)) {
        const child = spawnSync(command, argv, { encoding: 'utf8', timeout: 30000 });
        try { const line = JSON.parse(child.stdout.trim().split('\n').at(-1)); times[name].push(line.nsPerNode); checksums.add(line.checksum); } catch { checksums.add(`${name} failed`); }
    }
    record('behaviour.checksum', 'Engine, compiled plan and emitted code agree on the benchmark graph', { status: checksums.size === 1 ? 'pass' : 'fail', detail: [...checksums].join(', ') });
    const fastest = (list) => (list.length ? Math.min(...list) : NaN);
    const ns = Object.fromEntries(Object.entries(times).map(([name, list]) => [name, fastest(list)]));
    const ratio = (a, b) => Number((a / b).toPrecision(3));
    values['start.compiledVsBun'] = ratio(fastest(start.compiled), fastest(start.bun));
    values['step.engineVsEmitted'] = ratio(ns.engine, ns.emitted);
    values['step.legacyVsEngine'] = ratio(ns.legacy, ns.engine);
    values['step.compiledEngineVsEngine'] = ratio(ns.engineAot, ns.engine);
    values['step.planVsEngine'] = ratio(ns.plan, ns.engine);
    record('measure', 'Measured', { status: 'info', detail: `start ${fastest(start.bun).toFixed(0)} -> ${fastest(start.compiled).toFixed(0)} ms; ns per node: ${Object.entries(ns).map(([name, value]) => `${name} ${value}`).join(', ')}`, ns, startMs: { bun: fastest(start.bun), compiled: fastest(start.compiled) } });
}

// ---- against the baseline ------------------------------------------------------------------------
const baseline = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, 'utf8')) : { values: {} };
for (const [name, value] of Object.entries(values)) record(`baseline.${name}`, name, busy && isTiming(name) ? { status: 'info', value, detail: `${value} (baseline ${baseline.values[name] ?? 'none'}; machine busy, not judged)` } : verdict(name, value, baseline.values[name]));
if (baseline.bun && baseline.bun !== bun) record('toolchain', 'Bun', { status: 'info', detail: `${bun}; the baseline is from ${baseline.bun}` });

if (has('--upstream')) {
    const answer = await run('npm', ['view', 'bun', 'time', '--json'], { timeout: 20000 });
    try {
        const releases = Object.entries(JSON.parse(answer.stdout)).filter(([version]) => /^\d+\.\d+\.\d+$/.test(version)).sort((a, b) => a[1].localeCompare(b[1]));
        const [version, date] = releases.at(-1);
        const days = Math.floor((Date.now() - Date.parse(date)) / 864e5);
        record('upstream', 'Latest Bun', { status: 'info', detail: `${version}, ${days} days old${days < 14 ? ' (inside the two-week rule)' : ''}; installed ${bun}` });
    } catch { record('upstream', 'Latest Bun', { status: 'info', detail: 'npm registry not reachable' }); }
}

// ---- report --------------------------------------------------------------------------------------
const failed = results.filter((entry) => entry.status === 'fail');
const report = {
    date: new Date().toISOString(), commit: spawnSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).stdout.trim(),
    dirty: !!spawnSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8' }).stdout.trim(),
    bun, node: process.version, platform: `${process.platform}-${process.arch}`, load: Number(os.loadavg()[0].toFixed(1)), seconds: Math.round((performance.now() - started) / 1000), ok: !failed.length, values, results,
};
writeFileSync(file('report.json'), JSON.stringify(report, null, 1));
appendFileSync(file('history.jsonl'), `${JSON.stringify({ ...report, results: undefined })}\n`);
writeFileSync(file('report.md'), [`# Native audit ${report.date}`, '', `${report.commit}${report.dirty ? ' + changes' : ''} · Bun ${bun} · Node ${process.version} · ${report.platform} · load ${report.load} · ${report.seconds} s`, '', '| Result | Check | Detail |', '|---|---|---|',
    ...results.map((entry) => `| ${entry.status} | ${entry.title} | ${(entry.detail ?? '').replaceAll('|', '\\|')} |`), ''].join('\n'));
if (has('--update-baseline')) {
    if (failed.some((entry) => !entry.id.startsWith('baseline.'))) cannot('Not updating the baseline: a behaviour check failed.');
    writeFileSync(baselineFile, `${JSON.stringify({ date: report.date.slice(0, 10), bun, platform: report.platform, values: { ...baseline.values, ...Object.fromEntries(Object.entries(values).filter(([name]) => !busy || !isTiming(name))) } }, null, 4)}\n`);
    console.log(`Baseline written to ${path.relative(root, baselineFile)}${busy ? ', without the timings: the machine is busy' : ''}`);
}
if (has('--json')) console.log(JSON.stringify(report));
else console.log(`\n${failed.length ? `${failed.length} FAILED` : 'ok'}, ${results.filter((entry) => entry.status === 'gap').length} known gaps, ${report.seconds} s; report in .lg/native/report.md`);
process.exit(failed.length ? 1 : 0);
