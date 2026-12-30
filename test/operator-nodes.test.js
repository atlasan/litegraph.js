import fs from 'node:fs';
import { LiteGraph } from '../src/litegraph.js';
import '../src/init_litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import { OperatorFamily, OperatorNode } from '../src/operators.js';

const TYPES = ['math/operation', 'math/condition', 'basic/CompareValues', 'math3d/operation'];

beforeAll(async () => {
    new Function(fs.readFileSync(new URL('../vendor/gl-matrix-min.js', import.meta.url), 'utf8')).call(globalThis);
    await import('../src/nodes/base.js');
    await import('../src/nodes/math.js');
    await import('../src/nodes/math3d.js');
});

const distances = () => new OperatorFamily({
    straight: { run: Math.hypot, label: 'Straight line', aliases: ['euclidean'], call: true },
    blocks: { run: (a, b) => Math.abs(a) + Math.abs(b), aliases: ['manhattan'] },
    '<+>': (a, b) => a + b,
    old: { run: () => 'old', label: 'Never offered', hidden: true },
});

function defineDistance(type = 'acme/distance', operators = distances()) {
    class Distance extends OperatorNode {
        static title = 'Distance';
        static operators = operators;
        static operatorLabel = 'how';
        static def = {
            display_name: 'Distance', description: 'Measure how far A and B reach together.', keywords: operators.words(),
            properties: { A: { default: 3, type: 'number' }, B: { default: 4, type: 'number' }, OP: operators.property('straight', 'How to measure.') },
            inputs: [{ name: 'A', type: 'number', property: 'A' }, { name: 'B', type: 'number', property: 'B' }],
            outputs: [{ name: 'distance', type: 'number' }],
        };
    }
    LiteGraph.registerNodeType(type, Distance);
    return Distance;
}

function result(node) {
    node.outputs[0].links = [];
    node.setOutputData = (_slot, value) => { node.seen = value; };
    node.onExecute();
    return node.seen;
}

describe('OperatorFamily', () => {
    test('derives the list, functions, titles and words from one table', () => {
        const family = distances();
        expect(family.values).toEqual(['straight', 'blocks', '<+>']);
        expect(family.find('blocks')(-3, 4)).toBe(7);
        expect(family.find('old')()).toBe('old');
        expect([family.title('straight'), family.title('<+>'), family.title('gone')]).toEqual(['straight(A,B)', 'A <+> B', 'A gone B']);
        expect(family.words()).toEqual(['Straight line', 'euclidean', 'manhattan']);
        expect(family.property('blocks', 'How.')).toEqual({ default: 'blocks', type: 'enum', values: family.values, description: 'How.' });
    });

    test('an unknown id never reaches the prototype', () => {
        const family = new OperatorFamily({ '+': (a, b) => a + b }, { unknown: (a) => a });
        expect(family.has('toString')).toBe(false);
        expect(family.find('constructor')(5, 6)).toBe(5);
        expect(distances().find('toString')(5, 6)).toBeUndefined();
    });

    test('extend makes a new family and leaves the first one alone', () => {
        const family = new OperatorFamily({ '+': (a, b) => a + b }, { unknown: (a) => a });
        const more = family.extend({ avg: (a, b) => (a + b) / 2 });
        expect(family.values).toEqual(['+']);
        expect(more.values).toEqual(['+', 'avg']);
        expect(more.find('nope')(1, 2)).toBe(1);
    });

    test('names what is wrong with a table', () => {
        expect(() => new OperatorFamily({ '+': { label: 'Add' } })).toThrow('"+" needs a run function');
        expect(() => new OperatorFamily({})).toThrow('at least one operator');
        expect(() => distances().property('old')).toThrow('"old" is not one of straight blocks <+>');
    });
});

