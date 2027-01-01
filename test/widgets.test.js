import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { BaseWidget, NumberWidget, SliderWidget, ComboWidget, ToggleWidget, TextWidget, ButtonWidget, widgetImplementation } from '../src/widgets.js';
import { evaluateMathExpression } from '../src/valuetypes.js';

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
});

class Host { constructor() { this.addInput('in', 'number'); } }
beforeAll(() => LiteGraph.registerNodeType('wdg/host', Host));

test('addWidget returns class instances with the same fields; plain objects still resolve by type', () => {
    const node = LiteGraph.createNode('wdg/host');
    const expected = { number: NumberWidget, slider: SliderWidget, combo: ComboWidget, toggle: ToggleWidget, text: TextWidget, button: ButtonWidget };
    for (const [type, cls] of Object.entries(expected)) {
        const w = node.addWidget(type, type, type === 'combo' ? 'a' : 1, () => {}, type === 'combo' ? { values: ['a', 'b'] } : { min: 0, max: 10 });
        expect(w).toBeInstanceOf(cls);
        expect(w).toMatchObject({ type, name: type });
        expect(typeof w.callback).toBe('function');
        expect(widgetImplementation(w)).toBe(w);
    }
    const plain = { type: 'slider', name: 'p', value: 1, options: { min: 0, max: 1 } };
    expect(widgetImplementation(plain)).toBe(SliderWidget.prototype);
    const custom = { type: 'mine', draw() {}, mouse() {} };
    expect(widgetImplementation(custom)).toBeNull();
    expect(node.addWidget('unknowntype', 'u', 1)).not.toBeInstanceOf(BaseWidget);
});

test.each(['number', 'combo', 'toggle', 'text', 'slider', 'color'])('%s keeps narrow labels and values apart', (type) => {
    const node = LiteGraph.createNode('wdg/host');
    const widget = node.addWidget(type, 'A long description of this input', type === 'color' ? '#123456' : 1,
        null, { min: 0, max: 2, values: [0, 1], on: 'loud' }); // a switch writes only words of its own
    const runs = [];
    const ctx = new Proxy({
        measureText: text => ({ width: String(text).length * 7 }),
        fillText(text, x) {
            const width = this.measureText(text).width;
            const left = this.textAlign === 'right' ? x - width : x;
            runs.push([left, left + width, String(text)]);
        },
    }, { get: (target, key) => target[key] ?? (() => {}) });
    const env = { show_text: true, show_label: true, margin: 2, colors: {} };
    // narrow: the value is drawn whole, the long label shortens with an ellipsis instead of disappearing
    widget.draw(ctx, node, 100, 0, 18, env);
    expect(runs.length).toBeGreaterThanOrEqual(1);
    const value = runs[runs.length - 1];
    expect(value[2]).not.toBe(widget.name);
    for (const run of runs) {
        expect(run[0]).toBeGreaterThanOrEqual(0);
        expect(run[1]).toBeLessThanOrEqual(100);
    }
    if (runs.length === 2) { // a long label shortens and never runs into the value
        expect(runs[0][2].endsWith('…')).toBe(true);
        expect(runs[0][1] + 4).toBeLessThanOrEqual(runs[1][0]);
    }
    runs.length = 0;
    widget.name = 'Gain';
    widget.draw(ctx, node, 180, 0, 18, env);
    expect(runs).toHaveLength(2);
    expect(runs[0][2]).toBe('Gain');
    expect(runs[0][1] + 4).toBeLessThanOrEqual(runs[1][0]);
    if (type === 'number' || type === 'combo') {
        expect(runs[0][0]).toBeGreaterThan(18);
        expect(runs[1][1]).toBeLessThan(162);
    }
});

