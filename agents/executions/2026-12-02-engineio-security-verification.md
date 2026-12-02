# Engine.IO security verification

> **Date** 2026-12-02 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `ec5b93c4` plus uncommitted Bun/Node verification and dependency changes

Applied the approved Engine.IO 6.6.12 security patch alongside ws 8.23.0. All five affected-package findings from the initial runtime audit are resolved. Bun remains the preferred app and script runner, and Node compatibility passes the full gate.

## Changes and approval

- Change the `engine.io` npm override from 6.6.11 to 6.6.12 and refresh the lockfile without dependency lifecycle scripts. Retain the shared `ws: "$ws"` override and exact direct ws 8.23.0 version. Socket.IO and Socket.IO client remain at 4.8.1; the update does not require a major-version change.
- The [reviewed Engine.IO changelog](https://github.com/socketio/socket.io/blob/main/packages/engine.io/CHANGELOG.md) covers the invalid-upgrade destruction error fix for [GHSA-v775-f652-7rv6](https://github.com/advisories/GHSA-v775-f652-7rv6), plus middleware handling and upgrade-response/uWS fixes. Version 6.6.12 was published on 2026-11-19, 13 days before this run. The maintainer explicitly approved using it while younger than the previous two-week minimum.
- Replace that strict minimum in [AGENTS.md](../../AGENTS.md) with a preference: review changelogs, and disclose the version, publication date, age and reason before obtaining confirmation for a younger release. Confirmation already given in the current task is sufficient. The [development guide](../../docs/development.md#setup) uses the same policy.
- Add a [network lifecycle regression](../../tools/tests/network-lifecycle.test.mjs) that drives the HTTP server's public upgrade event with an unrelated path, then simulates an `ECONNRESET` on that socket. The error stays handled. The existing real Socket.IO polling and WebSocket round-trip/shutdown checks also pass on both runtimes.

## Verification

Linux, Bun 1.4.4 and Node 22.23.4. These are fresh working-tree results, not a clean-clone local CI proof for a new commit.

| Check | Result |
|---|---|
| `npm audit --omit=dev` | Pass: zero vulnerabilities at every severity |
| `npm ls engine.io engine.io-client socket.io-adapter socket.io-client ws socket.io --all` | Engine.IO 6.6.12; one installed ws 8.23.0 version shared throughout the tree |
| `bun run check` | Pass: lint, 12 builds, strict types/export parity, 1,211 Jest tests in 66 suites, 185 Node integration tests, package checks and classic-script smoke |
| Browser checks within `check` | Firefox 141.0: 25/25 smoke scenarios; browser/Node execution parity 5/5 |
| `bun run check:bun` | Pass: 185/185 native Bun integration tests across 24 files; launcher reports 0.18.1 |
| `bun test --isolate tools/tests/network-lifecycle.test.mjs`; `node --test tools/tests/network-lifecycle.test.mjs` | 7/7 on each runtime, including invalid-upgrade resets and both real Socket.IO transports |
| `node tools/check-build.mjs --snapshot` after the fresh build | Pass: tracked milestone bundles match; tracked bundles were not edited |
| Fresh local package, installed with optional dependencies omitted; `tools/ci/pack-smoke.mjs 0.18.1` with each runtime | Bun 9/9; Node 9/9 |
| `git diff --check` | Pass |

This completes the pending Engine.IO work in the [WebSocket security record](2026-12-02-websocket-dependency-security.md) and supersedes its remaining audit findings. The [earlier Bun/Node verification record](2026-12-02-bun-node-0181-verification.md) preserves the initial five-finding audit as historical evidence.

## Left open

- Native Windows/macOS launcher acceptance remains open; this verification covers Linux.
- Changes remain uncommitted. A later merge/release requires committing and running clean-clone local CI at that ref; no new `Local-CI: pass` proof is claimed here.
