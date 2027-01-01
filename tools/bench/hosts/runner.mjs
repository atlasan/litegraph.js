// Drives apps/runner of one checkout: `runner:node`, `runner:bun` and the executables Bun makes of it
// (`runner:packed`, `runner:bytecode`, `runner:aot`) in --targets.
// This file is both the driver (openRunner) and, started as a child, the server's host.
import { fork, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { freePort } from '../../browser/firefox-bidi.mjs';

const self = fileURLToPath(import.meta.url);

if (process.env.LG_BENCH_RUNNER && process.send) {
    const { createRunnerServer } = await import(pathToFileURL(path.join(process.env.LG_BENCH_RUNNER, 'apps/runner/server/index.js')).href);
    const runner = createRunnerServer();
    runner.server.listen(0, '127.0.0.1', () => process.send({ port: runner.server.address().port }));
    process.on('message', async (message) => {
        if (message === 'cpu') { const { user, system } = process.cpuUsage(); process.send({ cpuMs: (user + system) / 1000 }); } // every worker thread included
        if (message === 'close') { await runner.close(); process.exit(0); }
    });
}

/** writes workflow files once per size; the runner has no probe pack, so these use base nodes only */
function workflows(lib, folder, graphs) {
    const written = new Set();
    const save = (name, make) => {
        const file = `${name}.json`;
        if (!written.has(file)) { writeFileSync(path.join(folder, file), JSON.stringify(make().serialize())); written.add(file); }
        return file;
    };
    return {
        control: (size) => save(`control-${size}`, () => graphs.control(size).graph),
        // rows of four operations from a constant to a store: nothing changes after the first step
        still: (size) => save(`still-${size}`, () => {
            const graph = graphs.empty('ancestors'), mode = lib.LiteGraph.ALWAYS;
            for (let row = 0; row < Math.floor(size / 6); row++) {
                let last = graphs.add(graph, 'basic/const', { mode, properties: { value: row } });
                for (let index = 0; index < 4; index++) {
                    const node = graphs.add(graph, 'math/operation', { mode, properties: { OP: '+', B: index } });
                    last.connect(0, node, 0);
                    last = node;
                }
                last.connect(0, graphs.add(graph, 'basic/data_store', { mode }), 0);
            }
            return graph;
        }),
        // a timer that fires on every step, and counters that pass each event on
        events: (size) => save(`events-${size}`, () => {
            const graph = graphs.empty();
            let last = graphs.add(graph, 'events/timer', { properties: { interval: 1 }, mode: lib.LiteGraph.ALWAYS }), slot = 0;
            for (let index = 0; index < size; index++) {
                const node = graphs.add(graph, 'events/counter');
                last.connect(slot, node, 0);
                last = node;
            }
            return graph;
        }),
    };
}

/** the CPU time of a process with its threads: Linux counts it in hundredths of a second */
function cpuOf(pid) {
    const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
    return (Number(fields[11]) + Number(fields[12])) * 10;
}

/** starts an executable; the same `{port, cpu, close}` as the forked server */
async function startBinary(file, env, temp) {
    const port = await freePort();
    const child = spawn(file, [], { cwd: temp, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ...env, PORT: String(port) } });
    let errors = '';
    child.stderr.on('data', (chunk) => { errors = (errors + chunk).slice(-2000); });
    for (let turn = 0; ; turn++) {
        if (child.exitCode !== null || turn > 4000) { child.kill('SIGKILL'); throw new Error(`the runner did not start: ${errors}`); }
        const open = await new Promise((resolve) => { const socket = net.connect(port, '127.0.0.1', () => { socket.destroy(); resolve(true); }); socket.on('error', () => resolve(false)); });
        if (open) break;
        await new Promise((resolve) => setTimeout(resolve, 2));
    }
    return { child, port, cpu: async () => cpuOf(child.pid), close: () => child.kill('SIGTERM') };
}

/** starts the server of a checkout in Node or Bun */
async function startServer(dir, runtime, env, temp) {
    const child = fork(self, [], {
        execPath: runtime === 'node' ? process.execPath : runtime, execArgv: [], stdio: ['ignore', 'ignore', 'pipe', 'ipc'], cwd: temp,
        env: { ...process.env, LG_BENCH_RUNNER: dir, ...env },
    });
    let errors = '';
    child.stderr.on('data', (chunk) => { errors = (errors + chunk).slice(-2000); });
    const reply = (field) => new Promise((resolve, reject) => {
        const settle = (action, value) => { child.off('message', onMessage); child.off('exit', onExit); action(value); };
        const onMessage = (message) => { if (field in message) settle(resolve, message[field]); };
        const onExit = (code) => settle(reject, new Error(`the runner exited (${code}): ${errors}`));
        child.on('message', onMessage).on('exit', onExit);
    });
    return { child, port: await reply('port'), cpu: () => { const answer = reply('cpuMs'); child.send('cpu'); return answer; }, close: () => child.send('close') };
}

/**
 * Runs the runner cases once on the checkout at `dir`.
 * @param {string} dir - the checkout whose apps/runner is started
 * @param {string} runtime - node or bun, or `{file}`: an executable
 * @param {Array<{key: string, scenario: object, size: number}>} cases
 * @param {{lib: object, graphs: object}} model - builds the workflow files
 */
export async function runRunner(dir, runtime, cases, { lib, graphs }, env = {}) {
    const { WebSocket } = createRequire(import.meta.url)('ws');
    const temp = mkdtempSync(path.join(os.tmpdir(), 'litegraph-bench-runner-'));
    const folder = path.join(temp, 'workflows');
    mkdirSync(folder);
    const files = workflows(lib, folder, graphs);
    const started = performance.now();
    const settings = { WORKFLOWS_DIR: folder, LOG_LEVEL: 'error', ...env };
    let server = null;
    const results = [];
    try {
        server = await (runtime.file ? startBinary(runtime.file, settings, temp) : startServer(dir, runtime, settings, temp));
        const { port, child } = server;
        const bootMs = performance.now() - started;
        const socket = new WebSocket(`ws://127.0.0.1:${port}`, { headers: { Host: `127.0.0.1:${port}` } });
        await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
        const pending = new Map(), received = {};
        let last = 0;
        socket.on('message', (bytes) => {
            const text = bytes.toString();
            // counted without parsing, so the client stays cheap beside the server it measures
            const type = /^\{"type":"(\w+)"/.exec(text)?.[1];
            received[type] = (received[type] ?? 0) + 1;
            if (type === 'execution_state' || type === 'console') return;
            const message = JSON.parse(text), waiting = pending.get(message.requestId);
            if (!waiting) return;
            pending.delete(message.requestId);
            if (message.type === 'error') waiting.reject(new Error(message.data.message)); else waiting.resolve(message);
        });
        const client = {
            bootMs, received,
            ask: (type, data) => new Promise((resolve, reject) => { const requestId = `b${++last}`; pending.set(requestId, { resolve, reject }); socket.send(JSON.stringify({ type, data, requestId })); }),
            cpu: server.cpu,
        };
        for (const { key, scenario, size } of cases) {
            try { results.push({ key, unit: scenario.unit, spread: 0, ...await scenario.run(client, files, size) }); }
            catch (error) { results.push({ key, error: error.message }); }
        }
        const closed = new Promise((resolve) => child.once('exit', resolve));
        socket.close();
        server.close();
        await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 5000))]);
        return { results };
    } catch (error) {
        return { error: error.message, results };
    } finally {
        if (server && server.child.exitCode === null) server.child.kill('SIGKILL');
        rmSync(temp, { recursive: true, force: true });
    }
}
