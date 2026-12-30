// `lg setup` (alias `lg doctor`): the one place to see, check and fix the development setup.
// Runs on Bun and Node with no dependencies. diagnose() is pure apart from reading files and
// probing commands, so tests can drive it with stand-ins; runSetup() prints, asks and fixes.
// Plan: agents/plans/2026-12-19-bun-track.md. Docs: docs/development.md#bun.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { repositoryRoot, packageVersion, currentRuntime } from './core.mjs';
import { table } from './term.mjs';
import { findFirefox } from '../browser/firefox-bidi.mjs';
import { scriptArgv } from '../run-scripts.mjs';

/** The official Bun installers (https://bun.sh/docs/installation). Never run without the user's yes. */
export function bunInstallCommand(platform = process.platform) {
  return platform === 'win32'
    ? { display: 'powershell -c "irm bun.sh/install.ps1 | iex"', argv: ['powershell', '-NoProfile', '-Command', 'irm bun.sh/install.ps1 | iex'] }
    : { display: 'curl -fsSL https://bun.sh/install | bash', argv: ['bash', '-c', 'curl -fsSL https://bun.sh/install | bash'] };
}

/** `<command> --version`, or null. npm is a .cmd on Windows, which needs a shell. */
export function probe(command, args = ['--version'], platform = process.platform) {
  try {
    const result = spawnSync(command, args, { encoding: 'utf8', timeout: 8000, windowsHide: true, shell: platform === 'win32' });
    if (result.error || result.status !== 0) return null;
    return (result.stdout || result.stderr).trim().split('\n')[0].replace(/^v|^Python /, '') || null;
  } catch { return null; }
}

const major = (version) => Number(String(version ?? '').replace(/^v/, '').split('.')[0]);

