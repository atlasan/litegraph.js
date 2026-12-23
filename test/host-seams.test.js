import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';
import '../src/nodes/math.js';

// Host runtime contract D4 and C6 (agents/plans/2026-12-07-host-runtime-contract.md)
class ShaderOnly { constructor() { this.addOutput('v', 'float'); } }
ShaderOnly.filter = 'shader';

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    LiteGraph.registerNodeType('seam/shader_only', ShaderOnly);
});
beforeEach(() => { for (const level of ['info', 'debug', 'log', 'warn']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => {
    jest.restoreAllMocks();
    LiteGraph.setIdSource(null);
});

describe('palette graph filter (D4)', () => {
    const types = (options) => LiteGraph.palette.list(options).map((def) => def.type);

    test('without a graph the palette lists every type, as before', () => {
        expect(types()).toEqual(expect.arrayContaining(['seam/shader_only', 'math/operation']));
    });

    test('an ordinary graph gets no filtered types; a shader graph gets only its own', () => {
        const plain = new LGraph();
        expect(types({ graph: plain })).toContain('math/operation');
        expect(types({ graph: plain })).not.toContain('seam/shader_only');
        const shader = new LGraph();
        shader.filter = 'shader';
        expect(types({ graph: shader })).toEqual(['seam/shader_only']);
        expect(types({ graph: shader, query: 'operation' })).toEqual([]);
        const grouped = LiteGraph.palette.groups({ graph: shader }).flatMap((group) => group.categories.flatMap((category) => category.items.map((def) => def.type)));
        expect(grouped).toEqual(['seam/shader_only']);
        expect(LiteGraph.palette.acceptsInGraph('seam/shader_only', shader)).toBe(true);
        expect(LiteGraph.palette.acceptsInGraph('never/registered', plain)).toBe(false);
    });
});

describe('id source (C6)', () => {
    const counter = (prefix) => { let next = 0; return () => `${prefix}-${++next}`; };

    test('a seeded source makes new graph and subgraph ids reproducible', () => {
        const build = () => {
            LiteGraph.setIdSource(counter('id'));
            const graph = new LGraph();
            const a = LiteGraph.createNode('math/operation');
            graph.add(a);
            const subgraph = graph.convertToSubgraph([a]);
            const data = graph.serialize();
            LiteGraph.setIdSource(null);
            return { graphId: graph.id, definition: subgraph.properties.subgraph_id, json: JSON.stringify(data) };
        };
        const first = build();
        const second = build();
        expect(first.graphId).toBe('id-1');
        expect(first.definition).toMatch(/^id-\d+$/);
        expect(second).toEqual(first);
    });

    test('setIdSource returns the previous source and rejects non-functions', () => {
        const source = counter('x');
        expect(LiteGraph.setIdSource(source)).toBeNull();
        expect(LiteGraph.uuidv4()).toBe('x-1');
        expect(LiteGraph.setIdSource(null)).toBe(source);
        expect(LiteGraph.uuidv4()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(() => LiteGraph.setIdSource('seed')).toThrow(TypeError);
    });

    test('a source that returns nothing falls back to a random UUID', () => {
        LiteGraph.setIdSource(() => '');
        expect(LiteGraph.uuidv4()).toMatch(/^[0-9a-f-]{36}$/);
    });
});
