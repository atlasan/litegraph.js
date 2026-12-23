// widget/number shows its value with the decimals of its step, also after loading a document
// (the precision was only set when the step property was edited, so 0.7 with step 0.1 showed "1").
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import { CanvasPointer } from '../src/canvaspointer.js';
import { jest } from '@jest/globals';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import '../src/nodes/interface.js';

beforeAll(() => { LiteGraph.initialize(); });

function drawnText(node) {
    const texts = [];
    const ctx = { beginPath() {}, moveTo() {}, lineTo() {}, fill() {}, fillText: (t) => texts.push(t) };
    node.onDrawForeground(ctx);
    return texts;
}

test('a loaded widget/number shows the decimals of its step', () => {
    const source = new LGraph();
    const node = LiteGraph.createNode('widget/number');
    source.add(node);
    node.properties.step = 0.1;
    node.properties.value = 0.7;
    const graph = new LGraph();
    graph.configure(source.serialize());
    expect(drawnText(graph._nodes[0])).toEqual(['0.7']);
});

test('the precision follows the step', () => {
    const node = LiteGraph.createNode('widget/number');
    node.properties.value = 2.5;
    expect(drawnText(node)).toEqual(['3']); // step 1: no decimals (toFixed rounds 2.5 up)
    node.properties.step = 0.25;
    expect(drawnText(node)).toEqual(['2.50']);
});

test('toggle and combo set their value output before their change event (no frame needed)', () => {
    const graph = new LGraph();
    graph.setExecutionModel('event');
    const toggle = LiteGraph.createNode('widget/toggle');
    const combo = LiteGraph.createNode('widget/combo');
    graph.add(toggle); graph.add(combo);
    const seen = [];
    toggle.trigger = () => seen.push(['toggle', toggle.getOutputData(0)]);
    combo.triggerSlot = () => seen.push(['combo', combo.getOutputData(0)]);
    toggle.onAction('toggle');
    combo.widget.callback('C');
    expect(seen).toEqual([['toggle', true], ['combo', 'C']]);
});

test('an H.Slider that was never drawn outputs its value property, not -1', () => {
    const slider = LiteGraph.createNode('widget/hslider');
    slider.properties.value = 0.6;
    slider.onExecute();
    expect(slider.getOutputData(0)).toBeCloseTo(0.6);
});

test('exposing toggle value reuses its unnamed native input and preserves the local value', () => {
    const graph = new LGraph();
    const toggle = LiteGraph.createNode('widget/toggle');
    const source = LiteGraph.createNode('widget/toggle');
    graph.add(source);
    graph.add(toggle);
    const native = toggle.inputs[0];
    const count = toggle.inputs.length;
    expect(toggle.exposeSlotValue(true, 'value')).toBe(native);
    expect(toggle.inputs).toHaveLength(count);
    source.connect(0, toggle, 0);
    source.setOutputData(0, true);
    toggle.onExecute();
    expect(toggle.getOutputData(0)).toBe(true);
    expect(toggle.properties.value).toBe(false);
    source.setOutputData(0, undefined);
    toggle.onExecute();
    expect(toggle.getOutputData(0)).toBeUndefined();
    toggle.disconnectInput(0);
    toggle.onExecute();
    expect(toggle.getOutputData(0)).toBe(false);
});

test('a button publishes its press before the event and releases on pointer cancellation', () => {
    const graph = new LGraph();
    const button = graph.add(LiteGraph.createNode('widget/button'));
    button.setProperty('message', 0);
    const events = [];
    jest.spyOn(button, 'triggerSlot').mockImplementation((slot, payload) => {
        if (slot === 0) events.push([payload, button.getOutputData(1)]);
    });
    const pointer = new CanvasPointer();
    pointer.down({ clientX: 20, clientY: 20 });
    button.onMouseDown({}, [20, 20], { pointer });
    expect(events).toEqual([[0, true]]);
    pointer.cancel();
    expect(button.clicked).toBe(false);
    expect(button.getOutputData(1)).toBe(false);
});

test('number drags commit once and finish without a release click', () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('widget/number'));
    const revision = graph.revision;
    const pointer = new CanvasPointer();
    const press = { clientX: 20, clientY: 50, canvasX: 20, canvasY: 50 };
    pointer.down(press, 0);
    node.onMouseDown(press, [20, 20], { pointer });
    pointer.move({ ...press, clientY: 40, canvasY: 40 });
    pointer.move({ ...press, clientY: 30, canvasY: 30 });
    expect(graph.isInTransaction).toBe(true);
    expect(graph.revision).toBe(revision);
    pointer.up({ ...press, clientY: 30, canvasY: 30, click_time: 100 }, 100);
    expect(node.properties.value).toBe(3);
    expect(graph.isInTransaction).toBe(false);
    expect(graph.revision).toBe(revision + 1);
    node.setProperty('step', 1e-7);
    expect(drawnText(node)).toEqual(['3.0000000']);
});

