# Node-base closure evidence

> **Date** 2026-12-11 · **Kind** execution evidence · **Status** final (bounded) · **Base** `LG/dev` @ `15a53431` and `nunu_litegraph` @ `95cfdb41` plus uncommitted changes

[Execution](../../2026-12-11-node-base-closure.md) · [Audit](../../../audits/2026-12-11-node-base-closure.md)

`snapshot.json` fingerprints the changed source, test/probe inputs and package configuration, followed by final build and downstream host hashes/results. It deliberately does not pretend the base commits identify the dirty source. Original shader-topic hashes are retained for comparison with the preceding [shader snapshot](../2026-12-10-shader-integration/snapshot.json).

The Sys constructor fixture at `test/fixtures/node-base-compatibility/sys-defaults.json` was captured from the pre-review dev commit, independently of the current implementation. Its provenance and regeneration boundary are described beside the existing historical Basics corpus. Category tests use controlled HTTP/manager/child-process/service adapters; no real service-control or arbitrary shell commands are part of those tests. Existing process-info/file readiness and runner-security tests remain separate evidence.

Reproduce the cumulative gate and native ownership checks from installed, matching source checkouts:

```sh
npm run check
npm run check:shaders
# In nunuStudio:
npm run sync-litegraph -- --local --source "$LITEGRAPH_CHECKOUT"
npm run test:e2e -- --workers=3 'test/e2e/(litegraph|shader)'
```

Use Node 22, an installed Firefox (`LG_FIREFOX` when discovery needs it), `LG_BROWSER_SMOKE=require` and permitted loopback/subprocess access. Count only actual named integration cases: a sandbox-only file wrapper with no named cases is not evidence that the file's tests ran. No raw workstation log or private path is needed in this record. The final execution table is the result ledger; overlapping historical checks are not added as unique coverage.
