# Input authoring review

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed [Gamepad](../../src/nodes/input.js), the sole `input/*` registration, against the [contributor contracts](../plans/2026-12-06-node-authoring.md).

| Area | Finding and compatibility boundary |
|---|---|
| Saved graph | Keep `input/gamepad`, property keys and defaults, default and optional port names and order, and the existing scheduled execution mode. |
| Host polling | Keep the standard and prefixed accessors and forward scan from the selected slot. Scan the supplied list, skip disconnected entries, and treat absent or blocked access as unavailable. Sample host objects without adding a mapping property to them. |
| Data and preview | Keep numeric buttons, directional masks, dead zone, and reusable stick arrays. Clear preview and button history when a controller disappears. Missing elements in partial reports produce neutral values. |
| Press events | Keep named events payload-free and honor explicit legacy host hints. Derive named press events from standard samples and publish the current data before delivery. Map the generic event to the correct directional and home names, and reset edge history after a controller change. |

[Regression tests](../../test/input-authoring.test.js) [Implementation record](../executions/2026-12-07-input-authoring.md)
