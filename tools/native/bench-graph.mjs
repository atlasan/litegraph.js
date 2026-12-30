// A numeric graph with the shape of a control graph: time in, a layered chain of trigonometry,
// arithmetic, clamps and accumulators, one value out. Every node type here has an emitter.
export function makeGraph({ LGraph, LiteGraph }, count) {
    const graph = new LGraph();
    const add = (type, properties = {}) => {
        const node = LiteGraph.createNode(type);
        graph.add(node);
        for (const [name, value] of Object.entries(properties)) node.setProperty(name, value);
        node.mode = LiteGraph.ALWAYS;
        return node;
    };
    const time = add("basic/time");
    let a = [time, 1];
    let b = [time, 1];
    for (let index = 0; index < count - 1; index++) {
        let node;
        switch (index % 5) {
            case 0: node = add("math/trigonometry", { amplitude: 1.5, offset: 0.25 }); break;
            case 1: node = add("math/operation", { OP: "*" }); b[0].connect(b[1], node, 1); break;
            case 2: node = add("math/clamp", { min: -1, max: 1 }); break;
            case 3: node = add("math/operation", { OP: "+", B: 0.125 }); break;
            case 4: node = add("math/accumulate"); break;
        }
        a[0].connect(a[1], node, 0);
        b = a;
        a = [node, 0];
    }
    graph.updateExecutionOrder();
    return { graph, last: a[0] };
}
