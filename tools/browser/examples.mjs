#!/usr/bin/env node
// Local examples-library capture and workability audit. Uses the repository's Firefox driver.
import fs from 'node:fs/promises';
import path from 'node:path';
import { findFirefox, launchFirefox } from './firefox-bidi.mjs';
import { createEditorApp } from '../../apps/editor/server.js';

const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const output = path.resolve(option('--output', '.lg/example-captures'));
const only = option('--only', '').split(',').filter(Boolean);
const mobile = args.includes('--mobile');
const shortcuts = args.includes('--shortcuts');
const page = option('--page', 'editor_build.html');
if (!['editor_build.html', 'index.html', 'editor_mobile.html', 'editor_debug.html', 'editor_event_based.html'].includes(page)) throw new Error(`Unknown editor page: ${page}`);
const found = findFirefox();
if (!found.executable) throw new Error(found.reason);
await fs.mkdir(output, { recursive: true });
const server = createEditorApp().listen(0, '127.0.0.1');
await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
const report = { page, viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, examples: [], errors: [] };
try {
    browser = await launchFirefox(found);
    await browser.send('session.subscribe', { events: ['log.entryAdded', 'network.responseCompleted'] });
    browser.onEvent(({ method, params }) => {
        if (method === 'log.entryAdded' && (params.type === 'javascript' || params.level === 'error')) report.errors.push(params.text);
        if (method === 'network.responseCompleted' && params.response.status >= 400 && params.request.url.startsWith(origin) && !params.request.url.endsWith('/favicon.ico')) report.errors.push(`HTTP ${params.response.status}: ${params.request.url.slice(origin.length)}`);
    });
    const { contexts } = await browser.send('browsingContext.getTree');
    const context = contexts[0].context;
    await browser.send('browsingContext.setViewport', { context, viewport: report.viewport });
    const evaluate = async (expression) => {
        const result = await browser.send('script.evaluate', { expression: `(async () => JSON.stringify(await (${expression})))()`, target: { context }, awaitPromise: true });
        if (result.type === 'exception') throw new Error(result.exceptionDetails.text);
        return JSON.parse(result.result.value);
    };
    const wait = async (expression) => {
        const end = Date.now() + 15000;
        while (!await evaluate(expression)) {
            if (Date.now() > end) throw new Error(`Timed out: ${expression}`);
            await new Promise(resolve => setTimeout(resolve, 50));
        }
    };
    const capture = async (name) => {
        const { data } = await browser.send('browsingContext.captureScreenshot', { context });
        await fs.writeFile(path.join(output, `${name}.png`), Buffer.from(data, 'base64'));
    };
    await browser.send('browsingContext.navigate', { context, url: `${origin}/editor/${page}`, wait: 'complete' });
    await wait(`!!document.querySelector('[data-example="essentials-bypass"]')`);
    await capture('editor-empty');
    const manifest = await evaluate(`(await fetch('examples/index.json')).json()`);
    const hidden = new Set(manifest.categories.filter(c => c.hidden).map(c => c.id));
    const entries = manifest.examples.filter(e => !hidden.has(e.category) && (!only.length || only.includes(e.id)));
    const unknown = only.filter(id => !entries.some(entry => entry.id === id));
    if (unknown.length) throw new Error(`Unknown or hidden example IDs: ${unknown.join(', ')}`);
    for (const entry of entries) {
        const errorStart = report.errors.length;
        // Open the actual picker and choose its button; the normal loader and framing run.
        await evaluate(`(() => { const button = [...document.querySelectorAll('[data-example]')].find(b => b.dataset.example === ${JSON.stringify(entry.id)}); for (let p = button.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true; button.click(); return true; })()`);
        await wait(`document.querySelector('.lg-example-help summary')?.textContent === ${JSON.stringify(entry.title)}`);
        const state = await evaluate(`(async () => {
            graph.stop();
            const needs = ${JSON.stringify(entry.needs ?? [])};
            let executionError = null;
            if (!needs.length && !${JSON.stringify(!!entry.missingNode)}) { try { graph.runStep(1); } catch (error) { executionError = error.message; } }
            graphcanvas.draw(true, true);
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const canvas = graphcanvas.canvas.getBoundingClientRect();
            const help = document.querySelector('.lg-example-help').getBoundingClientRect();
            const nodes = graph._nodes.map(n => { const b = n.getBounding(); const p = graphcanvas.ds.convertOffsetToCanvas([b[0], b[1]]); return { id:n.id, type:n.type, x:p[0], y:p[1], width:b[2]*graphcanvas.ds.scale, height:b[3]*graphcanvas.ds.scale }; });
            return { nodes, scale:graphcanvas.ds.scale, executionError, execution:${JSON.stringify(entry.missingNode ? 'intentional missing node' : (entry.needs?.length ? 'requires service or device' : 'one step'))}, skippedExecution:needs, canvas:{width:canvas.width,height:canvas.height}, help:{x:help.x-canvas.x,y:help.y-canvas.y,width:help.width,height:help.height}, toolbarOverflow:document.documentElement.scrollWidth > innerWidth };
        })()`);
        await capture(entry.id);
        report.examples.push({ id: entry.id, ...state, errors: report.errors.slice(errorStart) });
        console.log(`${entry.id}: ${state.nodes.length} nodes${state.executionError ? ` FAIL ${state.executionError}` : ''}`);
    }
    if (shortcuts) {
        report.shortcuts = await evaluate(`(async () => {
            const panel = graphcanvas.showKeyboardShortcuts();
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const bounds = panel.getBoundingClientRect();
            return { rows: panel.querySelectorAll('.lg-shortcut-row').length,
                focused: document.activeElement?.classList.contains('lg-shortcut-search'),
                withinViewport: bounds.left >= 0 && bounds.right <= innerWidth && bounds.top >= 0 && bounds.bottom <= innerHeight };
        })()`);
        await capture('keyboard-shortcuts');
    }
} finally {
    await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
}
console.log(`Examples: ${report.examples.length}; page errors: ${report.errors.length}; captures: ${output}`);
if (report.errors.length || report.examples.some(e => e.executionError) ||
    (report.shortcuts && (!report.shortcuts.rows || !report.shortcuts.focused || !report.shortcuts.withinViewport))) process.exitCode = 1;