test('registerWidgetType: custom classes are used by addWidget and the dispatcher', () => {
    class Stars extends BaseWidget { draw() { this.drawn = true; } onPointer() { this.clicked = true; } }
    LiteGraph.registerWidgetType('stars', Stars);
    const node = LiteGraph.createNode('wdg/host');
    const w = node.addWidget('stars', 'rating', 3);
    expect(w).toBeInstanceOf(Stars);
    expect(() => LiteGraph.registerWidgetType('bad', class {})).toThrow(/BaseWidget/);
});

function pointerEnv(node, widget, extra = {}) {
    const changes = [];
    const canvas = { dirty_canvas: false, ds: { scale: 1 }, prompt: jest.fn(), last_mouseclick: 5 };
    return { changes, canvas, env: { canvas, node, x: 100, y: 0, pos: [0, 0], widget_width: 200, old_value: widget.value, ref_window: {}, changed: (w, value, old) => changes.push([w.name, value, old]), ...extra } };
}

test('pointer behaviour matches the former switch: number arrows, slider step, toggle, combo arrows', async () => {
    const node = LiteGraph.createNode('wdg/host');
    const num = node.addWidget('number', 'n', 5, null, { min: 0, max: 6, step: 1 });
    let { changes, env } = pointerEnv(node, num, { x: 190 });
    num.onPointer({ type: 'pointerdown' }, env);
    num.onPointer({ type: 'pointerdown' }, { ...env, old_value: 6 });
    expect(num.value).toBe(6); // clamped at max
    const slider = node.addWidget('slider', 's', 0, null, { min: 0, max: 10, step: 5 });
    ({ changes, env } = pointerEnv(node, slider, { x: 15 + 170 * 0.7 }));
    slider.onPointer({ type: 'pointermove' }, env);
    expect(slider.value).toBe(5); // 7 snapped to the step
    const toggle = node.addWidget('toggle', 't', false);
    const t = pointerEnv(node, toggle);
    toggle.onPointer({ type: 'pointerdown' }, t.env);
    const combo = node.addWidget('combo', 'c', 'a', null, { values: ['a', 'b', 'c'] });
    const c = pointerEnv(node, combo, { x: 190 });
    combo.onPointer({ type: 'pointerdown' }, c.env);
    expect(combo.value).toBe('b');
    expect(c.canvas.last_mouseclick).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 60)); // widgets report changes after 20 ms
    expect(t.changes).toEqual([['t', true, false]]);
    expect(c.changes).toEqual([['c', 'b', 'a']]);
});

test('text widgets report the new value and the old one (used to report the stale value)', () => {
    const graph = new LGraph();
    const node = LiteGraph.createNode('wdg/host');
    graph.add(node);
    const text = node.addWidget('text', 'label', 'old');
    const seen = [];
    graph.events.on('widget-changed', (event) => seen.push([event.detail.value, event.detail.previous]));
    const canvas = Object.assign(Object.create(LiteGraph.LGraphCanvas.prototype), {
        ds: { scale: 1 },
        allow_interaction: true,
        getCanvasWindow: () => ({}),
        prompt: (title, value, callback) => callback('new'),
        processNodeWidgets: LiteGraph.LGraphCanvas.prototype.processNodeWidgets,
    });
    node.size = [140, 60];
    text.last_y = 10;
    node.pos = [0, 0];
    canvas.processNodeWidgets(node, [50, 15], { type: 'pointerdown' });
    expect(text.value).toBe('new');
    expect(seen).toEqual([['new', 'old']]);
});

test('evaluateMathExpression computes arithmetic and executes nothing else', () => {
    expect(evaluateMathExpression('2*8+1')).toBe(17);
    expect(evaluateMathExpression('(1 + 2) * -3')).toBe(-9);
    expect(evaluateMathExpression('2 ** 3 % 5')).toBe(3);
    expect(evaluateMathExpression('.5 + 1.25e1')).toBe(13);
    expect(evaluateMathExpression('pi')).toBeCloseTo(Math.PI);
    for (const bad of ['1;alert(1)', 'process.exit()', '2+', '(1', '1 2', '', 'constructor']) {
        expect(evaluateMathExpression(bad)).toBeNaN();
    }
});

