# Independent RC0 functionality and completion review

> **Date** 2026-12-11 · **Kind** audit · **Status** final · **Base** `LG/dev` @ `ffc8b58c`; `nunu_litegraph` @ `d9dc5d645`

A fresh source-first review by a coding agent, separate from the preceding acceptance conclusion: read the owning code, inspected the actual clean-clone report and emitted artifacts, reran focused checks, and exercised previously uncovered API paths. Scope is node-base functionality, versioned compatibility, host integration and publication state; this is not an exhaustive audit of every engine subsystem.

## Findings

| ID | Priority | Finding | Evidence | Since |
|---|---|---|---|---|
| R1 | P1, required compatibility fix | **Host behavior definitions escape profile adoption.** The instance graph can save a chosen legacy/current profile while its canonical shared/local definition remains unmarked. Instantiating that saved behavior later requires another choice or fails in unattended playback. | Host `ObjectLoader.js:515` copies `Program.behaviors` verbatim; `Program.js:802` saves it verbatim; `LiteGraphScript.js:549–551` copies the local definition; `BehaviorGraph.js:183–191` recreates from `definition.graph`; `LiteGraphScript.js:267–271` uses it at initialization. Reproducer below. | Source persistence fixed in host `e328fd3ec`; [RC1 production acceptance](../executions/2026-12-12-rc1-closure.md) also verifies actual save/reopen and fresh exported playback. Originally affected unmarked definitions; newly authored marked definitions were unaffected. |
| R2 | P1 for shipping the host; existing distribution gap | **Tracked host editor/runtime output is not the tested RC0 source build.** The tracked `docs/editor` editor and runtime lack the LiteGraphScript/profile integration. Existing browser checks compile fresh files in memory, so their success does not verify those tracked distribution files. | Host `test/webpack.test.js:4–6`; `ProjectExporters.js:78–87` copies the runtime at `Global.RUNTIME_PATH`; artifact fingerprints below. | Closed by the [RC1 production acceptance](../executions/2026-12-12-rc1-closure.md): clean publication build, real NSP save/reopen and exported ZIP playback, plus 23 runtime cases against static output. Original RC0 tags remain fixed. |
| R3 | P2, needed ownership restructuring | **`configure(..., true)` can orphan old resource owners.** Skipping `clear()` also skips teardown, but `_nodes` is still reset; the old node remains in `_nodes_by_id` and attached to the graph. `releaseResources()` traverses only the replacement node list and cannot reach that old transport. | `src/lgraph.js:3034–3036`, `3091–3092`, `105–124`; direct counter result below. | Fixed by [RC1 kept-configuration retirement](../executions/2026-12-12-kept-configuration-retirement.md); the original bug predated RC0. |
| R4 | P3, evidence clarity | The test named “including validated/off paths” does not actually select Loader.OnOpen=`off`; its `_configureOpened` call follows the default repair path. | `test/compatibility-policy.test.js:31–39`. A fresh direct probe explicitly forced `off` and confirmed atomic refusal, so this is a coverage-label gap, not a reproduced functional failure. | Fixed in RC1: the existing test explicitly selects the off branch. |

