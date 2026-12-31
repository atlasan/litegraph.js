// Runs a Node-RED flow with the Node-RED the user has installed, inside this process and without its editor.
// Its runtime does all the work, so nodes, subflows, status, context and closing behave as they do there.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { assertAllowed, readAllowed } from './policy.mjs';

export const INSTALLATION_SETTING = 'NODE_RED_DIR';
export const BUN_SETTING = 'NODE_RED_ALLOW_BUN';
const LEVELS = { 10: 'fatal', 20: 'error', 30: 'warn', 40: 'info', 50: 'debug', 60: 'trace' };

let used = false; // Node-RED keeps its state in its modules: one runtime per process

/** the folder of an installed `node-red` package: the package itself, or a folder with it in node_modules */
export function findNodeRed(folder) {
  const tried = folder ? [folder, path.join(folder, 'node_modules', 'node-red')] : [path.join(process.cwd(), 'node_modules', 'node-red')];
  for (const place of tried.map((entry) => path.resolve(entry))) {
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(place, 'package.json'), 'utf8'));
      if (manifest.name === 'node-red') return { folder: place, version: manifest.version };
    } catch { /* not here */ }
  }
  throw new Error(`Node-RED was not found in ${tried.join(' or ')}. Install it (npm install node-red) and name its folder: --node-red <folder> or ${INSTALLATION_SETTING}.`);
}

/** plain credentials as Node-RED stores them; without this it warns about them, and about having none */
function seal(credentials, secret) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-ctr', crypto.createHash('sha256').update(secret).digest(), iv);
  return { $: iv.toString('hex') + cipher.update(JSON.stringify(credentials), 'utf8', 'base64') + cipher.final('base64') };
}

/** Node-RED's storage, in memory: no flow of a user folder is started, and nothing is written there */
function storage(flows, credentials) {
  let settings = {};
  return {
    init: async () => {},
    getFlows: async () => structuredClone(flows),
    getCredentials: async () => structuredClone(credentials),
    getSettings: async () => settings,
    saveSettings: async (next) => { settings = next; },
    getSessions: async () => ({}),
    getLibraryEntry: async () => [],
    ...Object.fromEntries(['saveFlows', 'saveCredentials', 'saveSessions', 'saveLibraryEntry'].map((name) => [name, async () => {}])),
  };
}

/**
 * Starts a flow. Resolves when its nodes run, and rejects when a type or a module is missing.
 * @param {object[]} flows - a Node-RED flow file
 * @param {object} [options]
 * @param {string|string[]} [options.allow] - the node types that may run; "*" for all
 * @param {string} [options.nodeRed] - where Node-RED is installed
 * @param {string} [options.userDir] - a Node-RED user folder: its installed packs can be used. Its flows are not started
 * @param {object} [options.credentials] - the content of flows_cred.json, encrypted or plain
 * @param {string|false} [options.credentialSecret] - the key of encrypted credentials
 * @param {string} [options.contextDir] - keeps context in this folder; default: in memory
 * @param {boolean} [options.allowBun] - start on Bun too, where Node-RED does not work correctly
 * @param {number} [options.port] - serves the flow's HTTP and WebSocket nodes; default: none
 * @param {string} [options.host] - default 127.0.0.1
 * @param {object} [options.globals] - values of the global context, as `functionGlobalContext`
 * @param {(event: object) => void} [options.onEvent] - `{kind: "debug"|"status"|"log", node?, …}`
 * @returns {Promise<{version: string, port: number|null, send: (node: string, message: object) => void, stop: () => Promise<void>}>}
 */
