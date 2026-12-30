# Node baseline phases 1 and 2: inventory and authoring paths

> **Date** 2026-12-22 · **Kind** execution · **Status** in progress · **Base** `LG/dev_node_baseline` @ `cd305181` · **Plan** [Node baseline and pack authoring](../plans/2026-12-22-node-baseline.md)

Phase 1 accounts for every registered type and freezes what saved graphs rely on. Phase 2 adds the declarative way to write a node beside the manual one, with one definition for both. No existing node, default, saved format or tracked bundle changed.

## Changes

- **Inventory.** `tools/node-inventory.json` gives each pack a tier and a disposition, with exceptions by type. `tools/node-inventory.mjs` reconciles it with the full Node.js bundle and with the literal registrations in `src/` and `apps/editor`.
- **Behavior capture.** `tools/fixtures/node-baseline.json` holds slot order, names and types, property defaults, widgets and mode for the 275 types, taken before any source change. For 73 of them it also holds results on fixed inputs, for each saved operator, and after the wires stop carrying a value. Additions pass; a removed, renamed, retyped or reordered part fails.
- **Declarative path.** `LiteGraph.defineNodeType(type, def, methods)` in the new `src/nodedefs.js`. It makes an ordinary class whose `static def` is the definition ([decision 0006](../memories/decisions/0006-node-metadata.md)).
- **Checks for pack authors.** `LiteGraph.checkNodeDefinition(type)` compares a published definition with a built node.
- **Definition fields.** `properties`, `family`, `examples` and `dynamic`; `null` or empty when undeclared.

## Findings

- **Conditional 3D math.** `litegraph/math3d` registers eight of its types only when gl-matrix is loaded first. The Node.js bundle has 267 types without it and 275 with it.
- **Outside the captured bundle.** 45 more types have a literal registration in the sources: 21 three.js, nine editor demos, six MySQL, five geometry types that wait for LiteGL, two device, one browser OSC and one debug probe. Each has a note in the inventory. Their runtime behavior was not tested.
- **Missing capabilities.** `basic/alert`, `basic/download` and `basic/file` need a browser or file access and declare no capability. The inventory marks them to move.
- **Bound controls.** Wired `0`, `false`, empty text, `null` and `undefined` take precedence and the local value returns, as the plan requires. A property set from code while its input is wired is replaced by the earlier local value on disconnect. This is existing behavior and was left as it is.
- **JSON Parse.** The capture confirms that it keeps its last result after malformed text, which phase 4 must migrate explicitly.

## Verification

| Check | Result |
|---|---|
| Before the change | Jest 1,971 passed, 2 todo |
| Lint, build, strict type consumers, package check, classic script | pass |
| Jest | 1,981 passed, 2 todo |
| node:test integration | 255 passed, none failed |
| Firefox smoke (`LG_BROWSER_SMOKE=require`) and execution parity | pass |
| `node tools/node-inventory.mjs` | 275 types, 73 with captured results, no differences |

- The stages of `check` ran separately, with independent ones in parallel, on Node 22. This is not a clean-clone `ci:local` run, which is still needed before a merge.
- The hover-time limit in `test/reroute-editing.test.js` failed once at 1.09 ms (limit 1 ms) on a heavily loaded machine. It passed in the final run and alone.
- The first build exposed a name declared in two modules, which only the joined bundles reject. It was renamed.

## Left open

- Phases 3 to 8. Invalid-data policies build on the diagnostics store, which is in `LG/dev` and not yet in this branch.
- No production node uses `defineNodeType` yet. Multiply exists only in the test until the phase 4 pilot.
