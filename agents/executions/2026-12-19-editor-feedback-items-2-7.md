# Editor feedback items 2–7: search operators, tooltip profiles, link drops, group titles, Live mode

> **Date** 2026-12-19 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `aed080a2` · **Plan** [editor feedback plan](../plans/2026-12-18-editor-feedback-tooltips-links-search.md)

The rest of the 2026-12-18 editor feedback plan (item 1 landed in `82d3eb0e`), plus the snapping and settings requests made while it was built. Each behaviour has a setting in `LiteGraph.settings`, which the editor lists in **Options**. Defaults keep the earlier behaviour, except where the human asked for the new one: the link drop and Shift-reconnect questions (`ask`), operator search, and Watch drawn whole in Live mode.

## Changes

- **Item 2, operator search (HMD-13)** in `src/nodesearch.js`. `NodeSearch.OPERATORS` holds the symbols and their words. An entry's operators come from its title, aliases, keywords, slot names, preset data and the class's enum properties (`@OP`). A query made of operator characters, or a formula with one-letter operands (`a>b`), matches whole operators only. Hyphenated words still search as text. *gives/returns/outputs X* and *takes/accepts X* become `o:`/`i:` filters. Settings `LiteGraph.Search.Operators` and `LiteGraph.Search.TypeWords`; new weight `operators`.
- **Item 3, tooltip profiles (HMD-09)** in `src/lgraphcanvas.js`, `src/litegraph.js`.
  - `TooltipMode` gains `title` and `selected-title`.
  - New settings: `TooltipWidgets`, `TooltipSockets`, `TooltipContent` (`full`, `short`, `short-full`), `TooltipShowMode`, `TooltipHelpButton` (the **?** in titles), `LinkTooltip` and `LinkTooltipStyle`.
  - Methods `tooltipWanted`, `getNodeCardText`, `nodeHelpButtonShown`.
  - Cards fit their text.
- **Item 4, interactive tooltip (HMD-09)** behind `LiteGraph.Node.TooltipInteractive` (off). It is a DOM card (`showInteractiveTooltip`, `hideInteractiveTooltip`, CSS `.lg-tooltip-card`). The pointer can enter it and select text. **Edit** changes the title and description (`node.tooltip`), one transaction each. Escape, blur or leaving closes it.
- **Item 5, link drop choices (HMD-10)**.
  - A drop in empty space from a connected slot opens **Link dropped**: **New node for this link…** or **Insert into link to …**. Hovering an insert entry outlines the target node and input (`drawLinkDropPreview`).
  - Shift-dragging a connected input onto another input asks: move, keep both, or cancel. The move transaction stays open until the choice, so each choice is one undo step. Closing the menu or pressing on the canvas cancels it.
  - Settings `LinkDropChoices` and `ReconnectChoice`.
  - `ContextMenu` gained `options.onClose` and per-entry `onHover`. `LinkConnector` gained `dropOnNode(…, {keepOriginal})`, `isMovingInputLink` and `askOnDrop`.
  - Fixed during review: the drag's own end (`cancelClickConnection`) cancelled the move while the reconnect menu was open, so **Move** left the link where it was; with that fixed, the same release reached `_dropLink` twice and opened a second menu over the first. `_dropLink` now ignores a drop while the question is open. The Firefox smoke step caught both. Also fixed: **New node** now opens after the first menu has closed, with the drop event, so the node lands at the drop point. Insert entries name the input slot, not a Watch value label.
- **Item 6, group title overlay (HMD-11)**: `drawGroupTitleOverlays`. Settings `TitleOverlay` (off), `TitleOverlayMinZoom`, `TitleOverlayMaxZoom`.
- **Item 7, Live mode visibility (HMD-12)**.
  - Visibility comes from `node.flags.live` (saved), else the class's `static live` (setting `LiteGraph.Canvas.LiveClassDefaults`), else the old rule.
  - Nodes shown by choice or by class are drawn whole.
  - Toggles: **Show in Live mode** (node menu), a Details switch, and **Edit Live visibility** (canvas menu in Live mode).
  - Watch has `static live = true`.
- **Snapping**: `_alignmentTargets` builds a grid once per drag. `_nearbyTargets` keeps the items within `LiteGraph.Canvas.SnapRange` (300 screen px) and, past `SnapMaxItems` (12), the nearest.
- **Docs and tests**: `CHANGES.md`, `docs/guide.md` (settings table and Live mode), catalog HMD-09 to HMD-13 `promoted`, roadmap.
  - Jest: `test/node-search.test.js`, `test/groups-ux.test.js`, `test/pointer-gestures.test.js`, `test/link-connector.test.js`.
  - The smoke steps *reconnect one shared reroute branch* and *click to connect … reconnect* now pick **Move the link here**; *show socket values on hover* compares card style and font, not width (cards fit their text).

## Verification

| Check | Result |
|---|---|
| Gate on a clean worktree at `aed080a2` with these changes (`LG_BROWSER_SMOKE=require npm run check`) | pass: lint, 12 builds, types, 1703 Jest, 231 integration, 44/44 Firefox smoke, 5/5 parity |
| Snapping, 5000 nodes, 1000 pointer moves (Jest timing) | plain scan 10.7 s; range 300 px, nearest 12: 0.37 s |
| Editor (`/editor/editor_build.html`) | **Link dropped** menu and **New node** create a connected node at the drop point; the **?** shows the description; the short card shows title and type; new settings listed in Options |

## Gesture check (asked during the work)

| Gesture | What happens |
|---|---|
| Drag a link's centre onto an input | the link's target end moves there, no question |
| Drag a link's centre into empty space | the link is removed and the new-node menu opens; dismissing it does **not** bring the link back |
| Drag from a connected output onto an input | a second link is added; the first stays |
| Drag from a connected input or output into empty space | the link stays; **Link dropped** asks new node or insert |
| Shift-drag a connected input onto another input | asks move / keep both / cancel (Jest and the Firefox smoke step) |

## Left open

- A link-centre drag into empty space deletes the link even when the menu is dismissed. Restoring it, or asking, needs a decision.
- On narrow nodes the **?** overlaps the end of the title.
- This work ran next to the demos deep pass in the same checkout. Its commit `aed080a2` carried this record's `CHANGES.md`, roadmap, codebase map, executions index and smoke-step hunks; the code, tests, guide and catalog follow in the next commit.

## Follow-up: a dismissed menu puts a moved link back

Decided after the first left-open item above. A link moved by its centre and released in empty space keeps its move transaction open while the release menu (or the search box it leads to) is up; `LinkConnector.dropOnEmpty({hold})` returns a `held` move. When every release menu has closed (two quiet 100 ms checks, so a menu that hands over to the search box does not end it), or on the next canvas pointer down, the canvas settles it: a new link on the dropped slot keeps the move as one undo step; otherwise the link is reconnected with its reroutes and no undo step is recorded. The hold also follows a menu opened by a listener (the quick connect extension claims `link-dropped-on-empty`). Setting `LiteGraph.Canvas.MovedLinkOnDismiss` (`restore`, or `remove` for the earlier behaviour). Tests in `test/pointer-gestures.test.js`.
