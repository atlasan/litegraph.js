// widget/number shows its value with the decimals of its step, also after loading a document
// (the precision was only set when the step property was edited, so 0.7 with step 0.1 showed "1").
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import { CanvasPointer } from '../src/canvaspointer.js';
import { jest } from '@jest/globals';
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
    const context = { fillText: jest.fn() };
    text.onDrawForeground(context);
    expect(context.fillText.mock.calls.map(([line, x]) => [line, x])).toEqual(
        ['one', 'two', 'three'].map(line => [line, text.size[0] / 2]),
    );
    text.setProperty('value', 5);
    text.setProperty('decimals', 500);
    expect(() => text.onDrawForeground(context)).not.toThrow();
    expect(context.fillText.mock.calls.at(-1)[0]).toBe((5).toFixed(100));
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
