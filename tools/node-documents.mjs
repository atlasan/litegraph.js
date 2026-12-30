#!/usr/bin/env node
// Documents with one node of every type, to check that saved graphs keep loading.
//
//   node tools/node-documents.mjs --capture <bundle.cjs> <file>   writes one with the given bundle
//
// tools/fixtures/node-documents/ holds what a published version saved. Add a file for a new
// version; never regenerate an old one. Used by tools/tests/node-documents.test.mjs.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { withBrowserStubs } from './node-reference.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DOCUMENTS_DIR = path.join(ROOT, 'tools/fixtures/node-documents');

/**
 * A graph with one node of every registered type, saved. Each input is wired to the nearest earlier
 * node whose output fits, so the document has wires of most kinds.
 * @returns {{document: object, failed: string[]}} failed: types that could not be created
 */
export function buildDocument({ LiteGraph, LGraph }) {
    const graph = new LGraph();
    const failed = [];
    const added = [];
    for (const type of Object.keys(LiteGraph.registered_node_types).sort()) {
        const node = LiteGraph.createNode(type);
        if (!node) { failed.push(type); continue; }
        node.pos = [(added.length % 20) * 260, Math.floor(added.length / 20) * 220];
        graph.add(node);
        const wanted = (node.inputs ?? []).length; // wiring may add inputs
        for (let slot = 0; slot < wanted; slot++) {
            if (!node.inputs[slot] || node.inputs[slot].link != null) continue;
            for (let i = added.length - 1; i >= Math.max(0, added.length - 40); i--) {
                const from = (added[i].outputs ?? []).findIndex((output) => LiteGraph.isValidConnection(output.type, node.inputs[slot].type));
                if (from >= 0 && added[i].connect(from, node, slot)) break;
            }
        }
        added.push(node);
    }
    return { document: JSON.parse(JSON.stringify(graph.serialize())), failed };
}

/** Loads a document into a new graph and saves it again. `options` are those of LGraph.configure. */
export function resave({ LGraph }, document, options) {
    const graph = new LGraph();
    graph.configure(structuredClone(document), false, options);
    return { graph, document: JSON.parse(JSON.stringify(graph.serialize())) };
}

/** What `after` lost or changed of `before`, as `path: was, is`. Added keys and trailing entries are not losses. */
export function lossesOf(before, after, at = '') {
    if (Object.is(before, after)) return [];
    if (before && after && typeof before === 'object' && typeof after === 'object' && Array.isArray(before) === Array.isArray(after)) {
        return Object.keys(before).flatMap((key) => lossesOf(before[key], after[key], at ? `${at}.${key}` : key));
    }
    return [`${at}: was ${JSON.stringify(before)}, is ${JSON.stringify(after)}`];
}

/** Losses of two documents, with nodes matched by id and named by type. */
export function documentLosses(before, after) {
    const { nodes, ...rest } = before;
    const found = new Map(after.nodes.map((node) => [node.id, node]));
    return [...lossesOf(rest, after), ...nodes.flatMap((node) => lossesOf(node, found.get(node.id), node.type))];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const at = process.argv.indexOf('--capture');
    if (at < 0 || !process.argv[at + 2]) {
        process.stderr.write('usage: node tools/node-documents.mjs --capture <bundle.cjs> <file>\n');
        process.exit(2);
    }
    for (const level of ['log', 'info', 'debug', 'warn', 'error']) console[level] = () => {};
    new Function(fs.readFileSync(path.join(ROOT, 'vendor/gl-matrix-min.js'), 'utf8')).call(globalThis);
    const bundle = createRequire(import.meta.url)(path.resolve(process.argv[at + 1]));
    const { document, failed } = await withBrowserStubs(() => buildDocument(bundle));
    const { nodes, links, ...rest } = document;
    const lines = (list) => `[\n${list.map((entry) => JSON.stringify(entry)).join(',\n')}\n]`;
    fs.mkdirSync(path.dirname(path.resolve(process.argv[at + 2])), { recursive: true });
    fs.writeFileSync(path.resolve(process.argv[at + 2]), `${JSON.stringify(rest).slice(0, -1)},\n"nodes": ${lines(nodes)},\n"links": ${lines(links)}}\n`);
    process.stdout.write(`${nodes.length} nodes, ${links.length} links${failed.length ? `; not created: ${failed.join(', ')}` : ''}\n`);
    process.exit(0); // library timers must not keep the process alive
}
