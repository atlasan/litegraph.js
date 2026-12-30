# Logic authoring review

> **Date** 2026-12-06 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with the Basics and Events work

Reviewed all registrations in [logic.js](../../src/nodes/logic.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md). The [focused regressions](../../test/logic-authoring.test.js) supplement the execution-model, call-scope and golden-workflow suites.

| Node | Finding and compatibility decision |
|---|---|
| Selector | An undefined selected value could leave an unrelated previously selected value on the output. Publish the selection on every execution and exclude action ports from wrapping. Keep optional choices and their saved indices. |
| Sequence | A property edit replaced a wired list until the wire changed again. Invalidate the cached list key on edits so the current connection wins. Preserve wrapping, numeric text indices and last-valid-list behavior on missing or invalid list data. |
| AND, OR | The nodes passed string indices to a reader that interprets strings as names. Use numeric indices and exclude control ports. Preserve truthiness and optional inputs. |
| NOT | Keep inversion of truthiness, including the disconnected case. Clarify node help. |
| CompareBool | The string-index bug masked unequal values. Using null as a sentinel could also hide mismatches. Compare the first data value against the remaining values, retaining loose equality and saved port order. |
| IF | Keep triggered delivery, payload, call options and change detection on Always steps. Existing call-scope tests cover the mode distinction. |
| FOR | An infinite end or an index too large to advance could lock the synchronous loop. Validate the numeric range and finish invalid ranges through the existing optional completion port. Preserve iteration scopes and break delivery. |
| ForEach | Invalid input left a rejected invocation armed for a later execution. Clear the invocation without dispatching a body or completion. Preserve the array snapshot, index and element publication, and break semantics. |
| WHILE | An infinite limit bypassed the safeguard. Use the existing default for non-finite limits and preserve finite limit behavior, condition refresh, completion order and strict-mode refusal. |

The pass retains saved type IDs, port names and indices, property keys, and execution declarations. [Implementation record](../executions/2026-12-06-logic-authoring.md)
