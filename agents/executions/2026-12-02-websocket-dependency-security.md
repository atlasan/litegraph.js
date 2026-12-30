# WebSocket dependency security

> **Date** 2026-12-02 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `ec5b93c4` plus uncommitted Bun/Node verification and dependency changes

Upgraded every installed copy of `ws` to 8.23.0, retained Bun as the preferred runner and verified Node compatibility. The dependency audit is reduced from five to two high-severity affected-package findings. Completing the Engine.IO fix requires a decision on the repository's release-age rule; it has not been applied in this run.

## Changes and review

- Pin the direct optional `ws` dependency to `8.23.0` and add `"ws": "$ws"` to npm overrides. This removes the older nested copies used by Engine.IO, Engine.IO client and Socket.IO adapter without changing their public major versions. Only the `ws` dependency entries changed in the lockfile.
- Reviewed [ws releases](https://github.com/websockets/ws/releases), including the intervening 8.22 changes and the [8.23.0 security release](https://github.com/websockets/ws/releases/tag/8.23.0). The latter bounds automatically queued pong responses to address [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr). npm reports publication on 2026-11-12, more than two weeks before this review. Did not select 8.23.1, published 2026-11-27.
- Added two [network lifecycle checks](../../tools/tests/network-lifecycle.test.mjs): a real Socket.IO client exchanges an event over polling or WebSocket, then disconnects when the graph closes. Both transports run on Bun and Node, covering the overridden client/server/adapter dependency chain.
- Reviewed the [Engine.IO changelog](https://github.com/socketio/socket.io/blob/main/packages/engine.io/CHANGELOG.md). Version 6.6.12 catches invalid-upgrade destruction errors, fixes middleware error handling and updates upgrade-response/uWS wrappers. It is the oldest release fixing [GHSA-v775-f652-7rv6](https://github.com/advisories/GHSA-v775-f652-7rv6). npm reports publication on 2026-11-19: 13 days old on this review date. The exact proposed follow-up is the existing override `engine.io: 6.6.11` → `6.6.12`, keeping the reviewed `ws` override.

## Verification

Linux, Bun 1.4.4 and Node 22.23.4; all results concern the uncommitted working tree, not a clean-clone local CI proof.

| Check | Result |
|---|---|
| `bun run check` | Pass: lint, 12 builds, strict types/export parity, 1,211 Jest tests in 66 suites, 184 Node integration tests, package checks and classic-script smoke |
| Browser checks within `check` | Firefox 141.0: 25/25 smoke scenarios and browser/Node execution parity 5/5 |
| `bun run check:bun` | Pass: 184/184 native Bun integration tests across 24 files; launcher reports 0.18.1 |
| `bun test --isolate tools/tests/network-lifecycle.test.mjs` and `node --test tools/tests/network-lifecycle.test.mjs` | 6/6 on each runtime, including both new Socket.IO transport cases |
| `node tools/check-build.mjs --snapshot` after the fresh build | Pass: tracked milestone bundles match; tracked bundles were not edited |
| Fresh local package, installed with optional dependencies omitted; `tools/ci/pack-smoke.mjs 0.18.1` with each runtime | Bun 9/9; Node 9/9 |
| ComfyUI probes from `experiments/comfy-interop` | Schema 79/79; zero content differences across 41 fixtures |
| `npm ls ws engine.io engine.io-client socket.io-adapter socket.io-client socket.io --all` | One installed `ws` version, 8.23.0, shared throughout the tree; Engine.IO remains 6.6.11 |
| `npm audit --omit=dev` | Two high findings: Engine.IO and its Socket.IO parent, both from the remaining Engine.IO advisory |
| `git diff --check` | Pass |

## Left open

- The maintainer was asked to approve a one-day security exception to [AGENTS.md](../../AGENTS.md)'s instruction, “pick versions that are at least two weeks old,” for Engine.IO 6.6.12. Until that answer arrives, the patch and a clean audit remain pending. Applying it requires refreshing the lockfile and rerunning the runtime and audit checks.
- The earlier [Bun/Node verification record](2026-12-02-bun-node-0181-verification.md) remains historical evidence of the original five findings; this record supersedes its current dependency status.
- Native Windows/macOS acceptance remains open. Changes are uncommitted; a later merge/release still requires clean-clone local CI at the committed ref.
