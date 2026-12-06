import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';

/**
 * The search box while a link is dragged (node search plan, step 5): results come from
 * NodeSearch.contextMatch, closer types rank first, and inserting a result connects the slot the
 * search offered rather than the first slot connectByType would guess.
 */
let dom;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Source { constructor() { this.addOutput('n', 'number'); this.addOutput('e', LiteGraph.EVENT); } }
    // a wildcard input first: connectByType would take it; the search offers the number input
    class Pair { constructor() { this.addInput('any', '*'); this.addInput('n', 'number'); this.addOutput('out', 'number'); } }
    class OnlyAny { constructor() { this.addInput('any', '*'); } }
    class Text { constructor() { this.addInput('s', 'string'); } }
    LiteGraph.registerNodeType('sbx/source', Source);
    LiteGraph.registerNodeType('sbx/pair', Pair);
    LiteGraph.registerNodeType('sbx/only_any', OnlyAny);
    LiteGraph.registerNodeType('sbx/text', Text);
});
beforeEach(() => {
    dom = new JSDOM('<main></main>', { pretendToBeVisual: true });
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ width: 10, addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } });
    for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => { dom.window.close(); delete globalThis.window; delete globalThis.document; jest.restoreAllMocks(); });

function setup() {
    const graph = new LGraph();
    const el = document.createElement('canvas');
    el.width = 800; el.height = 600;
    document.body.appendChild(el);
    jest.spyOn(LGraphCanvas.prototype, 'draw').mockImplementation(() => {});
    const canvas = new LGraphCanvas(el, graph);
    const source = LiteGraph.createNode('sbx/source');
    graph.add(source);
    return { graph, canvas, source };
}

const event = (canvas) => new window.MouseEvent('dblclick', { clientX: 200, clientY: 200 });
const enter = (canvas, text) => {
    const input = canvas.search_box.querySelector('input');
    input.value = text;
    input.dispatchEvent(new window.KeyboardEvent('keydown', { keyCode: 13 }));
};
const shown = (canvas) => {
    const input = canvas.search_box.querySelector('input');
    input.value = 'sbx';
    input.dispatchEvent(new window.KeyboardEvent('keydown', { keyCode: 65 }));
    jest.runOnlyPendingTimers();
    return [...canvas.search_box.querySelectorAll('.lite-search-item')].map((item) => [unescape(item.dataset.type), item.classList.contains('generic_type')]);
};

test('inserting from a number output connects the number input, not the first wildcard', () => {
    const { graph, canvas, source } = setup();
    canvas.showSearchBox(event(canvas), { node_from: source, slot_from: 0, type_filter_in: 'number' });
    enter(canvas, 'sbx pair');
    const node = graph._nodes.find((n) => n.type === 'sbx/pair');
    expect(node).toBeTruthy();
    expect(node.inputs[1].link).not.toBeNull();
    expect(node.inputs[0].link).toBeNull();
});

test('with the type filter on, only compatible nodes show; wildcards are marked generic and rank after exact types', () => {
    // the type filter needs the slot-type registry (LiteGraph.auto_load_slot_types, or registered by hand)
    for (const [type, slot] of [['sbx/pair', '*'], ['sbx/pair', 'number'], ['sbx/only_any', '*'], ['sbx/text', 'string']]) LiteGraph.registerNodeAndSlotType(type, slot);
    jest.useFakeTimers({ doNotFake: ['performance'] });
    try {
        const { canvas, source } = setup();
        canvas.showSearchBox(event(canvas), { node_from: source, slot_from: 0, type_filter_in: 'number', do_type_filter: true });
        const items = shown(canvas);
        const types = items.map(([type]) => type);
        expect(types).not.toContain('sbx/text');                  // a string input does not take a number
        expect(types.indexOf('sbx/pair')).toBeLessThan(types.indexOf('sbx/only_any'));
        expect(items.find(([type]) => type === 'sbx/only_any')[1]).toBe(true);
        expect(items.find(([type]) => type === 'sbx/pair')[1]).toBe(false);
        canvas.search_box.close();
    } finally {
        jest.useRealTimers();
    }
});

test('the search box never constructs a node to learn its slots', () => {
    let built = 0;
    class Probe { constructor() { built++; this.addInput('n', 'number'); } }
    LiteGraph.registerNodeType('sbx/probe_counter', Probe); // no def slots, not in the slot-type registry
    built = 0;
    const { canvas, source } = setup();
    canvas.showSearchBox(event(canvas), { node_from: source, slot_from: 0, type_filter_in: 'number' });
    const input = canvas.search_box.querySelector('input');
    input.value = 'probe';
    input.dispatchEvent(new window.KeyboardEvent('keydown', { keyCode: 13 }));
    expect(built).toBe(1); // only the inserted node
    LiteGraph.unregisterNodeType('sbx/probe_counter');
});

test('an insertion is recorded for ranking, and a favourite leads the box (node search plan, step 6)', () => {
    const usage = LiteGraph.nodeSearch.usage;
    usage.clear({ favorites: true });
    jest.useFakeTimers({ doNotFake: ['performance'] });
    try {
        const { canvas, source } = setup();
        canvas.showSearchBox(event(canvas), { node_from: source, slot_from: 0, type_filter_in: 'number' });
        enter(canvas, 'sbx pair');
        expect(usage.recent()[0]).toBe('sbx/pair');
        expect(usage.count('sbx/pair')).toBe(1);
        // with no link dragged, the text ties: the favourite first, then the recent type
        usage.toggleFavorite('sbx/only_any');
        canvas.showSearchBox(event(canvas), {});
        expect(shown(canvas).slice(0, 2).map(([type]) => type)).toEqual(['sbx/only_any', 'sbx/pair']);
        canvas.search_box.close();
    } finally {
        jest.useRealTimers();
        usage.clear({ favorites: true });
    }
});
