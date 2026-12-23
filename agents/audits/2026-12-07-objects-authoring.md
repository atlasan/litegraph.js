# Objects authoring review

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed all ten [Objects registrations](../../src/nodes/objects.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md). Type IDs, property keys, authored port order and execution declarations are stable.

| Node | Findings and compatibility boundary |
|---|---|
| Properties, Object Keys | Publish an empty list when no object is available. Preserve own enumerable key ordering. |
| Get Property | Clear the previously published value on input loss. Preserve linked references and inherited property reads. |
| Property Widget | Keep a single picker and refresh on scheduled execution, including in-place changes. Preserve the saved selection and connection-time refresh. |
| Method Widget | Clear method and return outputs on receiver loss or selection failure. Discover methods from data descriptors, so refreshing does not invoke unrelated getters. Preserve explicit method lookup, stored argument positions, constructor action label and legacy deferred action delivery. |
| Evaluate Object | Enforce the script gate for compilation and execution. Cache the compiled body for the current source, never the evaluated result. Keep DATA, source text and length limit. |
| Event Function | Keep the stable callback identity, event port and existing payload behavior. |
| Set Property | Preserve in-place mutation and skipped writes for undefined. |
| Merge Objects | Preserve enumerable copying, B precedence, reuse and accumulation until Clear. |
| JSON Editor+ | Resolve paths through own data, address the root through the blank selection, and show sibling paths from the correct parent. Retain the three saved properties and dotted-path representation. |

[Regression tests](../../test/objects-authoring.test.js) [Implementation record](../executions/2026-12-07-objects-authoring.md)
