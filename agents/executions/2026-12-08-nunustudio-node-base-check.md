# nunuStudio check of the node base merge

> **Date** 2026-12-08 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `46e86409`; nunuStudio `nunu_litegraph` @ `5101ab956` · **Plan** [Host runtime contract](../plans/2026-12-07-host-runtime-contract.md), step H4

This run vendored `LG/dev` with the merged node base series (`b6e7a37`, CI record `46e86409`) into nunuStudio and ran its LiteGraph and shader browser suites. It closes the nunuStudio acceptance item in the [node base handoff](2026-12-07-node-base-handoff.md#what-remains).

- The bundle came from `npm run build` (`.lg/local-build/build/litegraph.mini.js`). The working tree had no source changes, only uncommitted plan and audit records.
- nunuStudio's `npm run sync-litegraph -- --local` copied it and recorded `46e86409` in `source/lib/litegraph/README.md`. The stylesheet was unchanged.

## Changes

- None in LiteGraph.
- In nunuStudio: the vendored `litegraph.mini.js` and the revision line in its README, both uncommitted.

## Verification

| Check | Result |
|---|---|
| nunuStudio `npm run test:static` | pass (479 files) |
| LiteGraph and shader specs: `test/e2e/litegraph*`, `shadergraph*`, `shadertexture`, `shader-examples`; 2 workers | 141 of 142 passed (19.5 min) |
| The failing test, alone: `litegraph-proving-ground.spec.mjs`, `--repeat-each=2` | 6 of 6 passed; the full proof test took 26 s and 27 s |
| Editor, by hand: open Graph Proving Ground, run it | 25 scripts load with no missing types or problems; the 24 scripts in the active scene run; the board reaches 8 of 33 without input (the rest need the input the spec drives) |

The one failure was the Proving Ground proof test at the Gate east click (`litegraph-proving-ground.spec.mjs:365`): the gate stood at -0.14 when the 5 s poll expired, instead of below -0.3. In that run the test took 1.1 min instead of 26 s, while an editor dev server and a manual Proving Ground run used the same machine. It passed twice alone, so it is recorded as a timing failure under load, not an effect of the Events ordering changes **[I]**.

The node base changes no API nunuStudio calls. The private shader fields nunuStudio reads are unchanged (see the plan's [Since the audit](../plans/2026-12-07-host-runtime-contract.md#since-the-audit)).

## Left open

- Push `LG/dev` (the merge is local), then commit the vendored bundle in nunuStudio.
- The `glshaders.js` node base pass with nunuStudio's shader fixes (plan workstream G); repeat this check after it.
- The 5 s poll for the gate under load is tight; see nunuStudio's integration audit N17.
