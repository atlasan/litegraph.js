import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';

/**
 * The search box UI (node search plan, step 8, src/searchbox.js): structure and ARIA, keys,
 * multi-add, one undo step, the hooks, browsing, completion, favourites, chips and settings.
 */
let dom;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    const reg = (type, def, inputs = [], outputs = []) => {
        class N {
            static def = { ...def, inputs: inputs.map(([name, t]) => ({ name, type: t })), outputs: outputs.map(([name, t]) => ({ name, type: t })) };
            constructor() { for (const [n, t] of inputs) this.addInput(n, t); for (const [n, t] of outputs) this.addOutput(n, t); }
        }
        LiteGraph.registerNodeType(type, N);
    };
    reg('ubx/source', { display_name: 'Ubx Source', category: 'ubx' }, [], [['n', 'number'], ['s', 'string']]);
    reg('ubx/adder', { display_name: 'Ubx Adder', category: 'ubx/math', description: 'adds two numbers', usage: 'Connect two numbers.' }, [['a', 'number'], ['b', 'number']], [['sum', 'number']]);
    reg('ubx/scaler', { display_name: 'Ubx Scaler', category: 'ubx/math' }, [['x', 'number']], [['y', 'number']]);
    reg('ubx/upper', { display_name: 'Ubx Upper', category: 'ubx/text' }, [['s', 'string']], [['s', 'string']]);
});
beforeEach(() => {
    dom = new JSDOM('<main></main>', { pretendToBeVisual: true });
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ width: 10, addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } });
    for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
    jest.useFakeTimers({ doNotFake: ['performance'] });
});
afterEach(() => {
    jest.useRealTimers();
    LiteGraph.nodeSearch.usage.clear({ favorites: true });
    for (const id of ['LiteGraph.Search.Limit', 'LiteGraph.Search.TypeSelects', 'LiteGraph.Search.GroupBy']) LiteGraph.settings.reset(id);
    LiteGraph.actionHistory_enabled = false;
    dom.window.close(); delete globalThis.window; delete globalThis.document;
    jest.restoreAllMocks();
});

function setup() {
    const graph = new LGraph();
    const el = document.createElement('canvas');
    el.width = 800; el.height = 600;
    document.body.appendChild(el);
    jest.spyOn(LGraphCanvas.prototype, 'draw').mockImplementation(() => {});
    const canvas = new LGraphCanvas(el, graph);
    return { graph, canvas };
}
const at = (x = 200, y = 200) => new window.MouseEvent('dblclick', { clientX: x, clientY: y });
const box = (canvas) => canvas.search_box.searchBox;
const key = (canvas, name, init = {}) => canvas.search_box.querySelector('input').dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
const type = (canvas, text) => {
    const input = canvas.search_box.querySelector('input');
    input.value = text;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    jest.runOnlyPendingTimers();
};
const types = (canvas) => [...canvas.search_box.querySelectorAll('.lite-search-item')].map((row) => unescape(row.dataset.type ?? ''));
const titles = (canvas) => [...canvas.search_box.querySelectorAll('.lite-search-item')].map((row) => row.querySelector('.lg-sb-title')?.textContent);
const onlyUbx = (canvas) => { canvas.filter = null; }; // all fixtures share the ubx prefix; queries say "ubx"

test('structure and ARIA: dialog, combobox, listbox, options, details pane', () => {
    const { canvas } = setup();
    onlyUbx(canvas);
    canvas.showSearchBox(at());
    const dialog = canvas.search_box;
    expect(dialog.getAttribute('role')).toBe('dialog');
    const input = dialog.querySelector('input');
    expect(input.getAttribute('role')).toBe('combobox');
    const list = dialog.querySelector('[role=listbox]');
    expect(input.getAttribute('aria-controls')).toBe(list.id);
    expect(dialog.querySelector('button[aria-label="Close node search"]')).toBeTruthy();
    type(canvas, 'ubx adder');
    const rows = [...list.querySelectorAll('[role=option]')];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].dataset.type).toBe('ubx/adder');
    expect(rows[0].querySelector('.lg-sb-title mark')).toBeTruthy();           // matched letters marked
    expect(rows[0].querySelector('.lg-sb-path').textContent).toBe('ubx / math');
    expect([...rows[0].querySelectorAll('.lg-sb-slot')].map((s) => s.textContent)).toEqual(['number', 'number', 'number']);
    expect(dialog.querySelector('.lg-sb-details').textContent).toContain('adds two numbers');
    expect(dialog.querySelector('.lg-sb-details').textContent).toContain('Connect two numbers.');
    key(canvas, 'ArrowDown');
    expect(rows[0].getAttribute('aria-selected')).toBe('true');
    expect(rows[0].classList.contains('selected')).toBe(true);
    expect(input.getAttribute('aria-activedescendant')).toBe(rows[0].id);
    expect(dialog.querySelector('.lg-sb-count').textContent).toMatch(/result/);
    canvas.search_box.close();
});

