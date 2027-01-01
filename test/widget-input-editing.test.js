import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';

/**
 * Editing around widget inputs: a link dropped on a widget adds its input
 * (`LiteGraph.Canvas.LinkDropOnWidget`), a node added for an input takes its value
 * (`.NewNodeTakesValue`), a node added by hand is selected (`.SelectAddedNode`), a linked widget
 * without data, and a click outside a value editor (`.ValueEditorClickOutside`).
 */
const SETTINGS = ['LinkDropOnWidget', 'NewNodeTakesValue', 'SelectAddedNode', 'ValueEditorClickOutside'].map((name) => 'LiteGraph.Canvas.' + name).concat('LiteGraph.Widget.ToggleStyle');
const set = (name, value) => LiteGraph.settings.set('LiteGraph.Canvas.' + name, value);
let dom, historyWas, defaultsIn;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    for (const file of ['base', 'events', 'interface', 'math', 'strings']) await import(`../src/nodes/${file}.js`);
});
beforeEach(() => {
    dom = new JSDOM('<main></main>');
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
        get: (target, k) => k in target ? target[k] : (k === 'start' || k === 'finish' ? undefined : () => ({ width: 0 })),
        set: (target, k, v) => { target[k] = v; return true; },
    });
    for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
    historyWas = LiteGraph.actionHistory_enabled;
    defaultsIn = LiteGraph.slot_types_default_in;
    LiteGraph.actionHistory_enabled = true;
    LiteGraph.slot_types_default_in = { string: ['basic/string', 'string/concatenate'], number: 'widget/number' };
});
afterEach(() => {
    LiteGraph.actionHistory_enabled = historyWas;
    LiteGraph.slot_types_default_in = defaultsIn;
    for (const id of SETTINGS) LiteGraph.settings.reset(id);
    dom.window.close(); delete globalThis.window; delete globalThis.document; jest.restoreAllMocks();
});

function setup() {
    const graph = new LGraph();
    const el = document.createElement('canvas');
    el.width = 1000; el.height = 800;
    document.querySelector('main').appendChild(el);
    const canvas = new LGraphCanvas(el, graph, { skip_render: true });
    const add = (type, pos, properties = {}) => {
        const node = LiteGraph.createNode(type);
        node.pos = pos;
        graph.add(node);
        for (const [name, value] of Object.entries(properties)) node.setProperty(name, value);
        return node;
    };
    const source = add('basic/string', [40, 300], { value: 'other' });
    const call = add('events/call_event', [400, 300], { name: 'goal' });
    call.widgets[0].last_y = 40; // as drawn
    graph.onGraphChanged({ action: 'seed', doSave: true });
    return { graph, canvas, add, source, call };
}
const steps = (graph) => graph.history.actionHistoryVersions.length;
const overWidget = (node) => ({ canvasX: node.pos[0] + 40, canvasY: node.pos[1] + 50 });
function drop(canvas, source, at) {
    canvas.linkConnector.startFromOutput(source, 0);
    canvas._dropLink(at);
}

describe('a link dropped on a widget', () => {
    test('adds its input and connects it in one undo step', () => {
        set('LinkDropOnWidget', true);
        const { graph, canvas, source, call } = setup();
        const before = steps(graph);
        drop(canvas, source, overWidget(call));
        expect(call.inputs.map((slot) => slot.name)).toEqual(['call', 'name']);
        expect(graph.links[call.inputs[1].link].origin_id).toBe(source.id);
        expect(steps(graph)).toBe(before + 1);
        graph.actionHistoryBack();
        expect(graph.getNodeById(call.id).inputs).toHaveLength(1);
        expect(Object.keys(graph.links)).toHaveLength(0);
    });

    test('off by default; a type that does not fit, or a refused link, adds nothing', () => {
        const { canvas, add, source, call } = setup();
        drop(canvas, source, overWidget(call));
        expect(call.inputs.some((slot) => slot.name === 'name')).toBe(false);
        set('LinkDropOnWidget', true);
        canvas.linkConnector.startFromOutput(add('basic/boolean', [40, 500]), 0);
        expect(canvas._widgetForLink(call, call.pos[0] + 40, call.pos[1] + 50)).toBeNull();
        canvas.linkConnector.cancel();
        call.onConnectInput = () => false;
        drop(canvas, source, overWidget(call));
        expect(call.inputs).toHaveLength(1);
    });

    test('a moved link can keep both links', () => {
        set('LinkDropOnWidget', true);
        const { graph, canvas, add, source, call } = setup();
        const other = add('events/call_event', [700, 300]);
        const index = other.inputs.indexOf(other.addWidgetInput('name'));
        source.connect(0, other, index);
        canvas.linkConnector.moveInputLink(other, index);
        canvas.linkConnector.dropOnNode(call, -1, { keepOriginal: true, widget: call.widgets[0] });
        expect(other.inputs[index].link).not.toBeNull();
        expect(call.inputs[1].link).not.toBeNull();
        expect(Object.keys(graph.links)).toHaveLength(2);
    });

    test('dragging over the widget shows where the input will be', () => {
        set('LinkDropOnWidget', true);
        const { canvas, source, call } = setup();
        canvas.linkConnector.startFromOutput(source, 0);
        canvas._updateLinkDragHighlight(call, call.pos[0] + 40, call.pos[1] + 50);
        expect(canvas._highlight_input).toEqual([call.pos[0], call.pos[1] + 40 + LiteGraph.NODE_WIDGET_HEIGHT / 2]);
        canvas.linkConnector.cancel();
    });
});

