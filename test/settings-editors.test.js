import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { PanelBuilder } from '../src/panels.js';
import { DEFAULT_GESTURES } from '../src/keybindings.js';
import '../src/extensions/keyboard_helper.js';
import '../src/extensions/reroutes.js';

/**
 * Structured editors of map and list settings in Options → Settings (the Quick node keys, link
 * styles and hidden link types), and the gestures in the Keyboard Shortcuts panel.
 */
const QUICK = 'LiteGraph.Canvas.QuickNodes';
const STYLES = 'LiteGraph.Canvas.LinkStyles';
const HIDDEN = 'LiteGraph.Canvas.HiddenLinkTypes';
let dom;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Num { constructor() { this.addOutput('out', 'number'); } }
    LiteGraph.registerNodeType('se/num', Num);
});
beforeEach(() => {
    dom = new JSDOM('<main style="position:relative"></main>');
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
        get: (target, k) => k in target ? target[k] : (k === 'start' || k === 'finish' ? undefined : () => ({ width: 0 })),
        set: (target, k, v) => { target[k] = v; return true; },
    });
    for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
    LiteGraph.settings.setStorage({ load: () => ({}), save: () => {} });
});
afterEach(() => {
    for (const id of [QUICK, STYLES, HIDDEN]) LiteGraph.settings.reset(id);
    dom.window.close(); delete globalThis.window; delete globalThis.document; jest.restoreAllMocks();
});

function setup() {
    const el = document.createElement('canvas');
    document.querySelector('main').appendChild(el);
    const canvas = new LGraphCanvas(el, new LGraph(), { skip_render: true });
    LiteGraph.extensions.attachCanvas(canvas);
    return canvas;
}
const optionsRow = (canvas, id) => {
    const panel = PanelBuilder.showGraphOptions(canvas);
    return { panel, row: panel.querySelector(`.lg-row[data-property="${id}"]`) };
};
const fire = (el, type) => el.dispatchEvent(new dom.window.Event(type, { bubbles: true }));
function enter(el, value) { el.value = value; fire(el, 'input'); fire(el, 'change'); }

