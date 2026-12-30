#!/usr/bin/env node
// Command line of the Node-RED runner. See README.md.
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { ALLOW_SETTING, flowTypes } from './policy.mjs';
import { BUN_SETTING, INSTALLATION_SETTING, runFlows } from './runner.mjs';

const SECRET_SETTING = 'NODE_RED_CREDENTIAL_SECRET';
const HELP = `Usage: node apps/node-red-runner/index.mjs <flow.json> [options]

Runs a Node-RED flow, or the Node-RED nodes of a LiteGraph file, with your installed Node-RED.

  --node-red <folder>     where Node-RED is installed; also ${INSTALLATION_SETTING}. Default: ./node_modules
  --allow <types>         the node types that may run, by comma; * for every type; also ${ALLOW_SETTING}.
                          Default: none. They run with all the rights of this process
  --types                 only list the node types of the flow
  --user-dir <folder>     a Node-RED user folder: its installed packs can be used, its flows are not started
  --credentials <file>    the flows_cred.json of the flow; its key is read from ${SECRET_SETTING}
  --context-dir <folder>  keep context in this folder; default: in memory
  --port <number>         serve the HTTP and WebSocket nodes of the flow; default: no server
  --host <address>        default 127.0.0.1
  --send <node=json>      send a message to a node (id or name) after the start; repeatable
  --for <seconds>         stop after this time; default: at Ctrl+C
  --allow-bun             run on Bun, where Node-RED does not work correctly; also ${BUN_SETTING}=1. Default: only Node
  --json                  one JSON object per line
  --verbose               also what Node-RED says about itself
  -h, --help

Exit code: 0 stopped as asked, 1 the flow could not start, 2 wrong arguments.`;

class UsageError extends Error {}

function readArgs(argv) {
  let parsed;
  try {
    const text = { type: 'string' }, flag = { type: 'boolean' };
    parsed = parseArgs({ args: argv, allowPositionals: true, options: { 'node-red': text, allow: { type: 'string', multiple: true }, types: flag, 'user-dir': text, credentials: text,
      'context-dir': text, port: text, host: text, send: { type: 'string', multiple: true }, for: text, 'allow-bun': flag, json: flag, verbose: flag, help: { type: 'boolean', short: 'h' } } });
  } catch (error) { throw new UsageError(error.message); }
  const { values, positionals } = parsed;
  if (values.help) return values;
  if (positionals.length !== 1) throw new UsageError('give one flow file');
  const number = (name, whole, most) => {
    if (values[name] === undefined) return undefined;
    const value = Number(values[name]);
    if (values[name].trim() === '' || !(value >= 0 && value <= most) || (whole && !Number.isInteger(value))) throw new UsageError(`--${name} ${values[name]}: a number from 0 to ${most} is expected`);
    return value;
  };
  const send = (values.send ?? []).map((entry) => {
    const at = entry.indexOf('=');
    try {
      const message = JSON.parse(entry.slice(at + 1));
      if (at > 0 && message && typeof message === 'object' && !Array.isArray(message)) return [entry.slice(0, at), message];
    } catch { /* reported below */ }
    throw new UsageError(`--send ${entry}: <node>={"payload": …} is expected`);
  });
  return { ...values, file: positionals[0], port: number('port', true, 65535), for: number('for', false, 2000000), send };
}

/** the flow of a file; a LiteGraph document gives its Node-RED nodes */
export async function readFlow(file, warn = () => {}) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  let json;
  try { json = JSON.parse(text); } catch { throw new Error(`${file} is not valid JSON`); }
  if (!Array.isArray(json?.nodes)) return json;
  const { convertText, loadLibrary } = await import('../../tools/convert-graph.mjs');
  const library = await loadLibrary();
  try {
    const result = convertText(library, text, { from: 'litegraph', to: 'node-red' });
    if (!result.ok) throw new Error(`${file}: ${result.issues.at(-1)?.message ?? 'cannot be read'}`);
    const other = json.nodes.filter((node) => node?.type !== 'interop/node-red').length;
    if (other) warn(`${other} node(s) of this file are not Node-RED nodes and do not run here`);
    for (const issue of result.issues) if (issue.level !== 'info') warn(issue.message);
    return JSON.parse(result.text);
  } finally { library.restore(); }
}

/** text of a flow must not reach the terminal as control codes */
// eslint-disable-next-line no-control-regex
const printable = (text) => String(text).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, ' ');

const LINES = {
  debug: ({ name, topic, value }) => `[debug] ${name}${topic ? ` (${topic})` : ''}: ${typeof value === 'string' ? value : JSON.stringify(value)}`,
  status: ({ name, text }) => `[status] ${name}: ${text || '(cleared)'}`,
  log: ({ level, name, text }) => `[${level}] ${name ? `${name}: ` : ''}${text.trim()}`,
};

export async function main(argv = process.argv.slice(2)) {
  let options;
  try { options = readArgs(argv); } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`${error.message}\n\n${HELP}\n`);
    return 2;
  }
  if (options.help) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  const show = (event) => process.stdout.write(`${options.json ? JSON.stringify(event) : printable(LINES[event.kind](event))}\n`);
  try {
    const flows = await readFlow(options.file, (text) => show({ kind: 'log', level: 'warn', text }));
    if (options.types) {
      process.stdout.write(options.json ? `${JSON.stringify(Object.fromEntries(flowTypes(flows)))}\n` : [...flowTypes(flows)].map(([type, count]) => `${printable(type)}  ${count}\n`).join(''));
      return 0;
    }
    const runner = await runFlows(flows, {
      allow: options.allow ?? process.env[ALLOW_SETTING], nodeRed: options['node-red'] ?? process.env[INSTALLATION_SETTING], userDir: options['user-dir'], contextDir: options['context-dir'],
      credentials: options.credentials ? JSON.parse(fs.readFileSync(options.credentials, 'utf8')) : undefined, credentialSecret: process.env[SECRET_SETTING],
      allowBun: options['allow-bun'] || process.env[BUN_SETTING] === '1', port: options.port, host: options.host, onEvent: (event) => { if (options.verbose || event.kind !== 'log' || event.level !== 'info' || event.node) show(event); },
    });
    const asked = new Promise((done) => {
      for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, done);
      if (options.for !== undefined) setTimeout(done, options.for * 1000);
    });
    try {
      show({ kind: 'log', level: 'info', text: `Runs in Node-RED ${runner.version}${runner.port ? `, http://${options.host ?? '127.0.0.1'}:${runner.port}/` : ''}` });
      for (const [node, message] of options.send) runner.send(node, message);
      await asked;
    } finally { await runner.stop(); }
    return 0;
  } catch (error) {
    process.stderr.write(`${printable(error.message)}\n`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exitCode = await main();
