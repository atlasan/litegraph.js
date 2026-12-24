# Editor feedback, 24 December

> **Date** 2026-12-24 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `bbfbe82a` · **Plan** none for the fixes; the wider wishes are in [everyday nodes and Live mode](../plans/2026-12-24-everyday-nodes-and-live-mode.md)

Feedback from using the editor: concrete faults fixed, each behaviour with a setting, and the wider wishes written up as a plan.

## Changes

- **Slot click areas** follow the drawn socket plus 2 units (6 for a finger): `LiteGraph.Canvas.SlotHitMargin`, `SlotHitMarginTouch`.
- **Search:** strong name matches lead in every order (`LiteGraph.Search.StrongFirst`). Scores were already right; the Category, A–Z and usage orders ignored them.
- **Menus:** the arrow keys skip separators.
- **Exposed properties:** the inputs, outputs and widgets added for properties can be removed from Details and the node menu; those of the node type cannot.
- **Smallest node size:** `LiteGraph.Node.ResizeLimit` (off by default), also per node.
- **Removing a node** keeps Details open and empty (`LiteGraph.Panel.NodeRemoved`) and takes its card away.
- **Draft bar** leaves after 3 edits (`LiteGraph.Editor.DraftBarEdits`). The earlier draft is kept apart, because the autosave overwrote it 2 seconds after the first new edit.
- **Interface nodes:** Button, Toggle, Number, Knob, Horizontal Slider and Progress draw below widgets added for their properties.
- **Live mode:** Combo, Color and Inner Slider show. Widgets of nodes drawn whole in Live mode, also through `flags.live`, were nearly transparent: they used the opacity the editing view fades to.

## Verification

| Check | Result |
|---|---|
| Lint, build, strict types, package check, classic scripts | pass |
| Jest | all pass; `interop.test.js` (fixed 30 ms waits) and `reroute-editing.test.js` (a time limit) failed on a loaded machine and pass when run on their own |
| `npm run test:integration` | 317 pass |
| `npm run check:browser` | 53/53 (Firefox 162) |
| `npm run check:execution-parity` | 5/5 |
| Editor by hand (`/editor/editor_build.html`) | search in Category order, menu arrow keys, Number and Knob with property widgets, Details after a removal, Combo stepped in Live mode, draft bar and its menu entry |

New tests: [editor feedback](../../test/editor-feedback.test.js), [slot hit area](../../test/slot-hit-area.test.js).

## Left open

- The wider wishes: done the same day, [record](2026-12-24-everyday-nodes-and-live-mode.md).
