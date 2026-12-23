# Independent final RC1 functionality and compatibility review

> **Date** 2026-12-12 · **Kind** audit · **Status** final · **Base** `LG/dev` @ `258a354800a0b5c515daf8ae3220b006de33741f`; host `nunu_litegraph` @ `f43c8d3a08beb13c5da458946f3afdac7a179c3d`

Fresh source-first review pass by the coding agent, separate from the implementation acceptance conclusion. This is a review pass in the same collaboration, not an external certification. Reviewed both annotated `v0.18.3-rc.1` payloads, the RC0-to-RC1 source delta, compatibility boundaries and actual published host artifacts. Prior proof was checked against owning code and supplemented with fresh functional probes and verification. Release tags and parallel work were not changed.

## Findings

| # | Severity | Finding | Evidence | Since |
|---|---|---|---|---|
| RC1-1 | **Medium / P2, compatibility regression** | **Host project loading bypasses public `ObjectLoader.parseObject()` overrides.** `parse()` and child recursion now call `_parseObject()` directly. A subclass or instance adapter that processed custom objects through the previous public method is silently skipped by ordinary project loads, and sees only the root on direct subtree loads. This can omit custom object construction or post-processing. | Public export: [host Main.js:82](https://github.com/atlasan/nunuStudio_LiteGraph/blob/f43c8d3a08beb13c5da458946f3afdac7a179c3d/source/core/Main.js#L82). New dispatch: [ObjectLoader.js:123](https://github.com/atlasan/nunuStudio_LiteGraph/blob/f43c8d3a08beb13c5da458946f3afdac7a179c3d/source/core/loaders/ObjectLoader.js#L123), [direct boundary:457](https://github.com/atlasan/nunuStudio_LiteGraph/blob/f43c8d3a08beb13c5da458946f3afdac7a179c3d/source/core/loaders/ObjectLoader.js#L457), [child recursion:1067](https://github.com/atlasan/nunuStudio_LiteGraph/blob/f43c8d3a08beb13c5da458946f3afdac7a179c3d/source/core/loaders/ObjectLoader.js#L1067). Actual tagged-runtime counterexample below; introduced by host `e328fd3ec`. | Fixed after tagged RC1 by host `aff61795f`; [verified rebuilt publication and follow-up](../executions/2026-12-12-loader-dispatch-followup.md). Root/nested overrides, canonical preflight, isolated reentry, refusal and production save/export pass. RC0/RC1 tags remain immutable. |
| RC1-2 | Low / P3, documentation clarity | The compatibility reference still says result/session alternatives are proposed and leaves host distribution acceptance “recorded separately” without linking the final RC1 closure. Adjacent paragraphs contain the accepted decisions, but the landing page can be read as an unfinished rollout. | [docs/compatibility.md:40](../../docs/compatibility.md#upgrade-notes), lines 50–52; compare [the final closure ledger](../executions/2026-12-12-rc1-closure.md). | Fixed in the [post-RC1 reference cleanup](../executions/2026-12-12-loader-dispatch-followup.md): final acceptance is linked and historical proposals/tagged payloads are distinguished from current branch fixes. |

No new high-severity issue or library runtime regression was reproduced in this pass. RC1-1 affects host extension/adaptor compatibility; the built-in project paths tested below still pass. It does not undo the repaired canonical persistence, resource retirement, or accurate production publication.

## Public-loader counterexample

Load the tagged standalone host runtime and run the following against its exported `Nunu.ObjectLoader`:

```js
const seen = [];
class HostLoader extends Nunu.ObjectLoader {
    parseObject(data) {
        seen.push(data.name);
        const object = super.parseObject(data);
        object.userData.hostProcessed = true;
        return object;
    }
}
const document = {object: {
    type: "Group", uuid: "root", name: "root", children: [
        {type: "Group", uuid: "child", name: "child"}
    ]
}};
const root = new HostLoader().parse(document);
```

| Actual tagged runtime | `parse(document)` override calls | Root/child processing |
|---|---|---|
| RC0 | `root`, `child` | Both receive `hostProcessed: true` |
| RC1 | None | Neither receives the field |

Calling `parseObject(document.object)` directly gives both calls in RC0, but only `root` in RC1. The probe was executed against the actual RC0/RC1 UMD runtime files with minimal DOM support. The source delta independently confirms the dispatch change. No repository subclass currently relies on this override; the demonstrated risk concerns consumers of the exported loader. This is a compatibility finding, not a claim that the stock editor fails to load ordinary projects.

## Functionality checks

- **Library gate components:** the fresh `npm run check` passes lint, all 12 builds, strict consumers, 99 Jest suites, 1,649 tests, 46 snapshots, 224 integrations, package contracts and classic script checks, then exits at a Firefox launcher failure before any browser cases run. Verbose diagnosis identifies the installed Snap launcher lacking a capability in this execution environment. With the supported `LG_FIREFOX` override selecting the installed browser executable, the separate smoke rerun passes all 38 cases on Firefox 162.0, and a separate execution-parity run passes all five cases. No browser case was skipped and no sandbox preference was relaxed. This is component-level recovery of an environment launch failure, not a claim that the initial combined command exited successfully. A fresh `node tools/check-build.mjs --snapshot` confirms the tracked milestone matches the build.
- **Retirement and policy boundaries:** probes against the shipped library bundle pass ordinary/kept transport replacement, exact ID reuse, explicit node policy precedence, replacement of a same-name input with a new type, metadata-only adoption, caller-data immutability and future-marker refusal before resolver invocation. The gate includes the seven kept-configuration contracts and existing WebRTC/decoder/Gamepad/session/output compatibility coverage.
- **Host source:** static checks pass for 481 files. The exact canonical preparation helper, using the shipped vendor bundle, passes one choice across shared/unused/local definitions, mixed node/document overrides, cancellation, rejection of a later future marker before prompting, source immutability and reopen without a new choice.
- **Host publication:** all 277 files in [the tagged manifest](https://github.com/atlasan/nunuStudio_LiteGraph/blob/f43c8d3a08beb13c5da458946f3afdac7a179c3d/source/lib/litegraph/RC1-ARTIFACTS.json) match their committed SHA-256 values. The host vendor ESM exactly matches the upstream tagged milestone. Runtime bytes and their referenced notice sidecar match the actual web ZIP.
- **Fresh production UI:** through the actual production editor, load the historical mixed-policy Spin project, choose legacy once, save the binary NSP before Play and reopen that download. Shared, unused and local definitions remain legacy; the explicit preview remains current. Canonical IDs, slots, positions and properties remain unchanged. No new profile prompt occurs. Run/Stop works. File → Publish → Web produces a ZIP whose extracted, unmodified template plays with a changing Rotor rotation and canonical legacy profile. No page/console errors were observed. The previously approved temporary Playwright flow handles native dialogs; no debug API or production instrumentation was added.

The full clean-clone release proof from [the closure ledger](../executions/2026-12-12-rc1-closure.md) remains applicable to executable source `1f8877b0`; the delta to the upstream RC1 tag is documentation only. Its full release audit/packed/Bun/ComfyUI probes were inspected, not all rerun in this pass. The earlier 23 static host runtime cases and native shader ownership evidence are prior acceptance evidence; they are distinguished from the fresh checks above.

## Remaining verification boundaries

1. Physical Gamepad/haptics, real WebRTC/STUN and external WebSocket interoperability were not exercised here. Existing adapter tests use controlled devices/peers/sockets ([Gamepad](../../test/input-authoring.test.js), [WebRTC](../../test/network-compatibility.test.js), [WebSocket](../../test/network-websocket.test.js)). They establish deterministic contracts, not hardware/service certification.
2. Fresh host acceptance covers the browser web ZIP path. Native NW.js directory export, Cordova packaging and mobile/XR device playback remain unverified in this pass; source review of their shared runtime-copy helper is not end-to-end platform acceptance.
3. `configure(document, true)` deliberately retains scheduling and does not replay Start. Hosts ending an owner lifetime must stop, configure, await `whenIdle()` and use `startAsync()` as [documented](../../docs/guide.md#kept-graph-configuration-0183-rc1). Kept configuration also retains unused subgraph definitions in the registry and definitions-format save. This was reproduced in both RC0 and RC1; it is retained library state, not the retired-node resource leak. Consider clarifying that boundary rather than silently deleting definitions.

## Verdict

The library RC1 implementation, built-in host workflows and actual publication pass the reviewed functional checks. **A blanket compatibility-complete verdict is not supported:** RC1-1 is a reproduced public host loader regression and should receive a narrow compatibility repair before claiming extension/adaptor compatibility. Keep canonical preflight and all required security/resource fixes. Follow up RC1-2 as documentation cleanup and retain the platform/hardware limits above. The review adds only this audit, its index and a roadmap pointer, left uncommitted; both release-tag generations and parallel work remain unchanged.
