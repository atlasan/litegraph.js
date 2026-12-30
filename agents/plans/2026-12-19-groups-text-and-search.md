# Groups, multi-line text and tag search

> **Date** 2026-12-19 · **Kind** plan · **Status** done · **Base** `LG/dev` @ `3349f796`

Make groups easier to handle when zoomed out, give them an edit entry, multi-line titles and their own properties, and make multi-line text one shared capability (the prompt, the group title, the `text` widget, base nodes). Close the search gap where "string" and "text" don't find each other by giving core nodes shared tags and descriptions. Each new behaviour gets a setting with a safe default; advanced UI goes in an extension.

## Context

What exists today (see the [codebase map](../memories/codebase/README.md)):

- **Group drag.** `LiteGraph.Group.BodyDrag` (`pan` default, `move` legacy) decides what a drag on a group's empty body does. The title band and Alt+drag always move the group (`groupPressMoves`, `_dragGroupGesture` in [`src/lgraphcanvas.js`](../../src/lgraphcanvas.js)). `LiteGraph.Group.TitleOverlay` already draws large group titles over the nodes between two zoom levels, but pressing on those overlays does nothing special.
- **Group menu.** `getGroupMenuOptions` starts with "Title" (a single-line `onShowNodeInfoEditor` input), then Fit, Mode for all nodes, Color, Font size, Remove. There is no "Edit group" entry or group panel; nodes have a properties panel in [`src/panels.js`](../../src/panels.js).
- **Group data.** `LGraphGroup` serializes `title`, `bounding`, `color`, `font_size`, `id`; unknown fields survive in `extra_fields`. No `properties`.
- **Group title drawing.** `canvasFillTextMultiline` in [`src/litegraph.js`](../../src/litegraph.js) wraps on spaces only; it ignores `\n`. The title band has a fixed height.
- **Text editing.** `LGraphCanvas.prompt(title, value, cb, event, multiline)` already has a textarea mode. `onShowNodeInfoEditor` (node and group title, font size) is a separate copy with a single `<input>`. The panels have `panelBindText(…, multiline)`.
- **Text widget.** `TextWidget` (`src/widgets.js`) draws one line; `options.multiline` only switches its prompt to a textarea. The value types `string` (widget `text`) and `text` (`options.multiline`) both exist in [`src/valuetypes.js`](../../src/valuetypes.js).
- **Search.** [`src/nodesearch.js`](../../src/nodesearch.js) already scores title, type, aliases, tags, keywords, category, pack and description, and has `t:`/`#tag`. Tags are collected in `registerNodeType` (own, base class, pack, derived). Few core nodes declare tags or descriptions, and there is no synonym table, so "text" misses `string/*` nodes unless each declares the keyword.

## Scope

- In: zoomed-out group dragging; an "Edit group" menu entry near the top; multi-line group titles; group `properties`; one shared multi-line text editor; a multi-line `text` widget display; search synonyms and tags on core nodes.
- Out: rich text or markdown rendering; a group-as-subgraph conversion; renaming value types.

## Steps

