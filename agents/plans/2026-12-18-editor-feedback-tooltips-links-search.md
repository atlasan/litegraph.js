# Editor feedback: tooltips, link drops, search symbols, group titles and Live mode

> **Date** 2026-12-18 · **Kind** plan · **Status** proposed · **Base** `LG/dev` @ `823b5208`

Direct human feedback of 2026-12-18, with screenshots of the bundled editor. This record keeps the requests, checks them against the code, and proposes a delivery order with acceptance checks. It does not authorize implementation. Ideas: HMD-09 to HMD-14 in the [catalog](../ideas/catalog.md#human-feedback-examples-nodes-and-authoring-hmd); the node class hierarchy request has its own [plan](2026-12-18-node-class-hierarchy.md) (HMD-15).

## Feedback preserved

- The node tooltip should optionally appear on node hover, title hover, node selected, or selected + title hover.
- It could optionally be a tooltip you can hover into, select and edit.
- It could optionally show short, useful information: node type (category / node path), optionally the mode, and the title.
- A specific **?** hover could show the long description.
- The node tooltip and the other tooltips should have customizable styles in the library settings and in the editor, each toggleable.
- Dragging a slot connection into empty space should always offer to create a new connection, and still offer inserting into existing connections as now. While hovering, it should show which node the link will connect to.
- Shift+click on a connected slot reconnects the existing link and removes its far end. It should instead ask: keep the existing link, replace it, or add a new link next to it.
- At a medium distance (configurable), a group's title could be drawn over the nodes it contains, so it stays readable; it is already scaled by zoom.
- A node could have an option to be shown or hidden in Live mode, toggleable while live. Some (perhaps many) base-pack nodes could default to shown.
- Searching for `>` and other symbols does not work well; review and refine search.
- After the node base refactoring there is no greater, greater-or-equal, less… node. → [node class hierarchy plan](2026-12-18-node-class-hierarchy.md).

## Findings at `823b5208`

**F-1 Socket labels read `undefined` or `null` (bug, seen in the screenshots).** With `LiteGraph.Canvas.SocketValueDisplay` on `hover` (the default) or `always`, `drawConnectedSlotValue` replaces the socket label with `valuePreview(link.data)`. Before the graph has run, `link.data` is `undefined`, and `valuePreview` returns the string `"undefined"`. This explains the Knob output, the Signal and Visualization slots, and Watch reading `null`. The hover card for the same socket says `Output · number / undefined`. An unset value should keep the label, and the card should say *not computed yet*.

**F-2 Tooltip placement covers what is hovered (bug).** At `atPointer` placement, the node tooltip card is drawn over the hovered widget (the Knob value). Above a link centre, the link hover card and the **Insert node on connection** menu overlap. A card should avoid the hovered element's bounds, and a menu that opens should close the card.

**F-3 Existing tooltip settings.** `LiteGraph.Node.TooltipMode` (`hover`, `selected`, `off`), `TooltipUsage`, `TooltipFontSize`, `TooltipStyle` (three presets) and `TooltipMaxWidth` exist. One mode governs node, widget and socket tooltips together. The link card (`drawHoverCard`, recovered on 2026-12-18) ignores the style settings. There is no title-hover trigger, no short-information profile, no **?** hotspot and no interactive (DOM) tooltip.

**F-4 Symbol search.** In the editor with every pack loaded:

| Query | Result |
|---|---|
| `>` | `Data->Tex`, `Euler->Quat`, `Vec2->XY`… (`>` matches inside `->`) |
| `<=`, `!=`, `a>b`, `gives boolean >` | nothing |
| `greater` | `math/compare` only (keyword); `math/condition` (OP `>`) is missed |

`math/compare` registers search presets keyed `==`, `!=`, `>`, `<`, `>=`, `<=` (`registerSearchboxExtra`), but the presets provider never returns them for symbol queries. The tokenizer appears to drop or split operator characters; to be confirmed in `src/nodesearch.js`.

**F-5 Live mode.** `live_mode` draws only nodes with `onDrawBackground` or `onDrawForeground` (`src/lgraphcanvas.js`, the `live_mode && !n.onDrawBackground && !n.onDrawForeground` skip). There is no per-node or per-class choice.

**F-6 Group titles.** Titles are drawn in the group header only, sized by `LiteGraph.Group.TitleScale`, `TitleMinPx` and `TitleMaxPx`. Nothing draws a title over the member nodes.

**F-7 Link drop and reconnect.** A link dropped on empty canvas opens the connection menu or search; an **Insert node on connection** menu appears over link centres. Shift-click reconnect keeps the original wire until the drop, then moves it (2026-12 click-to-connect work).

## Proposed work, in order

| # | Work | Acceptance |
|---|---|---|
| 1 | **Fix F-1 and F-2** (S). Unset values keep the socket label. Cards and menus avoid the hovered element and do not overlap. | A fresh graph shows names, not `undefined`/`null`. A computed `null` or `undefined` still shows on hover with a distinct style. The card never covers the hovered widget; opening the insert menu hides the card. Browser smoke covers both. |
| 2 | **Symbol-aware search** (M, HMD-13). Operator tokens (`==`, `!=`, `>`, `>=`, `<`, `<=`, `+`, `-`, `*`, `/`, `%`, `^`, `&&`, `\|\|`, `->`) are matched whole, against an operator vocabulary drawn from OP enum values, preset keys and optional output names. Words such as *greater*, *less*, *equal* and *not* are aliases. | `>` lists Compare `A>B` and Condition with OP `>` first and no `->` conversions; `<=`, `!=`, `a>b` and `gives boolean >` return comparisons. Existing search tests are unchanged. |
| 3 | **Tooltip profiles** (L, HMD-09). Separate trigger settings for node, widget, socket and link tooltips: off, hover, title hover, selected, selected + title hover. A content profile (short: title, type path, optional mode; full: plus description and usage). A **?** hotspot in the title for the long description. Every tooltip kind uses the shared style settings, including the link card. Also editable from Options. | Every combination is reachable from Options and `LiteGraph.settings`. Defaults reproduce today's behaviour. Style presets apply to all four kinds. |
| 4 | **Interactive tooltip** (M, HMD-09, optional). A DOM card that can be hovered into, its text selected and, for title and description, edited. One undo step per edit. | Off by default. Pointer can move into the card without it closing. Escape and blur close it. Edits undo in one step. |
| 5 | **Link drop choices** (M, HMD-10). Dropping in empty space always offers *new node* and, when a link is under the pointer, *insert into this link*. The candidate target node and slot are highlighted while hovering. Shift-click reconnect asks: move (today), keep both, or cancel. | Each choice is one undo step. Drag-only users keep today's default behaviour. |
| 6 | **Group title overlay** (S, HMD-11). Between two configurable zoom levels, draw the group title centred over its members, scaled by the existing title-size settings. | Off by default. Readable at the configured zoom; no effect on hit testing. |
| 7 | **Live mode visibility** (M, HMD-12). A per-node flag (saved in `flags`) and a class default decide whether a node is drawn in Live mode. A node menu entry and a Details switch toggle it, also while live. Interface and display nodes of the base packs default to shown. | Old documents render as today. The flag round-trips through save and load and subgraphs. |

## Compatibility

- New settings start at today's behaviour (*safe defaults, clear opt-ins*). Saved documents gain at most `flags.live` (item 7), ignored by older readers.
- `toggleGroupMuted`, the existing tooltip settings and the search API keep their meaning; the old `TooltipMode` maps onto the new per-kind triggers.
- Search changes stay inside `NodeSearch` and its providers; hosts that register presets keep working.

## Open questions

- Item 4: is editing in a tooltip wanted beyond title and description (properties)? That overlaps with the Details panel.
- Item 5: should *keep both* be offered for inputs, which accept one link? For inputs, the choice would be *move* or *replace the other end*.
- Item 7: which base-pack nodes default to shown? Proposed: interface widgets, Watch, Plot and other nodes that draw content.
