# Node-base compatibility consolidation

> **Date** 2026-12-08 · **Kind** plan · **Status** proposed · **Base** `LG/dev` @ `46e86409`

Stabilize the node-base work while retaining its useful fixes. Resolve actual compatibility costs with small adapters, saved-workflow evidence and explicit behavior choices. Separate necessary repairs, restructuring, preferences and optional improvements so future category work is easier to assess. This is a follow-up to the [compatibility audit](../audits/2026-12-08-node-base-compatibility.md), not an instruction to revert or redesign every node.

## Context and scope

The [first node-base series](../executions/2026-12-07-node-base-handoff.md) is integrated. The fresh-build comparison found 273 unchanged default port schemas/modes; Script's optional C menu changed, one default node width changed, and Inner Slider gained a property binding. A historical Script C output/link still loads. Confirmed host-facing differences include remote class reconstruction, WebRTC helper removal, Gamepad constants and socket lifetime on Stop. See the [bounded evidence](../executions/evidence/2026-12-08-node-base-compatibility/README.md).

The [compatibility charter](../../docs/compatibility.md) remains authoritative. Decisions on [execution models](../memories/decisions/0002-execution-models.md), [node metadata](../memories/decisions/0006-node-metadata.md), [legacy support](../memories/decisions/0008-legacy-compatibility-scope.md) and [call scopes](../memories/decisions/0009-call-scopes.md) are not reopened by style preferences. The [host runtime proposal](2026-12-07-host-runtime-contract.md) is related but should not be required to repair a small callable compatibility adapter.

**In:** regression corpus; Basics/shared edit and load behavior; supported host/protocol adapters; lifetime/result decisions; boundary docs; a separate acceptance pass for the active shader work.

**Out:** blanket rollback; changing execution-model numbering or default modes; mass renaming/reordering ports; making every node pure; one universal missing-value sentinel; new mandatory node superclass/factory; general async scheduling; wholesale bundle refresh, commits or merges as part of this proposal.

## Classification and disposition

| Change class | Examples | Proposed treatment |
|---|---|---|
| **Must keep / repair concrete wrong behavior** | Permission checks, stale response suppression, resource disposal on removal, invalid slot guards, publish-before-event, actual math/loop/output-index errors | Retain. Add the smallest connected/saved-workflow regression needed. Do not add a compatibility switch that re-enables incorrect or unsafe behavior. |
| **Must resolve compatibility** | Supported callable methods removed, message-decoder behavior changed, saved dynamic slots at risk | Specify support and preserve useful behavior through an adapter or migration. A confirmed signature change alone does not prove a host uses it; state that uncertainty. |
| **Needed restructuring** | Saved/transient state separation, graph-owned resource bookkeeping, accepted editor commits, reusable category-local helpers, previous-version contract tests | Proceed in small, behavior-neutral slices after characterization. Refactors keep callable signatures or provide explicit replacements. |
| **Policy / flavour** | Hold last success versus clear, Stop versus persistent host session, strict versus legacy presentation/coercion, wording and default sizes | Decide per demonstrated workflow. Keep current behavior where no valid regression is found. If both semantics are useful, encode a deliberate opt-in/versioned policy instead of guessing on load. |
| **Nice to have** | Additional aliases, richer help, display styling, convenience controls and broader metadata cleanup | Defer until compatibility acceptance; no persisted key/port rename for presentation alone. |

This classification is not a severity ranking. A small optional feature can still break a graph if it changes an existing default; an extensive internal refactor can be low risk if its observable contract stays the same.

## Work sequence