describe('widget inputs', () => {
    class Amp {
        constructor() {
            this.addInput('signal', 'number');
            this.addWidget('number', 'gain', 2, null, { socket: true });
            this.addOutput('out', 'number');
        }
        onExecute() { this.setOutputData(0, (this.getInputData(0) ?? 1) * this.getWidgetValue('gain')); }
    }
    class Num { constructor() { this.addOutput('v', 'number'); this.addProperty('v', 10); } onExecute() { this.setOutputData(0, this.properties.v); } }
    beforeAll(() => { LiteGraph.registerNodeType('wdg/amp', Amp); LiteGraph.registerNodeType('wdg/num', Num); });

    test('a widget input lives on the widget row, outside the slot rows', () => {
        const amp = LiteGraph.createNode('wdg/amp');
        amp.pos = [100, 100];
        const gain = amp.widgets[0];
        const input = amp.getSlotFromWidget(gain);
        expect(input).toMatchObject({ name: 'gain', type: 'number', widget: { name: 'gain' } });
        expect(amp.getWidgetFromSlot(input)).toBe(gain);
        expect(amp.addWidgetInput('gain')).toBe(input); // idempotent
        // slot rows: only "signal" counts
        expect(amp.getSlotsHeight()).toBe(Math.max(1, 1) * LiteGraph.NODE_SLOT_HEIGHT + 10);
        gain.last_y = 40;
        const pos = amp.getConnectionPos(true, 1);
        expect(pos[1]).toBe(100 + 40 + LiteGraph.NODE_WIDGET_HEIGHT * 0.5);
        expect(LiteGraph.LGraphNode.isWidgetInputSlot(amp.inputs[0])).toBe(false);
    });

    test('a linked widget input drives the value used in execution and disables the widget', () => {
        const graph = new LGraph();
        const amp = LiteGraph.createNode('wdg/amp');
        const num = LiteGraph.createNode('wdg/num');
        graph.add(amp); graph.add(num);
        graph.runStep(1);
        expect(amp.getOutputData(0)).toBe(2); // widget value
        num.connect(0, amp, 1);
        expect(amp.isWidgetLinked(amp.widgets[0])).toBe(true);
        graph.runStep(1);
        expect(amp.getOutputData(0)).toBe(10); // link value wins
        // a linked widget does not react to pointer input
        amp.widgets[0].last_y = 30; amp.pos = [0, 0];
        const canvas = { allow_interaction: true, getCanvasWindow: () => ({}), processNodeWidgets: LiteGraph.LGraphCanvas.prototype.processNodeWidgets };
        expect(canvas.processNodeWidgets(amp, [100, 35], { type: 'pointerdown' })).toBeNull();
        amp.disconnectInput(1);
        graph.runStep(1);
        expect(amp.getOutputData(0)).toBe(2);
    });

    test('a link dropped anywhere on the widget row targets the widget input', () => {
        const amp = LiteGraph.createNode('wdg/amp');
        amp.pos = [0, 0]; amp.size = [200, 120];
        amp.widgets[0].last_y = 50;
        const over = LiteGraph.LGraphCanvas.prototype.isOverNodeInput.call({}, amp, 150, 55);
        expect(over).toBe(1);
    });
});

