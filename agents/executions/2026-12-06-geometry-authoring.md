# Geometry authoring pass

> **Date** 2026-12-06 · **Kind** execution · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

Reviewed all 12 active Geometry registrations and updated the [public guide](../../docs/guide.md#built-in-geometry-nodes). The [audit](../audits/2026-12-06-geometry-authoring.md) records the defects, compatibility boundaries and GPU verification limits.

## Verification

- Eight [focused regressions](../../test/geometry-authoring.test.js) cover packed point normals, gl-matrix-only instances and transforms, affected cache revisions, script permission, mesh replacement and a Polygon-to-Extrude save/reopen.
- The input-guard suite passed 150 tests.
- The complete `npm run check` passed on Node 22.23.4. It covered all 12 builds, strict declarations, 1,304 Jest tests and 46 snapshots, 185 integrations, package and classic entries, 34 Firefox smoke scenarios and five browser-to-Node parity cases. `git diff --check` passed.
