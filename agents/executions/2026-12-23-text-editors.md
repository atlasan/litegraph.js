# Text and number editors

> **Date** 2026-12-23 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `a18f9908` · **Plan** none; requested directly

Finishes `LG/dev_text_editors`, started on 2026-12-20 and left in an unfinished merge on 2026-12-22.

## Changes

- **One value editor** for the canvas popup and the fields in Details: long and multi-line text, single-line and single-word fields, length limits, number expressions with a preview and step controls. `canvas.prompt` takes these options in its fifth argument and still accepts the multi-line flag. [Guide](../../docs/guide.md#editing-text-and-numbers)
- **Text node** (`widget/text`): new properties `wrap`, `clip` and `collapsedText`, and a double-click editor.

## Kept while merging

- The Text node's default font size (18) and colour (`#AAA`), which the node inventory freezes.
- Text saved without `wrap` and `clip` loads with both off, so its lines stay whole.
- Multi-line titles, socket value display, multi-row text widgets and the binding buttons in Details, as on `LG/dev`.

## Verification

Jest tests for the editors and the Text node are in `test/panels.test.js` and `test/interface-nodes.test.js`. The merge commit into `LG/dev` carries the Local-CI line.
