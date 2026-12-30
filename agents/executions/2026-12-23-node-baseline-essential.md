# Node baseline phase 5: Essential families

> **Date** 2026-12-23 · **Kind** execution · **Status** implemented · **Base** `LG/dev_node_baseline` @ `0f9a5bea` · **Plan** [Node baseline and pack authoring](../plans/2026-12-22-node-baseline.md) · **Inventory** [Essential catalog](../plans/2026-12-22-node-baseline-inventory.md#proposed-essential-catalog)

The Essential packs now cover the plan's catalog: 73 new types, a full definition for every Essential type, and three workflows that use only these packs.

## Changes

- **New types** for values, arithmetic, comparisons, text, lists, objects, logic and events. They are listed in the [guide](../../docs/guide.md#essential-nodes-at-a-glance).
- **`litegraph/lists`** (`src/nodes/lists.js`) is a new pack of 13 types. They return new lists. The Scripting and Web flavours include it.
- **Shared behavior** (`src/nodes/datanodes.js`): checked inputs, waiting for missing values, inputs that grow with their wires, and safe paths into objects. The bundles do not export these helpers.
- **Existing types** gained a description, use, example, typed slots and described properties. Eight show their settings on new nodes.
- **Workflows:** data processing, automation and reusable logic, in `apps/editor/examples/essentials/`.
- **Inventory:** every Essential type is marked as reviewed.

## Findings

- **Registration cost.** Registering a class copies about 200 methods onto it, which made 73 more types slow to load. Classes made by `defineNodeType` now inherit them instead. Classes registered by hand still get the copy, as before.
- **Titles are not saved.** An untitled node takes the title of its type, so longer titles could clip in old graphs. Eight types keep their old canvas title and have the clearer name in the catalog only, such as Abs and Absolute.
- **Old layouts.** Nodes that gained controls keep their saved slots and size when an older graph loads.
- **Ids that other packs use.** The `sa-subgraphs` test documents use a host's own `math/add` with other port names. The golden test removes the built-in type first. The upgrade notes in `CHANGES.md` describe the effect.
- **Promoted controls.** A subgraph input that feeds a control shows that control on the subgraph node, and its value wins over the Value of the Input node inside. The Input help now says so.

## Verification

| Check | Result |
|---|---|
| Lint, build, strict type consumers, package check, classic script | pass |
| Jest | 2,149 passed, 2 todo; one timing test failed in the parallel run, see below |
| node:test integration | 265 passed, none failed |
| Firefox smoke (`LG_BROWSER_SMOKE=require`) | 48/48; the baseline scenario now also draws every type of these families |
| Execution parity | 5/5 |
| Inventory | 349 types, no differences for the 275 older ones |
| Search by the old titles | all 250 types of the previous browser build are in the first three results, or no lower than before |

- The stages of `check` ran separately, with independent ones in parallel, on Node 22. This is not a clean-clone `ci:local` run, which is still needed before a merge.
- **Timing test.** `reroute-editing` allows 1 ms per hover and measured 1.007 ms while eight jobs shared the machine. Alone it passed three times out of three.
- **Family tests:** `test/essential-nodes.test.js` checks every definition and worked example, the edge cases of the plan, growing inputs, event timing and old layouts. `test/essential-workflows.test.js` runs the three workflows under the `essential` profile, before and after reopening.

**Cost against phase 4**, medians of interleaved runs:

| Measure | Before | After |
|---|---|---|
| `litegraph.mini.js`, gzip | 416 KB | 438 KB |
| Load in Node | 255 ms | 293 ms |
| 1,000 Multiply nodes, one step | 2.8 ms | 2.9 ms |
| 1,000 Operation nodes, one step | 2.1 ms | 2.2 ms |

Add and Round cost about 3.2 ms per 1,000 nodes, a little more than Multiply. Step times vary by about 0.5 ms between runs.

## Left open

- **Number stops at 0**, as recorded in [phase 4](2026-12-23-node-baseline-pilot.md#left-open).
- **The example editor offers every pack.** The contracts say the standard editor offers Essential and Extended. Changing it hides types from its users, so it needs a maintainer's choice.
- To Number still gives NaN for text that is not a number, as before.
- Extended, specialist, demo and compatibility types are phase 6.
