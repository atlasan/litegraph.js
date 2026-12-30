# Node-base compatibility closure and host cross-link

> **Date** 2026-12-11 · **Kind** execution · **Status** final (bounded, uncommitted) · **Base** `LG/dev` @ `15a53431` and `nunu_litegraph` @ `95cfdb41`, plus uncommitted changes · **Plan** [Compatibility consolidation](../plans/2026-12-10-node-base-compatibility-consolidation.md)

Completed source review and stabilization of the remaining packaged Libraries, LiteGraph introspection, Node process/system and graph-specific subgraph contracts. This closes the remaining-family review in the [original handoff](2026-12-07-node-base-handoff.md), together with the preceding [Basics/shared fixtures](2026-12-10-basics-shared-compatibility.md), [network adapters](2026-12-10-network-host-compatibility.md), [Gamepad review](2026-12-10-node-base-follow-up.md) and [shader integration](2026-12-10-shader-integration.md). The [closure audit](../audits/2026-12-11-node-base-closure.md) classifies fixes and deliberately deferred policy/style work.

## Changes and compatibility

- Libraries Include adapts callback-only hosts and native manager Promises, completes once and rejects obsolete publication. Search owns only its HTTP request, validates results, retains last success during pending/error and publishes an empty successful array. Register preserves the saved `load` action port and accepts historical `register`; ready acknowledges descriptor registration, without fetching a script. Selector respects normalization/veto and retains its previous value when selection is absent. Manager dictionaries retain their public Object prototypes while lookups use own entries and invalid prototype-setter registrations are rejected.
- Introspection exposes current graph identity on attach/reopen, clears it on removal and guards recursive graph-step entry including callback phases. Existing ports/modes and Start/Stop delegation stay.
- Containing-subgraph detach visits opted-in resource owners, including disabled descendants, and awaits async cleanup. Shader native resources and Sys direct children release without calling destructive inner interface-removal callbacks. Ordinary Stop still retains shader output; nodes, saved ports and links remain available for undo/reinsert. Existing subgraph authoring, editing, linked/function/definition and promotion contracts remain covered by their suites.
- Sys command inputs preserve linked `false`/`0`. Final output data precedes completion events. Concurrent direct children remain owned when allowed; replacement/restart waits for actual close, while configure/removal prevents stale callbacks or resurrection. An `onClose`-driven command chain waits for the completing child without attempting to kill it again. Child termination refusal is reported after other owned cleanup settles. A synchronous nested-owner failure does not hide another descendant's pending cleanup. This does not promise process-tree termination, forced killing, or that a child ignoring termination eventually closes. System/process/service observations cannot publish after supersession or detach.
- Service Manager no longer calls missing methods, restart reports its intended running state and unchanged-service status uses its last adapter result. Windows preserves immediate method-invocation reporting; Linux awaits the adapter Promise. Neither is an OS health query. Service List uses built-in child_process discovery/fallback without requiring optional manager packages; Linux discovery works in ESM, systemctl/service statuses and CRLF Windows listings parse, and missing dependencies fail instead of hanging. Live service actions were not performed.
- Sys constructor input/output order/types, property defaults and ALWAYS modes are checked against the fixed pre-review source fixture. Real process-info readiness and existing file-read/runner-security checks remain. Controlled structured logging covers cyclic data and full log payloads without writing a real log file. No dependency or runner permission was relaxed.

## Verification

