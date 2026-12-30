# 0.18.3-rc.3 source milestone

> **Date** 2026-12-14 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `c60634cd`

Promote the [verified host-gap closure](2026-12-13-host-dependency-render-checks.md) to a new linked RC3 checkpoint. Library package/lock root metadata, runtime VERSION and all 12 tracked milestone bundles agree on 0.18.3-rc.3. All 12 bundles and runtime source are byte-identical to RC2 after substituting only the release version string. No dependency, export, policy marker, graph schema, slot, position or behavior change is introduced. Previous RC0/RC1/RC2 tags and independent parallel source work remain unchanged.

## Required validation

The pre-commit gate phases pass: lint, 12 builds, strict consumers, 99 Jest suites / 1,649 tests / 46 snapshots, 224 Node integrations, package/classic checks, 38 required Firefox cases, five browser/Node execution-parity cases and fresh milestone snapshot.

The first restricted execution passed unit checks but could not bind integration-test sockets (`EPERM`). The host-permission rerun passes all 224 integrations; Firefox initially stopped at an external OSC/Socket.IO CDN failure. Its unchanged required smoke retry passes 38/38, followed by 5/5 parity and snapshot freshness. No assertions, tests, network security settings or browser sandbox settings were weakened to obtain those results. The combined command's transient failures are not described as an initial all-green run.

A full clean-clone release CI run follows on this committed source. The host then vendors the exact tracked browser ESM milestone, verifies its provenance and rebuilds production from its committed dependency lock. Native save/reopen/export playback and the embedded library serialization version are checked before tagging. The existing complete 163/163 host behavior run belongs to the preceding closure; RC3 acceptance explicitly distinguishes that evidence from fresh version/build checks.

This checkpoint includes the host dependency and scoped render-budget repairs already documented by the prior closure. It does not merge Tentone's reviewed feature candidates or retire historical ISP/NodeScript contracts. Final reciprocal closure records and tag annotations identify the exact tested source and host publication.
