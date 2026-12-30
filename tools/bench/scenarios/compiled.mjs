// The compile entry on the graph `engine/control` steps, so the rows compare directly.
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
];
