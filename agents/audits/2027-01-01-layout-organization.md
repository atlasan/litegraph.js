# Layout and organization

> **Date** 2027-01-01 · **Kind** audit · **Status** final · **Base** `LG/dev` @ `b813b2d0`

Source review of the editor controls, gesture and history paths, engine adapters and spatial groups. The locations below refer to the base revision. See the [track and acceptance cases](../plans/2027-01-01-layout-organization.md).

| # | Severity | Finding | Evidence at base | Disposition |
|---|---|---|---|---|
| 1 | High | A pinned node could initiate a drag transaction and guide search. Even with no position change, release called movement hooks and saved a change. Stationary pins could also attract a moving node. | `src/lgraphcanvas.js:4122,4235–4307` | Guard both sides of snapping and test event silence. |
| 2 | High | Keyboard movement rounded every selected node to the grid. Nudge, group carry and edge alignment could move pinned nodes. | `src/extensions/keyboard_helper.js:105`, `src/lgraphcanvas.js:3449,9539`, `src/lgraphgroup.js:133` | Share one position lock check. |
| 3 | Medium | A single selected node implicitly expanded the operation to the entire graph. Quick start picked a different engine. | `src/extensions/view_tools.js:79`, `src/litegraph-editor.js:283` | Route both through one optional editor command. |
| 4 | High | Flat layout could finish after an edit and fit a frame by recomputing its members in the old rectangle after movement. Group IDs and node IDs may coincide. | `src/lgraph.js:2439–2505`, `src/lgraphgroup.js:187,225` | Build temporary boxes, validate the original membership and reject stale proposals. |
| 5 | Medium | The core add path also runs when restoring documents. Slot insertion sets the final position after adding, and search can apply a preset and connect sockets late. | `src/lgraph.js:1577`, `src/searchbox.js:995–1048`, `src/lgraphcanvas.js:10459–10508` | Place single interactive insertions after sizing and connection in the originating edit. |
| 6 | Medium | Frame membership follows a reduced overlap test for nodes, strict enclosure for child frames and point containment for reroutes. A bounding rectangle can capture strangers. | `src/lgraphgroup.js:225–257` | Check all three before accepting an edit. Defer persistent assignments to a separate compatibility pass. |

## Verdict

Keep the existing engine registry and saved spatial frames. The editor owns scope, policies and previews. The shared canvas owns gesture safety even in a host that omits all bundled extensions.
