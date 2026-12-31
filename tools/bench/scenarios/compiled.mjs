// The compile entry on the graph `engine/control` steps, so the rows compare directly.
/** the control graph through the stepper with only some nodes compiled; `counters.compiled` says how many */
const scoped = (name, title, choose) => ({
    id: `compiled/${name}`, title, unit: 'node', sizes: [100], needs: ['compile'],
    setup({ graphs, compile }, size) {
        const { graph, last } = graphs.control(size), stepper = compile.createCompiledStepper(graph, choose(graph));
        stepper.step({ dt: 0.016 });
        return { run: () => stepper.step({ dt: 0.016 }), ops: size, check: () => { stepper.flush(); return last.getOutputValue(0)?.toPrecision(10); }, counters: () => ({ compiled: stepper.compiledNodes }) };
    },
});

export default [
    {
        id: 'compiled/plan', title: 'Step the control graph as a compiled plan', unit: 'node', sizes: [100], needs: ['compile'],
        setup({ graphs, compile }, size) {
            const { graph, last } = graphs.control(size);
            const plan = compile.compileGraph(graph);
            if (!plan.ok) throw new Error(JSON.stringify(plan.issues));
            let time = 0;
            return { run: () => plan.step(time += 0.016), ops: size, check: () => plan.value(last, 0).toPrecision(10) };
        },
    },
    {
        id: 'compiled/stepper', title: 'The same through the stepper, which follows edits', unit: 'node', sizes: [100], needs: ['compile'],
        setup({ graphs, compile }, size) {
            const { graph, last } = graphs.control(size);
            const stepper = compile.createCompiledStepper(graph);
            return { run: () => stepper.step({ dt: 0.016 }), ops: size, check: () => { stepper.flush?.(); return last.getOutputValue(0)?.toPrecision(10); } };
        },
    },
    scoped('mixed-pack', 'Only the nodes of the Math pack compiled, the rest on the engine', () => ({ include: { packs: ['litegraph/math'] } })),
    scoped('mixed-half', 'Every second node compiled: the smallest regions there are', (graph) => ({ include: { nodes: graph._nodes_in_order.filter((_, index) => index % 2) } })),
    scoped('mixed-one', 'One node compiled, the rest on the engine', (graph) => ({ include: { nodes: graph._nodes_in_order.filter((node) => node.mode === 0).slice(-1) } })),
];
