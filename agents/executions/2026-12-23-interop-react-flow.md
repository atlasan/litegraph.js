# Multi-format interop I3: React Flow, Langflow and Flowise

> **Date** 2026-12-23 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `cc381651` · **Plan** [multi-format interop](../plans/2026-12-23-multi-format-interop.md)

The first part of milestone I3. Graphs of React Flow and of two tools built on it are read, edited here and written back. Library defaults are unchanged.

## Changes

- **`interop_reactflow.js`**, in the optional interop bundle only: one reader and writer, `reactFlowFormat(profile)`. A profile says where a tool keeps its titles, ports, settings, credentials and wire ends; what it leaves out works as in React Flow.
- **Three formats**, each its own extension and switch: `react-flow`, `langflow`, `flowise`. The two tools score higher in detection, so their files are not taken for plain React Flow.
- **What is kept:** each node, wire and the file around them stay as they were. A file with a name or view comes in a group that holds the rest of the file.
- **Places:** positions inside a parent node become absolute here and relative again when written.
- **Copies** get new ids everywhere the tool repeats them: handles, wire ids, and Flowise values that name a source node.
- **Credentials** are emptied and named in the report: Langflow password fields (names of stored variables stay), Flowise password parameters and credential ids, and fields named like a credential elsewhere.
- **`interop_core.js`:** Show original data also works for these nodes; the paste dialog lists all formats.
- **Editor:** the lesson *Graphs of other node editors* names the new formats.

## Findings

- React Flow files hold no port list in general. Ports come from the profile, then from the wires; the rest is marked as guessed.
- Langflow files from before 1.0 write wire ends differently. They are read as they are; a wire redrawn here is written in the current style.
- Flowise repeats each wire inside the target node's inputs as `{{node.data.instance}}`. Changing a wire has to change that text too.

## Verification

Samples were public example flows: 53 from the Langflow repository (302 nodes, 222 wires) and 51 from the Flowise repository (379 nodes, 274 wires). They are not stored here; Flowise was used as a format reference only.

| Check | Result |
|---|---|
| Insert, save, open, write back | Langflow 53 of 53 equal, Flowise 51 of 51 equal |
| Delete and redraw every wire | Flowise 274 of 274 identical; Langflow 188 of 222 identical, the other 34 are pre-1.0 wire ends now in the current style |
| Copy everything | ids unique and wires inside the copy, 104 of 104 |
| Detection | right format for all 104 |
| Browser look at one real flow of each tool | titles, ports, wires and groups shown; a 256 KB Langflow file took 40 ms to insert and 11 ms to write |
| Jest, all suites | 2036 pass, 2 todo; 48 of them in `test/interop.test.js` |
| node:test integration | 256 of 256 run alone; beside the other checks, two runner tests failed first: one passed its 5 s limit, the next then found its graph unloaded |
| Lint, 18 builds, `check:types`, `check:build`, `check:classic` | pass |
| Browser smoke (Firefox) | 49 of 49, one of them new: a Flowise flow through the paste dialog and back |
| Execution parity, browser and Node | 5 of 5 |

## Left open

- Nothing was pasted into a running Langflow or Flowise.
- The steps of `check` ran separately on the uncommitted working tree, so there is no Local-CI line yet.
- These formats have no on/off state here; a node switched off is written as it was, with a warning.
- Several flows in one graph are written as one file, with a warning.
- Next in I3: Rete v1, Drawflow, BaklavaJS, JSON Canvas, n8n, Unreal write-back and the command-line converter.
