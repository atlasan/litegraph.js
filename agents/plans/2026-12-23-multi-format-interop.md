# Read and write other node editors' graphs

> **Date** 2026-12-23 · **Kind** plan · **Status** accepted 2026-12-23, I1, I2 and I3 except Unreal write-back done · **Base** `LG/dev` @ `d03d7e62`

Paste or open a graph from Unreal, Node-RED, React Flow tools, Rete and others; see it at once, edit it, and copy it back. Each format is optional and off until a host or user turns it on. Conversion goes in steps: first show and keep everything, then write it back, then offer real nodes per host, and last translate into nodes that run here.

Evidence: [seam audit](../audits/2026-12-23-graph-io-seams.md) and [format survey](../memories/research/2026-12-23-node-editor-formats.md). This plan turns the ideas X-05, X-06 and CFY-35 into one concrete design, and shares its groundwork with 3D-01 (glTF interactivity).

## Context

- `ComfyInterop` already does this for one host. Its lessons (keep every unknown field, placeholders, explicit version) carry over; its global placeholder names do not ([audit](../audits/2026-12-23-graph-io-seams.md) finding 7).
- The document model already keeps unknown fields on nodes, slots and groups. The gaps are the clipboard path and inputs that hold only one link.
- Unreal Engine 6 drops Blueprints, so Unreal support should lean on what the pasted text describes, not on a large hand-made node family.

## Levels of support

Each format states its level separately for import and export, and the UI shows it.

| Level | What the user gets | Needs |
|---|---|---|
| **1. View** | Paste shows nodes, titles, ports, wires, comments and values. Everything original is kept. Nodes do not run. | A parser |
| **2. Round trip** | Move, delete, rewire and edit known values, then copy back to the same host. Untouched data returns unchanged. | A writer |
| **3. Host nodes** | Create new nodes of that host here: a palette such as `nodered/*` or `unreal/*`, with typed ports and widgets. | A node catalog |
| **4. Convert** | "Convert to LiteGraph nodes": supported nodes become native ones that run; the rest stay as they are, listed in a report. | A mapping table |

Host to host (Unreal to Node-RED, for example) is level 4 in, then level 4 out. It works only for the shared vocabulary (branch, sequence, delay, log, variable, math) and is a result of the other levels, not a separate track.

## Design

### Shape

```text
text / file ─ detect ─ parse ─► foreign graph (in memory) ─ build ─► LiteGraph fragment ─ validate ─► canvas
canvas selection ─► foreign graph ─ write ─► text / file + report
```

- **The foreign graph** is a small in-memory structure (nodes with keyed ports, edges, comments, raw data). It is never saved, so there is no second document format to maintain. LiteGraph's own document stays the hub: N formats need N adapters, not N×N converters.
- **Adapters are pure functions**, with no canvas or DOM. The same code serves the editor, the headless entry, tests and a command-line converter.

```js
Interop.registerFormat({
    id: "node-red", title: "Node-RED flow",
    support: { import: 2, export: 2 },
    detect(text, json) {},            // 0..1, cheap
    parse(text, json, ctx) {},        // -> foreign graph; ctx.issue(...) reports
    write(foreign, ctx) {},           // -> text
});
Interop.read(text, { format });       // no canvas: { ok, format, foreign, fragment, issues }
Interop.insert(canvas, text);         // one undo step
Interop.write(graph, { format, nodes }); // { ok, text, issues }
```

### Decisions inside the design

| Topic | Options | Decided |
|---|---|---|
| **Foreign nodes** | (a) one registered type per foreign name, as Comfy does; (b) one type per format, such as `interop/unreal`, with the foreign name inside | **(b).** No name collisions, no registry growth from pasted text, a short allowlist for the loader, and copy/paste keeps working |
| **Original data** | (a) in `properties`; (b) in a separate `interop` field written by the node | **(b).** It stays out of the property panel. Works today in a probe. Costs document size, so it gets a limit setting |
| **Many wires into one input** | (a) let core inputs hold several links; (b) add a join node; (c) give the foreign node one slot per wire, all marked with the same port id | **(c) for foreign nodes, (b) for converted nodes.** (a) would touch every reader of `input.link`, saved files and ComfyUI compatibility |
| **Unknown ports** (Node-RED, n8n, React Flow) | guess silently, or infer from wires and say so | **Infer and mark as inferred**; level 3 catalogs replace the guess |
| **Execution** | run foreign nodes, or not | **Never at levels 1 to 3.** Only converted native nodes run |

