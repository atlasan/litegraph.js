# Node-base component commits and linked host checkpoint

> **Date** 2026-12-11 · **Kind** execution · **Status** final (component sources verified; final tag proof in annotations) · **Base** `LG/dev` @ `40e2ac96`, host `nunu_litegraph` @ `a7cdbcb24` · **Plan** [Compatibility consolidation](../plans/2026-12-10-node-base-compatibility-consolidation.md)

The compatibility stabilization is committed by part, with the corresponding reference documentation, changelog, roadmap/map pointers, tests and dated records carried alongside each source change. This publication record supersedes the earlier records' uncommitted status; their original snapshots and verification boundaries remain historical evidence. Current result/session defaults and the original parallel shader topic remain unchanged.

## Parts and exact revisions

| Part | LiteGraph commit | Record |
|---|---|---|
| Basics/shared accepted edits and historical workflows | [`290e80f9`](https://github.com/atlasan/litegraph.js/commit/290e80f9adfbedce8d5a93e6e0028ae98df9f69f) | [P0](2026-12-10-basics-shared-compatibility.md) |
| WebRTC helpers and safe host decoders | [`e97eb799`](https://github.com/atlasan/litegraph.js/commit/e97eb799033a2d5e799ad5aacc7d08a89be725f7) | [Network](2026-12-10-network-host-compatibility.md) |
| Historical Gamepad metadata | [`f6022757`](https://github.com/atlasan/litegraph.js/commit/f602275737527bb01fcc7f10e5ee48123fe05bcf) | [NBC-3](2026-12-10-node-base-follow-up.md) |
| Shader contracts, native ownership and containing-subgraph detach | [`173f2284`](https://github.com/atlasan/litegraph.js/commit/173f22842ffe82aa07e949c92b779b7edd7b9807) | [Shader](2026-12-10-shader-integration.md), [closure/error paths](2026-12-11-node-base-closure.md) |
| Libraries, introspection and Node Sys | [`40e2ac96`](https://github.com/atlasan/litegraph.js/commit/40e2ac96654ef99760af1a4446a7534e3684c326) | [Remaining-family closure](2026-12-11-node-base-closure.md) |

The host's coupled runtime/vendor part is [`a7cdbcb24`](https://github.com/atlasan/nunuStudio_LiteGraph/commit/a7cdbcb247e6e17066d099257a15c10fb012ae7c): N18 removes duplicate generators and retains the host label/stage adapter together with the exact upstream bundle. Those files must ship together. Host documentation links upstream source commit `40e2ac96` and this publication ledger. Further commits carry publication/provenance only.

## Shared checkpoint and provenance

Both repositories use the annotated checkpoint tag **`node-base-compat-2026-12-11`**:

- [LiteGraph checkpoint](https://github.com/atlasan/litegraph.js/tree/node-base-compat-2026-12-11).
- [nunuStudio checkpoint](https://github.com/atlasan/nunuStudio_LiteGraph/tree/node-base-compat-2026-12-11), with [host provenance](https://github.com/atlasan/nunuStudio_LiteGraph/blob/node-base-compat-2026-12-11/source/lib/litegraph/COMPATIBILITY.md).

The annotated tags identify both final commit IDs and the upstream final clean-clone proof. This avoids a circular requirement for two commits to contain each other's hashes. This is an integration checkpoint, not a package version release; no package version bump, main milestone bundle refresh, GitHub release or GitHub CI setting change is included.

Vendored `litegraph.mini.js` and the upstream local standard bundle both have SHA-256:

```text
5351ec0c08f211a3b0448de7b0fd19526c45e29e10fb08b4bdce9fc1b454c258
```

The [source snapshot](evidence/2026-12-11-node-base-closure/snapshot.json) still matches every implementation/test/probe input. Only publication documents and Git provenance change after the five source commits. The original source worktree on `LG/dev_node_base` remains untouched. Existing unpushed integration commits in both branches are retained as ancestors; publishing is fast-forward only and names only these branches and this checkpoint tag.

## Verification

The complete unchanged working tree passed `npm run check` immediately before splitting: 95 Jest suites, 1,609 tests, 46 snapshots, 221 integration tests, 38 required Firefox scenarios and five browser/Node parity cases, with all 12 builds, strict consumers, package and classic-script checks. Each resulting component is then checked independently by `ci:local` in a clean clone; the final documentation/tag target receives its own clean-clone run. No branch or tag is pushed until those checks pass.

All five component commits passed independent clean-clone validation:

```text
Local-CI: pass 290e80f node22.23.4 jest 1566/1566 int 194/194 browser 38/38 execution parity 5/5 snapshot ok
Local-CI: pass e97eb79 node22.23.4 jest 1588/1588 int 194/194 browser 38/38 execution parity 5/5 snapshot ok
Local-CI: pass f602275 node22.23.4 jest 1591/1591 int 194/194 browser 38/38 execution parity 5/5 snapshot ok
Local-CI: pass 173f228 node22.23.4 jest 1595/1595 int 205/205 browser 38/38 execution parity 5/5 snapshot ok
Local-CI: pass 40e2ac9 node22.23.4 jest 1609/1609 int 221/221 browser 38/38 execution parity 5/5 snapshot ok
```

The final publication-document commit receives its own clean-clone check before tagging; both annotated tags carry that exact commit's final one-line proof. The final host documentation commit links that upstream publication revision and is checked with the existing 52-case host suite before the tags are pushed.

Native `npm run check:shaders` passed on the unchanged final runtime (WebGL 1/2 pixels/codegen, feedback, repeated restoration, ownership and containing-subgraph disposal/reinsertion). The exact final host bundle passed all 52 affected LiteGraph cases; the preceding shader candidate's full 142-case run remains separately identified in the closure and host provenance. A final committed-host run repeats the affected suite. No host tests were added, no timeout increased and no case disabled. Archived `.patch` evidence is retained verbatim; whitespace checks on maintained files exclude unified-diff context lines in those two archived patches.

## Reproduction and limits

```sh
# In LiteGraph, using Node 22 and installed Firefox:
npm run ci:local -- 290e80f9 e97eb799 f6022757 173f2284 40e2ac96 --jobs 2
npm run ci:local -- node-base-compat-2026-12-11
npm run build
npm run check:shaders
# In the matching nunuStudio checkout:
npm run test:e2e -- --workers=3 'test/e2e/litegraph'
# Inspect cross-repository provenance:
git show node-base-compat-2026-12-11
```

`LG_FIREFOX` selects an installed Firefox; `LG_BROWSER_SMOKE=require` prevents a missing browser from becoming a skip. The [closure audit](../audits/2026-12-11-node-base-closure.md) and [result/session ledger](../plans/2026-12-10-node-base-result-session-ledger.md) retain hardware, external signaling/services, standalone WebGLStudio and optional policy decisions. This checkpoint does not silently approve those deferred alternatives.
