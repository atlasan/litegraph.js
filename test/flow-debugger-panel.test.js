// The flow debugger in the editor: commands, the Trace panel's controls, markers, and where the
// breakpoints are kept (roadmap FLW-16).
import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import '../src/subgraph.js';
import '../src/extensions/view_tools.js';
import { documentDebugger, flowDebuggerExtension } from '../src/extensions/flow_debugger.js';

let dom, graph, canvas, source, sink, drawn;
const run = (id, extra = {}) => LiteGraph.commands.execute(`litegraph.debug.${id}`, LiteGraph.commands.contextFor(canvas, extra));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const text = () => canvas.tool_panel?.textContent ?? '';
const button = (label) => [...canvas.tool_panel.querySelectorAll('button')].find((el) => el.textContent === label);
const debug = () => documentDebugger(graph, { create: false });

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Source {
        constructor() { this.addOutput('n', 'number'); this.addProperty('n', 0); }
        onExecute() { this.setOutputData(0, ++this.properties.n); }
    }
    class Sink { constructor() { this.addInput('in', 'number'); this.addInput('go', LiteGraph.ACTION); } onExecute() {} onAction() {} }
    LiteGraph.registerNodeType('flowdebug/source', Source);
    LiteGraph.registerNodeType('flowdebug/sink', Sink);
});
beforeEach(() => {
    dom = new JSDOM('<main></main>', { pretendToBeVisual: true });
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    drawn = [];
    const target = {};
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy(target, {
        get: (t, key) => (key in t ? t[key] : (...args) => { if (key === 'fillText') drawn.push(args[0]); return { width: 10, addColorStop() {} }; }),
        set: (t, key, value) => { t[key] = value; return true; },
    });
    for (const level of ['info', 'debug', 'log', 'warn', 'error']) jest.spyOn(console, level).mockImplementation(() => {});
    graph = new LGraph();
    source = LiteGraph.createNode('flowdebug/source'); source.pos = [50, 100]; graph.add(source);
    sink = LiteGraph.createNode('flowdebug/sink'); sink.pos = [400, 100]; graph.add(sink);
    for (const node of [source, sink]) node.mode = LiteGraph.ALWAYS;
    source.connect(0, sink, 0);
    const el = document.createElement('canvas'); el.width = 800; el.height = 600;
    document.querySelector('main').appendChild(el);
    canvas = new LGraphCanvas(el, graph, { skip_render: true });
    LGraphCanvas.active_canvas = canvas;
    LiteGraph.extensions.attachCanvas(canvas);
    graph.status = LGraph.STATUS_RUNNING;
});
afterEach(() => {
    debug()?.detach();
    canvas.closePanels();
    canvas.dispose();
    LiteGraph.settings.resetAll('LiteGraph.');
    dom.window.close(); delete globalThis.window; delete globalThis.document;
    jest.restoreAllMocks();
    expect(LiteGraph._debug_gate).toBeNull();
});

test('nothing is made before the first breakpoint; F9 sets and removes it on the selection', () => {
    graph.runStep();
    expect(debug()).toBeNull();
    canvas.selectNodes([source, sink]);
    expect(LiteGraph.keybindings.commandFor?.('f9') ?? 'litegraph.debug.toggleBreakpoint').toBe('litegraph.debug.toggleBreakpoint');
    run('toggleBreakpoint');
    expect(debug().listBreakpoints()).toHaveLength(2);
    run('toggleBreakpoint');
    expect(debug().listBreakpoints()).toHaveLength(0);
    expect(debug().active).toBe(false);
});

