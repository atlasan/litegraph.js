// A few nodes over a short or a long text: the work of a node against the cost of having one.
export default {
    id: 'text', title: 'Clean a text: trim, lowercase, replace, split, join', sizes: [5, 5000],
    versions: ['plain', 'steps', 'one-node', 'graph'],
    inputs: (words) => [0, 1].map((from) => ` ${Array.from({ length: words }, (_, index) => `Word${index + from}`).join(' ')} `),
    plain: () => (text) => text.trim().toLowerCase().replaceAll('word', 'w').split(' ').join('-'),
    steps(program) {
        let at = program.input;
        for (const run of [(t) => t.trim(), (t) => t.toLowerCase(), (t) => t.replaceAll('word', 'w'), (t) => t.split(' '), (t) => t.join('-')]) at = program.step(run, at);
        return { read: (values) => values[at] };
    },
    graph({ add, input }) {
        let last = input;
        for (const [type, properties] of [['string/trim'], ['string/lowercase'], ['string/replace', { find: 'word', with: 'w', all: true }], ['string/split', { separator: ' ' }], ['string/join', { separator: '-' }]]) {
            const node = add(type, properties);
            last.connect(0, node, 0);
            last = node;
        }
        return { read: () => last.getOutputValue(0) };
    },
};
