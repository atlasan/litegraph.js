# Node-base compatibility review after parallel integration

> **Date** 2026-12-10 · **Kind** audit · **Status** final (current-state reconciliation) · **Base** `LG/dev` @ `15a53431`

This completes the [December 8 compatibility audit](2026-12-08-node-base-compatibility.md) against the parallel work now integrated. **Retain the necessary fixes and additive host seams. Concentrate follow-up work on supported callable surfaces, explicit result/session policies and historical workflow fixtures.** No broad rollback, default socket redesign or further class-style rewrite is justified.

The detailed before/after evidence and NBC-1–NBC-8 remain in the earlier audit. This record updates their present applicability and avoids recommending work that other tracks already completed. The current [consolidation proposal](../plans/2026-12-10-node-base-compatibility-consolidation.md) supersedes the earlier proposal's ordering where parallel work changes it.

## What was checked now

- Current head, working-tree changes and the integrated commits after `46e86409`: host seams in `6df2f8f5` / merge `2263dcc3`, pack flavours in `66243274` / merge `ec7212ad`, and their verification records.
- `git diff --name-only 46e86409..15a53431 -- src/nodes src/lgraphnode.js` is empty. The reviewed node implementations and shared node setter/reader implementation have not changed. The original 273-type before/after comparison therefore still applies to those constructors; it was not rerun or relabeled as a new browser/host acceptance run.
- Read the [nunuStudio node-base check](../executions/2026-12-08-nunustudio-node-base-check.md), [host-seams execution](../executions/2026-12-09-host-seams.md), [pack-flavours execution](../executions/2026-12-09-pack-flavors.md), their new tests, and the changes to core, palette, search and pack registry.
- Reran seven current source suites: `host-seams`, `pack-flavors`, `packs`, `basics-lifecycle`, `node-base-contracts`, `network-authoring`, `input-authoring`: **92/92 tests passed**. The earlier review ran 16 suites / 148 tests on its recorded snapshot. These are separate runs with overlap, not 240 distinct tests.
- A small additional headless connected-runtime probe hid a registered pack with a flavour, loaded its node from a document, executed it to output 7, and serialized its original type. It passed. This checks execution/save behavior beyond the flavour test that asserts construction.
- Read-only inspection confirmed unfinished shader work remains in the separate node-base checkout. That implementation has not joined this head and is not approved by this audit. Its own recorded tests/changes must be reviewed at a fixed revision before integration.

No runtime edits, dependency changes, commits, merges or tracked-bundle refresh were performed. Existing parallel work was preserved.

## Reconciliation with parallel work

| Parallel work | Current evidence and compatibility boundary | Disposition |
|---|---|---|
| nunuStudio re-vendor acceptance H4 | The December 8 record reports 141/142 browser tests on the first run, then the failing timing case passed twice in isolation. Later host-seam and flavour records report 142/142 with their respective builds. | Initial acceptance is **completed with the recorded limits**. Do not propose repeating it as unfinished baseline work. Repeat when shader/runtime changes warrant it. This does not prove that every external host uses no removed method. |
| D4 graph-aware palette filter | `palette.list/groups/searchGroups({graph})` and `acceptsInGraph` separate shader/script graph discovery. | **Keep: additive host seam.** A discovery filter must not reinterpret a saved node. Global search behavior versus graph-kind eligibility remains a separately recorded boundary, not a reason to redo D4. |
| C6 seedable IDs | `setIdSource` supplies new IDs; existing saved IDs are not rewritten. Prior source is returned and random UUIDs remain the fallback. | **Keep: useful optional facility.** Default constructors remain random unless a host explicitly supplies a source. Do not mistake changed UUID samples for port identity migration. |
| C5 dropped-link warnings | Replacement reports existed; the added warning exposes cases where mappings lose links. Nested replacement events are still local to their subgraphs. | **Keep: needed observability.** Warning/reporting is not a migration or a repair of the lost link. Stable port maps and old-document assertions are still necessary. Do not implement C5 again. |
| Pack flavours B5 | Default `all`; host/user selections govern palette, search and Add Node offerings. Hidden packs remain registered; the current probe verifies load/execute/save. `is:all` can lift definition filters. | **Keep: deliberate authoring preference with a preserved runtime boundary.** It is distinct from an execution mode, supported-runtime capability, sandbox or versioned compatibility policy. Do not repurpose flavours to fix NBC-1/4/5. |
| Active shader work | Separate checkout has uncommitted `glshaders.js`, declaration, test/probe and record work. | **Separate pending review.** Preserve it. Review dynamic port identity, codegen and host material contracts on its eventual revision; this review is not an implicit merge or approval. |

## Current finding status

| Finding | Status at `15a53431` | Next action |
|---|---|---|
| NBC-1 remote object decoding | Same confirmed instance-to-plain-data change for non-MIDI classes. Restricted decoding remains defensible. | Establish supported safe host decoders and upgrade guidance; retain the restricted default. |
| NBC-2 WebRTC helpers | Same removed `handleOffer/handleAnswer` and changed channel argument. The measured nunuStudio integration does not demonstrate a caller of those methods. | Classify supported API and real callers before adding thin adapters; preserve Promise completion if supported. |
| NBC-3 Gamepad statics | Same nine removed reachable class fields; no reproduced supported consumer. | Lower-priority compatibility decision, not a blocker that warrants reverting native gamepad fixes. |
| NBC-4 Stop/session lifetime | Same confirmed WebSocket close-on-Stop change. | Keep removal safety; document and exercise actual persistent-session versus graph-owned-session requirements. |
| NBC-5 output retention/invalidation | Earlier node policies unchanged. Some are correctness fixes, others require workflow-specific acceptance. | Separate wrong-invocation values from useful hold-last state; avoid a universal clear/sentinel rule. |
| NBC-6 File scheduling | Same synchronous-to-microtask start difference; request ownership fixes remain. | Promote edit→remove/stop and observer timing traces into permanent acceptance where required. |
| NBC-7 compatibility corpus | New host/flavour tests improve adjacent contracts but do not replace old/new saved-node workflows. | Add a small versioned corpus, starting with Basics/shared edits; reuse existing probes rather than repeat the inventory investigation. |
| NBC-8 style/refactor separation | Still a recommendation for future changes. BaseServer's inherited `restartServer` remains a positive example of restructuring without API removal. | Keep behavior-neutral style work separate and optional. |

## Verdict

The compatibility work is now concrete and bounded. The series preserved the compared default ports and modes, and the newer host/discovery additions have both focused tests and recorded integration evidence. Remaining concerns are **targeted compatibility decisions and coverage gaps**, not evidence that the whole node-base effort was misguided. The next proposal prioritizes old workflow acceptance and narrow supported adapters, preserves parallel work already done, and defers optional styling and broad lifecycle abstraction.
