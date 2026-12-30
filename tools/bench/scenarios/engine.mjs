// Stepping a graph: what one node's turn costs, and what pulling ON_REQUEST nodes adds.
const step = (graph) => () => graph.step({ dt: 0.016 });

export default [
    {
        id: 'engine/control', title: 'Step a control graph of base nodes', unit: 'node', sizes: [100, 1000],
        setup({ graphs }, size) {
            const { graph, last } = graphs.control(size);
            return { run: step(graph), ops: size, check: () => last.getOutputValue(0).toPrecision(10) };
        },
    },
    {
        id: 'engine/control-legacy', title: 'The same under the legacy model', unit: 'node', sizes: [100],
        setup({ graphs }, size) {
            const { graph, last } = graphs.control(size, 'legacy');
            return { run: step(graph), ops: size, check: () => last.getOutputValue(0).toPrecision(10) };
        },
    },
    {
        id: 'engine/turn', title: 'One node turn: ALWAYS nodes that only add', unit: 'node', sizes: [100, 1000],
        setup({ graphs, LiteGraph }, size) {
            const { graph, sink } = graphs.chain(size, 'bench/add', { mode: LiteGraph.ALWAYS });
            return { run: step(graph), ops: size, check: () => sink.sum };
        },
    },
    {
        id: 'engine/slot-names', title: 'The same with slots read and written by name', unit: 'node', sizes: [100],
        setup({ graphs, LiteGraph }, size) {
            const { graph, sink } = graphs.chain(size, 'bench/named', { mode: LiteGraph.ALWAYS });
            return { run: step(graph), ops: size, check: () => sink.sum };
        },
    },
    {
        id: 'engine/pull-changed', title: 'Pull a chain of pure nodes whose data changes every step', unit: 'node', sizes: [100],
        setup({ graphs }, size) {
            const { graph, sink } = graphs.chain(size, 'bench/pure');
            return { run: step(graph), ops: size, check: () => sink.sum };
        },
    },
    {
        id: 'engine/pull-unchanged', title: 'Pull the chain when nothing changed', unit: 'node', sizes: [100],
        setup({ graphs }, size) {
            const { graph, sink } = graphs.chain(size, 'bench/pure', { source: 'bench/still' });
            return { run: step(graph), ops: size, check: () => sink.sum };
        },
    },
    {
        id: 'engine/pull-lattice', title: 'Pull pure layers whose paths split and rejoin', unit: 'step', sizes: [4, 12],
        setup({ graphs }, size) {
            const { graph, sink } = graphs.lattice(size, 'bench/pure');
            return { run: step(graph), check: () => sink.sum };
        },
    },
    {
        id: 'engine/order', title: 'Compute the execution order', unit: 'node', sizes: [1000],
        setup({ graphs }, size) {
            const { graph } = graphs.document(size);
            return { run: () => graph.updateExecutionOrder(), ops: size, check: () => graph._nodes_in_order.length };
        },
    },
    {
        id: 'engine/hooked', title: 'Step with an onExecute handler on every node', unit: 'node', sizes: [100],
        setup({ graphs, LiteGraph }, size) {
            const { graph, sink } = graphs.chain(size, 'bench/add', { mode: LiteGraph.ALWAYS });
            let seen = 0;
            for (const node of graph._nodes) node.onHook('onExecute', () => { seen++; });
            return { run: step(graph), ops: size, check: () => `${sink.sum}/${seen}` };
        },
    },
];
