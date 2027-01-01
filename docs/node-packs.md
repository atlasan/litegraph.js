# Build a node pack

A node pack is a set of node types with a manifest. This page builds a small one, twice: once by describing the nodes and once by writing classes. Both give the same nodes, so choose per node.

The finished pack is in [`apps/node-pack/`](../apps/node-pack). To try it, run `bun run editor` (or `npm run editor`) after a build and open `http://localhost:8000/apps/node-pack/`. The Style list switches between the two versions, on the same graph.

| File | Holds |
|---|---|
| [`manifest.js`](../apps/node-pack/manifest.js) | What the pack is and needs |
| [`definitions.js`](../apps/node-pack/definitions.js) | What each node says about itself |
| [`declarative.js`](../apps/node-pack/declarative.js) | The nodes, described |
| [`manual.js`](../apps/node-pack/manual.js) | The nodes, as classes |
| [`graph.json`](../apps/node-pack/graph.json) | An example graph for either version |
| [`test/node-pack-example.test.js`](../test/node-pack-example.test.js) | The tests, run on both versions |

## 1. Write the manifest

```js
export const manifest = {
    id: "acme-nodes",
    version: "1.0.0",
    title: "Acme nodes",
    description: "Three small nodes that show how to build a pack.",
    tier: "extended",
    requires: { litegraph: ">=0.18" },
};
```

