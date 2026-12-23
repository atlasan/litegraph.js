# Post-RC1 loader dispatch and compatibility-reference closure

> **Date** 2026-12-12 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `2745ff61`; host source `aff61795f`

Both findings in the [independent final RC1 review](../audits/2026-12-12-rc1-independent-final-review.md) are closed by post-tag branch commits. The immutable RC0 and RC1 checkpoints retain their original payloads. The [tagged RC1 closure ledger](2026-12-12-rc1-closure.md) remains historical acceptance; this record identifies the subsequent repair and rebuilt host distribution.

## RC1-1: public loader overrides

Host source [`aff61795f8f6967eb7b0706214f4502d7628035d`](https://github.com/atlasan/nunuStudio_LiteGraph/commit/aff61795f8f6967eb7b0706214f4502d7628035d) restores public `ObjectLoader.parseObject()` dispatch for projects and descendants. Subclass and instance adapters receive root/child/grandchild objects again, and custom object factories are honored. Canonical preflight still occurs before resource construction. A scoped WeakSet identifies already-prepared object identities, rather than broadly disabling checks by recursion depth. New/reentrant documents get their own preflight; previous prepared objects and choice state are restored in `finally` on success, refusal and thrown hooks.

The 12-scenario probe passes against both candidate and clean-built runtime bytes: project/direct subtree subclass hooks with one preflight; instance overrides; custom factories; shared/unused/local/mixed policies and reopen; caller-data immutability; cancellation/future refusal before resources; independent project/subtree reentry; rejected nested import; and reuse after a thrown hook. Targeted loader ESLint and static checks for 481 files pass. No repository tests, fixtures or framework were added or expanded.

Host publication [`fb605d436d80383030dcabf6ce0f09b2fa1964f4`](https://github.com/atlasan/nunuStudio_LiteGraph/commit/fb605d436d80383030dcabf6ce0f09b2fa1964f4) contains the clean-clone production runtime/editor built from `aff61795f`. Its [acceptance record](https://github.com/atlasan/nunuStudio_LiteGraph/blob/fb605d436d80383030dcabf6ce0f09b2fa1964f4/source/lib/litegraph/2026-12-12-loader-dispatch-publication.md) and [manifest](https://github.com/atlasan/nunuStudio_LiteGraph/blob/fb605d436d80383030dcabf6ce0f09b2fa1964f4/source/lib/litegraph/LOADER-DISPATCH-ARTIFACTS.json) identify all 277 emitted files. Their committed hashes match the manifest; unrelated and parallel files are preserved.

## RC1-2: compatibility reference

[The compatibility reference](../../docs/compatibility.md#upgrade-notes) now explicitly links the final RC1 distribution/save/export acceptance and distinguishes historical proposals from accepted decisions 0011/0012. It also distinguishes the tagged checkpoint from this public-loader follow-up. The [guide](../../docs/guide.md#kept-graph-configuration-0183-rc1) clarifies retained unused subgraph definitions under `keep_old`; that pre-existing behavior is documented rather than changed. CHANGES and the roadmap agree with the resulting status. The independent audit's original findings/verdict remain historical; only its Since cells are updated.

## Production compatibility checks

Serve the actual rebuilt files statically, with no development middleware or Editor debug global. Through File → Load, choose legacy once for the historical mixed-policy Spin project; save binary NSP before Play and reopen that actual download. Canonical shared, unused and local definitions remain legacy, the explicit preview remains current, and graph IDs, slots, positions and properties remain unchanged. No further profile prompt occurs. Run/Stop works through the production UI.

File → Publish → Web exports the exact published runtime and referenced notice sidecar. The extracted unmodified template plays and changes Rotor rotation over elapsed frames; fresh behavior initialization uses its canonical legacy profile. No page/console errors were observed. The native dialogs use the previously approved temporary Playwright flow, with no production hooks. Full LiteGraph and Spine notices remain embedded.

Separately, 23 existing runtime cases pass against these actual static files with one worker and unchanged timeouts: input/actions, scene/media/save adapters, controllers, shared behavior reopen, Graph Proving Ground, lifetime/phase/event/physics contracts and prototype/Escher loading.

- Published/exported runtime SHA-256: `1f803e7735282376a4b7cd3cff459e1da8552bde77589f1a4af5b09a3f33254f`.
- Referenced sidecar SHA-256: `334883dd103b85d9e059a3b2a02c92f4938380ff3e66576dca538254dd68916c`.
- Inspected ZIP SHA-256: `22130982a1dbaa9a9518df209b460fdeb26763f22e7adb738dad8fd37c56c639` (archive timestamps may vary).

The host vendor remains the exact upstream RC1 ESM (`c28f3f7c32ff8130bd2a867ff6ebb01ec6ca0be8f8c4e4b78c849651147baf69`); library executable source remains `1f8877b0`, host package remains 0.98.48. No LiteGraph runtime source, package version, dependency, port layout, security/resource fix or accepted semantics policy changed. The prior independent library verification remains applicable: 1,649 Jest tests, 224 integrations, fresh milestone, all 38 Firefox cases and five parity cases; its initial launcher failure and targeted recovery are explicitly recorded in the audit. It was not redundantly rerun for this documentation-only upstream commit.

Physical devices, live external network services and native/mobile packaging retain the prior review's acceptance boundaries. Both branches are pushed with tag following disabled; no release tag, npm publication, GitHub release, CI activation or note push is part of this follow-up. The host README pins the reciprocal link to the final upstream documentation commit.
