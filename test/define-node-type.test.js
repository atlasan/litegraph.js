import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';
import '../src/nodes/math.js';

/** The two authoring styles (node baseline, phase 2): one definition, built by LiteGraph or by the class. */

const MULTIPLY = {
    display_name: 'Multiply', description: 'Multiply two numbers.', usage: 'Set a factor or wire both inputs.',
    category: 'math/arithmetic', search_aliases: ['product', 'times', '*', '×'], family: 'math/operation',
    execution: { pure: true },
    properties: { A: { default: 1, type: 'number', description: 'First factor' }, B: { default: 1, type: 'number', step: 5 } },
    inputs: [{ name: 'A', type: 'number', property: 'A' }, { name: 'B', type: 'number', property: 'B' }],
    outputs: [{ name: 'Product', type: 'number' }],
    examples: [{ inputs: { A: 6, B: 7 }, outputs: { Product: 42 } }],
};
function multiply() {
    const a = this.getInputOrProperty('A'), b = this.getInputOrProperty('B');
    this.setOutputData(0, a == null || b == null ? undefined : a * b);
}
class ManualMultiply {
    static def = MULTIPLY;
    static title = 'Multiply';
    static inputProperties = { A: 'A', B: 'B' };
    constructor() {
        this.addProperty('A', 1, 'number', { tooltip: 'First factor' });
        this.addProperty('B', 1, 'number', { step: 5 });
        this.addOutput('Product', 'number');
        for (const [index, name] of ['A', 'B'].entries()) {
            this.addInput(name, 'number');
            const widget = this.addWidget('number', name, 1, null, { property: name, readsInput: true, ...(name === 'B' ? { step: 5 } : {}) });
            this.attachSlotWidget(true, index, { widget });
        }
    }
    onExecute() { multiply.call(this); }
}
const STYLES = ['style/declarative', 'style/manual'];
const json = (value) => JSON.parse(JSON.stringify(value));

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    LiteGraph.defineNodeType(STYLES[0], MULTIPLY, { onExecute: multiply });
    LiteGraph.registerNodeType(STYLES[1], ManualMultiply);
});
afterEach(() => { LiteGraph.actionHistory_enabled = false; });

test('both styles publish the same definition before a node exists', () => {
    const [declarative, manual] = STYLES.map((type) => ({ ...LiteGraph.getNodeDefinition(type), type: null }));
    expect(declarative).toEqual(manual);
    expect(declarative).toMatchObject({ title: 'Multiply', category: 'math/arithmetic', family: 'math/operation', properties: { B: { default: 1, step: 5 } }, dynamic: null });
    expect(Object.isFrozen(declarative.properties.A) && Object.isFrozen(declarative.examples)).toBe(true);
});

test('a declared class inherits the node methods instead of copying them', () => {
    const node = LiteGraph.createNode(STYLES[0]);
    expect(node instanceof LiteGraph.LGraphNode).toBe(true);
    expect(Object.hasOwn(node.constructor.prototype, 'connect')).toBe(false);
    expect(node.connect).toBe(LiteGraph.LGraphNode.prototype.connect);
});

test('both styles build the same node, and it matches the definition', () => {
    const shape = (type) => {
        const node = LiteGraph.createNode(type);
        return json({
            title: node.title, size: Array.from(node.size), properties: node.properties, info: node.properties_info,
            inputs: node.inputs, outputs: node.outputs, widgets: node.widgets.map((w) => [w.type, w.name, w.value, w.options]),
        });
    };
    expect(shape(STYLES[0])).toEqual(shape(STYLES[1]));
    for (const type of STYLES) expect(LiteGraph.checkNodeDefinition(type)).toEqual([]);
});

test.each(STYLES)('%s: local values, wires, editing and reopening', (type) => {
    const graph = new LGraph();
    const source = LiteGraph.createNode('basic/const');
    const node = LiteGraph.createNode(type);
    graph.add(source);
    graph.add(node);
    const result = (target = node) => { target.onExecute(); return target.getOutputData(0); };
    expect(result()).toBe(1);
    node.setProperty('A', 6);
    node.setProperty('B', 7);
    expect([result(), node.widgets[1].value]).toEqual([42, 7]);
    source.connect(0, node, 1);
    for (const [value, expected] of [[0, 0], [null, undefined], [undefined, undefined], [3, 18]]) {
        source.setOutputData(0, value);
        expect(result()).toBe(expected);
        expect(node.properties.B).toBe(7);
    }
    const reopened = new LGraph(json(graph.serialize())).getNodeById(node.id);
    expect([reopened.inputs.length, reopened.widgets.length]).toEqual([2, 2]);
    reopened.disconnectInput(1);
    expect(result(reopened)).toBe(42);
});

test('nodes do not share default arrays or objects, nor change the definition', () => {
    const def = { display_name: 'List', properties: { items: { default: [1, { a: 1 }], type: 'array' }, plain: [2] } };
    LiteGraph.defineNodeType('define/defaults', def);
    const [a, b] = [LiteGraph.createNode('define/defaults'), LiteGraph.createNode('define/defaults')];
    a.properties.items[1].a = 9;
    a.properties.plain.push(3);
    expect(b.properties).toMatchObject({ items: [1, { a: 1 }], plain: [2] });
    expect(LiteGraph.getNodeDefinition('define/defaults').properties).toMatchObject({ items: { default: [1, { a: 1 }] }, plain: { default: [2] } });
    def.properties.items.default.push('later');
    expect(LiteGraph.createNode('define/defaults').properties.items).toHaveLength(2);
});