test('a cancelled knob drag commits its live value and uses subsequent property edits', () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('widget/knob'));
    node.setProperty('value', 0.3);
    const pointer = new CanvasPointer();
    const y = node.pos[1] + node.size[1] * 0.5 + 20;
    const x = node.pos[0] + node.size[0] * 0.5;
    const press = { clientX: x, clientY: y, canvasX: x, canvasY: y };
    pointer.down(press);
    expect(node.onMouseDown(press, [], { pointer })).toBe(true);
    pointer.move({ ...press, clientY: y - 10, canvasY: y - 10 });
    pointer.cancel();
    expect(graph.isInTransaction).toBe(false);
    expect(node.properties.value).toBeCloseTo(0.4);
    node.setProperty('value', 0.8);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(0.8);
    expect(node.boxcolor).toBe('rgba(204,204,204,1.0)');
});

test('H.Slider emits edited values and has a finite zero-width range preview', () => {
    const node = LiteGraph.createNode('widget/hslider');
    node.onExecute();
    node.setProperty('value', 0.75);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(0.75);
    expect(node.properties.value).toBe(0.75);
    node.setProperty('min', 1);
    node.setProperty('max', 1);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(0.75);
    expect(node.boxcolor).toBe('rgba(0,0,0,1.0)');
});

test.each([
    ['widget/toggle', 'boolean', true, false],
    ['widget/number', 'number', 9, 1],
    ['widget/combo', 'string', 'C', 'A'],
    ['widget/internal_slider', 'number', 0.9, 0.5],
])('%s retains its saved fallback when run with a linked value', (type, slotType, wired, saved) => {
    const graph = new LGraph();
    const source = graph.add(new LGraphNode());
    source.addOutput('value', slotType);
    const node = graph.add(LiteGraph.createNode(type));
    const input = node.exposeSlotValue(true, 'value');
    source.connect(0, node, node.inputs.indexOf(input));
    source.setOutputData(0, wired);
    graph.runStep(1);
    expect(node.getOutputData(0)).toBe(wired);
    expect(node.properties.value).toBe(saved);
    source.setOutputData(0, undefined);
    graph.runStep(1);
    expect(node.getOutputData(0)).toBeUndefined();
    node.disconnectInput(node.inputs.indexOf(input));
    graph.runStep(1);
    expect(node.getOutputData(0)).toBe(saved);
});

test('Combo handles a cleared options setting without resetting its selected value', () => {
    const node = LiteGraph.createNode('widget/combo');
    node.setProperty('values', null);
    expect(node.widget.options.values).toEqual([]);
    node.setProperty('values', 'X;Y');
    expect(node.widget.options.values).toEqual(['X', 'Y']);
    expect(node.properties.value).toBe('A');
});

test('Progress and Text draw finite positions and preserve newline and alignment semantics', () => {
    const progress = LiteGraph.createNode('widget/progress');
    progress.setProperty('min', 1);
    progress.setProperty('max', 1);
    progress.setProperty('value', 1);
    const bar = { fillRect: jest.fn() };
    progress.onDrawForeground(bar);
    expect(bar.fillRect).toHaveBeenCalledWith(2, 2, 0, progress.size[1] - 4);

    const text = LiteGraph.createNode('widget/text');
    text.setProperty('value', 'one\r\ntwo\\nthree');
    text.setProperty('align', 'center');
    expect(drawDisplay(text).rows.map(({ text: line, x }) => [line, x])).toEqual(
        ['one', 'two', 'three'].map(line => [line, text.size[0] / 2]),
    );
    text.setProperty('value', 5);
    text.setProperty('decimals', 500);
    text.setProperty('wrap', false);
    text.setProperty('clip', false);
    expect(drawDisplay(text).text).toEqual([(5).toFixed(100)]);
});

test('Text saved before wrapping existed keeps whole lines and its collapsed title', () => {
    const node = LiteGraph.createNode('widget/text');
    node.configure({ size: [60, 30], properties: { value: 'one two three\nfour', font: 'Arial', fontsize: 18, color: '#AAA', align: 'left', glowSize: 0, decimals: 1 } });
    expect(drawDisplay(node)).toMatchObject({ clip: null, text: ['one two three', 'four'] });
    expect(node.getCollapsedText()).toBe('Text');
    node.configure({ ...node.serialize(), properties: { ...node.properties, wrap: true, clip: true } });
    expect(node.properties).toMatchObject({ wrap: true, clip: true });
});

