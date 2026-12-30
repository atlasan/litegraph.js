# Strings authoring pass

> **Date** 2026-12-07 · **Kind** execution · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

Reviewed all eight Strings registrations and updated the [public guide](../../docs/guide.md#built-in-strings-nodes). The [audit](../audits/2026-12-07-strings-authoring.md) records the compatibility boundaries.

## Verification

- Five [focused regressions](../../test/strings-authoring.test.js) cover saved precision, empty and missing table input, and a wired Split save/reopen.
- The input-guard, node-definition and golden-workflow suites passed 183 tests and 26 unchanged snapshots.
- The complete `npm run check` passed on Node 22.23.4. It covered all 12 builds, strict declarations, 1,309 Jest tests and 46 snapshots, 185 integrations, package and classic entries, 34 Firefox smoke scenarios and five browser-to-Node parity cases. `git diff --check` passed.
