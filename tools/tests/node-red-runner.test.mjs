// The Node-RED runner. What needs a real Node-RED runs when NODE_RED_DIR names one (also `ci:local --nodered`).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { assertAllowed, flowTypes, readAllowed } from '../../apps/node-red-runner/policy.mjs';
import { findNodeRed } from '../../apps/node-red-runner/runner.mjs';
import { readFlow } from '../../apps/node-red-runner/index.mjs';

const script = fileURLToPath(new URL('../../apps/node-red-runner/index.mjs', import.meta.url));
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'node-red-runner-test-'));
after(() => fs.rmSync(folder, { recursive: true, force: true }));
const file = (name, content) => {
  const place = path.join(folder, name);
  fs.writeFileSync(place, typeof content === 'string' ? content : JSON.stringify(content));
  return place;
};
/** runs the command to its end, by itself: a timer or a server left behind would fail here */
const run = (args, env = {}, during) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [script, ...args], { env: { ...process.env, NODE_RED_ALLOW: '', NODE_RED_ALLOW_BUN: '1', ...env } });
  const result = { out: '', err: '' };
  const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`did not end\n${result.out}${result.err}`)); }, 30000);
  child.stdout.on('data', (data) => { result.out += data; during?.(result, child); });
  child.stderr.on('data', (data) => { result.err += data; });
  child.on('close', (code) => { clearTimeout(timer); resolve({ ...result, code, events: result.out.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line)) }); });
});

const tab = { id: 't', type: 'tab', label: 'Flow' };
const node = (id, type, rest = {}, wires = []) => ({ id, type, z: 't', name: id, x: 100, y: 100, ...rest, wires: wires.map((to) => [to].flat()) });
const debug = (id) => node(id, 'debug', { active: true, tosidebar: true, complete: 'payload', targetType: 'msg' });
const fn = (id, func, wires) => node(id, 'function', { func, outputs: wires.length, initialize: '', finalize: '', libs: [] }, wires);

test('types are listed and refused by name until they are allowed', () => {
  const flow = [tab, { id: 's', type: 'subflow', name: 'S' }, { id: 'i', type: 'subflow:s', z: 't' }, { id: 'x', type: 'exec', z: 's' }, { id: 'y', type: 'exec', z: 't', d: true }, { id: 'f', type: 'function', z: 't' }, { id: 'o', type: 'subflow:gone', z: 't' }];
  assert.deepEqual([...flowTypes(flow)], [['exec', 2], ['function', 1], ['subflow:gone', 1]]);
  assert.throws(() => assertAllowed(flow, readAllowed('')), /exec \(2\), function \(1\), subflow:gone \(1\).*--allow "exec,function,subflow:gone" or NODE_RED_ALLOW/);
  assert.throws(() => assertAllowed(flow, readAllowed('function, subflow:gone')), /not allowed: exec \(2\)\./);
  assertAllowed(flow, readAllowed(['function,exec', 'subflow:gone']));
  assertAllowed(flow, readAllowed('*'));
  assert.throws(() => assertAllowed([{ id: 'a', type: 'a\u001b[2Jb' }], new Set()), /a\?\[2Jb/);
  for (const wrong of [{}, null, [null], [{ id: 1, type: 'x' }]]) assert.throws(() => flowTypes(wrong), /not a Node-RED flow/);
});

test('the command refuses before it looks for Node-RED, and explains what is missing', async () => {
  const flow = file('flow.json', [tab, debug('out')]);
  const none = { NODE_RED_DIR: folder };
  const [refused, absent, types, wrong, bad] = await Promise.all([run([flow], none), run([flow, '--allow', 'debug'], none), run([flow, '--types'], none), run([flow, '--port', 'x'], none), run([file('bad.json', '{')], none)]);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /not allowed: debug \(1\)/);
  assert.equal(absent.code, 1);
  assert.match(absent.err, /Node-RED was not found in .*--node-red <folder> or NODE_RED_DIR/);
  assert.deepEqual([types.code, types.out], [0, 'debug  1\n']);
  assert.equal(wrong.code, 2);
  assert.match(bad.err, /not valid JSON/);
});

test('on Bun it refuses, and says how to run it anyway', async () => {
  const { runFlows } = await import('../../apps/node-red-runner/runner.mjs');
  const real = Object.getOwnPropertyDescriptor(process.versions, 'bun');
  if (!real) Object.defineProperty(process.versions, 'bun', { value: '1.5.0', configurable: true });
  try {
    const flow = [tab, debug('out')], options = { allow: 'debug', nodeRed: folder };
    await assert.rejects(runFlows(flow, options), /does not work correctly on Bun.*--allow-bun or NODE_RED_ALLOW_BUN=1/);
    await assert.rejects(runFlows(flow, { ...options, allowBun: true }), /Node-RED was not found/);
  } finally { if (!real) delete process.versions.bun; }
});

