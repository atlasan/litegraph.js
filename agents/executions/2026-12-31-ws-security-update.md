# WebSocket security update

> **Date** 2026-12-31 · **Kind** execution · **Status** final · **Base** `wt/roadmaps-state-review-53bd75` @ `ded7219d` · **Decision** [0010](../memories/decisions/0010-dependency-free-core.md)

`ws` goes from 8.23.0 to 8.23.4, for the direct pin and every nested copy. The core does not use it; the example runner and the optional network nodes do.

| | |
|---|---|
| Fixed | [GHSA-rx28-c24h-x234](https://github.com/advisories/GHSA-rx28-c24h-x234), [GHSA-w7p6-25gg-jppr](https://github.com/advisories/GHSA-w7p6-25gg-jppr) (8.23.2); [GHSA-8862-65x6-997w](https://github.com/websockets/ws/security/advisories/GHSA-8862-65x6-997w), [GHSA-25qv-j4h4-x525](https://github.com/websockets/ws/security/advisories/GHSA-25qv-j4h4-x525) (8.23.4). Each lets a remote peer exhaust or crash the process |
| Published | 2026-12-18, under the 14 days of decision 0010. Confirmed by the user on 2026-12-31 (SEC-1) |
| Other changes | Stricter handshake and extension checks; no API change in the release notes |

## Verification

| Check | Result |
|---|---|
| `npm audit --omit=dev` | 0 vulnerabilities; 3 high before |
| `npm ls ws --all` | One copy, 8.23.4; no other package changed in the lockfile |
| Network and runner tests, with Socket.IO over polling and WebSocket | Node 18 of 18, Bun 18 of 18 |
| Local CI | See the merge commit |