### One extension or many

| Option | For | Against |
|---|---|---|
| A. One extension with every format | One thing to load | Everyone carries every parser; one release rhythm for all |
| B. One extension per host, each complete | Fully independent | Clipboard, report and foreign-node code repeated, and competing for Ctrl+V |
| **C. A small shared extension plus one module per format** | Shared behaviour once; each format separately switched, tested and versioned; third parties can add their own | One dependency between modules |

**Recommendation: C, shipped as one optional bundle.** Users load a single `litegraph.interop.js` and choose formats by name, as `registerBundledExtensions({ only })` does today. In source it is `src/extensions/interop_core.js`, one `interop_<format>.js` per format, and `interop.js` (the list and `registerInterop({ only, except, canvas })`); the build and type checks read that folder flat. Each format is its own small extension that requires the shared one, so every format gets its own on/off switch in Settings. It is not part of the core or `full` bundles. `ComfyInterop` stays available unchanged; listing it as a format comes with step 3.

### Paste and copy

Today Ctrl+V reads only LiteGraph's internal clipboard, and the key handler stops the browser's own paste event.

1. **First, an explicit way in:** a command and menu item "Paste from another editor…" with a text box, a detected-format label and a report. It needs no core change and always works.
2. **Then Ctrl+V:** the paste command lets the browser `paste` event through, which needs no permission. Order: recognised foreign text, then a LiteGraph fragment in the system clipboard, then the internal clipboard.
3. **Newest copy wins.** Copying nodes inside LiteGraph must also write the system clipboard. Otherwise, after copying Unreal text and later a LiteGraph node, Ctrl+V would insert the old Unreal text.
4. **"Copy as…"** lists the formats that can write the current selection, with what would be lost.
5. **Files:** drop or open detects the format. The user picks "insert here" or "open as new graph".

### Settings (safe defaults, each named in any refusal)

| Setting | Default | Step | Does |
|---|---|---|---|
| `LiteGraph.Extensions.litegraph.interop.<format>.Enabled` | on once registered | 1 | Turns one format on or off |
| `LiteGraph.Interop.KeepSecrets` | off | 1 | Keeps credential fields. Off: they are removed when the text is read, so they reach neither the saved graph nor an export; the report names them |
| `LiteGraph.Interop.PasteDetection` | off for library users, on in our editor | 3 | Ctrl+V looks at the system clipboard |
| `LiteGraph.Interop.CopyToSystemClipboard` | same | 3 | Copy also writes a LiteGraph fragment |

The document limits are the loader's own (`LiteGraph.Loader.*`).

### Safety

- Pasted text is untrusted: size and depth limits in every parser, then `validateGraphData()` with only the foreign node types allowed, before any node is created.
- No `eval`, no HTML from the source, no network access. Code in Node-RED `function` nodes is shown as text. Converting it to a script node is refused unless `LiteGraph.allow_scripts` is on.
- Secrets are removed on import by default, and the report lists the fields.
- Every import and export returns a report: kept, inferred, changed, dropped. Dropping something without a report line is a bug.

## Steps

Sizes are relative (S, M, L). Each step is useful alone, and work can stop after any of them.