describe('a node added for an input', () => {
    const create = (canvas, call, nodeType = 'AUTO') => canvas.createDefaultNodeForSlot({
        nodeTo: call, slotTo: call.findInputSlot('name'), position: [0, 0], nodeType });

    test('takes its value, is selected, and is one undo step', () => {
        const { graph, canvas, source, call } = setup();
        call.addWidgetInput('name');
        graph.onGraphChanged({ action: 'exposed', doSave: true });
        canvas.selectNodes([source]);
        const before = steps(graph);
        expect(create(canvas, call)).toBe(true);
        const node = graph._nodes.at(-1);
        expect([node.type, node.properties.value, node.widget.value]).toEqual(['basic/string', 'goal', 'goal']);
        expect(Object.values(canvas.selected_nodes)).toEqual([node]);
        expect(steps(graph)).toBe(before + 1);
    });

    test('keeps its own value and the selection with the settings off', () => {
        set('NewNodeTakesValue', false);
        set('SelectAddedNode', false);
        const { graph, canvas, source, call } = setup();
        call.addWidgetInput('name');
        canvas.selectNodes([source]);
        create(canvas, call);
        expect(graph._nodes.at(-1).properties.value).toBe('');
        expect(Object.values(canvas.selected_nodes)).toEqual([source]);
    });

    test('a node whose output is computed, a preset value and another kind of value are left alone', () => {
        const { graph, canvas, add, call } = setup();
        call.addWidgetInput('name');
        create(canvas, call, 'string/concatenate');
        const joined = graph._nodes.at(-1);
        expect(joined.type).toBe('string/concatenate');
        expect(Object.values(joined.properties)).not.toContain('goal');
        const text = add('basic/string', [0, 0]);
        text.connect(0, call, call.findInputSlot('name'));
        expect(canvas.passInputValue(text, call, call.findInputSlot('name'), { value: 'preset' })).toBe(false);
        call.properties.name = 12;
        expect(canvas.passInputValue(text, call, call.findInputSlot('name'))).toBe(false);
        expect(text.properties.value).toBe('');
    });

    test('a number input with an inline editor passes its number', () => {
        const { graph, canvas, add } = setup();
        const clamp = add('math/clamp', [0, 0], { max: 5 });
        canvas.createDefaultNodeForSlot({ nodeTo: clamp, slotTo: 2, position: [0, 0], nodeType: 'widget/number' });
        expect(graph._nodes.at(-1).type).toBe('widget/number');
        expect(graph._nodes.at(-1).properties.value).toBe(5);
    });

    test('a node added by code does not change the selection', () => {
        const { canvas, add, source } = setup();
        canvas.selectNodes([source]);
        add('basic/string', [0, 0]);
        expect(Object.values(canvas.selected_nodes)).toEqual([source]);
        canvas.selectAddedNode(source);
        expect(Object.values(canvas.selected_nodes)).toEqual([source]); // not toggled off
    });
});

test('before the first run a linked widget shows what its source gives out, never "undefined"', async () => {
    const { graph, add, source, call } = setup();
    const index = call.inputs.indexOf(call.addWidgetInput('name'));
    source.connect(0, call, index);
    expect(call.getInputData(index)).toBeUndefined();
    expect(call.getConnectedValue(index)).toBe('other');
    await source.ready;
    graph.runStep();
    source.setProperty('value', 'new');
    expect(call.getConnectedValue(index)).toBe('new'); // at once: a constant runs only when asked
    source.changeMode(LiteGraph.ALWAYS);
    graph.runStep();
    source.setProperty('value', 'next');
    expect(call.getConnectedValue(index)).toBe('new'); // what the link carries, until the next step
    const joined = add('string/concatenate', [0, 0]);
    joined.connect(0, call, index);
    expect(call.getConnectedValue(index)).toBeUndefined(); // computed: nothing to show yet
});

