#!/usr/bin/env node
// Browser smoke test (USE-09): loads apps/editor/editor_build.html in a headless Firefox through
// WebDriver BiDi and drives it with real pointer and key input: two nodes linked by dragging, a
// node drag, a reroute added from the link menu and dragged, a search box insert with Enter, then
// undo step by step. Every step checks the graph; any page error or failed request fails the run.
// Skips (exit 0) when no Firefox is found. Usage: npm run check:browser [-- --verbose]
// Settings: LG_FIREFOX (the executable), LG_BROWSER_SMOKE=0 (skip), LG_BROWSER_SMOKE=require
// (no Firefox is a failure). Plan: agents/plans/2026-11-25-browser-smoke.md.
import { findFirefox, launchFirefox } from './firefox-bidi.mjs';
import { createEditorApp } from '../../apps/editor/server.js';

const PAGE = '/editor/editor_build.html';
const BLANK = '/__browser-smoke/blank.html';
const VIEWPORT = { width: 1280, height: 800 };
const TOTAL_TIMEOUT_MS = 180000;
const verbose = process.argv.includes('--verbose');
const env = process.env;

const say = (line) => console.log(line);
const debug = (line) => { if (verbose) console.log(`  # ${line}`); };
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- page side ----------

/** Installed in the page once: graph snapshots and graph-to-viewport coordinates. */
const PAGE_HELPER = `(async () => {
    const { LiteGraph } = await import('/src/litegraph.js');
    const round = (v) => Math.round(v);
    const links = () => { const l = graph.links; return (l instanceof Map ? [...l.values()] : Object.values(l ?? {})).filter(Boolean); };
    window.__lgSmoke = {
        LiteGraph,
        links,
        snapshot() {
            return {
                nodes: graph._nodes.map((n) => ({ id: n.id, type: n.type, pos: [round(n.pos[0]), round(n.pos[1])] })).sort((a, b) => a.id - b.id),
                links: links().map((l) => ({ id: l.id, from: [l.origin_id, l.origin_slot], to: [l.target_id, l.target_slot], parentId: l.parentId ?? null })).sort((a, b) => a.id - b.id),
                reroutes: [...(graph.reroutes?.values?.() ?? [])].map((r) => ({ id: r.id, pos: [round(r.pos[0]), round(r.pos[1])], parentId: r.parentId ?? null })).sort((a, b) => a.id - b.id),
            };
        },
        toClient(x, y) {
            const rect = graphcanvas.canvas.getBoundingClientRect();
            const offset = graphcanvas.ds.convertOffsetToCanvas([x, y]);
            return [round(rect.left + offset[0]), round(rect.top + offset[1])];
        },
        node(id) { return graph.getNodeById(id); },
        /** where a drag ending at v lands: snapped to the grid when the editor aligns to it, else rounded */
        snap(v) {
            const grid = graph.config?.align_to_grid || graphcanvas.align_to_grid ? LiteGraph.CANVAS_GRID_SIZE : 0;
            return v.map((x) => (grid ? grid * Math.round(x / grid) : Math.round(x)));
        },
        frame() { return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); },
    };
    return true;
})()`;

/** Loads the built bundles as modules in the page and runs a small graph with each. */
const BUNDLE_CHECK = `(async () => {
    const out = {};
    const core = await import('/build/litegraph.js');
    for (const name of ['LiteGraph', 'LGraph', 'LGraphNode', 'LGraphCanvas', 'LLink']) if (!core[name]) throw new Error('build/litegraph.js: no export ' + name);
    out.core = typeof core.LiteGraph.createNode;
    const full = await import('/build/litegraph.full.js');
    const LG = full.LiteGraph;
    const graph = new full.LGraph();
    const a = LG.createNode('basic/const');
    const b = LG.createNode('basic/watch');
    if (!a || !b) throw new Error('build/litegraph.full.js: basic/const or basic/watch is not registered');
    graph.add(a); graph.add(b);
    a.setProperty?.('value', 42);
    if (!a.connect(0, b, 0)) throw new Error('build/litegraph.full.js: connect failed');
    graph.runStep(1);
    out.full = { types: Object.keys(LG.registered_node_types).length, value: b.value ?? b.properties?.value ?? null };
    return JSON.stringify(out);
})()`;

// ---------- the run ----------

