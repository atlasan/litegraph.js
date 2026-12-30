# Color authoring review

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed [Palette](../../src/nodes/graphics.js), the sole `color/*` registration, against the [contributor contracts](../plans/2026-12-06-node-authoring.md). It stays in the Graphics pack and evaluates without browser APIs.

- Preserve the `color/palette` type, `f`, `Color`, and `Hex` slots, four property keys and defaults, and execution mode. Keep stop order, endpoint clamping, midpoint fallback, fresh RGB arrays, and the historical CSS `rgba(...)` output.
- A single stop previously indexed a missing neighbor at interior factors. Malformed property values could throw or produce invalid channels. Parse usable hex stops at execution time and leave saved values editable. Expand shorthand and keep the RGB channels of colors with an alpha component.
- With no usable stops, clear both outputs and the preview tint. A tint change requests a canvas redraw. Publication still happens during scheduled execution.

[Regression tests](../../test/color-authoring.test.js) [Implementation record](../executions/2026-12-07-color-authoring.md)
