# Graphics authoring review

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed all ten [Graphics registrations](../../src/nodes/graphics.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md). Kept type IDs, authored port order, property keys, widgets and mode defaults. Palette is registered under Color and falls outside this review.

| Node | Findings and compatibility boundary |
|---|---|
| Plot | Retain only the visible history after resizing. A connected slot with link ID zero remains visible. |
| Image | Ignore callbacks from superseded loads, release owned object URLs and clear old frames when replacing the source. Save a blank URL for a dropped file because its object URL is only valid in the current session. |
| Frame | Keep the input and preview sizing behavior. |
| Image Fade | Use the live blend value without overwriting the saved fallback. Apply edited dimensions to the reused canvas. |
| Crop Image | Clear the reused surface on each step. Missing and unsupported sources produce null. Preserve crop coordinates and scale. |
| Canvas | Keep the reusable canvas, autoclear and Clear action. |
| Draw Image and Draw Rectangle | Apply opacity and rectangle color for one draw, restoring the context afterwards. Keep in-place mutation. |
| Video | Accept zero as a normalized seek, release discarded media and clear old data when changing sources. Retain the existing muted autoplay and timing outputs. |
| Webcam | Invalidate outstanding permission requests on stop, removal or a facing change. Release late results and active tracks. Keep optional dimension and stream event ports. |

Video still displays four legacy controls whose handler has no active implementation. They retain their existing behavior in this pass.

[Regression tests](../../test/graphics-authoring.test.js) [Implementation record](../executions/2026-12-07-graphics-authoring.md)