describe('widgets for value types', () => {
    test('addWidget resolves value types: int, float, color, vec3 and aliases keep their own type name', async () => {
        const { ColorWidget, VectorWidget } = await import('../src/widgets.js');
        const node = LiteGraph.createNode('wdg/host');
        const int = node.addWidget('INT', 'count', 2);
        expect(int).toBeInstanceOf(NumberWidget);
        expect(int.type).toBe('int');
        expect(int.options).toMatchObject({ step: 1, precision: 0, round: 1 });
        expect(widgetImplementation(int)).toBe(int);
        const own = node.addWidget('int', 'own', 2, null, { step: 5 });
        expect(own.options.step).toBe(5); // the caller's options win
        expect(node.addWidget('float', 'f', 1)).toBeInstanceOf(NumberWidget);
        const color = node.addWidget('color', 'tint', '#ff0000');
        expect(color).toBeInstanceOf(ColorWidget);
        const vec = node.addWidget('vec3', 'pos');
        expect(vec).toBeInstanceOf(VectorWidget);
        expect(vec.value).toEqual([0, 0, 0]); // the type's default when no value is given
        expect(vec.options.size).toBe(3);
    });

    test('dragging an int moves in whole steps and arrows round', () => {
        const node = LiteGraph.createNode('wdg/host');
        const int = node.addWidget('int', 'count', 2);
        const { env } = pointerEnv(node, int, { x: 100 });
        int.onPointer({ type: 'pointerdown' }, env);
        for (let i = 0; i < 6; ++i) int.onPointer({ type: 'pointermove', deltaX: 2 }, env);
        expect(int.value).toBe(3); // 2 + 6 * 0.2 = 3.2, rounded
        expect(Number.isInteger(int.value)).toBe(true);
    });

    test('applyWidgetValue coerces by value type, writes the bound property and emits widget-changed', () => {
        const graph = new LGraph();
        const node = LiteGraph.createNode('wdg/host');
        graph.add(node);
        node.addProperty('offset', [0, 0, 0], 'vec3');
        const vec = node.addWidget('vec3', 'offset', [0, 0, 0], null, { property: 'offset' });
        const int = node.addWidget('int', 'n', 0, null, { min: 0, max: 10 });
        const seen = [];
        graph.events.on('widget-changed', (event) => seen.push(event.detail.value));
        const canvas = { dirty_canvas: false };
        const apply = LiteGraph.LGraphCanvas.prototype.applyWidgetValue;
        expect(apply.call(canvas, node, vec, '1, 2, 3')).toBe(true);
        expect(node.properties.offset).toEqual([1, 2, 3]);
        expect(apply.call(canvas, node, int, '7.6')).toBe(true);
        expect(int.value).toBe(8);
        expect(apply.call(canvas, node, int, 99)).toBe(true);
        expect(int.value).toBe(10);
        expect(apply.call(canvas, node, vec, [1, 2, 3])).toBe(false); // same content: no change
        expect(seen).toEqual([[1, 2, 3], 8, 10]);
    });

    test('a vector widget drags one component and types one on click', async () => {
        const node = LiteGraph.createNode('wdg/host');
        const vec = node.addWidget('vec3', 'v', [1, 2, 3], null, { step: 1 });
        // label "v" is narrow: the cells start near x = 30 and share the rest of 200 px
        const { changes, canvas, env } = pointerEnv(node, vec, { x: 190 });
        vec.onPointer({ type: 'pointerdown' }, env);
        vec.onPointer({ type: 'pointermove', deltaX: 20 }, env);
        expect(vec.value).toEqual([1, 2, 5]);
        await new Promise((resolve) => setTimeout(resolve, 60));
        expect(changes.at(-1)).toEqual(['v', [1, 2, 5], [1, 2, 3]]);
        vec.onPointer({ type: 'pointerdown' }, { ...env, x: 60 });
        vec.onPointer({ type: 'pointerup' }, { ...env, x: 60 });
        expect(canvas.prompt).toHaveBeenCalledWith('Component 1', 1, expect.any(Function), expect.anything());
        canvas.prompt.mock.calls.at(-1)[2]('4*2');
        expect(changes.at(-1)[1]).toEqual([8, 2, 5]);
    });

    test('a colour widget opens a picker on the swatch and keeps the alpha suffix', async () => {
        const { JSDOM } = await import('jsdom');
        const dom = new JSDOM('<body></body>');
        const node = LiteGraph.createNode('wdg/host');
        const color = node.addWidget('color', 'tint', '#11223380');
        const { changes, canvas, env } = pointerEnv(node, color, { x: 190, ref_window: dom.window });
        color.onPointer({ type: 'pointerdown' }, env);
        const input = dom.window.document.querySelector('input[type=color]');
        expect(input.value).toBe('#112233');
        input.value = '#445566';
        input.dispatchEvent(new dom.window.Event('input'));
        expect(changes.at(-1)).toEqual(['tint', '#44556680', '#11223380']);
        color.onPointer({ type: 'pointerdown' }, { ...env, x: 20 });
        expect(canvas.prompt).toHaveBeenCalled();
        dom.window.close();
    });

    test('a built-in widget whose type is changed afterwards uses its new class; own legacy draw is kept', async () => {
        const { ColorWidget } = await import('../src/widgets.js');
        const node = LiteGraph.createNode('wdg/host');
        const w = node.addWidget('number', 'x', 1);
        w.type = 'toggle';
        expect(widgetImplementation(w)).toBe(ToggleWidget.prototype);
        w.type = 'color';
        expect(widgetImplementation(w)).toBe(ColorWidget.prototype);
        // a host's plain-object widget named like a new type keeps its own draw
        expect(widgetImplementation({ type: 'color', draw() {} })).toBeNull();
        expect(widgetImplementation({ type: 'vec3', mouse() {} })).toBeNull();
        expect(widgetImplementation({ type: 'vec3' })).not.toBeNull();
        // a widget from another copy of the library (not instanceof this BaseWidget) inherits draw: it still resolves
        class Foreign { draw() {} onPointer() {} }
        const foreign = Object.assign(new Foreign(), { type: 'int', options: {} });
        expect(widgetImplementation(foreign)).toBe(NumberWidget.prototype);
        // pre-existing types keep the old rule: the class wins over an own draw
        expect(widgetImplementation({ type: 'number', draw() {} })).toBe(NumberWidget.prototype);
    });

    test.each(['event', 'action', 'unknown'])('a subgraph input of type %s ignores the previous value control until retyped', (type) => {
        const input = LiteGraph.createNode('graph/input');
        input.pos = [0, 0];
        input.setProperty('value', 7);
        input.value_widget.last_y = 50;
        const canvas = Object.create(LiteGraph.LGraphCanvas.prototype);
        canvas.ds = { scale: 1 };
        canvas.allow_interaction = true;
        canvas.getCanvasWindow = () => ({});
        expect(canvas.processNodeWidgets(input, [50, 55])).toBe(input.value_widget);

        input.setProperty('type', type);
        // A pointer event can arrive before the next draw clears the old hit area.
        expect(canvas.processNodeWidgets(input, [50, 55])).toBeNull();
        input.setProperty('type', 'number');
        expect(input.value_widget.value).toBe(7);
        input.value_widget.last_y = 50;
        expect(canvas.processNodeWidgets(input, [50, 55])).toBe(input.value_widget);
    });

    test('a subgraph input switched to boolean draws a toggle, and a number value is kept on reload', () => {
        const input = LiteGraph.createNode('graph/input');
        input.value_widget.value = 7;
        input.properties.value = 7;
        input.updateType();
        expect(input.value_widget.value).toBe(7); // used to reset to 0
        input.properties.type = 'boolean';
        input.updateType();
        expect(input.value_widget).toBeInstanceOf(ToggleWidget);
        expect(input.widgets).toContain(input.value_widget);
        expect(input.value_widget.value).toBe(true);
        input.properties.type = 'vec2';
        input.updateType();
        expect(input.value_widget.value).toEqual([1, 0]); // true -> [1, 0]
        input.properties.type = 'something';
        input.updateType();
        expect(input.value_widget.type).toBeNull();
    });
});

