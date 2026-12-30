# fix: preserve explicit legacy network session lifetime

> **Date** 2026-12-11 · **Kind** execution · **Status** implemented · **Base** `LG/dev` @ `76d66b21`

NBC-4: ordinary Stop preserves an explicitly legacy WebSocket/WebRTC session. Current Stop closes it. Reconfigure, removal and owner disposal always release resources; disposed decoder registrations and stale transport callbacks cannot return. Nested graph ownership is covered without deleting saved interfaces. Independent shared services remain host-owned.

Verification: the unchanged combined working tree passed `npm run check`: 98 suites, 1,642 Jest tests, 224 integration tests, 12 builds, strict consumers/package contracts, 38 Firefox smoke cases and five execution parity cases. The three policy suites pass 31 tests; the migration CLI passes three integration cases. Final committed-tree release proof is recorded separately.

Accepted policies: [session lifetime](../memories/decisions/0011-session-lifetime-compatibility.md), [output retention](../memories/decisions/0012-output-retention-compatibility.md). [Policy guide](../../docs/guide.md#versioned-session-and-retention-policies-0183-rc0).