test('a stop opens the panel with the values, selects the node, and the buttons step and go on', async () => {
    run('toggleBreakpoint', { node: sink });
    graph.runStep();
    await settle();
    expect(graph.paused).toBe(true);
    expect(canvas.tool_panel.panel_id).toBe('trace');
    expect(canvas.selected_nodes[sink.id]).toBe(sink);
    expect(text()).toContain(`Paused at ${sink.title}`);
    expect(text()).toContain('2 of 2');
    expect(canvas.tool_panel.querySelector('.lg-debug-value').textContent).toBe('1');
    drawn.length = 0;
    canvas.ds.scale = 1;
    canvas.background_image = null;
    canvas.draw(true, true);
    expect(drawn).toContain('1'); // beside the slots

    button('◀').click(); await settle();
    expect(text()).toContain('1 of 2');
    expect(canvas.selected_nodes[source.id]).toBe(source);

    button('Step').click(); await settle();
    expect([source.properties.n, graph.paused]).toEqual([2, true]);
    debug().removeBreakpoint(sink);
    button('Continue').click(); await settle();
    expect([graph.paused, debug().moment]).toEqual([false, null]);
});

test('events wait while it is paused, and the panel says for whom', async () => {
    run('toggleBreakpoint', { node: sink });
    graph.runStep();
    source.actionDo('x');
    sink.actionDo('go', 5);
    await settle();
    expect(text()).toMatch(/2 events waiting/);
    LiteGraph.settings.set('LiteGraph.Debug.EventsWhilePaused', 'drop');
    sink.actionDo('go', 6);
    await settle();
    expect(text()).toMatch(/1 refused/);
});

test('conditions, every Nth time and log only are edited in the panel', async () => {
    run('editBreakpoint', { node: sink }); await settle();
    const row = (name) => canvas.tool_panel.querySelector(`[data-property="${name}"]`);
    expect(row('debug_every')).not.toBeNull();
    // the rows of a breakpoint's conditions are not breakpoints
    expect(row('debug_every').closest('details').querySelector('.lg-section-count').textContent).toBe('1');
    row('debug_input').editor.element.dispatchEvent(new dom.window.Event('x')); // the row is a real editor
    debug().addBreakpoint(sink, { when: { input: 'in', is: 'above', value: '2' } }); await settle();
    expect(row('debug_value').value).toBe('2');
    graph.runStep(); graph.runStep();
    expect(graph.paused).toBe(false);
    graph.runStep();
    expect(graph.paused).toBe(true);
    debug().resume();
    debug().addBreakpoint(sink, { when: null, log: true });
    graph.runStep(); await settle();
    expect(graph.paused).toBe(false);
    canvas.tool_panel.refresh();
    expect(text()).toContain('in: 4');
});

test('breakpoints are kept on this computer by document, and come back when it is loaded again', () => {
    run('toggleBreakpoint', { node: sink });
    run('watch', { node: source, slot: { output: source.outputs[0], slot: 0 } });
    const saved = JSON.parse(JSON.stringify(graph.serialize()));
    expect(JSON.stringify(saved)).not.toContain('breakpoint');
    expect(Object.keys(LiteGraph.settings.get('LiteGraph.Debug.Documents'))).toEqual([graph.id]);

    const again = new LGraph(saved);
    canvas.setGraph(again);
    expect(debug().active).toBe(false); // no canvas shows it
    const back = documentDebugger(again, { create: false });
    expect(back.listBreakpoints().map(({ path }) => path)).toEqual([String(sink.id)]);
    expect(back.listWatches().map(({ slot }) => slot)).toEqual(['n']);
    back.clear();
    expect(LiteGraph.settings.get('LiteGraph.Debug.Documents')).toEqual({});
    canvas.setGraph(graph);
    expect(debug().active).toBe(true);
});

test('another document loaded into the same graph brings its own breakpoints', () => {
    const other = new LGraph();
    other.add(LiteGraph.createNode('flowdebug/source'));
    const data = other.serialize();
    run('toggleBreakpoint', { node: sink });
    const own = graph.serialize();
    graph.configure(data);
    expect(debug().listBreakpoints()).toEqual([]);
    graph.configure(own);
    expect(debug().listBreakpoints()).toHaveLength(1);
});

