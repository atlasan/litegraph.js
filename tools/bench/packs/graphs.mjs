// Graph generators shared by the scenarios. Deterministic: the same size gives the same graph.
import { makeGraph } from '../../native/bench-graph.mjs';

export function makeGraphs(lib) {
    const { LiteGraph, LGraph } = lib;
    const empty = (model = 'ancestors') => {
        const graph = new LGraph();
        if (model) graph.config.execution = model;
        let now = 0;
        graph.setClock?.({ now: () => (now += 16) });
        return graph;
    };
    const add = (graph, type, { mode, pos, properties } = {}) => {
        const node = LiteGraph.createNode(type);
        if (!node) throw new Error(`node type ${type} is not registered`);
        if (pos) node.pos = pos;
        graph.add(node, true, { doCalcSize: false, doProcessChange: false }); // scenarios that time add() call it themselves
        if (node.graph !== graph) throw new Error(`${type} was not added: ${graph._nodes.length} nodes, limit ${LiteGraph.MAX_NUMBER_OF_NODES}`);
        for (const [name, value] of Object.entries(properties ?? {})) node.setProperty(name, value);
        if (mode !== undefined) node.mode = mode;
        return node;
    };
    const ready = (graph) => { graph.updateExecutionOrder(); return graph; };

    return {
        empty, add, ready,

        /** the numeric control graph the native audit also measures: base nodes, all ALWAYS */
        control(count, model = 'ancestors') {
            const { graph, last } = makeGraph(lib, count);
            graph.config.execution = model;
            let now = 0;
            graph.setClock?.({ now: () => (now += 16) });
            return { graph, last };
        },

        /** source -> `type` x count -> sink; every node reads the one before twice */
        chain(count, type, { model, source = 'bench/source', mode } = {}) {
            const graph = empty(model);
            const head = add(graph, source, { mode: LiteGraph.ALWAYS });
            let last = head;
            for (let index = 0; index < count; index++) {
                const node = add(graph, type, { mode });
                last.connect(0, node, 0);
                last.connect(0, node, 1);
                last = node;
            }
            const sink = add(graph, 'bench/sink', { mode: LiteGraph.ALWAYS });
            last.connect(0, sink, 0);
            return { graph: ready(graph), head, sink };
        },

        /** `depth` layers of two nodes, each reading both nodes of the layer before: paths split and rejoin */
        lattice(depth, type) {
            const graph = empty();
            const head = add(graph, 'bench/source', { mode: LiteGraph.ALWAYS });
            let layer = [head, head];
            for (let index = 0; index < depth; index++) {
                const next = [add(graph, type), add(graph, type)];
                for (const node of next) { layer[0].connect(0, node, 0); layer[1].connect(0, node, 1); }
                layer = next;
            }
            const sink = add(graph, 'bench/sink', { mode: LiteGraph.ALWAYS });
            layer[0].connect(0, sink, 0);
            return { graph: ready(graph), sink };
        },

        /** a document of base nodes on a grid, about 1.3 links per node, as an editor shows it */
        document(count, { types = ['math/operation'], seed = null } = {}) {
            const graph = seed ?? empty();
            const side = Math.ceil(Math.sqrt(count));
            const nodes = [];
            for (let index = 0; index < count; index++) {
                const node = add(graph, types[index % types.length], { pos: [(index % side) * 220, Math.floor(index / side) * 140] });
                nodes.push(node);
                if (index) nodes[index - 1].connect(0, node, 0);
                if (index % 3 === 0 && index >= side && node.inputs.length > 1) nodes[index - side].connect(0, node, 1);
            }
            return { graph: ready(graph), nodes };
        },
    };
}
