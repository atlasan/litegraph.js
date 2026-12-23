# 0.18.3-rc.2 source milestone

> **Date** 2026-12-13 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `44a03ed5`

Promote the verified post-RC1 state to 0.18.3-rc.2. Package, lockfile root metadata and runtime VERSION agree; all 12 tracked milestone bundles are refreshed. No dependency, graph schema, mode numbering, compatibility-marker version, node slot or accepted session/output policy changes are introduced. The host loader dispatch repair remains in linked host `aff61795f`; this source milestone prepares a new explicitly linked integration checkpoint without changing RC0/RC1 tag payloads.

## Verification

| Check | Result |
|---|---|
| `npm run check` | Pass: lint, 12 builds, strict consumers, 99 Jest suites / 1,649 tests / 46 snapshots, 224 integrations, package/classic checks, 38 Firefox cases and five browser/Node execution-parity cases |
| `npm run build:milestone` and `node tools/check-build.mjs --snapshot` | Pass: tracked milestone equals completed RC2 local build |
| `npm run check:shaders` | Pass: native WebGL 1/2 alpha, uniform reset, invalid graph/recovery, feedback, cubemap sampling, GLSL round, repeated context restoration, resize/removal, containing subgraphs and ownership |

Browser checks use the supported `LG_FIREFOX` executable override, with the installed browser and its ordinary sandbox settings. No test cases were skipped or relaxed. An initial snapshot comparison before the new local build completed compared against the old RC1 cache; the comparison after RC2 build completion passes.

The full clean-clone release CI follows on this source commit. The host then vendors its exact bundle and runs all 163 current browser cases plus clean production publication/save/reopen/export acceptance. Final proof and both release targets are recorded in the RC2 closure ledger. The optional cross-application WebGLStudio parity command cannot start because the sibling verifier is absent; this is an explicit verification limit, not a counted pass. Physical device, live external network and native/mobile packaging acceptance is not claimed by these software checks.

The earlier [post-RC1 follow-up](2026-12-12-loader-dispatch-followup.md) identifies the fixes being consolidated. Parallel shader work remains outside this checkpoint and is preserved.
