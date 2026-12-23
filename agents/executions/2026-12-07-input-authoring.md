# Input authoring pass

> **Date** 2026-12-07 · **Kind** execution · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work · **Plan** [Practical node authoring](../plans/2026-12-06-node-authoring.md)

Reviewed Gamepad, the only Input node, and documented polling and output behavior in the [public guide](../../docs/guide.md#built-in-input-nodes). The [audit](../audits/2026-12-07-input-authoring.md) records the saved schema and execution boundaries.

## Verification

- Four [focused regressions](../../test/input-authoring.test.js) cover the default schema, standard and prefixed access, sparse and frozen reports, missing controllers, data ordering, and named and generic press events.
- The Input and golden workflow suites passed 30 tests and 26 unchanged snapshots, including the saved Features and Benchmark workflows.
- A comparison with the prior implementation matched linked slot data and optional port definitions across 132 complete standard controller reports.
- `npm run check` passed on Node 22.23.4. It covered all 12 builds, strict declarations, 1,331 Jest tests and 46 snapshots, 185 integrations, package and classic entries, 34 Firefox smoke scenarios and five browser-to-Node parity cases. `git diff --check` passed.
- The gamepad fixtures use simulated host input. Physical controller behavior was outside this verification.
