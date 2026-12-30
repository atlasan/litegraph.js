// The suite as an ahead-of-time compiled Bun binary: the headless and compile bundles are imported
// statically, since a compiled program cannot load them by path.
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/** @returns {{file?: string, error?: string}} the binary, built from `base` (a directory with build/) */
export function buildCompiled(base, out) {
    mkdirSync(out, { recursive: true });
    const here = (file) => JSON.stringify(path.join(import.meta.dirname, file));
    const bundle = (file) => JSON.stringify(path.join(base, 'build', file));
    const entry = path.join(out, 'entry.mjs'), file = path.join(out, process.platform === 'win32' ? 'suite.exe' : 'suite');
    writeFileSync(entry, `const start = performance.now();
for (const level of ['log', 'info', 'debug', 'warn']) console[level] = () => {};
await import(${bundle('litegraph.headless.js')});
const compile = await import(${bundle('litegraph.compile.js')});
const loadMs = performance.now() - start;
const { prepare } = await import(${here('../core/library.mjs')});
const { report } = await import(${here('process.mjs')});
await report(prepare(globalThis.LiteGraph, compile, loadMs), JSON.parse(process.env.LG_BENCH_OPTIONS ?? '{}'));
`);
    const built = spawnSync('bun', ['compile', entry, '--outfile', file], { encoding: 'utf8', timeout: 120000 });
    return built.status === 0 ? { file } : { error: (built.stderr || built.error?.message || 'bun compile failed').trim().split('\n').at(-1) };
}
