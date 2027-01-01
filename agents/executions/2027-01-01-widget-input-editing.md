# Editing around widget inputs

> **Date** 2027-01-01 · **Kind** execution · **Status** final · **Base** `wt/roadmaps-state-review-53bd75` @ `2431c9e6`

From trying the *Events by name* example in the editor.

## Findings and changes

| Finding | Change |
|---|---|
| A connected widget showed "undefined" | `ON_REQUEST` constants put nothing on a link until something asks. `getConnectedValue` shows the property such a source gives out, and a computed source shows only the widget's name. Execution was already right: an event pulls the value first |
| A link could not be dropped on a widget without a socket | `LinkDropOnWidget`: the drop adds the input and connects it in one transaction; a refused link leaves no input. Off in the library, on in the example editor |
| A constant added for an input started empty | `NewNodeTakesValue`: the property behind the connected output takes the input's local value when both are the same kind of value. Node types declare that property with `static outputProperties`; constants, toggle, number, combo, color, knob and slider do |
| A node added by hand was not selected | `SelectAddedNode`, for the menu, the search, a socket's default node and a dropped file |
| The text popup stayed open on a click outside | `ValueEditorClickOutside` (`apply`), and `dialog_close_on_mouse_leave` as in other dialogs |
| Two looks for value popups, and key hints in the field | One look (`value-editor`) for text, number, list, vector, switch and slot names. The shortcut is in the tooltip of **Apply** |
| Booleans looked poor, and **OK** in their popup saved the text "on" | `ToggleStyle`: one switch on nodes at every zoom, on the Toggle node, in Details and in the popup; a click or Enter applies |

`createDefaultNodeForSlot` is now one undo step.

## Limits

- A value passes only to a property of the same kind: a list does not fill Const Array, whose property is text.
- With Shift held, a moved link dropped on a widget asks as before; **Keep both links** adds the input too.

## Verification

| Check | Result |
|---|---|
| `test/widget-input-editing.test.js`, new | 15 of 15: drop, undo, refusal, value and selection with the settings on and off, value editor modes, booleans |
| Example editor, *Events by name*, with the mouse | A dropped link connects the widget and undoes in one step; Const String added from `name` holds `goal` and is selected; the multi-line, single-line, vector and switch popups look alike and close on a click outside; no console errors |
| `bun run check` | Passed: Jest 2612 passed and 2 todo; integration 348 of 353 passed, none failed, 5 not run; browser smoke 55 of 55; execution parity 5 of 5 |
| Local CI on the merge with `LG/dev` | `Local-CI: pass 1ee3c35 node22.23.4 jest 2621/2623 int 356/361 browser 55/55 execution parity 5/5 snapshot ok` |
