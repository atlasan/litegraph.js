# WebGL Textures authoring pass

> **Date** 2026-12-07 · **Kind** execution · **Status** verified · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

Fixed source handling, preview freshness, Color fallback and Downsample lifetime while retaining the existing saved interfaces. The [audit](../audits/2026-12-07-webgl-textures-authoring.md) records the compatibility boundaries.

## Verification

- `node tools/tests/webgl-guard.test.mjs` passed all 16 cases against the locally built package. The new cases cover source outputs, drop supersession and removal, saved Color fallback and precision changes, preview readback, and Downsample feedback and failure cleanup.
- A Firefox WebGL probe dropped a generated red 4×4 PNG, checked its saved filename, and read back red pixels after reducing it to 2×2 and feeding that result back to reach 1×1. A second probe decoded a 4×4 DXT1 DDS drop and read back the expected red pixels after sampling it. WebGL reported no errors.
- Compared the registration lines in `gltextures.js` with the branch base. All 40 type IDs and their order matched.
- `npm run check` passed with 1,368 Jest tests, 46 snapshots, 192 integration tests, 34 Firefox smoke checks and five execution parity cases.
