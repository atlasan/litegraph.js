# Reroutes and wire editing

> **Date** 2026-12-19 · **Kind** plan · **Status** accepted · **Base** `LG/dev` @ `1c23c423`

Make reroutes and wires one predictable editing model, at least as fluent as Unreal Engine's Blueprint wires (knots), while keeping the ComfyUI 0.4 / 1.0 reroute document form byte-compatible. Today the link center marker, native reroutes and floating reroutes look alike but act differently, wires can't be grabbed along their length, a dragged link can't be dropped on a reroute, and starting a link from a reroute needs Shift. This plan replaces the overlapping gestures with one hit-test order and one gesture table, adds the missing connections (drop on a reroute, waypoints while dragging), and covers legacy `Reroute` nodes. It extends idea GRP-07 (reroute audit).

## Context

What exists (see the [codebase map](../memories/codebase/README.md)):

- **Model:** [`src/reroute.js`](../../src/reroute.js) is a point with `id`, `pos` and `parentId`. Chains run from the target back to the origin: a link's `parentId` is the reroute nearest its target. Several links can share the head of a chain, so a reroute can fan out. `LGraph` holds `reroutes` and `floating_links`. Floating links are chains left attached to one end after a disconnect, under `LiteGraph.keep_floating_reroutes`. Load and save follow ComfyUI 0.4 (`extra.reroutes` + `extra.linkExtensions`) and version 1 (top-level `reroutes`, `floatingLinks`); see [`src/lgraph.js`](../../src/lgraph.js) (`addReroute`, `removeReroute`, `routeLink`, `_configureReroutes`) and [`comfy_interop.js`](../../src/extensions/comfy_interop.js).
- **Gestures**, in `LGraphCanvas.processMouseDown` ([`src/lgraphcanvas.js`](../../src/lgraphcanvas.js)):
  - **On a reroute:** a drag moves it, with the selection. A double click removes it. Shift+click adds it to the selection, and Shift+drag starts a new link from the output that feeds it.
  - **On the link center marker:** an 8×8 px box at the midpoint of the link's last segment. A click opens the link menu: Add Node, Add Reroute, Remove Reroutes, Delete (sentence case and right click after `LG/dev_editor_feedback`). A drag detaches the link's input end and moves it.
- **Drops:** `_dropLink` connects to a node slot or the node body, or opens the release menu on empty space. A reroute is never a drop target.
- **Drawing:** `renderLinkPath` forces every segment to leave rightwards and arrive leftwards, even when the next point is behind. `drawReroutes` draws a 5 px dot in the link colour, which is close in look to the center marker.
- **Hit testing:** there is no hit test on the wire itself, only the center box. `Reroute.radius` is 7 graph units, so the target shrinks when you zoom out.

### Problems seen in the code

| # | Symptom | Cause |
|---|---|---|
| P1 | The center marker and a reroute look alike but behave differently: a drag moves the reroute, but on the marker it unplugs the input | Two separate gesture branches with no shared vocabulary |
| P2 | Hard to connect to a reroute | No drop target on reroutes, and a plain drag moves the reroute; starting a link needs Shift |
| P3 | Hard to add another reroute | Only from the marker's menu, and the marker sits on the last segment only. No double click on the wire and no waypoint while dragging |
| P4 | A reroute "disappears" from a link | A double click removes it instantly, which is easy to do by accident when a quick re-click was meant |
| P5 | Odd disconnects | Dragging the marker detaches the input. Deleting a link leaves a dimmed dashed floating chain that is not explained and can't be dropped onto |
| P6 | Wires loop strangely around reroutes | Segments are always right→left, whatever the direction to the next point |
| P7 | Small target when zoomed out | The hit radius is in graph units, not screen pixels |

### Reference behaviour (design only)