| # | Step | Size | Acceptance check |
|---|---|---|---|
| **0** | **Groundwork.** Loader reports two links into one input; `insertFragment` reports skipped types and can keep them; multi-file drop fix (audit 2, 5, 9). A corpus of small samples written by us or MIT/Apache-licensed with attribution | S | Tests for each; no change for existing documents |
| **1** | **Shared extension**: registry, foreign graph, fragment builder, foreign node, report, "Paste from another editor…" dialog | M | A made-up test format goes text → canvas → text unchanged; one undo removes it; a file opened without the extension keeps all data |
| **2a** | **Unreal, level 1**: Blueprint graphs, knots as reroutes, comments as groups, pin types and defaults; Material graphs if cheap | M | Every fixture node appears; links to nodes outside the copy are listed; shared exec inputs keep all wires |
| **2b** | **Node-RED, levels 1 and 2**: tabs, groups, subflows, config nodes, junctions, disabled nodes | M | All 113 sampled official examples: import → export equals the source, apart from ordering |
| **3** | **Ctrl+V, Copy as…, file drop** (small core seam for the paste event) | M | Browser check in Firefox and Chromium: foreign, LiteGraph and stale-clipboard cases; typing in text fields unaffected |
| **4** | **Unreal, level 2** | M | Automated: unedited text comes back equal; edited links are written on both pins. **Manual: paste into a real UE5 editor and count the nodes** |
| **5** | **Web editors**: React Flow with profiles (Langflow first), Drawflow, Rete v1, BaklavaJS, JSON Canvas. **Rete v2 has no standard format**, so it ships as a mapping template the app fills in | M | Round trip per format on real samples |
| **6** | **n8n, level 2** (clean-room, from docs and samples only) | M | Round trip; connections survive renamed nodes; credentials removed |
| **7** | **Host nodes, level 3.** Node-RED core nodes from a table. Unreal: "learn from paste", where each pasted node becomes a reusable local type, because the text already defines its pins | L | A graph built here from scratch is accepted by the real host |
| **8** | **Convert, level 4**: about 20 shared concepts, starting with branch, sequence, delay, log, variable, timer, HTTP request and math | L | Converted fixtures run headless with the expected event order; unsupported nodes stay foreign and are listed |
| **9** | **Command line**: `tools/convert-graph.mjs in --from x --to y --report` on the headless entry | S | Same results as the editor on the corpus |

### Milestones

Each milestone ends in something a user can do. Versions are not assigned: the 0.18.3 release goes first, and each milestone merges into `LG/dev` when its checks pass.

| Milestone | Steps | A user can | Needs first |
|---|---|---|---|
| **I1. First slice** | 0, 1, 2a, 2b | Paste Unreal and Node-RED graphs through a dialog; send Node-RED back | — |
| **I2. Natural clipboard** | 3 | Use Ctrl+V, Copy as… and file drop | I1 |
| **I3. More editors** | 4, 5, 6, 9 | Send Unreal back; exchange with React Flow tools, Rete v1, Drawflow, BaklavaJS, JSON Canvas, n8n; convert files from the command line | I1; Unreal needs a person with UE5 |
| **I4. Build for a host** | 7 | Create Node-RED flows or Unreal snippets here from a palette | I3 for that host |
| **I5. Convert and run** | 8 | Turn a foreign graph into a running LiteGraph graph, and one host's graph into another's | I1; better after FLW-05 and FLW-06 (lifecycle and custom events) |

I2 to I5 can be reordered. Within I3 every format is independent and can run as its own `LG/dev_<topic>` branch.

### First slice in detail

| Part | Work | Files |
|---|---|---|
| 0 | Loader warns when two links share an input; paste reports skipped types; several dropped files each reach the node | `src/graphloader.js`, `src/lgraphcanvas.js` |
| 1 | Format registry, foreign graph → validated fragment, foreign node (extra slots per wire, original data), extraction for writers, dialogs, report | `src/extensions/interop_core.js`, `interop.js`, `build.py`, types |
| 2a | Text reader for `Begin Object` blocks; titles, pin types, defaults, comments as groups, knots as reroutes | `src/extensions/interop_unreal.js` |
| 2b | Tabs, groups, subflows, config nodes, junctions, disabled nodes, partial flows; exact write-back | `src/extensions/interop_nodered.js` |

**Starting table for step 8.** Targets exist today; equality of behaviour is not claimed and must be tested per row.

| Concept | Unreal | Node-RED | LiteGraph |
|---|---|---|---|
| Branch | `K2Node_IfThenElse` | `switch` | `events/branch`, `events/switch` |
| Sequence | `K2Node_ExecutionSequence` | wire order | `events/sequence` |
| Delay | `Delay` call | `delay` | `events/delay` |
| Log | `PrintString` call | `debug` | `events/log` |
| Variable | `K2Node_VariableGet` / `Set` | context in `change` | `basic/variable` |
| Start / repeat | event nodes | `inject` | `events/timer`; lifecycle nodes wait for FLW-05 |
| HTTP request | plugin specific | `http request` | `network/httprequest` |
| Pass-through | `K2Node_Knot` | `junction` | reroute |

