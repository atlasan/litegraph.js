// The base node families as a user wires them: every type of a family, fed by typed constants.
// `bun run bench -- --profile families/strings@20` shows which type of a family costs most.
const FAMILIES = {
    math: ['math/operation', 'math/clamp', 'math/lerp', 'math/abs', 'math/floor', 'math/frac', 'math/compare', 'math/trigonometry', 'math/average'],
    strings: ['string/concatenate', 'string/contains', 'string/toUpperCase', 'string/lowercase', 'string/trim', 'string/replace', 'string/split', 'string/slice', 'string/index_of', 'string/format'],
    logic: ['logic/AND', 'logic/OR', 'logic/xor', 'logic/NOT', 'logic/CompareBool', 'logic/selector'],
    objects: ['objects/make', 'objects/get_property', 'objects/set_property', 'objects/has_key', 'objects/object_keys', 'objects/values', 'objects/get_path', 'objects/merge_objects'],
};

/** a constant of each type a family's inputs ask for */
function sources(graphs, graph) {
    const number = graphs.add(graph, 'basic/const', { properties: { value: 0.5 } });
    const string = graphs.add(graph, 'basic/string', { properties: { value: 'a, b and c' } });
    const boolean = graphs.add(graph, 'basic/boolean', { properties: { value: true } });
    const object = graphs.add(graph, 'basic/data', { properties: { value: '{"a": 1, "b": {"c": 2}}' } });
    return { number, string, boolean, object };
}

export default Object.entries(FAMILIES).map(([family, types]) => ({
    id: `families/${family}`, title: `One step of ${types.length} ${family} node types, all inputs connected`, unit: 'node', sizes: [20],
    setup({ graphs, LiteGraph }, size) {
        const graph = graphs.empty();
        const from = sources(graphs, graph);
        const known = types.filter((type) => LiteGraph.registered_node_types[type]);
        const nodes = Array.from({ length: size }, () => known.map((type) => graphs.add(graph, type, { mode: LiteGraph.ALWAYS }))).flat();
        for (const node of nodes) node.inputs?.forEach((input, slot) => {
            const source = from[String(input.type).toLowerCase().split(',')[0]] ?? (family === 'objects' && slot === 0 ? from.object : from.number);
            if (input.type !== LiteGraph.ACTION) source.connect(0, node, slot);
        });
        graphs.ready(graph);
        return {
            run: () => graph.runStep(1), ops: nodes.length,
            check: () => `${known.length}: ${JSON.stringify(nodes.slice(0, known.length).map((node) => { const value = node.getOutputValue(0); return ArrayBuffer.isView(value) ? Array.from(value) : value; }))}`,
        };
    },
}));