| # | Step | Acceptance check |
|---|---|---|
| G1 | **Zoomed-out groups: three distinct settings.** (a) Show: the existing `LiteGraph.Group.TitleOverlay` draws the big title. (b) `LiteGraph.Group.TitleOverlayDrag` (boolean, default on): a press on a drawn big title moves the group. (c) `LiteGraph.Group.FarBodyDrag` (boolean, default off) with `LiteGraph.Group.FarZoom` (number, default 0.5): below that zoom a press on the group body (not on a node) moves the group. | Jest: each setting alone; one undo step per drag. |
| G2 | **"Edit group…" first in the group menu, "Title" second.** Opens a group panel in `panels.js`: title (multi-line), color, font size, properties. Core keeps the menu entry pointing at the prompt when panels are absent. | Browser check in `editor_build.html`; Jest for the menu order. |
| G3 | **Multi-line group title.** `canvasFillTextMultiline` honours `\n` (paragraphs, then word wrap). The title band grows with the line count, capped by a setting `LiteGraph.Group.TitleMaxLines` (default 1 = today's look; the rest is clipped). `isOverGroupTitle` and the toggle position follow the band. Title stays a plain string, so ComfyUI and legacy documents load unchanged. | Jest for wrapping with `\n`; round trip of a title with `\n` through serialize/configure. |
| G4 | **Group properties.** `group.properties = {}` serialized only when non-empty; `setProperty`/`onPropertyChanged` hooks as on nodes; shown in the group panel. | Round-trip test; a document without `properties` serializes byte-identical to today. |
| T1 | **One text editor.** `onShowNodeInfoEditor` reuses `prompt()`. `prompt()` takes options: `multiline` (textarea; Enter adds a line, Ctrl/Cmd+Enter accepts), autosize. Node and group title, tooltip, string properties use it; multi-line where the target allows it (setting `LiteGraph.Editing.MultilineTitles`, default off for node titles, on for group titles). | Jest for the key handling; existing prompt tests pass. |
| T2 | **Multi-line `text` widget.** `TextWidget` with `options.multiline` draws up to `options.lines` (default 3) wrapped lines and reports that height in `computeSize`; the single-line form is unchanged. `string` and `text` stay two value types on one widget. | Jest for `computeSize`; screenshot of Const String in both forms. |
| T3 | **Base nodes use it.** Const String gets a `multiline` property toggle; `string/*` nodes take `text` inputs where they accept long text (`split`, `toTable`). | Existing node tests; graph round trip. |
| S1 | **Search synonyms.** A small synonym table in `NodeSearch` (`string ↔ text`, `number ↔ float/int/value`, `bool ↔ boolean/toggle`, …), registrable with `NodeSearch.registerSynonyms`. Synonyms expand query tokens at a weight below the original. Setting `LiteGraph.Search.Synonyms` (default on). | Jest: "text" finds `string/concatenate`, "string" finds Const String and the text nodes. |
| S2 | **Tags and descriptions on core nodes.** Every core pack's nodes get `tags` (from a short shared vocabulary: `text`, `math`, `logic`, `debug`, `io`, `event`, …) and a one-line `desc`; packs declare default tags. A test fails when a core node has no description. | Jest coverage test over the registry. |

Docs: guide settings table, `CHANGES.md`, roadmap row, codebase map for any new module, generated API.

## Risks and open questions

1. **Body drag when zoomed out** conflicts with panning by dragging over a big group (the reason `pan` is the default). Hence the opt-in setting and zoom threshold.
4. **Multi-line node titles** affect title height, collapse width and ComfyUI interop; proposed off by default and out of the first pass.
5. **Group `properties` in ComfyUI:** the ComfyUI frontend may drop unknown group fields on save. Our own documents keep them; a round trip through ComfyUI may lose them.

## History

- 2026-12-19: proposed.
- 2026-12-19: accepted. Decisions: three separate zoomed-out settings (show, drag by big title, far body drag); "Edit group…" first; Const String gets a property toggle, no new node type; all of G, T and S in scope.
- 2026-12-19: done on `LG/dev` (uncommitted). Findings while building: every core node already had a description and pack tags, so S2 became a coverage test; the real search gaps were "string" → `widget/text`, "list" → arrays, "float" → number nodes, fixed by synonyms (S1). The "almost on top" request meant the canvas right-click menu, where **Edit Group** sat last: it is now first (`LiteGraph.Group.MenuPosition`). Const String's `multiline` is saved only when on, so documents stay byte-identical; the execution golden snapshots (live `node.properties`) gained the field. `LiteGraph.Widget.TextLines` defaults to 1 so saved graphs with `text`/`code` widgets keep their size. Tests: `test/groups-text-search.test.js`; `bun run check` passes; browser check in `editor_build.html` (multi-line title and widget, menu order, group panel, overlay-title drag).
