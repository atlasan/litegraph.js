import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';
import '../src/nodes/threejs.js';

beforeAll(() => LiteGraph.initialize());

test('Three.js transform interpolation preserves the lowercase local factor on its historical T socket', () => {
    const manager = LiteGraph.LibraryManager;
    class Vector3 {
        lerpVectors(a, b, factor) { this.x = a.x + (b.x - a.x) * factor; }
    }
    class Quaternion {
        copy(other) { this.w = other.w; }
        slerp(other, factor) { this.w += (other.w - this.w) * factor; }
    }
    LiteGraph.LibraryManager = { getLibraryState: () => 'loaded', threejs: { Vector3, Quaternion } };
    try {
        const graph = new LGraph();
        const node = graph.add(LiteGraph.createNode('threejs/LerpTransform'));
        for (const [index, x] of [1, 9].entries()) {
            const source = graph.add(LiteGraph.createNode('basic/const'));
            source.outputs[0].type = 'object';
            source.connect(0, node, index);
            source.setOutputData(0, { position: { x }, scale: { x }, quaternion: { w: x } });
        }
        node.setProperty('t', 0.25);
        node.onExecute();
        expect(node.getOutputData(0).position.x).toBe(3);
        const factor = graph.add(LiteGraph.createNode('basic/const'));
        factor.connect(0, node, 2);
        factor.setOutputData(0, undefined);
        node.onExecute();
        expect(node.getOutputData(0)).toBeUndefined();
        factor.setOutputData(0, 1);
        node.onExecute();
        expect(node.getOutputData(0).scale.x).toBe(9);
        node.disconnectInput(2);
        node.onExecute();
        expect(node.getOutputData(0).rotation.w).toBe(3);
    } finally {
        LiteGraph.LibraryManager = manager;
    }
});
