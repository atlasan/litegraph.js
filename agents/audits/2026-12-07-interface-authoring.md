# Interface authoring review

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed [all ten widget registrations](../../src/nodes/interface.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md). Preserved type IDs, authored port order, property keys and defaults, widget names and execution declarations.

| Area | Finding and compatibility boundary |
|---|---|
| Button | Keep the event payload and press-before-event order. Publish false on release or cancellation. |
| Toggle and Combo | Keep output-before-event ordering. Read wired values without storing them in the saved fallback. Combo keeps the semicolon list format and accepts a cleared list. |
| Number | Keep click direction, vertical drag increments, modifier scaling, double-click editing and saved step. Gesture cleanup avoids an extra click after a drag. Exponent-form steps set display precision. |
| Knob and H.Slider | Draw from saved values and enter edits through the property API. Preserve drag directions, saved ranges and scheduled output modes. Degenerate ranges draw a finite position. |
| Inner Slider | Use the bound property API and read the wired value separately. Keep the existing slider widget and configuration. |
| Progress, Text and Panel | Keep the existing data ports and formatting settings. Progress guards degenerate ranges. Text keeps multiline and numeric formats while correcting center alignment. Panel reflects edited colors, height and corner radius. |

Direct control drags group the sampled changes in one history entry. Cancelling a gesture releases the control and keeps edits that were already made during the drag. Existing Text and Panel widget descriptors are preserved.

[Regression tests](../../test/interface-nodes.test.js) [Implementation record](../executions/2026-12-07-interface-authoring.md)
