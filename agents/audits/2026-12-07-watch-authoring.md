# Watch authoring review

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed [the Watch pack](../../src/nodes/watch.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md). It supplies the Tree display and the automatic `watch/value` replacement for `basic/watch`.

| Area | Finding and compatibility boundary |
|---|---|
| Saved graph | Keep the replacement mapping, saved display and clipping keys, resolved input, layout and mode. Expansion and Load More are transient editor state. |
| Sampling | Refresh the snapshot during execution, when selecting Tree, and when its input connection changes. Connection callbacks sample the link's current value without pulling the source. |
| Inspection | Reuse the shared Watch snapshot. Read array length from its own descriptor and display undefined values explicitly. Keep the existing inspection limits. |
| Rendering and interaction | Use the current canvas context only during draw. Branch paths escape keys and distinguish Load More actions. Hit regions stay inside the node. Clicks request redraw and consume the control press. |

[Regression tests](../../test/watch-tree.test.js) [Implementation record](../executions/2026-12-07-watch-authoring.md)
