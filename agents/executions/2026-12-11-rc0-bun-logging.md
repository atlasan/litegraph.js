# RC0 Bun cyclic logging correction

> **Date** 2026-12-11 · **Kind** execution · **Status** implemented and verified · **Base** `LG/dev` @ `3844b365`

Full release validation exposed a Bun-only 5s timeout in the unchanged cyclic logging contract. A minimal native `JSON.stringify` probe on Bun 1.4.4 took about 5.7s to reject a self-reference. Moving the console cleanup callback did not resolve it; that experiment was not adopted. The production formatter now rejects ancestor cycles in a JSON replacer before native cycle detection, returning its existing `[Invalid JSON]` result. Repeated sibling references and `toJSON` conversion remain valid, with explicit assertions. No output slots, saved defaults, permission checks or ordinary logging format changes.

Verification: all 15 Sys cases pass on Bun at their original timeout; the logging case completes in about 5ms. `npm run build:milestone`, `npm run check:fresh` pass. The required `npm run check` passed its lint/build/types/Jest/integration/package/classic stages; node search opening timed out in its first Firefox stage (9/38), then the unchanged isolated browser retry passed 38/38 and the remaining parity stage passed 5/5. Combined pre-commit verification: 98 Jest suites / 1,642 tests / 46 snapshots, 224 integration tests, 12 builds, strict consumers/package contracts, 38 Firefox smoke and five execution parity cases. Only the two Node runtime milestone bundles changed. The browser ESM bundle remains byte-identical to the already tested RC0 host vendor.

The final committed-target full release CI and linked host acceptance are recorded separately in the RC0 publication ledger. Earlier failed/partial candidates are not release proof.
