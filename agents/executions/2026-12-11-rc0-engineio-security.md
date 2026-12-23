# RC0 optional Engine.IO security patch

> **Date** 2026-12-11 · **Kind** execution · **Status** implemented · **Base** `LG/dev` @ `1b370b4d`

The full release audit discovered [GHSA-c8pq-854x-25q2](https://github.com/advisories/GHSA-c8pq-854x-25q2): optional Engine.IO servers before 6.6.13 can exhaust memory on fragmented polling POST bodies. The override advances only 6.6.12 to 6.6.13; the lockfile changes one package. The maintained [fix](https://github.com/socketio/socket.io/commit/f0df289) buffers bytes and caps buffered chunks. MIT license and Node >=10.2.0 remain the same. The new ws dependency range accepts this repository's already-pinned 8.23.0; no additional package version changes.

The npm registry reports 6.6.13 published 2026-11-23T11:54:55.863Z, 18 days before this review, beyond the [14-day confirmation boundary](../memories/decisions/0010-dependency-free-core.md). Security maintenance is within the approved release work; no young-patch exception is required.

Verification before this manifest-only commit: real network lifecycles, optional node dependencies and runner security pass 22 integration tests; `npm audit --omit=dev` reports zero vulnerabilities. The unchanged runtime code already passed the clean-clone gate (1,642 Jest, 224 integrations, 38 Firefox, five parity, snapshot), packed Bun/Node consumers 11/11 each and ComfyUI 79/79. That candidate full run failed audit and one Bun logging case timed out at its existing 5s limit; it is not a release pass. A fresh full clean-clone run of this security revision is required and recorded in the publication ledger. No runtime bundle changes are needed for this optional dependency override.
