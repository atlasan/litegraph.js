# Multi-format interop I1: Unreal view and Node-RED round trip

> **Date** 2026-12-23 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `d03d7e62` · **Plan** [multi-format interop](../plans/2026-12-23-multi-format-interop.md)

The first milestone of the plan: an optional module that reads graphs copied from Unreal Engine and Node-RED, shows them, and writes Node-RED flows back. No default behaviour changes: no existing bundle contains the module.

## Changes

- **Groundwork in core:** the loader warns about several links into one input (`input-has-several-links`), `insertFragment` returns `skipped` and warns, and dropping several files on a node reads each one. These are findings 2, 5 and 9 of the [seam audit](../audits/2026-12-23-graph-io-seams.md).
- **Shared part** `src/extensions/interop_core.js`: format registry, foreign graph ↔ `interop/<format>` nodes, one slot per wire for inputs that take several, reroutes, copies with new ids, dialogs, menus, credential removal.
- **Unreal** `interop_unreal.js`: view only.
- **Node-RED** `interop_nodered.js`: read and write tabs, groups, subflow definitions, configuration nodes, junctions, disabled nodes and partial selections.
- **Package:** `build/litegraph.interop.js` and `.mini.js`, export `./interop`, types `src/litegraph.interop.d.ts`, checks in `check:types` and `check:build`. On in `editor_build.html`, with the lesson "Graphs of other node editors".

## Findings

- The graph snaps new nodes to its grid by default. Moves are therefore measured from where nodes landed after insertion, not from the scaled original position; otherwise every Node-RED node came back a few units off.
- Copying a whole flow, subflow included, needs each copied part matched to its copied container. A test covers it.

## Verification

| Check | Result |
|---|---|
| Node-RED's own example flows (113 readable files, not stored here): read, insert at an odd place, save, reopen, write | 113 of 113 equal to the source |
| 175 Unreal texts from the MIT `ueblueprint` tests (not stored here) | 164 shown; 11 without graph nodes (9 Niagara stack contents, 2 stubs) refused with a reason |
| `test/interop.test.js` with fixtures written for this repository | 24 pass |
| Jest, all suites | 2012 pass, 2 todo |
| node:test integration | 255 pass before the lesson was added, 256 with it |
| Lint, 18 builds, `check:types`, `check:build`, `check:classic` | pass |
| Execution parity, browser and Node | 5 of 5 |
| Browser smoke (Firefox), with a new step that pastes a Node-RED flow and copies it back | 47 of 47 |
| Browser, `editor_build.html`: paste dialog with an Unreal graph; Node-RED flow inserted and written back; Copy as Node-RED dialog | pass, no console errors at load |

## Left open

- Nothing was pasted into a real Unreal Engine or Node-RED installation.
- Node-RED text does not say whether an unwired node of an unknown type has an input: it is shown with one, and reported.
- Subflows are shown as groups, not as LiteGraph subgraphs; wires from a node to itself are kept but not drawn.
- The checks ran on the uncommitted working tree, so there is no Local-CI line yet.
- Next: I2, the system clipboard (Ctrl+V), Copy as… and file drop.
