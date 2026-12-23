# Node baseline phase 8: compatibility and release readiness

> **Date** 2026-12-23 · **Kind** execution · **Status** implemented · **Base** `LG/dev_node_baseline` @ `d470820b` · **Plan** [Node baseline and pack authoring](../plans/2026-12-22-node-baseline.md) · **Contracts** [Invalid data and compatibility](../plans/2026-12-22-node-baseline-contracts.md#invalid-data-and-compatibility)

Graphs saved by 0.18.3-rc.4 load and save without a loss for every built-in type, in a browser, in Node.js and with packs switched off. Firefox and Node.js give the same results. What no check covers is listed in the [compatibility charter](../../docs/compatibility.md#what-is-not-verified).

## Changes

- **All-types document:** `tools/node-documents.mjs` builds a graph with one wired node of every type. `tools/fixtures/node-documents/0.18.3-rc.4.json` is the one the published rc.4 bundle saved: 275 nodes, 418 links. It is never regenerated; a new release adds its own.
- **`tools/tests/node-documents.test.mjs`** loads it with and without a browser, saves it twice, upgrades it twice, and opens it under the `empty` profile. A cancelled and a locked profile change must leave the document as it was. The same double save runs on 57 examples and older fixtures.
- **Browser against Node.js:** `check:execution-parity` runs `tools/node-results.mjs` in both hosts: 140 types on fixed inputs, with every saved operator, and their worked examples.
- **Compatibility charter:** what is kept for built-in nodes, and what is not verified. A test fails when the inventory marks a pack that the page does not name.
- **Faster registration:** see the cost below.

## Faults found and fixed

| Fault | Effect | In rc.4 too |
|---|---|---|
| A placeholder took the saved inner graph of its missing type for a live one | A graph with a Shader Graph node did not load when that pack was missing or off | yes |
| Crop Image and Fade Images made a canvas when added | A graph with one did not load in Node.js | yes |
| A cancelled reload was noticed only when a profile switched nodes off | Bringing nodes back reported success with the nodes still off | no |
| The JSON Editor fits itself to its controls on every change | A saved size was lost on load | yes |
| The default code of `audio/script` came from the text of a function | Minified bundles and Bun saved another text | yes |
| A bundle loaded after an older one failed with `defineNodeType is not a function` | The cause was hard to see; the message now names it | new |

## Verification

| Check | Result |
|---|---|
| Lint, build, strict type consumers, package check, classic script | pass |
| Jest | 2,173 passed, 2 todo |
| node:test integration | 286 passed on Node.js, 286 on Bun |
| Firefox smoke (`LG_BROWSER_SMOKE=require`) | 50/50 |
| Execution parity | 5/5, and 140 node types with the same results |
| `check:shaders` | pass |
| ComfyUI probes | schema 79/79, no content difference in 41 files |
| Upgrades applied twice | 1 offered (JSON Parse), none the second time |

- The stages of `check` ran separately on Node 22, on the working tree.
- **Clean clone:** `ci:local --full` ran on the phase 7 commit: `d470820b`, Jest 2,172, integration 274, browser 50/50, parity 5/5, audit without findings, packed install on Bun and Node.js. It failed one Bun test, for the default code and last digit described here; both are fixed. The ComfyUI probes were skipped there and ran separately, see above.

- **Going back to rc.4:** its bundle opened a graph with all 349 types saved by this version. Every node, value and wire was kept, also after opening the result here again. Two things differ, and are faults of rc.4 fixed here: it resets the size of a JSON Editor, and renames the output of an unnamed Shader Uniform.
- **Old spelling:** subgraph slots in two of the oldest fixtures write "any type" as `""` or `0`, and as `"*"` from the second save. They mean the same; the test allows that and nothing else.
- **Last digits:** Firefox, Node.js and Bun may differ in the last digit of functions such as `cos`. The comparisons allow a few parts in 10^14.

## Cost against 0.18.3-rc.4

Medians of 12 interleaved runs on Node 22. The rc.4 bundle has 249 types, this one 323.

| Measure | rc.4 | Before this phase | Now |
|---|---|---|---|
| Load and initialize | 419 ms | 544 ms | 276 ms |
| The same, processor time | 579 ms | 775 ms | 347 ms |
| `litegraph.mini.js`, gzip | 387 KB | 468 KB | 468 KB |

- **Why:** registration copies about 150 methods onto each class, one property at a time. V8 made a new hidden class for each. Classes that extend `LGraphNode` now skip the copy, and the others are switched to a hash table first.
- **Running** 1,000 nodes shows no difference in Node.js or Firefox.
- **Firefox** never had the cost: the copy itself takes 17 instead of 30 ms, which does not show in the load time.

## Merge with `LG/dev`

`LG/dev` @ `87c72d04`, with the [interop](2026-12-23-interop-react-flow.md) work, was merged into the branch as `d527af63`. Both sides are kept.

- **Found while merging:** graphs of other editors did not follow a host policy. Ctrl+V and the dialog pasted while pasting was locked, and Replace graph would have emptied a graph where creating nodes was locked. They now ask first, and say why they refuse.
- **Clean clone of the merge commit**, `ci:local --full`:

  ```
  Local-CI: pass d527af6 node22.23.4 jest 2226/2228 int 287/287 browser 53/53 execution parity 5/5 snapshot ok audit 0 pack bun 11/11, node 11/11 comfy skip bun 287/287
  ```

  The two Jest tests that did not run are the known todo entries.
- **Run separately on the merged tree:** `check:shaders` passes; ComfyUI probes 79/79, no content difference in 41 files.

## Left open

- **The example editor offers every pack**, although the plan says Standard should offer only Essential and Extended. This needs a maintainer's choice.
- Items that need hardware, services or other browsers are in the [compatibility charter](../../docs/compatibility.md#what-is-not-verified).
