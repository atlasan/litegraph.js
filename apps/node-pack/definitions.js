// What each node says about itself. Both styles publish these definitions, so search, tooltips,
// Details and the node reference cannot tell the two apart.
export const definitions = (LiteGraph) => ({
    multiply: {
        display_name: "Multiply",
        description: "Multiply two numbers.",
        usage: "Set a factor on the node, or wire both.",
        category: "acme/arithmetic",
        family: "acme/calculate", // the configurable node this is a fixed variant of
        search_aliases: ["product", "times", "*", "×"],
        properties: {
            A: { default: 1, type: "number", description: "The first factor while A is not wired." },
            B: { default: 1, type: "number", description: "The second factor while B is not wired." },
        },
        inputs: [
            { name: "A", type: "number", property: "A", tooltip: "The first factor." },
            { name: "B", type: "number", property: "B", tooltip: "The second factor." },
        ],
        outputs: [{ name: "Product", type: "number", tooltip: "A times B." }],
        examples: [{ title: "6 times 7", inputs: { A: 6, B: 7 }, outputs: { Product: 42 } }],
        execution: { pure: true }, // same inputs, same result, no side effects
    },
    calculate: {
        display_name: "Calculate",
        description: "Combine two numbers with the operation you choose.",
        usage: "Pick the operation on the node. Dividing by 0 has no result, and the node says so.",
        category: "acme/arithmetic",
        search_aliases: ["operation"],
        properties: {
            operation: { default: "add", type: "enum", values: ["add", "subtract", "multiply", "divide"], description: "What to do with A and B." },
        },
        inputs: [
            { name: "A", type: "number", tooltip: "The first number." },
            { name: "B", type: "number", tooltip: "The second number." },
            { name: "operation", type: "string", property: "operation", tooltip: "The operation, by name." },
        ],
        outputs: [{ name: "Result", type: "number", tooltip: "The result, or nothing while there is none." }],
        examples: [{ title: "9 divided by 2", inputs: { A: 9, B: 2 }, properties: { operation: "divide" }, outputs: { Result: 4.5 } }],
        execution: { pure: true },
    },
    any_event: {
        display_name: "Any Event",
        description: "Pass on one event when any of several arrives.",
        usage: "Wire events to the inputs; there is always a free one. With quiet_ms above 0, the last event goes out once that much graph time passes without another.",
        category: "acme/events",
        search_aliases: ["merge events", "either"],
        properties: {
            quiet_ms: { default: 0, type: "number", min: 0, step: 100, description: "How long to wait for more events, in milliseconds. 0 passes each one on at once." },
        },
        inputs: [
            { name: "in_1", type: LiteGraph.ACTION, tooltip: "An event to pass on." },
            { name: "in_2", type: LiteGraph.ACTION, tooltip: "An event to pass on." },
        ],
        outputs: [
            { name: "event", type: LiteGraph.EVENT, tooltip: "Fires with what the event carried." },
            { name: "source", type: "string", tooltip: "The name of the input it came from." },
        ],
        dynamic: { inputs: { type: LiteGraph.ACTION, pattern: "in_#", min: 2 } }, // the list grows: say how
        examples: ["Wire two buttons: either one fires the event, and source tells them apart."],
        execution: { ticks: true }, // it counts graph time while it waits
    },
});

/** One definition per operation: adding one here adds it to the behavior of both styles. */
export const OPERATIONS = {
    add: (a, b) => a + b,
    subtract: (a, b) => a - b,
    multiply: (a, b) => a * b,
    divide: (a, b) => a / b,
};