test('keyboard only: type, move down, Enter adds that node and closes the box', () => {
    const { graph, canvas } = setup();
    canvas.showSearchBox(at());
    type(canvas, 'ubx math');
    const listed = types(canvas);
    expect(listed.slice(0, 2).sort()).toEqual(['ubx/adder', 'ubx/scaler']);
    key(canvas, 'ArrowDown');
    key(canvas, 'ArrowDown');
    key(canvas, 'Enter');
    expect(canvas.search_box).toBeNull();
    expect(graph._nodes.map((n) => n.type)).toEqual([listed[1]]);
});

test('the initial query renders immediately, with the caret ready for more text', () => {
    const { graph, canvas } = setup();
    canvas.showSearchBox(at(), { initialQuery: 'ubx upp', show_all_on_open: false });
    const input = canvas.search_box.querySelector('input');
    expect(input.value).toBe('ubx upp');
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(types(canvas)[0]).toBe('ubx/upper');
    key(canvas, 'Enter');
    expect(graph._nodes.map((node) => node.type)).toEqual(['ubx/upper']);
});

test('Enter right after typing searches first (no wait for the delay)', () => {
    const { graph, canvas } = setup();
    canvas.showSearchBox(at());
    canvas.search_box.querySelector('input').value = 'ubx upper';
    key(canvas, 'Enter');
    expect(graph._nodes.map((n) => n.type)).toEqual(['ubx/upper']);
});

test('Shift+Enter adds and keeps the box open; the next node goes below', () => {
    const { graph, canvas } = setup();
    canvas.showSearchBox(at());
    type(canvas, 'ubx scaler');
    key(canvas, 'Enter', { shiftKey: true });
    expect(canvas.search_box).not.toBeNull();
    type(canvas, 'ubx adder');
    key(canvas, 'Enter', { shiftKey: true });
    expect(graph._nodes.map((n) => n.type)).toEqual(['ubx/scaler', 'ubx/adder']);
    const [first, second] = graph._nodes;
    expect(second.pos[1]).toBeGreaterThan(first.pos[1] + first.size[1]);
    expect(box(canvas).inserted).toHaveLength(2);
    expect(Object.values(canvas.selected_nodes)).toEqual([first, second]); // added in a row: all selected
    canvas.search_box.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(canvas.search_box).toBeNull();
});

test('Alt+digit adds that row directly', () => {
    const { graph, canvas } = setup();
    canvas.showSearchBox(at());
    type(canvas, 'ubx math');
    const second = types(canvas)[1];
    key(canvas, '2', { altKey: true });
    expect(graph._nodes.map((n) => n.type)).toEqual([second]);
});

test('a node added from a dragged link is one undo step with its link', () => {
    const { graph, canvas } = setup();
    LiteGraph.actionHistory_enabled = true;
    const source = LiteGraph.createNode('ubx/source');
    graph.add(source);                                                   // the history baseline
    const other = LiteGraph.createNode('ubx/upper');
    graph.add(other);                                                    // a step before the insert
    canvas.showSearchBox(at(), { node_from: source, slot_from: 0, type_filter_in: 'number' });
    type(canvas, 'ubx scaler');
    key(canvas, 'Enter');
    const scaler = graph._nodes.find((n) => n.type === 'ubx/scaler');
    expect(scaler.inputs[0].link).not.toBeNull();
    expect(Object.keys(graph.links)).toHaveLength(1);
    graph.actionHistoryBack();
    expect(graph._nodes.map((n) => n.type).sort()).toEqual(['ubx/source', 'ubx/upper']);
    expect(Object.keys(graph.links)).toHaveLength(0);
});

