import { jest } from '@jest/globals';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/base.js';
import '../src/nodes/watch.js';

beforeAll(() => LiteGraph.initialize());

function createTree(value, size = [360, 240]) {
    const node = LiteGraph.createNode('basic/watch');
    jest.spyOn(node, 'getInputData').mockReturnValue(value);
    node.size = size;
    node.setProperty('display', 'tree');
    return node;
}

function drawing() {
    const calls = [];
    const ctx = {
        save: jest.fn(), restore: jest.fn(),
        fillText: (text, x, y) => calls.push({ text, x, y }),
        measureText: text => ({ width: text.length * 8 }),
    };
    return { ctx, calls, labels: () => calls.map(({ text }) => text) };
}

function select(node, path, loadMore = false) {
    const region = node._treeViewer.clickRegions.find(hit => hit.path === path && hit.loadMore === loadMore);
    expect(region).toBeDefined();
    return node.onMouseDown({}, [region.x + 1, region.y + 1]);
}

test('tree toggles use distinct paths and request a redraw without repainting during the click', () => {
    const node = createTree({ 'a-b': { direct: true }, a: { b: { nested: true } } });
    const redraw = jest.spyOn(node, 'setDirtyCanvas');
    const { ctx, calls, labels } = drawing();
    node.onDrawBackground(ctx);
    const count = calls.length;
    expect(select(node, '/a-b')).toBe(true);
    expect(calls).toHaveLength(count);
    expect(redraw).toHaveBeenLastCalledWith(true);
    node.onDrawBackground(ctx);
    expect(select(node, '/a')).toBe(true);
    calls.length = 0;
    node.onDrawBackground(ctx);
    expect(labels()).toContain('"direct":');
    expect(labels()).toContain('"b":');
    expect(labels()).not.toContain('"nested":');
    expect(select(node, '/a/b')).toBe(true);
    node.onDrawBackground(ctx);
    expect(labels()).toContain('"nested":');
    expect(ctx.restore).toHaveBeenCalledTimes(ctx.save.mock.calls.length);
    expect(node.onMouseDown({}, [250, 5])).toBeUndefined();
    node.flags.collapsed = true;
    expect(node.onMouseDown({}, [16, 27])).toBeUndefined();
});

test('load more registers only a visible hit region and retains the saved node size', () => {
    const node = createTree(Array.from({ length: 10 }, (_, n) => n), [280, 145]);
    const { ctx, calls, labels } = drawing();
    node.onDrawBackground(ctx);
    expect(labels()).not.toContain('... Load More');
    expect(node._treeViewer.clickRegions).toHaveLength(0);
    expect(node.onMouseDown({}, [31, 147])).toBeUndefined();

    node.size = [280, 280];
    node.onDrawBackground(ctx);
    expect(labels()).toContain('... Load More');
    expect(select(node, '', true)).toBe(true);
    calls.length = 0;
    node.onDrawBackground(ctx);
    expect(labels()).toContain('"9":');
    expect(labels()).not.toContain('... Load More');
    expect(Array.from(node.size)).toEqual([280, 280]);
    expect(node.serialize().properties).toEqual({ display: 'tree', clip_area: true });
});

test('tree samples own data without invoking array Proxy reads or object getters', () => {
    const get = jest.fn(() => { throw new Error('ordinary reads forbidden'); });
    const accessor = jest.fn(() => 'hidden');
    const values = [5, undefined];
    Object.defineProperty(values, '2', { enumerable: true, get: accessor });
    const node = createTree(new Proxy(values, { get }));
    const { ctx, labels } = drawing();
    node.onExecute();
    node.onDrawBackground(ctx);
    expect(get).not.toHaveBeenCalled();
    expect(accessor).not.toHaveBeenCalled();
    expect(labels()).toContain('5');
    expect(labels()).toContain('undefined');
    expect(labels()).toContain('"[Accessor]"');
});

test('tree refreshes a stopped input or display change without executing the source', () => {
    const graph = new LGraph();
    const source = graph.add(new LGraphNode());
    source.addOutput('data', 0);
    source.onExecute = jest.fn();
    const node = graph.add(LiteGraph.createNode('basic/watch'));
    node.setProperty('display', 'tree');
    source.connect(0, node, 0);
    expect(source.onExecute).not.toHaveBeenCalled();
    source.setOutputData(0, { latest: true });
    node.setProperty('display', 'text');
    node.setProperty('display', 'tree');
    const { ctx, calls, labels } = drawing();
    node.onDrawBackground(ctx);
    expect(labels()).toContain('"latest":');
    node.disconnectInput(0);
    calls.length = 0;
    node.onDrawBackground(ctx);
    expect(labels()).toContain('null');
    expect(labels()).not.toContain('"latest":');
    expect(source.onExecute).not.toHaveBeenCalled();
});
