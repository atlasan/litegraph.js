import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';
import '../src/nodes/math.js';

beforeAll(() => LiteGraph.initialize());

test('old math/operation wires survive widget exposure and a JSON round trip', () => {
    const graph = new LGraph();
    const source = graph.add(LiteGraph.createNode('basic/const'));
    const node = graph.add(LiteGraph.createNode('math/operation'));
    node.setProperty('A', 7);
    node.setProperty('B', 2);
    expect(source.connect(0, node, 0)).toBeTruthy();
    const legacy = JSON.parse(JSON.stringify(graph.serialize()));
    const serialized = legacy.nodes.find(n => n.id === node.id);
    serialized.outputs[0].type = 'number'; // historical declaration
    const loaded = new LGraph(legacy);
    const operation = loaded.getNodeById(node.id);
    expect(operation.outputs[0].type).toBe("number,array,object");
    const input = operation.inputs[0];
    const originalLink = input.link;
    expect(operation.exposeSlotValue(true, 'A')).toBe(input);
    expect(operation.inputs).toHaveLength(2);
    expect(input.link).toBe(originalLink);
    for (const [incoming, result] of [[0, 2], [[2, 4], [4, 6]], [{ x: 3 }, { x: 5 }], [null, null], [undefined, undefined]]) {
        loaded.getNodeById(source.id).setOutputData(0, incoming);
        operation.doUpdateBindedInputProperties();
        operation.onExecute();
        expect(operation.getOutputData(0)).toEqual(result);
    }
    const reopened = new LGraph(JSON.parse(JSON.stringify(loaded.serialize())));
    const restored = reopened.getNodeById(node.id);
    restored.disconnectInput(0);
    expect(restored.properties.A).toBe(7);
    restored.onExecute();
    expect(restored.getOutputData(0)).toBe(9);
});

test('operation supports scalar and collection result connections', () => {
    const graph = new LGraph();
    const operation = graph.add(LiteGraph.createNode('math/operation'));
    for (const type of ['number', 'array', 'object']) {
        const target = graph.add(LiteGraph.createNode('basic/watch'));
        target.inputs[0].type = type;
        expect(operation.connect(0, target, 0)).toBeTruthy();
    }
});

test('accumulate exposes its historical inc input through the increment property', () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('math/accumulate'));
    const source = graph.add(LiteGraph.createNode('basic/const'));
    node.setProperty('increment', 3);
    expect(node.exposeSlotValue(true, 'increment')).toBe(node.inputs[0]);
    expect(source.connect(0, node, 0)).toBeTruthy();
    source.setOutputData(0, 4);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(4);
    node.disconnectInput(0);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(7);
});

test('math/compare keeps its local operand and optional comparison outputs', () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('math/compare'));
    const source = graph.add(LiteGraph.createNode('basic/const'));
    const target = graph.add(LiteGraph.createNode('basic/watch'));
    node.addOutput('A>B', 'boolean');
    node.connect(2, target, 0);
    node.setProperty('A', 5);
    node.setProperty('B', 3);
    source.connect(0, node, 0);
    for (const [incoming, result] of [[undefined, false], [8, true], [0, false]]) {
        source.setOutputData(0, incoming);
        node.onExecute();
        expect(target.getInputData(0)).toBe(result);
    }
    node.disconnectInput(0);
    node.onExecute();
    expect(target.getInputData(0)).toBe(true);
    expect(node.properties.A).toBe(5);
});

test('a socket exposed from the native condition combo drives its operator', () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('math/condition'));
    const source = graph.add(LiteGraph.createNode('basic/string'));
    node.setProperty('A', 1);
    node.setProperty('B', 2);
    const input = node.addWidgetInput('Cond.');
    const index = node.inputs.indexOf(input);
    expect(input.type).toBe('string');
    expect(node.getWidgetFromSlot(input)).toBe(node.widgets[0]);
    expect(source.connect(0, node, index)).toBeTruthy();
    source.setOutputData(0, '<');
    node.doExecute();
    expect(node.properties.OP).toBe('<');
    expect(node.getOutputData(0)).toBe(true);
    const loaded = new LGraph(JSON.parse(JSON.stringify(graph.serialize()))).getNodeById(node.id);
    loaded.disconnectInput(index);
    loaded.doExecute();
    expect(loaded.properties.OP).toBe('>');
    expect(loaded.getOutputData(0)).toBe(false);
});

test('re-exposing a saved param_bind input attaches a widget to the existing wire', () => {
    const old = new LGraph();
    const node = old.add(LiteGraph.createNode('math/operation'));
    const source = old.add(LiteGraph.createNode('basic/const'));
    source.connect(0, node, 0);
    const document = JSON.parse(JSON.stringify(old.serialize()));
    document.nodes.find(n => n.id === node.id).inputs[0].param_bind = true;
    const loaded = new LGraph(document).getNodeById(node.id);
    const original = loaded.inputs[0];
    const link = original.link;
    expect(loaded.exposeSlotValue(true, 'A')).toBe(original);
    expect(loaded.getWidgetFromSlot(original)).toBeTruthy();
    expect(loaded.inputs).toHaveLength(2);
    expect(original.link).toBe(link);
});
