#!/usr/bin/env node
/**
 * Makes a palette: the list of another editor's nodes as plain data, for `Interop.addPalette` and the
 * compatibility editor (apps/compat). Also available as `lg palette`.
 * See docs/guide.md#create-nodes-of-another-editor.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bundlePath } from './local-build.mjs';

const HELP = `Usage: node tools/palette.mjs node-red <package folder | address...> [options]
       node tools/palette.mjs comfyui <address | object_info.json> [options]

Lists the nodes of Node-RED packs or of a ComfyUI server, so they can be created in LiteGraph.

  palette.mjs node-red node_modules/@node-red/nodes -o core.json      from installed packages
  palette.mjs node-red http://localhost:1880 -o mine.json             from a running Node-RED
  palette.mjs comfyui http://127.0.0.1:8188 -o comfy.json             from a running ComfyUI

Options:
  -o, --out <file>   write here (default: standard output); --force replaces a file
      --force
      --hide <type>      know a node but do not offer it, such as one the pack makes itself; may be repeated
  -h, --help

A pack declares its nodes in JavaScript. That code runs here once, in a separate process without
access to files, other processes or the environment. It is not cut off from the network: use packs
you trust. The result is data only. A default value that is new on every start, such as the address
of a webhook, is left empty. An address is asked for its node list (GET /nodes) and nothing
else; a Node-RED that needs a login is not supported.

A ComfyUI list is the server's answer to GET /object_info. It names the models and input files on that
server, so look at it before you share it. This one needs a build (bun run build).`;

class UsageError extends Error {}

const CHILD = fileURLToPath(new URL('./palette/node-red-declarations.cjs', import.meta.url));
const TIMEOUT = 30000;
const MAX_BYTES = 64 * 1024 * 1024;

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const exists = (file) => fs.existsSync(file);

/** the .html files of a pack, with the English help some keep apart */
function packFiles(folder) {
  const manifestFile = path.join(folder, 'package.json');
  if (!exists(manifestFile)) throw new UsageError(`${folder} is not a package folder: it has no package.json`);
  const manifest = readJson(manifestFile);
  const listed = Object.values(manifest['node-red']?.nodes ?? {}).map((file) => path.resolve(folder, file));
  const found = [];
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (['node_modules', 'locales', 'examples', 'test', 'lib'].includes(entry.name)) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (file.endsWith('.js') && exists(file.replace(/js$/, 'html'))) found.push(file);
    }
  };
  if (!listed.length) walk(folder); // Node-RED's own nodes have no list
  const files = (listed.length ? listed : found.sort()).map((file) => file.replace(/\.[cm]?js$/, '.html')).filter(exists).map((file) => {
    const help = [path.join(folder, 'locales/en-US', path.relative(path.join(folder, 'core'), file)), path.join(path.dirname(file), 'locales/en-US', path.basename(file))].filter(exists);
    return { name: path.basename(file), module: manifest.name, html: [file, ...help].map((source) => fs.readFileSync(source, 'utf8')).join('\n') };
  });
  if (!files.length) throw new Error(`${folder} has no Node-RED nodes`);
  return { files, source: { name: manifest.name, version: manifest.version, license: typeof manifest.license === 'string' ? manifest.license : 'unknown' } };
}

/** the declarations a running Node-RED gives its own editor */
async function serverFiles(address) {
  const base = address.replace(/\/+$/, '');
  const get = async (accept) => {
    const response = await fetch(`${base}/nodes`, { headers: { accept }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`${base}/nodes answered ${response.status}${response.status === 401 ? ': this Node-RED needs a login' : ''}`);
    return response;
  };
  const sets = await (await get('application/json')).json();
  const html = await (await get('text/html')).text();
  const parts = html.split(/<!-- --- \[red-module:([^\]]+)\] --- -->/);
  const files = [];
  for (let i = 1; i < parts.length; i += 2) files.push({ name: parts[i], module: parts[i].replace(/\/[^/]*$/, ''), html: parts[i + 1] });
  if (!files.some((file) => /registerType/.test(file.html))) throw new Error(`${base} sent no declarations: a Node-RED started with disableEditor leaves them out`);
  const versions = new Map(sets.map((set) => [set.module, set.version]));
  return { files, source: { name: [...versions].map(([name, version]) => `${name}@${version}`).join(', '), version: versions.get('node-red') ?? '', license: 'see each package' } };
}