export async function runFlows(flows, options = {}) {
  assertAllowed(flows, readAllowed(options.allow));
  if (process.versions.bun && !options.allowBun) throw new Error(`Node-RED does not work correctly on Bun: Function nodes can lose their context, and an error in one can end the process. Run this with node, or allow it with --allow-bun or ${BUN_SETTING}=1.`);
  const { folder, version } = findNodeRed(options.nodeRed);
  if (options.credentials?.$ && !options.credentialSecret) throw new Error('The credentials are encrypted: give their key in NODE_RED_CREDENTIAL_SECRET');
  if (used) throw new Error('Node-RED can be started once per process');
  used = true;

  const { onEvent = () => {} } = options;
  const secret = options.credentialSecret || crypto.randomBytes(16).toString('hex'); // nothing is saved, so a key of the moment will do
  const credentials = options.credentials?.$ ? options.credentials : seal(options.credentials ?? {}, secret);
  const names = new Map(flows.map((item) => [item.id, item.name || item.label || item.type]));
  const describe = (id, name) => (id ? { node: id, name: names.get(id) ?? (name || id) } : {}); // a node inside a subflow has an id of its own
  const temporary = options.userDir ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'litegraph-node-red-'));
  if (temporary) fs.writeFileSync(path.join(temporary, 'package.json'), '{"private":true}'); // Node-RED looks for packs there
  const require = createRequire(path.join(folder, 'package.json'));
  const app = require('express')();
  const server = http.createServer(app);
  const RED = require(folder);

  RED.init(server, {
    userDir: temporary ?? path.resolve(options.userDir),
    storageModule: storage(flows, credentials),
    credentialSecret: secret,
    httpAdminRoot: false, httpNodeRoot: '/', disableEditor: true,
    telemetry: { enabled: false, locked: true, updateNotification: false },
    // nothing is downloaded: a missing pack or module is reported
    externalModules: { autoInstall: false, palette: { allowInstall: false, allowUpload: false }, modules: { allowInstall: false } },
    ...(options.contextDir ? { contextStorage: { default: { module: 'localfilesystem', config: { dir: path.resolve(options.contextDir) } } } } : {}),
    functionGlobalContext: options.globals ?? {},
    logging: {
      console: { level: 'off' },
      events: { level: 'info', handler: () => (entry) => onEvent({ kind: 'log', level: LEVELS[entry.level] ?? String(entry.level), text: String(entry.msg?.message ?? entry.msg), ...describe(entry.id, entry.name || entry.type) }) },
    },
  });
  app.use('/', RED.httpNode);

  const listeners = {
    // Node-RED repeats its log there, with a level
    comms: ({ topic, data }) => { if (topic === 'debug' && data.level === undefined) onEvent({ kind: 'debug', ...describe(data.id, data.name), topic: data.topic, value: data.msg, format: data.format }); },
    'node-status': ({ id, status }) => onEvent({ kind: 'status', ...describe(id), text: status?.text ?? '', fill: status?.fill, shape: status?.shape }),
  };
  for (const [name, listener] of Object.entries(listeners)) RED.events.on(name, listener);

  let stopping;
  const stop = () => stopping ??= (async () => {
    try {
      await RED.stop();
    } finally {
      for (const [name, listener] of Object.entries(listeners)) RED.events.removeListener(name, listener);
      server.closeAllConnections();
      if (server.listening) await new Promise((done) => server.close(done));
      if (temporary) fs.rmSync(temporary, { recursive: true, force: true });
    }
  })();

  try {
    let port = null;
    if (options.port !== undefined) {
      await new Promise((done, fail) => server.once('error', fail).listen(options.port, options.host ?? '127.0.0.1', done));
      ({ port } = server.address());
    }
    const state = new Promise((done, fail) => {
      RED.events.once('flows:started', done);
      RED.events.on('runtime-event', ({ id, payload }) => {
        if (id !== 'runtime-state' || !payload?.error) return;
        const missing = payload.types ?? payload.modules?.map((entry) => entry.module) ?? [];
        fail(new Error(payload.error === 'missing-types' ? `Node-RED ${version} has no node for: ${missing.join(', ')}. Install their packs in a Node-RED user folder and name it: --user-dir <folder>`
          : `The flow cannot start (${payload.error}${missing.length ? `: ${missing.join(', ')}` : ''})`));
      });
    });
    state.catch(() => {}); // start() may fail first
    await RED.start();
    await state;
    return {
      version, port, stop,
      /** @param {string} node - an id, or a name only one node has */
      send(node, message) {
        const ids = flows.some((item) => item.id === node) ? [node] : flows.filter((item) => item.name === node).map((item) => item.id);
        const target = ids.length === 1 ? RED.nodes.getNode(ids[0]) : null;
        if (!target) throw new Error(ids.length > 1 ? `${ids.length} nodes are named ${node}: use an id` : `No running node ${node}`);
        target.receive({ _msgid: crypto.randomBytes(8).toString('hex'), ...message });
      },
    };
  } catch (error) {
    await stop().catch(() => {});
    throw error;
  }
}
