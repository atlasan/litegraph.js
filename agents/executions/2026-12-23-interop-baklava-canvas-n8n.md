# Multi-format interop I3: BaklavaJS, JSON Canvas and n8n

> **Date** 2026-12-23 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `54a3a101` · **Plan** [multi-format interop](../plans/2026-12-23-multi-format-interop.md)

The third part of milestone I3, and the last of its web editors. Graphs of BaklavaJS, JSON Canvas and n8n are read, edited here and written back. Library defaults are unchanged.

## Changes

- **`interop_wirelist.js`**: one reader and writer for BaklavaJS (versions 1 and 2) and JSON Canvas (Obsidian's `.canvas`). Both keep a list of nodes and a list of wires; a small dialect holds the differences.
- **`interop_n8n.js`**: n8n wires nodes by name, and its expressions name them too. Renaming or copying a node updates the wires, the pinned data and `$('A')`, `$items('A')`, `$node["A"]` and `$node.A`.
- **Three formats**, each its own extension and switch: `baklava`, `json-canvas` and `n8n`.
- **Groups and notes:** JSON Canvas groups and n8n sticky notes around nodes are LiteGraph groups. Other notes and text cards show their text on the node, as plain text.
- **`interop_core.js`:** a node can carry `color`, `size` (written back when changed) and `body` (the property whose text is shown).
- **Dropped files:** `.canvas` files are accepted.
- **Fix in core, `LGraphNode.configure`:** a restored size was still marked as the default size, so adding the node to a graph reset it. Pasted and duplicated nodes of every kind lost the size the user gave them; they now keep it.
- **Editor:** the lesson *Graphs of other node editors* names the new formats.

## Findings

- BaklavaJS wires name interfaces, not nodes. Version 1 does not say which interfaces are inputs; unwired ones are shown as inputs and reported.
- JSON Canvas wires may end at a group. They are kept but not shown.
- An n8n file does not list the ports of a node. They come from its wires and from well-known node types.
- Public n8n workflows contain API keys in header parameters: 9 of the 104 sample files. They are found by header name.

## Verification

Samples were public files found by code search, used for testing only and not stored here. BaklavaJS and JSON Canvas are MIT. n8n has its own licence, so it was used as a format reference only; no code was copied.

| Check | Result |
|---|---|
| Insert, save, open, write back | equal for 203 of 203: BaklavaJS 21 (174 nodes), JSON Canvas 78 (2028 cards, 278 groups), n8n 104 (1304 nodes, 174 groups) |
| Write every wire anew | the same ends: BaklavaJS 150, JSON Canvas 1894, n8n 1220 |
| Copy everything | unique ids and names, copies wired to each other, 203 of 203 |
| Samples of the older formats, after the core change | equal: Langflow 53, Flowise 51, Rete 57, Drawflow 79 |
| Browser look at real files of each | ports, wires, groups, colours and note text shown; an 80-node n8n workflow took 12 ms to insert and 3 ms to write |
| Jest, all suites | 2264 pass, 2 todo |
| node:test integration | 311 of 311 |
| Lint, 20 builds, `check:types`, `check:build`, `check:classic` | pass |
| Browser smoke (Firefox) | 53 of 53 |
| Execution parity, browser and Node | 5 of 5 |

## Left open

- Nothing was loaded into a running BaklavaJS, Obsidian or n8n.
- The steps of `check` ran separately on the uncommitted working tree, so there is no Local-CI line yet.
- BaklavaJS subgraphs are kept but not shown.
- Credentials written inside code, a prompt or a text card are not found.
- Next in I3: Unreal write-back and the command-line converter.
