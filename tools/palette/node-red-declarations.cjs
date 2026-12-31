// Child process of tools/palette.mjs: reads {files: [{name, module, html}]} from standard input, runs the
// editor scripts of Node-RED packs against a stub of the editor, and prints what they register as JSON.
//
// The scripts are other people's code. The parent starts this file with Node's permission model (no
// files, no processes, no workers), an empty environment and a time limit. node:vm alone would not
// contain them, and the permission model does not cover the network.
'use strict';
const vm = require('node:vm');

/** stands for anything of the editor or the page: can be called, constructed and read at any depth */
function anything() {
  return new Proxy(function stub() {}, {
    get(_target, key) {
      if (key === Symbol.toPrimitive) return () => '';
      if (key === Symbol.iterator) return function* none() {};
      if (key === 'length') return 0;
      if (key === 'then') return undefined;
      return anything();
    },
    set: () => true,
    apply: () => anything(),
    construct: () => anything(),
  });
}

/** a JSON copy; functions, stubs and cycles become undefined */
function plain(value, depth = 0) {
  if (value === null || ['string', 'boolean'].includes(typeof value)) return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'object' || depth > 12) return undefined;
  if (Array.isArray(value)) return value.map((entry) => plain(entry, depth + 1) ?? null);
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, plain(entry, depth + 1)]).filter(([, entry]) => entry !== undefined));
}

const text = (value) => (typeof value === 'string' ? value : '');

/** the first paragraph of a node's help, as text */
function firstParagraph(html, type) {
  for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/data-help-name\s*=\s*["']([^"']*)["']/i.exec(attributes)?.[1] !== type) continue;
    const entities = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };
    return (/<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(body)?.[1] ?? '').replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|nbsp);/g, (_all, name) => entities[name]).replace(/\s+/g, ' ').trim().slice(0, 300);
  }
  return '';
}

function describe(type, definition, file) {
  const fields = {};
  for (const [name, field] of Object.entries(definition.defaults ?? {})) {
    const declared = plain(field?.value);
    const value = declared === '_DEFAULT_' ? '' : declared; // Node-RED's editor replaces this mark by a numbered name
    fields[name] = { ...(value !== undefined ? { value } : {}), ...(text(field?.type) ? { ref: field.type } : {}), ...(field?.required === true ? { required: true } : {}),
      // Node-RED accepts an empty reference only when the pack says so, or checks it itself
      ...(text(field?.type) && (field.required === false || typeof field.validate === 'function') ? { optional: true } : {}) };
  }
  const config = definition.category === 'config';
  const label = text(definition.paletteLabel); // a translation key says nothing here
  const ports = (value) => (Number.isInteger(value) && value > 0 ? value : 0);
  return {
    type, title: /^[\w-]+:[\w.-]+$/.test(label) ? type : label || type, category: text(definition.category) || 'other', ...(file.module ? { module: file.module } : {}),
    ...(text(definition.color) ? { color: definition.color } : {}), description: firstParagraph(file.html, type),
    inputs: config ? 0 : ports(definition.inputs), outputs: config ? 0 : ports(definition.outputs), ...(config ? { config: true } : {}),
    ...(definition.credentials ? { credentials: Object.keys(definition.credentials) } : {}), fields,
  };
}

/** runs the scripts of one file; a page global the stub lacks is added, and the file starts again */
function read(file) {
  const scripts = [...file.html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(([, attributes, body]) => body.trim() && (!/\btype\s*=/i.test(attributes) || /type\s*=\s*["']?(text|application)\/javascript/i.test(attributes)))
    .map(([, , body]) => body);
  const globals = { console: { log() {}, info() {}, warn() {}, error() {}, debug() {} }, setTimeout() {}, setInterval() {}, clearTimeout() {}, clearInterval() {}, window: anything(), document: anything() };
  for (let attempt = 0; ; attempt++) {
    const types = [], problems = [];
    let missing = null;
    const translate = (key) => String(key);
    const nodes = new Proxy({ registerType: (type, definition) => {
      if (definition?.category !== 'unknown') types.push(describe(String(type), definition ?? {}, file)); // 'unknown' is how Node-RED shows a missing type
    } }, { get: (target, key) => target[key] ?? anything() });
    const context = vm.createContext({ ...globals, RED: new Proxy({ nodes, _: translate }, { get: (target, key) => target[key] ?? anything() }) });
    for (const script of scripts) {
      try {
        vm.runInContext(script, context, { timeout: 3000 });
      } catch (error) {
        const name = /^([\w$]+) is not defined$/.exec(error?.message ?? '')?.[1];
        if (name && attempt < 60 && !(name in globals)) {
          missing = name;
          break;
        }
        problems.push(`${file.name}: ${String(error?.message ?? error).split('\n')[0].slice(0, 200)}`);
      }
    }
    if (!missing) return { types, problems };
    globals[missing] = anything();
  }
}

/** a default that is new on every start (a webhook address, a key) must not be the same for everyone who uses the list */
function readSteady(file) {
  const { types, problems } = read(file);
  const again = read(file).types;
  types.forEach((entry, i) => {
    for (const [name, field] of Object.entries(entry.fields)) {
      if (JSON.stringify(field.value) !== JSON.stringify(again[i]?.fields[name]?.value)) field.value = '';
    }
  });
  return { types, problems };
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  const results = JSON.parse(input).files.map(readSteady);
  process.stdout.write(JSON.stringify({ types: results.flatMap((result) => result.types), problems: results.flatMap((result) => result.problems) }), () => process.exit(0));
});
