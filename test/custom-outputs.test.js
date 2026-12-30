import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/interface.js';
import '../src/nodes/events.js';
import '../src/nodes/others.js';

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
});

class Source {
    constructor() {
        this.addOutput('sum', 'number');
        this.addProperty('amount', 4, 'number');
    }
    onExecute() { this.setOutputData(0, 42); }
}
beforeAll(() => LiteGraph.registerNodeType('custom-outputs/source', Source));

function withCustomOutputs(value, run) {
    const previous = LiteGraph.settings.get('LiteGraph.Node.CustomOutputs');
    LiteGraph.settings.set('LiteGraph.Node.CustomOutputs', value);
    try {
        return run();
    } finally {
        LiteGraph.settings.set('LiteGraph.Node.CustomOutputs', previous);
    }
}

function menuCanvas(graph) {
    const canvas = Object.create(LiteGraph.LGraphCanvas.prototype);
    Object.assign(canvas, { graph, ds: { scale: 1 }, selected_nodes: {}, setDirty() {}, showExecutionNotice: jest.fn() });
    return canvas;
}

const slotMenu = (canvas, node) =>
    canvas.getNodeMenuOptions(node).find((entry) => entry?.content === 'Slots and widgets').submenu.options;

test('custom outputs and output widgets are off by default, and the refusal names the setting', () => {
    expect(LiteGraph.settings.get('LiteGraph.Node.CustomOutputs')).toBe(false);
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('custom-outputs/source'));
    const canvas = menuCanvas(graph);
    expect(node.canCreateCustomOutputs()).toBe(false);
    expect(slotMenu(canvas, node).some((entry) => entry?.content === 'Create output')).toBe(false);
    const [input, output] = canvas.getValueExposureOptions(node, 'amount');
    expect(input.disabled).toBe(false);
    expect(output.disabled).toBe(true);
    expect(output.tooltip).toContain('LiteGraph.Node.CustomOutputs');
    expect(canvas.getBulkExposureOptions(node)[1].tooltip).toContain('LiteGraph.Node.CustomOutputs');
    // a computed output never offers a widget
    expect(canvas.getSlotWidgetMenu(node, false, 0)).toEqual([]);
    canvas.showNewSlotMenu(node, false, {});
    expect(canvas.showExecutionNotice).toHaveBeenCalledWith(LiteGraph.LGraphCanvas.CUSTOM_OUTPUTS_OFF);
    // the API still works for hosts that build documents in code
    expect(node.exposeSlotValue(false, 'amount')).toBeTruthy();
});

test('the setting or the class lifts the restriction, and a class can refuse it', () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('custom-outputs/source'));
    const canvas = menuCanvas(graph);
    withCustomOutputs(true, () => {
        expect(slotMenu(canvas, node).some((entry) => entry?.content === 'Create output')).toBe(true);
        expect(canvas.getValueExposureOptions(node, 'amount')[1].disabled).toBe(false);
        // still nothing for a computed output
        expect(canvas.getSlotWidgetMenu(node, false, 0)).toEqual([]);
        Source.allowCustomOutputs = false;
        expect(node.canCreateCustomOutputs()).toBe(false);
    });
    Source.allowCustomOutputs = true;
    expect(node.canCreateCustomOutputs()).toBe(true);
    delete Source.allowCustomOutputs;
});

test('a widget on a computed output is read-only and does not overwrite the computed value', () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('custom-outputs/source'));
    // as found in documents saved before the restriction
    node.outputs[0].widget = { name: 'sum', type: 'number', value: 7, fallback: true };
    const widget = node._restoreSlotWidget(node.outputs[0]);
    expect(node.isOutputWidgetReadOnly(widget)).toBe(true);
    graph.runStep(1);
    node.doUpdateBindedOutputProperties();
    expect(node.getOutputData(0)).toBe(42);
    const canvas = Object.assign(Object.create(LiteGraph.LGraphCanvas.prototype), { ds: { scale: 1 }, allow_interaction: true, getCanvasWindow: () => ({}) });
    widget.last_y = 50;
    node.pos = [0, 0];
    node.size = [200, 120];
    expect(canvas.processNodeWidgets(node, [50, 55], { type: 'pointerdown' })).toBeNull(); // no edit
    node.outputs[0].custom = true; // the same widget on the user's own output is its value
    expect(node.isOutputWidgetReadOnly(widget)).toBe(false);
    expect(canvas.processNodeWidgets(node, [50, 55])).toBe(widget);
});

test('a custom event output gets a button that fires it, also after a save and reload', () => withCustomOutputs(true, () => {
    jest.useFakeTimers({ doNotFake: ['performance'] });
    try {
        const graph = new LGraph();
        const source = graph.add(LiteGraph.createNode('custom-outputs/source'));
        const counter = graph.add(LiteGraph.createNode('events/counter'));
        source.addOutput('fire', LiteGraph.EVENT, { removable: true, custom: true });
        const index = source.findOutputSlot('fire');
        const canvas = menuCanvas(graph);
        expect(canvas.getSlotWidgetMenu(source, false, index).map((entry) => entry.content)).toEqual(['Add button']);
        const button = source.attachSlotWidget(false, index);
        expect(button.type).toBe('button');
        source.connect(index, counter, 0);
        const click = (node, widget) => {
            widget.onPointer({ type: 'pointerdown' }, { canvas: { dirty_canvas: false }, node });
            jest.advanceTimersByTime(30);
        };
        click(source, button);
        click(source, button);
        expect(counter.num).toBe(2);

        const copy = new LGraph();
        copy.configure(JSON.parse(JSON.stringify(graph.serialize())));
        const [loadedSource, loadedCounter] = [copy.getNodeById(source.id), copy.getNodeById(counter.id)];
        const loadedButton = loadedSource.getWidgetFromSlot(loadedSource.outputs[index]);
        expect(loadedButton?.type).toBe('button');
        const loadedCount = loadedCounter.num;
        click(loadedSource, loadedButton);
        expect(loadedCounter.num).toBe(loadedCount + 1);
    } finally {
        jest.useRealTimers();
    }
}));

test('the Color widget node publishes its colour and fires change', () => {
    const graph = new LGraph();
    const color = graph.add(LiteGraph.createNode('widget/color'));
    const watch = jest.fn();
    color.onOutputTriggered = undefined;
    color.triggerSlot = watch;
    color.widgets[0].callback('#ff0000');
    expect(color.properties.value).toBe('#ff0000');
    expect(color.getOutputData(0)).toBe('#ff0000');
    expect(watch).toHaveBeenCalledWith(1, '#ff0000');
    expect(LiteGraph.slot_types_default_in.color).toBe('widget/color');
});
