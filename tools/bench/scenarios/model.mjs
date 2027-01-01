// Building, loading and saving documents.
export default [
    {
        id: 'model/create-node', title: 'Create a base node', unit: 'node', sizes: [1],
        setup({ LiteGraph }) {
            return { run: () => LiteGraph.createNode('math/operation'), check: (node) => node.type };
        },
    },
    {
        id: 'model/add', title: 'Add and link nodes one by one, as a script or a paste does', unit: 'node', sizes: [100, 1000], quick: 1,
        setup({ LiteGraph, graphs }, size) {
            let graph;
            const run = () => {
                graph = graphs.empty();
                let last = null;
                for (let index = 0; index < size; index++) {
                    const node = LiteGraph.createNode('math/operation');
                    graph.add(node);
                    last?.connect(0, node, 0);
                    last = node;
                }
            };
            return { run, ops: size, check: () => `${graph._nodes.length}/${Object.keys(graph.links).length}/${graph._nodes_in_order.at(-1).id}` };
        },
    },
    {
        id: 'model/load', title: 'Load a saved document', unit: 'node', sizes: [1000],
        setup({ graphs, LGraph }, size) {
            const text = JSON.stringify(graphs.document(size, { types: ['math/operation', 'math/clamp', 'bench/widgets'] }).graph.serialize());
            let data, graph;
            return {
                before: () => { data = JSON.parse(text); },
                run: () => { graph = new LGraph(); graph.configure(data); },
                ops: size, check: () => `${graph._nodes.length}/${Object.keys(graph.links).length}`,
            };
        },
    },
    {
        id: 'model/load-validated', title: 'Load it through the validating loader, as the runner does', unit: 'node', sizes: [1000],
        setup({ graphs, LGraph }, size) {
            const text = JSON.stringify(graphs.document(size, { types: ['math/operation', 'math/clamp', 'bench/widgets'] }).graph.serialize());
            let data, graph;
            return {
                before: () => { data = JSON.parse(text); },
                run: () => { graph = new LGraph(); graph.configureValidated(data); },
                ops: size, check: () => `${graph._nodes.length}/${Object.keys(graph.links).length}`,
            };
        },
    },
    {
        id: 'model/save', title: 'Serialize a document', unit: 'node', sizes: [1000],
        setup({ graphs }, size) {
            const { graph } = graphs.document(size, { types: ['math/operation', 'math/clamp', 'bench/widgets'] });
            let data;
            return { run: () => { data = graph.serialize(); }, ops: size, check: () => `${data.nodes.length}/${data.links.length}` };
        },
    },
    {
        id: 'model/remove', title: 'Remove nodes one by one', unit: 'node', sizes: [300],
        setup({ graphs }, size) {
            let made;
            return {
                before: () => { made = graphs.document(size); },
                run: () => { for (const node of made.nodes) made.graph.remove(node); },
                ops: size, check: () => made.graph._nodes.length,
            };
        },
    },
    {
        id: 'model/set-property', title: 'Set a property that a widget shows', unit: 'edit', sizes: [1],
        setup({ graphs }) {
            const graph = graphs.empty();
            const node = graphs.add(graph, 'bench/widgets');
            let value = 0;
            return { run: () => node.setProperty('gain', (value = (value + 1) % 7)), check: () => node.widgets[0].value };
        },
    },
];
