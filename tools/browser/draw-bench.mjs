#!/usr/bin/env node
// Draw-cost benchmark in a real Firefox (WebDriver BiDi): how long a canvas redraw, a pan step and
// a pointer move take on a large graph, with and without the bundled extensions and reroutes.
//
//   node tools/browser/draw-bench.mjs [--base <git ref>] [--budget <ratio>] [--runs <n>]
//
// Uses the local build (`npm run build`, .lg/local-build/build). --base also measures the milestone
// bundle committed at that ref (for example v0.18.3-rc.3). Times depend on the machine, so the
// budget is a ratio: every case may cost at most <ratio> times the core-only case of the same zoom
// (default 1.25). Exit code 1 when a case is over budget. Not part of the gate: timings are noisy.
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findFirefox, freePort, launchFirefox } from './firefox-bidi.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const base = option('--base', null);
const budget = Number(option('--budget', 1.25));
const runs = Math.max(1, Number(option('--runs', 3)));
const dev = path.join(root, '.lg/local-build/build');
if (!existsSync(path.join(dev, 'litegraph.extensions.mini.js'))) {
    console.error('No local build with the extensions module. Run `npm run build` first.');
    process.exit(2);
}
const baseDir = base ? mkdtempSync(path.join(os.tmpdir(), 'lg-draw-bench-')) : null;
if (base) {
    writeFileSync(path.join(baseDir, 'litegraph.mini.js'), execFileSync('git', ['-C', root, 'show', `${base}:build/litegraph.mini.js`], { maxBuffer: 64 * 1024 * 1024 }));
}
const files = (url) => {
    const name = url.pathname.split('/').filter(Boolean);
    if (url.pathname === '/bench.html') return path.join(root, 'tools/browser/draw-bench.html');
    if (name[0] === 'dev' && name.length === 2) return path.join(dev, name[1]);
    if (name[0] === 'base' && name.length === 2 && baseDir) return path.join(baseDir, name[1]);
    return null;
};
const server = createServer((req, res) => {
    const file = files(new URL(req.url, 'http://localhost'));
    if (!file || !existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html' : 'text/javascript', 'cache-control': 'no-store' });
    res.end(readFileSync(file));
});
const port = await freePort();
await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));

const cases = [
    ...(base ? [{ label: `${base} core`, query: 'lib=base&scale=0.35', zoom: 0.35 }] : []),
    { label: 'core', query: 'lib=dev&scale=0.35', zoom: 0.35, reference: true },
    { label: 'core + extensions', query: 'lib=dev&ext=1&scale=0.35', zoom: 0.35 },
    { label: 'core + extensions + reroutes', query: 'lib=dev&ext=1&reroutes=1&scale=0.35', zoom: 0.35 },
    ...(base ? [{ label: `${base} core`, query: 'lib=base&scale=1', zoom: 1 }] : []),
    { label: 'core', query: 'lib=dev&scale=1', zoom: 1, reference: true },
    { label: 'core + reroutes', query: 'lib=dev&reroutes=1&scale=1', zoom: 1 },
    { label: 'core + extensions', query: 'lib=dev&ext=1&scale=1', zoom: 1 },
    { label: 'core + extensions + reroutes', query: 'lib=dev&ext=1&reroutes=1&scale=1', zoom: 1 },
];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const browser = await launchFirefox({ ...findFirefox() });
const errors = [];
browser.onEvent(({ method, params }) => {
    if (method === 'log.entryAdded' && (params.type === 'javascript' || params.level === 'error')) errors.push(params.text);
});
let over = 0;
try {
    await browser.send('session.subscribe', { events: ['log.entryAdded'] });
    const { contexts } = await browser.send('browsingContext.getTree', {});
    const context = contexts[0].context;
    await browser.send('browsingContext.setViewport', { context, viewport: { width: 1600, height: 1000 } });
    const rows = [];
    for (const c of cases) {
        const results = [];
        for (let k = 0; k < runs; k++) {
            await browser.send('browsingContext.navigate', { context, url: `http://127.0.0.1:${port}/bench.html?${c.query}&k=${k}`, wait: 'complete' });
            let result = null;
            for (let i = 0; i < 600 && !result; i++) {
                await delay(100);
                const r = await browser.send('script.evaluate', { expression: 'JSON.stringify(window.result ?? null)', target: { context }, awaitPromise: false });
                result = JSON.parse(r.result.value ?? 'null');
            }
            if (!result) throw new Error(`no result for ${c.label} (zoom ${c.zoom})`);
            results.push(result);
        }
        const best = (key) => Math.min(...results.map((r) => r[key]));
        rows.push({ ...c, nodes: results[0].nodes, links: results[0].links, reroutes: results[0].reroutes,
            full: best('full'), back: best('back'), front: best('front'), pan: best('pan'), move: best('move') });
    }
    const table = rows.map((row) => {
        const reference = rows.find((r) => r.reference && r.zoom === row.zoom);
        const ratio = row.full / reference.full;
        const isOver = !row.reference && !row.label.startsWith(base ?? '\u0000') && ratio > budget;
        if (isOver) over++;
        return { case: row.label, zoom: row.zoom, nodes: row.nodes, links: row.links, reroutes: row.reroutes,
            'redraw ms': row.full.toFixed(2), 'background ms': row.back.toFixed(2), 'nodes ms': row.front.toFixed(2),
            'pan ms': row.pan.toFixed(2), 'pointer move ms': row.move.toFixed(3), 'vs core': ratio.toFixed(2) + (isOver ? ' OVER' : '') };
    });
    console.table(table);
    console.log(`budget: at most ${budget}× the core redraw at the same zoom; ${over ? over + ' over' : 'all within'}`);
    if (errors.length) console.log('page errors:', errors.slice(0, 5));
} finally {
    await browser.close();
    server.close();
    if (baseDir) rmSync(baseDir, { recursive: true, force: true });
}
process.exit(over ? 1 : 0);
