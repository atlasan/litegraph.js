# Node baseline phase 7: discovery and teaching

> **Date** 2026-12-23 · **Kind** execution · **Status** implemented · **Base** `LG/dev_node_baseline` @ `5a31e9d9` · **Plan** [Node baseline and pack authoring](../plans/2026-12-22-node-baseline.md) · **Contracts** [How to teach it](../plans/2026-12-22-node-baseline-contracts.md)

Search, the palette, Add Node and the wire suggestions now follow one rule for which nodes they offer, and show the same names and descriptions. A tutorial builds one node pack in both styles. Number is signed by default.

## Changes

- **One offering rule:** `NodeSearch.offering({graph, canvas, query})`. It takes the node profile, the graph type, hidden types and what the host can run. The four surfaces use it; `NodeSearch.search()` called from code is unchanged.
- **Types the host cannot run** are left out of search and Add Node, as the palette already did. `is:unsupported` finds them and `LiteGraph.Search.ShowUnsupported` lists them.
- **Descriptions:** Add Node and the wire suggestions show listed names with a tooltip. Socket cards say what the slot is for (`LiteGraph.Node.TooltipSlotHelp`). Details shows every property description of the definition.
- **Number:** `min` now starts at the lowest safe integer instead of 0. `unsigned` keeps the value at 0 or above. Search also offers Integer, Unsigned Number and Unsigned Integer: these are presets of the same type, so no new type ids are saved.
- **Teaching:** [Build a node pack](../../docs/node-packs.md) and [`apps/node-pack/`](../../apps/node-pack) hold Multiply, Calculate and Any Event, described and as classes, with one manifest, graph and set of tests. The pack loads only on its own page, so the editor's search still shows one Multiply.
- **Node reference:** `docs:nodes` writes a section per node with aliases, slots, settings and examples.

## Faults found and fixed

| Fault | Effect |
|---|---|
| The four surfaces each had their own filter | Search and Add Node listed types that could not run; the palette did not |
| Wire suggestions showed type ids | The names differed from every other surface |
| A search preset wrote properties directly | The node's own checks did not run, so a control kept old limits |
| A wire suggestion with preset inputs added them as outputs | The new node had the wrong slots |

## Compatibility

- Saved Number nodes keep their saved `min`. One saved without `min`, from before that setting, can now go below 0.
- Two execution snapshots changed, only in Number's `min` and `unsigned`.

## Verification

| Check | Result |
|---|---|
| Lint, build, strict type consumers, package check, classic script | pass |
| Jest | 2,171 of 2,172 passed in the parallel run, 2 todo; the other passed alone |
| node:test integration | 274 passed, none failed |
| Firefox smoke (`LG_BROWSER_SMOKE=require`) | 50/50, including both new steps |
| Execution parity | 5/5 |
| `check:shaders` | pass |
| Generated settings and callback pages | no drift |
| Inventory | 349 types, 0 problems |

- **Same nodes everywhere:** in Firefox, search, the palette and Add Node offer identical lists for no profile, Standard, Essential and all: 314, 195, 153 and 314 types. Searching "Multiply", "product" and `*` puts `math/multiply` first in search and in the palette; Enter in search creates it. The palette leaves out subgraph inputs and outputs, which are added from their subgraph.
- **The example pack** opens in both styles in Firefox and gives 42 and 21, and the event reaches the last node.
- **Reruns.** The Jest failure is a timing limit (a hover under 1 ms) that measured 7.6 ms while other programs kept the computer busy. The first smoke run stopped at the example pack step, which waited a fixed 100 ms in a background tab. It now waits for the result, and the whole smoke run was repeated.
- The stages of `check` ran separately on Node 22. This is not a clean-clone `ci:local` run, which is still needed before a merge.

**Cost against phase 6:** `litegraph.mini.js` grows from 465 KB to 468 KB with gzip. Load time was not measured again.

## Left open

- The example editor offers every pack, although the plan says Standard should offer only Essential and Extended.
- Phase 8: compatibility and release. It includes the load measurement on a quiet computer that [phase 6](2026-12-23-node-baseline-remaining.md#verification) left open.
