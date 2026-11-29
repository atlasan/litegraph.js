import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';

class InputHost {
    static inputProperties = { operand: 'A' };
    constructor() {
        this.addProperty('operand', 2, 'number');
        this.addInput('A', 'number,array,object');
        this.addInput('enabled', 'boolean');
        this.addInput('unknown', '*');
        this.addInput('go', LiteGraph.ACTION);
        this.addOutput('out', 'boolean');
    }
}

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    LiteGraph.registerNodeType('test/automatic-inputs', InputHost);
});

const edit = (node, widget, value) => LGraphCanvas.prototype.applyWidgetValue.call({}, node, widget, value);

test('automatic controls preserve legacy documents and take visibility from the nearest override', () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('test/automatic-inputs'));
    const [operand, enabled, unknown, action] = node.inputs;
    graph.config.autoInputWidgets = true;
    const before = JSON.stringify(node.serialize());
    expect(node.getAutoInputWidget(operand)).toMatchObject({ value: 2, type: 'number' });
    expect(node.getAutoInputWidget(enabled).type).toBe('boolean');
    expect(node.getAutoInputWidget(unknown)).toBeNull();
    expect(node.getAutoInputWidget(action)).toBeNull();
    expect(node.getInputData(1)).toBeNull();
    expect(JSON.stringify(node.serialize())).toEqual(before);
    node.flags.autoInputWidgets = false;
    expect(node.getAutoInputWidget(enabled)).toBeNull();
    graph.config.autoInputWidgets = false;
    node.flags.autoInputWidgets = true;
    expect(node.getAutoInputWidget(enabled)).toBeTruthy();
    delete node.flags.autoInputWidgets;
    expect(node.getAutoInputWidget(enabled)).toBeNull();
});

test('a hidden automatic input retains its authored fallback across a wire and a saved workflow', () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('test/automatic-inputs'));
    const source = graph.add(LiteGraph.createNode('test/automatic-inputs'));
    graph.config.autoInputWidgets = true;
    const input = node.inputs[1];
    const widget = node.getAutoInputWidget(input);
    expect(node.isSlotWidgetVisible(widget)).toBe(true);
    expect(edit(node, widget, false)).toBe(true); // authoring the type default is meaningful
    expect(node.getInputData(1)).toBe(false);
    expect(edit(node, node.getAutoInputWidget(node.inputs[0]), 9)).toBe(true);
    expect(node.properties.operand).toBe(9);
    source.connect(0, node, 1);
    source.setOutputData(0, undefined);
    expect(node.getSlotWidgetValue(widget)).toBeUndefined();
    expect(edit(node, widget, true)).toBe(false);
    node.flags.autoInputWidgets = false;
    const copy = new LGraph(JSON.parse(JSON.stringify(graph.serialize())));
    const target = copy.getNodeById(node.id);
    target.disconnectInput(1);
    expect(target.getInputData(1)).toBe(false);
    expect(target.getInputOrProperty('A', 'operand')).toBe(9);
});

test('dynamic slots use registered type policies and release the policy on disposal', () => {
    const node = LiteGraph.createNode('test/automatic-inputs');
    node.flags.autoInputWidgets = true;
    const slot = node.addInput('gain', 'testgain');
    expect(node.getAutoInputWidget(slot)).toBeNull();
    const dispose = LiteGraph.registerValueType('testgain', { base: 'number', default: 0.25 });
    try {
        expect(node.getAutoInputWidget(slot)).toMatchObject({ type: 'testgain', value: 0.25 });
        slot.autoInputWidget = false;
        expect(node.getAutoInputWidget(slot)).toBeNull();
        delete slot.autoInputWidget;
    } finally { dispose(); }
    expect(node.getAutoInputWidget(slot)).toBeNull();
});

test('legacy param_bind slots take the declared property alias and never invent a property', () => {
    const node = LiteGraph.createNode('test/automatic-inputs');
    node.flags.autoInputWidgets = true;
    const [operand, enabled] = node.inputs;
    enabled.param_bind = operand.param_bind = true;
    expect(node.getAutoInputWidget(operand).options.property).toBe('operand');
    expect(node.getAutoInputWidget(enabled).options.property).toBeNull();
    expect(node.attachSlotWidget(true, 0, { type: 'number' }).options.property).toBe('operand');
});

test('a pack can replace the editor without changing its data type or coercion', () => {
    const node = LiteGraph.createNode('test/automatic-inputs');
    node.flags.autoInputWidgets = true;
    const dispose = LiteGraph.registerValueType('gainsteps', {
        base: 'number', default: 3, options: { max: 7 }, autoInputWidget: 'slider', coerce: Math.round,
    });
    try {
        const slot = node.addInput('gain', 'gainsteps');
        const widget = node.getAutoInputWidget(slot);
        expect(widget).toMatchObject({ type: 'slider', value: 3, options: { max: 7 } });
        edit(node, widget, 4.7);
        expect(node.getInputData(node.inputs.indexOf(slot))).toBe(5);
    } finally { dispose(); }
});
