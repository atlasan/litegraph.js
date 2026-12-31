// A sum over rounds of a For node. A round is an event, a scope of its own and three nodes.
export const sumOfSquares = (size) => (start) => {
    let total = 0;
    for (let index = start; index < start + size; index++) total += index * index;
    return total;
};

export default {
    id: 'loop', title: 'Sum of squares in the rounds of a For node, kept in a Data Store', sizes: [10, 100],
    versions: ['plain', 'steps', 'graph'],
    inputs: () => [0, 1, 2, 3],
    plain: sumOfSquares,
    steps(program, size) {
        const index = program.constant(0), total = program.constant(0);
        const sum = program.step((a, b) => a + b, total, program.step((x) => x * x, index));
        return {
            run(values, runSteps, start) {
                values[total] = 0;
                for (let round = 0; round < size; round++) { values[index] = start + round; runSteps(); values[total] = values[sum]; }
            },
            read: (values) => values[total],
        };
    },
    graph({ add, input, LiteGraph }, size) {
        const count = add('basic/const', { value: size }), go = add('bench/emitter');
        const loop = add('logic/CycleFOR', {}, null), square = add('math/multiply', {}, null), sum = add('math/add', {}, null);
        // On Request: an Always node does not run again inside a loop, and would keep only the last round
        const store = add('basic/data_store', {}, LiteGraph.ON_REQUEST);
        const index = loop.findOutputSlot('index');
        input.connect(0, loop, loop.findInputSlot('start'));
        count.connect(0, loop, loop.findInputSlot('nElements'));
        loop.connect(index, square, 0);
        loop.connect(index, square, 1);
        store.connect(0, sum, 0);
        square.connect(0, sum, 1);
        sum.connect(0, store, 0);
        go.connect(0, loop, loop.findInputSlot('do'));
        loop.connect(loop.findOutputSlot('do'), store, store.findInputSlot('assign'));
        return { before: () => { store.properties.data = 0; }, read: () => store.properties.data };
    },
};