| Check | Result |
|---|---|
| `npm run check` with required Firefox | Pass: 95 Jest suites, 1,609 tests, 46 snapshots; 221 integration tests; all 12 builds; strict ESM/CJS types and runtime parity; package/classic checks; 38/38 Firefox scenarios and 5/5 browser/Node execution parity cases |
| `npm run check:shaders` on the final source/bundle | Pass: native Firefox WebGL 1 and 2, pixels/codegen, feedback, repeated restoration, resize/original-context ownership, containing-subgraph detach/reinsert |
| Final affected nunuStudio host suite | Pass: all 52 existing LiteGraph cases on the exact final vendored bundle; no timeouts raised or cases skipped |
| Preceding full nunuStudio candidate | 142/142 existing LiteGraph/shader cases; identified separately below |
| Preservation/provenance | Source/test hashes match the frozen snapshot; host adapter hashes unchanged; original shader-topic hashes unchanged; both HEADs unchanged; no tracked main bundles modified |

 The preceding full host candidate passed 142/142 existing LiteGraph/shader cases at bundle SHA-256 `e3f6a5fde8b5211aea6298b7a9dfb0a6f8be92c67f9208aad112df2c75bac405`. The final bundle is SHA-256 `5351ec0c08f211a3b0448de7b0fd19526c45e29e10fb08b4bdce9fc1b454c258`, identical upstream and in nunuStudio. It passed the affected 52-case host suite and native GPU checks; the earlier 142 result is not relabeled.

Reproduce from matching working trees with installed dependencies:

```sh
# LiteGraph, Node 22:
npm run check
npm run check:shaders
# nunuStudio, after preserving other work:
npm run sync-litegraph -- --local --source "$LITEGRAPH_CHECKOUT"
npm run test:e2e -- --workers=3 'test/e2e/(litegraph|shader)'
```

Native Firefox and local subprocess/socket access are required. `LG_FIREFOX` selects an installed Firefox executable; `LG_BROWSER_SMOKE=require` prevents an unavailable browser from being counted as acceptance. No test timeout was increased or case disabled to pass this review. A service-readiness test now correctly distinguishes the required Service Manager adapter from Service List's optional adapter/fallback contract. No host tests were added or modified.

## Downstream and parallel work

The actual `atlasan/nunuStudio_LiteGraph` checkout on `nunu_litegraph` retains the uncommitted N18 material-label/stage adapter. Its [integration guide](https://github.com/atlasan/nunuStudio_LiteGraph/blob/nunu_litegraph/source/lib/litegraph/README.md) and [compatibility provenance](https://github.com/atlasan/nunuStudio_LiteGraph/blob/nunu_litegraph/source/lib/litegraph/COMPATIBILITY.md) link back to the LiteGraph guide, compatibility charter and host runtime plan. Those branch links may lag the uncommitted files. The [snapshot](evidence/2026-12-11-node-base-closure/snapshot.json) identifies dirty source/test inputs, exact bundles and host source/doc hashes; the base commits alone do not identify the implementation.

The original shader topic remains at `46e86409` with unchanged reviewed source/probe hashes from the preceding shader snapshot. Its code was reviewed and composed into dev with compatibility/ownership fixes, without modifying that topic checkout. Existing integrated D4/C5/C6 host seams and B5 flavours remain intact. Both repository HEADs remain unchanged. No commit, Git merge, push, dependency change, tracked main milestone refresh or clean-commit CI is claimed.

## Deliberate boundaries

NBC-1/2 safe decoders/WebRTC adapters, NBC-3 historical metadata, NBC-6 File scheduling fixtures and NBC-7 bounded historical corpus are implemented. The [result/session ledger](../plans/2026-12-10-node-base-result-session-ledger.md) measures NBC-4/5 differences and proposes alternatives; maintainer approval for a different default remains open. Current session/result semantics are retained. NBC-8 optional class-style, default-layout and presentation restructuring is deferred because it is unnecessary for stabilization.

Physical controllers/MIDI, microphone/camera permissions, audible audio, production STUN/TURN/WebRTC signaling, native disk/system metrics and real Windows/Linux service-adapter actions remain outside deterministic acceptance. Standalone WebGLStudio acceptance is unavailable without its separate verifier; imported WebGLStudio material cases inside nunuStudio are a different bounded check. Older external LiteGL owners do not automatically gain upstream native context restoration. Clean-commit local CI belongs to a later explicitly authorized integration/commit; these changes intentionally remain uncommitted.
