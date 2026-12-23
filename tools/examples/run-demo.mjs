#!/usr/bin/env node
// Runs built demos headless and prints what their result nodes show: a quick behavior check while
// authoring. Steps the graph, presses every linked Button `presses` times, steps again.
//
//   node tools/examples/run-demo.mjs basics/button_counter.json [more files] [--presses 3] [--steps 30]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withBrowserStubs } from '../node-reference.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
    const i = args.indexOf(name); if (i < 0) return fallback; const v = Number(args[i + 1]); args.splice(i, 2); return v;
};
const presses = opt('--presses', 2), steps = opt('--steps', 30);
const logs = [];
console.log = console.info = (...a) => logs.push(a.map(String).join(' '));
console.debug = () => {};
new Function(fs.readFileSync(path.join(ROOT, 'vendor/gl-matrix-min.js'), 'utf8')).call(globalThis);
const { LiteGraph } = await import('../../src/litegraph.js');
const { LGraph } = await import('../../src/lgraph.js');
LiteGraph.initialize();
for (const file of ['base', 'events', 'interface', 'input', 'math', 'math3d', 'strings', 'logic', 'graphics',
    'midi', 'audio', 'network', 'objects', 'libraries', 'html', 'watch', 'litegraph_nodes', 'libraries/socketio', 'others']) {
    await import(`../../src/nodes/${file}.js`);
}
await import('../../apps/editor/js/demos.js');
await LiteGraph.LibraryManager.ready;
const show = (v) => {
    try {
        return typeof v === 'object' && v !== null ? JSON.stringify(Array.isArray(v) || ArrayBuffer.isView(v) ? Array.from(v).slice(0, 8) : v).slice(0, 120) : String(v);
    } catch {
        return String(v);
    }
};
for (const file of args) {
    await withBrowserStubs(() => {
        const graph = new LGraph();
        graph.configure(JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/editor/examples', file), 'utf8')));
        const problems = [];
        graph.events.on('node-error', (e) => problems.push((e.detail ?? e).error?.message));
        graph.catch_errors = true;
        let t = 1000; LiteGraph.getTime = () => t;
        graph.starttime = graph.last_update_time = t;
        for (let i = 0; i < steps; i++) {
            t += 16; graph.runStep(1);
        }
        for (let p = 0; p < presses; p++) {
            for (const b of graph._nodes.filter((n) => n.type === 'widget/button' && n.outputs?.[0]?.links?.length)) b.triggerSlot(0);
            for (let i = 0; i < 3; i++) {
                t += 16; graph.runStep(1);
            }
        }
        process.stdout.write(`\n== ${file} (${graph._nodes.length} nodes)\n`);
        for (const n of graph._nodes) {
            if (!/watch|progress|widget\/text|plot|graphics\/frame/.test(n.type)) continue;
            const input = (n.inputs ?? []).find((i) => i.link != null && !LiteGraph.ExecutionEngine.isEventType(i.type));
            const value = input ? graph.links[input.link]?.data : (n.value ?? n.properties.value);
            process.stdout.write(`  ${n.title}: ${show(value)}\n`);
        }
        if (logs.length) process.stdout.write(`  console: ${logs.splice(0).slice(0, 12).join(' | ')}\n`);
        if (problems.length) process.stdout.write(`  ERRORS: ${problems.join('; ')}\n`);
        graph.clear();
    });
}
