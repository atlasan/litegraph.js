# Watch authoring pass

> **Date** 2026-12-07 · **Kind** execution · **Status** verified · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

Reviewed the dedicated Tree display and legacy Watch migration. The [public guide](../../docs/guide.md#watch-tree-display) describes Tree interaction and the [audit](../audits/2026-12-07-watch-authoring.md) records the compatibility boundaries.

## Verification

- The [tree regressions](../../test/watch-tree.test.js), Basics lifecycle, catalog compatibility and golden workflow suites passed 49 tests and 26 unchanged snapshots.
- The new regressions cover branch path collisions, viewport hit testing, sampling without getter access, and refresh after a stopped input changes.
- A Firefox pointer probe loaded the Watch pack in the source editor, migrated a saved `watch/value` from the bundled Three example, and checked that a branch click followed by pointer movement expanded the branch without moving the node or changing the graph revision. It also checked that disconnecting cleared the display while stopped.
- `npm run check` passed with 1,368 Jest tests, 46 snapshots, 187 integration tests, 34 Firefox smoke checks and five execution parity cases.