test('a LiteGraph file gives its Node-RED nodes, and says what stays behind', async () => {
  const { convertText, loadLibrary } = await import('../convert-graph.mjs');
  const library = await loadLibrary();
  const flow = [tab, fn('f', 'return msg;', ['out']), debug('out')];
  const document = JSON.parse(convertText(library, JSON.stringify(flow), {}).text);
  library.restore();
  document.nodes.push({ id: 99, type: 'basic/const', pos: [0, 0], size: [100, 30], flags: {}, order: 9, mode: 0, properties: {} });
  const warnings = [];
  assert.deepEqual(await readFlow(file('document.json', document), (text) => warnings.push(text)), flow);
  assert.match(warnings.join('\n'), /1 node\(s\) of this file are not Node-RED nodes/);
  await assert.rejects(readFlow(file('empty.json', { nodes: [], links: [], version: 0.4 })), /no Node-RED nodes/);
});

let installed = null;
try { installed = process.env.NODE_RED_DIR && findNodeRed(process.env.NODE_RED_DIR).folder; } catch { /* the test below is skipped */ }
const live = (name, body) => test(name, { skip: process.versions.bun ? 'Node-RED does not work correctly on Bun' : installed ? false : 'NODE_RED_DIR names no Node-RED' }, body);
const values = (result, name) => result.events.filter((event) => event.kind === 'debug' && event.name === name).map((event) => event.value);
const start = (name, flow, args = [], env = {}, during) => run([file(name, flow), '--allow', '*', '--json', ...args], { NODE_RED_DIR: installed, ...env }, during);

live('messages, status, errors, links and closing', async () => {
  const flow = [tab,
    fn('in', "node.status({ text: 'got ' + msg.payload }); node.on('close', () => node.warn('closed')); setInterval(() => {}, 50); if (msg.payload === 0) throw new Error('zero'); msg.payload *= 2; return msg;", [['call']]),
    node('call', 'link call', { links: ['li'], linkType: 'static', timeout: '5' }, [['out']]),
    node('li', 'link in', { links: [] }, [['plus']]), fn('plus', 'msg.payload += 1; return msg;', [['back']]), node('back', 'link out', { mode: 'return', links: [] }),
    node('caught', 'catch', { scope: null, uncaught: false }, [['reason']]), fn('reason', 'msg.payload = msg.error.message; return msg;', [['errors']]), debug('errors'),
    node('seen', 'status', { scope: ['in'] }, [['text']]), fn('text', 'msg.payload = msg.status.text; return msg;', [['states']]), debug('states'),
    node('done', 'complete', { scope: ['plus'], uncaught: false }, [['ends']]), debug('ends'), debug('out')];
  const result = await start('events.json', flow, ['--send', 'in={"payload":4}', '--send', 'in={"payload":0}', '--for', '0.5']);
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(values(result, 'out'), ['9']); // Node-RED gives a debug value as text, with its format
  assert.match(String(values(result, 'errors')), /zero/);
  assert.deepEqual(values(result, 'states').slice(0, 2), ['got 4', 'got 0']);
  assert.deepEqual(values(result, 'ends'), ['9']);
  assert.ok(result.events.some((event) => event.kind === 'status' && event.name === 'in' && event.text === 'got 4'));
  assert.ok(result.events.some((event) => event.kind === 'log' && event.level === 'warn' && event.text === 'closed'));
});

live('subflows with their environment, encrypted credentials, and context kept in a folder', async () => {
  const key = crypto.createHash('sha256').update('pass').digest();
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-ctr', key, iv);
  const secret = iv.toString('hex') + cipher.update(JSON.stringify({ i: { TOKEN: 'abc' } }), 'utf8', 'base64') + cipher.final('base64');
  const flow = [{ ...tab, env: [{ name: 'BASE', value: '10', type: 'num' }] },
    { id: 's', type: 'subflow', name: 'S', env: [{ name: 'BY', value: '2', type: 'num' }, { name: 'TOKEN', type: 'cred' }], in: [{ x: 0, y: 0, wires: [{ id: 'sf' }] }], out: [{ x: 9, y: 0, wires: [{ id: 'sf', port: 0 }] }] },
    { ...fn('sf', "const n = (flow.get('$parent.n') || 0) + 1; flow.set('$parent.n', n); return { payload: [msg.payload * env.get('BY') + env.get('BASE'), env.get('TOKEN'), n] };", [[]]), z: 's' },
    node('i', 'subflow:s', { env: [{ name: 'BY', value: '3', type: 'num' }, { name: 'TOKEN', type: 'cred' }] }, [['json']]), node('json', 'json', { property: 'payload', action: 'str', pretty: false }, [['out']]), debug('out')];
  const args = ['--credentials', file('cred.json', { $: secret }), '--context-dir', path.join(folder, 'context'), '--send', 'i={"payload":1}', '--for', '0.3'];
  const env = { NODE_RED_CREDENTIAL_SECRET: 'pass' };
  assert.deepEqual(values(await start('sub.json', flow, args, env), 'out'), ['[13,"abc",1]']);
  assert.deepEqual(values(await start('sub.json', flow, args, env), 'out'), ['[13,"abc",2]']);
  const plain = await start('sub.json', flow, ['--credentials', file('plain.json', { i: { TOKEN: 'xyz' } }), '--send', 'i={"payload":1}', '--for', '0.3']);
  assert.deepEqual(values(plain, 'out'), ['[13,"xyz",1]']);
  assert.deepEqual(plain.events.filter((event) => event.kind === 'log' && event.level !== 'info'), []);
  assert.match((await start('sub.json', flow, args)).err, /encrypted: give their key in NODE_RED_CREDENTIAL_SECRET/);
});

