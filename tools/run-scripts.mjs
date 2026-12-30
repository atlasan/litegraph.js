#!/usr/bin/env node
// Runs package.json scripts with the package manager that started this one, so `bun run check`
// stays on Bun and `npm run check` stays on npm. Started directly, it prefers Bun and falls back
// to npm. Works on Node and on Bun, on every platform (no shell variables such as $npm_execpath).
// Usage: node tools/run-scripts.mjs [--parallel] "<script> [args...]" ...
//   node tools/run-scripts.mjs "lint --quiet" build "test --runInBand"   (in order, stops at the first failure)
//   node tools/run-scripts.mjs --parallel editor graphrunner             (at the same time)
// LG_PM=bun|npm picks the package manager explicitly. Decision: agents/memories/decisions/0013-bun-first-toolchain.md.
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const PACKAGE_MANAGERS = ['bun', 'npm'];

const isScript = (file) => /\.[cm]?js$/i.test(file);

/** Whether a command answers `--version`. */
export function onPath(command, platform = process.platform) {
  const result = spawnSync(command, ['--version'], { encoding: 'utf8', timeout: 5000, windowsHide: true, shell: platform === 'win32' });
  return !result.error && result.status === 0;
}

/**
 * The package manager to run scripts with.
 * Order: LG_PM; the one that started this process (npm_execpath, npm_config_user_agent); Bun when it is on PATH; npm.
 * @returns {{ name: 'bun'|'npm'|string, command: string, prefix: string[], source: string }}
 */
export function packageManager({ env = process.env, execPath = process.execPath, platform = process.platform, has = onPath } = {}) {
  const npmCommand = platform === 'win32' ? 'npm.cmd' : 'npm';
  const named = (name, source) => name === 'bun' ? { name, command: 'bun', prefix: [], source } : { name: 'npm', command: npmCommand, prefix: [], source };
  if (env.LG_PM) {
    if (!PACKAGE_MANAGERS.includes(env.LG_PM)) throw new Error(`LG_PM must be bun or npm (got "${env.LG_PM}")`);
    return named(env.LG_PM, 'LG_PM');
  }
  const exec = env.npm_execpath;
  const agent = (env.npm_config_user_agent || '').split('/')[0];
  if (exec) {
    const name = agent || (/bun(\.exe)?$/i.test(path.basename(exec)) ? 'bun' : 'npm');
    // npm (and pnpm, yarn) hand over a JavaScript entry point; Bun hands over its own executable
    return isScript(exec) ? { name, command: execPath, prefix: [exec], source: 'npm_execpath' } : { name, command: exec, prefix: [], source: 'npm_execpath' };
  }
  if (agent) return named(agent === 'bun' ? 'bun' : 'npm', 'npm_config_user_agent');
  return has('bun', platform) ? named('bun', 'PATH') : named('npm', 'default');
}

/** The argv that runs one script: npm needs `--` before the script's own arguments, Bun passes them on as they are. */
export function scriptArgv(pm, script, args = []) {
  const extra = args.length ? (pm.name === 'bun' ? args : ['--', ...args]) : [];
  return [pm.command, ...pm.prefix, 'run', script, ...extra];
}

/** Splits `"lint --quiet"` into `{ script: 'lint', args: ['--quiet'] }`. */
export function parseEntry(entry) {
  const [script, ...args] = entry.trim().split(/\s+/);
  return { script, args };
}

function run(argv, platform) {
  return new Promise((resolve) => {
    // npm.cmd needs a shell on Windows; the arguments here are script names and flags from package.json
    const child = spawn(argv[0], argv.slice(1), { stdio: 'inherit', shell: platform === 'win32' && /\.cmd$/i.test(argv[0]) });
    child.on('error', (error) => { console.error(`run-scripts: ${argv[0]}: ${error.message}`); resolve(127); });
    child.on('close', (code, signal) => resolve(code ?? (signal ? 128 : 1)));
  });
}

export async function main(argv = process.argv.slice(2), { env = process.env, platform = process.platform } = {}) {
  const parallel = argv[0] === '--parallel';
  const entries = (parallel ? argv.slice(1) : argv).map(parseEntry).filter((entry) => entry.script);
  if (!entries.length) {
    console.error('Usage: node tools/run-scripts.mjs [--parallel] "<script> [args...]" ...');
    return 2;
  }
  let pm;
  try { pm = packageManager({ env, platform }); }
  catch (error) { console.error(`run-scripts: ${error.message}`); return 2; }
  if (parallel) {
    const codes = await Promise.all(entries.map(({ script, args }) => run(scriptArgv(pm, script, args), platform)));
    return codes.find((code) => code !== 0) ?? 0;
  }
  for (const { script, args } of entries) {
    const code = await run(scriptArgv(pm, script, args), platform);
    if (code !== 0) return code;
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
