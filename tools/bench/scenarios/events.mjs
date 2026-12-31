// Delivering events: along a chain, to many targets, queued, and through the base event nodes.
const step = (graph) => () => graph.step({ dt: 0.016 });

function relays(graphs, LiteGraph, size, model, fan) {
    const graph = graphs.empty(model);
    const emitter = graphs.add(graph, 'bench/emitter', { mode: LiteGraph.ALWAYS });
    const list = [];
    for (let index = 0; index < size; index++) {
        const relay = graphs.add(graph, 'bench/relay');
        (fan || !index ? emitter : list[index - 1]).connect(0, relay, 0);
        list.push(relay);
    }
    return { graph: graphs.ready(graph), list };
}

export default [
    {
        id: 'events/chain', title: 'One event through a chain of relays', unit: 'delivery', sizes: [100],
        setup({ graphs, LiteGraph }, size) {
            const { graph, list } = relays(graphs, LiteGraph, size, 'ancestors', false);
            return { run: step(graph), ops: size, check: () => list.at(-1).count };
        },
    },
    {
        id: 'events/fan-out', title: 'One event to many targets', unit: 'delivery', sizes: [100],
        setup({ graphs, LiteGraph }, size) {
            const { graph, list } = relays(graphs, LiteGraph, size, 'ancestors', true);
            return { run: step(graph), ops: size, check: () => list.at(-1).count };
        },
    },
    {
        id: 'events/base', title: 'Event into Sequence and Counter nodes that read a pure value', unit: 'counter', sizes: [30],
        setup({ graphs, LiteGraph }, size) {
            const graph = graphs.empty();
            const emitter = graphs.add(graph, 'bench/emitter', { mode: LiteGraph.ALWAYS });
            const counters = [];
            for (let index = 0; index < size; index++) {
                const sequence = graphs.add(graph, 'events/sequence');
                const counter = graphs.add(graph, 'events/counter');
                emitter.connect(0, sequence, 0);
                sequence.connect(0, counter, 0);
                counters.push(counter);
            }
            graphs.ready(graph);
            return { run: step(graph), ops: size, check: () => counters.at(-1).num };
        },
    },
];