live('HTTP nodes answer on the port, and Ctrl+C ends the run', async () => {
  const flow = [tab, node('http', 'http in', { url: '/hello', method: 'get' }, [['say']]), fn('say', "msg.payload = 'hi ' + msg.req.query.name; return msg;", [['reply']]), node('reply', 'http response', { statusCode: '' })];
  let answer;
  const result = await start('http.json', flow, ['--port', '0'], {}, (soFar, child) => {
    const url = soFar.out.match(/http:\/\/127\.0\.0\.1:\d+\//);
    if (url && !answer) answer = fetch(`${url[0]}hello?name=you`).then((response) => response.text()).finally(() => child.kill('SIGINT'));
  });
  assert.equal(await answer, 'hi you');
  assert.equal(result.code, 0);
});

live('a pack installed in a user folder gives its nodes, once their type is allowed', async () => {
  const user = path.join(folder, 'user-with-pack'), pack = path.join(user, 'node_modules', 'node-red-contrib-fixture');
  fs.mkdirSync(pack, { recursive: true });
  fs.writeFileSync(path.join(user, 'package.json'), JSON.stringify({ private: true, dependencies: { 'node-red-contrib-fixture': '1.0.0' } }));
  fs.writeFileSync(path.join(pack, 'package.json'), JSON.stringify({ name: 'node-red-contrib-fixture', version: '1.0.0', 'node-red': { nodes: { twice: 'twice.js' } } }));
  fs.writeFileSync(path.join(pack, 'twice.js'), "module.exports = (RED) => RED.nodes.registerType('twice', function (config) { RED.nodes.createNode(this, config); this.on('input', (msg, send, done) => { msg.payload *= config.by; send(msg); done(); }); });");
  fs.writeFileSync(path.join(pack, 'twice.html'), "<script type=\"text/javascript\">RED.nodes.registerType('twice', { category: 'function', defaults: { by: { value: 2 } }, inputs: 1, outputs: 1 });</script>");
  const flow = [tab, node('in', 'twice', { by: 3 }, [['out']]), debug('out')];
  const args = ['--user-dir', user, '--send', 'in={"payload":7}', '--for', '0.3'];
  const result = await start('pack.json', flow, args);
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(values(result, 'out'), ['21']);
  const refused = await run([file('pack.json', flow), '--allow', 'debug', ...args], { NODE_RED_DIR: installed });
  assert.equal(refused.code, 1);
  assert.match(refused.err, /not allowed: twice \(1\)/);
});

live('unknown types and missing modules stop the start; flows of a user folder do not run', async () => {
  const userDir = path.join(folder, 'user');
  fs.mkdirSync(userDir);
  const other = JSON.stringify([tab, node('go', 'inject', { props: [{ p: 'payload' }], payload: 'other', payloadType: 'str', once: true, onceDelay: 0.1 }, [['out']]), debug('out')]);
  for (const name of ['flows.json', `flows_${os.hostname()}.json`]) fs.writeFileSync(path.join(userDir, name), other);
  const before = fs.readdirSync(userDir);
  const [unknown, module, own] = await Promise.all([
    start('unknown.json', [tab, node('a', 'no such node')]),
    start('module.json', [tab, { ...fn('f', 'return msg;', [[]]), libs: [{ var: 'x', module: 'no-such-module-here' }] }]),
    start('own.json', [tab, debug('out')], ['--user-dir', userDir, '--for', '0.5']),
  ]);
  assert.deepEqual([unknown.code, module.code, own.code], [1, 1, 0]);
  assert.match(unknown.err, /has no node for: no such node\. .*--user-dir/);
  assert.match(module.err, /missing-modules: no-such-module-here/);
  assert.deepEqual(values(own, 'out'), []);
  assert.deepEqual(fs.readdirSync(userDir), before);
});