test('the dragged link shows as a chip; removing it lists every node', () => {
    const { graph, canvas } = setup();
    const source = LiteGraph.createNode('ubx/source');
    graph.add(source);
    canvas.showSearchBox(at(), { node_from: source, slot_from: 0, type_filter_in: 'number', do_type_filter: true });
    const chip = canvas.search_box.querySelector('.lg-sb-chip');
    expect(chip.textContent).toContain('takes number');
    type(canvas, 'ubx');
    expect(titles(canvas)).not.toContain('Ubx Upper');                   // a string input does not take a number
    const adder = [...canvas.search_box.querySelectorAll('.lite-search-item')].find((row) => row.dataset.type === 'ubx/adder');
    expect(adder.querySelector('.lg-sb-slot-link').textContent).toBe('number'); // the input that will connect
    chip.querySelector('.lg-sb-chip-remove').click();
    expect(canvas.search_box.querySelector('.lg-sb-chip')).toBeNull();
    expect(titles(canvas)).toContain('Ubx Upper');
    canvas.search_box.close();
});

test('the legacy type lists come back with LiteGraph.Search.TypeSelects', () => {
    LiteGraph.settings.set('LiteGraph.Search.TypeSelects', true);
    const { canvas } = setup();
    canvas.showSearchBox(at(), { type_filter_in: 'number', do_type_filter: true });
    expect(canvas.search_box.querySelector('.slot_in_type_filter')).toBeTruthy();
    expect(canvas.search_box.querySelector('.lg-sb-chip')).toBeNull();
    canvas.search_box.close();
});

test('onSearchBox lists a host\'s names; onSearchBoxSelection can handle the choice', () => {
    const { graph, canvas } = setup();
    canvas.onSearchBox = (helper, text) => (text ? ['ubx/upper', 'ubx/scaler'] : []);
    canvas.showSearchBox(at());
    type(canvas, 'anything');
    expect(titles(canvas)).toEqual(['Ubx Upper', 'Ubx Scaler']);
    const chosen = [];
    canvas.onSearchBoxSelection = (name) => { chosen.push(name); return true; }; // handled: nothing inserted
    key(canvas, 'ArrowDown');
    key(canvas, 'ArrowDown');
    key(canvas, 'Enter');
    expect(chosen).toEqual(['ubx/scaler']);
    expect(graph._nodes).toHaveLength(0);
    expect(canvas.search_box).toBeNull();
});

test('an empty query browses favourites, recents and categories; → and ← move through categories', () => {
    const { canvas } = setup();
    LiteGraph.nodeSearch.usage.toggleFavorite('ubx/adder');
    LiteGraph.nodeSearch.usage.record('ubx/upper');
    canvas.showSearchBox(at(), { show_all_on_open: true });
    const groups = [...canvas.search_box.querySelectorAll('.lg-sb-group')].map((g) => g.textContent);
    expect(groups).toEqual(['Favourites', 'Recent', 'Categories']);
    expect(titles(canvas).slice(0, 2)).toEqual(['Ubx Adder', 'Ubx Upper']);
    const categories = [...canvas.search_box.querySelectorAll('.lg-sb-category')];
    const ubx = categories.find((row) => row.dataset.category === 'ubx');
    expect(ubx).toBeTruthy();
    // move to the ubx category and enter it
    const index = box(canvas).rows.findIndex((row) => row.kind === 'category' && row.path === 'ubx');
    box(canvas).selectRow(index);
    key(canvas, 'ArrowRight');
    const input = canvas.search_box.querySelector('input');
    expect(input.value).toBe('c:ubx ');
    expect([...canvas.search_box.querySelectorAll('.lg-sb-category')].map((row) => row.dataset.category)).toEqual(['ubx/math', 'ubx/text']);
    expect(titles(canvas)).toEqual(expect.arrayContaining(['Ubx Source', 'Ubx Adder']));
    // Enter on a sub-category enters it
    box(canvas).selectRow(box(canvas).rows.findIndex((row) => row.kind === 'category' && row.path === 'ubx/math'));
    key(canvas, 'Enter');
    expect(input.value).toBe('c:ubx/math ');
    key(canvas, 'ArrowLeft');
    expect(input.value).toBe('c:ubx ');
    key(canvas, 'ArrowLeft');
    expect(input.value).toBe('');
    canvas.search_box.close();
});