/** Direct dependencies from package-lock.json against node_modules: missing, stale and optional-missing names. */
export function dependencyState(root = repositoryRoot) {
  let lock;
  try { lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')); }
  catch { return { lockfile: false, missing: [], stale: [], optionalMissing: [], total: 0 }; }
  const top = lock.packages?.[''] ?? {};
  const optional = new Set(Object.keys(top.optionalDependencies ?? {}));
  const names = [...Object.keys(top.dependencies ?? {}), ...Object.keys(top.devDependencies ?? {}), ...optional];
  const state = { lockfile: true, missing: [], stale: [], optionalMissing: [], total: names.length };
  for (const name of names) {
    const locked = lock.packages[`node_modules/${name}`]?.version;
    let installed = null;
    try { installed = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version; } catch {}
    if (!installed) (optional.has(name) ? state.optionalMissing : state.missing).push(name);
    else if (locked && installed !== locked) state.stale.push(`${name} ${installed} (lock ${locked})`);
  }
  return state;
}

/** The install command: Bun from package-lock.json when Bun is there, else npm ci (decision 0013). */
export function installCommand(bun) {
  return bun ? ['bun', 'install', '--frozen-lockfile', '--ignore-scripts'] : ['npm', 'ci', '--ignore-scripts'];
}

/**
 * Checks the setup. Each check: { id, label, status: ok | warn | fail | info, detail, fix? }.
 * A fix: { title, argv, display, auto } where auto fixes run with --yes; others only after a yes.
 * `fail` means the gate (bun run check / npm run check) cannot run.
 */
export function diagnose({ root = repositoryRoot, env = process.env, platform = process.platform, run = probe, deps = dependencyState, firefox = findFirefox } = {}) {
  const found = {
    bun: currentRuntime() === 'bun' ? process.versions.bun : run('bun', ['--version'], platform),
    node: currentRuntime() === 'node' ? process.version.replace(/^v/, '') : run('node', ['--version'], platform),
    npm: run('npm', ['--version'], platform),
    python: run(platform === 'win32' ? 'python' : 'python3', ['--version'], platform),
    git: run('git', ['--version'], platform)?.replace(/^git version /, '') ?? null,
  };
  let wanted = null;
  try { wanted = fs.readFileSync(path.join(root, '.nvmrc'), 'utf8').trim().replace(/^v/, ''); } catch {}
  const checks = [];
  const bunInstall = bunInstallCommand(platform);

  checks.push(found.bun
    ? { id: 'bun', label: 'Bun', status: 'ok', detail: `${found.bun} (preferred: scripts, apps, launcher)` }
    : { id: 'bun', label: 'Bun', status: 'warn', detail: 'not found; everything falls back to npm and Node', fix: { title: 'Install Bun with the official installer', argv: bunInstall.argv, display: bunInstall.display, auto: false, network: true } });

  if (!found.node) {
    checks.push({ id: 'node', label: 'Node.js', status: 'fail', detail: `not found; the gate needs Node ${wanted ?? '22'} (Jest, node:test, package check)`, hint: env.NVM_DIR ? 'nvm install && nvm use' : 'install nvm (https://github.com/nvm-sh/nvm), then: nvm install && nvm use' });
  } else if (wanted && major(found.node) !== major(wanted)) {
    checks.push({ id: 'node', label: 'Node.js', status: 'warn', detail: `${found.node}; .nvmrc asks for ${wanted}`, hint: env.NVM_DIR ? 'nvm install && nvm use' : `install Node ${wanted} (nvm reads .nvmrc)` });
  } else {
    checks.push({ id: 'node', label: 'Node.js', status: 'ok', detail: `${found.node}${wanted ? ` (.nvmrc ${wanted})` : ''}${env.NVM_DIR ? ', nvm' : ''}` });
  }

  checks.push(found.npm
    ? { id: 'npm', label: 'npm', status: 'ok', detail: `${found.npm} (fallback; the reference install, npm ci)` }
    : { id: 'npm', label: 'npm', status: found.bun ? 'info' : 'fail', detail: found.bun ? 'not found; Bun covers installs and scripts' : 'not found; install Node.js, which brings npm' });

  checks.push(found.python
    ? { id: 'python', label: 'Python 3', status: 'ok', detail: `${found.python} (build.py)` }
    : { id: 'python', label: 'Python 3', status: 'fail', detail: 'not found; the builds (build.py) need it', hint: 'install Python 3 from your package manager or python.org' });

  checks.push(found.git
    ? { id: 'git', label: 'git', status: 'ok', detail: found.git }
    : { id: 'git', label: 'git', status: 'warn', detail: 'not found; local CI and the snapshot guard need it' });

  const d = deps(root);
  const install = installCommand(Boolean(found.bun));
  const installFix = { title: found.bun ? 'Install dependencies with Bun (reads package-lock.json)' : 'Install dependencies with npm', argv: install, display: install.join(' '), auto: true, network: true };
  if (!d.lockfile) checks.push({ id: 'deps', label: 'dependencies', status: 'fail', detail: 'package-lock.json is missing or unreadable' });
  else if (d.missing.length === d.total - d.optionalMissing.length && d.missing.length) checks.push({ id: 'deps', label: 'dependencies', status: 'fail', detail: 'not installed (no node_modules)', fix: installFix });
  else if (d.missing.length) checks.push({ id: 'deps', label: 'dependencies', status: 'fail', detail: `missing: ${d.missing.join(', ')}`, fix: installFix });
  else if (d.stale.length) checks.push({ id: 'deps', label: 'dependencies', status: 'warn', detail: `differ from package-lock.json: ${d.stale.slice(0, 3).join(', ')}${d.stale.length > 3 ? ` and ${d.stale.length - 3} more` : ''}`, fix: installFix });
  else checks.push({ id: 'deps', label: 'dependencies', status: 'ok', detail: `${d.total - d.optionalMissing.length}/${d.total} match package-lock.json${d.optionalMissing.length ? ` (optional not installed: ${d.optionalMissing.join(', ')})` : ''}` });

  const built = fs.existsSync(path.join(root, '.lg', 'local-build', 'build', 'litegraph.js'));
  const buildArgv = scriptArgv({ name: found.bun ? 'bun' : 'npm', command: found.bun ? 'bun' : 'npm', prefix: [] }, 'build');
  checks.push(built
    ? { id: 'build', label: 'local build', status: 'ok', detail: '.lg/local-build (the apps use it)' }
    : { id: 'build', label: 'local build', status: 'info', detail: 'none yet; the apps use the tracked snapshot until you build', fix: { title: 'Build the current source', argv: buildArgv, display: buildArgv.join(' '), auto: true, network: false } });

  const fx = firefox(env, platform);
  checks.push(fx.executable
    ? { id: 'firefox', label: 'Firefox', status: 'ok', detail: `${fx.executable}${fx.snap ? ' (snap)' : ''} (browser smoke and parity checks)` }
    : { id: 'firefox', label: 'Firefox', status: 'info', detail: `${fx.reason}; the browser checks are skipped` });

  return { version: packageVersion(root), runtime: { launcher: currentRuntime(), platform: `${platform}-${process.arch}` }, found, nvmrc: wanted, checks };
}

/** ok, warn, fail and info counts, and whether the gate can run. */
export function summarize(checks) {
  const count = (status) => checks.filter((check) => check.status === status).length;
  return { ok: count('ok'), warn: count('warn'), fail: count('fail'), info: count('info'), ready: count('fail') === 0 };
}

/** Next commands for a ready setup: Bun first, npm beside it. */
export function nextSteps(found) {
  return found.bun
    ? [['bun run check', 'the gate (npm run check)'], ['./lg.sh start', 'editor and runner (lg on Windows)'], ['bun run editor:bun:watch', 'editor on Bun, restarts on change']]
    : [['npm run check', 'the gate'], ['./lg.sh start', 'editor and runner on Node'], ['npm run editor', 'editor with restarts (nodemon)']];
}

async function ask(rl, question) {
  if (!rl) return false;
  try { return /^(y|yes|)$/i.test((await rl.question(question)).trim()); }
  catch { return false; }
}

function runFix(term, fix, root) {
  term.print(term.t.gray(`$ ${fix.display}`));
  const result = spawnSync(fix.argv[0], fix.argv.slice(1), { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  return !result.error && result.status === 0;
}

/**
 * The setup command. options: check (report only, exit 1 when not ready), yes (run the automatic
 * fixes without asking), installBun (with yes: also run the Bun installer), json, interactive.
 */
export async function runSetup(ctx, { root = repositoryRoot, diagnoseFn = diagnose, interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY) } = {}) {
  const { term, options } = ctx;
  const { t, s } = term;
  let report = diagnoseFn({ root });
  if (options.json) {
    term.print(JSON.stringify({ ...report, summary: summarize(report.checks) }, null, 2));
    return options.check ? summarize(report.checks).ready : true;
  }
  const show = (r) => {
    const mark = { ok: t.green(s.ok), warn: t.yellow(s.warn), fail: t.red(s.fail), info: t.cyan(s.dot) };
    term.print(table(r.checks.map((check) => [`  ${mark[check.status]} ${t.bold(check.label)}`, check.status === 'ok' ? check.detail : check.status === 'info' ? t.gray(check.detail) : check.detail])));
    const sum = summarize(r.checks);
    term.print('');
    term.print(sum.ready
      ? `${t.green(s.ok)} ${t.bold('Ready.')} ${t.gray(`${sum.ok} ok${sum.warn ? `, ${sum.warn} to improve` : ''}${sum.info ? `, ${sum.info} optional` : ''}`)}`
      : `${t.red(s.fail)} ${t.bold(`${sum.fail} to fix before the gate can run`)}${sum.warn ? t.gray(`, ${sum.warn} to improve`) : ''}`);
  };

  term.print('');
  term.print(`${t.bold(t.cyan('litegraph setup'))} ${t.gray(`${report.version} ${s.line} ${report.runtime.launcher} on ${report.runtime.platform}`)}`);
  term.print('');
  show(report);
  if (options.check) return summarize(report.checks).ready;

  const fixes = report.checks.filter((check) => check.fix);
  const hints = report.checks.filter((check) => check.hint && !check.fix);
  const rl = interactive && !options.yes ? createInterface({ input: process.stdin, output: process.stdout }) : null;
  let changed = false;
  let bunInstalled = false;
  if (!rl && (fixes.length || hints.length)) term.print('');
  try {
    for (const check of fixes) {
      const { fix } = check;
      if (rl) term.print('');
      let go;
      if (fix.auto && options.yes) go = true;
      else if (!fix.auto && options.yes) go = Boolean(options.installBun);
      else go = await ask(rl, `${t.bold(t.yellow('?'))} ${fix.title}${fix.network ? t.gray(' (downloads)') : ''}: ${t.cyan(fix.display)} ${t.gray('[Y/n]')} `);
      if (!go) {
        term.print(`${t.gray(s.arrow)} ${fix.title}: ${t.cyan(fix.display)}${check.id === 'bun' ? t.gray(' (or: npm install -g bun); until then npm and Node do everything') : ''}`);
        continue;
      }
      const ok = runFix(term, fix, root);
      changed = true;
      if (ok) term.ok(`${fix.title}: done`);
      else term.fail(`${fix.title}: failed (exit above); run it yourself: ${fix.display}`);
      if (check.id === 'bun' && ok) bunInstalled = true;
    }
  } finally {
    rl?.close();
  }
  for (const check of hints) term.print(`${t.gray(s.arrow)} ${check.label}: ${t.cyan(check.hint)}`);
  if (bunInstalled) term.print(`${t.yellow(s.warn)} Bun is installed in ~/.bun/bin; open a new terminal (or ${t.cyan('exec $SHELL')}) so it is on PATH. This run continues with npm.`);
  if (changed) {
    term.print('');
    report = diagnoseFn({ root });
    show(report);
  }
  const sum = summarize(report.checks);
  if (sum.ready) {
    term.print('');
    term.print(t.bold('Next:'));
    term.print(table(nextSteps(report.found).map(([command, what]) => [`  ${t.cyan(command)}`, t.gray(what)])));
  }
  if (!interactive && !options.yes && fixes.length) term.print(t.gray(`\nlg setup --yes runs the automatic fixes (install, build); --install-bun also runs the Bun installer.`));
  return sum.ready;
}

