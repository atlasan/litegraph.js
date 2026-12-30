# Multi-format interop I2: system clipboard, Copy as… and file drop

> **Date** 2026-12-23 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `b0805ea1` · **Plan** [multi-format interop](../plans/2026-12-23-multi-format-interop.md)

The second milestone of the plan: graphs of other editors paste with Ctrl+V, open from dropped files, and copy from the node menu. Library defaults are unchanged; the Ctrl+V parts are off until a host or user turns them on.

## Changes

- **Core seams**, unused unless something registers:
  - `canvas.addPasteKeyHandler(handler)`: a handler may take over the Paste key. The key then keeps its browser default, so a `paste` event follows.
  - Canvas event `selection-copied` with the fragment.
  - Cancelable canvas event `graph-text-dropped`, and `canvas.offerDroppedGraph(file, pos, otherwise)`. The Editor offers a dropped `.json` file there before it opens it.
- **`interop_core.js`:**
  - Ctrl+V: a recognised graph, then a LiteGraph fragment, then LiteGraph's own clipboard. The last one also applies when no paste event comes within 500 ms.
  - Copy also writes the system clipboard, inside the key press, so a paste right after it finds the newest copy.
  - A fragment from another site passes the validated loader before anything is created.
  - Dropped `.json` and `.txt` files open the dialog with **Add to graph** and **Replace graph**.
  - **Copy as…** in the node menu.
- **Settings:** `LiteGraph.Interop.PasteDetection` and `CopyToSystemClipboard` (off; `editor_build.html` makes on the default), `LiteGraph.Interop.FileDrop` (on; the dialog asks before anything changes).

## Findings

- `document.execCommand("copy")` with a one-time `copy` listener works from a key press on the canvas in Firefox and Chromium, needs no permission, and is synchronous. The asynchronous Clipboard API is the fallback.
- `editor_build.html` runs core from the local build. After a core change, `bun run build` comes before a browser check there.

## Verification

| Check | Result |
|---|---|
| `test/interop.test.js` | 37 pass, 13 of them new |
| Firefox smoke, real keys: copy a flow from a text field, Ctrl+V on the canvas; then copy a native node, Ctrl+V; paste in a text field; drop a flow and a LiteGraph file | pass |
| Chromium, real keys: Ctrl+C writes the fragment; the Ctrl+V key is let through; dropped flow opens the dialog | pass |
| Chromium: paste event after Ctrl+V | event simulated: the automated key presses there do not cause one, in a text field either |
| Jest, all suites | 2025 pass, 2 todo |
| node:test integration | 256 of 256 |
| Lint, 18 builds, `check:types`, `check:build`, `check:classic` | pass |
| Execution parity, browser and Node | 5 of 5 |
| Browser smoke (Firefox) | 48 of 48; an earlier run stopped at 37 because two CDN libraries could not be fetched |

## Left open

- The steps of `check` ran separately on the uncommitted working tree, so there is no Local-CI line yet.
- Ctrl+V with a real Chromium clipboard needs one try by hand.
- Nothing was pasted from or into a real Unreal Engine or Node-RED installation.
- Paste commands that no key started (menus, command search) use LiteGraph's own clipboard: reading the system clipboard there needs a browser permission.
- With `CopyToSystemClipboard` off, LiteGraph cannot always tell which copy is newer. It then prefers its own copy over a foreign text it already pasted.
- "Open as new graph" became **Replace graph**: it replaces the nodes and groups on screen, in one undo step.
- Next: I3, more formats and Unreal write-back.
