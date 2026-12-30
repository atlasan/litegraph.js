# Node-base compatibility consolidation after parallel work

> **Date** 2026-12-10 · **Kind** plan · **Status** proposed · **Base** `LG/dev` @ `15a53431`

Finish compatibility stabilization without discarding the useful node-base repairs or repeating parallel work. This is the current ordering of the [December 8 detailed proposal](2026-12-08-node-base-compatibility.md), informed by the [original audit](../audits/2026-12-08-node-base-compatibility.md) and [current reconciliation](../audits/2026-12-10-node-base-compatibility-follow-up.md). The earlier proposal retains worked alternatives and regression requirements; this one supersedes its ordering and stale acceptance assumptions.

## Guiding decisions

| Class | Treatment |
|---|---|
| **Necessary / must retain** | Script permissions; stale-request/callback suppression; disposal on removal; actual wrong-output/index/math repairs; accepted editor values; correct publish-before-event behavior. Do not restore broken behavior to match old traces. |
| **Compatibility work that must be resolved** | Supported callable methods removed, deliberate message decoding changes, useful held results/session lifetimes, old dynamic/saved socket identity. Resolve with evidence, narrow adapters or explicit migration—not a mass rollback. |
| **Needed restructuring** | Small historical contract corpus; clear saved/transient ownership; common edit paths; category-local resource helpers; following inheritance when reviewing API changes. |
| **Policy / preference** | Last-success versus clear, graph-owned versus host-owned session, preview formatting, default dimensions and authoring selection. State the affected workflow before adding a policy or changing a default. |
| **Nice to have** | More class conversions, cosmetic naming, richer help, additional aliases and flavour-picker UI. Keep harmless work; defer more churn until compatibility acceptance. |

Existing type IDs, stored property names, socket names/indices, saved modes and host contracts remain the baseline. Pack flavours describe **which nodes are offered**, not **how a saved node executes**. This follows the [compatibility charter](../../docs/compatibility.md); no new runtime policy is accepted by this plan.

## Already completed in parallel

- Initial node-base merge and clean-clone CI; initial nunuStudio re-vendor acceptance, including its recorded timing/retry limits.
- Host seams D4 (graph-aware palette), C6 (seedable new IDs), C5 (replacement dropped-link warnings).
- Pack flavours B5, including host/user precedence, tunings and preserved registration/load behavior.
- A fresh earlier 273-type comparison and a historical Script C output/link probe. Promote these to acceptance fixtures; do not redo the broad catalog research first.

Keep these implementations and their records. Follow-up integration checks should be triggered by relevant new changes, especially shaders, rather than treating H4/C5/C6/D4/B5 as missing. Coordinate with the [host runtime proposal](2026-12-07-host-runtime-contract.md) without expanding this task into its entire architecture.

## Proposed work, in order