test('Panel uses edited colors, height and border radius on the next draw', () => {
    const panel = LiteGraph.createNode('widget/panel');
    const addColorStop = jest.fn();
    const ctx = {
        createLinearGradient: jest.fn(() => ({ addColorStop })),
        beginPath: jest.fn(), roundRect: jest.fn(), fill: jest.fn(), stroke: jest.fn(),
    };
    panel.onDrawForeground(ctx);
    panel.setProperty('bgcolorTop', '#123456');
    panel.setProperty('borderRadius', 8);
    panel.size[1] = 150;
    panel.onDrawForeground(ctx);
    expect(ctx.createLinearGradient).toHaveBeenLastCalledWith(0, 0, 0, 150);
    expect(addColorStop).toHaveBeenCalledWith(0, '#123456');
    expect(ctx.roundRect).toHaveBeenLastCalledWith(0, 0, 199, 149, 8);
});

function drawDisplay(node) {
    const rows = [];
    let clip = null;
    let rect;
    const ctx = {
        save() {}, restore() {}, beginPath() {},
        rect(...args) { rect = args; },
        clip() { clip = rect; },
        measureText(text) { return { width: Array.from(text).length * 10 }; },
        fillText(text, x, y) { rows.push({ text, x, y, align: this.textAlign, blur: this.shadowBlur }); },
    };
    node.onDrawForeground(ctx);
    return { clip, rows, text: rows.map(row => row.text) };
}

test('Text wraps by width, preserves hard breaks, and marks hidden lines without resizing', () => {
    const node = LiteGraph.createNode('widget/text');
    node.size = [120, 52];
    node.properties.value = 'one two three\r\nfour\n\nfive\\nsix';
    expect(drawDisplay(node)).toMatchObject({ clip: [0, 0, 120, 52], text: ['one two', 'three…'] });
    expect(Array.from(node.size)).toEqual([120, 52]);
    node.size = [180, 132];
    expect(drawDisplay(node).text).toEqual(['one two three', 'four', '', 'five', 'six']);
    node.size = [120, 52];
    node.properties.clip = false;
    expect(drawDisplay(node)).toMatchObject({ clip: null, text: ['one two', 'three', 'four', '', 'five', 'six'] });
    node.properties.wrap = false;
    expect(drawDisplay(node).text[0]).toBe('one two three');
    node.properties.clip = true;
    expect(drawDisplay(node).text[0]).toBe('one two…');
});

test('Text breaks long tokens between graphemes and aligns each line inside the node', () => {
    const node = LiteGraph.createNode('widget/text');
    node.size = [90, 90];
    Object.assign(node.properties, { value: 'abcd👋🏽efg', align: 'center', glowSize: -22 });
    const { rows } = drawDisplay(node);
    expect(rows.map(row => row.text)).toEqual(['abcd', '👋🏽efg']);
    expect(rows[0]).toMatchObject({ x: 45, align: 'center', blur: 0 });
    expect(rows[1].y).toBeGreaterThan(rows[0].y);
    node.properties.align = 'right';
    expect(drawDisplay(node).rows[0]).toMatchObject({ x: 70, align: 'right' });
});

test('loaded Text draws one live value, including when collapsed, and restores the local text', () => {
    const graph = new LGraph();
    const source = LiteGraph.createNode('widget/number');
    const node = LiteGraph.createNode('widget/text');
    graph.add(source);
    graph.add(node);
    node.configure({ inputs: [{ name: '', type: 0, link: null }], properties: { value: 'saved', decimals: 2 } });
    node.flags.autoInputWidgets = true;
    expect(node.getAutoInputWidget(node.inputs[0])).toBeNull();
    source.connect(0, node, 0);
    source.setOutputData(0, 12.345);
    expect(drawDisplay(node).text).toEqual(['12.35']);
    const canvas = Object.create(LGraphCanvas.prototype);
    canvas.showsConnectedValues = () => true;
    expect(canvas.drawConnectedSlotValue({}, node, node.inputs[0], true, 0)).toBe(false);
    node.properties.clip = false;
    node.flags.collapsed = true;
    source.setOutputData(0, 0);
    expect(drawDisplay(node).rows).toEqual([]);
    expect(canvas.getCollapsedNodeText(node)).toBe('0.00');
    node.disconnectInput(0);
    expect(canvas.getCollapsedNodeText(node)).toBe('saved');
});

test('collapsed Text offers a summary, the first line, the title or both', () => {
    const node = LiteGraph.createNode('widget/text', 'Status');
    node.properties.value = 'OK\nReady';
    const canvas = Object.create(LGraphCanvas.prototype);
    for (const [mode, expected] of [['preview', 'OK Ready'], ['first line', 'OK'], ['title', 'Status'], ['title + value', 'Status · OK Ready']]) {
        node.properties.collapsedText = mode;
        expect(canvas.getCollapsedNodeText(node)).toBe(expected);
    }
});