test('setup runs once after the declared parts; accessors, list choices and optional slots work', () => {
    const seen = [];
    LiteGraph.defineNodeType('define/parts', {
        display_name: 'Parts',
        properties: { mode: { default: 'a', values: ['a', 'b'] }, note: 'x' },
        inputs: [{ name: 'mode', type: 'string', property: 'mode' }, { name: 'note', type: 'string', property: 'note', widget: false }, { name: 'extra', type: 'number', optional: true }],
        outputs: [{ name: 'out', type: 0 }],
    }, {
        setup() { seen.push(this.inputs.length + this.outputs.length); },
        get doubled() { return this.properties.note.repeat(2); },
    });
    const node = LiteGraph.createNode('define/parts');
    expect(seen).toEqual([3]);
    expect(node.doubled).toBe('xx');
    expect(node.widgets.map((w) => [w.type, w.options.values])).toEqual([['combo', ['a', 'b']]]);
    expect(node.onGetInputs()).toEqual([['extra', 'number']]);
    expect(LiteGraph.checkNodeDefinition('define/parts')).toEqual([]);
});

test('a bad definition is refused with every problem, and nothing is registered', () => {
    const define = (def, methods) => () => LiteGraph.defineNodeType('define/bad', def, methods);
    expect(define({ inputs: [{ name: 'a', type: 'number' }, { name: 'a' }, { name: 'c', type: 'number', property: 'gone' }] }))
        .toThrow(/display_name is required; inputs\[1\]: duplicate name "a"; .*needs a type.*unknown property "gone"/);
    expect(define({ display_name: 'X', properties: { p: 1 }, inputs: [{ name: 'a', type: 'number', property: 'p', widget: 'no-such-widget' }] })).toThrow(/unknown widget "no-such-widget"/);
    expect(define({ display_name: 'X' }, { constructor() {} })).toThrow(/use setup\(\)/);
    expect(LiteGraph.registered_node_types['define/bad']).toBeUndefined();
});

test('checkNodeDefinition names what a manual class got wrong', () => {
    class Wrong {
        static def = { display_name: 'Wrong', properties: { a: 1, gone: 2 }, inputs: [{ name: 'a', type: 'number', property: 'a' }], outputs: [{ name: 'out', type: 'number' }] };
        constructor() { this.addProperty('a', 5); this.addProperty('extra', 0); this.addInput('b', 'string'); }
    }
    class Child extends ManualMultiply {}
    LiteGraph.registerNodeType('define/wrong', Wrong);
    LiteGraph.registerNodeType('define/child', Child);
    const problems = LiteGraph.checkNodeDefinition('define/wrong').join('\n');
    for (const part of ['declared "a", built "b"', 'declared type number, built string', 'not bound to property "a"', 'outputs: 1 declared, 0 built',
        'declared default 1, built 5', '"gone" is declared but not built', '"extra" is built but not declared']) expect(problems).toContain(part);
    expect(LiteGraph.checkNodeDefinition('define/child')).toEqual(['def is inherited: declare the type\'s own static def']);
});

test('classic classes without a definition still register, and claim nothing', () => {
    class Classic { constructor() { this.addInput('in', 'number'); this.properties = { k: 1 }; } }
    LiteGraph.registerNodeType('define/classic', Classic);
    expect(LiteGraph.getNodeDefinition('define/classic')).toMatchObject({ inputs: null, outputs: null, properties: null, family: null, examples: [], dynamic: null });
    expect(LiteGraph.checkNodeDefinition('define/classic')).toEqual([]);
});

test('odd values in the new fields of an existing class do not break its registration', () => {
    for (const [index, value] of [null, 'text', 3, ['a']].entries()) {
        class Odd { static def = { properties: value, examples: value, dynamic: value, family: undefined }; }
        LiteGraph.registerNodeType(`define/odd${index}`, Odd);
        expect(LiteGraph.getNodeDefinition(`define/odd${index}`)).toMatchObject({ properties: null, dynamic: null, family: null });
    }
});

test('nodes of one definition share nothing that an edit of one could change in another', () => {
    LiteGraph.defineNodeType('define/shared', {
        display_name: 'Shared',
        properties: { list: { default: [1, { deep: 2 }] }, mode: { default: 'a', type: 'enum', values: ['a', 'b'] }, size: { default: 1, type: 'number', step: 2 } },
        inputs: [{ name: 'mode', type: 'string', property: 'mode' }, { name: 'size', type: 'number', property: 'size', label: 'Size' }],
        outputs: [{ name: 'out', type: 'number' }],
    });
    const parts = (node) => json([node.properties, node.properties_info, node.inputs, node.outputs, node.widgets.map((widget) => widget.options)]);
    const first = LiteGraph.createNode('define/shared');
    const before = parts(first);
    first.properties.list[1].deep = 9;
    for (const info of first.properties_info) { info.step = 7; info.values?.push('c'); }
    for (const slot of [...first.inputs, ...first.outputs]) slot.label = 'renamed';
    for (const widget of first.widgets) { widget.options.step = 7; widget.options.values?.push('c'); }
    expect(parts(LiteGraph.createNode('define/shared'))).toEqual(before);
});