describe('a click outside a value editor', () => {
    const outside = () => document.querySelector('canvas').dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true }));
    const open = (canvas, callback, text, options = { type: 'string', multiline: true }, value = 'old') => {
        const dialog = canvas.prompt('Text', value, callback, null, options);
        const field = dialog.querySelector('.value');
        if (text !== undefined) { field.value = text; field.dispatchEvent(new dom.window.Event('input')); }
        return dialog;
    };

    test('applies an edit and closes; without an edit it only closes', () => {
        const { canvas } = setup();
        const save = jest.fn();
        expect(open(canvas, save).querySelector('.hint').textContent).toBe('');
        outside();
        expect(canvas.prompt_box).toBeNull();
        expect(save).not.toHaveBeenCalled();
        const dialog = open(canvas, save, 'a\nb');
        dialog.querySelector('.value').dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true }));
        expect(dialog.isConnected).toBe(true);
        outside(); outside();
        expect(save.mock.calls).toEqual([['a\nb']]);
        expect(dialog.isConnected).toBe(false);
    });

    test('discard, stay, and a value that is not valid', () => {
        const { canvas } = setup();
        const save = jest.fn();
        open(canvas, save, 'abc', { type: 'number' }, 1);
        outside();
        expect(canvas.prompt_box).toBeNull();
        set('ValueEditorClickOutside', 'discard');
        open(canvas, save, 'x');
        outside();
        expect(canvas.prompt_box).toBeNull();
        set('ValueEditorClickOutside', 'stay');
        open(canvas, save, 'x');
        outside();
        expect(canvas.prompt_box.isConnected).toBe(true);
        canvas.prompt_box.close();
        expect(save).not.toHaveBeenCalled();
    });

    test('closes after the pointer leaves, as other dialogs do, unless it was edited', async () => {
        const delay = LiteGraph.dialog_close_on_mouse_leave_delay;
        LiteGraph.dialog_close_on_mouse_leave_delay = 5;
        try {
            const { canvas } = setup();
            const leave = (dialog) => { dialog.dispatchEvent(new dom.window.MouseEvent('pointerleave')); return new Promise((done) => setTimeout(done, 25)); };
            const dialog = open(canvas, () => {});
            await leave(dialog);
            expect(dialog.isConnected).toBe(false);
            const edited = open(canvas, () => {}, 'typed');
            await leave(edited);
            expect(edited.isConnected).toBe(true);
            edited.close();
        } finally { LiteGraph.dialog_close_on_mouse_leave_delay = delay; }
    });
});

describe('booleans', () => {
    const texts = (widget, width = 180) => {
        const written = [];
        const ctx = new Proxy({ measureText: (text) => ({ width: String(text).length * 7 }), fillText: (text) => written.push(text) }, { get: (target, key) => target[key] ?? (() => {}) });
        widget.draw(ctx, null, width, 0, 20, { show_text: true, show_label: true, margin: 15, colors: {} });
        return written;
    };

    test('a switch replaces on and off; the classic look and a widget\'s own words stay', () => {
        const { call } = setup();
        const plain = call.addWidget('toggle', 'Active', true);
        const own = call.addWidget('toggle', 'Door', false, null, { on: 'open', off: 'closed' });
        expect(texts(plain)).toEqual(['Active']);
        expect(texts(own)).toEqual(['Door', 'closed']);
        LiteGraph.settings.set('LiteGraph.Widget.ToggleStyle', 'classic');
        expect(texts(plain)).toEqual(['Active', 'on']);
    });

    test('the popup is a switch: one click or Enter applies and closes, Escape does not', () => {
        const { add, canvas } = setup();
        const node = add('basic/boolean', [0, 0], { value: true });
        const open = () => canvas.showEditPropertyValue(node, 'value', {});
        const key = (dialog, name) => dialog.querySelector('input').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true }));
        let dialog = open();
        expect(dialog.querySelector('.apply')).toBeNull();
        dialog.querySelector('input').click();
        expect([node.properties.value, dialog.isConnected]).toEqual([false, false]);
        dialog = open();
        key(dialog, 'Escape');
        expect([node.properties.value, dialog.isConnected]).toEqual([false, false]);
        dialog = open();
        key(dialog, 'Enter');
        expect([node.properties.value, dialog.isConnected]).toEqual([true, false]);
    });
});
