# Node-base compatibility closure review

> **Date** 2026-12-11 · **Kind** audit · **Status** final (bounded source review) · **Base** `LG/dev` @ `15a53431` plus uncommitted compatibility work

Reviewed the remaining packaged Libraries, LiteGraph introspection, Node process/system and graph-specific subgraph contracts by source inspection, controlled runtime fixtures and native WebGL checks. This supersedes the pending category-review portion of the [original handoff](../executions/2026-12-07-node-base-handoff.md), not its hardware or external-service limitations. The [execution](../executions/2026-12-11-node-base-closure.md) identifies final cumulative checks and downstream provenance.

## Findings

| # | Severity | Finding and evidence | Since |
|---|---|---|---|
| C1 | medium | Libraries Include assumed callback success; rejected manager Promises and obsolete work could publish after replacement/removal. Search retained stale results on a successful empty response. [Source](../../src/nodes/libraries.js), `test/libraries-authoring.test.js`. | Fixed uncommitted: once-only callback/Promise adapter, node-local ownership/cancellation, empty success publishes `[]`; pending/failure retains last success. Shared manager requests are not aborted by a node. |
| C2 | medium | Register exposed `load` but acted on `register`. Selector bypassed the accepted property path; registry lookups accepted inherited Object members. [Library nodes](../../src/nodes/libraries.js), [manager](../../src/librarymanager.js). | Fixed uncommitted: both action names work, registration reports before fetching any script, widget uses accepted setter, own-entry lookup; invalid `__proto__` keys are rejected while ordinary exposed dictionary prototypes remain compatible. |
| C3 | medium | Introspection published a graph reference before attachment/hydration and allowed step recursion from callback phases. [Source](../../src/nodes/litegraph_nodes.js), `test/introspection-authoring.test.js`. | Fixed uncommitted: live attachment reference, clear on removal, graph-local step guard; existing action ports and Start/Stop delegation preserved. |
| C4 | high | Containing-subgraph removal only sent Stop, so shader resources deliberately retained on ordinary Stop survived detach. Calling all inner `onRemoved` methods instead would delete saved graph interfaces. [Subgraph](../../src/subgraph.js), [shader](../../src/nodes/glshaders.js). | Fixed uncommitted with an internal resource-only cleanup seam. Disabled descendants are visited, cleanup is awaited even when a sibling owner throws, and nodes/ports/links remain for undo/reinsert. Native WebGL 1/2 and controlled async tests pass. This does not establish a new host-wide public lifecycle API. |
| C5 | medium | Sys commands used saved fallbacks for linked false/zero, published some final error data after events, lost ownership of overlapping children, and could restart before prior close. [Sys source](../../src/nodes/nodejs_only/nodejs_sys.js), `tools/tests/sys-compatibility.test.mjs`. | Fixed uncommitted: authoritative inputs, data before events, direct-child ownership, actual-close sequencing and cancellation of obsolete observers. Concurrency remains supported with `killPrevious=false`. Ordinary Stop behavior is unchanged. |
| C6 | medium | Service Manager called undefined status/event helpers. Service listing required optional adapters before its built-in fallback, used `require` in ESM discovery, misparsed fallback status text or waited forever without child_process. | Fixed uncommitted using existing category methods and built-in discovery/fallback. Status records the last adapter call result, not an operating-system health query; Windows retains immediate method-invocation reporting, while Linux awaits the adapter Promise. Actual adapter APIs and real service actions are not accepted by fakes. |
| C7 | medium | Overlapping system/process/service observations could publish obsolete results after configure/removal. | Fixed uncommitted with per-request identity and current-result checks. Last successful observations remain while pending/failing; node-created query children are canceled on detach. |
| C8 | low | Whole-class/style conversion, global hold-last flags and further palette/layout changes would expand compatibility risk without a demonstrated defect. | Deferred deliberately. Existing host seams/flavours, graph modes, saved sizes, port order and needed repairs remain. |

## Earlier compatibility findings

| Finding | Disposition |
|---|---|
| NBC-1 restricted decoders | Completed safe, explicit per-node decoder adapter; unknown classes remain plain data. No arbitrary constructor revival. |
| NBC-2 WebRTC helpers | Completed deprecated Promise adapters and no-argument channel compatibility through current guarded owners. |
| NBC-3 Gamepad statics | Completed exact historical tables/constants independently of native runtime mappings. |
| NBC-4 session lifetime | Reviewed and documented in the [result/session ledger](../plans/2026-12-10-node-base-result-session-ledger.md). Current graph-owned network Stop behavior retained. Persistent host sessions need an explicit demonstrated policy; no speculative switch added. |
| NBC-5 result retention | Measured old/current workflows and retained category defaults. Wrong-invocation values stay fixed; optional implicit hold-last alternatives remain proposed. |
| NBC-6 File scheduling | Historical File traces and permanent P0 request/cancellation fixtures cover the accepted microtask boundary. Ownership fixes retained. |
| NBC-7 corpus | Basics/shared historical corpus, targeted network/Gamepad cases, Sys constructor baseline and shader saved-port/host checks completed. A bounded corpus is not universal device/host acceptance. |
| NBC-8 style separation | Followed: narrow adapters and category helpers only; optional class/presentation restructuring remains outside stabilization. |

## Verdict

The requested source stabilization is complete with bounded acceptance. Keep the necessary behavioral repairs, compatible adapters and integrated parallel host/discovery work. The original shader topic remains untouched; its reviewed implementation is composed into the dev working tree and the actual nunuStudio checkout uses the resulting vendored build. No port migration, universal lifecycle policy, rollback, dependency addition, commit, Git merge or tracked milestone refresh is justified by this review. Physical devices, production signaling/services, a separate WebGLStudio verifier and later clean-commit integration remain distinct acceptance work, accurately listed in the execution and roadmap.
