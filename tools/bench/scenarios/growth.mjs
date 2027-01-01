// The same work on growing graphs, reported as curves. A flat line means twice the nodes take twice the
// time. `growth/<situation>-<version>` steps one graph in several versions, which must all agree;
// `growth/work-*` is work on a whole graph. Left out of a run without a filter: there are many cases.
const SIZES = [100, 300, 1000, 3000, 10000], QUICK = 4; // the last one only with --all
const timing = { warmMs: 120, maxMs: 90 };

/** `change`: the share of the inputs with another value in every step; the rest goes to `graphs.rows` */
const SITUATIONS = [
    { id: 'wide-all', title: 'Short rows, every input changes', change: 1 },
    { id: 'wide-tenth', title: 'Short rows, a tenth of the inputs changes', change: 0.1 },
    { id: 'wide-still', title: 'Short rows, nothing changes', change: 0 },
    { id: 'wide-unread', title: 'Short rows, every input changes, a tenth of the rows is read', change: 1, read: 0.1 },
    { id: 'deep-all', title: 'One long row, its input changes', change: 1, length: Infinity },
    { id: 'deep-still', title: 'One long row, nothing changes', change: 0, length: Infinity },
];
const VERSIONS = [
    { id: 'always', line: 'Always', mode: 'ALWAYS' },
    { id: 'request', line: 'On Request', mode: 'ON_REQUEST' },
    { id: 'request-skipping', line: 'On Request, skipping what did not change', mode: 'ON_REQUEST', skip: true },
    { id: 'always-compiled', line: 'Always, compiled', mode: 'ALWAYS', compiled: true },
    { id: 'request-compiled', line: 'On Request, compiled', mode: 'ON_REQUEST', compiled: true },
    // one node without a compiled form at the end of a row keeps the row on the engine
    { id: 'request-reader', line: 'On Request, compiled, read by the engine', mode: 'ON_REQUEST', compiled: true, output: 'bench/reader' },
];

const stepping = SITUATIONS.flatMap(({ id, title, change, read, length }) => VERSIONS.map((version) => ({
    id: `growth/${id}-${version.id}`, title: `${title} (${version.line})`, unit: 'node', sizes: SIZES, quick: QUICK, timing,
    curve: { group: title, line: version.line },
    ...(version === VERSIONS[0] ? {} : { like: `growth/${id}-always` }),
    needs: version.compiled ? ['compile'] : [], timeOnly: true, onRequest: true,
    setup({ graphs, LiteGraph, compile }, size) {
        const { graph, inputs, outputs } = graphs.rows(size, { read, length, mode: LiteGraph[version.mode], output: version.output });
        const { ExecutionEngine } = LiteGraph;
        if (version.skip) ExecutionEngine.skipUnchanged = true; // a commit from before it just steps On Request
        const target = version.compiled ? compile.createCompiledStepper(graph) : graph, nodes = graph._nodes.length;
        const count = change && Math.max(1, Math.round(inputs.length * change));
        let turn = 0;
        const run = () => {
            turn++;
            for (let index = 0; index < count; index++) inputs[(turn * count + index) % inputs.length].next = turn * 7 + index % 7;
            target.step({ dt: 0.016 });
        };
        return {
            run, ops: nodes,
            teardown() { if (version.skip) ExecutionEngine.skipUnchanged = false; },
            check() { // further steps, so that a value left from the step before shows
                let sum = 0;
                for (let step = 0; step < 3; step++) {
                    run();
                    target.flush?.();
                    for (const [index, { value }] of outputs.entries()) sum = (sum * 31 + value * (index + 1)) % 1000003;
                }
                return sum.toPrecision(8);
            },
            counters: () => (version.compiled ? { nodes, compiled: target.compiledNodes } : undefined),
        };
    },
})));

/** work on a whole graph; `setup` gives `{run, check}` */
const work = (id, line, setup, extra = {}) => ({
    id: `growth/work-${id}`, title: `Work on a whole graph: ${line}`, unit: 'node', sizes: SIZES, quick: QUICK, timing,
    curve: { group: 'Work on a whole graph', line }, timeOnly: true, onRequest: true,
    setup: (ctx, size) => ({ ops: size, ...setup(ctx, size) }), ...extra,
});

export default [
    ...stepping,
    work('load', 'Load', ({ graphs, LGraph }, size) => {
        const data = graphs.document(size).graph.serialize(), graph = new LGraph();
        return { run: () => graph.configure(structuredClone(data)), check: () => graph._nodes.length };
    }),
    work('save', 'Save', ({ graphs }, size) => {
        const { graph } = graphs.document(size);
        return { run: () => graph.serialize(), check: (data) => data.nodes.length };
    }),
    work('order', 'Compute the order', ({ graphs }, size) => {
        const { graph } = graphs.document(size);
        return { run: () => graph.updateExecutionOrder(), check: () => graph._nodes_in_order.length };
    }),
    work('compile', 'Compile a long row', ({ graphs, LiteGraph, compile }, size) => {
        const { graph } = graphs.rows(size, { length: Infinity, mode: LiteGraph.ON_REQUEST, output: 'bench/reader' });
        let stepper;
        return { run: () => { stepper = compile.createCompiledStepper(graph); stepper.step({ dt: 0.016 }); }, check: () => stepper.compiledNodes };
    }, { needs: ['compile'] }),
    work('bypassed', 'Step a row of bypassed nodes', ({ graphs, LiteGraph }, size) => {
        const { graph, inputs: [input], outputs: [output] } = graphs.rows(size, { length: Infinity, mode: LiteGraph.BYPASS });
        return { run: () => { input.next++; graph.step({ dt: 0.016 }); }, check: () => output.value };
    }),
];