| Priority | Bounded deliverable | Acceptance / decision |
|---|---|---|
| **P0: Basics/shared compatibility fixtures** | Turn selected historical documents/traces into permanent regression cases. Cover property normalization/veto/no-op and one-step undo; File URL/native-drop and microtask cancellation; Script historical C output plus appended C input; Console default shape; Watch saved display switching and safe formatting. | Load old → edit/wire → run/stop → undo/redo → save/reopen retains the supported semantics. Assert socket/link identity, not incidental helper ownership, generated UUIDs or every old bug. Keep current fixes. |
| **P1: supported host/protocol surfaces** | Resolve NBC-1/2. Determine safe remote packet classes and the support status of WebRTC helper methods. Add adapters only where a supported workflow needs them. NBC-3 Gamepad aliases follows after checking actual consumers and old table meanings. | A real or minimal old caller works through the safe current implementation; Promise/argument contracts are preserved where promised. Restricted remote decoding and permission/stale-owner checks remain intact. Clearly document unsupported legacy paths. |
| **P1: result/session policy ledger** | For File/Selector/image and WebSocket/WebRTC, record the useful before/after workflows, invalidation/error/pending policy, Stop/restart behavior and alternatives. | Distinguish demonstrably wrong data from useful retained state. If both behaviors must remain, specify an explicit opt-in or saved marker/load rule. No speculative family of flags; no global reinterpretation of unmarked documents. |
| **P2: shader acceptance at a fixed snapshot** | Review the parallel shader implementation once its revision is ready. Test saved dynamic socket IDs/order, optional ports, generated uniforms/code, WebGL 1/2 behavior and nunuStudio host material templates. | Preserve source work; no implicit approval/merge. Repeat the relevant host suite after this change. Constructor success and historical pre-shader CI do not establish shader compatibility. |
| **P2: narrow ownership/refactor cleanup** | Consolidate actual duplicate helpers within a category after tests exist. Follow inherited APIs. Document readiness, configure, start, stop and removal as distinct phases. | No supported method disappears merely because its owner moves; old resources cannot publish after detach. Do not require one base class or lifecycle abstraction for scalar, shader, audio and network nodes. |
| **P3: optional presentation/discovery polish** | Titles/help, optional aliases, styles/default sizing or flavour-picker UI in separate small changes. | Preserve existing document sizes/positions and data contracts. Presentation alone does not justify renaming or moving persisted ports. |

## Compatibility boundaries that should stay explicit

- **Script C:** the optional input correction is sensible. Preserve old saved output C and its links; never silently reinterpret that output as an input. An old document round-trip already passed in the review.
- **Ports versus geometry:** the original comparison found unchanged default input/output names/types/order and modes across 273 constructors. Only Array Length's fresh default width moved its output anchor by about eight pixels. This does not justify resetting saved node sizes or standardizing all layouts.
- **Remote decoding:** an explicit safe decoder adapter is preferable to reinstating arbitrary `LiteGraph[object_class]` constructor lookup. Unknown classes can remain plain data when that is the supported contract.
- **Stop versus removal:** detaching resources on removal is required. Closing a session on ordinary Stop can be correct for graph-owned resources; host-persistent sessions need a demonstrated use case and an explicit owner/policy.
- **Pack flavours versus disabled packs:** hiding a node from creation surfaces must not make an existing saved node missing, disable its execution or modify its JSON. Current code/tests and the headless execution/save probe support this boundary. Do not use a flavour as a compatibility mode or capability guarantee.
- **Replacement warnings versus migrations:** C5 improves visibility when links are dropped. It does not repair slot mappings or replace old-document tests. Root aggregation of nested reports remains separate host work.
- **Seeded IDs:** a host-supplied source affects new IDs only. Existing saved IDs stay intact; generated ID samples should not be frozen as evidence of stable socket semantics.

## Validation and handling

The original review ran 16 suites / 148 source tests. The parallel reconciliation reran seven suites / 92 tests at this head; these overlap and should not be summed as unique coverage. Existing full CI and nunuStudio results are linked historical records with explicit revisions and limits. New tests are needed for whichever proposed change is implemented, rather than a blanket claim that all nodes/hosts passed.

For later runtime fixes: run focused regression/host checks and `npm run check`; preserve other worktrees and unrelated changes. Leave implementation uncommitted unless requested. Before a later authorized integration, run clean-commit local CI under the repository workflow. No tracked milestone bundle refresh is part of this stabilization proposal.

This task delivers the audit, proposal and indexed evidence. Runtime fixes, migration choices and commits remain later work.

## Open decisions

1. Which reachable node helpers/statics are supported host APIs? The tested nunuStudio integrations do not demonstrate every possible caller.
2. Which safe non-MIDI remote object decoders are required, and who registers/owns them?
3. Which retained-result and persistent-session workflows are useful enough to support alongside the corrected behavior?
4. What is the fixed shader revision for final saved-port/codegen/host acceptance?

## History

- 2026-12-10: completed proposal after reconciling host seams, pack flavours and downstream acceptance. Supersedes the December 8 proposal's ordering; implements no runtime change.