describe('map editor (Quick node keys)', () => {
    test('the setting shows a table, one row per key, with the JSON as the same value', () => {
        const { row } = optionsRow(setup(), QUICK);
        expect(row.dataset.editor).toBe('map');
        const keys = [...row.querySelectorAll('.lg-struct-key')].map((el) => el.value);
        expect(keys).toEqual(['1', '2', '3', '4', '5']);
        expect(row.querySelector('.lg-struct-item').value).toBe('basic/const');
        for (const el of row.querySelectorAll('button, input')) expect(el.title || el.getAttribute('aria-label')).toBeTruthy();
    });

    test('editing a row saves the same JSON the file holds', () => {
        const { row } = optionsRow(setup(), QUICK);
        enter(row.querySelectorAll('.lg-struct-item')[0], 'se/num');
        expect(LiteGraph.settings.get(QUICK)).toEqual({ 1: 'se/num', 2: 'basic/string', 3: 'basic/boolean', 4: 'basic/watch', 5: 'basic/console' });
        expect(JSON.parse(JSON.stringify(LiteGraph.settings.toJSON().values[QUICK]))['1']).toBe('se/num');
    });

    test('add and remove rows', () => {
        const { row } = optionsRow(setup(), QUICK);
        row.querySelector('.lg-struct-add').click();
        const rows = row.querySelectorAll('.lg-struct-row');
        expect(rows).toHaveLength(6);
        const fresh = rows[5];
        expect(LiteGraph.settings.get(QUICK)['9']).toBeUndefined(); // an empty row saves nothing
        enter(fresh.querySelector('.lg-struct-key'), 'W');
        enter(fresh.querySelector('.lg-struct-item'), 'se/num');
        expect(LiteGraph.settings.get(QUICK).W).toBe('se/num');
        row.querySelectorAll('.lg-struct-remove')[0].click();
        expect(LiteGraph.settings.get(QUICK)['1']).toBeUndefined();
    });

    test('duplicate keys are flagged and not saved; an unknown type is only warned about', () => {
        const { row } = optionsRow(setup(), QUICK);
        row.querySelector('.lg-struct-add').click();
        const fresh = [...row.querySelectorAll('.lg-struct-row')].pop();
        enter(fresh.querySelector('.lg-struct-key'), '1');
        enter(fresh.querySelector('.lg-struct-item'), 'se/num');
        expect(fresh.classList.contains('lg-invalid')).toBe(true);
        expect(row.querySelector('.lg-struct-message').textContent).toMatch(/Duplicate key “1”.*not saved yet/);
        expect(LiteGraph.settings.get(QUICK)['1']).toBe('basic/const');
        enter(fresh.querySelector('.lg-struct-key'), 'q'); // fixed
        expect(fresh.classList.contains('lg-invalid')).toBe(false);
        expect(LiteGraph.settings.get(QUICK).q).toBe('se/num');
        enter(fresh.querySelector('.lg-struct-item'), 'nope/missing');
        expect(fresh.classList.contains('lg-warn')).toBe(true);
        expect(fresh.querySelector('.lg-struct-flag').title).toMatch(/not registered/);
        expect(LiteGraph.settings.get(QUICK).q).toBe('nope/missing');
    });

    test('keys differing only in case are duplicates, as the keys are compared in lower case', () => {
        const { row } = optionsRow(setup(), QUICK);
        row.querySelector('.lg-struct-add').click();
        const fresh = [...row.querySelectorAll('.lg-struct-row')].pop();
        enter(fresh.querySelector('.lg-struct-key'), 'A');
        enter(fresh.querySelector('.lg-struct-item'), 'se/num');
        row.querySelector('.lg-struct-add').click();
        const other = [...row.querySelectorAll('.lg-struct-row')].pop();
        enter(other.querySelector('.lg-struct-key'), 'a');
        enter(other.querySelector('.lg-struct-item'), 'se/num');
        const flagged = [...row.querySelectorAll('.lg-struct-row.lg-invalid')].map((el) => el.querySelector('.lg-struct-key').value);
        expect(flagged).toEqual(['A', 'a']);
    });

    test('the node type picker lists registered types', () => {
        const { row } = optionsRow(setup(), QUICK);
        const input = row.querySelector('.lg-struct-item');
        fire(input, 'focus');
        const list = row.querySelector(`datalist#${input.getAttribute('list')}`);
        expect([...list.children].map((o) => o.value)).toContain('se/num');
    });

    test('entries that are not text (a map under a filter) are kept; raw JSON stays available', () => {
        LiteGraph.settings.set(QUICK, { 1: 'se/num', shader: { 1: 'shader/const' } });
        const { row } = optionsRow(setup(), QUICK);
        expect(row.querySelectorAll('.lg-struct-fixed')).toHaveLength(1);
        enter(row.querySelector('.lg-struct-item'), 'basic/const');
        expect(LiteGraph.settings.get(QUICK)).toEqual({ 1: 'basic/const', shader: { 1: 'shader/const' } });
        const raw = row.querySelector('.lg-struct-raw');
        expect(raw.hidden).toBe(true);
        row.querySelector('.lg-struct-raw-toggle').click();
        expect(raw.hidden).toBe(false);
        raw.value = '{"7": "se/num"}';
        fire(raw, 'blur');
        expect(LiteGraph.settings.get(QUICK)).toEqual({ 7: 'se/num' });
        row.querySelector('.lg-struct-raw-toggle').click();
        expect(row.querySelector('.lg-struct-key').value).toBe('7');
    });

    test('a value that is not a map opens the JSON view', () => {
        LiteGraph.settings.set(QUICK, ['x']);
        const { row } = optionsRow(setup(), QUICK);
        expect(row.querySelector('.lg-struct-raw').hidden).toBe(false);
        expect(row.querySelector('.lg-struct-message').textContent).toMatch(/not a key → value map/);
    });

    test('reset restores the default rows', () => {
        const { row } = optionsRow(setup(), QUICK);
        row.querySelectorAll('.lg-struct-remove')[0].click();
        row.querySelector('.lg-reset').click();
        expect(row.querySelectorAll('.lg-struct-row')).toHaveLength(5);
        expect(LiteGraph.settings.get(QUICK)['1']).toBe('basic/const');
    });
});

