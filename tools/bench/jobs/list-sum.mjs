// The sum of the loop job without a loop: two nodes that take the whole list.
import { sumOfSquares } from './loop.mjs';

export default {
    id: 'list-sum', title: 'The same sum of squares with nodes that take a whole list', sizes: [10, 100],
    versions: ['plain', 'steps', 'one-node', 'graph'],
    inputs: () => [0, 1, 2, 3],
    plain: sumOfSquares,
    steps(program, size) {
        const list = program.step((start) => Array.from({ length: size }, (_, index) => start + index), program.input);
        const squares = program.step((values) => values.map((value) => value ** 2), list);
        const total = program.step((values) => values.reduce((sum, value) => sum + value, 0), squares);
        return { read: (values) => values[total] };
    },
    graph({ add, input }, size) {
        const end = add('math/add', { B: size - 1 }), range = add('list/range'), square = add('math/operation', { OP: '^', B: 2 }), sum = add('list/sum');
        input.connect(0, end, 0);
        input.connect(0, range, range.findInputSlot('start'));
        end.connect(0, range, range.findInputSlot('end'));
        range.connect(0, square, 0);
        square.connect(0, sum, 0);
        return { read: () => sum.getOutputValue(0) };
    },
};