Host source evidence is pinned to [the reviewed host revision](https://github.com/atlasan/nunuStudio_LiteGraph/tree/d9dc5d64557812bd279590b8d382b63039253af6/source). The companion [host review](https://github.com/atlasan/nunuStudio_LiteGraph/blob/92b05c54de3123aedc9b49433de9e6fefaea1f99/source/lib/litegraph/RC0-REVIEW.md) and [closure proposal](../plans/2026-12-11-rc0-review-closure.md) separate required fixes from release packaging and optional hardening.

## Functional state

| Area | Assessment |
|---|---|
| LiteGraph package, builds, types and optional-dependency boundary | Verified at source tag `d1fdc9ee`; current `ffc8b58c` adds documents only. The actual full clean-clone report is pass, including audit 0, packed Node/Bun consumers, ComfyUI and Bun. |
| Shared metadata/import policy | New graphs use current; explicit saved markers win; ambiguous affected graph documents require a choice; future markers refuse. Root/nested/linked core graphs pass the focused cases. |
| Session and output adapters | Covered Stop/removal/disposal and Selector/Property Reader/Image policies pass; required decoder, routing, permission and stale-owner fixes remain. R3 limits the blanket claim for the alternate `keep_old` API path. |
| Gamepad metadata | Fresh input-authoring cases pass, including original metadata meanings, optional hat indices and unchanged native edges. |
| nunuStudio direct script imports | Choice, cancellation and mixed policies are covered by the prior host checks; fresh static checks pass. R1 concerns canonical behavior definitions, a different source of graph documents. |
| Host shader/material/texture functionality | Prior evidence verifies 145 distinct cases (93 initial passes plus 52 isolated reruns), not one uninterrupted 145/145 run. This review does not relabel or repeat that broad run. |
| Host shipped/editor export artifacts | Not closed for the current source; R2 must be resolved at a host publication milestone. A fresh development-server runtime is not proof of the tracked export payload. |
| Git and parallel work | Remote source branch/tag and host branch/tag match the recorded commits. Existing RC0/checkpoint tags and the separate shader work are preserved. |

## Fresh verification and counterexamples

The focused command passed **60 tests across five suites**:

```sh
npm test -- --runInBand test/compatibility-policy.test.js test/session-policy.test.js test/output-retention-policy.test.js test/input-authoring.test.js test/network-compatibility.test.js
```

Host `node test/static/check.mjs` exited 0 without changing its baseline. The code at the release source and current source branch differs only by the four publication documents. The committed browser vendor matches SHA-256 `505d444226af79f6ccda1cd116dd958495d9b91de224866dbb423b35a6916b27` in both repositories. The actual clean-clone summary remains:

```text
Local-CI: pass d1fdc9e node22.23.4 jest 1642/1642 int 224/224 browser 38/38 execution parity 5/5 snapshot ok audit 0 pack bun 11/11, node 11/11 comfy 79/79 bun 224/224
```

**R1 API counterexample.** Use the actual host `instantiateBehavior` and vendored `LGraph` with a version-1 shared behavior whose graph contains an unmarked `logic/selector`. Resolve legacy when configuring its instance, serialize the instance, and copy `program.behaviors` exactly as `Program.toJSON()` does. Reopen the marked instance, then configure the fresh graph returned by `instantiateBehavior`. Observed:

```json
{"choices":1,"instanceProfile":"legacy","savedInstanceProfile":{"version":1,"profile":"legacy"},"savedDefinitionProfile":null,"reopenedInstanceProfile":"legacy","reopenedBehaviorStart":"compatibility-required"}
```

This is an API-level reproduction of the persistence gap, not a claim of a newly performed full editor/export UI run. **[I]** The same unmarked canonical definition reaches `createGraph()` during host behavior initialization; unattended playback has no editor prompt to supply the missing choice.

**R3 resource counterexample.** Add a WebSocket node with a controlled owned socket, configure an empty graph, then await `releaseResources()`. Observed:

```json
{"keep_old":false,"nodeCount":0,"lookupStillFindsOld":false,"oldNodeStillOwnsGraph":false,"transportCloses":1}
{"keep_old":true,"nodeCount":0,"lookupStillFindsOld":true,"oldNodeStillOwnsGraph":true,"transportCloses":0}
```

**R2 artifact inspection.** These are hashes of files actually present, not inferred from timestamps:

| Host artifact | SHA-256 | Observed integration |
|---|---|---|
| `source/lib/litegraph/litegraph.mini.js` | `505d444226af79f6ccda1cd116dd958495d9b91de224866dbb423b35a6916b27` | RC0 policy and owner-disposal implementation present |
| `docs/editor/files/runtime/nunu.min.js` (tracked) | `9abf16b4d0b4f966273b34b934b730b13fef3ac3788214322c690ba18bfbf708` | No `LiteGraphScript`, `litegraph_compatibility` or `releaseResources` identifiers |
| `docs/editor/bundle.js` (tracked) | `317245b747fa0a74e5862c177013a6a9aeb3278dde83e42d388cdba03a3c480a` | Same integration identifiers absent |
| `dist/nunu.min.js` (local ignored output) | `31e6046d83049b56b66643b458109411597b44bcd6ee784dffaeb6073f61557b` | LiteGraphScript present, RC0 policy/owner-disposal identifiers absent |

The tracked output last changed in `4548bed05`; these files are not regenerated by the in-memory browser suite. This review did not execute those browser-only bundles in a real browser; minimal Node VM loading lacked required DOM globals and is not treated as a browser failure.

An explicit Loader.OnOpen=`off` probe returned `{ok:false, reason:"compatibility-required", preserved:true}`, qualifying R4 appropriately. No runtime source, fixtures, baselines, assertions or generated output were changed for this assessment. Physical hardware and remote-service acceptance remain outside the bounded source checks, not newly invented release blockers.

## Verdict

**The review is complete; full integration closure is not.** Keep the verified RC0 source checkpoint and needed fixes. R1 must be repaired before claiming all historical host behavior graphs survive save/reopen/export with one saved choice. R2 is a host distribution/publication gate, distinct from the valid source-integration result. R3 is pre-existing ownership debt to address deliberately without silently redefining `keep_old`. R4 is optional proof clarity. Follow the [closure proposal](../plans/2026-12-11-rc0-review-closure.md); preserve existing tags and use a successor candidate for executable fixes.
