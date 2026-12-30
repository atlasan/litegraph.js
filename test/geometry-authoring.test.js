import { jest } from '@jest/globals';
import fs from 'node:fs';
import { LGraph } from '../src/lgraph.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/base.js';

beforeAll(async () => {
    LiteGraph.initialize();
    new Function(fs.readFileSync(new URL('../vendor/gl-matrix-min.js', import.meta.url), 'utf8')).call(globalThis);
    // Registration only. The mesh adapter test supplies CPU-side LiteGL buffer shapes.
    globalThis.GL = { Mesh: class Mesh {} };
    await import('../src/nodes/geometry.js');
});
afterAll(() => { delete globalThis.GL; });
afterEach(() => jest.restoreAllMocks());

const make = type => LiteGraph.createNode('geometry/' + type);
const read = (node, values) => jest.spyOn(node, 'getInputData').mockImplementation(slot => values[slot]);

function connected(type) {
    const graph = new LGraph();
    const node = graph.add(make(type));
    const sink = graph.add(LiteGraph.createNode('basic/watch'));
    expect(node.connect(0, sink, 0)).toBeTruthy();
    return node;
}

test('regular point grids publish one finite normal per vertex', () => {
    const node = make('points3D');
    node.setProperty('num_points', 10);
    node.setProperty('regular', true);
    for (const mode of [node.constructor.SPHERE, node.constructor.RECTANGLE]) {
        node.setProperty('mode', mode);
        node.onExecute();
        const geometry = node.getOutputData(0);
        expect(geometry.vertices).toHaveLength(27);
        expect(geometry.normals).toHaveLength(27);
        expect(geometry.normals.every(Number.isFinite)).toBe(true);
    }
});

test('instance translation works with plain gl-matrix and fresh unversioned inputs', () => {
    const node = connected('points_to_instances');
    const data = [{ vertices: [1, 2, 3] }];
    read(node, data);
    node.onExecute();
    const matrices = node.getOutputData(0);
    expect(Array.from(matrices[0].slice(12, 15))).toEqual([1, 2, 3]);
    data[0] = { vertices: [4, 5, 6] };
    node.onExecute();
    expect(node.getOutputData(0)).toBe(matrices);
    expect(Array.from(matrices[0].slice(12, 15))).toEqual([4, 5, 6]);
});

test('Transform preserves topology, clears stale attributes and handles singular normal matrices', () => {
    const node = connected('transform');
    const vertices = new Float32Array([1, 2, 3]);
    const indices = new Uint16Array([0]);
    const coords = new Float32Array([0.25, 0.75]);
    const data = [{ type: 'points', vertices, normals: new Float32Array([1, 0, 0]), indices, coords },
        mat4.fromTranslation(mat4.create(), [4, 0, 0])];
    read(node, data);
    node.onExecute();
    const transformed = node.getOutputData(0);
    expect(Array.from(transformed.vertices)).toEqual([5, 2, 3]);
    expect(Array.from(transformed.normals)).toEqual([1, 0, 0]);
    expect(transformed.indices).toBe(indices);
    expect(transformed.coords).toBe(coords);
    expect(Array.from(vertices)).toEqual([1, 2, 3]);

    data[0] = { type: 'points', vertices: [2, 3, 4], normals: [1, 0, 0] };
    data[1] = mat4.fromScaling(mat4.create(), [0, 2, 2]);
    node.onExecute();
    expect(Array.from(transformed.vertices)).toEqual([0, 6, 8]);
    expect(transformed).not.toHaveProperty('coords');
    expect(transformed).not.toHaveProperty('indices');
    expect(transformed).not.toHaveProperty('normals');

    data[0] = [];
    node.onExecute();
    expect(node.getOutputData(0)).toEqual([]);
    expect(node.outputs[0].type).toBe('[mat4]');
});

test('Extrude refreshes on source revisions and clears unsupported input', () => {
    const node = connected('extrude');
    const polygon = { type: 'line_loop', vertices: [0, 0, 0, 1, 0, 0, 0, 0, 1], _version: 0 };
    const data = [polygon];
    read(node, data);
    node.onExecute();
    const first = node.getOutputData(0);
    expect(first.vertices).toHaveLength(54);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(first);
    polygon.vertices[0] = 2;
    polygon._version++;
    node.onExecute();
    const second = node.getOutputData(0);
    expect(second.vertices[0]).toBe(2);
    expect(second._version).toBe(first._version + 1);
    expect(second.version).toBe(second._version);
    data[0] = { ...polygon, type: 'triangles' };
    node.onExecute();
    expect(node.getOutputData(0)).toBeNull();
});