- **Unreal Engine Blueprint knots:** double-click a wire to add a knot. A knot has one input and fans out, and a drag from it starts a new wire. Alt+click breaks a wire. Ctrl+drag moves the wires on a pin. A node dropped on a wire is inserted. Knots take their type from what they carry, and their direction from their neighbours. Q straightens.
- **ComfyUI frontend 1.x native reroutes:** document form as above. The ComfyUI frontend is GPL-3.0, so it is a design reference only: no code is taken from it.
- **Comfy-Org/litegraph.js ≤ `ea0e1a8`** (MIT): the `Reroute` / `LinkConnector` design we already follow. Code may be adapted from it, with attribution.

## Scope

- **In:** one hit-test order; a gesture table for wires, reroutes and markers; dropping on and dragging from reroutes; inserting reroutes along a wire's whole length, in the right segment; waypoints while dragging; reroute direction and screen-space hit sizes; clearer floating chains; reroute commands; loading, converting and running legacy `Reroute` nodes; tests and docs.
- **Out:** automatic wire routing around nodes (an idea, not this plan); typed reroutes that convert values (reroutes stay pass-through and do nothing when the graph runs); any new *required* document field.

## Target interaction model

### Hit-test order

At the pointer, the first match wins:

1. a slot
2. a node (corrected during R1: nodes are drawn over wires and reroutes, and a press already checked nodes first)
3. a reroute
4. a wire marker
5. the wire body (new: distance to the drawn curve, ≤ 6 screen px)
6. a group
7. empty canvas

All radii are in screen pixels, with a floor in graph units.

### Gestures

