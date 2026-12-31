#!/usr/bin/env node
// The graph runner as one executable, with Bun (EXPERIMENTAL). Bun has several ways to do it, and they
// do not run alike; docs/development.md, "Runner executable", says which is for what.
//
//   node tools/native/runner-build.mjs [packed|bytecode|aot] [--outfile <file>] [--locked]
//
// Needs the local build (`bun run build`) and Bun 1.5 or newer.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const bundles = ['litegraph_nodejs.full.cjs', 'litegraph.compile.cjs'].map((name) => `.lg/local-build/build_node/${name}`);

/** what goes in: the server, the worker, both bundles the worker loads by path, and the page (`stagePage`) */
export const RUNNER_ENTRIES = ['apps/runner/server/index.js', 'apps/runner/graphRunners/graphRunner.js', ...bundles, '--asset', '.lg/runner-page'];
const library = '.lg/local-build/build/litegraph.full.js';

/** puts the page and the library it loads in one folder, the only thing the executable serves */
export function stagePage(dir = root) {
    const page = path.join(dir, '.lg/runner-page');
    rmSync(page, { recursive: true, force: true });
    cpSync(path.join(dir, 'apps/runner/public'), page, { recursive: true });
    cpSync(path.join(dir, library), path.join(page, 'build/litegraph.full.js'));
}

/** a stray .env or bunfig.toml beside the executable must not change the runner's policy */
const closed = ['--no-compile-autoload-dotenv', '--no-compile-autoload-bunfig'];
export const RUNNER_MODES = {
    packed: ['build', '--compile', ...closed],
    // as ESM: Bun's default for bytecode is CommonJS, which fixes the paths of this folder, and so its .env, in the executable
    bytecode: ['build', '--compile', '--bytecode', '--format=esm', ...closed],
    aot: ['compile', ...closed],
};

/**
 * The arguments for `bun` that build the runner; run them in the repository folder (`cwd`).
 * @param {keyof typeof RUNNER_MODES} mode
 * @param {{outfile: string, locked?: boolean}} options - locked: no code from strings (eval, new Function)
 */
export function runnerArguments(mode, { outfile, locked = false }) {
    if (!Object.hasOwn(RUNNER_MODES, mode)) throw new Error(`unknown mode "${mode}" (${Object.keys(RUNNER_MODES).join(', ')})`);
    return [...RUNNER_MODES[mode], ...(locked ? ['--disallow-code-generation-from-strings'] : []), ...RUNNER_ENTRIES, '--outfile', outfile];
}

/** @returns {Promise<{file?: string, error?: string}>} */
export async function buildRunner(mode, { outfile, locked, dir = root }) {
    const missing = [...bundles, library].find((file) => !existsSync(path.join(dir, file)));
    if (missing) return { error: `${missing} is missing: run \`bun run build\` first` };
    mkdirSync(path.dirname(outfile), { recursive: true });
    stagePage(dir);
    return new Promise((resolve) => {
        const child = spawn('bun', runnerArguments(mode, { outfile, locked }), { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
        let log = '';
        for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { log += data; });
        child.on('error', (error) => resolve({ error: error.message }));
        child.on('close', (code) => resolve(code === 0 && existsSync(outfile) ? { file: outfile } : { error: log.trim().split('\n').slice(-3).join(' ') || `bun exited with ${code}` }));
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const args = process.argv.slice(2), at = args.indexOf('--outfile');
    const given = at < 0 ? null : args.splice(at, 2)[1];
    const locked = args.includes('--locked'), [mode = 'packed', extra] = args.filter((arg) => arg !== '--locked');
    if (extra || !Object.hasOwn(RUNNER_MODES, mode) || (at >= 0 && !given)) {
        console.error(`Usage: runner-build.mjs [${Object.keys(RUNNER_MODES).join('|')}] [--outfile <file>] [--locked]`);
        process.exit(2);
    }
    const outfile = given ? path.resolve(given) : path.join(root, '.lg/bin', `graph-runner${process.platform === 'win32' ? '.exe' : ''}`);
    const built = await buildRunner(mode, { outfile, locked });
    if (built.error) { console.error(built.error); process.exit(1); }
    console.log(`${mode} runner: ${path.relative(process.cwd(), built.file)} (${Math.round(statSync(built.file).size / 1e6)} MB); it reads workflows/ beside it, or WORKFLOWS_DIR`);
}