describe('a node pack with its own operator node', () => {
    afterEach(() => { for (const type of ['acme/distance', 'acme/arithmetic']) if (LiteGraph.registered_node_types[type]) LiteGraph.unregisterNodeType(type); });

    test('is built from its definition, and matches it', () => {
        const Distance = defineDistance();
        expect(LiteGraph.checkNodeDefinition('acme/distance')).toEqual([]);
        const node = LiteGraph.createNode('acme/distance');
        expect(node).toBeInstanceOf(LGraphNode);
        expect(node.widgets.find((widget) => widget.name === 'how').options.values).toBe(Distance.operators.values);
        expect(node.getTitle()).toBe('straight(A,B)');
        expect(result(node)).toBe(5);
        node.setProperty('OP', 'blocks');
        expect(result(node)).toBe(7);
        node.title = 'Reach';
        expect(node.getTitle()).toBe('Reach');
    });

    test('is found by its symbols and words', () => {
        defineDistance();
        for (const query of ['<+>', 'manhattan']) expect(LiteGraph.nodeSearch.search(query)[0].type).toBe('acme/distance');
    });

    test('survives a save, and keeps an operator it does not know', () => {
        defineDistance();
        const graph = new LGraph();
        const node = LiteGraph.createNode('acme/distance');
        graph.add(node);
        node.setProperty('OP', 'from-a-newer-pack');
        const copy = new LGraph();
        copy.configure(graph.serialize());
        expect(copy._nodes[0].properties).toEqual({ A: 3, B: 4, OP: 'from-a-newer-pack' });
        expect(result(copy._nodes[0])).toBeUndefined();
    });

    test('can build on a built-in node without changing it', () => {
        const Operation = LiteGraph.registered_node_types['math/operation'];
        const operators = Operation.operators.extend({ avg: (a, b) => (a + b) / 2 });
        LiteGraph.registerNodeType('acme/arithmetic', class extends Operation {
            static title = 'Arithmetic';
            static operators = operators;
            static def = { ...Operation.def, display_name: 'Arithmetic', properties: { ...Operation.def.properties, OP: operators.property('avg') } };
        });
        const node = LiteGraph.createNode('acme/arithmetic');
        node.properties.A = [2, 4];
        node.properties.B = 4;
        expect(result(node)).toEqual([3, 4]);
        expect(LiteGraph.checkNodeDefinition('acme/arithmetic')).toEqual([]);
        expect(LiteGraph.getNodeDefinition('math/operation').properties.OP.values).not.toContain('avg');
        expect(Operation.operators.has('avg')).toBe(false);
    });
});

describe('the built-in operator nodes', () => {
    test('share the base class and match their definitions', () => {
        for (const type of TYPES) {
            expect(LiteGraph.createNode(type)).toBeInstanceOf(OperatorNode);
            expect(LiteGraph.checkNodeDefinition(type)).toEqual([]);
        }
    });

    test('keep the operators and controls that saved graphs use', () => {
        const values = Object.fromEntries(TYPES.map((type) => [type, LiteGraph.registered_node_types[type].values]));
        expect(values).toEqual({
            'math/operation': ['+', '-', '*', '/', '%', '^', 'max', 'min'],
            'math/condition': ['>', '<', '==', '!=', '<=', '>=', '||', '&&'],
            'basic/CompareValues': ['==', '!='],
            'math3d/operation': ['+', '-', '*', '/', '%', '^', 'max', 'min', 'dot', 'cross'],
        });
        expect(TYPES.map((type) => LiteGraph.createNode(type).widgets?.map((widget) => widget.name) ?? [])).toEqual([[], ['Cond.'], ['Op.'], []]);
    });

    test('an old x multiplies, and an unknown operator keeps its documented result', () => {
        const run = (type, OP, A, B) => {
            const node = LiteGraph.createNode(type);
            Object.assign(node.properties, { A, B, OP });
            node.getInputData = (slot) => [A, B][slot];
            const value = result(node);
            return ArrayBuffer.isView(value) ? [...value] : value;
        };
        expect([run('math/operation', 'x', 6, 7), run('math/operation', 'nope', 6, 7)]).toEqual([42, 6]);
        expect([run('math3d/operation', 'X', [1, 2, 3], 2), run('math3d/operation', 'nope', [1, 2, 3], 2)]).toEqual([[2, 4, 6], [0, 0, 0]]);
    });

    test('the operands of Condition and Compare * are not limited to numbers in Details', () => {
        for (const type of ['math/condition', 'basic/CompareValues']) {
            const node = LiteGraph.createNode(type);
            node.properties.A = 'red';
            expect(node.getPropertyInfo('A').type).toBe('string');
        }
    });
});
