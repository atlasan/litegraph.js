#!/usr/bin/env node
// Builds the editor demos authored in tools/examples/demos/*.mjs into apps/editor/examples/ and
// merges their entries into apps/editor/examples/index.json (existing ids are updated in place, new
// ones are placed after the last example of their category).
//
//   npm run examples:build                 every demo
//   npm run examples:build -- counter-panel strings      only these ids
//
// Runs against src/ with the editor's defaults that matter for authoring (one link per event output)
// and the editor's demo nodes, like tools/tests/examples.test.mjs. Then refresh the snapshot:
//   UPDATE_EXAMPLE_SNAPSHOTS=1 node --test tools/tests/examples.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { withBrowserStubs } from '../node-reference.mjs';
import { DemoBuilder } from './builder.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EXAMPLES = path.join(ROOT, 'apps/editor/examples');
const DEMOS = path.join(ROOT, 'tools/examples/demos');

for (const level of ['log', 'info', 'debug', 'warn']) console[level] = () => {};
new Function(fs.readFileSync(path.join(ROOT, 'vendor/gl-matrix-min.js'), 'utf8')).call(globalThis);
const { LiteGraph } = await import('../../src/litegraph.js');
const { LGraph } = await import('../../src/lgraph.js');
LiteGraph.initialize();
for (const file of ['base', 'events', 'interface', 'input', 'math', 'math3d', 'strings', 'lists', 'logic', 'graphics',
    'midi', 'audio', 'network', 'objects', 'libraries', 'html', 'watch', 'litegraph_nodes', 'libraries/socketio', 'others']) {
    await import(`../../src/nodes/${file}.js`);
}
await import('../../apps/editor/js/demos.js');
await LiteGraph.LibraryManager.ready;
LiteGraph.allow_multi_output_for_events = false; // as in apps/editor/js/defaults.js

const specs = [];
for (const name of fs.readdirSync(DEMOS).filter((f) => f.endsWith('.mjs')).sort()) {
    const mod = await import(pathToFileURL(path.join(DEMOS, name)).href);
    specs.push(...mod.default);
}
const only = process.argv.slice(2);
const chosen = only.length ? specs.filter((s) => only.includes(s.id)) : specs;
if (only.length && chosen.length !== only.length) throw new Error(`unknown demo id in ${only.join(', ')}`);

/** A stable document id per demo, so rebuilding does not churn the files. */
const stableId = (id) => {
    const h = crypto.createHash('sha1').update(`litegraph-example:${id}`).digest('hex');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const ENTRY_FIELDS = ['id', 'file', 'title', 'description', 'category', 'profile', 'flow', 'tags', 'packs', 'level', 'needs', 'guide'];
const manifestPath = path.join(EXAMPLES, 'index.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

for (const spec of chosen) {
    const data = await withBrowserStubs(() => {
        const b = new DemoBuilder(LiteGraph, LGraph, { execution: spec.execution ?? 'ancestors', width: spec.width });
        spec.build(b, LiteGraph);
        const doc = b.build();
        for (const w of b.warnings) process.stderr.write(`${spec.id}: ${w}\n`);
        b.graph.clear();
        return doc;
    });
    data.id = stableId(spec.id);
    data.revision = 0;
    // ids of subgraphs and their slots are random when made; numbered ones keep the file as it was
    const random = new Map();
    const stable = JSON.parse(JSON.stringify(data).replace(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g, (id) => {
        if (!random.has(id)) random.set(id, stableId(`${spec.id}/${random.size}`));
        return random.get(id);
    }));
    data.extra = { ...(data.extra ?? {}), workflowName: spec.title };
    const file = path.join(EXAMPLES, spec.file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(stable, null, 1) + '\n');

    const entry = Object.fromEntries(ENTRY_FIELDS.filter((k) => spec[k] !== undefined).map((k) => [k, spec[k]]));
    const at = manifest.examples.findIndex((ex) => ex.id === spec.id);
    if (at >= 0) manifest.examples[at] = entry;
    else {
        let last = -1;
        manifest.examples.forEach((ex, i) => {
            if (ex.category === spec.category) last = i;
        });
        manifest.examples.splice(last >= 0 ? last + 1 : manifest.examples.length, 0, entry);
    }
    process.stdout.write(`built ${spec.id} → ${path.relative(ROOT, file)} (${data.nodes.length} nodes, ${data.groups.length} groups)\n`);
}
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