test('a property exposed on both sides shares a widget and keeps its local value through a wired save', () => {
    class Binding { constructor() { this.addProperty('amount', 4, 'number'); } onExecute() {} }
    LiteGraph.registerNodeType('wdg/property-binding', Binding);
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('wdg/property-binding'));
    const source = graph.add(LiteGraph.createNode('wdg/property-binding'));
    const input = node.exposeSlotValue(true, 'amount');
    const output = node.exposeSlotValue(false, 'amount');
    const sourceOutput = source.exposeSlotValue(false, 'amount');
    source.setProperty('amount', 11);
    expect(node.widgets).toHaveLength(1);
    expect(node.getWidgetFromSlot(input)).toBe(node.getWidgetFromSlot(output));
    expect(node.getInputData(0)).toBe(4);
    expect(source.connect(source.outputs.indexOf(sourceOutput), node, 0)).toBeTruthy();
    graph.runStep(1);
    expect(node.properties.amount).toBe(11);
    expect(node.getOutputData(0)).toBe(11);
    expect(node.getSlotWidgetValue(node.widgets[0])).toBe(11);
    expect(node.widgets[0].value).toBe(4);
    input.widget.visibility = 'hide-connected';
    expect(node.isSlotWidgetVisible(node.widgets[0])).toBe(false);

    const saved = graph.serialize();
    const reopened = new LGraph(saved);
    const loaded = reopened.getNodeById(node.id);
    expect(loaded.widgets).toHaveLength(1);
    expect(loaded.widgets[0].value).toBe(4);
    reopened.runStep(1);
    expect(loaded.getOutputData(0)).toBe(11);
    loaded.disconnectInput(0);
    expect(loaded.getInputData(0)).toBe(4);
    expect(loaded.getOutputData(0)).toBe(4);
    expect(loaded.isSlotWidgetVisible(loaded.widgets[0])).toBe(true);
});