| Where | Plain | Modifier |
|---|---|---|
| Wire body / marker, click | Select the link and highlight its chain | Alt+click: delete the link (UE) |
| Wire body / marker, double click | Insert a reroute here, in the right segment | — |
| Wire body / marker, drag | Insert a reroute here and drag it, to bend the wire | Shift+drag: move the input end (today's marker drag); Ctrl+drag: move the output end |
| Wire / marker, right click | Link menu (right click comes with `LG/dev_editor_feedback`): Add node, Add reroute, Remove reroutes on this link, Delete | — |
| Reroute, drag | **Decision R-A** (below) | The other of move / new link |
| Reroute, click | Select it; Shift/Ctrl adds to the selection | — |
| Reroute, double click | Select its whole chain (no longer removes it) | — |
| Reroute, Delete / Backspace | Remove it; its links reconnect to its parent (as today) | Shift+Delete: remove it and the links through it |
| Reroute, Alt+click | Remove the reroute and keep the link | — |
| Dragged link dropped **on a reroute** | Connect through it (below) | — |
| While dragging a link: **R**, or a click on empty canvas in click-to-connect | Drop a waypoint reroute and continue dragging | — |
| Link released on empty space | The release menu gets **Add reroute here**, which leaves a floating chain to finish later | — |
| Node dragged onto a wire | Insert the node, as Add Node does (`insertNodeOnLink`) | Setting; off by default |

### Dropping on a reroute

A reroute has one upstream source, which is the origin of the links through it. A dropped link connects as follows:

- **From an input:** connect that input to the reroute's source output, routed through the reroute (`parentId = reroute.id`). This is the missing "tap an existing wire" gesture.
- **From an output, when the reroute has a source:** replace the source of every link through it, as one transaction. Each target is type-checked, and the drop is refused, with a reason, if any target would break.
- **From an output, on a floating chain attached to an input:** the chain becomes a real link.
- **Type checks:** `LiteGraph.isValidConnection`. While dragging, a compatible reroute is highlighted and an incompatible one is dimmed, as slots are now.

### Drawing

- **Shape:** a reroute is drawn as a ring with a small arrow showing its flow direction, so it does not look like the wire marker. The marker becomes a small diamond, with one per segment so you can tell where Add reroute will go.
- **Direction:** each reroute's tangent is the normalised direction from its parent point to its child point. Splines pass through smoothly instead of forcing right→left. Linear and straight link modes keep their own corners.
- **Hover:** hovering a reroute or a wire highlights the whole chain and the links that fan out from it.
- **Floating chains:** drawn dashed, with a hint "Unconnected route: drop a link here", and they accept drops.

## Steps

| # | Step | Acceptance check |
|---|---|---|
| R0 | **Audit (GRP-07).** Tests that pin current behaviour and reproduce P1–P7, plus ComfyUI 0.4 and 1.0 round trips with shared, floating and subgraph reroutes | New cases in `test/reroutes.test.js` and `test/pointer-gestures.test.js`. The P-cases are marked `todo` until their step lands. Round trips are byte-identical |
| R1 | **Hit testing.** `LGraphCanvas.hitTest(x, y)` returns `{kind, item, segment}` in the order above. Wire-body distance comes from the points `renderLink` already samples (cached per frame, like `visible_links`). Radii are in screen px | A unit test for each kind; a 100-link graph stays under 1 ms for each hover |
| R2 | **Reroute gestures.** Drag per decision R-A, double click selects the chain, Delete / Alt+click per the table. Undo is one step for each gesture (`graph.transact`) | Pointer-gesture tests; one undo step for each gesture (with an earlier change first, per the undo-history gotcha) |
| R3 | **Drop on a reroute** in `LinkConnector.dropOnReroute(reroute, graph)`, with the three cases above, the type checks and the reason for a refusal | `test/link-connector.test.js` cases: from an input, from an output (replace), floating, incompatible |
| R4 | **Wire insertion.** `graph.addReroute(pos, link, { after })` inserts into the correct segment. Double click or drag on the wire body adds a reroute; Shift/Ctrl+drag keeps the old moves | Segment-order tests; a drag-insert is one undo step |
| R5 | **Waypoints while dragging.** R, or a click while click-connecting, drops a reroute. The release menu gets "Add reroute here" | The chain order after three waypoints; cancelling with Esc removes the waypoints from that drag |
| R6 | **Drawing.** Ring with arrow, diamond markers per segment, neighbour tangents, chain hover, floating hints. Behind the existing link render styles | Snapshot of path points in `test/link-view.test.js`; a browser check in `editor_build.html` |
| R7 | **Commands and keys.** "Straighten reroute" (align to the source y, UE Q), "Select chain", "Remove reroutes on link", "Insert reroute" — registered in `commands.js` / `keybindings.js` | The command tests; the key binding list in the docs |
| R8 | **Legacy `Reroute` nodes** (ComfyUI's frontend-only `Reroute` node, and old LiteGraph documents). A built-in pass-through `Reroute` node type (one `*` input, one fan-out output, typed by what is connected) loads and runs them unchanged. A command converts reroute nodes to native reroutes and back, as one undo step | Loading a ComfyUI document with `Reroute` nodes then saving it is byte-identical; convert there and back restores the links; the runner executes through the node |
| R9 | **Docs and records.** Guide section "Wires and reroutes" with the gesture table, `CHANGES.md`, roadmap track, codebase map, GRP-07 status | `npm run check`; the docs link check |

R0 and R1 are done ([record](../executions/2026-12-19-reroutes-r0-r1.md)), R2 ([record](../executions/2026-12-19-reroutes-r2.md)) R3 ([record](../executions/2026-12-19-reroutes-r3.md)) and R4 ([record](../executions/2026-12-19-reroutes-r4.md)). R1 had to land first. R2–R5 depend on it, but are independent of each other. R6–R8 can run in parallel with them (each touches different files: drawing, commands, interop / nodes).

## Decisions

Accepted 2026-12-19: the recommended answers for R-A to R-E.

| ID | Decision | Default |
|---|---|---|
| R-A | Plain drag on a reroute is a setting | moves it; a nub on the ring's flow side starts a link |
| R-B | Drag on the wire body is a setting | inserts a reroute and bends the wire; Shift/Ctrl+drag move an end |
| R-C | Double click on a reroute selects its chain | removing stays on Delete and Alt+click |
| R-D | Legacy `Reroute` nodes stay nodes on load | a command converts them; automatic conversion is opt-in |
| R-E | A node dropped on a wire inserts itself | off |

### Settings

Each behaviour is a structured option in `LiteGraph.settings`: a typed definition with a name, a tooltip or description, combo options or min/max/step/unit, and a default. All of them are defined together in one block in [`src/litegraph.js`](../../src/litegraph.js), so the editor's Settings tab shows them under **Canvas / Reroute** without extra UI code. Each is defined in the step that makes it do something, never earlier.

| Setting | Type | Default | Step |
|---|---|---|---|
| `LiteGraph.Canvas.Reroute.WireHitRadius` | number, px | 6 | R1 |
| `LiteGraph.Canvas.Reroute.HitRadius` | number, px | 9 | R1 |
| `LiteGraph.Canvas.Reroute.Drag` | combo `move` / `link` | `move` | R2 |
| `LiteGraph.Canvas.Reroute.DoubleClick` | combo `select-chain` / `remove` | `select-chain` | R2 |
| `LiteGraph.Canvas.Reroute.WireDrag` | combo `reroute` / `move-input` | `reroute` | R4 |
| `LiteGraph.Canvas.Reroute.NodeOnWire` | combo `off` / `insert` | `off` | R4 |
| `LiteGraph.Canvas.Reroute.Waypoints` | boolean | true | R5 |

Settings are saved through the registry's storage adapter, which is the browser's `localStorage` today. There is no settings file yet: exporting and importing a settings file is open (see Risks).

## Compatibility

- **Documents:** no new required fields. Reroutes still save as `{id, pos, parentId?, linkIds}`; floating links stay as they are. The direction arrow and tangents are computed, never stored. Waypoints are ordinary reroutes.
- **API:** `addReroute(pos, link)` keeps its meaning, and `{ after }` is optional. `getRerouteOnPos` stays. `hitTest` and `dropOnReroute` are additions, declared in `litegraph.d.cts`.
- **Behaviour changes** (marker drag, reroute double click) each sit behind the settings above. `CHANGES.md` lists them, and [docs/compatibility.md](../../docs/compatibility.md) gets a row for each.
- **Running graphs:** native reroutes stay visual-only. The legacy `Reroute` node passes its value through unchanged.

## Risks and open questions

- Hit testing the wire body costs time on large graphs. Mitigation: build a bounding-box pre-filter from the `visible_links` bounds that are already computed.
- Replacing the source on a shared reroute can rewire many links at once. The drop shows a count ("Rewire 4 links") in the hover hint, and is one undo step.
- The exact meaning of ComfyUI 1.0 `floating.slotType` for chains attached to an input needs a round-trip fixture from a current ComfyUI export (R0).
- Before R8, check ComfyUI's legacy `Reroute` node: its output `type` is changed at runtime. Saved files carry the resolved type; check that loading respects it.

- Settings file: the registry has no file export/import. A JSON export and import of `LiteGraph.settings` (editor button + `SettingsRegistry.toJSON` / `load`) would make these options portable. It is separate from this plan.

## History

- 2026-12-19: proposed.
- 2026-12-19: accepted with the recommended defaults; behaviours become structured settings. R0–R1 started on `LG/dev_reroutes`.
- 2026-12-19: R4 done ([record](../executions/2026-12-19-reroutes-r4.md)). `addReroute` takes `{segment}` instead of `{after}`; Shift is the only move key; the right-click menu on a wire offers "Add reroute here".
- 2026-12-19: R3 done ([record](../executions/2026-12-19-reroutes-r3.md)). A moved link needs no held move: a refused drop restores it through `_restoreLinks`, an accepted one is part of the move's transaction.
- 2026-12-19: R2 done ([record](../executions/2026-12-19-reroutes-r2.md)); Shift+Delete is `litegraph.edit.deleteWithLinks`. The flow-side nub that starts a link moves to R6, with the new reroute drawing.
- 2026-12-19: R0 and R1 done ([record](../executions/2026-12-19-reroutes-r0-r1.md)). Hit order corrected: nodes before reroutes and wires.
