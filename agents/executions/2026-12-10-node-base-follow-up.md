# Gamepad metadata and remaining node-base compatibility review

> **Date** 2026-12-10 · **Kind** execution · **Status** final (bounded) · **Base** `LG/dev` @ `15a53431` plus uncommitted P0/P1 compatibility work · **Plan** [Consolidation](../plans/2026-12-10-node-base-compatibility-consolidation.md)

Implemented NBC-3 and reviewed the remaining result/session, shader acceptance, lifecycle/refactor and presentation items. The useful earlier repairs, host seams and pack flavours remain. The separate shader checkout was read and copied into isolated acceptance snapshots; its source and probes retain the recorded hashes. No commit, merge, push or tracked milestone build was made.

## NBC-3: Gamepad metadata

`ff7b82fe^:src/nodes/input.js` establishes the nine historical fields and their exact meanings. The 13-entry `buttons` list ends with home at index 12, whereas native index 12 means up and native home is 16. The 12-entry `mapping_array` and matching `mapping` omit the hat/home entries. `zero` is a Float32Array(2); CENTER/LEFT/RIGHT/UP/DOWN are 0/1/2/4/8.

`src/nodes/input.js` restores those fields on the registered constructor, independently of native runtime tables and per-instance axis buffers. They remain ordinary host metadata, not a way to remap native sampling. No name is deprecated or removed; there is no replacement to warn about. No production host dependency on these removed fields was found in the inspected repository/nunuStudio sources; the minimal legacy caller is a host UI labeling buttons. This does not claim exhaustive third-party coverage.

The catalog adds the type-only `GamepadInputConstructor`; its lookup compiles in the strict consumer. Three new cases in `test/input-authoring.test.js` verify exact historical values, native edge/buffer isolation and saved optional hat output/link identity. The existing native Gamepad fixes remain, including immutable browser objects, sparse controllers, disconnect reset and data-before-event ordering. Physical-device mapping remains unverified.

## NBC-4/5: result and session policy

The [new ledger](../plans/2026-12-10-node-base-result-session-ledger.md) records old/current traces, valid held-state workflows, ownership boundaries, Stop/restart and explicit alternatives. File already holds its last success during valid loading. Image's earlier frame survived the property edit but already cleared on the next pending execution. Selector and property-reader implicit hold changes are real compatibility costs; the record does not dismiss those workflows as bugs.

Current defaults remain. The maintainer was asked to choose graph-owned Stop cleanup versus a demonstrated persistent host-session workflow, and current-source routing/property semantics versus restoring implicit last-success behavior through an approved saved policy. No unanswered question is treated as approval; no family of flags, migration marker or silent graph rewrite was added. The explicit `basic/data_store` alternative requires choosing its capture events.

Native Firefox same-browser WebRTC loopback passed with graph-wired offer/answer, delivered false/zero/null/object payloads, current-data-before-action, Stop cleanup, ignored captured obsolete handlers and fresh peers after restart. The probe observes a connected consumer and waits for asynchronous native channel-close completion. It does not assert external STUN/TURN or cross-machine acceptance. [Probe/result](evidence/2026-12-10-node-base-follow-up/README.md).

## P2: shader acceptance at a fixed source snapshot

The reviewed shader topic base is `46e86409`; the current source hash, rather than the dirty branch name alone, identifies the candidate. [Manifest](evidence/2026-12-10-node-base-follow-up/shader-snapshot.json). A disposable current-dev snapshot was overlaid with the exact parallel `glshaders.js`, existing four-case regression file, pixel probe and optional third `addFunction` declaration argument. Both original working trees were preserved.

The direct four-case shader regression run passed: saved dynamic slot order/outer links/inner Uniform IDs, single hydration, untyped host uniforms and failure behavior, GLSL function signatures, legacy Step third-port value wiring, cubemap uniforms and stage helpers. Firefox normal-context WebGL 1/2 pixel probes passed alpha format, disconnected uniform reset, invalid graph clearing/recovery, feedback sampling with stable output identity, cubemap fallback/wired sampling and round.

Native same-object context restoration **failed in both integrated and candidate builds**, on WebGL 1 and 2: constant-shader red-channel readback was 255 before loss and 0 after restoration. [Reproducer/results](evidence/2026-12-10-node-base-follow-up/README.md). This is an existing native LiteGL/GPU lifecycle gap, not evidence that the parallel shader fixes introduced it. Program/output disposal also lacks an explicit owned-handle path in the inspected node/context; native GPU bytes leaked were not measured. The [bounded GPU follow-up](../plans/2026-12-10-native-shader-resource-lifecycle.md) separates owner/epoch/cache rebuilding from borrowed-input disposal and host codegen contexts. No shader promotion or production host patch removal is implied by normal-context success.

## LiteGraph dev ↔ nunu_litegraph