- `id` is saved on every node of the pack. Choose it once and keep it.
- `tier` is `essential`, `extended`, `specialist` or `development`. [Node profiles](guide.md#node-profiles-and-host-policy) use it to decide what an editor offers.
- `requires.litegraph` refuses a LiteGraph version the pack was not made for. `requires.packs` names other packs it needs.

The [guide](guide.md#packs-and-missing-nodes) lists every field.

## 2. Describe the nodes

A definition holds everything others need to know about a node before one exists. Search, tooltips, Details, hosts and the generated node reference all read it.

```js
{
    display_name: "Multiply",
    description: "Multiply two numbers.",
    usage: "Set a factor on the node, or wire both.",
    category: "acme/arithmetic",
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
    execution: { pure: true },
}
```

| Part | Where people meet it |
|---|---|
| `display_name`, `description` | Search results, the palette, Add Node, the wire suggestions |
| `usage` | The node's tooltip and Details |
| `search_aliases` | Search: other names, symbols and old names |
| `tooltip` on a slot | The card beside the socket, and Details |
| `description` on a property | Details, and the control on the node |
| `examples` | The node reference, and your tests |

Write a description as a verb and a result. Put units, limits and special values in the property descriptions. Give one example with real values.

## 3. Write what they do

**Described nodes.** `defineNodeType` builds the slots, properties and controls. You write the behavior:

```js
LiteGraph.defineNodeType("acme/multiply", multiply, {
    onExecute() {
        const a = this.getValidInput("A", { expected: "number" });
        const b = this.getValidInput("B", { expected: "number" });
        this.setOutputData(0, a === undefined || b === undefined ? undefined : a * b);
    },
});
```

**Classes.** The constructor builds the same parts, and `static def` publishes the same definition:

```js
class Multiply {
    static title = "Multiply";
    static def = multiply;
    static inputProperties = { A: "A", B: "B" };

    constructor() {
        this.addProperty("A", 1, "number");
        this.addProperty("B", 1, "number");
        this.addOutput("Product", "number");
        addBoundInput(this, "A", "number", "number");
        addBoundInput(this, "B", "number", "number");
    }
    // onExecute as above
}
LiteGraph.registerNodeType("acme/multiply", Multiply);
```

`addBoundInput` is a helper in [`manual.js`](../apps/node-pack/manual.js): it adds an input and the control that edits its property. Choose a class for custom drawing, or for parts that depend on something only known when the node is created.

In both, `getValidInput` returns the wire when there is one, and the value saved on the node when there is not. The saved value never changes under a wire.

## 4. Offer a choice

`acme/calculate` does one of four operations. A property with `values` becomes a list on the node, and an input with the same `property` lets a wire choose too. Multiply names it as its `family`: a fixed variant that is easier to find than a setting.

It also shows a problem the types cannot rule out. Nothing is a good result for 9 ÷ 0:

```js
if (name === "divide" && b === 0) {
    this.reportInvalidData({ slot: "B", expected: "a number other than 0", reason: "Dividing by 0 has no result." });
}
this.setOutputData(0, result); // undefined here, so an old result does not stay behind
```

The node shows the reason until a good value arrives. The graph goes on, uses a fallback or stops, as its [invalid-data policy](guide.md#invalid-data) says.

### One node, many operators

When the choice is what to do with A and B, start from `OperatorNode`. One table names the operators; the list on the node, the title and the search words follow from it.

```js
const { OperatorFamily, OperatorNode } = LiteGraph;

const distances = new OperatorFamily({
    straight: { run: Math.hypot, label: "Straight line", aliases: ["euclidean"], call: true },
    blocks: { run: (a, b) => Math.abs(a) + Math.abs(b), label: "City blocks", aliases: ["manhattan"] },
});

class Distance extends OperatorNode {
    static title = "Distance";
    static operators = distances;
    static operatorLabel = "how"; // the list on the node; leave it out to keep the choice in Details
    static def = {
        display_name: "Distance",
        description: "Measure how far A and B reach together.",
        keywords: distances.words(),
        properties: {
            A: { default: 3, type: "number" },
            B: { default: 4, type: "number" },
            OP: distances.property("straight", "How to measure."),
        },
        inputs: [{ name: "A", type: "number", property: "A" }, { name: "B", type: "number", property: "B" }],
        outputs: [{ name: "distance", type: "number" }],
    };
}
LiteGraph.registerNodeType("acme/distance", Distance);
```

- An operator is a function, or `{run, label, aliases, call, hidden}`. `call` writes the title as `straight(A,B)` instead of `A straight B`. `hidden` keeps an old id working without offering it.
- The key is what a graph saves in `OP`. Keep it once graphs use it.
- An id the family does not have gives `undefined` and a warning. `new OperatorFamily({...}, { unknown: (a) => a })` changes the result.
- Override what differs: `onExecute` for more outputs or other checks, `getTitle`, or `onDrawBackground(ctx) { this.drawOperator(ctx); }` to show the operator large. `super` reaches the base class and `LGraphNode`.
- For inputs not called A and B, set `static inputProperties = { property: "input" }` and write `onExecute`.

**Add to a built-in node** by making a type of your own. The built-in node stays the same, so a graph never means something else on another machine:

```js
const Operation = LiteGraph.registered_node_types["math/operation"];
const operators = Operation.operators.extend({ avg: (a, b) => (a + b) / 2 });

LiteGraph.registerNodeType("acme/arithmetic", class extends Operation {
    static title = "Arithmetic";
    static operators = operators;
    static def = { ...Operation.def, display_name: "Arithmetic", properties: { ...Operation.def.properties, OP: operators.property("avg") } };
});
```

`math/condition`, `basic/CompareValues` and `math3d/operation` can be extended the same way. [`test/operator-nodes.test.js`](../test/operator-nodes.test.js) tests both examples.

### Offer ready-made values

A node type can bring presets. People choose them in the node menu or in Details when the Node Presets extension is on:

```js
static presets = { Loud: { properties: { gain: 2 } } };
```

## 5. Handle events and growing inputs

`acme/any_event` passes on an event from any of its inputs, and always keeps a free input.

- **Events** arrive in `onAction(name, param, options)`, where `name` is the input. Send one with `triggerSlot`. Publish data before the event, so whoever receives it can read that data.
- **Growing inputs** follow the wires in `onConnectionsChange`. Return early while `graph.isConfiguring`: a loading graph restores its saved inputs itself. The definition says how the list grows, with `dynamic`.
- **Time** comes from `graph.elapsed_time`, in seconds, so a host that steps the graph on its own clock gets the same result.
- **Letting go:** `onStop` and `onRemoved` release what the node holds. Here that is a waiting event. For a timer, socket or listener it matters more, because those outlive the node.

## 6. Register and dispose

```js
export function register(LiteGraph) {
    return LiteGraph.packs.register(manifest, (ctx) => {
        ctx.defineNodeType("acme/multiply", multiply, { /* … */ });
    });
}

const dispose = register(LiteGraph);
```

`dispose()` takes the types out again, and everything else `setup` registered through `ctx`: value types, panel editors, search providers, phases and more ([the list](guide.md#packs-and-missing-nodes)). A graph that uses them then loads with placeholders that keep every value and wire, and says which pack is missing.

Register each type once. To show two versions of a node, as this example does, load them in separate pages.

## 7. Test it

```js
expect(LiteGraph.checkNodeDefinition("acme/multiply")).toEqual([]);
```

This creates one node and lists every difference from its definition. Add these to it, as [the example's tests](../test/node-pack-example.test.js) do:

- The example values, and zero, a missing value and a wrong one.
- A wire connected and disconnected: the saved value comes back.
- Save and load: the same results, slots and values.
- The pack disposed: a saved graph reports it missing and saves back unchanged.

## Checklist

- [ ] The pack id and type ids are final, and each type belongs to one pack.
- [ ] Every node has a description, a usage, an example and a category.
- [ ] Every slot and property says what it is for, with units and limits.
- [ ] Search finds the node by its name, by what people call it and by its symbol.
- [ ] The defaults give a useful result, or the usage says what to wire first.
- [ ] `capabilities` names what the host must have, such as `webgl` or `network`.
- [ ] Creating a node opens nothing: devices, requests and timers start when the graph runs.
- [ ] `onStop` and `onRemoved` release everything the node holds.
- [ ] `checkNodeDefinition` finds no difference, and the tests above pass.
