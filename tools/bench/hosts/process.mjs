// Runs the suite once in this process and prints one JSON line. Started by run.mjs under Node or
// Bun; a compiled binary has its own entry (compiled.mjs) and calls report() with its library.
import process from 'node:process';
import { runSuite } from '../core/suite.mjs';
import { loadLibrary } from '../core/library.mjs';

export async function report(lib, options) {
    const results = await runSuite(lib, { ...options, memory: () => process.memoryUsage() });
    process.stdout.write(`\n@bench ${JSON.stringify({ loadMs: lib.loadMs, rssMB: Math.round(process.memoryUsage().rss / 1e6), results })}\n`);
    process.exit(0); // node families may keep timers
}

if (process.env.LG_BENCH_BASE) {
    for (const level of ['log', 'info', 'debug', 'warn']) console[level] = () => {};
    await report(await loadLibrary(process.env.LG_BENCH_BASE, process.env.LG_BENCH_BUILD), JSON.parse(process.env.LG_BENCH_OPTIONS ?? '{}'));
}
