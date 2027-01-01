// One node over a whole list: a list passes from node to node without being copied.
export default {
    id: 'list', title: 'Double every number of a list, in one node', sizes: [10, 10000],
    versions: ['plain', 'steps', 'graph', 'compiled'],
    inputs: (size) => [0, 1].map((from) => Array.from({ length: size }, (_, index) => index + from)),
    plain: () => double,
    steps(program) {
        const at = program.step(double, program.input);
        return { read: (values) => values[at] };
    },
    graph({ add, input }) {
        const node = add('math/operation', { OP: '*', B: 2 });
        input.connect(0, node, 0);
        return { read: () => node.getOutputValue(0) };
    },
};

function double(list) {
    const out = new Array(list.length);
    for (let index = 0; index < list.length; index++) out[index] = list[index] * 2;
    return out;
}