class StepFailure extends Error {}
const expect = (condition, message) => { if (!condition) throw new StepFailure(message); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const near = (a, b, tolerance = 1) => Math.abs(a[0] - b[0]) <= tolerance && Math.abs(a[1] - b[1]) <= tolerance;

async function main() {
    if (env.LG_BROWSER_SMOKE === '0') { say('browser smoke: skipped: LG_BROWSER_SMOKE=0'); return 0; }
    const found = findFirefox(env);
    if (!found.executable) {
        if (found.configured) { say(`browser smoke: FAIL: ${found.reason}`); return 1; }
        if (env.LG_BROWSER_SMOKE === 'require') { say(`browser smoke: FAIL: ${found.reason} (LG_BROWSER_SMOKE=require)`); return 1; }
        say(`browser smoke: skipped: ${found.reason}`);
        return 0;
    }

    const app = createEditorApp();
    // a blank page for the bundle check: the bundles share one global LiteGraph with the editor page
    app.get(BLANK, (_req, res) => res.type('html').send('<!doctype html><meta charset="utf-8"><title>bundles</title>'));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    const origin = `http://127.0.0.1:${server.address().port}`;
    let browser = null;
    const pageErrors = [];
    const results = [];
    let failed = false;

    const watchdog = setTimeout(() => {
        say(`browser smoke: FAIL: the run took more than ${TOTAL_TIMEOUT_MS / 1000} s`);
        Promise.resolve(browser?.close()).finally(() => process.exit(1));
    }, TOTAL_TIMEOUT_MS);

    try {
        debug(`firefox: ${found.executable}${found.snap ? ' (snap)' : ''}`);
        const started = Date.now();
        browser = await launchFirefox({ ...found, log: (line) => debug(`firefox: ${line}`) });
        debug(`firefox ${browser.capabilities.browserVersion} ready in ${Date.now() - started} ms`);

        // requests that have not finished: id -> tab, so a step can leave a page without cancelling them
        const pending = new Map();
        const settled = async (tab) => {
            for (const end = Date.now() + 15000; [...pending.values()].includes(tab) && Date.now() < end;) await new Promise((resolve) => { setTimeout(resolve, 50); });
        };
        browser.onEvent(({ method, params }) => {
            if (method === 'network.beforeRequestSent') pending.set(params.request.request, params.context);
            else if (method === 'network.responseCompleted' || method === 'network.fetchError') pending.delete(params.request.request);
            if (method === 'log.entryAdded') {
                const text = params.text ?? params.args?.map((arg) => arg.value).join(' ') ?? '';
                debug(`page ${params.type}/${params.level}: ${text.slice(0, 300)}`);
                if (params.type === 'javascript' || params.level === 'error') {
                    const where = params.stackTrace?.callFrames?.[0];
                    pageErrors.push(`${params.type === 'javascript' ? 'uncaught' : 'console.error'}: ${text}${where ? ` (${where.url}:${where.lineNumber + 1})` : ''}`);
                }
            } else if (method === 'network.responseCompleted') {
                const { url } = params.request;
                const { status } = params.response;
                if (status >= 400 && url.startsWith(origin) && !url.endsWith('/favicon.ico')) pageErrors.push(`HTTP ${status}: ${url.slice(origin.length)}`);
            } else if (method === 'network.fetchError') {
                const { url } = params.request;
                // Firefox may request the implicit favicon and cancel it on tab navigation.
                if (url.startsWith(origin) && !url.endsWith('/favicon.ico')) pageErrors.push(`request failed: ${url.slice(origin.length)}: ${params.errorText}`);
            }
        });
        await browser.send('session.subscribe', { events: ['log.entryAdded', 'network.beforeRequestSent', 'network.responseCompleted', 'network.fetchError'] });
        const { contexts } = await browser.send('browsingContext.getTree', {});
        const context = contexts[0].context;
        await browser.send('browsingContext.setViewport', { context, viewport: VIEWPORT });

        // ----- page helpers -----
        const evaluate = async (expression) => {
            const response = await browser.send('script.evaluate', { expression, target: { context }, awaitPromise: true, resultOwnership: 'none' });
            if (response.type === 'exception') throw new StepFailure(`page script threw: ${response.exceptionDetails.text}`);
            return response.result;
        };
        const json = async (expression) => {
            const result = await evaluate(`(async () => JSON.stringify(await (${expression})))()`);
            return result.value === undefined ? undefined : JSON.parse(result.value);
        };
        const frame = () => evaluate('__lgSmoke.frame()');
        const snapshot = () => json('__lgSmoke.snapshot()');
        const toClient = (pos) => json(`__lgSmoke.toClient(${pos[0]}, ${pos[1]})`);
        const waitFor = async (expression, what, timeoutMs = 5000) => {
            const until = Date.now() + timeoutMs;
            for (;;) {
                const value = await json(expression);
                if (value) return value;
                if (Date.now() > until) throw new StepFailure(`timed out waiting for ${what}`);
                await delay(50);
            }
        };
        const perform = async (actions) => {
            await browser.send('input.performActions', { context, actions });
            await frame();
        };
        const mouse = (list) => perform([{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: list }]);
        const move = (at, duration = 0) => ({ type: 'pointerMove', x: at[0], y: at[1], duration, origin: 'viewport' });
        const drag = (from, to, steps = 8) => mouse([
            move(from), { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 30 },
            ...Array.from({ length: steps }, (_, i) => move([Math.round(from[0] + ((to[0] - from[0]) * (i + 1)) / steps), Math.round(from[1] + ((to[1] - from[1]) * (i + 1)) / steps)], 16)),
            { type: 'pause', duration: 30 }, { type: 'pointerUp', button: 0 },
        ]);
        const click = (at) => mouse([move(at), { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 20 }, { type: 'pointerUp', button: 0 }]);
        const rightClick = (at) => mouse([move(at), { type: 'pointerDown', button: 2 }, { type: 'pointerUp', button: 2 }]);
        const doubleClick = (at) => mouse([
            move(at), { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }, { type: 'pause', duration: 60 },
            { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 },
        ]);
        const keys = (list) => perform([{ type: 'key', id: 'keyboard', actions: list }]);
        const type = (text) => keys([...text].flatMap((value) => [{ type: 'keyDown', value }, { type: 'keyUp', value }]));
        const ENTER = '';
        const CONTROL = '';
        // a human pause: longer than CanvasPointer.double_click_time (300 ms), so the next press on the
        // canvas is not read as the second half of a double click with the previous one
        const pause = () => delay(400);
        const ctrl = (value) => keys([{ type: 'keyDown', value: CONTROL }, { type: 'keyDown', value }, { type: 'keyUp', value }, { type: 'keyUp', value: CONTROL }]);

        // ----- the steps -----
        const states = []; // snapshot after each undoable step, newest last
        let constId = null;
        let watchId = null;
        let insertedType = null;

        const step = async (name, body) => {
            if (failed) { results.push({ name, status: 'skip' }); say(`skip - ${name}`); return; }
            const errorsBefore = pageErrors.length;
            const t0 = Date.now();
            try {
                const detail = await body();
                await frame();
                await delay(50); // late log events
                const errors = pageErrors.slice(errorsBefore);
                expect(errors.length === 0, `page errors:\n    ${errors.join('\n    ')}`);
                results.push({ name, status: 'pass' });
                say(`ok - ${name}${detail ? `: ${detail}` : ''} (${Date.now() - t0} ms)`);
            } catch (error) {
                failed = true;
                results.push({ name, status: 'fail' });
                say(`FAIL - ${name}: ${error instanceof StepFailure ? error.message : error.stack ?? error.message}`);
                const extra = pageErrors.slice(errorsBefore);
                if (extra.length && !(error instanceof StepFailure && /^page errors/.test(error.message))) say(`  page errors:\n    ${extra.join('\n    ')}`);
                try { say(`  graph: ${JSON.stringify(await snapshot())}`); } catch { /* the page may be gone */ }
            }
        };

        await step(`load ${PAGE}`, async () => {
            await browser.send('browsingContext.navigate', { context, url: origin + '/', wait: 'complete' }, 60000);
            await waitFor('typeof window.graph === "object" && typeof window.graphcanvas === "object" && graphcanvas.canvas.width > 0', 'the editor (window.graph, window.graphcanvas)', 15000);
            await evaluate(PAGE_HELPER);
            expect(await json(`location.pathname === ${JSON.stringify(PAGE)} && __lgSmoke.LiteGraph.actionHistory_enabled &&
                __lgSmoke.LiteGraph.properties_allow_input_binding && __lgSmoke.LiteGraph.properties_allow_output_binding`),
            'the root must open the full editor with undo and property bindings');
            expect(await json(`document.querySelector('.lg-editor-switch')?.getAttribute('href') === 'editor_legacy.html'`),
                'the current toolbar must link to the restored legacy editor');
            const state = await snapshot();
            expect(state.nodes.length === 0 && state.links.length === 0, `expected an empty graph, got ${state.nodes.length} nodes and ${state.links.length} links`);
            return `Firefox ${browser.capabilities.browserVersion}`;
        });

        await step('built bundles load and run (build/litegraph.js, build/litegraph.full.js)', async () => {
            // in a tab of its own: the full bundle registers every node type into the global
            // LiteGraph, and the editor page would then instantiate them (auto_load_slot_types)
            const { context: tab } = await browser.send('browsingContext.create', { type: 'tab', background: true });
            let result;
            try {
                await browser.send('browsingContext.navigate', { context: tab, url: origin + BLANK, wait: 'complete' });
                const response = await browser.send('script.evaluate', { expression: BUNDLE_CHECK, target: { context: tab }, awaitPromise: true, resultOwnership: 'none' });
                if (response.type === 'exception') throw new StepFailure(`bundle check threw: ${response.exceptionDetails.text}`);
                result = JSON.parse(response.result.value);
            } finally {
                await browser.send('browsingContext.close', { context: tab }).catch(() => {});
            }
            expect(result.full.value === 42, `basic/watch got ${JSON.stringify(result.full.value)} from basic/const, expected 42`);
            return `${result.full.types} node types in the full bundle`;
        });

        await step('create two nodes', async () => {
            [constId, watchId] = await json(`(() => {
                const { LiteGraph } = __lgSmoke;
                const a = LiteGraph.createNode('basic/const'); a.pos = [100, 140]; graph.add(a);
                const b = LiteGraph.createNode('basic/watch'); b.pos = [460, 160]; graph.add(b);
                graphcanvas.setDirty(true, true);
                return [a.id, b.id];
            })()`);
            const state = await snapshot();
            expect(state.nodes.length === 2, `expected 2 nodes, got ${state.nodes.length}`);
            states.push(state);
        });

        await step('pan with Space after clicking Play without stopping the graph', async () => {
            const play = await json(`(() => {
                const r = document.querySelector('#playnode_button').getBoundingClientRect();
                return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)];
            })()`);
            await click(play);
            await waitFor("document.querySelector('#playnode_button').dataset.running === 'true'", 'playback');
            const start = await toClient([140, 125]);
            const next = [start[0] + 30, start[1] + 10];
            await mouse([move(start)]);
            const offset = () => json('Array.from(graphcanvas.ds.offset)');
            const cursor = () => json('getComputedStyle(graphcanvas.canvas).cursor');
            const before = await offset();
            await keys([{ type: 'keyDown', value: ' ' }]);
            const hand = await cursor();
            await mouse([move(next)]);
            const moved = await offset();
            await keys([{ type: 'keyUp', value: ' ' }]);
            expect(await json("document.querySelector('#playnode_button').dataset.running === 'true'"), 'Space stopped playback');
            await keys([{ type: 'keyDown', value: ' ' }]);
            await mouse([{ type: 'pointerDown', button: 0 }, move([next[0] + 20, next[1] + 20], 100)]);
            const held = await cursor();
            await mouse([{ type: 'pointerUp', button: 0 }]);
            const dragged = await offset();
            await keys([{ type: 'keyUp', value: ' ' }]);
            await mouse([move(start)]);
            expect(await json("document.querySelector('#playnode_button').dataset.running === 'true'"), 'Space stopped playback');
            expect(hand === 'grab' && held === 'grabbing' && !(await cursor()).startsWith('grab'), 'missing or stuck pan cursor');
            expect(same(moved, [before[0] + 30, before[1] + 10]) && same(dragged, [moved[0] + 20, moved[1] + 20]) &&
                same(await offset(), dragged) && same(await snapshot(), states[0]), 'Space should move only the view until keyup');
            await click(play);
            await evaluate('graphcanvas.ds.reset(); graphcanvas.setDirty(true, true)');
        });

        await step('link them by dragging output to input', async () => {
            const [from, to] = await json(`[Array.from(__lgSmoke.node(${constId}).getConnectionPos(false, 0)), Array.from(__lgSmoke.node(${watchId}).getConnectionPos(true, 0))]`);
            await drag(await toClient(from), await toClient(to));
            const state = await snapshot();
            expect(state.links.length === 1, `expected 1 link, got ${state.links.length}`);
            const [link] = state.links;
            expect(same(link.from, [constId, 0]) && same(link.to, [watchId, 0]), `the link goes ${JSON.stringify(link.from)} -> ${JSON.stringify(link.to)}`);
            states.push(state);
        });

        await step('drag a node by its title', async () => {
            const [pos, titleHeight] = await json(`[Array.from(__lgSmoke.node(${watchId}).pos), __lgSmoke.LiteGraph.NODE_TITLE_HEIGHT]`);
            const grab = [pos[0] + 40, pos[1] - titleHeight / 2];
            const delta = [120, 160];
            await drag(await toClient(grab), await toClient([grab[0] + delta[0], grab[1] + delta[1]]));
            const state = await snapshot();
            const moved = state.nodes.find((n) => n.id === watchId).pos;
            const target = await json(`__lgSmoke.snap([${pos[0] + delta[0]}, ${pos[1] + delta[1]}])`);
            expect(same(moved, target), `node at ${JSON.stringify(moved)}, expected ${JSON.stringify(target)}`);
            expect(same(state.nodes.find((n) => n.id === constId).pos, states.at(-1).nodes.find((n) => n.id === constId).pos), 'the other node moved too');
            states.push(state);
        });

        await step('add a reroute from the link menu', async () => {
            const center = await waitFor('(() => { const l = __lgSmoke.links()[0]; return l?._pos ? [l._pos[0], l._pos[1]] : null; })()', 'the link center marker');
            await click(await toClient(center));
            const entry = await waitFor(`(() => {
                const item = [...document.querySelectorAll('.litecontextmenu .litemenu-entry')].find((e) => e.textContent.trim() === 'Add reroute');
                if (!item) return null;
                const r = item.getBoundingClientRect();
                const at = [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)];
                // the menu ignores the pointer for its first 100 ms (pointer-events: none)
                return item.contains(document.elementFromPoint(at[0], at[1])) ? at : null;
            })()`, 'the link menu with "Add reroute"');
            await click(entry);
            const state = await snapshot();
            expect(state.reroutes.length === 1, `expected 1 reroute, got ${state.reroutes.length}`);
            expect(state.links[0].parentId === state.reroutes[0].id, `the link's parentId is ${state.links[0].parentId}, the reroute is ${state.reroutes[0].id}`);
            expect(await json('!document.querySelector(".litecontextmenu")'), 'the link menu stayed open');
            states.push(state);
        });

        await step('drag the reroute', async () => {
            const before = await json('Array.from(graph.reroutes.values().next().value.pos)');
            const delta = [-40, 110];
            await pause(); // the reroute sits where the link center was clicked
            await drag(await toClient(before), await toClient([before[0] + delta[0], before[1] + delta[1]]));
            const state = await snapshot();
            const pos = state.reroutes[0]?.pos;
            const target = await json(`__lgSmoke.snap([${before[0] + delta[0]}, ${before[1] + delta[1]}])`);
            expect(pos && same(pos, target), `reroute at ${JSON.stringify(pos)}, expected ${JSON.stringify(target)}`);
            expect(same(state.nodes, states.at(-1).nodes), 'nodes moved with the reroute');
            states.push(state);
        });

        await step('search box: double click, type, insert with Enter', async () => {
            const at = [180, 520];
            await pause();
            await doubleClick(await toClient(at));
            await waitFor('!!document.querySelector(".litesearchbox input")', 'the search box');
            const focused = await json('document.activeElement === document.querySelector(".litesearchbox input")');
            expect(focused, `the search input does not have the focus (focus on ${await json('document.activeElement?.tagName + "." + document.activeElement?.className')})`);
            await type('watch');
            await delay(400); // the result list refreshes after the last key (LiteGraph.Search.Debounce, 60 ms)
            insertedType = await waitFor(`(() => {
                const item = document.querySelector('.litesearchbox .lite-search-item.selected') ?? document.querySelector('.litesearchbox .lite-search-item');
                return item ? unescape(item.dataset.type) : null;
            })()`, 'search results');
            await keys([{ type: 'keyDown', value: ENTER }, { type: 'keyUp', value: ENTER }]);
            await waitFor('!document.querySelector(".litesearchbox")', 'the search box to close');
            const state = await snapshot();
            expect(state.nodes.length === 3, `expected 3 nodes, got ${state.nodes.length}`);
            const added = state.nodes.find((n) => !states.at(-1).nodes.some((m) => m.id === n.id));
            expect(added?.type === insertedType, `inserted ${added?.type}, the first result was ${insertedType}`);
            expect(near(added.pos, at, 40), `inserted at ${JSON.stringify(added.pos)}, expected near ${JSON.stringify(at)}`);
            states.push(state);
            return added.type;
        });

        const labels = ['the search insert', 'the reroute drag', 'the reroute', 'the node drag', 'the link'];
        await step(`undo with Ctrl+Z, ${labels.length} times`, async () => {
            await pause();
            await click(await toClient([900, 700])); // empty canvas: gives the canvas the key focus
            expect(same(await snapshot(), states.at(-1)), 'a click on empty canvas changed the graph');
            for (let i = 0; i < labels.length; i++) {
                await ctrl('z');
                const expected = states[states.length - 2 - i];
                const state = await snapshot();
                expect(same(state, expected), `undo ${i + 1} (${labels[i]}):\n    got      ${JSON.stringify(state)}\n    expected ${JSON.stringify(expected)}`);
            }
        });

        await step('dismiss node search by X or outside click', async () => {
            const open = async () => {
                await doubleClick(await toClient([180, 520]));
                await waitFor('!!document.querySelector(".litesearchbox input")', 'node search to open');
            };
            await evaluate('__lgSmoke.LiteGraph.search_hide_on_mouse_leave = true');
            await open();
            await waitFor('!!document.querySelector(".litesearchbox .lite-search-item")', 'search results');
            expect(await json(`__lgSmoke.LiteGraph.getNodeDefinition('features/widgets')?.hidden &&
                ![...document.querySelectorAll('.litesearchbox .lite-search-item')].some(item => item.textContent.startsWith('features/'))`),
            'editor demo helpers should load but stay out of search');
            const closeAt = await json(`(() => {
                const button = document.querySelector('.litesearchbox button[aria-label="Close node search"]');
                const rect = button.getBoundingClientRect();
                return [Math.round(rect.x + rect.width / 2), Math.round(rect.y + rect.height / 2)];
            })()`);
            await mouse([move(closeAt), move([12, 12])]);
            await delay(1350);
            expect(await json('!!document.querySelector(".litesearchbox")'), 'pointer exit must leave search open');
            await click(closeAt);
            expect(await json('!document.querySelector(".litesearchbox")'), 'clicking X must close search');
            await open();
            await evaluate(`(() => {
                const button = document.createElement('button');
                button.id = 'search-outside-target';
                button.textContent = 'Outside';
                button.style.cssText = 'position:fixed;top:5px;right:5px;z-index:10000';
                document.body.append(button);
            })()`);
            await click([1250, 15]);
            expect(await json('!document.querySelector(".litesearchbox") && document.activeElement.id === "search-outside-target"'),
                'clicking outside should close search and let the target take focus');
            await evaluate('document.getElementById("search-outside-target").remove()');
        });

        await step('name an output, bind by name and select two wires across their paths', async () => {
            const slot = async (id, input) => toClient(await json(`(() => {
                const [x, y] = __lgSmoke.node(${id}).getConnectionPos(${input}, 0);
                return [x + (${input} ? 2 : -2), y];
            })()`));
            const choose = async prefix => click(await waitFor(`(() => {
                const entry = [...document.querySelectorAll('.litecontextmenu .litemenu-entry')]
                    .find(el => el.textContent.trim().startsWith(${JSON.stringify(prefix)}));
                if (!entry) return null;
                const r = entry.getBoundingClientRect();
                const at = [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)];
                return entry.contains(document.elementFromPoint(...at)) ? at : null;
            })()`, prefix));
            await rightClick(await slot(constId, false));
            await choose('Name output');
            await waitFor('graphcanvas.prompt_box?.querySelector("input") === document.activeElement', 'the output name field');
            await type('gain');
            await type(ENTER);
            await rightClick(await slot(watchId, true));
            await choose('Connect by name');
            await choose('gain');
            await waitFor('__lgSmoke.links().length === 1 && __lgSmoke.links()[0].hidden', 'a hidden named link');
            await evaluate(`(() => {
                const sink = __lgSmoke.LiteGraph.createNode('basic/watch');
                sink.pos = [460, 360];
                graph.add(sink);
                __lgSmoke.node(${constId}).connect(0, sink, 0);
                graphcanvas.canvas.focus();
            })()`);
            const alt = '\uE00A';
            await keys([{ type: 'keyDown', value: alt }, { type: 'keyDown', value: 'l' },
                { type: 'keyUp', value: 'l' }, { type: 'keyUp', value: alt }]);
            await waitFor('graphcanvas.visible_links.length === 2', 'both wires after Alt+L');
            await keys([{ type: 'keyDown', value: CONTROL }, { type: 'keyDown', value: alt }]);
            try {
                await drag(await toClient([300, 100]), await toClient([370, 440]));
            } finally {
                await keys([{ type: 'keyUp', value: alt }, { type: 'keyUp', value: CONTROL }]);
            }
            expect(await json('graphcanvas.selectedItems.length === 2 && __lgSmoke.links().every(l => graphcanvas.isItemSelected(l))'),
                'the marquee should select exactly the two links');
            await type('\uE017'); // Delete
            expect((await snapshot()).links.length === 0, 'Delete should remove both wires');
            await ctrl('z');
            expect((await snapshot()).links.length === 2, 'one undo should restore both wires');
            await keys([{ type: 'keyDown', value: alt }, { type: 'keyDown', value: 'l' },
                { type: 'keyUp', value: 'l' }, { type: 'keyUp', value: alt }]);
        });

        const chooseDemo = (id) => evaluate(`(() => {
            const button = document.querySelector('[data-example=${id}]');
            for (let section = button.closest('details'); section; section = section.parentElement.closest('details')) {
                section.open = true;
            }
            const confirm = window.confirm;
            window.confirm = () => true;
            try { button.click(); } finally { window.confirm = confirm; }
        })()`);
        await step('load and frame successive demos', async () => {
            await waitFor('document.querySelector("[data-example=essentials-boolean-toggle]") !== null', 'the Demo manifest');
            await chooseDemo('replace-legacy-node');
            await waitFor("!!document.querySelector('#missing-nodes-panel')", 'the missing-node report');
            await evaluate("graphcanvas.showExecutionNotice('Previous workflow notice')");
            await evaluate('graphcanvas.ds.offset.set([100000, 100000])');
            await chooseDemo('essentials-boolean-toggle');
            await waitFor(`graph._nodes.length === 3 && graph._nodes[0].type === 'basic/boolean' &&
                graphcanvas.visible_nodes.length === 3 && document.querySelector('.lg-example-help summary')?.textContent === 'Boolean: value and toggle action'`,
            'the boolean demo and guide');
            expect(await json("!document.querySelector('#missing-nodes-panel') && !document.querySelector('.litegraph-execution-notice')"),
                'old missing-node reports and notices must close when switching workflows');
            const demoControl = (selector, text) => waitFor(`(() => {
                const item = [...document.querySelectorAll(${JSON.stringify(selector)})].find((node) => node.textContent === ${JSON.stringify(text)});
                if (!item) return null;
                item.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                const rect = item.getBoundingClientRect();
                const at = [Math.round(rect.left + rect.width / 2), Math.round(rect.top + rect.height / 2)];
                return item.contains(document.elementFromPoint(...at)) ? at : null;
            })()`, text);
            await click(await demoControl('.lg-demo-menu > summary', 'Workflows'));
            if (!await json('document.querySelector("[data-folder=demos]").open')) await click(await demoControl('.lg-demo-list > details > summary', 'Demos'));
            await click(await demoControl('.lg-demo-list details details > summary', 'Flows'));
            await click(await demoControl('.lg-demo-list details details > summary', 'Dataflow'));
            await click(await demoControl('[data-example=values-math]', 'Calculator board'));
            await waitFor(`graph._nodes.length === 30 && graphcanvas.visible_nodes.length === 30 &&
                document.querySelector('.lg-example-help summary')?.textContent === 'Calculator board'`,
            'the replacement math demo and guide');
        });

        await step('keep lesson controls clear of the guide at desktop, phone and high DPI', async () => {
            for (const [width, height, dpr] of [[1280, 800, 1], [390, 844, 1], [1280, 800, 2]]) {
                await browser.send('browsingContext.setViewport', { context, viewport: { width, height }, devicePixelRatio: dpr });
                await chooseDemo('essentials-widget-input');
                await waitFor("document.querySelector('.lg-example-help summary')?.textContent === 'Widget input: linked value'", 'the widget lesson');
                await frame();
                const layout = await json(`(() => {
                    const c = graphcanvas.canvas.getBoundingClientRect();
                    const h = document.querySelector('.lg-example-help').getBoundingClientRect();
                    const controls = ['#playnode_button', '#playstepnode_button', '.lg-demo-menu > summary'].map(selector => {
                        const el = document.querySelector(selector), r = el.getBoundingClientRect();
                        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
                    });
                    return { separate:c.right <= h.left || c.bottom <= h.top, controls,
                        size:Math.abs(c.width - graphcanvas.cssWidth) < 1 && Math.abs(c.height - graphcanvas.cssHeight) < 1,
                        ratio:graphcanvas.pixel_ratio === devicePixelRatio };
                })()`);
                expect(layout.separate && layout.controls.every(Boolean) && layout.size && layout.ratio, `lesson layout at ${width}, DPR ${dpr}: ${JSON.stringify(layout)}`);
                await evaluate("document.querySelector('#playstepnode_button').click()");
                expect(await json("graph._nodes.find(n => n.type === 'basic/watch').value") === 7, 'linked widget did not execute');
            }
            await browser.send('browsingContext.setViewport', { context, viewport: VIEWPORT, devicePixelRatio: 1 });
            await frame();
        });

        await step('paste a Node-RED flow from the canvas menu dialog and copy it back equal', async () => {
            await chooseDemo('other-editors');
            await waitFor("document.querySelector('.lg-example-help summary')?.textContent === 'Graphs of other node editors'", 'the other editors lesson');
            const result = await json(`(async () => {
                const lg = __lgSmoke.LiteGraph, wait = (ms) => new Promise((done) => setTimeout(done, ms));
                const flow = document.querySelector('.lg-example-help ol li').textContent.replace(/^[^\\[]*/, '');
                const before = graph._nodes.length;
                lg.commands.execute('litegraph.interop.paste', lg.commands.contextFor(graphcanvas));
                const panel = document.getElementById('interop-import-panel');
                const area = panel.querySelector('textarea');
                area.value = flow;
                area.dispatchEvent(new Event('input'));
                await wait(400);
                const report = panel.querySelector('.interop-report').textContent;
                [...panel.querySelectorAll('button')].find((button) => button.textContent === 'Add to graph').click();
                const added = graph._nodes.length - before;
                lg.menus.collect('canvas', { canvas: graphcanvas, graph }).find((entry) => entry?.content === 'Copy as Node-RED…').callback();
                const copy = document.getElementById('interop-export-panel');
                const text = copy.querySelector('textarea').value;
                copy.close();
                const sorted = (value) => JSON.stringify(JSON.parse(value).map((entry) => Object.entries(entry).sort()));
                return { report, added, equal: sorted(text) === sorted(flow) };
            })()`);
            expect(result.added === 2 && result.equal && result.report.startsWith('Node-RED: 2 nodes, 1 wire'), `Node-RED round trip: ${JSON.stringify(result)}`);
        });

        await step('Ctrl+V: a Node-RED flow, then the newer LiteGraph copy; text fields and dropped files', async () => {
            const flow = '[{"id":"k1","type":"inject","name":"Keyed","x":100,"y":60,"wires":[["k2"]]},{"id":"k2","type":"debug","name":"Out","x":300,"y":60,"wires":[]}]';
            const kinds = () => json('graph._nodes.map(node => node.type)');
            await evaluate(`(() => {
                const area = Object.assign(document.createElement('textarea'), { id: 'smoke-clip', value: ${JSON.stringify(flow)} });
                document.body.appendChild(area);
                area.focus(); area.select();
            })()`);
            await ctrl('c');
            const before = await kinds();
            await evaluate('graphcanvas.canvas.focus()');
            await ctrl('v');
            await waitFor(`graph._nodes.length === ${before.length + 2}`, 'the flow pasted with Ctrl+V');
            expect(same((await kinds()).slice(-2), ['interop/node-red', 'interop/node-red']), 'Ctrl+V should add Node-RED nodes');
            const native = await json(`(() => {
                const node = graph._nodes.find(entry => !entry.type.startsWith('interop/'));
                graphcanvas.selectNodes([node]);
                return node.type;
            })()`);
            await ctrl('c');
            await ctrl('v');
            await waitFor(`graph._nodes.length === ${before.length + 3}`, 'the newer LiteGraph copy');
            expect((await kinds()).at(-1) === native, 'the newest copy should win over the older flow');
            await evaluate("(() => { const area = document.getElementById('smoke-clip'); area.value = ''; area.focus(); })()");
            await ctrl('v');
            await waitFor("document.getElementById('smoke-clip').value.includes('litegraph_fragment')", 'the copy as text in a field');
            await evaluate("document.getElementById('smoke-clip').remove()");
            expect((await kinds()).length === before.length + 3, 'pasting in a text field must not change the graph');
            const drop = `(name, text) => {
                const data = new DataTransfer(), box = graphcanvas.canvas.getBoundingClientRect();
                data.items.add(new File([text], name, { type: 'application/json' }));
                graphcanvas.canvas.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.x + 20, clientY: box.bottom - 20 }));
            }`;
            await evaluate(`(${drop})('flows.json', ${JSON.stringify(flow)})`);
            await waitFor("document.getElementById('interop-import-panel')?.textContent.includes('2 nodes, 1 wire')", 'the dialog for a dropped flow');
            await evaluate("[...document.querySelectorAll('#interop-import-panel button')].find(button => button.textContent === 'Replace graph').click()");
            expect(same(await kinds(), ['interop/node-red', 'interop/node-red']), 'Replace graph should leave only the dropped flow');
            await evaluate(`(${drop})('own.json', JSON.stringify({ nodes: [{ id: 1, type: 'basic/const', pos: [60, 80] }], links: [], groups: [], version: 0.4 }))`);
            await waitFor("graph._nodes.length === 1 && graph._nodes[0].type === 'basic/const'", 'a dropped LiteGraph file opened as before');
        });

        await step('paste a Flowise flow from the canvas menu dialog and copy it back equal', async () => {
            const result = await json(`(async () => {
                const lg = __lgSmoke.LiteGraph, wait = (ms) => new Promise((done) => setTimeout(done, ms));
                const node = (id, x, inputs, params, output) => ({ id, type: 'customNode', position: { x, y: 80 }, width: 300, height: 200,
                    data: { id, name: id.split('_')[0], label: id.split('_')[0], type: 'Tool', inputParams: params, inputAnchors: inputs, inputs: { size: 3 }, outputs: {}, outputAnchors: [output] } });
                const from = 'loader_0-output-loader-Tool', to = 'store_0-input-docs-Tool';
                const flow = { nodes: [
                    node('loader_0', 0, [], [{ name: 'size', label: 'Size', type: 'number', id: 'loader_0-input-size-number' }], { id: from, name: 'loader', label: 'Loader', type: 'Tool' }),
                    node('store_0', 500, [{ name: 'docs', label: 'Docs', type: 'Tool', id: to }], [], { id: 'store_0-output-store-Tool', name: 'store', label: 'Store', type: 'Tool' }),
                ], edges: [{ id: 'w', source: 'loader_0', target: 'store_0', sourceHandle: from, targetHandle: to, type: 'buttonedge' }] };
                const before = graph._nodes.length;
                lg.commands.execute('litegraph.interop.paste', lg.commands.contextFor(graphcanvas));
                const panel = document.getElementById('interop-import-panel');
                const area = panel.querySelector('textarea');
                area.value = JSON.stringify(flow);
                area.dispatchEvent(new Event('input'));
                await wait(400);
                const report = panel.querySelector('.interop-report').textContent;
                [...panel.querySelectorAll('button')].find((button) => button.textContent === 'Add to graph').click();
                const added = graph._nodes.slice(before).map((entry) => entry.type);
                lg.menus.collect('canvas', { canvas: graphcanvas, graph }).find((entry) => entry?.content === 'Copy as Flowise…').callback();
                const copy = document.getElementById('interop-export-panel');
                const text = copy.querySelector('textarea').value;
                copy.close();
                return { report, added, equal: JSON.stringify(JSON.parse(text)) === JSON.stringify(flow) };
            })()`);
            expect(result.equal && same(result.added, ['interop/flowise', 'interop/flowise']) && result.report.startsWith('Flowise: 2 nodes, 1 wire'),
                `Flowise round trip: ${JSON.stringify(result)}`);
        });

        await step('cover the active editor extensions with guided workflows', async () => {
            const coverage = await json(`(async () => {
                const manifest = await (await fetch('examples/index.json')).json();
                const registered = __lgSmoke.LiteGraph.extensions.list().sort();
                const covered = [...new Set(manifest.examples.flatMap(example => example.guide?.extensions ?? []))].sort();
                return { registered, covered };
            })()`);
            expect(coverage.registered.length > 0 && same(coverage.registered, coverage.covered),
                `extension guide coverage: ${JSON.stringify(coverage)}`);
            await chooseDemo('reroutes');
            await waitFor(`graph.reroutes.size === 2 && graphcanvas.visible_nodes.length === 2 &&
                document.querySelector('.lg-example-help ol li') !== null`, 'the reroute guide and graph');
            await chooseDemo('groups-and-layout');
            await waitFor(`graph._groups.some(group => group.title === 'Move this group by its title') &&
                document.querySelector('.lg-example-help summary')?.textContent === 'Groups, keyboard and layout'`, 'the group lesson');
            await evaluate('graphcanvas.canvas.focus()');
            const alt = '\uE00A';
            await keys([{ type: 'keyDown', value: alt }, { type: 'keyDown', value: 'j' },
                { type: 'keyUp', value: 'j' }, { type: 'keyUp', value: alt }]);
            await waitFor('document.activeElement?.matches(".lg-jump input")', 'Jump search');
            await type('move this');
            await type(ENTER);
            expect(await json("graphcanvas.selectedItems.includes(graph._groups.find(group => group.title === 'Move this group by its title'))"),
                'Jump should select the matching group');
            await chooseDemo('linked-widget');
            await waitFor(`graph.subgraphs.size === 1 &&
                document.querySelector('.lg-example-help summary')?.textContent === 'Linked subgraphs and promoted widgets'`, 'the linked subgraph lesson');
            await evaluate("document.querySelector('#playstepnode_button').click()");
            const watched = await json("graph._nodes.filter(node => node.type === 'basic/watch').map(node => node.value)");
            expect(same(watched, [7, 3]), `linked subgraph outputs: ${JSON.stringify(watched)}`);
            await chooseDemo('replace-legacy-node');
            await waitFor(`document.querySelector('#missing-nodes-panel')?.textContent.includes('html/dom_selector') &&
                document.querySelector('.lg-example-help summary')?.textContent === 'Node packs and missing-node repair'`,
                'the replacement guide and missing-nodes panel');
            await evaluate(`[...document.querySelectorAll('#missing-nodes-panel button')]
                .find(button => button.textContent === 'Replace 1 node').click()`);
            expect(await json(`graph.getMissingNodes().length === 0 && graph._nodes.some(node =>
                node.type === 'html/dom_selector' && node.inputs[0].link != null)`), 'the replacement should retain the selector link');
            await evaluate("document.querySelector('#missing-nodes-panel').close()");
            await evaluate('graphcanvas.closePanels(); graphcanvas.canvas.focus()');
            await ctrl('z');
            expect(await json("graph.getMissingNodes().some(entry => entry.type === 'jquery/select')"), 'undo restores the missing node');
        });

        await step('edit a selection, find a problem and trace a run in the tool panels', async () => {
            const altKey = async (value) => {
                const alt = '\uE00A';
                await evaluate('graphcanvas.canvas.focus()');
                await keys([{ type: 'keyDown', value: alt }, { type: 'keyDown', value }, { type: 'keyUp', value }, { type: 'keyUp', value: alt }]);
            };
            await chooseDemo('edit-check-trace');
            await waitFor("graph._nodes.some(node => node.title === 'Read the settings')", 'the panels lesson');
            await evaluate("graphcanvas.selectNodes(graph._nodes.filter(node => node.title.startsWith('Price')))");
            await altKey('i');
            await waitFor("document.querySelector('#selection-panel [data-property=\"precision\"].lg-mixed') !== null", 'the selection panel with a mixed value');
            const revision = await json('graph.revision');
            await evaluate("document.querySelector('#selection-panel [data-property=\"precision\"] .lg-mixed-chip').click()");
            expect(same(await json("[graph._nodes.filter(node => node.title.startsWith('Price')).map(node => node.properties.precision), graph.revision]"), [[0, 0, 0], revision + 1]),
                'one shared edit should be one step');
            await evaluate("document.querySelector('#stepnode_button, #playstepnode_button').click(); graph._nodes.find(node => node.title === 'Read the settings').parse()");
            await altKey('p');
            await waitFor("document.querySelector('#problems-panel .lg-problem')?.textContent.includes('not valid JSON')", 'the problem with the broken text');
            await evaluate("document.querySelector('#problems-panel .lg-problem .lg-link-btn').click()");
            expect(await json("Object.values(graphcanvas.selected_nodes).map(node => node.title).join() === 'Read the settings'"), 'the problem should lead to its node');
            await altKey('t');
            await waitFor("document.querySelector('#trace-panel') !== null && document.querySelector('#problems-panel') === null", 'the trace panel in the place of the problems');
            await evaluate("[...document.querySelectorAll('#trace-panel button')].find(button => button.textContent === 'Record').click(); graph.runStep()");
            await waitFor("[...document.querySelectorAll('#trace-panel .lg-trace-node')].some(row => row.textContent.includes('Total'))", 'the traced nodes');
            await altKey('t');
            expect(await json("document.querySelector('#trace-panel') === null && !graphcanvas.tool_panel"), 'the key should close the trace panel');
        });

        await step('open and leave a subgraph with event and numeric inputs', async () => {
            await evaluate("graph.load('examples/wip_testing/testingSubgraph.JSON')");
            await waitFor("graph._nodes.some(node => node.type === 'graph/subgraph')", 'the Subgraph demo');
            const inputs = await json(`(() => {
                const inner = graph._nodes.find(node => node.type === 'graph/subgraph').subgraph;
                graphcanvas.openSubgraph(inner);
                graphcanvas.ds.scale = 1;
                graphcanvas.ds.offset = [0, 0];
                graphcanvas.draw(true, true);
                graph.runStep();
                return graphcanvas.visible_nodes.filter(node => node.type === 'graph/input')
                    .map(node => [node.properties.name, node.value_widget.last_y != null]).sort();
            })()`);
            expect(same(inputs, [['DO', false], ['value', true]]), `subgraph value controls: ${JSON.stringify(inputs)}`);
            await frame();
            await evaluate('graphcanvas.closeSubgraph()');
            expect(await json('graphcanvas.graph === graph'), 'the parent graph should be active again');
        });

        await step('load a graph from a URL and a file without a callback', async () => {
            await evaluate("graph.load('examples/essentials/boolean-toggle.json')");
            await waitFor("graph._nodes.length === 3 && graph._nodes[0].type === 'basic/boolean'", 'the callback-free URL load');
            await evaluate("graph.load(new Blob([JSON.stringify({ nodes: [], links: [] })]))");
            await waitFor('graph._nodes.length === 0', 'the callback-free file load');
        });

        await step('reconnect one shared reroute branch, undo and reopen', async () => {
            const fixture = await json(`(() => {
                const { LiteGraph } = __lgSmoke;
                const source = LiteGraph.createNode('basic/const');
                const [first, branch, destination] = Array.from({ length: 3 }, () => LiteGraph.createNode('basic/watch'));
                graph.transact('rerouteFixture', () => {
                    for (const [node, pos] of [[source, [100, 160]], [first, [650, 160]], [branch, [650, 325]], [destination, [650, 490]]]) {
                        node.pos = pos;
                        graph.add(node);
                    }
                    const firstLink = source.connect(0, first, 0);
                    const branchLink = source.connect(0, branch, 0);
                    const shared = graph.addReroute([330, 210], firstLink);
                    graph.routeLink(branchLink, shared.id);
                    graph.addReroute([450, 325], branchLink);
                });
                graphcanvas.ds.reset();
                graphcanvas.canvas.focus();
                graphcanvas.setDirty(true, true);
                return {
                    oldTarget: branch.id, newTarget: destination.id,
                    from: Array.from(branch.getConnectionPos(true, 0)),
                    to: Array.from(destination.getConnectionPos(true, 0)),
                };
            })()`);
            await frame();
            const before = await snapshot();
            const [from, to] = await Promise.all([toClient(fixture.from), toClient(fixture.to)]);
            expect(before.links.length === 2 && before.reroutes.length === 2, 'the fixture needs two branches and two reroutes');
            const originalBranch = before.links.find((link) => link.to[0] === fixture.oldTarget);
            const sibling = before.links.find((link) => link !== originalBranch);
            const shift = '\uE008';
            await keys([{ type: 'keyDown', value: shift }]);
            try {
                await drag(from, to);
            } finally {
                await keys([{ type: 'keyUp', value: shift }]);
            }
            // a Shift move asks (LiteGraph.Canvas.ReconnectChoice): move, keep both or cancel
            const moveEntry = await waitFor(`(() => {
                const item = [...document.querySelectorAll('.litecontextmenu .litemenu-entry')].find((e) => e.textContent.trim() === 'Move the link here');
                if (!item) return null;
                const r = item.getBoundingClientRect();
                const at = [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)];
                return item.contains(document.elementFromPoint(at[0], at[1])) ? at : null;
            })()`, 'the reconnect menu with "Move the link here"');
            await click(moveEntry);
            const moved = await snapshot();
            const movedBranch = moved.links.find((link) => link.to[0] === fixture.newTarget);
            expect(moved.links.length === 2 && movedBranch &&
                same(movedBranch.to, [fixture.newTarget, 0]) && same(movedBranch.from, originalBranch.from) &&
                movedBranch.parentId === originalBranch.parentId &&
                moved.links.some((link) => same(link, sibling)) && same(moved.reroutes, before.reroutes),
            'the moved branch must keep its route and leave the other branch intact');
            await evaluate('window.__lgRerouteSave = new Blob([JSON.stringify(graph.serialize())])');
            await ctrl('z');
            expect(same(await snapshot(), before), 'one undo must restore both branches and their original routes');
            await evaluate('graph.load(window.__lgRerouteSave)');
            await waitFor(`__lgSmoke.links().some(link => link.target_id === ${fixture.newTarget})`, 'the saved branch to reopen');
            expect(same(await snapshot(), moved), 'reopening must restore the moved endpoint and the full shared route');
        });

        await step('Reroute editing on: a wire double click adds a reroute; off: the basic drag still moves it', async () => {
            await evaluate(`(() => {
                graph.clear();
                graphcanvas.ds.reset();
                const source = __lgSmoke.LiteGraph.createNode('basic/const');
                const target = __lgSmoke.LiteGraph.createNode('basic/watch');
                source.pos = [100, 160];
                target.pos = [650, 360];
                graph.add(source);
                graph.add(target);
                source.connect(0, target, 0);
            })()`);
            await waitFor('graphcanvas.visible_nodes.length === 2 && graphcanvas._wireHits?.length > 0', 'the wire to render');
            const wirePoint = `(() => { const h = graphcanvas._wireHits.find((x) => x.segment === 0); return h ? Array.from(h.router.point(h.rl, 0.3)).map(Math.round) : null; })()`;
            await pause();
            await doubleClick(await toClient(await json(wirePoint)));
            await waitFor('graph.reroutes.size === 1', 'a reroute from the wire double click');
            await evaluate("__lgSmoke.LiteGraph.extensions.setEnabled('litegraph.reroutes', false)");
            try {
                await frame();
                await pause();
                await doubleClick(await toClient(await waitFor(wirePoint, 'the wire after the reroute')));
                await frame();
                expect(await json('graph.reroutes.size') === 1, 'with Reroute editing off, a wire double click must not add a reroute');
                // the wire body is empty canvas then: the double click opened the node search
                await evaluate('document.querySelector(".litesearchbox")?.close?.()');
                await keys([{ type: 'keyDown', value: '\uE00C' }, { type: 'keyUp', value: '\uE00C' }]);
                await waitFor('!document.querySelector(".litesearchbox")', 'the search box to close');
                const before = await json('Array.from(graph.reroutes.values().next().value.pos)');
                await pause();
                await drag(await toClient(before), await toClient([before[0] + 30, before[1] + 60]));
                const after = await json('Array.from(graph.reroutes.values().next().value.pos)');
                const target = await json(`__lgSmoke.snap([${before[0] + 30}, ${before[1] + 60}])`);
                expect(same(after, target), `with Reroute editing off the reroute is at ${JSON.stringify(after)}, expected ${JSON.stringify(target)}`);
            } finally {
                await evaluate("__lgSmoke.LiteGraph.extensions.setEnabled('litegraph.reroutes', true)");
            }
        });

        await step('insert into a connection from the input and the output', async () => {
            await evaluate(`(() => {
                graph.clear();
                graphcanvas.ds.reset();
                const source = __lgSmoke.LiteGraph.createNode('basic/const');
                const target = __lgSmoke.LiteGraph.createNode('basic/watch');
                source.pos = [100, 160];
                target.pos = [650, 160];
                graph.add(source);
                graph.add(target);
                source.connect(0, target, 0);
            })()`);
            await waitFor('graphcanvas.visible_nodes.length === 2 && graphcanvas.visible_nodes.every((node) => node.graph === graph)', 'the insertion graph to render');
            const before = await snapshot();
            for (const input of [true, false]) {
                const [id, slot] = input ? before.links[0].to : before.links[0].from;
                const side = input ? 'input' : 'output';
                const position = await json(`Array.from(graph.getNodeById(${JSON.stringify(id)}).getConnectionPos(${input}, ${slot}))`);
                await rightClick(await toClient(position));
                const entry = await waitFor(`(() => {
                    const item = [...document.querySelectorAll('.litecontextmenu .litemenu-entry')].find((e) => e.textContent.trim() === 'Insert Node');
                    if (!item) return null;
                    const r = item.getBoundingClientRect();
                    const at = [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)];
                    return item.contains(document.elementFromPoint(...at)) ? at : null;
                })()`, `Insert Node on the ${side}`);
                await click(entry);
                await waitFor('document.querySelector(".litesearchbox input") === document.activeElement', `${side} insertion search`);
                await type('math/operation');
                await waitFor(`[...document.querySelectorAll('.lite-search-item')].some((item) => unescape(item.dataset.type ?? '') === 'math/operation')`, 'compatible insertion node');
                await evaluate(`[...document.querySelectorAll('.lite-search-item')].find((item) => unescape(item.dataset.type ?? '') === 'math/operation').click()`);
                const after = await snapshot();
                const middle = after.nodes.find((node) => node.type === 'math/operation');
                expect(middle && middle.pos[0] > 100 && middle.pos[0] < 650 &&
                    after.links.some((link) => link.from[0] === before.links[0].from[0] && link.to[0] === middle.id) &&
                    after.links.some((link) => link.from[0] === middle.id && link.to[0] === before.links[0].to[0]), 'the node must be wired between the original endpoints');
                await ctrl('z');
                expect(same(await snapshot(), before), 'one undo should restore the original wire');
                debug(`inserted and undid from the ${side}`);
                await waitFor('graphcanvas.visible_nodes.length === 2 && graphcanvas.visible_nodes.every((node) => node.graph === graph)', 'the restored wire to render');
                await pause();
            }
        });

        await step('node search handles Shift link release and keyboard category browsing', async () => {
            await evaluate(`(() => {
                graph.clear();
                graphcanvas.ds.reset();
                const source = __lgSmoke.LiteGraph.createNode('basic/const');
                source.pos = [100, 160];
                graph.add(source);
            })()`);
            await waitFor('graphcanvas.visible_nodes.length === 1', 'the source node to render');
            const source = await json('Array.from(graph._nodes[0].getConnectionPos(false, 0))');
            const shift = '\uE008';
            await keys([{ type: 'keyDown', value: shift }]);
            try {
                await drag(await toClient(source), await toClient([450, 160]));
            } finally {
                await keys([{ type: 'keyUp', value: shift }]);
            }
            await waitFor('document.querySelector(".litesearchbox [role=combobox]") === document.activeElement', 'link-release search');
            await waitFor('document.querySelector(".litesearchbox .lg-sb-chip")?.textContent.includes("number")', 'the number connection chip');
            await type('math/operation');
            const result = await waitFor(`[...document.querySelectorAll('.litesearchbox [data-type]')].find((row) =>
                unescape(row.dataset.type) === 'math/operation')?.querySelector('.lg-sb-slot-link')?.title`, 'the offered math input');
            expect(result.includes('connects'), 'the selected connection slot should be marked');
            await evaluate(`[...document.querySelectorAll('.litesearchbox [data-type]')].find((row) =>
                unescape(row.dataset.type) === 'math/operation').click()`);
            const linked = await snapshot();
            expect(linked.nodes.length === 2 && linked.links.length === 1, 'link-release insertion must add and connect a node');
            await ctrl('z');
            const restored = await snapshot();
            expect(restored.nodes.length === 1 && restored.links.length === 0, 'one undo must remove the node and link');

            await pause();
            await doubleClick(await toClient([450, 340]));
            const categorySteps = await waitFor(`[...document.querySelectorAll('.litesearchbox .lite-search-item')]
                .findIndex((row) => row.hasAttribute('data-category')) + 1`, 'a browse category');
            const arrowDown = '\uE015';
            await keys(Array.from({ length: categorySteps }, () => [
                { type: 'keyDown', value: arrowDown }, { type: 'keyUp', value: arrowDown },
            ]).flat());
            const arrowRight = '\uE014';
            await keys([{ type: 'keyDown', value: shift }, { type: 'keyDown', value: arrowRight }, { type: 'keyUp', value: arrowRight }, { type: 'keyUp', value: shift }]);
            await waitFor('document.querySelector(".litesearchbox input")?.value.startsWith("c:")', 'Shift+Right to enter the category');
            const escape = '\uE00C';
            await keys([{ type: 'keyDown', value: escape }, { type: 'keyUp', value: escape }]);
        });

        await step('node search stays inside the viewport at canvas zoom', async () => {
            const previousScale = await json('graphcanvas.ds.scale');
            let dialogWidth;
            try {
                for (const [scale, x] of [[1, 150], [1.5, 150], [2.5, 1240]]) {
                    await evaluate(`graphcanvas.ds.scale = ${scale};
                        graphcanvas.showSearchBox(new MouseEvent('dblclick', { clientX: ${x}, clientY: 390 }))`);
                    await waitFor('document.querySelector(".litesearchbox input") === document.activeElement', 'the zoomed search box');
                    await type('math');
                    await waitFor('!!document.querySelector(".litesearchbox [data-type]")', 'zoomed search results');
                    const layout = await json(`(() => {
                        const dialog = graphcanvas.search_box;
                        const { left, top, right, bottom, width } = dialog.getBoundingClientRect();
                        const input = dialog.querySelector('input').getBoundingClientRect();
                        return { width, fits: left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight,
                            inputFits: input.left >= 0 && input.top >= 0 && input.right <= innerWidth && input.bottom <= innerHeight };
                    })()`);
                    dialogWidth ??= layout.width;
                    expect(layout.fits && layout.inputFits && layout.width === dialogWidth,
                        `zoom ${scale}: the dialog and input should fit at a constant width; got ${JSON.stringify(layout)}`);
                    await evaluate('graphcanvas.search_box?.close()');
                }
            } finally {
                await evaluate(`graphcanvas.search_box?.close(); graphcanvas.ds.scale = ${previousScale}`);
            }
        });

        await step('node search fits a phone-width viewport', async () => {
            await browser.send('browsingContext.setViewport', { context, viewport: { width: 390, height: 700 } });
            try {
                await evaluate(`graphcanvas.showSearchBox(new MouseEvent('dblclick', { clientX: 378, clientY: 680 }))`);
                await waitFor('document.querySelector(".litesearchbox input") === document.activeElement', 'the narrow search box');
                await type('math/operation');
                await waitFor('!!document.querySelector(".litesearchbox .lg-sb-title")', 'search results on a narrow viewport');
                const layout = await json(`(() => {
                    const dialog = document.querySelector('.litesearchbox');
                    const r = dialog.getBoundingClientRect();
                    return { fits: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
                        detailsHidden: getComputedStyle(dialog.querySelector('.lg-sb-details')).display === 'none' };
                })()`);
                expect(layout.fits && layout.detailsHidden, 'phone-width search must fit and hide the details pane');
            } finally {
                await evaluate('graphcanvas.search_box?.close()');
                await browser.send('browsingContext.setViewport', { context, viewport: VIEWPORT });
            }
        });

        await step('name a save, confirm New, and expose a property from Details', async () => {
            const state = await json(`(() => {
                const prompt = window.prompt, confirm = window.confirm;
                try {
                    graph.clear();
                    const number = graph.add(__lgSmoke.LiteGraph.createNode('basic/const'));
                    graphcanvas.selectNode(number);
                    document.querySelector('#node_details_button').click();
                    const panel = graphcanvas.node_panel;
                    const property = [...panel._rows].find((row) => row.dataset.property === 'value');
                    const expose = (side) => [...graphcanvas.node_panel._rows]
                        .find((row) => row.dataset.property === 'value')
                        .querySelectorAll('.lg-slot-actions button')[side];
                    const bindingRow = property.querySelector('.lg-row-tail .lg-slot-actions');
                    const compact = bindingRow.children.length === 3 && [...bindingRow.children].every(button =>
                        button.getAttribute('aria-label') && button.getBoundingClientRect().width <= 24);
                    expose(0).click();
                    // custom outputs are off by default and the disabled button names the setting
                    const refused = expose(1).disabled && expose(1).title.includes('LiteGraph.Node.CustomOutputs');
                    const settings = __lgSmoke.LiteGraph.settings;
                    settings.set('LiteGraph.Node.CustomOutputs', true);
                    graphcanvas.node_panel.refresh();
                    expose(1).click();
                    settings.reset?.('LiteGraph.Node.CustomOutputs') ?? settings.set('LiteGraph.Node.CustomOutputs', false);
                    const bound = refused && compact && number.inputs.some((slot) => slot.property === 'value') &&
                        number.outputs.some((slot) => slot.property === 'value') && number.widgets.length === 1;
                    const slotActions = (node) => graphcanvas.getNodeMenuOptions(node)
                        .find((action) => action?.content === 'Slots and widgets').submenu.options;
                    const customInput = (node) => slotActions(node).some((action) => action?.content === 'Create input');
                    const fixedInputs = !customInput(number) && ![...panel.querySelectorAll('button')]
                        .some((button) => button.textContent === 'Create input');
                    class Flexible { static allowCustomInputs = true; }
                    __lgSmoke.LiteGraph.registerNodeType('smoke/flexible', Flexible);
                    const optedIn = customInput(__lgSmoke.LiteGraph.createNode('smoke/flexible'));
                    panel.querySelector('.lg-expose-all button').click();
                    const bulk = Object.keys(number.properties).every((name) =>
                        number.inputs.filter((slot) => slot.property === name).length === 1);
                    panel.close();
                    const warns = !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
                    window.prompt = () => 'Authoring smoke workflow';
                    document.querySelector('#save').click();
                    const saved = JSON.parse(localStorage.getItem('litegraph.workflow:Authoring smoke workflow'));
                    const savedWithoutWarning = window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
                    number.setProperty('value', 6);
                    graph.markModified();
                    window.confirm = () => false;
                    document.querySelector('#new-workflow').click();
                    const kept = graph._nodes.length === 1;
                    window.confirm = () => true;
                    document.querySelector('#new-workflow').click();
                    return { bound, bulk, fixedInputs, optedIn, warns, savedWithoutWarning, kept, cleared: graph._nodes.length === 0,
                        clean: !graph.isModified, savedName: saved.extra.workflowName };
                } finally {
                    window.prompt = prompt;
                    window.confirm = confirm;
                }
            })()`);
            expect(state.bound && state.bulk && state.fixedInputs && state.optedIn && state.warns && state.savedWithoutWarning && state.kept && state.cleared && state.clean &&
                state.savedName === 'Authoring smoke workflow', `workflow or Details controls failed: ${JSON.stringify(state)}`);
        });

        await step('show socket values on hover and open Details from the node menu', async () => {
            const setup = await json(`(() => {
                graph.clear();
                graphcanvas.ds.reset();
                const source = graph.add(__lgSmoke.LiteGraph.createNode('basic/const'));
                const target = graph.add(__lgSmoke.LiteGraph.createNode('math/abs'));
                const watch = graph.add(__lgSmoke.LiteGraph.createNode('basic/watch'));
                source.pos = [100, 160]; target.pos = [440, 160]; watch.pos = [740, 160];
                source.setProperty('value', -7);
                source.connect(0, target, 0);
                target.connect(0, watch, 0);
                graph.runStep(1);
                graphcanvas.setDirty(true, true);
                return { id: target.id, socket: Array.from(target.getConnectionPos(true, 0)) };
            })()`);
            const node = `__lgSmoke.node(${setup.id})`;
            const inline = `graphcanvas.showsInlineSocketValue(${node}, ${node}.inputs[0])`;
            await frame();
            expect(!await json(inline), 'idle sockets should not show values');
            await mouse([move(await toClient([setup.socket[0] + 2, setup.socket[1]]))]);
            await waitFor(inline, 'hovered socket preview');
            const modes = await json(`(() => {
                const settings = __lgSmoke.LiteGraph.settings;
                const key = 'LiteGraph.Canvas.SocketValueDisplay';
                const text = () => graphcanvas.getSlotTooltipText(graphcanvas.over_slot);
                const hover = text();
                settings.set(key, 'tooltip');
                const tooltipOnly = !(${inline}) && text() === hover;
                settings.set(key, 'always');
                const always = graphcanvas.showsInlineSocketValue(${node}, ${node}.outputs[0]);
                settings.set(key, 'off');
                const hidden = !(${inline}) && !text().includes('-7');
                settings.set(key, 'hover');
                const style = 'LiteGraph.Node.TooltipStyle';
                const width = 'LiteGraph.Node.TooltipMaxWidth';
                const font = 'LiteGraph.Node.TooltipFontSize';
                const drawCard = () => {
                    const captured = {};
                    const ctx = new Proxy({}, { get: (target, key) => target[key] ?? (() => {}) });
                    ctx.measureText = (text) => ({ width: text.length * 8 });
                    ctx.roundRect = (_x, _y, width) => { captured.width = width; captured.background = ctx.fillStyle; };
                    ctx.fillText = () => { captured.font = ctx.font; captured.foreground = ctx.fillStyle; };
                    graphcanvas.drawNodeTooltip(ctx, ${node});
                    return captured;
                };
                const oldTooltip = ${node}.tooltip;
                const oldSocket = graphcanvas.over_slot;
                try {
                    settings.set('LiteGraph.Node.SocketCard', 'tooltip'); // the plain card shares the node card's style
                    settings.set(style, 'high-contrast');
                    settings.set(width, 200);
                    settings.set(font, 15);
                    const socketCard = drawCard();
                    graphcanvas.over_slot = null;
                    ${node}.tooltip = 'Node help';
                    const nodeCard = drawCard();
                    // cards fit their text (at most the maximum width) and share the style and font
                    const look = ({ width: _w, ...rest }) => JSON.stringify(rest);
                    const shared = look(socketCard) === look(nodeCard) && socketCard.width <= 200 && nodeCard.width <= 200 &&
                        socketCard.font.startsWith('15px') && socketCard.background === '#101010' && socketCard.foreground === '#fff';
                    return { hover, tooltipOnly, always, hidden, shared };
                } finally {
                    settings.set('LiteGraph.Node.SocketCard', 'value');
                    settings.set(style, 'classic');
                    settings.set(width, 310);
                    settings.set(font, 12);
                    graphcanvas.over_slot = oldSocket;
                    ${node}.tooltip = oldTooltip;
                }
            })()`);
            expect(modes.hover.includes('number') && modes.hover.includes('-7') && modes.tooltipOnly && modes.always && modes.hidden && modes.shared,
                `socket display modes: ${JSON.stringify(modes)}`);
            const body = await toClient([490, 180]);
            await pause();
            await doubleClick(body);
            expect(!await json('!!graphcanvas.node_panel'), 'double-clicking a node body opened Details');
            await rightClick(body);
            const point = await waitFor(`(() => {
                const item = [...document.querySelectorAll('.litemenu-entry')].find(el => el.textContent.trim() === 'Details');
                if (!item) return null;
                const rect = item.getBoundingClientRect();
                const at = [Math.round(rect.x + rect.width / 2), Math.round(rect.y + rect.height / 2)];
                return item.contains(document.elementFromPoint(...at)) ? at : null;
            })()`, 'Details in the node menu');
            await click(point);
            await waitFor(`graphcanvas.node_panel?.node === ${node} && !document.querySelector('.litecontextmenu')`, 'Details to replace the node menu');
            await evaluate('graphcanvas.node_panel.close()');
        });

        await step('open a named save, download it and run a quick start', async () => {
            const result = await json(`(() => {
                const anchor = HTMLAnchorElement.prototype;
                const click = anchor.click;
                const confirm = window.confirm;
                let filename;
                try {
                    window.confirm = () => true; // an earlier step may leave the graph modified
                    document.querySelector('[data-workflow="litegraph.workflow:Authoring smoke workflow"]').click();
                    const opened = graph._nodes.length === 1 && !graph.isModified;
                    anchor.click = function () { filename = this.download; };
                    document.querySelector('#download').click();
                    document.querySelector('#new-workflow').click();
                    document.querySelector('#starter_button').click();
                    document.querySelector('.lg-quick-actions button').click();
                    document.querySelector('#playstepnode_button').click();
                    return { opened, filename, watched: graph._nodes.find(node => node.type === 'basic/watch')?.value };
                } finally {
                    anchor.click = click;
                    window.confirm = confirm;
                    graph.clear(); graph.markSaved(); graphcanvas.ds.reset();
                }
            })()`);
            expect(result.opened && result.filename === 'Authoring smoke workflow.json' && result.watched === 42,
                'Workflows and Quick start: ' + JSON.stringify(result));
        });

        await step('rename from the title and use a collapsed widget', async () => {
            const id = await json(`(() => {
                graphcanvas.ds.reset();
                const node = __lgSmoke.LiteGraph.createNode('basic/boolean');
                node.pos = [240, 240];
                return graph.add(node).id;
            })()`);
            const node = `__lgSmoke.node(${id})`;
            await waitFor(`graphcanvas.visible_nodes.includes(${node})`, 'the boolean node');
            await pause();
            await doubleClick(await toClient([293, 224]));
            await waitFor(`graphcanvas.prompt_box?.querySelector('.name').innerText === 'Node title' &&
                document.activeElement === graphcanvas.prompt_box.querySelector('input')`, 'the title editor');
            await type('Ready');
            await keys([{ type: 'keyDown', value: ENTER }, { type: 'keyUp', value: ENTER }]);
            expect(await json(`${node}.title === 'Ready'`), 'typing did not replace the title');

            await pause();
            await click(await toClient([251, 224]));
            await waitFor(`${node}.flags.collapsed && ${node}._collapsed_width > 100`, 'the collapsed control');
            await pause();
            await click(await toClient([336, 224]));
            await waitFor(`${node}.properties.value === false`, 'the collapsed toggle to change its value');
            const details = await json(`(() => {
                const node = ${node};
                const builtin = graphcanvas.getNodeTooltipText(node);
                const menu = graphcanvas.getNodeMenuOptions(node).filter(Boolean).map((item) => item.content);
                node.tooltip = 'Workflow-specific help';
                const custom = graphcanvas.getNodeTooltipText(node);
                return { builtin, menu, custom, saved: node.serialize().tooltip };
            })()`);
            expect(details.builtin.includes('true or false') && details.custom === 'Workflow-specific help' &&
                details.saved === details.custom && same(details.menu.slice(0, 3), ['Rename', 'Details', 'Expand']) &&
                details.menu.includes('Slots and widgets'), `tooltip or quick actions failed: ${JSON.stringify(details)}`);
            await evaluate('graph.clear(); graph.markSaved()');
        });

        await step('inspect a wired undefined and restore the saved input', async () => {
            const state = await json(`(() => {
                const { LiteGraph } = __lgSmoke;
                class UndefinedSource {
                    constructor() { this.addOutput('value', 'boolean'); }
                    onExecute() { this.setOutputData(0, undefined); }
                }
                LiteGraph.registerNodeType('smoke/undefined-source', UndefinedSource);
                const source = graph.add(LiteGraph.createNode('smoke/undefined-source'));
                const target = graph.add(LiteGraph.createNode('basic/boolean'));
                target.exposeSlotValue(true, 'value');
                source.connect(0, target, 0);
                source.setOutputData(0, undefined);
                target.doExecute();
                graphcanvas.showShowNodePanel(target);
                graphcanvas.draw(true, true);
                const panel = graphcanvas.node_panel;
                const live = [...panel._rows].some(row => row.dataset.property === 'value' && row.querySelector('.lg-readonly')?.textContent === 'undefined');
                panel.close();
                const wired = target.getOutputData(0) === undefined && target.getInputData(0) === undefined;
                const copy = new LiteGraph.LGraph(JSON.parse(JSON.stringify(graph.serialize())));
                const restored = copy.getNodeById(target.id);
                restored.disconnectInput(0);
                restored.doExecute();
                graph.clear(); graph.markSaved();
                return { live, wired, property: restored.properties.value, output: restored.getOutputData(0) };
            })()`);
            expect(state.live && state.wired && state.property === true && state.output === true,
                `linked boolean display and restoration: ${JSON.stringify(state)}`);
        });

        await step('override automatic input widgets on a selection and return to the graph default', async () => {
            const state = await json(`(() => {
                const { LiteGraph } = __lgSmoke;
                const a = graph.add(LiteGraph.createNode('math/operation'));
                const b = graph.add(LiteGraph.createNode('math/operation'));
                const key = 'LiteGraph.Node.AutoInputWidgets';
                const saved = LiteGraph.settings.get(key);
                try {
                    LiteGraph.settings.set(key, false);
                    const inherited = !a.getAutoInputWidget(a.inputs[1]);
                    graph.config.autoInputWidgets = true;
                    graphcanvas.selectNode(a);
                    graphcanvas.selectNode(b, true);
                    const items = graphcanvas.getNodeMenuOptions(a).find((o) => o?.content === 'Slots and widgets')
                        .submenu.options.find((o) => o.content === 'Automatic input widgets').submenu.options;
                    const action = (title) => items.find((item) => item.content === title).callback();
                    action('Hide');
                    const hidden = [a, b].every((node) => !node.getAutoInputWidget(node.inputs[1]));
                    graph.config.autoInputWidgets = false;
                    action('Show');
                    const shown = [a, b].every((node) => !!node.getAutoInputWidget(node.inputs[1]));
                    action('Use default');
                    graph.config.autoInputWidgets = true;
                    graphcanvas.showShowNodePanel(a);
                    const panel = graphcanvas.node_panel;
                    const details = !!panel.querySelector('[data-auto-input="1"]');
                    panel.close();
                    return inherited && hidden && shown && details && [a, b].every((node) =>
                        !Object.hasOwn(node.flags, 'autoInputWidgets') && node.getAutoInputWidgetsVisible());
                } finally {
                    LiteGraph.settings.set(key, saved);
                    graph.clear(); graph.markSaved();
                }
            })()`);
            expect(state, 'selection, graph and editor defaults or the Details editor did not agree');
        });

        await step('edit an automatic input with a canvas click and reopen its saved value', async () => {
            const fixture = await json(`(() => {
                const { LiteGraph } = __lgSmoke;
                class ToggleInput {
                    constructor() { this.addInput('Enabled', 'boolean'); }
                }
                LiteGraph.registerNodeType('smoke/automatic-input', ToggleInput);
                const node = graph.add(LiteGraph.createNode('smoke/automatic-input'));
                node.flags.autoInputWidgets = true;
                node.pos = [320, 220];
                graphcanvas.ds.reset();
                graphcanvas.draw(true, true);
                const [x, y, width, height] = node.getAutoInputWidget(node.inputs[0])._rowBounds;
                return { id: node.id, at: [node.pos[0] + x + width / 2, node.pos[1] + y + height / 2] };
            })()`);
            await pause();
            await click(await toClient(fixture.at));
            await waitFor(`__lgSmoke.node(${fixture.id}).getInputData(0) === true`, 'the automatic toggle to change');
            const restored = await json(`(() => {
                const copy = new graph.constructor(JSON.parse(JSON.stringify(graph.serialize())));
                const node = copy.getNodeById(${fixture.id});
                graph.clear(); graph.markSaved();
                return node.getInputData(0) === true && node.inputs[0].localValue === true;
            })()`);
            expect(restored, 'the reopened input lost its authored value');
        });

        await step('keep the plot clear and edit an unset input from its label', async () => {
            const fixture = await json(`(() => {
                graphcanvas.ds.reset();
                const plot = graph.add(__lgSmoke.LiteGraph.createNode('graphics/plot'));
                plot.flags.autoInputWidgets = true;
                plot.pos = [280, 180];
                plot.size = [260, 120];
                graphcanvas.draw(true, true);
                const [x, y, w, h] = plot.getAutoInputWidget(plot.inputs[1])._rowBounds;
                const row = plot.pos[1] + y + h / 2;
                const clear = !graphcanvas.processNodeWidgets(plot, [plot.pos[0] + 130, row]);
                return { id: plot.id, clear, width: w, at: [plot.pos[0] + x + 5, row] };
            })()`);
            expect(fixture.clear && fixture.width < 60, 'an empty input covered the middle of the plot');
            await pause();
            await click(await toClient(fixture.at));
            await waitFor("graphcanvas.prompt_box?.querySelector('input') === document.activeElement", 'the Plot B number editor');
            await type('0');
            await keys([{ type: 'keyDown', value: ENTER }, { type: 'keyUp', value: ENTER }]);
            await waitFor(`__lgSmoke.node(${fixture.id}).inputs[1].localValue === 0`, 'an explicit zero on Plot B');
            await evaluate('graph.clear(); graph.markSaved()');
        });

        await step('type a number, step it by wheel, and restore it after disconnect', async () => {
            const fixture = await json(`(() => {
                graphcanvas.ds.reset();
                const node = graph.add(__lgSmoke.LiteGraph.createNode('math/operation'));
                node.size = [180, 80]; // numeric editing needs room under the small-node presentation policy
                node.flags.autoInputWidgets = true;
                node.pos = [280, 180];
                graphcanvas.draw(true, true);
                const [x, y, w, h] = node.getAutoInputWidget(node.inputs[1])._rowBounds;
                return { id: node.id, pos: [node.pos[0] + x + w / 2, node.pos[1] + y + h / 2] };
            })()`);
            const node = `__lgSmoke.node(${fixture.id})`;
            let at = await toClient(fixture.pos);
            await pause();
            await click(at);
            await waitFor("graphcanvas.prompt_box?.querySelector('input') === document.activeElement", 'the number editor');
            await type('12');
            const typed = await json("document.activeElement?.value");
            expect(typed === '12', 'the numeric input received ' + JSON.stringify(typed));
            await keys([{ type: 'keyDown', value: ENTER }, { type: 'keyUp', value: ENTER }]);
            await waitFor(`${node}.properties.B === 12`, 'the typed number to replace the previous value');
            const wheel = () => perform([{ type: 'wheel', id: 'wheel', actions: [
                { type: 'scroll', origin: 'viewport', x: at[0], y: at[1], deltaX: 0, deltaY: -80, duration: 0 },
            ] }]);
            await wheel();
            await waitFor(`${node}.properties.B === 13 && graphcanvas.ds.scale === 1`, 'a single numeric wheel step');
            await json('(() => { graphcanvas.ds.scale = 0.7; graphcanvas.draw(true, true); return true; })()');
            at = await toClient(fixture.pos);
            await wheel();
            await waitFor(`${node}.properties.B === 14 && graphcanvas.ds.scale === 0.7`, 'the compact widget to accept a wheel edit');
            await json(`(() => {
                const source = graph.add(__lgSmoke.LiteGraph.createNode('basic/const'));
                source.pos = [20, 20];
                source.connect(0, ${node}, 1);
                source.setOutputData(0, undefined);
                graphcanvas.draw(true, true);
                return true;
            })()`);
            await wheel();
            const restored = await json(`(() => {
                const node = ${node};
                const wired = node.getInputOrProperty('B') === undefined;
                node.disconnectInput(1);
                const local = node.getInputOrProperty('B');
                graph.clear(); graph.markSaved(); graphcanvas.ds.reset();
                return wired && local === 14;
            })()`);
            expect(restored, 'scrolling a connected input changed the local number');
        });

        await step('keep compact widgets editable and optionally show the overview type', async () => {
            const state = await json(`(() => {
                const { LiteGraph } = __lgSmoke;
                const node = graph.add(LiteGraph.createNode('basic/const'));
                node.pos = [160, 160]; node.setProperty('value', 42);
                const ctx = graphcanvas.ctx;
                const original = ctx.fillText;
                const previous = graphcanvas.ds.scale;
                const key = 'LiteGraph.Canvas.OverviewNodeType';
                const originalSetting = LiteGraph.settings.get(key);
                const render = (scale) => {
                    graphcanvas.ds.scale = scale;
                    const text = [];
                    ctx.fillText = function(value, x, y, ...rest) {
                        text.push([String(value), x, y]);
                        return original.call(this, value, x, y, ...rest);
                    };
                    graphcanvas.draw(true, true);
                    return text;
                };
                try {
                    const medium = render(0.65);
                    const editable = graphcanvas.processNodeWidgets(node, [node.pos[0] + 80, node.pos[1] + node.widget.last_y + 5]);
                    LiteGraph.settings.set(key, false);
                    const hidden = !render(0.35).some(([value]) => value === node.type);
                    LiteGraph.settings.set(key, true);
                    const far = render(0.35);
                    return hidden && medium.some(([value]) => value === '42') && editable === node.widget &&
                        far.some(([value, x, y]) => value === node.type && x === node.size[0]/2 && y === node.size[1]/2) &&
                        !far.some(([value]) => value === '42');
                } finally {
                    ctx.fillText = original;
                    LiteGraph.settings.set(key, originalSetting);
                    graphcanvas.ds.scale = previous;
                    graph.clear(); graph.markSaved();
                }
            })()`);
            expect(state, 'compact widget editing or optional overview type failed');
        });

        await step('show toolbar icons and compact palette controls', async () => {
            const state = await json(`(() => {
                const toolbar = document.querySelector('.litegraph-editor .header');
                const demo = toolbar.querySelector('.lg-demo-menu');
                const controls = [...toolbar.querySelectorAll('.tools > button, #LGEditorTopBarSelector > :is(button, a), .lg-demo-menu > summary')];
                const icons = controls.length >= 14 && controls.every((control) => getComputedStyle(control, '::before').maskImage.startsWith('url('));
                const paletteButton = toolbar.querySelector('#palette_button');
                const registry = __lgSmoke.LiteGraph.palette;
                const recent = registry.recent();
                registry.recordUse('features/widgets');
                if (!document.querySelector('.litegraph-palette')) paletteButton.click();
                const palette = document.querySelector('.litegraph-palette');
                const demosHidden = !palette.querySelector('.palette-item[data-type^="features/"]');
                __lgSmoke.LiteGraph.settings.set('LiteGraph.Palette.Recent', recent);
                const expand = palette.querySelector('[data-sections=expand]');
                const collapse = palette.querySelector('[data-sections=collapse]');
                const sections = [...palette.querySelectorAll('details')];
                collapse.click();
                const collapsed = sections.length > 0 && sections.every((section) => !section.open);
                expand.click();
                const expanded = sections.every((section) => section.open);
                const width = expand.getBoundingClientRect().width;
                paletteButton.click();
                return { icons, demosHidden, starterAfterDemo: demo.nextElementSibling.id === 'starter_button', collapsed, expanded, width,
                    tooltipFont: __lgSmoke.LiteGraph.settings.get('LiteGraph.Node.TooltipFontSize') };
            })()`);
            expect(state.icons && state.demosHidden && state.starterAfterDemo && state.collapsed && state.expanded && state.width <= 24 &&
                state.tooltipFont === 12, `toolbar or tooltip settings failed: ${JSON.stringify(state)}`);
        });

        await step('Nodes palette uses shared search sorting and groups', async () => {
            const result = await json(`(() => {
                const { palette, settings } = __lgSmoke.LiteGraph;
                const keys = ['LiteGraph.Search.Sort', 'LiteGraph.Search.GroupBy'];
                const previous = keys.map((key) => settings.get(key));
                const button = document.querySelector('#palette_button');
                button.click();
                try {
                    const panel = document.querySelector('.litegraph-palette');
                    const field = panel.querySelector('.palette-search');
                    const list = panel.querySelector('.palette-list');
                    const rows = (parent) => [...parent.querySelectorAll('.palette-item')].map((row) => row.dataset.type);
                    const query = 'number';
                    const render = (sort, groupBy) => {
                        settings.set(keys[0], sort);
                        settings.set(keys[1], groupBy);
                        field.value = query;
                        field.dispatchEvent(new Event('input'));
                        return palette.searchGroups({ query });
                    };
                    const flat = render('az', 'none');
                    const flatMatch = !list.querySelector('details') && flat[0]?.items.length > 1
                        && getComputedStyle(panel.querySelector('.palette-sections')).display === 'none'
                        && JSON.stringify(rows(list)) === JSON.stringify(flat[0].items.map((item) => item.type));
                    const grouped = render('relevance', 'pack');
                    const sections = [...list.querySelectorAll('details')];
                    const groupMatch = grouped.length > 1 && grouped.length === sections.length && grouped.every((group, i) =>
                        group.label === sections[i].querySelector('summary').textContent
                        && JSON.stringify(rows(sections[i])) === JSON.stringify(group.items.map((item) => item.type)));
                    return { flatMatch, groupMatch };
                } finally {
                    keys.forEach((key, index) => settings.set(key, previous[index]));
                    button.click();
                }
            })()`);
            expect(result.flatMatch && result.groupMatch, `palette sort or grouping mismatch: ${JSON.stringify(result)}`);
        });

        await step('open source presets and run, save and reopen a base-node flow', async () => {
            const { context: tab } = await browser.send('browsingContext.create', { type: 'tab', background: true });
            try {
                for (const page of ['index.html', 'editor_mobile.html', 'editor_debug.html', 'editor_event_based.html']) {
                    await browser.send('browsingContext.navigate', { context: tab, url: origin + '/editor/' + page, wait: 'complete' });
                    const response = await browser.send('script.evaluate', { target: { context: tab }, awaitPromise: true, expression: `(async () => {
                        const { LiteGraph } = await import('/src/litegraph.js');
                        graph.clear();
                        const source = LiteGraph.createNode('basic/const');
                        const watch = LiteGraph.createNode('basic/watch');
                        const sequence = LiteGraph.createNode('events/sequence');
                        if (!source || !watch || !sequence) return false;
                        graph.add(source); graph.add(watch); graph.add(sequence);
                        source.setProperty('value', 42); source.connect(0, watch, 0);
                        graph.runStep(1);
                        if (watch.value !== 42) return false;
                        const data = JSON.parse(JSON.stringify(graph.serialize()));
                        graph.configure(data); graph.runStep(1);
                        return graph._nodes.find(n => n.type === 'basic/watch').value === 42 &&
                            LiteGraph.actionHistory_enabled && sequence.inputs.length === 2 && sequence.outputs.length === 2;
                    })()` });
                    expect(response.type === 'success' && response.result.value === true, `preset base flow failed: ${page}: ${JSON.stringify(response)}`);
                    await settled(tab); // libraries from the CDN: leaving now would cancel them and log errors
                }
            } finally { await browser.send('browsingContext.close', { context: tab }).catch(() => {}); }
        });

        await step('cancel a demo switch and recover from a corrupt saved workflow', async () => {
            const state = await json(`(() => {
                const confirm = window.confirm;
                const before = JSON.stringify(graph.serialize());
                try {
                    graph.markModified();
                    window.confirm = () => false;
                    document.querySelector('[data-example=essentials-bypass]').click();
                    const preserved = JSON.stringify(graph.serialize()) === before && graph.isModified;
                    // a corrupt browser save is reported from the Workflows menu and leaves the graph alone
                    localStorage.setItem('litegraph.workflow:Broken smoke save', '{broken');
                    window.dispatchEvent(new StorageEvent('storage', { key: 'litegraph.workflow:Broken smoke save' }));
                    window.confirm = () => { throw new Error('asked to discard changes for an unreadable save'); };
                    document.querySelector('[data-workflow="litegraph.workflow:Broken smoke save"]').click();
                    const notice = document.querySelector('.litegraph-execution-notice')?.textContent;
                    const kept = JSON.stringify(graph.serialize()) === before && graph.isModified;
                    return preserved && kept && notice?.startsWith('Could not open the workflow. The saved workflow is not readable');
                } finally {
                    window.confirm = confirm;
                    localStorage.removeItem('litegraph.workflow:Broken smoke save');
                    window.dispatchEvent(new StorageEvent('storage', { key: 'litegraph.workflow:Broken smoke save' }));
                    graph.markSaved();
                }
            })()`);
            expect(state, 'demo cancellation or saved-workflow recovery failed');
        });

        const ESCAPE = '\uE00C';
        const SHIFT = '\uE008';
        const RIGHT = '\uE014';
        const tapKey = (value) => keys([{ type: 'keyDown', value }, { type: 'keyUp', value }]);
        const shifted = (value) => keys([{ type: 'keyDown', value: SHIFT }, { type: 'keyDown', value }, { type: 'keyUp', value }, { type: 'keyUp', value: SHIFT }]);
        const wireFixture = () => json(`(() => {
            graphcanvas.closePanels(); graphcanvas.search_box?.close();
            graph.stop(); graph.clear(); graphcanvas.ds.reset();
            const { LiteGraph } = __lgSmoke;
            const add = (type, x, y) => { const n = graph.add(LiteGraph.createNode(type)); n.pos = [x, y]; return n; };
            const from = add('basic/const', 150, 210);
            const to = add('basic/watch', 425, 210);
            const other = add('basic/watch', 425, 335);
            graphcanvas.draw(true, true);
            window.wireFixture = { from, to, other };
            return [Array.from(from.getConnectionPos(false, 0)), Array.from(to.getConnectionPos(true, 0)), Array.from(other.getConnectionPos(true, 0))];
        })()`);

        await step('click to connect in both directions, cancel, reconnect and keep drag available', async () => {
            const points = await wireFixture();
            const [source, target, other] = await Promise.all(points.map(toClient));
            const connecting = 'graphcanvas.linkConnector.isConnecting';
            const linked = '(wireFixture.to.inputs[0].link != null)';
            await pause();
            await click(source);
            expect(await json(`${connecting} && !${linked}`), 'first socket click should hold an unconnected wire');
            await tapKey(ESCAPE);
            expect(await json(`!${connecting} && !${linked}`), 'Escape should cancel the pending wire');
            await pause();
            await click(target);
            await click(source);
            expect(await json(`${linked} && !${connecting}`), 'input to output click should connect');
            const shiftClick = (at) => perform([
                { type: 'key', id: 'keyboard', actions: [{ type: 'keyDown', value: SHIFT }, { type: 'pause', duration: 80 }, { type: 'pause', duration: 80 }, { type: 'keyUp', value: SHIFT }] },
                { type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [move(at), { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] },
            ]);
            await pause();
            await shiftClick(target);
            expect(await json(`${linked} && ${connecting} && graphcanvas.linkConnector.isMoving`), 'Shift-click must keep the original link while pending');
            await tapKey(ESCAPE);
            expect(await json(`${linked} && !${connecting}`), 'cancel must preserve the original link');
            await pause();
            await shiftClick(target);
            await click(other);
            // the second click asks (LiteGraph.Canvas.ReconnectChoice): move, keep both or cancel
            await click(await waitFor(`(() => {
                const item = [...document.querySelectorAll('.litecontextmenu .litemenu-entry')].find((e) => e.textContent.trim() === 'Move the link here');
                if (!item) return null;
                const r = item.getBoundingClientRect();
                const at = [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)];
                return item.contains(document.elementFromPoint(at[0], at[1])) ? at : null;
            })()`, 'the reconnect menu after the second click'));
            expect(await json(`!${linked} && wireFixture.other.inputs[0].link != null && !${connecting}`), 'a second click should move the link');
            await ctrl('z');
            expect(await json(`graph.getNodeById(wireFixture.to.id).inputs[0]?.link != null && graph.getNodeById(wireFixture.other.id).inputs[0]?.link == null`), 'reconnect should undo in one step');
            const fresh = await wireFixture();
            const [a, b] = await Promise.all(fresh.map(toClient));
            await evaluate('__lgSmoke.LiteGraph.settings.set("LiteGraph.Canvas.ClickToConnect", false)');
            try {
                await pause();
                await click(a);
                expect(await json(`!${connecting} && !${linked}`), 'setting off should keep simple clicks idle');
                await drag(a, b);
                expect(await json(linked), 'setting off should retain drag to connect');
            } finally { await evaluate('__lgSmoke.LiteGraph.settings.set("LiteGraph.Canvas.ClickToConnect", true)'); }
        });

        await step('type directly into compatible node search from either empty-drop gesture', async () => {
            for (const gesture of ['click', 'drag']) {
                const [from] = await wireFixture();
                const start = await toClient(from);
                const empty = await toClient([460, 110]);
                await pause();
                if (gesture === 'drag') await drag(start, empty);
                // click to connect: a single click on empty canvas drops a waypoint (reroute plan R5); a double click ends the link
                else { await click(start); await doubleClick(empty); }
                await waitFor('!!document.querySelector(".litecontextmenu")', `${gesture} release menu`);
                if (gesture === 'click') expect(await json('graph.reroutes.size === 0'), 'the double click should leave no waypoint');
                await type('wat');
                const query = 'document.querySelector(".litesearchbox input")';
                await waitFor(`${query} === document.activeElement && ${query}.value === "wat" && !document.querySelector(".litecontextmenu")`, 'focused search with the whole query');
                await tapKey(ENTER);
                await waitFor('graph._nodes.length === 4 && graph._nodes.some(n => n !== wireFixture.to && n !== wireFixture.other && n.type === "basic/watch" && n.inputs[0]?.link != null)', 'inserted Watch connected to the original socket');
            }
        });

        await step('use contextual shortcuts and configure them from the keyboard panel', async () => {
            await wireFixture();
            const empty = await toClient([385, 110]);
            await click(empty);
            await evaluate(`window.canvasCommands = [];
                graphcanvas.events.on('command-executed', ({ detail }) => canvasCommands.push([detail.commandId, detail.source]));
                undefined`);
            await tapKey('a');
            await waitFor('document.querySelector(".litecontextmenu")?.textContent.includes("Keyboard Shortcuts")', 'the context menu opened by A');
            await type('opt');
            expect(await json('!graphcanvas.search_box && !!document.querySelector(".litecontextmenu")'), 'ordinary context menus should keep their own filter');
            await tapKey(ESCAPE); // clear menu filter
            await tapKey(ESCAPE); // close menu
            await waitFor('document.activeElement === graphcanvas.canvas', 'canvas focus restored');
            await tapKey(RIGHT);
            expect(await json('graphcanvas.ds.offset[0] < 0 && wireFixture.from.pos[0] === 150'), 'arrows should pan when nothing is selected');
            await tapKey('=');
            expect(await json('graphcanvas.ds.scale > 1'), 'zoom in should affect the viewport');
            await tapKey('-');
            expect(await json('Math.abs(graphcanvas.ds.scale - 1) < 0.001'), 'zoom out should restore the original scale');
            await shifted('f');
            expect(await json('canvasCommands.some(([id]) => id === "litegraph.view.fitAll")'), 'Shift+F should run Fit the whole graph');
            await evaluate('graphcanvas.selectNodes([wireFixture.from]); graphcanvas.canvas.focus()');
            const x = await json('wireFixture.from.pos[0]');
            await tapKey(RIGHT);
            expect(await json(`wireFixture.from.pos[0] > ${x}`), 'arrows should still move the selection');
            await tapKey('d');
            expect(await json('graphcanvas.node_panel?.node === wireFixture.from'), 'D should open Details for the selection');
            await tapKey('d');
            expect(await json('!graphcanvas.node_panel'), 'D should close Details');
            await tapKey('a');
            expect(await json('canvasCommands.filter(([id]) => id === "litegraph.autoconnect").length === 1'), 'A with a node selected should still arm Auto-connect');
            await tapKey('?');
            const selector = '#shortcuts-panel [data-command="litegraph.canvas.details"]';
            await waitFor('document.activeElement?.classList.contains("lg-shortcut-search")', 'searchable shortcuts panel');
            await type('toggle node');
            const changeKey = `document.querySelector(${JSON.stringify(selector + ' button')})`;
            await waitFor(`!!${changeKey}`, 'the filtered Toggle node details command');
            await evaluate(`${changeKey}.click()`);
            await tapKey('a');
            expect(await json('document.querySelector(".lg-shortcut-status").textContent.includes("Replace")'), 'shared contextual bindings should raise a conflict');
            await tapKey(ESCAPE);
            await waitFor(`!!${changeKey}`, 'the Details command after cancelling a conflict');
            await evaluate(`${changeKey}.click()`);
            await tapKey('j');
            expect(await json(`(() => { const { LiteGraph } = __lgSmoke; const keys = LiteGraph.keybindings;
                const stored = LiteGraph.settings.get('LiteGraph.Keybindings.UserLayer');
                return keys.combosFor('litegraph.canvas.details').includes('j') && !keys.combosFor('litegraph.canvas.details').includes('d') && stored.bindings.j === 'litegraph.canvas.details'; })()`), 'the new binding should replace D and persist via settings');
            await tapKey(ESCAPE);
            await tapKey('j');
            expect(await json('!!graphcanvas.node_panel && canvasCommands.filter(([id, source]) => id === "litegraph.canvas.details" && source === "keyboard").length === 3'), 'the remapped key should open Details and emit exactly one command event per invocation');
            await tapKey('?');
            const restore = `Array.from(document.querySelectorAll('#shortcuts-panel button')).find(e => e.textContent === 'Restore defaults')`;
            const confirm = `document.querySelector('#shortcuts-panel [aria-label="Restore all default shortcuts"]')`;
            await waitFor(`!!${restore}`, 'the Restore defaults button');
            await evaluate(`${restore}.click()`);
            await waitFor(`!!${confirm}`, 'the Restore defaults confirmation');
            await evaluate(`${confirm}.click()`);
            expect(await json('__lgSmoke.LiteGraph.keybindings.combosFor("litegraph.canvas.details").join() === "d"'), 'restore should bring back D');
            await tapKey(ESCAPE);
        });

        const toggleExtension = async (name, enabled) => {
            const selector = JSON.stringify(`#option-panel [data-property="LiteGraph.Extensions.${name}.Enabled"] .lg-switch`);
            await evaluate(`(() => {
                if (!graphcanvas.options_panel) graphcanvas.showShowGraphOptionsPanel();
                graphcanvas.options_panel.showTab('settings');
                const row = document.querySelector(${selector});
                row.closest('details').open = true;
                row.scrollIntoView({ block: 'center' });
            })()`);
            const pos = await json(`(() => {
                const rect = document.querySelector(${selector}).getBoundingClientRect();
                return [Math.round(rect.x + rect.width / 2), Math.round(rect.y + rect.height / 2)];
            })()`);
            await click(pos);
            await waitFor(`__lgSmoke.LiteGraph.extensions.isEnabled(${JSON.stringify(name)}) === ${enabled}`, `${name} switched ${enabled ? 'on' : 'off'}`);
        };
        await step('switch bundled extensions live and restore a saved shortcut', async () => {
            await wireFixture();
            const auto = 'litegraph.autoconnect';
            const status = 'litegraph.graph_status';
            const focusSource = () => evaluate('graphcanvas.closePanels(); graphcanvas.selectNodes([wireFixture.from]); graphcanvas.canvas.focus()');
            const target = await toClient([460, 230]);
            await evaluate('__lgSmoke.LiteGraph.keybindings.setUserBinding("d", "litegraph.autoconnect")');
            try {
                await focusSource();
                await tapKey('d');
                await toggleExtension(auto, false);
                await evaluate('graphcanvas.closePanels(); graphcanvas.canvas.focus()');
                await click(target);
                expect(await json('wireFixture.to.inputs[0].link === null'), 'the pending Auto Connect should be canceled');
                await focusSource();
                await tapKey('d');
                expect(await json('graphcanvas.node_panel?.node === wireFixture.from'), 'the saved inactive shortcut should fall back to Details');
                await tapKey('?');
                await waitFor('document.querySelector(\'#shortcuts-panel [data-command="litegraph.autoconnect"]\')?.textContent.includes("Extension off")', 'inactive shortcut in the Shortcuts panel');
                await tapKey(ESCAPE);
                await toggleExtension(auto, true);
                await focusSource();
                await tapKey('d');
                await click(target);
                await waitFor('wireFixture.to.inputs[0].link != null', 'the restored Auto Connect shortcut');
                await ctrl('z');
                expect(await json('__lgSmoke.links().length === 0'), 'Auto Connect should undo in one step');

                await evaluate('__lgSmoke.LiteGraph.settings.set("LiteGraph.Canvas.GraphStatus", true); graphcanvas.draw(true, true)');
                await waitFor('!!graphcanvas._graph_status_rect', 'visible graph status chip');
                await toggleExtension(status, false);
                expect(await json('!graphcanvas._graph_status_rect'), 'Graph Status should clean up its overlay immediately');
                await toggleExtension(status, true);
                await waitFor('!!graphcanvas._graph_status_rect', 'graph status restored with its saved display preference');
            } finally {
                await evaluate(`(() => { const { LiteGraph } = __lgSmoke;
                    LiteGraph.keybindings.clearUserBinding('d');
                    LiteGraph.extensions.setEnabled('${auto}', true);
                    LiteGraph.extensions.setEnabled('${status}', true);
                    graphcanvas.closePanels();
                })()`);
            }
        });

        await step('switch off the missing-nodes panel and minimap without losing their preferences', async () => {
            const packs = 'litegraph.node_packs';
            const view = 'litegraph.view_tools';
            const minimapPreference = 'LiteGraph.Canvas.Minimap';
            try {
                await chooseDemo('replace-legacy-node');
                await waitFor("document.querySelector('#missing-nodes-panel')?.canvas === graphcanvas", 'the Node Packs report on the current viewport');
                await toggleExtension(packs, false);
                expect(await json("!document.querySelector('#missing-nodes-panel') && graph.getMissingNodes().length > 0"),
                    'switching off Node Packs should close its panel and keep the missing nodes in the graph');
                await toggleExtension(packs, true);
                expect(await json("!document.querySelector('#missing-nodes-panel')"), 're-enable should leave the old report closed');
                await evaluate(`__lgSmoke.LiteGraph.commands.execute('litegraph.nodes.showMissing',
                    __lgSmoke.LiteGraph.commands.contextFor(graphcanvas))`);
                await waitFor("!!document.querySelector('#missing-nodes-panel')", 'the report reopened by its command');
                await evaluate("document.querySelector('#missing-nodes-panel').close(); graphcanvas.canvas.focus()");

                const ALT = '\uE00A';
                await keys([{ type: 'keyDown', value: ALT }, { type: 'keyDown', value: 'm' },
                    { type: 'keyUp', value: 'm' }, { type: 'keyUp', value: ALT }]);
                await waitFor('graphcanvas.minimap?.element?.isConnected', 'the View Tools minimap opened with Alt+M');
                await toggleExtension(view, false);
                expect(await json(`!graphcanvas.minimap && !document.querySelector('.litegraph-minimap') &&
                    __lgSmoke.LiteGraph.settings.get('${minimapPreference}') === true`),
                    'switching off View Tools should remove the minimap and preserve its preference');
                await toggleExtension(view, true);
                expect(await json("graphcanvas.minimap?.element?.isConnected && document.querySelectorAll('.litegraph-minimap').length === 1"),
                    're-enable should restore one minimap');
            } finally {
                await evaluate(`(() => { const { LiteGraph } = __lgSmoke;
                    LiteGraph.extensions.setEnabled('${packs}', true);
                    LiteGraph.extensions.setEnabled('${view}', true);
                    LiteGraph.settings.reset('${minimapPreference}');
                    document.querySelector('#missing-nodes-panel')?.close();
                    graphcanvas.hideMinimap();
                    graphcanvas.closePanels();
                })()`);
            }
        });

        await step('insert a node from Search in the A and right-click menus', async () => {
            await wireFixture();
            for (const [mode, point] of [['keyboard', [380, 110]], ['pointer', [650, 310]]]) {
                const at = await toClient(point);
                if (mode === 'keyboard') {
                    await click(at);
                    await tapKey('a');
                } else await rightClick(at);
                await waitFor('!!document.querySelector(".litecontextmenu")', mode + ' canvas menu');
                await type('search');
                await tapKey(ENTER);
                await waitFor('graphcanvas.search_box?.querySelector("input") === document.activeElement', mode + ' focused node search');
                await type('watch');
                await tapKey(ENTER);
                await waitFor(`graph._nodes.some(node => node.type === "basic/watch" && Math.abs(node.pos[0] - ${point[0]}) <= 1 && Math.abs(node.pos[1] - ${point[1]}) <= 1)`,
                    mode + ' insertion at the original canvas position');
            }
        });

        await step('show narrow node labels at editing zoom and allow hover-only display', async () => {
            const result = await json(`(() => {
                graph.clear();
                graphcanvas.ds.reset();
                const { LiteGraph } = __lgSmoke;
                class LabelFixture {
                    constructor() {
                        this.addOutput('Signal', 'number');
                        this.addWidget('number', 'Amount', 1, () => {}, { precision: 1 });
                    }
                }
                LiteGraph.registerNodeType('smoke/label-visibility', LabelFixture);
                const node = graph.add(LiteGraph.createNode('smoke/label-visibility'));
                node.pos = [150, 210];
                node.size = [95, 90];
                const ctx = graphcanvas.ctx;
                const fillText = ctx.fillText;
                const originalMode = graphcanvas.node_label_visibility;
                const inspect = (zoom, hover) => {
                    graphcanvas.ds.scale = zoom;
                    node.mouseOver = hover;
                    const text = [];
                    ctx.fillText = function(value, ...args) { text.push(value); return fillText.call(this, value, ...args); };
                    try { graphcanvas.draw(true, true); } finally { ctx.fillText = fillText; }
                    return [text.includes('Signal'), text.some(value => /^A(?:mount|.*…)$/.test(value))];
                };
                try {
                    const near = inspect(1, false);
                    const mid = inspect(0.7, false);
                    const far = inspect(0.3, false);
                    graphcanvas.node_label_visibility = 'hover';
                    const idle = inspect(1, false);
                    const hovered = inspect(1, true);
                    graphcanvas.node_label_visibility_near = 'show';
                    graphcanvas.node_label_visibility_mid = 'hide';
                    graphcanvas.node_label_visibility_overview = 'show';
                    const nearOverride = inspect(1, false);
                    const midOverride = inspect(0.7, true);
                    const farOverride = inspect(0.3, false);
                    return { near, mid, far, idle, hovered, nearOverride, midOverride, farOverride };
                } finally {
                    graphcanvas.node_label_visibility = originalMode;
                    graphcanvas.node_label_visibility_near = graphcanvas.node_label_visibility_mid = graphcanvas.node_label_visibility_overview = 'inherit';
                    graph.clear();
                    graphcanvas.ds.reset();
                }
            })()`);
            expect(same(result, { near: [true, true], mid: [true, true], far: [false, false], idle: [false, false], hovered: [true, true],
                nearOverride: [true, true], midOverride: [false, false], farOverride: [true, true] }),
                'unexpected rendered labels: ' + JSON.stringify(result));
        });

        await step('round-trip a workflow in the restored legacy editor', async () => {
            const { context: tab } = await browser.send('browsingContext.create', { type: 'tab', background: true });
            try {
                await browser.send('browsingContext.navigate', { context: tab, url: origin + '/editor/editor_legacy.html', wait: 'complete' });
                const response = await browser.send('script.evaluate', { target: { context: tab }, awaitPromise: true, expression: `(async () => {
                    const wait = async (ready) => {
                        for (let i = 0; i < 100; i++) {
                            if (ready()) return;
                            await new Promise(resolve => setTimeout(resolve, 25));
                        }
                        throw new Error("Legacy editor did not respond");
                    };
                    const status = () => document.querySelector('#legacy-status').textContent;
                    await wait(() => document.querySelector('[data-example=legacy-number]'));
                    const upstream = window.LiteGraph.VERSION === 0.4 && graph.constructor === window.LGraph &&
                        !window.LiteGraph.extensions && !window.LiteGraph.allow_scripts;
                    const full = ['#playnode_button', '#playstepnode_button', '#livemode_button', '#maximize_button', '#webgl', '#multiview']
                        .every(selector => document.querySelector(selector));
                    const switchLink = document.querySelector('.lg-editor-switch').getAttribute('href');
                    const catalog = await (await fetch('legacy-examples/index.json')).json();
                    for (const entry of catalog.examples) {
                        const button = document.querySelector('[data-example=' + entry.id + ']');
                        button.click();
                        const expected = await (await fetch('legacy-examples/' + entry.file)).json();
                        await wait(() => status() === 'Workflow opened' && graph._nodes[0]?.id === expected.nodes[0].id
                            && graph._nodes[0]?.type === expected.nodes[0].type && graph._nodes.length === expected.nodes.length);
                        if (!['legacy-audio', 'legacy-delay', 'legacy-reverb', 'legacy-midi'].includes(entry.id)) {
                            document.querySelector('#playstepnode_button').click();
                        }
                    }
                    document.querySelector('[data-example=legacy-number]').click();
                    await wait(() => graph._nodes.length === 2);
                    graph._nodes[0].setProperty('value', 43);
                    const saved = graph.serialize();
                    document.querySelector('#save').click();
                    graph.clear();
                    document.querySelector('#load').click();
                    document.querySelector('#playstepnode_button').click();
                    const savedValue = graph._nodes[1]?.value;
                    graph.clear();
                    const input = document.querySelector('#file');
                    const transfer = new DataTransfer();
                    transfer.items.add(new File([JSON.stringify(saved)], 'upstream.json', { type: 'application/json' }));
                    input.files = transfer.files;
                    input.dispatchEvent(new Event('change'));
                    await wait(() => graph._nodes.length === 2);
                    document.querySelector('#playstepnode_button').click();
                    const play = document.querySelector('#playnode_button');
                    play.click();
                    const playing = graph.status === window.LGraph.STATUS_RUNNING;
                    play.click();
                    const stopped = graph.status === window.LGraph.STATUS_STOPPED;
                    const multiview = document.querySelector('#multiview');
                    const canvases = graph.list_of_graphcanvas.length;
                    multiview.click();
                    const split = graph.list_of_graphcanvas.length === canvases + 1 && !!graphcanvas.viewport;
                    multiview.click();
                    const joined = graph.list_of_graphcanvas.length === canvases && !graphcanvas.viewport;
                    return JSON.stringify({ upstream, full, switchLink, savedValue, playing, stopped, split, joined, version: graph.serialize().version,
                        links: graph.serialize().links.length, value: graph._nodes[1]?.value, status: status() });
                })()` });
                if (response.type === 'exception') throw new StepFailure(`legacy editor threw: ${response.exceptionDetails.text}`);
                const result = JSON.parse(response.result.value);
                expect(result.upstream && result.full && result.switchLink === 'editor_build.html' && result.version === 0.4 &&
                    result.links === 1 && result.savedValue === 43 && result.value === 43 && result.status === 'Workflow opened' &&
                    result.playing && result.stopped && result.split && result.joined,
                    `legacy editor round-trip failed: ${JSON.stringify(result)}`);
            } finally {
                await browser.send('browsingContext.close', { context: tab }).catch(() => {});
            }
        });

        await step('use an editor with a node profile and a host policy', async () => {
            const { context: tab } = await browser.send('browsingContext.create', { type: 'tab', background: true });
            try {
                await browser.send('browsingContext.navigate', { context: tab, url: origin + '/editor/editor_build.html?profile=essential', wait: 'complete' });
                const response = await browser.send('script.evaluate', { target: { context: tab }, awaitPromise: true, expression: `(async () => {
                    const { LiteGraph } = await import('/src/litegraph.js');
                    const { profiles } = LiteGraph;
                    const found = async (query) => {
                        graphcanvas.showSearchBox();
                        const input = document.querySelector('.litesearchbox input');
                        input.value = query;
                        input.dispatchEvent(new Event('input', { bubbles: true }));
                        // typing is debounced: wait until the browse list has given way to results
                        for (let i = 0; i < 50 && document.querySelector('.litesearchbox')?.textContent.includes('Categories'); i++) await new Promise((resolve) => setTimeout(resolve, 20));
                        const text = [...document.querySelectorAll('.litesearchbox .lite-search-item')].map((item) => item.textContent).join('|');
                        document.querySelector('.litesearchbox button[aria-label="Close node search"]').click();
                        return text;
                    };
                    const wait = () => new Promise((resolve) => setTimeout(resolve, 0));
                    const known = !!LiteGraph.registered_node_types['audio/gain'];
                    const essential = await found('gain is:all');
                    const palette = LiteGraph.palette.list({ query: 'gain', canvas: graphcanvas }).map((def) => def.type);
                    graph.configure({ nodes: [{ id: 1, type: 'basic/const', pos: [100, 100], properties: { value: 5 } },
                        { id: 2, type: 'audio/gain', pos: [400, 100], properties: { gain: 0.25 } }], links: [] });
                    graphcanvas.draw(true, true);
                    const inactive = graph.getMissingNodes().map((entry) => entry.type + ':' + entry.blocked?.code);
                    const kept = graph.serialize().nodes[1].properties.gain;
                    const report = profiles.change(graph, 'all');
                    await wait();
                    const back = graph.getNodeById(2).properties.gain;
                    const all = await found('gain');
                    // the host gives this canvas a policy of its own: it becomes a viewer
                    profiles.attach(graphcanvas, { policy: { actions: { edit: false }, reason: 'Viewer.' } });
                    LiteGraph.LGraphCanvas.active_canvas = graphcanvas;
                    graphcanvas.selectNodes([graph.getNodeById(1)]);
                    LiteGraph.commands.execute('litegraph.edit.delete', LiteGraph.commands.contextFor(graphcanvas));
                    graph.remove(graph.getNodeById(1));
                    graphcanvas.draw(true, true);
                    const notice = document.querySelector('.litegraph-execution-notice')?.textContent;
                    return JSON.stringify({ known, essential, palette, inactive, kept, restored: report.restore.length, back, all, nodes: graph._nodes.length, readOnly: graphcanvas.read_only, notice });
                })()` });
                if (response.type === 'exception') throw new StepFailure(`the profile editor threw: ${response.exceptionDetails.text}`);
                const result = JSON.parse(response.result.value);
                expect(result.known && !/audio|▸/i.test(result.essential) && !result.palette.includes('audio/gain') &&
                    result.inactive.join() === 'audio/gain:profile' && result.kept === 0.25 && result.restored === 1 && result.back === 0.25 &&
                    /^Volume/.test(result.all) && !result.all.includes('▸') && result.nodes === 2 && result.readOnly && result.notice === 'The host does not allow deleting nodes. Viewer.',
                    `node profile failed: ${JSON.stringify(result)}`);
            } finally {
                await browser.send('browsingContext.close', { context: tab }).catch(() => {});
            }
        });

        await step('find, wire, edit, save and reopen the baseline nodes', async () => {
            const { context: tab } = await browser.send('browsingContext.create', { type: 'tab', background: true });
            try {
                await browser.send('browsingContext.navigate', { context: tab, url: origin + '/editor/editor_build.html', wait: 'complete' });
                const response = await browser.send('script.evaluate', { target: { context: tab }, awaitPromise: true, expression: `(async () => {
                    const { LiteGraph } = await import('/src/litegraph.js');
                    const until = async (check) => { for (let i = 0; i < 100 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 20)); return check(); };
                    const result = {};
                    graph.stop();
                    graph.clear();
                    // search for the symbol, and insert the first result with Enter
                    graphcanvas.showSearchBox();
                    const input = document.querySelector('.litesearchbox input');
                    input.value = '*';
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                    const first = () => document.querySelector('.litesearchbox .lite-search-item')?.textContent ?? '';
                    await until(() => first().includes('Multiply'));
                    result.first = first().slice(0, 40);
                    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
                    await until(() => graph._nodes.length === 1);
                    const node = graph._nodes[0];
                    result.type = node?.type;
                    const add = (type, x, y) => { const other = LiteGraph.createNode(type); other.pos = [x, y]; graph.add(other); return other; };
                    node.pos = [400, 200];
                    const number = add('basic/const', 100, 200), reader = add('basic/watch', 700, 200), clamp = add('math/clamp', 400, 400);
                    node.connect(0, reader, 0);
                    node.setProperty('A', 6);
                    node.setProperty('B', 7);
                    graphcanvas.draw(true, true);
                    const read = (target = graph) => { target.runStep(); return target.getNodeById(reader.id).getInputData(0); };
                    result.local = read();
                    number.setProperty('value', 0);
                    number.connect(0, node, 1);
                    result.wired = [read(), node.properties.B];
                    // the controls sit inside the node, one row each
                    graphcanvas.draw(true, true);
                    result.fits = [node, clamp].every((item) => item.widgets.length === 2 && item.size[1] >= item.computeSize()[1] && item.size[0] >= item.computeSize()[0]);
                    result.menu = graphcanvas.getNodeMenuOptions(node).some((entry) => entry?.id === 'node.upgrade');
                    graph.configure(JSON.parse(JSON.stringify(graph.serialize())));
                    const again = graph.getNodeById(node.id);
                    again.disconnectInput(1);
                    result.reopened = [read(), again.inputs.length, again.widgets.length];
                    // an old JSON Parse offers its upgrade in the node menu
                    const old = add('basic/jsonparse', 100, 500);
                    old.configure({ properties: {} });
                    const entry = graphcanvas.getNodeMenuOptions(old).find((item) => item?.id === 'node.upgrade');
                    entry?.callback();
                    result.upgraded = [entry?.content, old.properties.on_invalid, graphcanvas.getNodeMenuOptions(old).some((item) => item?.id === 'node.upgrade')];
                    // a list grows with its wires, and every Essential type fits its slots and controls when drawn
                    const list = add('list/make', 700, 500);
                    graph.getNodeById(number.id).connect(0, list, 0);
                    again.connect(0, list, 1);
                    graphcanvas.draw(true, true);
                    result.list = [list.inputs.length, list.size[1] >= list.computeSize()[1]];
                    graph.clear();
                    const essential = Object.keys(LiteGraph.registered_node_types).filter((type) => /^(basic|math|string|list|logic|objects|events)\\//.test(type));
                    essential.forEach((type, index) => add(type, (index % 14) * 260, Math.floor(index / 14) * 260));
                    graphcanvas.ds.scale = 0.3;
                    graphcanvas.draw(true, true);
                    result.drawn = essential.length;
                    result.clipped = graph._nodes.filter((item) => item.size[1] < item.computeSize()[1]).map((item) => item.type);
                    return JSON.stringify(result);
                })()` });
                if (response.type === 'exception') throw new StepFailure(`the baseline nodes threw: ${response.exceptionDetails.text}`);
                const result = JSON.parse(response.result.value);
                expect(result.first.includes('Multiply') && result.type === 'math/multiply' && result.local === 42 && result.wired.join() === '0,7' && result.fits &&
                    !result.menu && result.reopened.join() === '42,2,2' && result.upgraded[0]?.startsWith('Upgrade: ') && result.upgraded[1] === 'inherit' && result.upgraded[2] === false &&
                    result.list.join() === '3,true' && result.drawn > 140 && !result.clipped.length,
                    `baseline nodes failed: ${JSON.stringify(result)}`);
            } finally {
                await browser.send('browsingContext.close', { context: tab }).catch(() => {});
            }
        });

        await step('offer the same nodes in search, palette, Add Node and wire suggestions', async () => {
            const { context: tab } = await browser.send('browsingContext.create', { type: 'tab', background: true });
            try {
                await browser.send('browsingContext.navigate', { context: tab, url: origin + '/editor/editor_build.html', wait: 'complete' });
                const response = await browser.send('script.evaluate', { target: { context: tab }, awaitPromise: true, expression: `(async () => {
                    const { LiteGraph } = await import('/src/litegraph.js');
                    const { LGraphCanvas } = await import('/src/lgraphcanvas.js');
                    const until = async (check) => { for (let i = 0; i < 100 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 20)); return check(); };
                    graph.stop();
                    graph.clear();
                    LGraphCanvas.active_canvas = graphcanvas;
                    const at = { clientX: 300, clientY: 200, canvasX: 300, canvasY: 200, target: graphcanvas.canvas };
                    // the whole Add Node menu, opened category by category without drawing it
                    const menu = () => {
                        const real = LiteGraph.ContextMenu, found = new Map();
                        let entries = [];
                        LiteGraph.ContextMenu = (values) => { entries = values; };
                        const walk = (values) => { for (const entry of values) {
                            if (entry.has_submenu) { entry.callback(entry, null, null, null); walk(entries); } else found.set(entry.value, entry);
                        } };
                        try { LGraphCanvas.onMenuAdd(null, { event: at }, at, null); walk(entries); } finally { LiteGraph.ContextMenu = real; }
                        return found;
                    };
                    const catalog = () => Object.keys(LiteGraph.registered_node_types).filter(LiteGraph.nodeSearch.offering({ canvas: graphcanvas })).sort();
                    const box = () => { graphcanvas.showSearchBox(at); const types = graphcanvas.search_box.searchBox._browsable().map((def) => def.type).sort(); graphcanvas.search_box.close(); return types; };
                    const suggestions = () => {
                        const source = LiteGraph.createNode('basic/const'); graph.add(source);
                        graphcanvas.showConnectionMenu({ nodeFrom: source, slotFrom: source.outputs[0], e: at });
                        const items = [...document.querySelectorAll('.litecontextmenu .litemenu-entry')].filter((item) => item.value?.suggestion);
                        const list = items.map((item) => [item.textContent, item.title, item.value.suggestion.node ?? item.value.suggestion]);
                        const times = items.find((item) => item.textContent === 'A*B');
                        times?.click();
                        const added = graph._nodes.at(-1);
                        const result = { list, added: [added.type, added.inputs?.[0]?.link != null] };
                        document.querySelectorAll('.litecontextmenu').forEach((element) => element.remove());
                        graph.clear();
                        return result;
                    };
                    const result = { profiles: {} };
                    const same = (a, b) => [a.filter((type) => !b.includes(type)), b.filter((type) => !a.includes(type))].flat();
                    for (const profile of [null, 'standard', 'essential', 'all']) {
                        if (profile) LiteGraph.profiles.attach(graph, { profile });
                        const types = catalog(), add = menu(), wire = suggestions();
                        // the palette leaves out subgraph inputs and outputs: they are added from their subgraph
                        const palette = LiteGraph.palette.list({ graph, canvas: graphcanvas }).map((def) => def.type).sort();
                        result.profiles[profile ?? 'none'] = {
                            count: types.length, menu: same(types, [...add.keys()]), box: same(types, box()),
                            palette: same(types.filter((type) => !/^graph\\/(input|output)/.test(type)), palette),
                            wire: wire.list.filter(([, , type]) => !types.includes(type)), suggested: wire.list.length, added: wire.added,
                            names: [...add].filter(([type, entry]) => entry.tooltip !== LiteGraph.getNodeDefinition(type).description).map(([type]) => type),
                            help: wire.list.filter(([label, help]) => !label || label.includes('/') && !label.startsWith('A') || !help),
                        };
                    }
                    // Multiply by name, product and *: one type everywhere
                    result.multiply = [];
                    for (const text of ['Multiply', 'product', '*']) {
                        graphcanvas.showSearchBox(at);
                        const input = document.querySelector('.litesearchbox input');
                        input.value = text;
                        input.dispatchEvent(new Event('input', { bubbles: true }));
                        const first = () => document.querySelector('.litesearchbox .lite-search-item')?.textContent ?? '';
                        await until(() => first().includes('Multiply'));
                        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
                        await until(() => graph._nodes.length === 1);
                        result.multiply.push(graph._nodes[0]?.type, LiteGraph.palette.list({ query: text, graph, canvas: graphcanvas })[0]?.type);
                        graph.clear();
                    }
                    result.multiply.push(menu().get('math/multiply')?.content);
                    // the descriptions reach the socket card and Details
                    const node = LiteGraph.createNode('math/multiply'), curve = LiteGraph.createNode('basic/const');
                    graph.add(node); graph.add(curve);
                    result.socket = graphcanvas.getSlotTooltipText({ node, input: node.inputs[0], slot: 0 }).split('\\n').at(-1);
                    graphcanvas.showShowNodePanel(curve);
                    await until(() => document.querySelector('[data-property="step"] .property_name'));
                    result.details = document.querySelector('[data-property="step"] .property_name')?.title;
                    return JSON.stringify(result);
                })()` });
                if (response.type === 'exception') throw new StepFailure(`the discovery surfaces threw: ${response.exceptionDetails.text}`);
                const result = JSON.parse(response.result.value);
                const profiles = Object.values(result.profiles);
                expect(profiles.every((entry) => entry.count > 100 && entry.suggested > 5 && entry.added.join() === 'math/multiply,true'
                    && ['menu', 'box', 'palette', 'wire', 'names', 'help'].every((key) => !entry[key].length))
                    && result.profiles.essential.count < result.profiles.standard.count && result.profiles.standard.count < result.profiles.all.count
                    && result.multiply.every((found) => found === 'math/multiply' || found === 'Multiply')
                    && result.socket === 'The first factor.' && result.details.startsWith('How far the control moves'),
                `discovery surfaces differ: ${JSON.stringify(result)}`);
            } finally {
                await browser.send('browsingContext.close', { context: tab }).catch(() => {});
            }
        });

        await step('open the example node pack in both styles', async () => {
            const { context: tab } = await browser.send('browsingContext.create', { type: 'tab', background: true });
            try {
                for (const style of ['declarative', 'manual']) {
                    await browser.send('browsingContext.navigate', { context: tab, url: `${origin}/apps/node-pack/?style=${style}`, wait: 'complete' });
                    const response = await browser.send('script.evaluate', { target: { context: tab }, awaitPromise: true, expression: `(async () => {
                        for (let i = 0; i < 100 && !document.body.dataset.ready; i++) await new Promise((resolve) => setTimeout(resolve, 20));
                        const graph = document.querySelector('#graph').data.graph;
                        const titled = (title) => graph._nodes.find((node) => node.title === title);
                        for (let i = 0; i < 100 && titled('Half').value !== 21; i++) await new Promise((resolve) => setTimeout(resolve, 20));
                        titled('Second').onAction?.('press'); titled('Second').triggerSlot(0);
                        // a background tab draws and steps slowly
                        for (let i = 0; i < 200 && titled('Last source').value !== 'in_2'; i++) await new Promise((resolve) => setTimeout(resolve, 20));
                        return JSON.stringify([document.body.dataset.ready, titled('Product').value, titled('Half').value, titled('Last source').value, graph.getMissingNodes().length]);
                    })()` });
                    if (response.type === 'exception') throw new StepFailure(`the example pack threw: ${response.exceptionDetails.text}`);
                    expect(response.result.value === JSON.stringify([style, 42, 21, 'in_2', 0]), `example pack (${style}) failed: ${response.result.value}`);
                }
            } finally {
                await browser.send('browsingContext.close', { context: tab }).catch(() => {});
            }
        });

        await step('compatibility editor: build a Node-RED flow, export it, keep nodes and find the draft again', async () => {
            const { context: tab } = await browser.send('browsingContext.create', { type: 'tab', background: true });
            try {
                await browser.send('browsingContext.navigate', { context: tab, url: origin + '/apps/compat/', wait: 'complete' });
                const result = await browser.send('script.evaluate', { target: { context: tab }, awaitPromise: true, expression: `(async () => {
                    const wait = async (test) => { for (let i = 0; i < 100 && !test(); i++) await new Promise((done) => setTimeout(done, 50)); return !!test(); };
                    await wait(() => document.body.dataset.ready);
                    const button = (text) => [...document.querySelectorAll('#palette .lg-interop-types button')].find((entry) => entry.textContent === text);
                    button('inject').click();
                    const data = new DataTransfer(), box = canvas.canvas.getBoundingClientRect();
                    button('debug').dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: data }));
                    canvas.canvas.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.right - 160, clientY: box.y + 60 }));
                    const [inject, debug] = graph._nodes;
                    inject.connect(0, debug, 0);
                    await new Promise((done) => setTimeout(done, 50));
                    const name = document.querySelector('#inspector [data-focus="field:name"]');
                    name.value = 'Out';
                    name.dispatchEvent(new Event('change'));
                    const { text, issues } = workbench.exportFile();
                    const [flowTab, from, to] = JSON.parse(text);
                    // inserted nodes snap to the 10 px grid
                    const shown = Math.hypot(debug.pos[0] - (box.right - box.x - 160) / canvas.ds.scale + canvas.ds.offset[0], debug.pos[1] - 60 / canvas.ds.scale + canvas.ds.offset[1]);
                    return JSON.stringify({ types: [flowTab.type, from.type, to.type], wired: from.wires[0][0] === to.id, name: to.name, title: debug.title, issues: issues.length, near: shown < 8, sized: canvas.canvas.clientWidth > 300,
                        draft: await wait(() => localStorage.getItem('litegraph.compat.draft')?.includes('"Out"')) });
                })()` });
                expect(result.type === 'success' && same(JSON.parse(result.result.value), { types: ['tab', 'inject', 'debug'], wired: true, name: 'Out', title: 'Out', issues: 0, near: true, sized: true, draft: true }),
                    `compatibility editor: ${JSON.stringify(result.result ?? result.exceptionDetails?.text)}`);
                await browser.send('browsingContext.navigate', { context: tab, url: origin + '/apps/compat/', wait: 'complete' });
                const again = await browser.send('script.evaluate', { target: { context: tab }, awaitPromise: true, expression: `(async () => {
                    const wait = async (test) => { for (let i = 0; i < 100 && !test(); i++) await new Promise((done) => setTimeout(done, 50)); return !!test(); };
                    await wait(() => document.body.dataset.ready);
                    const draft = graph._nodes.map((node) => node.title);
                    canvas.selectNodes(graph._nodes);
                    workbench.keep('Pair');
                    const kept = document.querySelector('#palette .lg-interop-types button');
                    const title = kept.textContent;
                    kept.click();
                    const list = [...document.querySelectorAll('#palette .lg-interop-lists input[type=checkbox]')].find((input) => !input.checked);
                    const before = workbench.activePacks.length;
                    list.click();
                    const listed = await wait(() => workbench.activePacks.length === before + 1);
                    const made = { nodes: graph._nodes.length, wires: Object.keys(graph.links).length };
                    const remembered = JSON.parse(localStorage.getItem('litegraph.compat.lists'))?.length === before + 1;
                    localStorage.clear();
                    return JSON.stringify({ draft, title, ...made, listed, remembered });
                })()` });
                expect(again.type === 'success' && same(JSON.parse(again.result.value), { draft: ['inject', 'Out'], title: 'Pair', nodes: 4, wires: 2, listed: true, remembered: true }),
                    `compatibility editor after a reload: ${JSON.stringify(again.result ?? again.exceptionDetails?.text)}`);
            } finally {
                await browser.send('browsingContext.close', { context: tab }).catch(() => {});
            }
        });

        await step('open both minimal editor examples', async () => {
            const { context: tab } = await browser.send('browsingContext.create', { type: 'tab', background: true });
            try {
                for (const [page, probe] of [
                    ['editor_legacy_minimal.html', `document.querySelector('#demo').click();
                        document.querySelector('#step').click();
                        return window.LiteGraph.VERSION === 0.4 && graph._nodes[1].value === 42;`],
                    ['editor_embed.html', `const canvas = document.querySelector('#graph');
                        const [number, watch] = canvas.data.graph._nodes;
                        if (watch.value !== 42) return false;
                        number.setProperty('value', 17);
                        document.querySelector('#step').click();
                        return watch.value === 17 && canvas.width > 300;`],
                ]) {
                    await browser.send('browsingContext.navigate', { context: tab, url: origin + '/editor/' + page, wait: 'complete' });
                    const result = await browser.send('script.evaluate', { target: { context: tab }, awaitPromise: false,
                        expression: `(() => { ${probe} })()` });
                    expect(result.type === 'success' && result.result.value === true, `minimal editor failed: ${page}`);
                }
            } finally {
                await browser.send('browsingContext.close', { context: tab }).catch(() => {});
            }
        });
    } catch (error) {
        failed = true;
        say(`FAIL - ${error.stack ?? error.message}`);
    } finally {
        clearTimeout(watchdog);
        await browser?.close();
        server.closeAllConnections?.();
        await new Promise((resolve) => server.close(resolve));
    }

    const passed = results.filter((r) => r.status === 'pass').length;
    const total = results.length;
    say(`browser smoke: ${passed}/${total} passed${failed ? ' FAIL' : ''} (firefox ${browser?.capabilities?.browserVersion ?? 'n/a'})`);
    return failed ? 1 : 0;
}

process.exitCode = await main();
