// References (host contract C1): what a property points at outside the graph is renamed, checked,
// looked up and described by the kind the host registers.
import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';
import '../src/subgraph.js';

const plain = (value) => JSON.parse(JSON.stringify(value));
let disposers;
const on = (target, type, fn) => disposers.push(target.events.on(type, fn));
const register = (spec = {}, name = 'object') => disposers.push(LiteGraph.registerReferenceKind(name, spec));

class Target {
    constructor() {
        this.addProperty('object', '', 'string', { reference: 'object' });
        this.addProperty('objects', [], 'json', { reference: 'object' });
        this.addProperty('note', '', 'string');
        this.addOutput('out', 'string');
    }
}
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    LiteGraph.registerNodeType('ref/target', Target);
    LiteGraph.defineNodeType('ref/defined', { display_name: 'Defined', properties: { material: { default: '', type: 'string', reference: 'material' } } });
});
afterAll(() => ['ref/target', 'ref/defined'].forEach((type) => LiteGraph.unregisterNodeType(type)));
beforeEach(() => { disposers = []; });
afterEach(() => disposers.reverse().forEach((dispose) => dispose()));

const target = (graph, object, more = {}) => {
    const node = LiteGraph.createNode('ref/target');
    Object.assign(node.properties, { object, ...more });
    graph.add(node);
    return node;
};
const subgraph = (graph, ...objects) => {
    const node = LiteGraph.createNode('graph/subgraph');
    for (const object of objects) target(node.subgraph, object);
    graph.add(node);
    graph.registerSubgraphDefinitions();
    return node;
};
const fragment = (...nodes) => ({ nodes: nodes.map((node) => plain(node.serialize())), links: [], groups: [] });
const inside = (node) => node.subgraph._nodes.filter((inner) => inner.type === 'ref/target').map((inner) => inner.properties.object);
/** the document saved and opened again: what its definitions hold */
const reopened = (graph) => {
    const again = new LGraph();
    again.configure(plain(graph.serialize()));
    return again;
};

describe('registering', () => {
    test('a kind replaces the one before it until it is disposed', () => {
        register({ description: 'one' });
        const dispose = LiteGraph.registerReferenceKind('object', { description: 'two' });
        expect(LiteGraph.listReferenceKinds().map((kind) => kind.description)).toEqual(['two']);
        dispose();
        dispose();
        expect(LiteGraph.referenceKinds.get('object').description).toBe('one');
        expect(() => LiteGraph.registerReferenceKind('')).toThrow(/name/);
        expect(() => LiteGraph.registerReferenceKind('x', { remap: 1 })).toThrow(/remap must be a function/);
    });

    test('properties opt in from a class or from a definition', () => {
        register();
        register({}, 'material');
        const nodes = ['ref/target', 'ref/defined'].map((type) => LiteGraph.createNode(type));
        expect(nodes.map((node) => LiteGraph.referenceKinds.of(node).map(({ name, kind }) => [name, kind.name]))).toEqual([[['object', 'object'], ['objects', 'object']], [['material', 'material']]]);
    });
});