| Priority / step | Work | Acceptance and stopping point |
|---|---|---|
| P0 — freeze the reviewed contracts | Record old/current fixture provenance and identify stable public surfaces. Keep the original constructor/port contract snapshot as a baseline, not a promise that every historical bug is permanent. | Every intentional baseline delta has an ID, reason and fixture. Record which runtime/host paths remain unverified. No more mass convention changes before this baseline is reviewable. |
| P0 — Basics/shared paths first | Characterize setter/widget/Details/dialog accepted values, veto/no-op/normalization, File microtask reconciliation, legacy optional Script C and Watch displays. Preserve current good fixes. | One edit → one undo/redo; old C output retains its index/link while new C input appends after B; wired null/undefined remains distinct from saved fallback; File edit→stop/remove cannot start stale work; load/save does not acquire duplicate resources. |
| P1 — host and protocol adapters | NBC-1/2: define safe remote decoders and supported WebRTC entry points. NBC-3: evaluate legacy Gamepad aliases. | Tests include an old host call and its replacement. Adapter forwards to the safe current owner, preserves completion/error contracts and logs deprecation once if appropriate. No adapter bypasses permissions or stale-generation checks. |
| P1 — retention/session decisions | NBC-4/5: catalogue changed hold/clear and Stop behavior using actual small workflows, starting with File/Selector/image and WebSocket/WebRTC. | Maintainer sees before/after traces, alternatives and migration cost. Retained semantics have explicit tests; a useful changed saved meaning gets a marker/load rule or compatibility setting under the charter. No blanket clear-on-missing rule. |
| P2 — validate the completed shader slice | Review the separate `glshaders.js` work after it reaches a fixed snapshot. Compare existing shader graphs, optional/dynamic sockets, generated uniforms/code and host material templates. | No saved socket moves/renames without an explicit map. WebGL 1/2 shader compile/render and host fixture results recorded separately from constructor tests. Do not infer shader correctness from this audit's catalog count. |
| P2 — resource/helper consolidation | Follow ownership APIs through inheritance; reduce genuinely repeated cancellation/cleanup code within a category. Keep constructor/configure/start/stop/remove distinct. | Old supported methods remain callable or deprecated. Multiple starts/stops, stopped removal and ignored abort callbacks behave correctly. Hoisting `restartServer` into BaseServer is not misclassified as removal. |
| P3 — optional presentation/style work | Titles, sizes, class style, extra help and formatting | Separate reviewable patch, no change to stored IDs/order/properties. Saved positions/sizes reopen unchanged. No runtime rewrite solely to satisfy a class-style template. |

## Specific compatibility choices

### A. Remote object decoding (NBC-1)

**Recommended:** retain the current restricted default and make additional reconstruction an explicit host-controlled decoder capability if required. The old wire packet can remain plain data when no decoder is installed. A safe decoder registry/adapter should be scoped to the host/pack contract, not infer authority from an arbitrary `LiteGraph` property name.

Alternatives: declare non-MIDI reconstruction unsupported with upgrade notes; or retain a narrowly allowlisted legacy decoder set for known supported packets. Do not restore unrestricted constructor lookup simply because it matches the old implementation. The regression fixture uses a harmless class and asserts instance-versus-plain-data behavior; it does not authorize arbitrary constructors.

**Before implementation:** confirm consumers and supported packet classes, choose unknown-class behavior and specify how host packs register decoders. Document JSON envelopes, channels, room filtering and event publication order. A security-motivated restriction can be necessary while still requiring clear migration guidance.

### B. Callable node methods and Gamepad metadata (NBC-2/3)

For supported WebRTC host methods, prefer `handleOffer`/`handleAnswer` wrappers over resurrecting their former implementations. Return the actual current signaling task so an old `await` still waits for the intended work. Preserve `setupDataChannel()`'s old use of an existing channel while also supporting the new explicit argument, if that form is part of the supported host API.

For Gamepad constants/tables, only add aliases after checking the old contents. The current native button table has a different purpose; assigning it wholesale to an old static name can change indexes/array lengths. Avoid warnings on every controller sample. Unsupported implementation details can be documented as such instead of promising all reflected fields forever.

Native media callbacks such as `streamReady` also need support classification before being exposed again; a shim must retain request ownership. Empty callbacks and functions' language-level `caller`/`arguments` properties do not need a compatibility layer.

### C. Result and lifetime policies (NBC-4/5)