test('Geometry Eval respects script permission and invalidates the previously compiled body', () => {
    const node = make('eval');
    const geometry = { vertices: new Float32Array([1, 2, 3]), _version: 0 };
    read(node, [geometry]);
    const permission = LiteGraph.allow_scripts;
    try {
        LiteGraph.allow_scripts = false;
        node.configure({ properties: { code: 'V[0] += 3;' } });
        node.onExecute();
        expect(node.func).toBeNull();
        expect(node.getOutputData(0)).toBe(geometry);

        LiteGraph.allow_scripts = true;
        node.onExecute();
        expect(node.getOutputData(0).vertices[0]).toBe(4);
        expect(geometry.vertices[0]).toBe(1);
        const previousVersion = node.getOutputData(0)._version;
        node.setProperty('code', 'V[0] += 4;');
        node.onExecute();
        expect(node.getOutputData(0).vertices[0]).toBe(5);
        expect(node.getOutputData(0)._version).toBeGreaterThan(previousVersion);
        node.setProperty('code', '');
        node.onExecute();
        expect(node.getOutputData(0)).toBe(geometry);

        node.setProperty('code', 'V[0] += 5;');
        expect(node.func).not.toBeNull();
        LiteGraph.allow_scripts = false;
        node.onExecute();
        expect(node.func).toBeNull();
        expect(node.getOutputData(0)).toBe(geometry);
    } finally { LiteGraph.allow_scripts = permission; }
});

test('Connect Points honors its per-source limit even on an unversioned replacement', () => {
    const node = make('connectPoints');
    node.setProperty('min_dist', 0);
    node.setProperty('max_dist', 10);
    node.setProperty('max_connections', 1);
    const data = [{ vertices: [0, 0, 0, 1, 0, 0, 2, 0, 0] }];
    read(node, data);
    node.onExecute();
    expect(Array.from(node.getOutputData(0).indices)).toEqual([0, 1, 1, 2]);
    data[0] = { vertices: [0, 0, 0, 20, 0, 0] };
    node.onExecute();
    expect(node.getOutputData(0)).toBeNull();
});

test('Mesh to Geometry leaves behind the previous mesh’s optional buffers', () => {
    const node = make('toGeometry');
    const vertices = { data: new Float32Array([1, 0, 0]) };
    const data = [{ vertexBuffers: { vertices, normals: { data: new Float32Array([0, 1, 0]) } },
        indexBuffers: { triangles: { data: new Uint16Array([0]) } } }];
    read(node, data);
    node.onExecute();
    expect(node.getOutputData(0).normals).toHaveLength(3);
    expect(node.getOutputData(0).indices).toHaveLength(1);
    data[0] = { vertexBuffers: { vertices }, indexBuffers: {} };
    node.onExecute();
    expect(node.getOutputData(0).vertices).toBe(vertices.data);
    expect(node.getOutputData(0)).not.toHaveProperty('normals');
    expect(node.getOutputData(0)).not.toHaveProperty('indices');
});

test('a saved Polygon-to-Extrude workflow reopens with its side walls and cap settings', () => {
    const graph = new LGraph();
    const polygon = graph.add(make('polygon'));
    const extrude = graph.add(make('extrude'));
    const watch = graph.add(LiteGraph.createNode('basic/watch'));
    polygon.setProperty('sides', 4);
    extrude.setProperty('offset', [0, 3, 0]);
    extrude.setProperty('top_cap', false);
    polygon.connect(0, extrude, 0);
    extrude.connect(0, watch, 0);

    const copy = new LGraph();
    copy.configure(JSON.parse(JSON.stringify(graph.serialize())));
    copy.runStep();
    const reopened = copy.getNodeById(extrude.id);
    expect(reopened.properties).toEqual({ offset: [0, 3, 0], top_cap: false, bottom_cap: true });
    const output = copy.getNodeById(watch.id).getInputData(0);
    expect(output.type).toBe('triangles');
    expect(output.vertices).toHaveLength(4 * 6 * 3);
    expect(output.vertices[7]).toBe(3);
});
