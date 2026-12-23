# Graph import, export and paste seams

> **Date** 2026-12-23 · **Kind** audit · **Status** final · **Base** `LG/dev` @ `d03d7e62`

What the library offers today for reading and writing graphs of other node editors, and what stands in the way. Source read by an agent session. Behaviour marked **ran** was probed with throwaway scripts against the tracked milestone bundle `build_node/litegraph.full.cjs` (0.18.3-rc.4), not a fresh build. No library code was changed.

Used by the [multi-format plan](../plans/2026-12-23-multi-format-interop.md); formats are in the [format survey](../memories/research/2026-12-23-node-editor-formats.md).

## What already works

| Seam | State |
|---|---|
| [`ComfyInterop`](../../src/extensions/comfy_interop.js) | A complete import/export adapter for one host: detection, placeholders, field retention, version choice. The model to generalize. |
| `canvas.serializeSelection()` / `insertFragment()` (`src/lgraphcanvas.js:2864`, `:2909`) | A portable fragment with links, reroutes and groups, inserted as one undo step. The right target for a paste. |
| `LiteGraph.validateGraphData()` (`src/graphloader.js`) | Bounds, type allowlist and prototype-key removal for untrusted data. |
| Missing node types in a document | `configure()` keeps the node, its links, unknown node fields and `extra` (**ran**). A file saved with an interop extension survives a host without it. |
| Unknown fields on slots and groups | Kept through validate, configure, serialize; slot fields also through `clone()` (**ran**). A foreign port id can live on the slot. |
| Reroutes, comment groups, subgraph definitions, commands, settings, extension registry | Present; they match Unreal knots, comments, Node-RED subflows and per-format switches. |

## Findings

| # | Severity | Finding | Evidence | Since |
|---|---|---|---|---|
| 1 | high for this feature | **An input holds one link.** `connect()` replaces the previous one, so the second execution wire into a node is lost (**ran**: 1 of 2 kept). Unreal exec pins, Node-RED, n8n and glTF KHR_interactivity inputs all accept many. | `connect()` in `src/lgraphnode.js`, "if there is something already plugged there, disconnect" | open |
| 2 | medium | **The loader accepts two links to one input without a report.** Both links load and both fire (**ran**: `onAction` hit twice, loader `ok` with no issues), but `validateLinks()` calls the second one bad and `repair` would delete it. A naive importer looks correct until the graph is repaired or edited. | `src/graphloader.js`; `validateLinks` in `src/lgraph.js:2584` | loader warns `input-has-several-links` (I1) |
| 3 | high for this feature | **The clipboard is internal.** Copy writes `localStorage` and a static field; paste reads only those. Nothing reads or writes the system clipboard for graphs. | `src/lgraphcanvas.js:2977`, `:2993` | open |
| 4 | high for this feature | **Ctrl+V never becomes a browser `paste` event** [I]. The key binding runs on `keydown` and the canvas then calls `preventDefault()`, which cancels the paste. The `paste` event is the only way to read text without a permission prompt. | `processKey` in `src/lgraphcanvas.js`; `src/commands.js` (`edit.paste`) | open |
| 5 | high for this feature | **Pasting drops unknown types without telling the user.** `insertFragment()` calls `createNode()`, which returns `null` for an unregistered type (**ran**), so the node is skipped; its links only log a warning. `configure()` keeps such nodes; paste does not. | `src/lgraphcanvas.js:2909` | `insertFragment` returns `skipped` and warns (I1) |
| 6 | medium | **`insertFragment()` skips the validated loader.** Harmless for our own clipboard, not for text from outside. | same | open |
| 7 | medium | **Comfy placeholders register foreign names globally.** Each unknown type becomes a registered type under its own name. When a name is already registered, no placeholder is made and the native node is used instead (**ran** with `math/floor`). With several hosts in one page, names such as `delay` or `switch` would collide. | `ensurePlaceholderType` in `src/extensions/comfy_interop.js` | open |
| 8 | medium | **Dropping a file replaces the graph and accepts only `.json`.** There is no format detection and no "insert here". | `onDropItem` in `src/litegraph-editor.js` | open |
| 9 | low | **Dropping several files on a node reads the first one each time**: the loop uses `files[0]`, not `files[i]`. Existing bug, unrelated to formats. | `src/lgraphcanvas.js:3073` | fixed (I1) |
| 10 | low | **A node cannot link to itself**: `connect()` returns `null` (**ran**). A foreign self-loop needs an intermediate node or a report line. | `connect()`, "avoid loopback" | open |

## Verdict

The document model is ready: unknown nodes, slot fields and extras survive. The gaps are at the edges: the clipboard path (3, 4, 5, 6) and many wires into one input (1, 2). Both can be solved without changing the document format or ComfyUI compatibility. Findings 2 and 9 are worth fixing whether or not the plan is accepted.
