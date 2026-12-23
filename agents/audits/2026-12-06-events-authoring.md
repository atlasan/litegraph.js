# Events authoring review

> **Date** 2026-12-06 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with the Basics work

Reviewed all registrations in [events.js](../../src/nodes/events.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md). The [focused regressions](../../test/events-authoring.test.js) supplement the execution-model, call-scope and golden-workflow suites.

| Node | Finding and compatibility decision |
|---|---|
| Log Event | Info and debug log arguments are observable. Preserve both levels and their existing arguments. Document the purpose of each. |
| Trigger | Every-execution mode suppressed the selected branch on changed samples. A numeric zero was also treated as an initialization sentinel. Track the first sample separately and preserve branch-before-change ordering and the change-only baseline. |
| Sequence | Preserve immediate dispatch, legacy call IDs, per-branch scopes, compact placement, and optional slot indices. Cover these with existing traces and round trips. |
| WaitAll | Dedicated exec ports could prevent completion, and input removal could shift arrival flags onto other ports. Use actual action slot identity and exclude exec ports. Preserve the final payload and stop/start behavior. Add Port is one history entry. |
| Stepper | Add Port is one history entry. Preserve wired selection, existing wrap behavior, saved index and output order. |
| Filter Event | Keep blank-disabled filters, loose comparison and null-payload exclusion. Coercion is part of existing workflows. |
| Branch | Preserve action-time condition sampling and unchanged payload forwarding. |
| Counter | Count-by-execution sent the event before publishing the count. Publish first with unchanged payload and trigger path. |
| Delay | A re-entrant arrival could age immediately within the step that created it. Age only work queued at entry and skip non-finite durations. Preserve immediate delivery for nonpositive durations and the existing tick modes. |
| Timer | The optional tick output was hardcoded to index 1 and published after the event. Resolve by name and publish before delivery. Retain the characterized elapsed-time cadence, including existing behavior on a zero-duration initial frame. |
| Semaphore | Keep initial closed state, action routing and the step-published boolean. Changing the published value's sampling time is outside this pass. |
| Once | Preserve the first payload, reset behavior and instance-local latch. |
| Data Store | The serialize toggle checked the wrong field after cloning. Exclude transient values before the JSON clone and emit a null saved value. Preserve the saved shape, enabled JSON serialization and capture timing. |
| Switch | Preserve selection stringification and matching by name or label. Preserve one dispatch per changed selection and the default route. |

The pass improves help across the pack and retains registered type IDs, property keys, port names and execution declarations. The observable changes above have focused regression coverage. [Execution record](../executions/2026-12-06-events-authoring.md)