test('property widgets created independently of sockets and bindings to native widgets reopen', () => {
    class Binding {
        constructor() {
            this.addProperty('enabled', true, 'boolean');
            this.addWidget('number', 'gain', 3);
        }
    }
    LiteGraph.registerNodeType('wdg/independent-binding', Binding);
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('wdg/independent-binding'));
    const enabled = node.bindPropertyWidget('enabled');
    expect(enabled.type).toBe('boolean');
    expect(node.bindPropertyWidget('gainControl', node.widgets[0])).toBe(node.widgets[0]);
    expect(node.bindPropertyWidget('enabled', node.widgets[0])).toBeNull();
    const loaded = new LGraph(graph.serialize()).getNodeById(node.id);
    expect(loaded.widgets.map((widget) => [widget.name, widget.options.property, widget.value])).toEqual([
        ['gain', 'gainControl', 3], ['enabled', 'enabled', true],
    ]);
});

test('property exposure preserves native outputs and reuses declared input bindings', () => {
    class Computed {
        constructor() {
            this.addProperty('amount', 4, 'number');
            this.addInput('amount', 'number', { param_bind: true });
            this.addOutput('amount', 'number');
        }
        onExecute() { this.setOutputData(0, this.properties.amount * 2); }
    }
    LiteGraph.registerNodeType('wdg/computed-property', Computed);
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('wdg/computed-property'));
    expect(node.exposeSlotValue(true, 'amount')).toBe(node.inputs[0]);
    const property = node.exposeSlotValue(false, 'amount');
    expect(node.exposeSlotValue(false, 'amount')).toBe(property);
    expect(node.outputs[0].property).toBeUndefined();
    const widget = node.bindPropertyWidget('amount');
    expect(node.getWidgetFromSlot(node.inputs[0])).toBe(widget);
    expect(node.inputs[0].property).toBe('amount');
    expect(node.getWidgetFromSlot(property)).toBe(widget);
    node.doExecute();
    expect(node.getOutputData(0)).toBe(8);
    expect(node.getOutputData(1)).toBe(4);
});

