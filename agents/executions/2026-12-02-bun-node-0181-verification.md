# Bun and Node verification for 0.18.1

> **Date** 2026-12-02 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `ec5b93c4` plus uncommitted tooling and documentation changes

Verified 0.18.1 on Bun 1.4.4 and Node 22.23.4 on Linux. Bun is the preferred app and script runner, while Node remains supported and runs the existing Jest, type-consumer and integration gate. The fresh working-tree checks below replace the old Bun failure as evidence for this tree; they are not a clean-clone local CI proof for a new commit.

## Changes

- The old `ec5b93c` CI report used the earlier CI runner's `bun test tools/tests`, sharing globals and module state between files. The current runner already uses `--isolate`, which matches Node's per-file environments and passes the original random-console snapshot. Preserve isolation: the catalog, examples and browser stubs mutate shared globals.
- [Example tests](../../tools/tests/examples.test.mjs) now install their deterministic random and clock stubs only inside synchronous graph work, after asynchronous browser-stub initialization. Restore both before yielding. The saved expected outputs are unchanged.
- Added `bun run test:integration:bun` and `bun run check:bun` (integration suite plus launcher, after a build). Requested Bun local CI checks now fail the run on errors. [CI regression checks](../../tools/tests/ci.test.mjs) cover this policy and retain rendering support for old advisory reports.
- [Packed-install smoke checks](../../tools/ci/pack-smoke.mjs) recognize Bun's module-not-found codes for rejected private source imports while retaining Node's package-path-not-exported check. Public entries and graph execution use the same assertions on both runtimes.
- Updated the [development guide](../../docs/development.md), [compatibility charter](../../docs/compatibility.md), changelog, roadmap and codebase map with the Bun-first workflow and Node coverage.

## Verification

| Check | Result |
|---|---|
| `bun run check` | Pass: lint, 12 builds, strict types/export parity, 1,211 Jest tests in 66 suites, 182 Node integration tests, package checks and classic-script smoke |
| Browser checks within `check` | Firefox 141.0: 25/25 smoke scenarios; browser/Node execution parity 5/5 |
| `bun run check:bun` | Pass: 182/182 native Bun integration tests across 24 files, including random-console; launcher reports 0.18.1 |
| `bun test --isolate tools/tests/examples.test.mjs` | Pass: 45/45, existing snapshots unchanged |
| `node tools/check-build.mjs --snapshot` after the fresh build | Pass: tracked milestone bundles match the local build; tracked bundles were not edited |
| Fresh local package, installed with `--omit=optional --ignore-scripts` in an empty consumer; `tools/ci/pack-smoke.mjs 0.18.1` run with each runtime | Bun 9/9; Node 9/9. ESM/CJS entries, defaults, graph execution, private-import rejection and dependency-free installation pass |
| ComfyUI `probe_subgraphs.mjs` and `probe_subgraph_content.mjs` | Schema 79/79; zero content differences across 41 fixtures |
| `npm audit --omit=dev` | Fails: five high-severity affected-package findings; see below |
| `git diff --check` | Pass |

The normal verification sequence is `bun run check` followed by `bun run check:bun`. `npm run check` remains available for Node-based script invocation. Packed consumers can run the repository's `tools/ci/pack-smoke.mjs 0.18.1` with either `bun` or `node` from their installed consumer directory. ComfyUI probes remain optional local fixtures, launched from `experiments/comfy-interop` with `node --experimental-strip-types --no-warnings <probe>`.

## Left open

- The fresh dependency audit reports five high-severity affected-package findings in `engine.io`, `engine.io-client`, `socket.io-adapter`, `socket.io-client` and `ws`, originating from [Engine.IO upgrade errors](https://github.com/advisories/GHSA-v775-f652-7rv6) and [ws automatic pong responses](https://github.com/advisories/GHSA-37g9-w4hg-h9qr). This supersedes the older audit's zero findings. Dependency versions were not changed in this Bun verification work; remediation needs a changelog and release-age review under the repository dependency rules. Do not describe the current full release audit as passing.
- Native Windows and macOS launcher acceptance remains open. These checks cover Linux.
- Changes remain uncommitted. Before a later merge or release, commit and run clean-clone local CI against that commit; no new `Local-CI: pass` proof is claimed here.