test('Tab completes a prefix value and a prefix name', () => {
    const { canvas } = setup();
    canvas.showSearchBox(at());
    const input = canvas.search_box.querySelector('input');
    input.value = 'c:ubx/ma';
    input.setSelectionRange(input.value.length, input.value.length);
    key(canvas, 'Tab');
    expect(input.value).toBe('c:ubx/math ');
    expect(titles(canvas).sort()).toEqual(['Ubx Adder', 'Ubx Scaler']);
    input.value = 'ubx is';
    input.setSelectionRange(input.value.length, input.value.length);
    key(canvas, 'Tab');
    expect(input.value).toBe('ubx is:');
    // nothing to complete: Tab moves the focus as usual
    input.value = 'zzzz';
    input.setSelectionRange(4, 4);
    const tab = new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    input.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    canvas.search_box.close();
});

test('Ctrl+D and the star toggle the favourite of a row', () => {
    const { canvas } = setup();
    canvas.showSearchBox(at());
    type(canvas, 'ubx upper');
    key(canvas, 'ArrowDown');
    key(canvas, 'd', { ctrlKey: true });
    expect(LiteGraph.nodeSearch.usage.isFavorite('ubx/upper')).toBe(true);
    const star = canvas.search_box.querySelector('.lite-search-item .lg-sb-star');
    expect(star.textContent).toBe('★');
    expect(star.getAttribute('aria-pressed')).toBe('true');
    star.click();
    expect(LiteGraph.nodeSearch.usage.isFavorite('ubx/upper')).toBe(false);
    expect(canvas.search_box).not.toBeNull();                             // the star does not insert
    canvas.search_box.close();
});

test('LiteGraph.Search.Limit caps the rows; LGraphCanvas.search_limit still wins', () => {
    const { canvas } = setup();
    LiteGraph.settings.set('LiteGraph.Search.Limit', 2);
    canvas.showSearchBox(at());
    type(canvas, 'ubx');
    expect(titles(canvas)).toHaveLength(2);
    expect(canvas.search_box.querySelector('.lg-sb-count').textContent).toMatch(/^2 of \d+ results$/);
    LGraphCanvas.search_limit = 3;
    try {
        type(canvas, 'ubx ');
        expect(titles(canvas)).toHaveLength(3);
    } finally {
        LGraphCanvas.search_limit = -1;
    }
    canvas.search_box.close();
});

test('the sort control uses the effective order when a host configured a sort', () => {
    const { canvas } = setup();
    const search = LiteGraph.nodeSearch;
    const sortKey = 'LiteGraph.Search.Sort';
    search.configure({ sort: 'az' });
    search.usage.record('ubx/upper');
    try {
        canvas.showSearchBox(at());
        type(canvas, 'ubx');
        const select = canvas.search_box.querySelector('.lg-sb-sort');
        expect(select.value).toBe('az');
        expect(types(canvas)[0]).toBe('ubx/adder');

        select.value = 'recent';
        select.dispatchEvent(new window.Event('change'));
        expect(LiteGraph.settings.get(sortKey)).toBe('recent');
        expect(search.sortMode).toBe('recent');
        expect(select.value).toBe('recent');
        expect(types(canvas)[0]).toBe('ubx/upper');

        LiteGraph.settings.set(sortKey, 'az');
        box(canvas).refresh();
        expect(select.value).toBe('az');
        expect(types(canvas)[0]).toBe('ubx/adder');
    } finally {
        search.configure({ sort: null });
        LiteGraph.settings.reset(sortKey);
    }
});

test('LiteGraph.Search.GroupBy category puts headers over the results', () => {
    LiteGraph.settings.set('LiteGraph.Search.GroupBy', 'category');
    const { canvas } = setup();
    canvas.showSearchBox(at());
    type(canvas, 'ubx');
    expect([...canvas.search_box.querySelectorAll('.lg-sb-group')].map((g) => g.textContent)).toEqual(['ubx']);
    canvas.search_box.close();
});

