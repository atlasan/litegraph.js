import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';
import '../src/subgraph.js';

const { PARENTS, GRAPH } = { PARENTS: 3, GRAPH: 1 };
beforeAll(async () => { LiteGraph.initialize(); await LiteGraph.LibraryManager.ready; });
beforeEach(() => { for (const level of ['log', 'info', 'debug', 'warn']) jest.spyOn(console, level).mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); LiteGraph.actionHistory_enabled = false; for (const key of Object.keys(LiteGraph.Globals)) delete LiteGraph.Globals[key]; });

const add = (graph, varname, container = 0) => {
    const node = LiteGraph.createNode('basic/variable');
    graph.add(node);
    node.setProperty('varname', varname);
    node.setProperty('container', container);
    return node;
};
const sub = (graph) => { const node = LiteGraph.createNode('graph/subgraph'); graph.add(node); return node.subgraph; };
const source = (graph, node, value) => {
    const data = LiteGraph.createNode('basic/data');
    graph.add(data);
    data.connect(0, node, 0);
    data.setOutputData(0, value);
};
const read = (node) => { node.onExecute(); return node.getOutputData(0); };
const type = LiteGraph.registered_node_types;

describe('scope: the graph and its parents', () => {
    test('a subgraph uses the variable of the nearest graph that shares it, in any order', () => {
        const root = new LGraph(), a = sub(root), b = sub(root), deep = sub(a);
        const top = add(root, 'score', PARENTS), inA = add(a, 'score', PARENTS), inDeep = add(deep, 'score', PARENTS), inB = add(b, 'score', PARENTS);
        source(deep, inDeep, 7); // the innermost writes first
        expect([read(inDeep), read(inA), read(top), read(inB)]).toEqual([7, 7, 7, 7]);
        expect([root.vars, a.vars, deep.vars]).toEqual([{ score: 7 }, {}, {}]);
    });

    test('without one outside, instances keep their own', () => {
        const root = new LGraph(), a = sub(root), b = sub(root);
        const inA = add(a, 'n', PARENTS), inB = add(b, 'n', PARENTS);
        source(a, inA, 1);
        expect([read(inA), read(inB)]).toEqual([1, undefined]);
    });

    test('a private variable around it, or a value set by the host, is found', () => {
        const root = new LGraph(), a = sub(root), deep = sub(a);
        add(root, 'n', PARENTS);
        source(a, add(a, 'n', GRAPH), 3);
        read(a.findNodesByType('basic/variable')[0]);
        expect(read(add(deep, 'n', PARENTS))).toBe(3);
        root.vars.host = 9;
        expect(read(add(deep, 'host', PARENTS))).toBe(9);
    });
});

test('names in use follow adds, renames, removals and the scope', () => {
    const graph = new LGraph(), Variable = type['basic/variable'];
    const a = add(graph, 'a'), b = add(graph, 'b'), local = add(graph, 'local', GRAPH);
    LiteGraph.Globals.host = 1;
    expect(Variable.namesFor(a)).toEqual(['a', 'b', 'host']);
    expect(Variable.namesFor(local)).toEqual(['local']);
    b.setProperty('varname', 'c');
    graph.remove(a);
    expect(Variable.namesFor(b)).toEqual(['c', 'host']);
});

test('rename everywhere reaches subgraphs, moves the value, leaves other scopes, and is one undo step', () => {
    const graph = new LGraph();
    LiteGraph.actionHistory_enabled = true;
    const inner = sub(graph), one = add(graph, 'score'), two = add(inner, 'score'), other = add(graph, 'score', GRAPH);
    graph.onGraphChanged({ action: 'setup' });
    LiteGraph.Globals.score = 5;
    expect(one.renameEverywhere('points')).toBe(2);
    expect([one, two, other].map((node) => node.getTitle())).toEqual(['points', 'points', 'score']);
    expect(LiteGraph.Globals).toEqual({ points: 5 });
    graph.actionHistoryBack();
    const names = [...graph.findNodesByType('basic/variable'), ...graph.findNodesByType('graph/subgraph')[0].subgraph.findNodesByType('basic/variable')].map((node) => node.properties.varname);
    expect(names).toEqual(['score', 'score', 'score']);
});

test('the title is the name: renaming the node switches it, and it takes the type of the variable', () => {
    const graph = new LGraph();
    const score = add(graph, 'score'), node = add(graph, 'other');
    score.setProperty('type', 'number');
    node.setEditableTitle('score');
    expect([node.properties.varname, node.properties.type, node.inputs[0].type, node.outputs[0].type]).toEqual(['score', 'number', 'number', 'number']);
    expect(node.getAutoInputWidget(node.inputs[0]) ?? null).toBeNull(); // no editor that would do nothing
    node.setProperty('type', 'string'); // the type belongs to the variable
    expect(score.outputs[0].type).toBe('string');
    node.setProperty('type', 'nonsense');
    expect(node.properties.type).toBe('string');
    node.setEditableTitle('  ');
    expect(node.getTitle()).toBe('score');
    const saved = new LGraph(JSON.parse(JSON.stringify(graph.serialize())));
    expect(saved.findNodesByType('basic/variable').map((entry) => entry.outputs[0].type)).toEqual(['string', 'string']);
});

test('a saved node without type or container loads as before, whatever the setting for new ones', () => {
    LiteGraph.settings.set('LiteGraph.Node.VariableScope', 'graph and its parents');
    try {
        expect(LiteGraph.createNode('basic/variable').properties.container).toBe(PARENTS);
        const graph = new LGraph({ nodes: [{ id: 1, type: 'basic/variable', pos: [0, 0], size: [60, 30], properties: { varname: 'x' } }], links: [] });
        expect(graph._nodes[0].getContainer()).toBe(LiteGraph.Globals);
        expect(graph.serialize().nodes[0].properties).not.toHaveProperty('type');
    } finally { LiteGraph.settings.reset('LiteGraph.Node.VariableScope'); }
});

test('search finds Get and Set, which make connected-ready nodes', () => {
    const graph = new LGraph();
    add(graph, 'highscore').setProperty('type', 'number');
    const found = () => LiteGraph.nodeSearch.search('highscore', { providers: true, graph }).filter((entry) => entry.kind === 'variable');
    const results = found();
    expect(results.map((entry) => entry.def?.title ?? entry.title).sort()).toEqual(['Get highscore', 'Set highscore']);
    const get = LiteGraph.nodeSearch.insertItem(results.find((entry) => entry.id.includes('get:')), { graph, pos: [5, 5] });
    expect([get.inputs.length, get.outputs[0].type, get.properties.varname]).toEqual([0, 'number', 'highscore']);
    const again = new LGraph(JSON.parse(JSON.stringify(graph.serialize())))._nodes[1];
    expect(again.inputs ?? []).toHaveLength(0);
    LiteGraph.Globals.highscore = 4;
    expect(read(again)).toBe(4);
    LiteGraph.settings.set('LiteGraph.Search.Variables', false);
    try { expect(found()).toEqual([]); } finally { LiteGraph.settings.reset('LiteGraph.Search.Variables'); }
});