describe('list editor (link styles, hidden link types)', () => {
    test('link styles are a list in order, with move, add and remove', () => {
        const { row } = optionsRow(setup(), STYLES);
        expect(row.dataset.editor).toBe('list');
        expect(row.querySelector('.lg-struct-item').value).toBe('labelled');
        row.querySelector('.lg-struct-add').click();
        const fresh = [...row.querySelectorAll('.lg-struct-row')].pop();
        enter(fresh.querySelector('.lg-struct-item'), 'spotlight');
        expect(LiteGraph.settings.get(STYLES)).toEqual(['labelled', 'spotlight']);
        row.querySelectorAll('.lg-struct-move')[1].click(); // first row down
        expect(LiteGraph.settings.get(STYLES)).toEqual(['spotlight', 'labelled']);
        row.querySelectorAll('.lg-struct-remove')[0].click();
        expect(LiteGraph.settings.get(STYLES)).toEqual(['labelled']);
    });

    test('a duplicate item is flagged and an unregistered style warned about', () => {
        const { row } = optionsRow(setup(), STYLES);
        row.querySelector('.lg-struct-add').click();
        const fresh = [...row.querySelectorAll('.lg-struct-row')].pop();
        enter(fresh.querySelector('.lg-struct-item'), 'labelled');
        expect(fresh.classList.contains('lg-invalid')).toBe(true);
        expect(LiteGraph.settings.get(STYLES)).toEqual(['labelled']);
        enter(fresh.querySelector('.lg-struct-item'), 'my-extension-style');
        expect(fresh.classList.contains('lg-warn')).toBe(true);
        expect(LiteGraph.settings.get(STYLES)).toEqual(['labelled', 'my-extension-style']);
    });

    test('hidden link types take slot types', () => {
        const { row } = optionsRow(setup(), HIDDEN);
        expect(row.querySelectorAll('.lg-struct-row')).toHaveLength(0);
        row.querySelector('.lg-struct-add').click();
        enter(row.querySelector('.lg-struct-item'), 'number');
        expect(LiteGraph.settings.get(HIDDEN)).toEqual(['number']);
    });
});

describe('generic editors', () => {
    test('any setting can ask for a map or list editor', () => {
        const dispose = LiteGraph.settings.define({ id: 'Test.Aliases', type: 'json', editor: 'map', default: () => ({}), tooltip: 't',
            editorOptions: { keyLabel: 'Alias', valueLabel: 'Target', choices: ['a', 'b'] } });
        try {
            const { row } = optionsRow(setup(), 'Test.Aliases');
            row.querySelector('.lg-struct-add').click();
            enter(row.querySelector('.lg-struct-key'), 'x');
            enter(row.querySelector('.lg-struct-item'), 'a');
            expect(LiteGraph.settings.get('Test.Aliases')).toEqual({ x: 'a' });
            expect(row.querySelector('.lg-struct-key').getAttribute('aria-label')).toBe('Alias');
        } finally { dispose(); }
    });

    test('a settings file loads the same JSON', () => {
        const result = LiteGraph.settings.load({ litegraph_settings: 1, values: { [QUICK]: { z: 'se/num' }, [STYLES]: ['hidden'], [HIDDEN]: ['number'] } });
        expect(result.refused ?? []).toHaveLength(0);
        const canvas = setup();
        const quick = optionsRow(canvas, QUICK).row;
        expect(quick.querySelector('.lg-struct-key').value).toBe('z');
    });
});

describe('gestures in the Keyboard Shortcuts panel', () => {
    test('lists every gesture beside the key bindings, with a tooltip, from the one table', () => {
        const panel = setup().showKeyboardShortcuts();
        const rows = [...panel.querySelectorAll('.lg-gesture-row')];
        expect(rows).toHaveLength(DEFAULT_GESTURES.length);
        expect(panel.querySelectorAll('.lg-shortcut-row:not(.lg-gesture-row)').length).toBeGreaterThan(5);
        const pan = panel.querySelector('[data-gesture="canvas.pan.space"]');
        expect(pan.textContent).toContain('hold Space');
        expect(pan.title).toMatch(/Setting: LiteGraph\.Canvas\.PanKey/);
        for (const row of rows) expect(row.title).toBeTruthy();
    });

    test('search finds a gesture, and an extension that is off is marked', () => {
        const canvas = setup();
        LiteGraph.extensions.setEnabled('litegraph.reroutes', false);
        try {
            const panel = canvas.showKeyboardShortcuts();
            const quick = panel.querySelector('[data-gesture="reroute.alt"]');
            expect(quick.textContent).toMatch(/Extension off/);
            const search = panel.querySelector('.lg-shortcut-search');
            search.value = 'middle';
            fire(search, 'input');
            const ids = [...panel.querySelectorAll('.lg-gesture-row')].map((el) => el.dataset.gesture);
            expect(ids).toEqual(['canvas.pan.drag']);
            search.value = 'zzzz';
            fire(search, 'input');
            expect(panel.textContent).toMatch(/No matching shortcuts/);
        } finally { LiteGraph.extensions.setEnabled('litegraph.reroutes', true); }
    });

    test('hosts add gestures to the table', () => {
        const remove = LiteGraph.keybindings.gestures.add({ id: 'host.test', group: 'canvas', where: 'Scene', gesture: 'click', does: 'selects the bound node' });
        try {
            const panel = setup().showKeyboardShortcuts();
            expect(panel.querySelector('[data-gesture="host.test"]')).not.toBeNull();
        } finally { remove(); }
    });
});
