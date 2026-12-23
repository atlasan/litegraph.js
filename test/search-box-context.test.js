import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { NodeSearch } from '../src/nodesearch.js';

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

describe('learning undeclared slots (LiteGraph.Search.ProbeSlots)', () => {
    let built;
    beforeAll(() => {
        // no def slots and not in the slot-type registry: only a probe instance tells the slots
        class Probe { constructor() { built++; this.addInput('n', 'number'); } }
        class AudioProbe { static capabilities = ['audio']; constructor() { built++; this.addInput('n', 'number'); } }
        LiteGraph.registerNodeType('sbx/probe_counter', Probe);
        LiteGraph.registerNodeType('sbx/probe_audio', AudioProbe);
    });
    afterAll(() => {
        LiteGraph.unregisterNodeType('sbx/probe_counter');
        LiteGraph.unregisterNodeType('sbx/probe_audio');
    });
    afterEach(() => LiteGraph.settings.reset('LiteGraph.Search.ProbeSlots'));

    const search = (canvas, source, text) => {
        canvas.showSearchBox(event(canvas), { node_from: source, slot_from: 0, type_filter_in: 'number' });
        const input = canvas.search_box.querySelector('input');
        input.value = text;
        input.dispatchEvent(new window.KeyboardEvent('keydown', { keyCode: 65 }));
        canvas.search_box.searchBox.refresh();
        return [...canvas.search_box.querySelectorAll('.lite-search-item')].map((item) => unescape(item.dataset.type));
    };

    test('safe (default): a node without device capabilities is built once and ranked', () => {
        const { canvas, source } = setup();
        built = 0;
        expect(search(canvas, source, 'probe')).toContain('sbx/probe_counter');
        expect(built).toBe(1);
        search(canvas, source, 'probe c');
        expect(built).toBe(1); // cached per class
        canvas.search_box.close();
    });

    test('safe never builds a node that declares an audio capability', () => {
        expect(LiteGraph.getNodeDefinition('sbx/probe_audio').capabilities).toContain('audio');
        LiteGraph.settings.set('LiteGraph.Search.ShowUnsupported', true); // jsdom has no audio
        const { canvas, source } = setup();
        built = 0;
        expect(search(canvas, source, 'probe audio')).toContain('sbx/probe_audio'); // considered, listed unranked
        expect(built).toBe(0);
        canvas.search_box.close();
        LiteGraph.settings.reset('LiteGraph.Search.ShowUnsupported');
    });

    test('off never builds a node: the search box only inserts', () => {
        LiteGraph.settings.set('LiteGraph.Search.ProbeSlots', 'off');
        let count = 0;
        class Fresh { constructor() { count++; this.addInput('n', 'number'); } }
        LiteGraph.registerNodeType('sbx/probe_fresh', Fresh);
        try {
            const { canvas, source } = setup();
            canvas.showSearchBox(event(canvas), { node_from: source, slot_from: 0, type_filter_in: 'number' });
            const input = canvas.search_box.querySelector('input');
            input.value = 'fresh';
            input.dispatchEvent(new window.KeyboardEvent('keydown', { keyCode: 13 }));
            expect(count).toBe(1); // only the inserted node
        } finally {
            LiteGraph.unregisterNodeType('sbx/probe_fresh');
        }
    });

    test('mayProbe follows the declared capabilities', () => {
        const def = (capabilities) => ({ type: 'x', capabilities });
        expect(NodeSearch.mayProbe(def([]), 'safe')).toBe(true);
        expect(NodeSearch.mayProbe(def(['browser', 'dom', 'webgl']), 'safe')).toBe(true);
        expect(NodeSearch.mayProbe(def(['midi']), 'safe')).toBe(false);
        expect(NodeSearch.mayProbe(def(['custom-device']), 'safe')).toBe(false);
        expect(NodeSearch.mayProbe(def(['midi']), true)).toBe(true);
        expect(NodeSearch.mayProbe(def([]), false)).toBe(false);
    });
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

describe('providers in the search box (node search plan, step 7)', () => {
    /** a definition [x * 3] (ComfyUI shape) over sbx/pair */
    const triple = () => ({
        id: 'sbx-triple-0000-4000-8000-000000000001', version: 1, name: 'Triple Box',
        inputNode: { id: -10, bounding: [-200, 0, 120, 60] }, outputNode: { id: -20, bounding: [400, 0, 120, 60] },
        inputs: [{ id: 'in-x', name: 'x', type: 'number', linkIds: [1] }], outputs: [{ id: 'out-y', name: 'y', type: 'number', linkIds: [2] }],
        nodes: [{ id: 5, type: 'sbx/pair', pos: [0, 0], size: [140, 60], flags: {}, mode: 0, properties: {},
            inputs: [{ name: 'any', type: '*', link: null }, { name: 'n', type: 'number', link: 1 }], outputs: [{ name: 'out', type: 'number', links: [2] }] }],
        links: [{ id: 1, origin_id: -10, origin_slot: 0, target_id: 5, target_slot: 1, type: 'number' },
            { id: 2, origin_id: 5, origin_slot: 0, target_id: -20, target_slot: 0, type: 'number' }],
    });
    const rows = (canvas, text) => {
        const input = canvas.search_box.querySelector('input');
        input.value = text;
        input.dispatchEvent(new window.KeyboardEvent('keydown', { keyCode: 65 }));
        jest.runOnlyPendingTimers();
        return [...canvas.search_box.querySelectorAll('.lite-search-item')].map((item) => ({ name: unescape(item.dataset.type), label: item.querySelector('.lg-sb-title')?.textContent, className: item.className }));
    };
    afterEach(() => {
        delete LiteGraph.searchbox_extras['sbx doubled'];
        LiteGraph.nodeSearch.usage.clear({ favorites: true });
        LiteGraph.actionHistory_enabled = false;
    });

    test('a search box extra is ranked by its description and inserts configured, as before', () => {
        LiteGraph.registerSearchboxExtra('sbx/pair', 'SBX Doubled', { title: 'Doubled' });
        jest.useFakeTimers({ doNotFake: ['performance'] });
        try {
            const { graph, canvas } = setup();
            canvas.showSearchBox(event(canvas), {});
            const listed = rows(canvas, 'doubled');
            expect(listed[0]).toEqual(expect.objectContaining({ name: 'SBX Doubled' }));
            expect(listed[0].className).toContain('searchbox_extra');
            const chosen = [];
            canvas.onSearchBoxSelection = (name) => { chosen.push(name); }; // observed, not handled
            enter(canvas, 'doubled');
            const node = graph._nodes.find((n) => n.type === 'sbx/pair');
            expect(node.title).toBe('Doubled');
            expect(chosen).toEqual(['SBX Doubled']);
            expect(LiteGraph.nodeSearch.usage.recent()[0]).toBe('presets:sbx doubled');
        } finally {
            jest.useRealTimers();
        }
    });

    test.each(['click', 'Enter'])('a query- and context-dependent provider row inserts via %s', (method) => {
        const items = jest.fn(({ query, context }) => (
            query?.terms.includes('special') && context?.from === 'output' && context.type === 'number'
                ? [{ id: 'special', title: 'Special Pair', type: 'sbx/pair' }]
                : []
        ));
        const dispose = LiteGraph.nodeSearch.registerSearchProvider({
            id: 'sbx-query',
            items,
            create: () => LiteGraph.createNode('sbx/pair'),
        });
        jest.useFakeTimers({ doNotFake: ['performance'] });
        try {
            const { graph, canvas, source } = setup();
            const selection = jest.fn();
            canvas.onSearchBoxSelection = selection;
            canvas.showSearchBox(event(canvas), { node_from: source, slot_from: 0, type_filter_in: 'number' });
            expect(rows(canvas, 'special')[0].name).toBe('sbx-query:special');
            items.mockClear();
            const row = canvas.search_box.querySelector('.lite-search-item');
            if (method === 'click') row.click();
            else enter(canvas, 'special');
            expect(items).not.toHaveBeenCalled();
            expect(selection).toHaveBeenCalledWith('sbx-query:special', expect.anything(), canvas);
            const inserted = graph._nodes.find((node) => node.type === 'sbx/pair');
            expect(inserted?.inputs[1].link).toEqual(expect.any(Number));
            expect(LiteGraph.nodeSearch.usage.recent()[0]).toBe('sbx-query:special');
        } finally {
            dispose();
            jest.useRealTimers();
        }
    });

    test('a subgraph definition shows by name, inserts linked and connected, in one undo step', () => {
        jest.useFakeTimers({ doNotFake: ['performance'] });
        try {
            const { graph, canvas, source } = setup();
            LiteGraph.actionHistory_enabled = true;
            const first = graph.insertDefinition(triple(), { pos: [0, 300] }); // the first saved change is the history baseline
            const id = first.properties.subgraph_id;
            graph.add(LiteGraph.createNode('sbx/text'));                       // so undo has a step to go back to
            canvas.showSearchBox(event(canvas), { node_from: source, slot_from: 0, type_filter_in: 'number' });
            const listed = rows(canvas, 'triple box');
            expect(listed[0]).toEqual(expect.objectContaining({ name: `subgraphs:${id}`, label: 'Triple Box' }));
            expect(listed[0].className).toContain('search_provider_subgraph');
            const count = graph._nodes.length;
            enter(canvas, 'triple box');
            const inserted = graph._nodes.filter((n) => n.type === 'graph/subgraph' && n !== first);
            expect(inserted).toHaveLength(1);
            expect(inserted[0].properties.subgraph_id).toBe(id);
            expect(inserted[0].inputs[0].link).not.toBeNull();
            expect(graph._nodes.length).toBe(count + 1);
            graph.actionHistoryBack();
            expect(graph._nodes.length).toBe(count);
        } finally {
            jest.useRealTimers();
        }
    });
});