test('KeepBreakpoints document saves them with the graph, session nowhere', () => {
    LiteGraph.settings.set('LiteGraph.Debug.KeepBreakpoints', 'document');
    run('toggleBreakpoint', { node: sink });
    const saved = graph.serialize();
    expect(saved.extra.debug.breakpoints).toHaveLength(1);
    expect(LiteGraph.settings.get('LiteGraph.Debug.Documents')).toEqual({});
    const again = new LGraph(JSON.parse(JSON.stringify(saved)));
    canvas.setGraph(again);
    expect(documentDebugger(again).listBreakpoints()).toHaveLength(1);
    documentDebugger(again).clear();
    expect(again.serialize().extra.debug).toBeUndefined();
    canvas.setGraph(graph);
    LiteGraph.settings.set('LiteGraph.Debug.KeepBreakpoints', 'session');
    debug().clear();
    run('toggleBreakpoint', { node: source });
    expect(LiteGraph.settings.get('LiteGraph.Debug.Documents')).toEqual({});
});

test('the setting and the extension switch it off; the breakpoints stay', () => {
    run('toggleBreakpoint', { node: sink });
    run('toggleBreakpoints');
    graph.runStep();
    expect([graph.paused, debug().listBreakpoints().length, debug().active]).toEqual([false, 1, false]);
    run('toggleBreakpoints');
    LiteGraph.extensions.setEnabled(flowDebuggerExtension.name, false);
    graph.runStep();
    expect([graph.paused, LiteGraph.commands.has('litegraph.debug.step')]).toEqual([false, false]);
    LiteGraph.extensions.setEnabled(flowDebuggerExtension.name, true);
    graph.runStep();
    expect(graph.paused).toBe(true);
});

test('a canvas that leaves a paused document lets it go on', () => {
    run('toggleBreakpoint', { node: sink });
    graph.runStep();
    expect(graph.paused).toBe(true);
    canvas.setGraph(new LGraph());
    expect([graph.paused, debug().active]).toEqual([false, false]);
});

test('Pause stops without a breakpoint, now or when the graph first runs something', async () => {
    run('pause');
    expect([graph.paused, debug().moment.reason]).toEqual([true, 'pause']);
    run('continue');
    expect([graph.paused, debug().active]).toEqual([false, false]);
    graph.status = LGraph.STATUS_STOPPED;
    sink.actionDo('go', 1);
    run('pause');
    expect(graph.paused).toBe(false);
    graph.status = LGraph.STATUS_RUNNING;
    graph.runStep();
    expect(graph.paused).toBe(true);
    run('continue');
});

test('a stop in a graph that does not run is shown and can be closed', async () => {
    graph.status = LGraph.STATUS_STOPPED;
    run('toggleBreakpoint', { node: sink });
    sink.actionDo('go', 1);
    await settle();
    expect(text()).toContain('Stopped here');
    button('Close').click(); await settle();
    expect(text()).toContain('Waiting for a breakpoint');
});

test('a view of the running copy shares the debugger of the document, whichever opens first', async () => {
    const stored = { [graph.id]: { breakpoints: [{ path: String(sink.id) }] } };
    LiteGraph.settings.set('LiteGraph.Debug.Documents', stored);
    // a host may compare an id, which both have
    const twin = (own) => (other) => other !== own && other.id === own.id;
    const copy = new LGraph(JSON.parse(JSON.stringify(graph.serialize())));
    graph.status = LGraph.STATUS_STOPPED; copy.status = LGraph.STATUS_RUNNING;
    graph.isRunningCopy = twin(graph); copy.isRunningCopy = twin(copy);
    const el = document.createElement('canvas');
    document.querySelector('main').appendChild(el);
    canvas.setGraph(new LGraph());
    const live = new LGraphCanvas(el, null, { skip_render: true, skip_events: true });
    live.setGraph(copy); // the copy's own, for now
    canvas.setGraph(graph);
    expect(documentDebugger(copy) === documentDebugger(graph)).toBe(true);
    const stops = [];
    canvas.events.on('debug-paused', ({ detail }) => stops.push(detail.moment.hit.path));
    copy.runStep(); await settle();
    expect([copy.paused, stops, canvas.tool_panel.panel_id, live.tool_panel ?? null]).toEqual([true, [String(sink.id)], 'trace', null]);
    expect(button('Stop graph')).toBeUndefined();
    button('Continue').click();
    expect(copy.paused).toBe(false);
    live.dispose();
    expect(debug().active).toBe(true);
    copy.stop();
});
