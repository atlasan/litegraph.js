# Node baseline phase 4: pilot nodes and invalid data

> **Date** 2026-12-23 · **Kind** execution · **Status** implemented · **Base** `LG/dev_node_baseline` @ `93a23803` · **Plan** [Node baseline and pack authoring](../plans/2026-12-22-node-baseline.md) · **Decision** [0015](../memories/decisions/0015-invalid-data-policy.md)

Six nodes prove the design before whole families are converted: Multiply (new, declarative), Operation, Clamp, Number, Sequence and JSON Parse (manual, now with full definitions).

## Changes

- **Invalid data** (`src/invaliddata.js`): `recover`, `fallback` and `stop`, resolved from node, graph, host and setting. Nodes use `getValidInput` and `reportInvalidData`. Events, diagnostics and optional `valid` and `error` outputs report it. [Guide](../../docs/guide.md#invalid-data).
- **Multiply** (`math/multiply`) shares its operator with Operation. Search finds it first as multiply, product, times, `*` and `×`.
- **Clamp** has inputs and controls for its limits. **JSON Parse** has `on_invalid`, `fallback` and the optional outputs `failed`, `valid` and `error`. **Operation, Number and Sequence** behave as before; only their definitions are new.
- **Upgrades:** `static upgrades`, `graph.getNodeUpgrades()`, `graph.upgradeNodes()` and a node menu entry.
- **Inventory:** older Clamp and JSON Parse nodes are captured as an old graph loads them.

## Findings

- **Saved values under a wire.** While a wire drove a bound input, the incoming value replaced the saved property at run time. The local value came back on disconnect, but a fallback could not read it. Declarative nodes and Clamp now read the wire directly. Other nodes are unchanged; `getLocalInputValue` reads the saved value for them.
- **Old Clamp nodes.** Added controls would have left two loose rows on a node saved with one. `NodeDefinitions.dropLooseControls` removes them on load.
- **Class help.** Moving help into `static def` removed `constructor.desc` and `usage`, which older hosts read. Registration now fills them in.
- **`math/multiply` in a fixture.** The `sa-subgraphs` test documents use a host type with that id and ports `a` and `b`. Such a document now gets this node when its own pack is absent, and its ports do not match. The golden test removes the type first, so its frozen snapshots stay. The nunuStudio and WebGLStudio sources do not use the id.
- **JSON errors quote the text.** The engine's message can hold private data, so only the position is reported.

## Verification

| Check | Result |
|---|---|
| Lint, build, strict type consumers, package check, classic script | pass |
| Jest | 2,072 passed, 2 todo |
| node:test integration | 262 passed, none failed |
| Firefox smoke (`LG_BROWSER_SMOKE=require`), with a new search-to-disconnect scenario | 48/48 |
| Execution parity | 5/5 |
| Inventory | 276 types, no differences for the 275 older ones |

- The stages of `check` ran separately, with independent ones in parallel, on Node 22. This is not a clean-clone `ci:local` run, which is still needed before a merge.
- The first full run failed on the inventory capture of Clamp, a stale settings page, the missing class help and the fixture above. All were fixed before the run in the table.
- **Cost:** 1,000 executing nodes took about 2.5 ms per step for Multiply and 1.9 ms for Operation, so about 0.6 µs more per node. Invalid data on every step costs the same as valid data. Clamp measured 2.6 and 3.5 ms in two runs. It was not compared with the version before this change.

## Left open

- **Number stops at 0.** Its control does not go below 0 until `min` is lowered in Details. The default is part of the frozen baseline, so changing it for new nodes needs a maintainer's choice.
- Clamp's `in` has no control of its own: a disconnected Clamp publishes nothing, as before.
- Other built-in nodes keep their handling of invalid data until their family is reviewed (phases 5 and 6).