describe('inserting', () => {
    test('a fragment takes the new ids; unknown ones, other properties and the fragment stay', () => {
        register();
        const graph = new LGraph();
        const data = fragment(target(new LGraph(), 'a', { objects: ['a', 'x', 'b'], note: 'a' }), target(new LGraph(), 'x'));
        const before = plain(data);
        const { nodes } = graph.insertFragment(data, [0, 0], { references: { object: { a: 'A', b: 'B' } } });
        expect(nodes.map((node) => [node.properties.object, node.properties.objects, node.properties.note])).toEqual([['A', ['A', 'x', 'B'], 'a'], ['x', [], '']]);
        expect(data).toEqual(before);
    });

    test('ids of any type work with a Map; a remap of the kind is asked instead when there is one', () => {
        register({ remap: (value, map, { name }) => (name === 'object' ? { ...value, id: map.get(value.id) ?? value.id } : value) });
        const graph = new LGraph();
        const [node] = graph.insertFragment(fragment(target(new LGraph(), { id: 7, part: 'arm' })), null, { references: { object: new Map([[7, 8]]) } }).nodes;
        expect(node.properties.object).toEqual({ id: 8, part: 'arm' });
    });

    test('an unknown kind is refused before anything is inserted', () => {
        const graph = new LGraph();
        expect(() => graph.insertFragment(fragment(target(new LGraph(), 'a')), null, { references: { nope: {} } })).toThrow(/registerReferenceKind/);
        expect(graph._nodes).toHaveLength(0);
    });

    test('inside subgraphs too, and the original keeps its definition', () => {
        register();
        const graph = new LGraph();
        const original = subgraph(graph, 'a', 'x');
        const data = fragment(original, original);
        const { nodes } = graph.insertFragment(data, [500, 0], { references: { object: { a: 'A' } } });
        expect(nodes.map(inside)).toEqual([['A', 'x'], ['A', 'x']]);
        expect(inside(original)).toEqual(['a', 'x']);
        const ids = [original, ...nodes].map((node) => node.properties.subgraph_id);
        expect(ids[1]).toBe(ids[2]); // inserted together: still one definition
        expect(ids[0]).not.toBe(ids[1]);
        expect(reopened(graph)._nodes.map(inside)).toEqual([['a', 'x'], ['A', 'x'], ['A', 'x']]);
    });

    test('a subgraph the map does not touch stays linked', () => {
        register();
        const graph = new LGraph();
        const original = subgraph(graph, 'x');
        const [copy] = graph.insertFragment(fragment(original), null, { references: { object: { a: 'A' } } }).nodes;
        expect(copy.properties.subgraph_id).toBe(original.properties.subgraph_id);
    });

    test('two levels down, also after saving', () => {
        register();
        const graph = new LGraph();
        const outer = LiteGraph.createNode('graph/subgraph');
        subgraph(outer.subgraph, 'a');
        graph.add(outer);
        graph.registerSubgraphDefinitions();
        graph.insertFragment(fragment(outer), [900, 0], { references: { object: { a: 'A' } } });
        const deep = (root) => root._nodes.map((node) => inside(node.subgraph._nodes.find((inner) => inner.subgraph)));
        expect(deep(graph)).toEqual([['a'], ['A']]);
        expect(deep(reopened(graph))).toEqual([['a'], ['A']]);
    });

    test('a definition is copied with the new ids, linked or not', () => {
        register();
        const graph = new LGraph();
        const original = subgraph(graph, 'a');
        const id = original.properties.subgraph_id;
        const nodes = [false, true].map((linked) => graph.insertDefinition(id, { linked, references: { object: { a: 'A' } } }));
        expect(nodes.map(inside)).toEqual([['A'], ['A']]);
        expect(nodes.map((node) => inside({ subgraph: { _nodes: node.getDefinition().nodes } }))).toEqual([['A'], ['A']]);
        expect(inside(original)).toEqual(['a']);
        expect(reopened(graph)._nodes.map(inside)).toEqual([['a'], ['A'], ['A']]);
        expect(graph.insertDefinition(id, { linked: true, references: { object: { q: 'Q' } } }).properties.subgraph_id).toBe(id);
    });

    test('a host fills in the map, changes the fragment or cancels, and hears what came', () => {
        register();
        const graph = new LGraph();
        const data = fragment(target(new LGraph(), 'a'));
        let cancel = false;
        const inserted = jest.fn();
        on(graph, 'fragment-inserting', (event) => {
            if (cancel) event.preventDefault();
            event.detail.references.object = { a: 'A' };
            event.detail.fragment.nodes[0].title = 'Changed';
        });
        on(graph, 'fragment-inserted', ({ detail }) => inserted(detail.nodes.length, detail.graph === graph));
        const [node] = graph.insertFragment(data).nodes;
        expect([node.properties.object, node.title, data.nodes[0].title]).toEqual(['A', 'Changed', data.nodes[0].title]);
        expect(data.nodes[0].title).not.toBe('Changed');
        cancel = true;
        expect(graph.insertFragment(data).nodes).toEqual([]);
        expect(graph._nodes).toHaveLength(1);
        expect(inserted.mock.calls).toEqual([[1, true]]);
    });
});

