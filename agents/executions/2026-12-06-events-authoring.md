# Events authoring pass

> **Date** 2026-12-06 · **Kind** execution · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with the Basics work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

Reviewed all 14 registrations in the Events pack. Added per-node usage guidance and updated the [public guide](../../docs/guide.md#built-in-events-nodes). The [audit](../audits/2026-12-06-events-authoring.md) records the behavior reviewed and the compatibility boundaries for each node.

## Verification

- Nine [focused regressions](../../test/events-authoring.test.js) cover dispatch and publication order, optional and removed port indices, re-entrant delays, transient Data Store serialization and port undo/redo.
- The existing Events, execution models, call scopes and golden suites passed 268 tests and 26 unchanged snapshots.
- The complete `npm run check` passed on Node 22.23.4. It covered all 12 builds, strict declarations, 1,262 Jest tests and 46 snapshots, 185 integrations, package and classic entries, 34 Firefox smoke scenarios and five browser-to-Node parity cases. `git diff --check` passed.
