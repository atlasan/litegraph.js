import { jest } from '@jest/globals';
import fs from 'node:fs';
import { LGraph } from '../src/lgraph.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/math.js';

beforeAll(async () => {
    LiteGraph.initialize();
    new Function(fs.readFileSync(new URL('../vendor/gl-matrix-min.js', import.meta.url), 'utf8')).call(globalThis);
    await import('../src/nodes/math3d.js');
});
afterEach(() => jest.restoreAllMocks());

const make = type => LiteGraph.createNode('math3d/' + type);
const read = (node, values) => jest.spyOn(node, 'getInputData').mockImplementation(slot => values[slot]);
const close = (actual, expected) => {
    expect(actual).toHaveLength(expected.length);
    Array.from(actual).forEach((value, i) => expect(value).toBeCloseTo(expected[i], 5));
};

test('plain gl-matrix converts Euler degrees and preserves the saved yaw/pitch/roll permutation', () => {
    const node = make('euler_to_quat');
    const input = read(node, [[90, 0, 0]]);
    const half = Math.SQRT1_2;
    node.onExecute();
    close(node.getOutputData(0), [half, 0, 0, half]);

    node.setProperty('use_yaw_pitch_roll', true);
    node.onExecute();
    close(node.getOutputData(0), [0, half, 0, half]);
    expect(input).toHaveBeenCalledWith(0);
});

test.each([[true, 90], [false, Math.PI / 2]])('mat4 composes translation, Euler rotation and scale (degrees=%s)', (degrees, angle) => {
    const node = make('mat4');
    node.setProperty('R_in_degrees', degrees);
    read(node, [[3, 4, 5], new Float32Array([0, 0, angle, 99]), [2, 1, 1]]);
    node.onExecute();
    const transformed = vec3.transformMat4(vec3.create(), [1, 0, 0], node.getOutputData(0));
    close(transformed, [3, 6, 5]);
});

test('Normalize resets a reused buffer to zero when the input has zero length', () => {
    const node = make('vec3-normalize');
    const input = read(node, [[3, 4, 0]]);
    node.onExecute();
    const result = node.getOutputData(0);
    close(result, [0.6, 0.8, 0]);
    input.mockReturnValue([0, 0, 0]);
    node.onExecute();
    expect(node.getOutputData(0)).toBe(result);
    expect(Array.from(result)).toEqual([0, 0, 0]);
});

test('Rotate Vec3 passes a vector through if the quaternion becomes unavailable', () => {
    const node = make('rotate_vec3');
    const original = [1, 0, 0];
    const values = [original, [0, 0, Math.SQRT1_2, Math.SQRT1_2]];
    read(node, values);
    node.onExecute();
    close(node.getOutputData(0), [0, 1, 0]);
    values[1] = undefined;
    node.onExecute();
    expect(node.getOutputData(0)).toBe(original);
});

test('Remap Range uses the last raw sample and clamps descending source bounds', () => {
    const node = make('remap_range');
    node.setProperty('range_min', [10, 0, 5]);
    node.setProperty('range_max', [0, 10, 5]);
    node.setProperty('target_min', [0, 0, 10]);
    node.setProperty('target_max', [100, 100, 20]);
    const input = read(node, [[8, 12, 9, 99]]);
    node.onExecute();
    close(node.getOutputData(0), [20, 100, 15]);
    close(node.getOutputData(1), [8, 10, 5]);
    input.mockReturnValue(undefined);
    for (let i = 0; i < 2; i++) node.onExecute();
    close(node.getOutputData(0), [20, 100, 15]);
    close(node.getOutputData(1), [8, 10, 5]);
    node.setProperty('clamp', false);
    node.onExecute();
    close(node.getOutputData(0), [20, 120, 15]);
});

test.each([
    ['xy-to-vec2', 'vec2-to-xy', ['x', 'y']],
    ['xyz-to-vec3', 'vec3-to-xyz', ['x', 'y', 'z']],
    ['xyzw-to-vec4', 'vec4-to-xyzw', ['x', 'y', 'z', 'w']],
])('vector helpers preserve saved wiring and clear components on input loss (%s)', (join, split, names) => {
    const graph = new LGraph();
    const source = graph.add(make(join));
    const target = graph.add(make(split));
    names.forEach((name, i) => source.setProperty(name, i + 1));
    expect(source.connect(0, target, 0)).toBeTruthy();
    const copy = new LGraph();
    copy.configure(JSON.parse(JSON.stringify(graph.serialize())));
    const wired = copy.getNodeById(target.id);
    copy.getNodeById(source.id).onExecute();
    wired.onExecute();
    expect(wired.outputs.map(port => port.name)).toEqual(names);
    expect(names.map((_, i) => wired.getOutputData(i))).toEqual(names.map((_, i) => i + 1));
    copy.getNodeById(source.id).setOutputData(0, undefined);
    wired.onExecute();
    expect(names.map((_, i) => wired.getOutputData(i))).toEqual(names.map(() => undefined));
    wired.disconnectInput(0);
    wired.onExecute();
    expect(names.map((_, i) => wired.getOutputData(i))).toEqual(names.map(() => null));
});

test('LiteGL retains its radians-vector convention for Euler-to-quaternion and matrices', async () => {
    const previousWindow = globalThis.window;
    const previousEuler = { fromEuler: quat.fromEuler, toEuler: quat.toEuler };
    globalThis.window ??= globalThis;
    try {
        await import('../vendor/litegl.js');
        expect(quat.fromEuler).toHaveLength(2);
        const euler = make('euler_to_quat');
        read(euler, [[60, 15, 20]]);
        const radians = [60, 15, 20].map(angle => angle * Math.PI / 180);
        const expected = quat.fromEuler(quat.create(), radians);
        euler.onExecute();
        close(euler.getOutputData(0), expected);

        const matrix = make('mat4');
        read(matrix, [[0, 0, 0], [60, 15, 20], [1, 1, 1]]);
        matrix.onExecute();
        close(matrix.getOutputData(0), mat4.fromQuat(mat4.create(), expected));
    } finally {
        if (previousWindow === undefined) delete globalThis.window;
        else globalThis.window = previousWindow;
        quat.fromEuler = previousEuler.fromEuler;
        if (previousEuler.toEuler === undefined) delete quat.toEuler;
        else quat.toEuler = previousEuler.toEuler;
    }
});
