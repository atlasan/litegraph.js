import fs from 'node:fs';
import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
beforeAll(async () => {
    new Function(fs.readFileSync(new URL('../vendor/gl-matrix-min.js', import.meta.url), 'utf8')).call(globalThis);
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis });
    try { await import('../src/nodes/glshaders.js'); }
    finally {
        if (descriptor) Object.defineProperty(globalThis, 'window', descriptor);
        else delete globalThis.window;
    }
    LiteGraph.initialize();
});

function ownedShader(graph) {
    const shader = graph.add(LiteGraph.createNode('texture/shaderGraph'));
    const program = { delete: jest.fn() };
    const context = { isTexture: () => true, deleteTexture: jest.fn() };
    const target = { gl: context, handler: {} };
    shader._context._shader = program;
    shader._texture = target;
    return { shader, program, context, target };
}

test('removing a disabled nested container releases GPU resources without deleting saved interfaces', async () => {
    const graph = new LGraph();
    const outer = graph.add(LiteGraph.createNode('graph/subgraph'));
    const inner = outer.subgraph.add(LiteGraph.createNode('graph/subgraph'));
    const input = outer.subgraph.add(LiteGraph.createNode('graph/input'));
    input.setProperty('name', 'gain');
    const { shader, program, context, target } = ownedShader(inner.subgraph);
    shader.addInput('gain', 'number');
    const saved = JSON.parse(JSON.stringify(outer.subgraph.serialize()));
    outer.enabled = inner.enabled = false;
    await graph.removeAsync(outer);
    expect(program.delete).toHaveBeenCalledTimes(1);
    expect(context.deleteTexture).toHaveBeenCalledTimes(1);
    expect(target.handler).toBeNull();
    expect(outer.subgraph.inputs.gain).toBeDefined();
    expect(outer.subgraph.serialize().nodes.map(({ id, type, inputs, outputs }) => ({ id, type, inputs, outputs }))).toEqual(
        saved.nodes.map(({ id, type, inputs, outputs }) => ({ id, type, inputs, outputs })),
    );
    graph.add(outer);
    expect(outer.findInputSlot('gain')).toBeGreaterThanOrEqual(0);
    await graph.removeAsync(outer);
    expect(program.delete).toHaveBeenCalledTimes(1);
    expect(context.deleteTexture).toHaveBeenCalledTimes(1);
    await graph.clearAsync();
});

test('ordinary Stop retains shader targets while removal releases them', async () => {
    const graph = new LGraph();
    const outer = graph.add(LiteGraph.createNode('graph/subgraph'));
    const { program, context } = ownedShader(outer.subgraph);
    graph.start(0, { manual: true });
    await graph.stopAsync();
    expect(program.delete).not.toHaveBeenCalled();
    expect(context.deleteTexture).not.toHaveBeenCalled();
    await graph.removeAsync(outer);
    expect(program.delete).toHaveBeenCalledTimes(1);
    expect(context.deleteTexture).toHaveBeenCalledTimes(1);
});

test('removing a stopped container awaits pending nested Stop cleanup and preserves its nodes', async () => {
    const graph = new LGraph();
    const outer = graph.add(LiteGraph.createNode('graph/subgraph'));
    const child = outer.subgraph.add(new LGraphNode());
    let release;
    child.onStop = () => new Promise(resolve => { release = resolve; });
    let done = false;
    const removed = graph.removeAsync(outer).then(() => { done = true; });
    await Promise.resolve();
    expect(done).toBe(false);
    expect(outer.subgraph._nodes).toContain(child);
    release(); await removed;
    expect(done).toBe(true);
    expect(outer.subgraph._nodes).toContain(child);
});

test('a synchronous descendant failure does not hide another pending cleanup', async () => {
    const graph = new LGraph();
    const outer = graph.add(LiteGraph.createNode('graph/subgraph'));
    const inner = outer.subgraph.add(LiteGraph.createNode('graph/subgraph'));
    const failed = inner.subgraph.add(new LGraphNode());
    failed._releaseResources = () => { throw new Error('fixture release failed'); };
    const pending = inner.subgraph.add(new LGraphNode());
    let release;
    pending._releaseResources = () => new Promise(resolve => { release = resolve; });
    expect(() => graph.remove(outer)).toThrow('fixture release failed');
    let done = false;
    const idle = graph.whenIdle().then(() => { done = true; });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(done).toBe(false);
    expect(inner.subgraph._nodes).toContain(pending);
    release(); await idle;
    expect(done).toBe(true);
});
