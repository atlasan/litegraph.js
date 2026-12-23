# fix: preserve explicit historical output retention

> **Date** 2026-12-11 · **Kind** execution · **Status** implemented · **Base** `LG/dev` @ `ea62e548`

NBC-5: explicit legacy Selector/Property Reader retains only the historical absent-value cases. Image retains a usable completed frame only from replacement until the next execution, releases superseded pending resources and rejects stale callbacks. Current semantics stay the new-graph default. Native owned URLs, restart after owner disposal, source-captured traces and node/slot identity are covered. File/JSON/Script permission and retention fixes remain intact.

Verification: the unchanged combined working tree passed `npm run check`: 98 suites, 1,642 Jest tests, 224 integration tests, 12 builds, strict consumers/package contracts, 38 Firefox smoke cases and five execution parity cases. The three policy suites pass 31 tests; the migration CLI passes three integration cases. Final committed-tree release proof is recorded separately.

Accepted policies: [session lifetime](../memories/decisions/0011-session-lifetime-compatibility.md), [output retention](../memories/decisions/0012-output-retention-compatibility.md). [Policy guide](../../docs/guide.md#versioned-session-and-retention-policies-0183-rc0).