test('splicing into a link still inserts between both ends', () => {
    const { graph, canvas } = setup();
    const source = LiteGraph.createNode('ubx/source');
    const upper = LiteGraph.createNode('ubx/upper');
    graph.add(source); graph.add(upper);
    upper.pos = [400, 0];
    const link = source.connect(1, upper, 0);
    canvas._showLinkInsertionSearch(link, at());
    type(canvas, 'ubx');
    expect(titles(canvas)[0]).toBe('Ubx Upper');                          // takes and gives a string
    key(canvas, 'Enter');
    const middle = graph._nodes.find((n) => n.type === 'ubx/upper' && n !== upper);
    expect(middle.inputs[0].link).not.toBeNull();
    expect(middle.outputs[0].links?.length).toBe(1);
});

test('splicing uses the displayed provider item without requesting it again', () => {
    const { graph, canvas } = setup();
    const source = LiteGraph.createNode('ubx/source');
    const target = LiteGraph.createNode('ubx/upper');
    graph.add(source); graph.add(target);
    target.pos = [400, 0];
    const link = source.connect(1, target, 0);
    const items = jest.fn(({ query }) => query?.terms.includes('special')
        ? [{ id: 'upper', title: 'Special Upper', type: 'ubx/upper' }]
        : []);
    const create = jest.fn(() => LiteGraph.createNode('ubx/upper'));
    const dispose = LiteGraph.nodeSearch.registerSearchProvider({ id: 'ubx-splice', items, create });
    try {
        expect(canvas._showLinkInsertionSearch(link, at())).not.toBe(false);
        type(canvas, 'special');
        items.mockClear();
        key(canvas, 'Enter');
        expect(items).not.toHaveBeenCalled();
        expect(create).toHaveBeenCalledTimes(1);
        const middle = create.mock.results[0].value;
        expect(middle.inputs[0].link).not.toBeNull();
        expect(middle.outputs[0].links).toHaveLength(1);
        expect(LiteGraph.nodeSearch.usage.recent()[0]).toBe('ubx-splice:upper');
    } finally {
        dispose();
    }
});

test('a context menu may call showSearchBox with the menu as this', () => {
    const { canvas } = setup();
    LGraphCanvas.active_canvas = canvas;
    const dialog = canvas.showSearchBox.call({}, { content: 'Search' }, { event: at() });
    expect(dialog).toBe(canvas.search_box);
    dialog.close();
});

