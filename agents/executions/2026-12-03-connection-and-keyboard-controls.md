# Connection and keyboard controls

> **Date** 2026-12-03 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `00df4e7a` plus working-tree editor fixes

The full editor supports either click-to-connect or dragging from the same sockets. Core owns the wire gesture and native edit commands. The bundled keyboard and Auto-connect extensions add contextual navigation defaults. The shortcuts panel edits the existing user binding layer.

- **Wires:** Click an input or output to hold a wire. The next click uses the same slot, node, or empty drop handling as a drag. Escape cancels. Shift-click keeps the original wire in place until the drop; a successful reconnect is one undo step. The setting is on by default and can be turned off for drag-only editing.
- **Empty canvas:** Type in the initial connection menu to open compatible node search at the drop point with the text already entered. Ordinary menus keep their own filter. The Quick Connect release settings and branch choice for insertion on an existing link are still available.
- **Keys:** `A` opens the pointer context menu with no selection and still arms Auto-connect with nodes selected. `D` toggles Details. `F` keeps its existing behavior; `Shift+F` fits the graph. `=` and `-` zoom, and arrows pan with no selection. `?`, the canvas menu, and Options open Keyboard Shortcuts. The canvas emits `command-executed` with the command ID and invocation source.

See the [guide](../../docs/guide.md#editing-undo-and-selection) and the [examples capture instructions](../../docs/examples.md#local-screenshots-and-workability-audit).

## Verification

| Check | Result |
|---|---|
| `npm run check` | Passed lint, all builds, strict types, package and classic browser build checks, 1,215 Jest tests and 185 integration tests. |
| Firefox smoke and execution parity | 32/32 and 5/5. New scenarios exercised click and drag wiring, Escape, Shift-click and undo, compatible node search, contextual shortcuts, a binding conflict, reassignment, and restore. |
| `npm run capture:examples -- --shortcuts --only quick-connect,sequence-branch` | Both examples ran a step without page errors. Inspected the shortcuts panel at 1440 × 900 and at 390 × 844 (`--mobile`); the panel fit, the search field received focus, and Restore defaults was visible. |