## Later candidates

| Candidate | Why wait |
|---|---|
| glTF KHR_interactivity | Has its own card (3D-01, 3D-02). It can use this groundwork and is an open standard for scene logic |
| Babylon Node Material, MaterialX | Need the shader-graph track (3D-08, USE-11) |
| Mermaid, DOT (write only) | Small and useful for docs; can join any step |
| Unity, Nuke, Max, Pure Data, Blender via Tree Clipper | No confirmed demand; formats unstable or tied to an add-on |
| Live connections (deploy to a Node-RED server, for example) | Needs network access, login and its own security proposal |

## Scope

- **In:** reading, showing, editing and writing graph data; optional host nodes; explicit conversion.
- **Out:** running foreign nodes, matching other hosts' look exactly, live server connections, `.uasset` files, a new LiteGraph document version.

## Risks

- **Unreal cannot be checked automatically here.** Level 2 for Unreal stays "experimental" until someone pastes the output into UE5.
- **Formats change.** Each adapter records the versions it was tested with and refuses or warns outside them.
- **Similar JSON shapes.** Detection returns a score; close results ask the user instead of guessing.
- **Large pastes.** The parsers and the kept originals cost memory. Limits come from the loader settings. Nothing runs during drawing, so the idle and draw cost is zero.
- **Licences.** Adapt only from MIT and Apache-2.0 sources, with attribution. The rest are format references.

## Decisions

Accepted on 2026-12-23 with the recommended answers.

| # | Question | Decision |
|---|---|---|
| MF-1 | Packaging: one extension, many, or shared plus formats | Shared plus one module per format, shipped as one optional bundle |
| MF-2 | First two formats | Unreal (view) and Node-RED (round trip) |
| MF-3 | How far to go with Unreal, given UE6 | Levels 1 and 2 plus "learn from paste"; no hand-made full family |
| MF-4 | Ctrl+V reads the system clipboard by default? | Off for library users, on in our editor |
| MF-5 | Several links per input in core | No; solve it in the foreign node, revisit with 3D-01 |

## History

- 2026-12-23: proposed. Packaging was left open (one extension or many). Documentation only; no library code changed.
- 2026-12-23: accepted with the recommended answers; milestones I1 to I5 and the detail of the first slice added. Changed from the proposal: each format is its own switchable extension (replaces a formats list), secrets are removed on import instead of export, and the keep-original setting is dropped because round trips depend on that data.
- 2026-12-23: I1 done ([record](../executions/2026-12-23-interop-first-slice.md)). Smaller than step 0 says in one point: `insertFragment` reports the types it skips but cannot keep them.
- 2026-12-23: I2 done ([record](../executions/2026-12-23-interop-clipboard.md)). Added to the design: the setting `LiteGraph.Interop.FileDrop`. "Open as new graph" became "Replace graph", one undo step on the graph on screen.
- 2026-12-23: the React Flow part of I3 done ([record](../executions/2026-12-23-interop-react-flow.md)). React Flow tools share one reader and writer; each tool is a profile and a format of its own. Added to the plan: Flowise.
- 2026-12-23: Rete v1 and Drawflow done ([record](../executions/2026-12-23-interop-rete-drawflow.md)). Both list every wire at both ends, so they share one reader and writer. Added to the design: bends of a wire (`points` of an edge).
- 2026-12-23: BaklavaJS, JSON Canvas and n8n done ([record](../executions/2026-12-23-interop-baklava-canvas-n8n.md)). The first two share one reader and writer; n8n has its own because it wires nodes by name. Added to the design: colour, size and shown text of a node. Left in I3: Unreal write-back and the command-line converter.
- 2026-12-23: command-line converter done ([record](../executions/2026-12-23-interop-convert-cli.md)). It uses the main entry instead of the headless one, because the interop bundle imports that entry. Added to the design: `Interop.load` and `LGraph.insertFragment`. Left in I3: Unreal write-back.
