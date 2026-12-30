import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { NodeSearch } from '../src/nodesearch.js';

/** Search providers (node search plan, step 7): presets, subgraph definitions, registerSearchProvider. */

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Num { static def = { display_name: 'Number Source', outputs: [{ name: 'v', type: 'number' }] }; constructor() { this.addOutput('v', 'number'); } }
    class Scale {
        static def = { display_name: 'Scale', description: 'multiplies by a factor', inputs: [{ name: 'x', type: 'number' }], outputs: [{ name: 'y', type: 'number' }] };
        constructor() { this.addInput('x', 'number'); this.addOutput('y', 'number'); this.addProperty('k', 1); }
    }
    class Mul { constructor() { this.addInput('x', 'number'); this.addOutput('y', 'number'); this.addProperty('k', 2); } }
    LiteGraph.registerNodeType('sp/num', Num);
    LiteGraph.registerNodeType('sp/scale', Scale);
    LiteGraph.registerNodeType('sp/mul', Mul);
});
beforeEach(() => { for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => {
    jest.restoreAllMocks();
    LiteGraph.nodeSearch.usage.clear({ favorites: true });
    for (const key of Object.keys(LiteGraph.searchbox_extras)) if (key.startsWith('sp ')) delete LiteGraph.searchbox_extras[key];
});

const ns = () => LiteGraph.nodeSearch;
const spTypes = () => Object.keys(LiteGraph.registered_node_types).filter((t) => t.startsWith('sp/'));
const find = (q, options = {}) => ns().search(q, { types: spTypes(), providers: true, ...options });

/** a definition [x * k] (ComfyUI shape) */
function times(k, id = 'sp-times-0000-4000-8000-000000000001', name = 'Triple It') {
    return {
        id, version: 1, name,
        inputNode: { id: -10, bounding: [-200, 0, 120, 60] }, outputNode: { id: -20, bounding: [400, 0, 120, 60] },
        inputs: [{ id: 'in-x', name: 'x', type: 'number', linkIds: [1] }], outputs: [{ id: 'out-y', name: 'y', type: 'number', linkIds: [2] }],
        nodes: [{ id: 5, type: 'sp/mul', pos: [0, 0], size: [140, 60], flags: {}, mode: 0, properties: { k },
            inputs: [{ name: 'x', type: 'number', link: 1 }], outputs: [{ name: 'y', type: 'number', links: [2] }] }],
        links: [{ id: 1, origin_id: -10, origin_slot: 0, target_id: 5, target_slot: 0, type: 'number' },
            { id: 2, origin_id: 5, origin_slot: 0, target_id: -20, target_slot: 0, type: 'number' }],
    };
}

describe('registerSearchProvider', () => {
    test('the built-in providers are listed; bad specs are refused; the disposer removes one', () => {
        expect(ns().listSearchProviders().map((p) => p.id)).toEqual(expect.arrayContaining(['presets', 'subgraphs']));
        expect(() => ns().registerSearchProvider({ id: 'a:b', items: () => [], create: () => null })).toThrow(TypeError);
        expect(() => ns().registerSearchProvider({ id: 'x', items: () => [] })).toThrow(/create or insert/);
        const dispose = ns().registerSearchProvider({ id: 'sp-tmp', items: () => [], create: () => null });
        expect(ns().listSearchProviders().map((p) => p.id)).toContain('sp-tmp');
        dispose();
        expect(ns().listSearchProviders().map((p) => p.id)).not.toContain('sp-tmp');
    });

    test('items rank with node types and carry kind, id, provider and item; off unless asked', () => {
        const dispose = ns().registerSearchProvider({
            id: 'templates', kind: 'template',
            items: () => [{ id: 'double', title: 'Scale Double', type: 'sp/scale', keywords: ['twice'] }, { id: 'ghost', title: 'Scale Ghost', type: 'sp/not-registered' }],
            create: () => LiteGraph.createNode('sp/scale'),
        });
        try {
            const results = find('scale double');
            expect(results[0]).toEqual(expect.objectContaining({ kind: 'template', id: 'templates:double', type: 'sp/scale', provider: 'templates' }));
            expect(results[0].item.title).toBe('Scale Double');
            expect(results[0].def.tags).toContain('template');
            expect(find('twice')[0].id).toBe('templates:double');                         // keywords are searched
            expect(find('ghost')).toEqual([]);                                             // its node type is not registered
            expect(ns().search('scale double', { types: spTypes() }).every((r) => r.kind === 'node')).toBe(true);
            expect(find('scale double', { providers: ['presets'] }).some((r) => r.provider === 'templates')).toBe(false);
            // node results say what they are too
            expect(find('number source')[0]).toEqual(expect.objectContaining({ kind: 'node', id: 'sp/num', type: 'sp/num' }));
        } finally {
            dispose();
        }
    });

    test('an item inherits its node type\'s slots: a connection context finds it with the slot to connect', () => {
        const dispose = ns().registerSearchProvider({ id: 'templates', items: () => [{ id: 'double', title: 'Scale Double', type: 'sp/scale' }], create: () => LiteGraph.createNode('sp/scale') });
        try {
            const hit = find('double', { context: { from: 'output', type: 'number' } })[0];
            expect(hit.id).toBe('templates:double');
            expect(hit.slot).toEqual(expect.objectContaining({ index: 0, name: 'x', grade: 3 }));
            expect(find('double', { context: { from: 'output', type: 'string' } })).toEqual([]);
        } finally {
            dispose();
        }
    });

    test('a provider that throws is skipped; usage is recorded under the item key and ranks it', () => {
        const broken = ns().registerSearchProvider({ id: 'broken', items: () => { throw new Error('offline'); }, create: () => null });
        const dispose = ns().registerSearchProvider({
            id: 'templates',
            items: () => [{ id: 'a', title: 'Scale A', type: 'sp/scale' }, { id: 'b', title: 'Scale B', type: 'sp/scale' }],
            create: (item) => { const node = LiteGraph.createNode('sp/scale'); node.title = item.title; return node; },
        });
        try {
            expect(find('scale').map((r) => r.id)).toEqual(['sp/scale', 'templates:a', 'templates:b']);
            const graph = new LGraph();
            const node = ns().insertItem('templates:b', { graph, pos: [50, 60] });
            expect(node.graph).toBe(graph);
            expect(Array.from(node.pos)).toEqual([50, 60]);
            expect(node.title).toBe('Scale B');
            expect(ns().usage.recent()[0]).toBe('templates:b');
            expect(find('scale b')[0].id).toBe('templates:b');
            expect(find('scale').map((r) => r.id).indexOf('templates:b')).toBeLessThan(find('scale').map((r) => r.id).indexOf('templates:a'));
            expect(ns().insertItem('templates:nothing', { graph })).toBeNull();
        } finally {
            dispose();
            broken();
        }
    });
});

describe('presets provider (registerSearchboxExtra)', () => {
    test('an extra is ranked by its description, keeps its node type\'s slots, and inserts configured', () => {
        LiteGraph.registerSearchboxExtra('sp/scale', 'SP Tenfold', { properties: { k: 10 }, title: 'x10' });
        const hit = find('tenfold')[0];
        expect(hit).toEqual(expect.objectContaining({ kind: 'preset', id: 'presets:sp tenfold', type: 'sp/scale' }));
        expect(hit.def.title).toBe('SP Tenfold');
        expect(hit.def.description).toBe('multiplies by a factor');                   // the node type's
        expect(find('tenfold', { context: { from: 'output', type: 'number' } })[0].slot.name).toBe('x');
        // slots the extra replaces are its slots
        LiteGraph.registerSearchboxExtra('sp/scale', 'SP Text Scale', { inputs: [['s', 'string']] });
        expect(find('text scale', { context: { from: 'output', type: 'string' } })[0].id).toBe('presets:sp text scale');
        const graph = new LGraph();
        const node = ns().insertItem(hit, { graph });
        expect(node.type).toBe('sp/scale');
        expect(node.properties.k).toBe(10);
        expect(node.title).toBe('x10');
        expect(ns().usage.recent()[0]).toBe('presets:sp tenfold');
    });

    test('the extras are read live (a host may replace LiteGraph.searchbox_extras)', () => {
        LiteGraph.registerSearchboxExtra('sp/scale', 'SP Live', {});
        expect(find('sp live')[0]?.id).toBe('presets:sp live');
        delete LiteGraph.searchbox_extras['sp live'];
        expect(find('sp live').some((r) => r.kind === 'preset')).toBe(false);
    });

    test('applyPresetData applies properties, slots, title and json', () => {
        const node = NodeSearch.applyPresetData(LiteGraph.createNode('sp/scale'), { properties: { k: 3 }, inputs: [['a', 'string'], ['b', 'string']], outputs: [['o', 'boolean']], title: 'T' });
        expect(node.properties.k).toBe(3);
        expect(node.inputs.map((s) => [s.name, s.type])).toEqual([['a', 'string'], ['b', 'string']]);
        expect(node.outputs.map((s) => s.type)).toEqual(['boolean']);
        expect(node.title).toBe('T');
    });
});

describe('subgraphs provider', () => {
    test('the document\'s definitions are found by name and slots, and insert as linked instances', () => {
        const graph = new LGraph();
        const first = graph.insertDefinition(times(3), { pos: [0, 0] });
        const id = first.properties.subgraph_id;
        const hit = find('triple', { graph })[0];
        expect(hit).toEqual(expect.objectContaining({ kind: 'subgraph', id: `subgraphs:${id}`, type: 'graph/subgraph' }));
        expect(hit.def.title).toBe('Triple It');
        expect(find('triple', { graph, context: { from: 'output', type: 'number' } })[0].slot).toEqual(expect.objectContaining({ index: 0, name: 'x' }));
        expect(find('triple', { graph, context: { from: 'output', type: 'string' } })).toEqual([]);
        expect(find('triple')).toEqual([]);                                           // no graph, no document
        const node = ns().insertItem(hit, { graph, pos: [300, 40] });
        expect(node.type).toBe('graph/subgraph');
        expect(node.properties.subgraph_id).toBe(id);                                 // linked: shares the definition
        expect(Array.from(node.pos)).toEqual([300, 40]);
        expect(graph.rootGraph.subgraphs.size).toBe(1);
        expect(ns().usage.recent()[0]).toBe(`subgraphs:${id}`);
    });

    test('a definition is not offered inside itself', () => {
        const graph = new LGraph();
        const outer = graph.insertDefinition(times(3), { pos: [0, 0] });
        const id = outer.properties.subgraph_id;
        expect(find('triple', { graph: outer.subgraph })).toEqual([]);
        expect(find('triple', { graph }).length).toBe(1);
    });

    test('component definitions are node types already and are left out', () => {
        const definition = times(4, 'sp-comp-0000-4000-8000-000000000002', 'Quad Comp');
        LiteGraph.registerSubgraphType('sp/quad', definition, { revision: 1 });
        try {
            const graph = new LGraph();
            const node = LiteGraph.createNode('sp/quad');
            graph.add(node);
            const results = find('quad comp', { graph, types: ['sp/quad'] });
            expect(results.map((r) => r.kind)).toEqual(['node']);
        } finally {
            LiteGraph.unregisterNodeType('sp/quad');
            LiteGraph.subgraph_components.delete('sp/quad');
        }
    });
});
