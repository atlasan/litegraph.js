# Node families and class hierarchy

> **Date** 2026-12-18 · **Kind** plan · **Status** done 2026-12-30 ([record](../executions/2026-12-30-operator-nodes.md)) · **Base** `LG/dev` @ `823b5208`

Human feedback of 2026-12-18: the node base refactoring left no obvious greater, greater-or-equal or less node. Consider nodes derived from more general nodes (math operation and math compare, and more), and the general concept of inheritance and a node class hierarchy. Idea [HMD-15](../ideas/cards/HMD-15-node-class-hierarchy.md). Related: [node base unification](2026-12-06-node-base.md), decisions [0005 porting style](../memories/decisions/0005-porting-style.md), [0006 node metadata](../memories/decisions/0006-node-metadata.md), [0008 legacy compatibility scope](../memories/decisions/0008-legacy-compatibility-scope.md).

## Scope and design of 2026-12-30

The [node baseline](2026-12-22-node-baseline.md) delivered goal 1 on 23 December, with dedicated nodes (option D) and not with variants (B). What was left is goals 2 to 4. The user chose: tidy the four operator nodes and open the pattern to packs, "very well planned and implemented, elegant concise dynamic".

| Question | Choice | Why |
|---|---|---|
| Where the table lives | `OperatorFamily`, on the class as `static operators` | Definitions are plain data; functions stay out of them |
| Base classes | One, `OperatorNode` | Comparison and arithmetic differ only in their table and outputs |
| `static def` through `extends` | Not merged: a class spreads its parent's definition when it wants to | A merge hides which slots a node has |
| Adding operators | `extend()` returns a new family for a new type | A shared, growing table would give one graph two meanings on two hosts |
| Dedicated nodes | Stay data nodes that take their function from the table | They have controls, and follow the invalid-data policy |
| Step 1, other nodes with the pattern | None. `logic/CompareBool` and `string/compare` have one fixed test, Compare offers outputs and no choice | Nothing to share |

The rest of this document is the plan as written on 18 December.

## Current state at `823b5208`

**Ordering comparisons exist but are hidden.**

| Type | Title | Operators | How they are offered |
|---|---|---|---|
| `math/compare` | Compare | `A==B`, `A!=B` shown; `A>B`, `A<B`, `A>=B`, `A<=B` | Optional outputs (`onGetOutputs`), search presets keyed `>`, `<`, `>=`, `<=` |
| `math/condition` | `A > B` (title follows OP) | `>`, `<`, `==`, `!=`, `<=`, `>=`, `\|\|`, `&&` | `OP` enum and combo widget; true/false outputs |
| `basic/CompareValues` | Compare * (`*A == *B`) | `==`, `!=` only | `OP` enum and combo widget; shallow own-property equality |
| `logic/CompareBool` | `bool == bool` | equality | fixed |
| `string/compare` | compare | string equality | fixed |
| `math/operation` | Operation | `+ - * / % ^ max min` | `OP` enum, combo widget, search presets per operator |
| `math3d/operation` | Operation | vector `+ - * / % ^ max min` | `OP` enum and combo widget |

The search does not surface these for symbol or word queries ([feedback plan F-4](2026-12-18-editor-feedback-tooltips-links-search.md#findings-at-823b5208)). Condition mixes comparison with logical `||` / `&&`. Compare * has no ordering, which is reasonable for arbitrary values but not stated in the UI.

**Each family repeats the same pattern by hand.** Each node defines:
- an `OP` property, a combo widget bound to it, a `static values` list and a `"@OP"` descriptor;
- `getTitle()` built from the operator;
- the `getInputOrProperty` reads;
- its own search presets.

The four `OP` nodes share no code.

**Inheritance works, with limits.** `registerNodeType` copies `LGraphNode.prototype` members onto the class prototype only when `name in prototype` is false. That test follows the prototype chain, so `class Greater extends ComparisonBase` keeps the base's methods and receives the missing `LGraphNode` ones. Limits:
- `super.method()` cannot reach an `LGraphNode` method unless the base itself extends `LGraphNode`.
- `x instanceof LGraphNode` stays unreliable (use `LGraphCanvas.isNodeItem`).
- Static members are inherited by `extends` but are not merged by `getNodeDefinition`. Today only `src/nodes/threejs.js` uses `extends` between node classes.

## Goals

1. Every common comparison and arithmetic operation can be found by its symbol and its word, and is one click from the canvas.
2. Operator families declare their operator table once. Widgets, titles, search presets, docs and tests derive from it.
3. A documented way to build a node from a more general one (subclass or variant), with defined effects on saved type IDs, properties, ports, search and the node reference.
4. No saved document changes meaning: type IDs, property names, port order and `OP` values stay as they are.

## Options

| Option | What | For | Against |
|---|---|---|---|
| **A. Operator metadata** | `static def.operators = [{ id: ">", label: "greater than", aliases: ["gt", "greater"], inputs, output, fn }]`. A shared helper builds the `OP` property, widget, title and search presets from it. | Smallest change; fits decision 0006 (`static def`); search and the node reference read it directly | Behaviour still lives in each class unless `fn` is used |
| **B. Variants** | Registered entries `math/compare` with `variant: ">"` that appear in search as *Greater than* and create the general node with `OP` preset. | No new type IDs; every operator is a search result | Variant ids need care in saved search history and favourites |
| **C. Base classes** | `OperatorNode`, `ComparisonNode`, `ArithmeticNode` base classes under `src/nodes/`, extended by the existing classes, documented for pack authors. | Real code sharing; a clear pattern for third-party packs | Must respect the registration copy rules above; static metadata merging must be defined |
| **D. Dedicated nodes** | New types `math/greater`, `math/less`… | Most discoverable | Duplicates Compare and Condition; more types to maintain and migrate |

**Recommendation [I]:** A first, then B for discovery; C for authors once A is stable; avoid D. A and B add no type IDs. C needs one decision on how `getNodeDefinition` merges static `def` through `extends` (own, then base).

## Steps

1. **Inventory.** List every node with an operator-like property or alternative outputs across all packs (math, math3d, logic, strings, objects, events). Record type, property, values, ports and saved-document usage in the examples and fixtures.
2. **Operator table.** Define `def.operators` and a helper. Apply it to `math/condition` and `math/operation` without changing behaviour; golden-test titles, widgets and serialized documents.
3. **Search.** Feed operator ids, labels and aliases to the search (with feedback plan item 2). Add variant results (option B) for Compare, Condition and Operation.
4. **Compare surface.** Decide whether Compare shows ordering outputs by default for new nodes only (saved nodes keep their outputs), or whether Condition becomes the recommended ordering node with its `||` / `&&` split into the logic pack (new nodes only).
5. **Base classes.** Specify static `def` merging through `extends`, the `super` rule and naming. Port one family. Document the pattern in the guide for pack authors.
6. **Generalize.** Apply to math3d, logic and strings where the inventory shows the same pattern.

## Acceptance

- Searching `>`, `greater`, `gt`, `a>b` and `gives boolean >` offers greater-than first; likewise for each operator.
- Existing documents and examples load and run with identical results (golden tests and the browser/Node parity check).
- The node reference lists each family's operators from the shared table.
- A third-party pack can declare a family with the documented base or metadata, with a test fixture.

## Open questions

- Should Compare * gain ordering for numbers and strings, or stay equality-only with that stated in its description?
- Is `\|\|` / `&&` in Condition kept for compatibility only, with a logic node recommended for new graphs?
- Variant search results (B): saved as `type + OP`, or expanded to the general type at insertion only?
