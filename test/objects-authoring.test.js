import { jest } from '@jest/globals';
import { LGraph } from '../src/lgraph.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/base.js';
import '../src/nodes/objects.js';

beforeAll(() => LiteGraph.initialize());
afterEach(() => jest.restoreAllMocks());

const make = type => LiteGraph.createNode('objects/' + type);

test('Evaluate Object checks script permission for direct compilation and graph execution', () => {
    const node = make('evaluate');
    const previous = LiteGraph.allow_scripts;
    try {
        LiteGraph.allow_scripts = false;
        node.configure({ properties: { obj_eval: '({ count: 7 })' } });
        node.compileCode(node.properties.obj_eval);
        node.onExecute();
        expect(node.getOutputData(0)).toBeNull();
        expect(node._func).toBeNull();

        LiteGraph.allow_scripts = true;
        node.onExecute();
        expect(node.getOutputData(0)).toEqual({ count: 7 });
        const compiled = node._func;
        node.onExecute();
        expect(node._func).toBe(compiled);

        LiteGraph.allow_scripts = false;
        node.setProperty('obj_eval', '({ count: 8 })');
        node.onExecute();
        expect(node.getOutputData(0)).toBeNull();
        LiteGraph.allow_scripts = true;
        node.onExecute();
        expect(node.getOutputData(0)).toEqual({ count: 8 });
    } finally { LiteGraph.allow_scripts = previous; }
});

test('Method Widget uses the live receiver and clears cached outputs on disconnect', () => {
    const graph = new LGraph();
    const source = graph.add(LiteGraph.createNode('basic/object'));
    const node = graph.add(make('method_widget'));
    const call = jest.fn(function (amount) { return this.base + amount; });
    const getter = jest.fn(() => 'side effect');
    const data = Object.defineProperty({ base: 6, add: call }, 'notAMethod', { get: getter });
    // Give the spy a real authored argument without relying on the spy wrapper's signature.
    data.add = function (amount) { return call.call(this, amount); };
    source._object = data;
    node.setProperty('method', 'add');
    expect(source.connect(0, node, 0)).toBeTruthy();
    source.setOutputData(0, data);
    node.onAction('refresh');
    expect(node.inputs.map(input => input.name)).toEqual(['obj', 'refresh', 'execute', 'amount']);
    node.inputs[3].localValue = 2;
    jest.spyOn(node, 'triggerSlot').mockImplementation(() => {
        expect(node.getOutputData(2)).toBe(8);
    });
    node.onAction('execute');
    expect(node.getOutputData(2)).toBe(8);
    expect(call.mock.contexts[0]).toBe(data);
    expect(getter).not.toHaveBeenCalled();

    node.disconnectInput(0);
    node.onAction('execute');
    expect(call).toHaveBeenCalledTimes(1);
    expect(node.getOutputData(1)).toBeNull();
    expect(node.getOutputData(2)).toBeNull();
    expect(node.widg_prop.options.values).toEqual([]);
});

test('Property Widget refreshes with the same widget after mutation, property edits and disconnect', () => {
    const graph = new LGraph();
    const source = graph.add(LiteGraph.createNode('basic/object'));
    const node = graph.add(make('property_widget'));
    const widget = node.widg_prop;
    const value = { count: 1 };
    source._object = value;
    source.connect(0, node, 0);
    node.setValue('count');
    source.setOutputData(0, value);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(1);
    value.count = 2;
    value.ready = false;
    node.onExecute();
    expect(node.getOutputData(0)).toBe(2);
    expect(widget.options.values).toEqual(['count', 'ready']);
    node.setValue('ready');
    node.onExecute();
    expect(node.getOutputData(0)).toBe(false);
    node.disconnectInput(0);
    expect(node.getOutputData(0)).toBeNull();
    expect(node.widg_prop).toBe(widget);
    expect(widget.options.values).toEqual([]);
});

test.each([['properties', []], ['object_keys', []], ['get_property', null]])(
    '%s publishes a fresh empty result when the input disappears', (type, empty) => {
        const node = make(type);
        node.setProperty('value', 'name');
        const input = jest.spyOn(node, 'getInputData').mockReturnValue({ name: 'first' });
        node.onExecute();
        expect(node.getOutputData(0)).toEqual(type === 'get_property' ? 'first' : ['name']);
        input.mockReturnValue(null);
        node.onExecute();
        expect(node.getOutputData(0)).toEqual(empty);
    },
);

test('JSON Editor restores a saved nested selection and can edit siblings and the root', () => {
    const original = make('json_editor');
    original.setProperty('value', '{"a":1,"b":2}');
    original.setProperty('selectedProp', 'a');
    const node = make('json_editor');
    node.configure(JSON.parse(JSON.stringify(original.serialize())));
    expect(node.properties.selectedProp).toBe('a');
    expect(node.propSelector.options.values).toEqual(['', '..', 'a', 'b']);
    node.setProperty('selectedProp', 'b');
    node.setProperty('propValue', 'false');
    node.onAction('set');
    expect(node.getOutputData(0)).toEqual({ a: 1, b: false });
    node.setProperty('selectedProp', '');
    node.setProperty('propValue', '{"changed":true}');
    node.onAction('set');
    expect(node.getOutputData(0)).toEqual({ changed: true });
    expect(JSON.parse(node.serialize().properties.value)).toEqual({ changed: true });
});

test('JSON Editor treats special property names as ordinary own data', () => {
    const node = make('json_editor');
    node.setProperty('value', '{"__proto__":{"name":"original"}}');
    node.setProperty('selectedProp', '__proto__.name');
    node.setProperty('propValue', '"changed"');
    node.onAction('set');
    const value = node.getOutputData(0);
    expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
    expect(Object.getOwnPropertyDescriptor(value, '__proto__').value).toEqual({ name: 'changed' });
});

test('Method Widget retains legacy deferred action delivery', () => {
    const previous = LiteGraph.use_deferred_actions;
    LiteGraph.use_deferred_actions = true;
    try {
        const graph = new LGraph();
        graph.executionModel = 'legacy';
        const event = graph.add(make('event_function'));
        const object = graph.add(LiteGraph.createNode('basic/object'));
        const method = graph.add(make('method_widget'));
        const call = jest.fn(() => 'called');
        object._object = { call };
        method.setProperty('method', 'call');
        object.connect(0, method, 0);
        event.connect(1, method, 2);
        graph.start(0, { manual: true });
        event.triggerSlot(1);
        expect(call).not.toHaveBeenCalled();
        graph.runStep();
        expect(call).toHaveBeenCalledTimes(1);
        expect(method.getOutputData(2)).toBe('called');
        graph.stop();
    } finally { LiteGraph.use_deferred_actions = previous; }
});
