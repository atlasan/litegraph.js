// Subgraph boundaries: many instances side by side, and instances inside each other.
const step = (graph) => () => graph.step({ dt: 0.016 });

/** a subgraph node: `in` -> `inner` nodes -> `out` */
function instance(graphs, LiteGraph, graph, inner, nested = 0) {
    const node = graphs.add(graph, 'graph/subgraph', { mode: LiteGraph.ALWAYS });
    const input = graphs.add(node.subgraph, 'graph/input');
    input.setProperty('type', 'number');
    input.setProperty('name', 'in');
    let last = input;
    for (let index = 0; index < inner; index++) {
        const next = graphs.add(node.subgraph, 'bench/add', { mode: LiteGraph.ALWAYS });
        last.connect(0, next, 0);
        last = next;
    }
    if (nested) {
        const child = instance(graphs, LiteGraph, node.subgraph, inner, nested - 1);
        last.connect(0, child, 0);
        last = child;
    }
    const output = graphs.add(node.subgraph, 'graph/output');
    output.setProperty('type', 'number');
    output.setProperty('name', 'out');
    last.connect(0, output, 0);
    node.subgraph.updateExecutionOrder();
    return node;
}
function build({ graphs, LiteGraph }, count, inner, nested) {
    const graph = graphs.empty();
    let last = graphs.add(graph, 'bench/source', { mode: LiteGraph.ALWAYS });
    for (let index = 0; index < count; index++) {
        const node = instance(graphs, LiteGraph, graph, inner, nested);
        last.connect(0, node, 0);
        last = node;
    }
    const sink = graphs.add(graph, 'bench/sink', { mode: LiteGraph.ALWAYS });
    last.connect(0, sink, 0);
    return { graph: graphs.ready(graph), sink };
}

export default [
    {
        id: 'subgraphs/instances', title: 'Step instances of ten nodes each', unit: 'inner node', sizes: [20],
        setup(ctx, size) {
            const { graph, sink } = build(ctx, size, 10, 0);
            return { run: step(graph), ops: size * 10, check: () => sink.sum };
        },
    },
    {
        id: 'subgraphs/nested', title: 'Step instances nested inside each other', unit: 'level', sizes: [8],
        setup(ctx, size) {
            const { graph, sink } = build(ctx, 1, 2, size - 1);
            return { run: step(graph), ops: size, check: () => sink.sum };
        },
    },
];
