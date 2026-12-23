# Multi-format interop I3: Rete v1 and Drawflow

> **Date** 2026-12-23 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `87c72d04` · **Plan** [multi-format interop](../plans/2026-12-23-multi-format-interop.md)

The second part of milestone I3. Graphs of Rete v1 and Drawflow are read, edited here and written back. Library defaults are unchanged.

## Changes

- **`interop_nodemap.js`**, in the optional interop bundle only. Both editors store a map from id to node and list every wire at both of its ends, so one reader and writer serves both; a small dialect holds the differences.
- **Two formats**, each its own extension and switch: `rete` and `drawflow`.
- **What is kept:** each node and wire entry as it was. The rest of a file (name, comments, other fields) is kept in a group around its nodes. A graph one level inside another file is found too.
- **Drawflow modules** are groups below each other. Bends in its wires are reroutes.
- **`interop_core.js`:** an edge can carry `points`. They become reroutes, and moves, additions and removals come back to the writer. `newKey` also gets the ids in use, so copies can take the next free number without colliding. The credential check moved here from the React Flow module.
- **Editor:** the lesson *Graphs of other node editors* names the new formats.

## Findings

- In both editors a node's name is the key the program looks it up by. A title changed here is therefore not written, and the report says so.
- Files do contain wires listed at one end only. They are shown, reported and written back as they were.
- Drawflow names the far port by the end the wire is listed at: an entry at an output has `output: "input_1"`.
- Rete files from before 1.0 store ports as lists and nodes without a name; they are another format and are not recognised.

## Verification

Samples were public files found by code search, used for testing only and not stored here. Rete v1.4.9 and Drawflow (both MIT) were read for the format; no code was copied.

| Check | Result |
|---|---|
| Insert, save, open, write back | Rete 57 of 57 files equal (650 nodes, 863 wires); Drawflow 79 of 79 (844 nodes, 857 wires, 19 bends) |
| Write every wire end anew | Rete 1715 of 1716 ends equal, the other holds a port name as a number and gets it as text; Drawflow 1695 of 1695. Missing ends of one-sided wires are filled in |
| Copy everything | ids match and copies are wired to each other, 136 of 136 |
| Files with node maps that were not recognised | 5: two from before Rete 1.0, three holding several graphs deeper inside |
| Browser look at one real file of each | ports, wires, modules and bends shown; a 101 KB Drawflow file took 59 ms to insert and 10 ms to write |
| Jest, all suites | 2047 pass, 2 todo; 59 of them in `test/interop.test.js`, 11 new |
| node:test integration | 256 of 256 |
| Lint, 18 builds, `check:types`, `check:build`, `check:classic` | pass |
| Browser smoke (Firefox) | 49 of 49 on the third run; the first two stopped at 38, in the step that opens the source presets (see below) |
| Execution parity, browser and Node | 5 of 5 |

## Left open

- The smoke step *open source presets and run, save and reopen a base-node flow* opens four pages in one tab and moves on as soon as its script returns. Requests that are still loading then are cancelled and count as page errors, so the step can fail by timing. It does not touch these formats and was not changed.
- Nothing was loaded into a running Rete or Drawflow program.
- The steps of `check` ran separately on the uncommitted working tree, so there is no Local-CI line yet.
- Rete comments and frames are kept but not shown.
- Next in I3: BaklavaJS, JSON Canvas, n8n, Unreal write-back and the command-line converter.
