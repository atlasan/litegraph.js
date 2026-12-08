# Strings authoring review

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed all eight [Strings registrations](../../src/nodes/strings.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md). Seven generated wrappers became named classes with the same registered titles, port names and types, saved defaults, and pure execution declarations.

| Node | Behavior and compatibility boundary |
|---|---|
| To String | Preserve JSON conversion for plain objects with the existing string-conversion fallback. |
| Compare | Preserve case-sensitive text equality and loose coercion across types. |
| Concatenate | Preserve argument order, JavaScript coercion, and pass-through when an operand is undefined. |
| Contains | Preserve case-sensitive substring matching, array membership, and missing-query behavior. |
| To Upper Case | Preserve uppercase conversion and non-string pass-through. |
| Split | Preserve nullish separator fallback, blank-as-space splitting, and sparse rows for mixed arrays. |
| To Fixed | Clamp execution precision to the valid range so a saved setting can no longer throw a range error. Retain the saved value for editing. |
| To Table | Publish null and zero rows on absent or invalid input, then recover when input returns. Preserve trimming, delimiter rules and the legacy value property. |

[Regression tests](../../test/strings-authoring.test.js) [Implementation record](../executions/2026-12-07-strings-authoring.md)
