// Many tiny nodes: each channel scales, takes the sine, offsets, clamps and takes the root.
const NODES = ['math/multiply', 'math/sine', 'math/add', 'math/clamp', 'math/square_root'];

export default {
    id: 'sensor', title: 'Turn a number into sensor channels: scale, sine, offset, clamp, root', sizes: [8, 100],
    versions: ['plain', 'steps', 'one-node', 'graph', 'compiled'],
    inputs: () => Array.from({ length: 64 }, (_, index) => index * 0.13),
    plain: (channels) => (x) => {
        const out = new Array(channels);
        for (let c = 0; c < channels; c++) out[c] = Math.sqrt(Math.min(1, Math.max(0, Math.sin(x * 0.7 * (c + 1)) + 0.25)));
        return out;
    },
    steps(program, channels) {
        const offset = program.constant(0.25);
        const ends = Array.from({ length: channels }, (_, c) => {
            const scaled = program.step((x, k) => x * k, program.input, program.constant(0.7 * (c + 1)));
            const moved = program.step((x, k) => x + k, program.step((x) => Math.sin(x), scaled), offset);
            return program.step((x) => Math.sqrt(x), program.step((x) => Math.min(1, Math.max(0, x)), moved));
        });
        return { read: (values) => ends.map((end) => values[end]) };
    },
    graph({ add, input }, channels) {
        const ends = Array.from({ length: channels }, (_, c) => {
            const properties = [{ B: 0.7 * (c + 1) }, {}, { B: 0.25 }, { min: 0, max: 1 }, {}];
            return NODES.reduce((from, type, index) => { const node = add(type, properties[index]); from.connect(0, node, 0); return node; }, input);
        });
        return { read: () => ends.map((node) => node.getOutputValue(0)) };
    },
};
