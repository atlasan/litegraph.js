# Socket values and binding controls

> **Date** 2026-12-03 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `00df4e7a` plus working-tree editor fixes

The screenshot follow-up makes socket values available on demand and gives property and widget binding actions one compact row in Details.

- **Sockets.** Hover shows a label, type, and live value tooltip. The default adds the connected value beside the hovered socket when the row has room. Settings also offer tooltip-only, persistent inline display, and hidden socket values. Standalone widgets keep their separate display setting. See [the editor guide](../../docs/guide.md#node-titles-controls-and-tooltips).
- **Details.** Use the node menu or the toolbar in the current editor. Title double-click still renames, and node-specific double-click callbacks remain available. Hosted canvases keep their existing default. Custom menu options retain their existing order.
- **Bindings.** The inspector and menu use shared color, icon, tooltip and enabled-state information for the input, output and widget actions. Existing bindings are highlighted. Binding actions still use the graph transaction that handles undo.

## Verification

- Inspected local Firefox captures of a Condition input carrying `-7` and the compact Details panel.
- Added Firefox coverage for socket value modes, explicit Details access, and compact binding controls. The hook result test confirms custom menu ordering.
- `npm run check` passed with 1,212 Jest tests, 185 integration tests, 29 Firefox scenarios, and five browser/Node execution parity cases. `git diff --check` passed.