describe('renaming in place', () => {
    test('every node and instance follows, as one undo step', () => {
        register();
        const enabled = LiteGraph.actionHistory_enabled;
        LiteGraph.actionHistory_enabled = true;
        disposers.push(() => { LiteGraph.actionHistory_enabled = enabled; });
        const graph = new LGraph();
        const node = target(graph, 'a');
        const first = subgraph(graph, 'a');
        const [second] = graph.insertFragment(fragment(first)).nodes;
        expect(second.properties.subgraph_id).toBe(first.properties.subgraph_id);
        graph.onGraphChanged({ action: 'before', doSave: true });
        const steps = graph.history.actionHistoryVersions.length;
        expect(graph.remapReferences('object', { a: 'A', x: 'X' })).toBe(3);
        expect(graph.history.actionHistoryVersions.length).toBe(steps + 1);
        expect([node.properties.object, inside(first), inside(second)]).toEqual(['A', ['A'], ['A']]);
        expect(second.properties.subgraph_id).toBe(first.properties.subgraph_id);
        const again = reopened(graph);
        expect(again._nodes.slice(1).map(inside)).toEqual([['A'], ['A']]);
        graph.actionHistoryBack();
        expect([graph._nodes[0].properties.object, ...graph._nodes.slice(1).map(inside)]).toEqual(['a', ['a'], ['a']]);
        expect(graph.remapReferences('object', { nothing: 1 })).toBe(0);
        expect(() => graph.remapReferences('nope', {})).toThrow(/registerReferenceKind/);
    });

    test('a node hears of it and can refuse', () => {
        register();
        const graph = new LGraph();
        const node = target(graph, 'a');
        node.onPropertyChanged = (name) => name !== 'object';
        expect(graph.remapReferences('object', { a: 'A' })).toBe(0);
        expect(node.properties.object).toBe('a');
    });
});

describe('looking up and checking', () => {
    const scene = { a: { name: 'Lamp' } };
    const spec = { resolve: (id, host) => host.scene[id] ?? null, describe: (id, host) => host.scene[id]?.name, validate: (id, host) => id in host.scene };

    test('a node gets the object from the host of its root', () => {
        register(spec);
        const graph = new LGraph();
        graph.host = { scene };
        const node = subgraph(graph, 'a').subgraph._nodes.find((inner) => inner.type === 'ref/target');
        expect(node.getReference('object')).toBe(scene.a);
        expect(LiteGraph.referenceKinds.describe(node, 'object')).toBe('Lamp');
        node.properties.object = '';
        expect(node.getReference('object')).toBe('');
        expect(node.getReference('note')).toBe('');
    });

    test('a broken reference is in the diagnostics with its node path, until it is mended', () => {
        register({ validate: (id, host) => (Array.isArray(id) || id in host.scene ? true : { message: `no object ${id}`, severity: 'error', fix: { label: 'Clear', run() {} } }) });
        const graph = new LGraph();
        graph.host = { scene };
        const outer = subgraph(graph, 'gone', 'a');
        const node = outer.subgraph._nodes.find((inner) => inner.properties.object === 'gone');
        const list = () => graph.diagnostics.list({ source: 'references' });
        expect(list()).toEqual([expect.objectContaining({ code: 'invalid-reference', severity: 'error', key: 'object', path: node.getPath(), node, data: { kind: 'object', property: 'object', value: 'gone' }, fix: expect.objectContaining({ label: 'Clear' }) })]);
        expect(list()[0].message).toMatch(/object: no object gone$/);
        node.setProperty('object', 'a');
        graph.diagnostics.refresh('references');
        expect(list()).toEqual([]);
    });

    test('false, a sentence and an error all count; empty values and unregistered kinds do not', () => {
        const graph = new LGraph();
        target(graph, 'gone');
        target(graph, '');
        expect(graph.checkReferences()).toEqual([]);
        const answers = [() => false, () => 'is locked', () => { throw new Error('offline'); }];
        const messages = answers.map((validate) => {
            const dispose = LiteGraph.registerReferenceKind('object', { validate: (value, ...rest) => (Array.isArray(value) ? true : validate(value, ...rest)) });
            const issues = graph.checkReferences();
            dispose();
            expect(issues).toHaveLength(1);
            return issues[0].message.replace(/^.*object: /, '');
        });
        expect(messages).toEqual(['gone is not there', 'is locked', 'the check failed: offline']);
    });
});
