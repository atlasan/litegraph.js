# ComfyUI as an interop format

> **Date** 2026-12-28 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `8ce391dc` with [the reuse slice](2026-12-28-compatibility-editor-reuse.md) · **Plan** [compatibility editor and foreign packs](../plans/2026-12-25-compatibility-editor-and-packs.md), step C8

ComfyUI joins Node-RED as a host whose graphs can be built here. The step planned only a node list; the workbench also needed ComfyUI as a format, so that came with it. No ComfyUI code or node definition is included: the list comes from the user's own server.

## Changes

- **Format `comfyui`** (`src/extensions/interop_comfyui.js`): workflows of versions 0.4 and 1, mute and bypass, groups, subgraph definitions carried along with the nodes that need them.
- **Node list:** `Interop.readPalette` turns an `/object_info` answer into a palette, so its file can be loaded as it is. `lg palette comfyui <address or file>` does the same.
- **Palettes** can state typed ports (`slots`) and `choices`; the inspector shows menus.
- **Hooks for formats:** `palette`, `summary`, `hint`, `native`; `check` also learns what is wired.
- **Workbench:** option `lists` for lists loaded from files; the page keeps them in IndexedDB.
- **Look:** nodes that are off or bypassed look so, for every format.

## Choices

- **Two ways in.** `ComfyInterop` stays: it opens a workflow as the graph itself. A dropped workflow still goes there, except on a workbench's canvas (`native`).
- **Values without names.** ComfyUI stores a node's values by position. One extra or missing value would shift all others. The list therefore leaves out nodes whose values cannot be counted from `/object_info`: inputs of the `COMFY_…` kinds, and sockets of a type that no listed node gives out, which are most likely widgets of a pack.
- **What is not shown stays in the file:** reroutes, loose links, the insides of subgraphs.

## Verification

| Check | Result |
|---|---|
| `experiments/comfy-interop/probe_interop_format.mjs`, with ComfyUI's own workflow schema and 41 of its sample workflows (not committed) | 165 of 165: unchanged files equal; edited, doubled and kept ones valid, with links and slots in agreement; a text-to-image workflow built from a node list valid |
| `test/interop-comfyui.test.js` and the workbench tests | versions, states, edits, reroutes, subgraphs, credentials, choices, the stored list, dropped files |
| `tools/tests/palette.test.mjs` | the list from an address and from a file give the same palette |
| Page by hand in Chromium | a seven-node workflow built, a missing model marked, list and draft back after a reload, no console errors |
| The steps of `npm run check`, run in parts | lint, 20 builds, types, 324 integration tests, package check, classic script, browser smoke 54 of 54 on Firefox 162, execution parity 5 of 5, Node-RED 48 of 48. The full Jest run had 2416 passes and 1 failure: a test helper that waited a fixed 30 ms for a dropped file. The helper was fixed and its suites pass; the full Jest run was not repeated. No `ci:local` run |

## Left open

- **No running ComfyUI was available.** The node list in the tests is a small hand-written answer in the documented form. The names of extra values (what a seed does next, uploads) follow known workflow files. Loading a real `/object_info`, and running a workflow built here, still need a try.
- A widget of a pack whose type some node also gives out is taken for a socket.
- The API form of a workflow (`class_type`, `inputs`) is not read or written.
- Queueing a workflow on a server is idea X-29.