describe('polish: keys, focus and insertion (2026-12-06 review)', () => {
    test('keys are left to an input method while it composes', () => {
        const { graph, canvas } = setup();
        canvas.showSearchBox(at());
        type(canvas, 'ubx scaler');
        key(canvas, 'Enter', { isComposing: true });
        key(canvas, 'Enter', { keyCode: 229 });
        canvas.search_box.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, isComposing: true }));
        expect(graph._nodes).toHaveLength(0);
        expect(canvas.search_box).not.toBeNull();
        canvas.search_box.close();
    });

    test('← moves the caret in a typed c: filter and leaves only a category it entered', () => {
        const { canvas } = setup();
        canvas.showSearchBox(at());
        type(canvas, 'c:ubx');
        key(canvas, 'ArrowLeft');
        expect(canvas.search_box.querySelector('input').value).toBe('c:ubx');
        canvas.search_box.close();
    });

    test('a key that changes no text keeps the selected row; Ctrl+D without a selection stars the first row', () => {
        const { canvas } = setup();
        canvas.showSearchBox(at());
        type(canvas, 'ubx math');
        const first = types(canvas)[0];
        expect(canvas.search_box.querySelector('.lite-search-item').classList.contains('lg-sb-default')).toBe(true);
        key(canvas, 'd', { ctrlKey: true });
        expect(LiteGraph.nodeSearch.usage.isFavorite(first)).toBe(true);
        key(canvas, 'ArrowDown');
        key(canvas, 'ArrowDown');
        const selected = box(canvas).selectedIndex;
        key(canvas, 'c', { ctrlKey: true });
        jest.runOnlyPendingTimers();
        expect(box(canvas).selectedIndex).toBe(selected);
        canvas.search_box.close();
    });

    test('Alt+digit matches by code (Option+digit on macOS) and searches the text just typed', () => {
        const { graph, canvas } = setup();
        canvas.showSearchBox(at());
        const input = canvas.search_box.querySelector('input');
        input.value = 'ubx upper'; // no wait for the delay
        key(canvas, '¡', { altKey: true, code: 'Digit1' });
        expect(graph._nodes.map((n) => n.type)).toEqual(['ubx/upper']);
    });

    test('a mousedown on the details pane keeps the focus in the input', () => {
        const { canvas } = setup();
        canvas.showSearchBox(at());
        type(canvas, 'ubx adder');
        const down = new window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
        canvas.search_box.querySelector('.lg-sb-details').dispatchEvent(down);
        expect(down.defaultPrevented).toBe(true);
        const onSelect = new window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
        canvas.search_box.querySelector('select').dispatchEvent(onSelect);
        expect(onSelect.defaultPrevented).toBe(false);
        canvas.search_box.close();
    });

    test('the details pane follows the row under the pointer', () => {
        const { canvas } = setup();
        canvas.showSearchBox(at());
        type(canvas, 'ubx math');
        const rows = [...canvas.search_box.querySelectorAll('.lite-search-item')];
        rows[1].dispatchEvent(new window.MouseEvent('mouseenter'));
        expect(canvas.search_box.querySelector('.lg-sb-d-type').textContent).toBe(unescape(rows[1].dataset.type));
        canvas.search_box.querySelector('.lg-sb-list').dispatchEvent(new window.MouseEvent('mouseleave'));
        expect(canvas.search_box.querySelector('.lg-sb-d-type').textContent).toBe(unescape(rows[0].dataset.type));
        canvas.search_box.close();
    });

    test('starring a browsed row moves it to Favourites and keeps it selected', () => {
        const { canvas } = setup();
        LiteGraph.nodeSearch.usage.record('ubx/upper');
        canvas.showSearchBox(at(), { show_all_on_open: true });
        const recent = box(canvas).rows.findIndex((row) => row.kind === 'result' && row.result.id === 'ubx/upper');
        box(canvas).selectRow(recent);
        key(canvas, 'd', { ctrlKey: true });
        const groups = [...canvas.search_box.querySelectorAll('.lg-sb-group')].map((g) => g.textContent);
        expect(groups[0]).toBe('Favourites');
        expect(box(canvas).rows[box(canvas).selectedIndex].result.id).toBe('ubx/upper');
        canvas.search_box.close();
    });

    test('Shift+Enter from a dragged input links only the first new node', () => {
        const { graph, canvas } = setup();
        const target = LiteGraph.createNode('ubx/scaler');
        graph.add(target);
        canvas.showSearchBox(at(), { node_to: target, slot_from: 0, type_filter_out: 'number' });
        type(canvas, 'ubx adder');
        key(canvas, 'Enter', { shiftKey: true });
        type(canvas, 'ubx scaler');
        key(canvas, 'Enter', { shiftKey: true });
        const [first, second] = box(canvas).inserted;
        expect(graph.links[target.inputs[0].link].origin_id).toBe(first.id);
        expect(second.outputs[0].links ?? []).toHaveLength(0);
        canvas.search_box.close();
    });

    test('splicing offers only providers that can create a detached node', () => {
        const { graph, canvas } = setup();
        const dispose = LiteGraph.nodeSearch.registerSearchProvider({ id: 'ubx_insert_only', kind: 'ubx', items: () => [{ id: 'x', title: 'Ubx Insert Only', type: 'ubx/scaler' }], insert: () => null });
        try {
            canvas.showSearchBox(at(), { splice_link: { id: 1 }, type_filter_in: 'number', type_filter_out: 'number' });
            type(canvas, 'ubx insert only');
            expect(types(canvas)).not.toContain('ubx_insert_only:x');
            canvas.search_box.close();
            canvas.showSearchBox(at());
            type(canvas, 'ubx insert only');
            expect(types(canvas)).toContain('ubx_insert_only:x');
            canvas.search_box.close();
        } finally {
            dispose();
        }
    });
});