test.each([undefined, null, false, 0, ''])('a wired %p survives every widget read and disconnect restores the local value', (incoming) => {
    class Reader {
        constructor() { this.addProperty('v', 'local', 'string'); }
        onPropertyChanged(_name, value) { if (this.widgets?.length) this.widgets[0].value = value; }
    }
    LiteGraph.registerNodeType('wdg/wire-reader', Reader);
    const graph = new LGraph();
    const source = graph.add(LiteGraph.createNode('wdg/wire-reader'));
    const node = graph.add(LiteGraph.createNode('wdg/wire-reader'));
    source.addOutput('out', 'string');
    node.exposeSlotValue(true, 'v');
    node.exposeSlotValue(false, 'v');
    source.connect(0, node, 0);
    source.setOutputData(0, incoming);
    node.doUpdateBindedInputProperties();
    node.doUpdateBindedOutputProperties();
    for (const value of [node.getInputData(0), node.getInputOrProperty('v'), node.getWidgetValue('v'),
        node.getSlotWidgetValue(node.widgets[0]), node.properties.v, node.getOutputData(0)]) expect(value).toBe(incoming);
    expect(node.widgets[0].value).toBe('local');
    const reopened = new LGraph(JSON.parse(JSON.stringify(graph.serialize())));
    source.disconnectOutput(0);
    reopened.getNodeById(node.id).disconnectInput(0);
    for (const target of [node, reopened.getNodeById(node.id)]) {
        expect(target.properties.v).toBe('local');
        expect(target.getInputData(0)).toBe('local');
        expect(target.getOutputData(0)).toBe('local');
    }
});

test('audited native property inputs are reused from either entry point', async () => {
    await import('../src/nodes/base.js');
    for (const type of ['basic/file', 'basic/array[]', 'basic/table[][]', 'basic/console', 'basic/CompareValues']) {
        const node = LiteGraph.createNode(type);
        const count = node.inputs.length;
        for (const [property, name] of Object.entries(node.constructor.inputProperties)) {
            const input = node.inputs[node.findInputSlot(name)];
            const exposed = node.exposeSlotValue(true, property);
            expect(exposed).toBe(input);
            expect(node.addWidgetInput(node.getWidgetFromSlot(input))).toBe(input);
        }
        expect(node.inputs).toHaveLength(count);
    }
});

test('widget detail and type colors follow the configured zoom and text shade', () => {
    const canvas = Object.create(LiteGraph.LGraphCanvas.prototype);
    const settings = LiteGraph.settings;
    const previous = new Map();
    const set = (name, value) => {
        const id = 'LiteGraph.Canvas.' + name;
        if (!previous.has(id)) previous.set(id, settings.get(id));
        settings.set(id, value);
    };
    try {
        canvas.ds = { scale: 1 };
        const slot = { color_on: '#384b6c' };
        set('ValueDetailZoom', 1);
        set('ValuePreviewZoom', 0.5);
        set('ValueTypeColors', true);
        set('ConnectedValues', true);
        set('ValueTextTone', 0);
        expect(canvas.valueTextColor(slot, 'number', 0, '#aaa')).toBe(slot.color_on);
        for (const [tone, color] of [[0.3, 'white'], [-0.3, 'black']]) {
            set('ValueTextTone', tone);
            expect(canvas.valueTextColor(slot, 'number', 0, '#aaa')).toContain(color + ' 30%');
            expect(canvas.valueTextColor(slot, 'number', 0, '#aaa', false)).toBe(slot.color_on);
        }
        set('ValueTypeColors', false);
        expect(canvas.valueTextColor(slot, 'number', 0, '#aaa')).toBe('#aaa');
        canvas.ds.scale = 0.5;
        expect(canvas.widgetDetail()).toBe('values');
        expect(canvas.showsConnectedValues()).toBe(true);
        set('ConnectedValues', false);
        expect(canvas.showsConnectedValues()).toBe(false);
        canvas.ds.scale = 0.49;
        expect(canvas.widgetDetail()).toBe('overview');
        set('ValueDetailZoom', 0);
        expect(canvas.widgetDetail()).toBe('controls');
    } finally {
        for (const [key, value] of previous) settings.set(key, value);
    }
});
