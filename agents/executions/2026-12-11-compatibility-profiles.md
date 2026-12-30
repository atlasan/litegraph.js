# feat: add versioned graph compatibility profiles

> **Date** 2026-12-11 · **Kind** execution · **Status** implemented · **Base** `LG/dev` @ `5efac000`

Adds namespaced version-1 graph/node markers, atomic explicit adoption for ambiguous imports, typed host defaults/resolvers, editor choice, linked/nested save stability and public resource-only owner disposal. The CLI preserves existing policies, geometry, permissions and non-overwriting backups. Frozen historical fixtures and four curated examples establish provenance; no library-version heuristic or runtime callback deserialization is used.

Verification: the unchanged combined working tree passed `npm run check`: 98 suites, 1,642 Jest tests, 224 integration tests, 12 builds, strict consumers/package contracts, 38 Firefox smoke cases and five execution parity cases. The three policy suites pass 31 tests; the migration CLI passes three integration cases. Final committed-tree release proof is recorded separately.

Accepted policies: [session lifetime](../memories/decisions/0011-session-lifetime-compatibility.md), [output retention](../memories/decisions/0012-output-retention-compatibility.md). [Policy guide](../../docs/guide.md#versioned-session-and-retention-policies-0183-rc0).
