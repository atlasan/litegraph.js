# WebGL FX authoring pass

> **Date** 2026-12-07 · **Kind** execution · **Status** verified · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

Added alias-safe rendering for the FX nodes and shared Texture target callers. The [audit](../audits/2026-12-07-webgl-fx-authoring.md) records the compatibility boundaries, including the distinct existing interpretation of reuse among affected nodes.

## Verification

- [WebGL regression cases](../../tools/tests/webgl-guard.test.mjs) cover aliased handles, scratch cleanup after failure, Texture Mix identity, and switching from reuse to copy.
- Firefox readback passed in WebGL 1 and 2. Mixing solid red and blue in reuse mode produced purple in the selected input texture. Switching to copy left those pixels intact. Generic gamma preserved the source and kept its output identity through feedback, and Bokeh passed red through its feedback path. Both contexts reported zero WebGL errors.
- `npm run check` passed with 1,368 Jest tests, 46 snapshots, 194 integration tests, 34 Firefox smoke checks and five execution parity cases.