Host acceptance uses clean `nunu_litegraph` @ `95cfdb41618156f73a3a515e7be9cdd7704c408d`, whose production vendored baseline names `LG/dev` @ `15a53431`. The [host integration audit](https://github.com/atlasan/nunuStudio_LiteGraph/blob/95cfdb41618156f73a3a515e7be9cdd7704c408d/source/lib/litegraph/INTEGRATION-AUDIT.md) identifies N18's remaining math/func, cubemap and addFunction workarounds. The upstream [host runtime plan](../plans/2026-12-07-host-runtime-contract.md) remains the architectural link; this pass does not implement that entire plan.

Separate isolated host copies distinguish exact-current-dev acceptance, re-vendor acceptance with patches, and actual replacement acceptance without overlapping patches. Webpack builds editor/player in memory; no production host source, dependency or output is changed by those checks. The current-dev bundle SHA-256 is `6061fab57bbbe675714f75e6e6f32143d47775a1b37f4df3978d89388899877f`; the shader-overlay bundle is `77dd6c687a8764bcc204431ccb81f2a814315be5519e97219916840f9cf6c3ad`.

The [N18 experiment patch](evidence/2026-12-10-node-base-follow-up/nunu-n18-candidate.patch) removes the redundant function-node/cubemap overrides and MaterialShaderContext.addFunction wrapper, while the host's stage helper forwards to the candidate core. Host-only material/lighting/mask nodes remain. The patch is review material, not a production migration or blanket approval of shader ownership.

Removing the overlapping host code showed a concrete argument-name mismatch: the core candidate restores a saved Step input as x, while the host requires value; smoothstep and legacy Step labels have the same host contract. The [label-adapter experiment](evidence/2026-12-10-node-base-follow-up/nunu-n18-label-adapter.patch) preserves host naming through forwarded configure/add/property-change hooks while retaining core signatures and code generation. Its focused acceptance is recorded separately below.

After exact-current-dev acceptance, the production `nunu_litegraph` vendored bundle was refreshed from that **same hash**, with `source/lib/litegraph/README.md` and the new `source/lib/litegraph/COMPATIBILITY.md` recording the dirty-source provenance and linking back to the upstream guide, charter and host runtime plan. Its own core/editor source and N18 shader patches remain untouched. Host changes are uncommitted. The native shader candidate was not vendored. The 51-case result belongs to the identical bundle in the isolated copy, not a second claimed production-checkout run.

## P2/P3: lifecycle cleanup and optional presentation

The [phase guide](../../docs/guide.md#results-and-resource-phases) now distinguishes ready, configure, Start, execution, Stop and removal. File, explicit HTTP requests and native capture have different acquisition/completion contracts; no common base class or duplicate cancellation abstraction is justified merely by their shape. Network channel cleanup already has a category-local owner. `restartServer` remains callable through BaseServer inheritance, and webcam.streamReady still exists. No extra shim or style conversion is required for those names.

Optional P3 wording, sizing, aliases and picker polish are deferred. Saved positions/sizes, port identities/modes, Script's corrected optional menu and existing pack/authoring improvements remain. Compatibility review is not an instruction to normalize every node's style.

## Verification

| Check | Result |
|---|---|
| Gamepad focused source suite | **7/7**, including three new compatibility cases |
| Required `npm run check` with Firefox required | **Passed**: lint, 12 builds, strict declarations/export parity, **92 Jest suites / 1,591 tests / 46 snapshots**, **194/194 integration**, package/classic checks, **38/38 Firefox** and **5/5 browser/Node parity** |
| Native Firefox WebRTC graph loopback | **Passed**, initial and restarted session with delivered payload/data ordering and stale callback rejection; no external service |
| Shader snapshot direct node regression | **4/4 passed**; direct command counts four cases (node:test file-runner summary separately reports the file) |
| Shader snapshot Firefox pixel probe | **Passed**, native WebGL 1 and 2 under normal contexts |
| Shader same-object native context restoration | **Failed on both versions in both source snapshots**, recorded separately; not hidden by the passing normal-context checks |
| Shader candidate + existing host patches | **142/142 passed**, existing LiteGraph/shader browser suites |
| Shader candidate − overlapping N18 host patches | **81 passed / 2 failed**: one 60-second Light and Deformers timeout and the deterministic Step argument-label mismatch |
| N18 host label adapter, focused existing cases | **2/2 passed**, including mixed GLSL saved names/pixels and Light and Deformers; final guarded lookup rerun passed with the default timeout |
| Exact current dev working build + current host | **51/51 passed**, existing authoring, legacy script and shader node/texture suites |
| Source/evidence syntax, relative links, diff whitespace and preserved parallel hashes | Passed; source/host HEADs unchanged; live vendored bundle matches the 51-case tested hash |

No new host tests were authored; existing suites were run. Production-host manual UI acceptance was not separately performed. Host runs overlap, so their counts are not added as unique coverage. The original unpatched run had one timeout and one deterministic label failure. The final adapter candidate passed both targeted cases at the default timeout with one worker; it did not receive another full 83-case run. Counts from those distinct candidates are not combined into a claimed 83/83 result. Main `npm run check` was completed after the runtime/type/test edits; later additions are documentation and bounded evidence probes. Ignored builds were refreshed, not tracked milestone bundles. Clean-commit local CI is a later integration gate after an authorized commit.

The standalone WebGLStudio comparison was not rerun: the available checkout lacks `test/legacy-compat/verify.mjs`, which the existing nunuStudio shader-parity command requires. The nunuStudio import/render/reopen cases cover their named WebGLStudio-origin fixtures, not a simultaneous run inside the separate legacy host.

## Left open

- Maintainer acceptance of the two NBC-4/5 policy choices; current defaults remain while unanswered.
- Native shader context restoration and explicit owned-GPU-handle lifecycle; see the concrete follow-up proposal.
- Final production N18 migration/shader integration, external STUN/TURN, physical controllers and any host cases not asserted by the recorded fixtures.