Use a short contract table for affected nodes:

| State/change | Required question |
|---|---|
| Missing/invalid input | Is the result invalid, an identity, an empty collection, or a retained last success? Which exact sentinel/type is promised? |
| New source pending | Keep old success or clear? When is the new result published? Can an event consumer observe mismatched source/result? |
| Expected error | Retain, clear or emit structured failure? Is error output separate from a valid null result? |
| Ordinary Stop/manual stepping | Pause processing, close native session, or retain an external host service? Can callbacks publish while stopped? |
| Restart | Resume/reacquire or require an explicit load/action? Which state survives? |
| Removal/clear/clone/reopen | Always detach resource ownership; which saved configuration/runtime state intentionally survives? |

A result clearing because it belongs to the wrong invocation is a fix. Replacing a documented held value with null is a compatibility change. Preserve legitimate last-success behavior explicitly rather than calling every stale value a defect. Cleanup on removal remains mandatory; Stop is not automatically equivalent to deletion.

Prefer current graph-owned lifetimes unless a real host workflow needs something else. Do not add a family of flags speculatively. If a node-specific saved policy is necessary, specify old documents with the field absent, newly created nodes, serialization and older readers. `legacy` is not a catch-all compatibility profile for node code.

## Regression corpus

Add a small corpus of actual useful saved graphs, not a huge reflection snapshot of private fields. At least:

1. **Basics:** constants/fallbacks, persistent arrays, File URL and native drop reopen, Script old C output plus new optional C input, Console default payload shape, Watch text/tree/value switching, widget normalization/veto and one undo/redo.
2. **Data/effects:** an old held-value workflow and an invalid-source workflow; event output reads current data; mutable object/vector data stays shared or copied as documented; loop/Sequence scopes stay unchanged.
3. **Host interfaces:** supported old WebRTC calls, safe remote packet decode fallback/adapter, any retained Gamepad metadata, and socket Stop/restart behavior.
4. **Shader/host geometry:** historical node documents with optional/dedicated slots and dynamic names; codegen signatures; saved material templates; rendering evidence kept separate from schema identity.

Each fixture names its source revision, supported host/environment, asserted behavior and why that behavior is useful. Intentional changes have separate old/new expected traces and a decision reference. Freeze port identity/order and behavior, not incidental generated titles, UUIDs, helper ownership or prototype layout.

A test can assert that `restartServer` is callable without asserting which prototype defines it. A saved Script test can assert the old C output/link survives without keeping the defective “new C output” menu entry. These distinctions keep the corpus useful rather than blocking needed restructuring.

## Validation and release handling

During this proposal review, 16 source suites / 148 tests passed and comparative probes ran in disposable builds. No new full gate was necessary for runtime changes because this task changes records only. The previous clean-clone integration proof is linked in the audit; it must not be relabeled as validation of later shader work.

For a later implementation: run focused regression/host checks, then `npm run check`. Keep tracked milestone bundles unchanged unless a milestone is agreed. Leave changes uncommitted until requested; after an authorized commit and before integration, run clean-commit local CI under the repository workflow. Keep evidence for unchanged external hosts separate from mocks or stubbed construction.

## Risks and open questions

- Which node-class helpers/constants are supported host APIs versus incidental implementation details? Start with actual callers and the charter, not reflection alone.
- Are there deployed non-MIDI WebSocket object packets, and which safe decoder contracts do they need?
- Which users intentionally preserve network sessions when stopping graph stepping? A persistent session may belong to a host service rather than the node.
- Which hold-last behaviors are useful stateful operations, and which expose data from the wrong invocation?
- Does an older reader safely ignore newly saved policy metadata? Avoid inferring URL-versus-native-file identity from a filename.
- External host/device acceptance remains incomplete. The pending host runtime proposal and shader pass must coordinate on signatures and dynamic socket identity, without turning this stabilization pass into a host-framework rewrite.

## History

- 2026-12-08: proposed from the integrated-series compatibility review; no runtime fixes or compatibility decisions implemented.