function runDeclarations(files) {
  return new Promise((resolve, reject) => {
    const node = process.versions.bun ? 'node' : process.execPath; // the permission model is Node's
    const child = spawn(node, ['--permission', `--allow-fs-read=${CHILD}`, '--no-warnings', CHILD], { env: {}, timeout: TIMEOUT, killSignal: 'SIGKILL', stdio: ['pipe', 'pipe', 'pipe'], ...(process.versions.bun ? { env: { PATH: process.env.PATH } } : {}) });
    let out = '', errors = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      out += chunk;
      if (out.length > MAX_BYTES) child.kill('SIGKILL');
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { errors = (errors + chunk).slice(-2000); });
    child.stdin.on('error', () => {}); // the child ended early: `close` says why
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code !== 0) reject(new Error(`the declarations could not be read (${signal ? 'stopped: too slow or too large' : errors.trim().split('\n').at(-1) || `exit ${code}`})`));
      else resolve(JSON.parse(out));
    });
    child.stdin.end(JSON.stringify({ files }));
  });
}

/**
 * @param {string[]} sources - package folders or http(s) addresses
 * @param {{hide?: string[]}} [options] - types to know but not to offer
 * @returns {Promise<{palette: object, problems: string[]}>}
 */
export async function nodeRedPalette(sources, { hide = [] } = {}) {
  const read = [];
  for (const source of sources) read.push(/^https?:\/\//i.test(source) ? await serverFiles(source) : packFiles(source));
  const { types, problems } = await runDeclarations(read.flatMap((entry) => entry.files));
  for (const entry of types) if (hide.includes(entry.type)) entry.hidden = true;
  if (!types.length) throw new Error(`no nodes were found${problems.length ? ` (${problems[0]})` : ''}`);
  return { palette: { litegraph_palette: 1, format: 'node-red', sources: read.map((entry) => entry.source), types }, problems };
}

/**
 * The nodes of a ComfyUI server, from its address or a saved answer to /object_info.
 * @returns {Promise<{palette: object, problems: string[]}>}
 */
export async function comfyUIPalette(source, { hide = [] } = {}) {
  let text;
  if (/^https?:\/\//i.test(source)) {
    const address = `${source.replace(/\/+$/, '').replace(/\/object_info$/, '')}/object_info`;
    const response = await fetch(address, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`${address} answered ${response.status}`);
    text = await response.text();
  } else {
    if (!exists(source)) throw new UsageError(`${source} was not found`);
    text = fs.readFileSync(source, 'utf8');
  }
  const { Interop, registerInterop } = await import(pathToFileURL(bundlePath('build/litegraph.interop.js')).href);
  registerInterop({ only: ['comfyui'] });
  const { problems = [], ...palette } = Interop.readPalette(text) ?? {};
  if (palette.format !== 'comfyui') throw new Error(`${source} is not a ComfyUI node list (/object_info)`);
  for (const entry of palette.types) if (hide.includes(entry.type)) entry.hidden = true;
  return { palette, problems };
}

export async function main(argv = process.argv.slice(2)) {
  try {
    let parsed;
    try {
      parsed = parseArgs({ args: argv, allowPositionals: true, options: { out: { type: 'string', short: 'o' }, force: { type: 'boolean' }, hide: { type: 'string', multiple: true }, help: { type: 'boolean', short: 'h' } } });
    } catch (error) {
      throw new UsageError(error.message);
    }
    const { values, positionals: [format, ...sources] } = parsed;
    if (values.help) {
      process.stdout.write(`${HELP}\n`);
      return 0;
    }
    if (!['node-red', 'comfyui'].includes(format)) throw new UsageError(format ? `no palettes for ${format}: only node-red and comfyui` : 'say which editor: node-red or comfyui (--help)');
    if (!sources.length) throw new UsageError('no package folder or address given');
    if (values.out && !values.force && exists(values.out)) throw new UsageError(`${values.out} exists (--force replaces it)`);
    const { palette, problems } = await (format === 'comfyui' ? comfyUIPalette(sources[0], { hide: values.hide }) : nodeRedPalette(sources, { hide: values.hide }));
    const text = `${JSON.stringify(palette, null, 1)}\n`;
    if (values.out) fs.writeFileSync(values.out, text);
    else process.stdout.write(text);
    process.stderr.write([`${palette.types.filter((type) => !type.config).length} nodes and ${palette.types.filter((type) => type.config).length} configuration nodes`, ...problems.map((problem) => `  not read: ${problem}`)].join('\n').concat('\n'));
    return 0;
  } catch (error) {
    process.stderr.write(`palette: ${error.message}\n`);
    return error instanceof UsageError ? 2 : 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
