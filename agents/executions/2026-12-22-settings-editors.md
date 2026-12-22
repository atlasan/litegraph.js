# Settings editors and gestures (Q1, Q2)

> **Date** 2026-12-22 · **Kind** execution · **Status** final · **Base** `LG/dev_settings_editors` @ `25d5b6e4` · **Plan** [merged priorities](../plans/2026-12-22-merged-priorities.md)

Options → Settings edits the map and list settings as tables, and the `?` shortcuts panel lists gestures beside the key bindings, from one table that also generates the guide's gesture tables. Only editor-level files changed (`panels.js`, `settings.js`, `keybindings.js`, `extensions/keyboard_helper.js`, the stylesheet); the execution core, the draw loop and the link code are untouched.

## Changes

- **Q1, table editors.** `panels.js` gets two editors, `map` (a key → text table) and `list` (ordered text items), used by any setting that defines `editor: "map" | "list"` and `editorOptions` (labels, `choices`, `warnUnknown`, `keyCase`, `validateKey`, `validateValue`). Choices come from named sources (`nodeTypes`, `linkStyles`, `slotTypes`), a list or a function, shown in a datalist built when a row is focused. A duplicate or empty key and a duplicate item are flagged and not saved; a name that is not registered is a warning. Entries that are not text (a map under a node filter's name) are kept as read-only rows. **Edit as JSON** shows the raw editor; a value of the wrong shape opens it. The stored value and settings files are unchanged JSON.
- `LiteGraph.Canvas.QuickNodes` (the keyboard helper extension) names the map editor in its definition. `LinkStyles` and `HiddenLinkTypes` are defined in the core (`litegraph.js`, another session's file), so `settings.js` carries their editor hints (`EDITOR_HINTS`), applied when a definition names no editor.
- **Q2, gestures.** `DEFAULT_GESTURES` (39 rows, `src/keybindings.js`) is the one table; `LiteGraph.keybindings.gestures` (`GestureTable`) lets hosts add rows. The `?` panel lists them in three groups, searchable, with a tooltip naming the setting that changes each one and a mark when the extension that provides it is off. `tools/gesture-reference.mjs` renders the guide's two gesture tables between `<!-- gestures:… -->` markers (`bun run docs:gestures`); `tools/tests/gesture-reference.test.mjs` fails when the guide differs from the table, so `check` catches drift. The hand-written reroute table and the gesture rows of the key table moved into the generated blocks.
- Declarations: `editor`, `editorOptions`, `GestureTable`, `GestureDefinition`, `DEFAULT_GESTURES`, `GESTURE_GROUPS`, `renderGestureTable` in `src/litegraph.d.cts` (every export of a module is public in the bundle, so each is declared).

## Verification

| Check | Result |
|---|---|
| `test/settings-editors.test.js` | 17 Jest tests: table rows and edits, add/remove/move, duplicates and case, unknown types, node type picker, non-text entries and raw JSON, reset, a generic setting, a settings file, gestures in the panel (count, tooltips, search, extension off, host rows) |
| `tools/tests/gesture-reference.test.mjs` | 3 node tests: guide fresh, rows complete and unique, host add and remove |
| `bun run ci:local d0f2fe24` (clean clone) | `Local-CI: pass d0f2fe2 node22.23.4 jest 1930/1932 int 250/250 browser 46/46 execution parity 5/5 snapshot ok` (2 Jest todos). An earlier run in the working tree saw two `runner.test.mjs` timing failures on a busy machine; alone and in the clean clone they pass |
| Browser: `/editor/editor_build.html`, Options → Settings, Quick node keys, Link styles; Keyboard Shortcuts | pass: table edits saved the same JSON; a duplicate key was flagged and not saved; an unregistered link style was warned about; 39 gesture rows listed |

## Left open

- The hidden link types list suggests slot types from the colour table and the default-slot tables only; a graph's own types are not listed. A name is never refused for being unknown.
- Gesture rows are written by hand beside the code that implements them; the table is checked against the guide, not against the pointer code.
