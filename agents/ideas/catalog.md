# Ideas catalog

> **Updated** 2027-01-01 · **Kind** idea catalog · **Status** living

One row per idea. The [README](README.md#conventions) defines the IDs, fields and lifecycle, and [purposes.md](purposes.md) defines P1 to P10. Details are in each idea's area document.

Rows are grouped by area and sorted by ID. Keep the columns as they are, because the table is meant to be parsed. Before relying on any count derived from it, regenerate the count with a script.

**Columns:**
- **Reuse:** `adapt` / `ref` / `none` / `—`, where `—` means our own concept or an open standard.
- **Maturity:** `seed` / `sketched` / `investigated` / `ready` / `promoted` / `parked` / `rejected`.

## Cross-cutting (`X`)

These ideas recur across several areas, so each one also absorbs related area ideas.

| ID | Idea | Purpose | Kind | Effort | Reuse | Maturity | Absorbs / links |
|---|---|---|---|---|---|---|---|
| X-01 | Public, versioned runner API: durable jobs, idempotent submit, snapshot SSE, `/features`, assets ([card](cards/X-01-runner-public-api.md)) | P1 P7 P8 | proto | L | adapt | sketched | CFY-27 to CFY-32, BUN-08, JS-02 |
| X-02 | Host services for widgets: asset store with hash dedupe and GC, upload, file picker, sanitized markdown, modal editor contract, panels and toasts | P1 P10 | core | L | adapt | sketched | CFY-11 to CFY-14, CFY-18, CFY-23, CFY-28, CFY-47 |
| X-03 | Documented graph-change stream and an external-model reconcile mode (the canvas as a projection) | P10 | core | M | — | sketched | USE-16, H9; the main reason apps left for Rete |
| X-04 | Validated loader for untrusted graphs: type allowlist, size and coordinate bounds, unknown runtime fields dropped; shared by the editor and the runner | P10 P8 | core | M | adapt | promoted | USE-23, runner `nodePolicy.js`; [plan](../plans/2026-11-25-graph-loader.md) |
| X-05 | Schema-generated node packs: JSON Schema, zod, OpenAPI, MCP tools, backend operator catalogs, other-language decorators | P6 P7 P10 | io | L | adapt | sketched | JS-01, JS-19, USE-24, USE-26, CFY-33 |
| X-06 | Exporter and code-generation registry (`exportAs(format)`) | P6 P8 P2 | io | M | adapt | sketched | CFY-35, USE-08, 3D-02, 3D-05, BUN-21, BUN-22 |
| X-07 | Node-type aliases and migrations for renamed types | P10 | core | S | — | promoted | Roadmap Wave 4 "replacement mappings as data"; USE evidence: Talemate |
| X-08 | Accessibility: keyboard traversal of nodes and slots, ARIA live region, screen-reader outline of the graph | P10 P9 | core | L | — | seed | 2025 improvements ledger |
| X-09 | Touch and mobile gestures on `CanvasPointer` (pinch zoom, long-press menu, touch-sized hit areas) | P10 P9 | core | M | — | seed | Retires `editor_mobile.html` defaults |
| X-10 | Runner health and metrics endpoint (runs, step time, worker memory) | P8 | proto | S | — | seed | Fold into X-01 `/features` |
| X-11 | Node property presets: named value sets per node type, stored as a setting | P10 | ext | S | — | done ([record](../executions/2026-12-30-tool-panels-and-trace.md)) | 2025 improvements ledger |
| X-12 | Settings files and profiles on `LiteGraph.settings`: validated export / import, startup files, named profiles ([card](cards/X-12-settings-files-and-profiles.md)) | P10 | ext | S | — | done: settings files, startup defaults, Export / Import ([record](../executions/2026-12-19-reroutes-r5c.md)); named profiles done ([record](../executions/2026-12-30-tool-panels-and-trace.md)) | 2025 improvements ledger; FLW-08 |
| X-13 | Movable, dockable and configurable panels: floating and docked panels, stacks and tabs, saved layouts, built on `PanelHost` | P10 | core | M | ref | seed | Follow-up of the [panels and widgets plan](../plans/2026-11-22-panels-options-node-details.md); CFY-47 |
| X-14 | Mixed-value inspector for nodes, groups and reroutes with one edit transaction | P10 | ext | M | — | done ([record](../executions/2026-12-30-tool-panels-and-trace.md)) | [Follow-ups](landscape/remaining-platform-gaps.md) |
| X-15 | Graph document tabs with independent draft, dirty state and resource ownership | P10 | app | L | — | sketched | [Follow-ups](landscape/remaining-platform-gaps.md) |
| X-16 | Higher-order graph map and subgraph definitions as values | P6 P10 | core | M | — | sketched | [Follow-ups](landscape/remaining-platform-gaps.md) |
| X-17 | Live synchronization across linked subgraph instances during edits | P10 | core | L | — | sketched | [Follow-ups](landscape/remaining-platform-gaps.md) |
| X-18 | Optional subgraph IO rails using stable interface slots | P10 | core | M | ref | sketched | [Follow-ups](landscape/remaining-platform-gaps.md) |
| X-19 | Editor conversion between widget and input slot with link and fallback preservation | P10 | core | M | — | sketched | [Follow-ups](landscape/remaining-platform-gaps.md) |
| X-20 | Virtual links with explicit scope, diagnostics and serialization | P10 | core | L | — | sketched | [Follow-ups](landscape/remaining-platform-gaps.md) |
| X-21 | Remote pack discovery with provenance and explicit install boundaries | P10 | app | L | — | sketched | [Follow-ups](landscape/remaining-platform-gaps.md) |
| X-22 | Canvas interaction hooks for extensions: press handlers per hit kind, link-drag keys, drop targets, menu providers, overlays ([card](cards/X-22-canvas-interaction-hooks.md)) | P10 | core | M | — | done (experimental) in R5b ([record](../executions/2026-12-19-reroutes-r5b.md)) | Reroute decision R-F; X-09 |
| X-23 | Multi-format interop: paste, open, round-trip and convert graphs of Unreal, Node-RED, React Flow, Rete and others through one optional format registry ([plan](../plans/2026-12-23-multi-format-interop.md)) | P10 P3 P5 P8 | ext | L | adapt | promoted | X-05, X-06, CFY-35, 3D-01, 3D-08, USE-11; [research](../memories/research/2026-12-23-node-editor-formats.md) |
| X-25 | Compiled execution plan: an eligible graph becomes pre-resolved closures, opt-in, falling back to the engine ([plan](../plans/2026-12-23-native-compilation.md) A3 to A6) | P8 P10 | core | L | — | promoted | X-06, FLW models |
| X-24 | Graph → JavaScript module exporter, and `lg compile` to one native executable (plan B4, B5) | P8 P10 | io | M | — | investigated | X-06, USE-08, X-25 |
| X-26 | Compatibility editor: one page and an embeddable extension for working with another host's graphs ([plan](../plans/2026-12-25-compatibility-editor-and-packs.md) C2) | P10 P8 P3 | ext | M | — | promoted | X-23; [area](landscape/node-editor-ecosystems.md) |
| X-27 | Palette files: one data format for the node lists of Node-RED, ComfyUI, FBP runtimes and learned Unreal nodes ([plan](../plans/2026-12-25-compatibility-editor-and-packs.md) C1) | P10 P1 P8 | io | M | adapt | promoted | X-05, CFY-33 |
| X-28 | Pack hosts: run unmodified nodes of a JavaScript host in a runner of its own ([decision 0017](../memories/decisions/0017-library-and-separate-implementations.md)), Node-RED first ([plan](../plans/2026-12-25-compatibility-editor-and-packs.md) C5, C6; [probe](../../experiments/foreign-packs/README.md)) | P8 P5 | runtime | L | adapt | investigated | X-23, BUN-01 |
| X-29 | Live connection to a running host: load, deploy and follow (Node-RED, ComfyUI) | P8 P1 | proto | L | ref | seed | X-01, X-28; needs a security proposal |

## Census of litegraph users (`USE`)

[landscape/litegraph-census.md](landscape/litegraph-census.md)

| ID | Idea | Purpose | Kind | Effort | Reuse | Maturity |
|---|---|---|---|---|---|---|
| USE-01 | Watch nodes attached during a run | P7 P10 | runtime | M | none | seed |
| USE-02 | Schedule-when-ready parallel execution | P7 P8 | runtime | L | none | seed |
| USE-03 | Streamed partial output into node bodies | P7 | widget | M | none | seed |
| USE-04 | Publish a saved graph as an endpoint or MCP tool | P7 P8 | runtime | M | ref | sketched |
| USE-05 | Editor / manager / runner application split | P8 | app | M | ref | seed |
| USE-06 | Node reference generated from the registry, searchable by agents (→ FLW-23) | P9 P10 | ext | S | ref | promoted |
| USE-07 | Recent-nodes palette ([node search plan](../plans/2026-12-04-node-search.md), usage store) | P10 | ext | S | ref | promoted |
| USE-08 | Code-generation targets (LangGraph, JS, server steps) | P6 P7 P8 | io | L | adapt | seed |
| USE-09 | Headless-browser smoke test of built bundles in the gate (done with Firefox through WebDriver BiDi: [plan](../plans/2026-11-25-browser-smoke.md)) | P10 | runtime | S | none | promoted |
| USE-10 | Domain-object slot type and host-plugin embedding | P6 | core | M | none | seed |
| USE-11 | MaterialX / OpenPBR import and view | P2 | io | L | ref | seed |
| USE-12 | Compile to a shader with live preview, plus starter recipes | P2 P9 | io | L | adapt | seed |
| USE-13 | Behaviour-tree execution mode (→ FLW-11) | P3 P7 | runtime | L | none | seed |
| USE-14 | Per-node link policies and in-node warnings | P10 | core | S | adapt | seed |
| USE-15 | Progressive palette unlock | P9 | ext | S | ref | seed |
| USE-16 | Canvas as a projection of an external model, reconciled by diff | P4 P10 | core | L | ref | sketched |
| USE-17 | Nodes generated from compiled DSP code | P4 | node | M | ref | seed |
| USE-18 | Host-protected nodes (delete and edit policy hook) | P5 P10 | core | S | ref | seed |
| USE-19 | Deploy by URL; BroadcastChannel nodes | P4 P8 | ext | S | adapt | seed |
| USE-20 | Dashboards generated from UI nodes | P5 | ext | L | ref | seed |
| USE-21 | Per-node log stream and device-status badge | P5 | ext | M | none | seed |
| USE-22 | Hardware-protocol test-case graphs | P5 | node | M | ref | seed |
| USE-23 | Validated loader for untrusted graphs (→ X-04) | P10 | core | M | adapt | promoted |
| USE-24 | Nodes from a backend operator catalog with inline validation | P6 | io | M | adapt | seed |
| USE-25 | Canvas as a Jupyter notebook widget | P6 P9 | app | M | ref | seed |
| USE-26 | OpenAPI node-pack generator | P6 P8 | io | M | adapt | seed |
| USE-27 | Data size on wires | P6 | ext | S | adapt | seed |
| USE-28 | Two-way mapping between graph and domain workflow document | P8 | io | M | none | seed |
| USE-29 | One module per node for UI and runtime; agent-oriented authoring guide | P8 P10 | core | M | ref | seed |
| USE-30 | Run graphs from a job queue | P8 | runtime | M | none | seed |
| USE-31 | Share a graph through a compressed URL | P9 | ext | S | adapt | seed |
| USE-32 | Pub/sub nodes between users' graphs | P9 | node | M | adapt | seed |
| USE-33 | Optimistic save conflicts (ETag / If-Match) | P10 | runtime | S | adapt | seed |
| USE-34 | Per-node execution trace (→ FLW-16; base: the dispatch tap, `LiteGraph.setDispatchTap`) | P10 | runtime | M | adapt | done: `ExecutionTrace` and the Trace panel ([record](../executions/2026-12-30-tool-panels-and-trace.md)); values are not recorded |
| USE-35 | Runaway-node watchdog and deployment limits | P8 | runtime | M | adapt | seed |
| USE-36 | Portable-format conformance fixtures for other runtimes | P10 | proto | M | adapt | seed |
| USE-37 | Graph lint before run | P10 | ext | M | ref | seed |
| USE-38 | Content-hash result cache | P1 P6 | runtime | M | ref | seed |
| USE-39 | Desktop host template (WebView, Tauri or Electron) | P10 | app | M | adapt | seed |
| USE-40 | Type rejection at connect time, with conversions | P10 | core | M | adapt | seed |
| USE-41 | Fields: lazily evaluated per-element values | P2 | core | XL | ref | seed |
| USE-42 | Breakpoints with value inspection (→ FLW-16) | P10 | runtime | L | ref | done: `ExecutionDebugger` and the flow debugger ([record](../executions/2027-01-02-flow-debugger.md)) |
| USE-43 | Pinned test data per node | P8 | ext | M | ref | seed |
| USE-44 | Live viewer in every node | P2 P4 | widget | L | ref | seed |
| USE-45 | Two-way visual and text editing | P9 P10 | io | XL | ref | seed |

## ComfyUI world (`CFY`)

[landscape/comfyui-world.md](landscape/comfyui-world.md)

| ID | Idea | Purpose | Kind | Effort | Reuse | Maturity |
|---|---|---|---|---|---|---|
| CFY-01 | Value-schema widget catalogue | P1 P10 | core | M | ref | sketched |
| CFY-02 | Curve widget (canvas-drawn, headless evaluator) | P1 P2 | widget | S | adapt | sketched |
| CFY-03 | Points and path widget with background image | P1 | widget | M | ref | seed |
| CFY-04 | Range widget (dual thumb, gradient) | P1 P10 | widget | S | ref | seed |
| CFY-05 | Colour, palette and vecN widgets | P1 P2 | widget | M | adapt | seed |
| CFY-06 | Bounding-box list widget | P1 | widget | M | ref | seed |
| CFY-07 | Multi-select combo | P10 | widget | S | ref | seed |
| CFY-08 | Async options provider for combos | P1 P10 | widget | M | ref | sketched |
| CFY-09 | Viewer as a UI-only extension (A/B, probe, gallery) | P1 | ext | M | adapt | seed |
| CFY-10 | Timeline / keyed-segment widget | P1 P3 | widget | L | adapt | seed |
| CFY-11 | Capture and upload widget family | P1 | widget | M | ref | seed |
| CFY-12 | Widget value as an asset reference | P1 P10 | core | M | adapt | sketched |
| CFY-13 | Modal editor contract with host-owned mutation | P1 P10 | core | M | ref | sketched |
| CFY-14 | Per-widget blob store with GC and scoped undo | P1 | core | M | adapt | seed |
| CFY-15 | 3D viewport widget with model adapters | P1 P3 | widget | L | adapt | seed |
| CFY-16 | Keypoint-graph widget | P1 P4 | widget | M | adapt | seed |
| CFY-17 | Code widget tied to `allow_scripts` | P10 | widget | M | adapt | seed |
| CFY-18 | Sanitized markdown service and note node | P9 P10 | ext | S | adapt | seed |
| CFY-19 | Annotation layer and guided tours | P9 | ext | M | ref | seed |
| CFY-20 | Completion provider hook on text widgets | P7 P10 | core | M | adapt | seed |
| CFY-21 | XY pad; precision-typed number output | P4 P10 | widget | S | ref | seed |
| CFY-22 | Human-in-the-loop await (runner pauses, editor answers) | P1 P8 | proto | M | adapt | sketched |
| CFY-23 | Host file and folder picker | P10 | ext | S | adapt | seed |
| CFY-24 | Output history and gallery panel | P1 | ext | M | adapt | seed |
| CFY-25 | Display-only widgets that serialize nothing | P6 P10 | widget | S | ref | seed |
| CFY-26 | Embedded app (iframe or DOM) as editor widget | P4 P10 | widget | M | none | seed |
| CFY-27 | Runner public API v2 | P1 P8 | proto | L | adapt | sketched |
| CFY-28 | Content-addressed assets | P1 | proto | M | — | seed |
| CFY-29 | Two serializations: editor document and execution plan | P8 P10 | core | M | — | sketched |
| CFY-30 | Graph provenance embedded in output files | P1 | io | M | — | seed |
| CFY-31 | Namespaced runner → editor custom events | P8 P10 | proto | S | — | seed |
| CFY-32 | `/features` handshake and `/userdata` store | P8 | proto | S | — | seed |
| CFY-33 | Node definitions as a cross-host contract | P10 | proto | M | ref | seed |
| CFY-34 | Graph ↔ code round trip | P7 P9 | io | L | adapt | seed |
| CFY-35 | Exporter registry `exportAs(format)` | P10 | io | S | adapt | sketched |
| CFY-36 | Runner output sinks and asset/model manifest | P1 P8 | runtime | M | adapt | seed |
| CFY-37 | App manifest node: graph → form-based app | P1 P8 P9 | app | L | adapt | sketched |
| CFY-38 | Host-application plugins driving a runner | P1 | app | L | ref | seed |
| CFY-39 | Streaming frame-processor mode | P1 P4 | runtime | L | adapt | seed |
| CFY-40 | Distributed regions dispatched to worker runners | P1 P8 | runtime | XL | adapt | seed |
| CFY-41 | Editor commands and runner as MCP tools | P7 | proto | M | adapt | sketched |
| CFY-42 | Agent edit policy (human document wins) | P7 P10 | core | M | ref | seed |
| CFY-43 | Template pack format | P9 P10 | io | S | adapt | sketched |
| CFY-44 | Graph-declared asset dependencies | P1 | core | M | adapt | seed |
| CFY-45 | Theme token set with fallbacks | P10 | core | M | ref | sketched |
| CFY-46 | Palettes as pack assets | P10 | ext | S | adapt | seed |
| CFY-47 | Panel contributions, toasts with ids, contribution provenance | P10 | core | M | ref | sketched |
| CFY-48 | Key-binding conflict and prefix validation | P10 | core | S | ref | sketched |
| CFY-49 | Stable ids on menu items | P10 | core | S | ref | sketched |
| CFY-50 | Owned UI layers | P10 | core | S | ref | seed |
| CFY-51 | Resizable widget rows; unknown-widget fallback | P10 | core | M | ref | seed |
| CFY-52 | Late extension loading when idle | P10 | core | S | ref | seed |
| CFY-53 | i18n hook for names, menus and search | P10 | core | M | none | seed |
| CFY-54 | Gestures: shake to detach, swap in place, fill connections | P10 | ext | M | ref | seed |
| CFY-55 | Pack manifest extras: editor range, platform tags | P10 | core | S | — | seed |

## WebGLStudio, LiteScene and litegl (`WGS`)

[landscape/webglstudio-litescene.md](landscape/webglstudio-litescene.md)

| ID | Idea | Purpose | Kind | Effort | Reuse | Maturity |
|---|---|---|---|---|---|---|
| WGS-01 | Locator property node (get/set any scene property by path) | P3 | node | S | adapt | sketched |
| WGS-02 | Graph component with `on_event` modes | P3 | ext | M | adapt | sketched |
| WGS-03 | Shared graph templates instanced per object | P3 P10 | core | M | adapt | sketched |
| WGS-04 | Drag a scene object or property onto the canvas | P3 P10 | ext | S | adapt | seed |
| WGS-05 | Object actions and events as slots | P3 | core | S | adapt | seed |
| WGS-06 | Graph material: uniforms and properties derived from the graph | P2 | ext | M | adapt | sketched |
| WGS-07 | Revive shader lighting outputs | P2 | node | M | adapt | seed |
| WGS-08 | FX graph nodes (SSAO, motion blur, upscale, volumetric) | P2 | node | M | adapt | seed |
| WGS-09 | Timeline and animation-track panel | P3 P4 | ext | L | adapt | seed |
| WGS-10 | litegl upstream check (pin, update or replace) | P2 | runtime | S | adapt | seed |

## nunuStudio (`NUN`)

[landscape/nunustudio.md](landscape/nunustudio.md)

| ID | Idea | Purpose | Kind | Effort | Reuse | Maturity |
|---|---|---|---|---|---|---|
| NUN-01 | `LiteGraphScript` object for nunuStudio | P3 | app | M | adapt | sketched |
| NUN-02 | NodeEditor tab hosting `LGraphCanvas` | P3 P10 | app | M | adapt | sketched |
| NUN-03 | Graph → `ShaderMaterial` material editor | P2 | io | L | adapt | seed |
| NUN-04 | three.js version adapter (instance from the host) | P3 | core | M | — | seed |
| NUN-05 | Generic host scene contract | P3 | core | M | — | sketched |
| NUN-06 | Upstream offer to fill nunu's `NodeScript` stub | P3 | app | S | adapt | seed |

## 3D libraries and standards (`3D`)

[landscape/3d-libraries.md](landscape/3d-libraries.md)

| ID | Idea | Purpose | Kind | Effort | Reuse | Maturity |
|---|---|---|---|---|---|---|
| 3D-01 | KHR_interactivity import ([card](cards/3D-01-gltf-khr-interactivity.md)) | P3 | io | L | adapt | investigated |
| 3D-02 | KHR_interactivity export with validation | P3 | io | L | adapt | sketched |
| 3D-03 | KHR conformance runner | P3 | runtime | M | adapt | sketched |
| 3D-04 | glTF JSON-pointer nodes | P3 | node | M | — | sketched |
| 3D-05 | litegraph → TSL compiler | P2 | io | XL | adapt | sketched |
| 3D-06 | TSL uniform widgets | P2 | widget | S | adapt | seed |
| 3D-07 | Render-pipeline (frame graph) family | P2 | node | L | adapt | seed |
| 3D-08 | Babylon NME JSON importer | P2 | io | L | adapt | seed |
| 3D-09 | Procedural mesh family | P2 P3 | node | M | adapt | seed |
| 3D-10 | Offscreen preview in node bodies | P2 P10 | widget | L | — | sketched |
| 3D-11 | WebGPU texture preview widget | P2 | widget | M | adapt | seed |
| 3D-12 | three.js upgrade and `three/webgpu` manifest entry | P2 P3 | runtime | S | adapt | sketched |
| 3D-13 | Scene-inspector nodes | P3 | node | S | adapt | seed |
| 3D-14 | three.js editor graph-script bridge | P3 | io | M | adapt | seed |
| 3D-15 | A-Frame adapter | P3 | app | M | adapt | seed |
| 3D-16 | React-three-fiber adapter | P3 | app | M | adapt | seed |
| 3D-17 | model-viewer widget node | P3 P9 | widget | S | adapt | seed |
| 3D-18 | Trigger-port conventions and op documentation schema | P10 | core | S | adapt | seed |
| 3D-19 | regl or twgl backend replacing litegl | P2 | runtime | L | adapt | seed |
| 3D-20 | Per-stage shader subgraphs and an expression node | P2 | node | M | adapt | seed |
| 3D-21 | PlayCanvas script-attribute bridge | P3 | app | M | adapt | seed |
| 3D-22 | Physics bound to scene objects | P3 | node | M | adapt | seed |

## Other JS libraries (`JS`)

[landscape/js-libraries.md](landscape/js-libraries.md)

| ID | Idea | Purpose | Kind | Effort | Reuse | Maturity |
|---|---|---|---|---|---|---|
| JS-01 | MCP tools as nodes | P7 | node | L | adapt | sketched |
| JS-02 | Graph as MCP server | P7 P8 | runtime | M | adapt | sketched |
| JS-03 | LLM chat and agent family | P7 | node | M | adapt | sketched |
| JS-04 | Web Audio graph mode (→ FLW-12) | P4 | runtime | L | — | seed |
| JS-05 | Tone.js family | P4 | node | M | adapt | seed |
| JS-06 | Faust DSP node | P4 | node | M | ref | seed |
| JS-07 | Elementary compile | P4 | io | L | adapt | seed |
| JS-08 | MQTT, Web Serial and MIDI I/O | P5 | node | M | adapt | seed |
| JS-09 | Thin Firmata node | P5 | node | M | adapt | seed |
| JS-10 | Chart widgets (uPlot) | P6 | widget | M | adapt | seed |
| JS-11 | Plot-spec node (Vega-Lite, Observable Plot) | P6 | node | M | adapt | seed |
| JS-12 | Dataframe family (Arquero) | P6 | node | M | adapt | seed |
| JS-13 | DuckDB SQL node | P6 | node | M | adapt | seed |
| JS-14 | CodeMirror 6 code widget | P10 | widget | M | adapt | sketched |
| JS-15 | Monaco side panel | P10 | ext | M | adapt | seed |
| JS-16 | Multiplayer graphs with Yjs | P10 | ext | XL | adapt | seed |
| JS-17 | Branchable graph history with Automerge | P10 | ext | L | adapt | seed |
| JS-18 | Force layout command (d3-force) | P10 | ext | S | adapt | seed |
| JS-19 | Schema → node definitions (zod, JSON Schema, Ajv) | P10 | core | M | adapt | sketched |
| JS-20 | Statechart subgraph (XState) | P3 P8 | node | L | adapt | seed |
| JS-21 | Observable slot type (RxJS) | P10 | core | L | adapt | seed |
| JS-22 | Extism plugin nodes | P10 | runtime | L | adapt | seed |
| JS-23 | Pyodide script node | P6 P9 | node | L | adapt | seed |
| JS-24 | transformers.js pipeline nodes | P1 P7 | node | L | adapt | seed |
| JS-25 | Generic ONNX inference node | P1 | node | M | adapt | seed |
| JS-26 | MediaPipe landmark nodes | P4 P9 | node | M | adapt | seed |
| JS-27 | OpenCV.js filter family | P6 | node | L | adapt | seed |
| JS-28 | Video frames (WebCodecs, ffmpeg) | P1 P6 | node | L | ref | seed |
| JS-29 | Map widget and geo nodes | P6 | widget | M | adapt | seed |
| JS-30 | Physics world-step node | P3 | node | M | adapt | seed |
| JS-31 | Pixi canvas renderer | P10 | core | XL | adapt | parked |
| JS-32 | Image annotation widget (Konva, fabric) | P1 P6 | widget | M | adapt | seed |
| JS-33 | TensorFlow.js model nodes | P1 | node | M | adapt | seed |
| JS-34 | Lazy library loading UX (size, license, progress) | P10 | ext | S | — | sketched |

## Bun process designer and runner (`BUN`)

[landscape/bun-process-runner.md](landscape/bun-process-runner.md)

| ID | Idea | Purpose | Kind | Effort | Reuse | Maturity |
|---|---|---|---|---|---|---|
| BUN-01 | Process runner on Bun ([card](cards/BUN-01-process-runner-on-bun.md)) | P8 | runtime | XL | — | investigated |
| BUN-02 | Process execution mode (token along event links) | P8 | core | L | — | sketched |
| BUN-03 | Durable step journal with resume | P8 | runtime | L | — | sketched |
| BUN-04 | Retry, backoff, timeout and idempotency-key properties | P8 | node | M | ref | sketched |
| BUN-05 | Cron and persisted timer triggers | P8 P5 | node | S | — | sketched |
| BUN-06 | Webhook trigger and HTTP response node | P8 | node | M | ref | sketched |
| BUN-07 | Approval / wait-for-token step | P8 | node | M | ref | sketched |
| BUN-08 | Executions panel | P8 | ext | L | ref | sketched |
| BUN-09 | Live run overlay | P8 P10 | ext | M | adapt | sketched |
| BUN-10 | Context store (run, graph, global) | P8 | runtime | M | adapt | sketched |
| BUN-11 | Credential vault | P8 P7 | runtime | M | ref | sketched |
| BUN-12 | Capability grants replacing the denylist | P8 P10 | core | M | — | sketched |
| BUN-13 | Versioned sub-process call | P8 | node | M | — | seed |
| BUN-14 | Gateways, error boundary and compensation | P8 | node | M | ref | sketched |
| BUN-15 | Single-binary runner (`bun build --compile`): runner and worker entry points, embedded bundle and pages, a data root ([card](cards/BUN-15-single-executables.md), [Bun track](../plans/2026-12-19-bun-track.md#single-executables-bun-build---compile) phase 4) | P8 | app | M | — | investigated |
| BUN-16 | Runtime adapter interface (Node and Bun) | P8 P10 | runtime | M | — | sketched |
| BUN-17 | `sql/*` family on `Bun.SQL` | P6 P8 | node | M | — | seed |
| BUN-18 | Redis and S3 nodes | P8 | node | S | — | seed |
| BUN-19 | PTY terminal widget | P8 | widget | M | — | seed |
| BUN-20 | Browser automation nodes | P8 | node | M | — | seed |
| BUN-21 | Export to Actions-style YAML or an OS schedule | P8 | io | M | — | seed |
| BUN-22 | BPMN XML import and export | P8 | io | XL | ref | seed |
| BUN-23 | Portable app roots: `LG_HOME`, else beside a compiled binary, else the repository; run-directly guards that accept `/$bunfs` entries ([Bun track](../plans/2026-12-19-bun-track.md) phase 2) | P10 P8 | runtime | S | — | sketched |
| BUN-24 | Release executables: per-target `bun build --compile` in local CI `--compile`, SHA-256 sums, size limit, license notices ([card](cards/BUN-15-single-executables.md), phase 5) | P8 P10 | app | M | — | sketched |
| BUN-25 | Gate suites on `bun test` when Bun runs the gate, `node --test` under npm, same counts; measured slower as a whole (22.9 s vs 13 s, [Bun track](../plans/2026-12-19-bun-track.md) phase 6) | P10 | runtime | S | — | parked |
| BUN-26 | `Bun.serve` path for the editor server on Bun (static files, WebSocket), Express on Node; `bun --hot` for page code (phase 7) | P10 | app | M | — | seed |
| BUN-27 | `bun:sqlite` workflow store for the runner (saved runs, history) with a JSON-file fallback on Node | P8 | runtime | M | — | seed |
| BUN-28 | Ahead-of-time executables with `bun compile` (Bun 1.5): 26 ms start and 85 MB, but slower steps than the JIT build; host platform only ([plan](../plans/2026-12-23-native-compilation.md) B2) | P8 P10 | app | S | — | investigated |

## Execution flows (`FLW`)

From the [execution flows](landscape/execution-flows.md) area and the [event flows audit](../audits/2026-11-22-event-flows-audit.md). Unreal Engine is the main donor; most donors are design reference only.

| ID | Idea | Purpose | Kind | Effort | Reuse | Maturity | Absorbs / links |
|---|---|---|---|---|---|---|---|
| FLW-01 | Call scopes: one hierarchical scope id (call → Sequence branch → loop iteration → function call) for the memo and the legacy dedupe ([card](cards/FLW-01-call-scopes-and-pure-semantics.md)) | P3 P2 P10 | core | M | ref | promoted | Audit findings 1, 3, 4; [research](../memories/research/2026-11-22-call-scopes-and-pure-nodes.md); [plan](../plans/2026-11-25-call-scopes.md) |
| FLW-02 | Volatile pure: `pure: "volatile"` runs once per scope, shared by its consumers; rand, time and state readers can be ON_REQUEST | P3 P2 | core | S | ref | promoted | FLW-01 card; Houdini time dependency; [plan](../plans/2026-11-25-call-scopes.md) |
| FLW-03 | `refresh` action input on ON_REQUEST nodes: invalidate and re-run explicitly | P3 P10 | core | S | — | promoted | FLW-01 card; [plan](../plans/2026-11-25-call-scopes.md) |
| FLW-04 | Property and widget version in the memo key | P10 | core | S | — | promoted | Audit finding 2; FLW-01 card; [plan](../plans/2026-11-25-call-scopes.md) |
| FLW-05 | Lifecycle event nodes: `on_start`, `on_tick(dt, time)`, `on_stop`, `on_pause`/`on_resume` (KHR names as aliases) ([card](cards/FLW-05-lifecycle-and-custom-events.md)) | P3 P4 P9 | node | S | ref | sketched | Audit finding 6; 3D-01 |
| FLW-06 | Custom events and dispatchers: `custom_event`, `call_event`, `dispatcher` (bind, unbind, unbind all, call), `bind_event`, an "Assign" helper | P3 P9 | node | M | ref | sketched | Audit finding 7; FLW-05 card; 3D-01 |
| FLW-07 | Exec pins per document (`onTrigger`/`onExecuted`), set by the profile instead of a global flag | P3 P9 | core | S | — | promoted | Audit finding 8; FLW-08 |
| FLW-08 | Graph profiles: model + mode defaults + UI + packs + palette per document (mixed, blueprint, dataflow, realtime, stepped, reactive) ([card](cards/FLW-08-graph-profiles.md)) | P10 P2 P3 P4 P9 | core | M | ref | sketched | X-12 (per document); decision 0002 |
| FLW-09 | Hot and cold data inputs, plus a Trigger node for ordered fan-out | P4 P9 | core | M | adapt | seed | Pd (BSD-3) |
| FLW-10 | Latent nodes: a resumable line (`setDelay`/`cancelDelay`, async actions with success and fail outputs) | P3 P8 | core | M | ref | seed | `events/delay`; KHR `flow/setDelay` |
| FLW-11 | State-machine and behaviour-tree runners over the same node model | P3 P7 | runtime | L | ref | seed | USE-13; UE AnimGraph SM, Behavior Trees, Unity State Graph |
| FLW-12 | Signal and control rates: a slot rate for audio and video streams, apart from control events | P4 P2 | core | L | ref | seed | JS-04; Pd `~`; Web Audio |
| FLW-13 | Cook on demand: dirty propagation, cook only what an observed output needs, "needs cook" and "time dependent" badges | P2 P6 | core | L | ref | seed | Houdini, TouchDesigner; extends the Wave 6 memo |
| FLW-14 | Loop pitfall lint: warn when a volatile source feeds a loop's count or collection | P9 | core | S | ref | promoted | UE ForEach pitfall; FLW-01 card; [plan](../plans/2026-11-25-call-scopes.md) |
| FLW-15 | Functions vs macros: `graph/function` (one exec in, no latent nodes) against an inlined macro subgraph (several exec pins, latent allowed) | P3 P9 | core | M | ref | seed | Wave 3 subgraphs |
| FLW-16 | Flow debugger: exec breakpoints, step, pin watches, animated exec wires, cook counts and times ([card](cards/FLW-16-flow-debugger.md)) | P10 P9 | ext | L | ref | part done ([record](../executions/2027-01-02-flow-debugger.md)) | USE-34, USE-42; [research](../memories/research/2026-11-23-flow-debugger.md) |
| FLW-17 | Signature cache with a per-node fingerprint hook (NaN = always rerun) | P1 P6 | core | M | ref | seed | CFY-29; ComfyUI design, re-implemented |
| FLW-18 | Lazy inputs: a node asks for an input only when it needs it | P1 P6 | core | M | ref | seed | ComfyUI, Blender lazy functions |
| FLW-19 | Zones: paired frame nodes for loops, caches and per-frame state | P2 P3 | ext | L | ref | seed | Blender zones, vvvv regions |
| FLW-20 | Completion and error side channel: Catch and Complete event nodes | P8 P5 | node | S | adapt | seed | Node-RED (Apache-2.0); `node-error` |
| FLW-21 | Scheduled parameter automation: value + time ramps | P4 P2 | node | M | — | seed | Web Audio AudioParam |
| FLW-22 | Examples library: a manifest with flow categories and profiles, a Demo menu built from it, a test that runs every example ([card](cards/FLW-22-node-reference-and-examples.md)) | P9 P10 | app | M | — | promoted | Audit finding 11; CFY-43; [plan](../plans/2026-11-22-flows-reference-examples.md) |
| FLW-23 | Node reference per library, generated from `describeNodeType`, with pack descriptions and usage | P9 P10 | app | S | — | promoted | USE-06; audit finding 12; [plan](../plans/2026-11-22-flows-reference-examples.md) |
| FLW-24 | Profile-aware palette and new-graph templates | P10 P9 | ext | S | — | seed | `src/palette.js`; pack `templates[]` |
| FLW-25 | Node pin as mode and state indicator, with a quick menu (mode, bypass, mute, rename, run, info) | P10 P9 | ext | S | ref | promoted | Plan 2026-11-23 node pin track C; ComfyUI bypass and mute |
| FLW-26 | Graph status chip: the execution model and run state on the canvas, click to switch | P10 P9 | ext | S | — | promoted | Plan 2026-11-23 node pin track C; FLW-08 profiles could show here |
| FLW-27 | Native BYPASS mode (pass-through), as ComfyUI's mode 4 | P1 P10 | core | S | ref | promoted | Decision 0004 |
| FLW-28 | Guided example workflows: one example guide per editor feature, extension and node pack, opened from the feature (menu, panel, pack info) and walking the user through it step by step (dynamic: highlight, wait for the action, go on) | P9 P10 | app | M | — | seed | User request 2026-11-23 (examples audit); FLW-22; HMD-02 and HMD-06 (explained examples, workflow generator); pack `templates[]`; copypaste and autoconnect are feature examples today |

## Repository tooling (`DEV`)

From the [2025 improvements ledger](../audits/2026-11-19-improvements-ledger.md): tooling gaps that are not product features.

| ID | Idea | Purpose | Kind | Effort | Reuse | Maturity |
|---|---|---|---|---|---|---|
| DEV-01 | Coverage report in the gate, with a floor threshold | P10 | runtime | S | — | seed |
| DEV-02 | Large-graph benchmarks (`runStep` and draw at 1k and 10k nodes) with a regression budget, plus a performance guide: [suite](../../tools/bench/README.md), [proposals](../plans/2026-12-30-performance-next.md) | P10 | runtime | M | — | promoted |
| DEV-03 | Canvas visual-regression snapshots of `editor_build.html` fixtures | P10 | runtime | M | — | seed |
| DEV-04 | Source maps for `build/` bundles | P10 | runtime | S | — | seed |
| DEV-05 | Release workflow: version alignment checklist, tag-triggered publish after `npm run check` | P10 | app | S | — | seed |
| DEV-06 | Node and extension scaffolder (template, test stub, declaration entry) | P10 P9 | app | S | — | seed |
| DEV-07 | Generated hook/event reference and compatibility diagnostics ([Wave 7f](../plans/roadmap.md#wave-7-event-integration-done)) | P10 | app | S | — | promoted |
| DEV-08 | One tester controller for progress, cancellation and cleanup ([follow-ups](landscape/remaining-platform-gaps.md)) | P10 | app | M | — | sketched |

## Launcher and command line (`LCH`)

[landscape/launcher-cli.md](landscape/launcher-cli.md). From the user's findings of 2026-11-23.

| ID | Idea | Purpose | Kind | Effort | Reuse | Maturity |
|---|---|---|---|---|---|---|
| LCH-01 | Cross-OS launcher: `lg.sh` / `lg.bat` → one JS helper on Bun or Node; start, stop, restart, status, info, open, logs and a menu ([card](cards/LCH-01-cross-os-launcher.md)) | P10 P9 | app | M | — | promoted |
| LCH-02 | Process state: pid and port records, HTTP health checks, a log per app, in a git-ignored state folder | P10 | app | S | — | promoted |
| LCH-03 | Bun as an optional runtime for the apps (`--runtime`, `LG_RUNTIME`); npm scripts stay on Node | P10 P8 | runtime | S | — | promoted |
| LCH-04 | `lg setup` / `lg doctor`: Bun, Node against `.nvmrc`, npm, Python, git, dependencies against the lock, local build, Firefox; guided fixes, `--check`, `--json`, `--yes`, `--install-bun` ([Bun track](../plans/2026-12-19-bun-track.md) phase 1); free ports and runner opt-ins still open | P10 P9 | app | S | — | promoted |
| LCH-05 | `lg logs <app>` (follow mode later) | P10 | app | S | — | promoted |
| LCH-06 | The launcher as a single executable (`bun build --compile`); prototype: 161 MB, needs BUN-23 first ([card](cards/BUN-15-single-executables.md), phase 3) | P10 | app | S | — | investigated |
| LCH-07 | Launcher profiles: apps, ports and runner opt-ins per named profile | P10 P8 | app | S | — | seed |
| LCH-08 | Shell completions (bash, zsh, fish, PowerShell) | P10 | app | S | — | seed |
| LCH-09 | Watch mode in the launcher (`node --watch` / `bun --watch`) replacing nodemon; `editor:bun:watch` and `graphrunner:bun:watch` scripts exist ([Bun track](../plans/2026-12-19-bun-track.md)) | P10 | app | S | — | sketched |
| LCH-10 | First-run hints: the menu and `lg start` point to `lg setup` when dependencies or Bun are missing ([Bun track](../plans/2026-12-19-bun-track.md) phase 1) | P10 P9 | app | S | — | promoted |
| LCH-11 | `lg setup --fix-node`: install and select the `.nvmrc` Node through nvm or fnm, after a yes | P10 P9 | app | S | — | seed |
| LCH-12 | Bun install cache for local CI clones, `npm ci` staying the reference install | P10 | app | S | — | seed |

## Groups, notes and reroutes (`GRP`)

[landscape/groups-annotations.md](landscape/groups-annotations.md). From the user's findings of 2026-11-23; candidates C-1 and C-2 of the [launcher plan](../plans/2026-11-23-launcher-and-bun.md#candidates-for-later-plans-not-in-this-plan).

| ID | Idea | Purpose | Kind | Effort | Reuse | Maturity |
|---|---|---|---|---|---|---|
| GRP-01 | Title-only group drag; a press in the body selects or pans (a setting) | P10 | core | S | ref | seed |
| GRP-02 | Nested groups: containment tree, moving a group moves its child groups, depth drawing order | P10 | core | M | ref | seed |
| GRP-03 | Group modes: bypass, mute or disable the contained nodes from the header (BYPASS is native since decision 0004) | P10 | core | S | ref | seed |
| GRP-04 | Group styling: palette colour, title font and size, alignment, kind (frame, note, region) | P10 | core | S | — | seed |
| GRP-05 | Groups as comments: multiline text or sanitized markdown body, a mode that captures no nodes | P10 P9 | ext | S | — | seed |
| GRP-06 | Better drag and resize: handles on every edge and corner, snapping, fit to nodes, locked groups | P10 | core | M | ref | seed |
| GRP-07 | Reroute audit: ComfyUI 0.4 and 1.0 round trips, legacy `Reroute` nodes, reroutes in subgraphs, tests | P10 | core | S | adapt | promoted: [plan](../plans/2026-12-19-reroutes-and-wire-editing.md), R0–R9 done; [extension split](../plans/2026-12-19-reroutes-extension-and-settings-files.md) |
| GRP-08 | Group actions: collapse, select contents, convert to subgraph, align contents | P10 | ext | M | ref | seed |
| GRP-09 | Arrange, align and find space while preserving groups and locks | P10 | ext | M | ref | promoted · [A1–A3, B1–B3](../plans/2027-01-01-layout-organization.md) |
| GRP-10 | Spatial or persistent membership per group, conversion previews and recursive layout | P10 | core | L | ref | [A4 implemented](../executions/2027-01-02-group-membership.md) · [B1 follow-up](../plans/2027-01-01-layout-organization.md#later-cards-and-dependencies) |
| GRP-11 | Suggest branch frames, then review optional restructuring and navigate the hierarchy | P10 | ext | L | ref | promoted · [C1, later C2–C3](../plans/2027-01-01-layout-organization.md) |

## Human feedback: examples, nodes and authoring (`HMD`)

[landscape/human-feedback-usability.md](landscape/human-feedback-usability.md). Direct human feedback of 2026-11-23; sketches for consideration, not accepted work.

| ID | Idea | Purpose | Kind | Effort | Reuse | Maturity |
|---|---|---|---|---|---|---|
| HMD-01 | Broader example coverage across features, settings, common nodes, packs and execution models ([card](cards/HMD-01-example-coverage.md)); bounded first pass ([plan](../plans/2026-11-23-hmd-usability-first-pass.md)) | P9 P10 | app | M | — | promoted |
| HMD-02 | Examples that explain features, settings and nodes through concise interactive presentation ([card](cards/HMD-02-explained-examples.md)); bounded first pass ([plan](../plans/2026-11-23-hmd-usability-first-pass.md)) | P9 P10 | app | M | — | promoted |
| HMD-03 | Everyday base-node upgrade, starting with boolean/toggle usability and consistent defaults ([card](cards/HMD-03-everyday-base-nodes.md)); bounded first pass ([plan](../plans/2026-11-23-hmd-usability-first-pass.md)) | P9 P10 | node | M | — | promoted |
| HMD-04 | Adaptive watch displays for simple and structured values, type awareness and explicit validation ([card](cards/HMD-04-adaptive-watch.md)); bounded first pass ([plan](../plans/2026-11-23-hmd-usability-first-pass.md)) | P6 P9 P10 | node | L | — | promoted |
| HMD-05 | Optional slot `label_icon`, icon+text or compact icon-only labels, name/type disclosure ([card](cards/HMD-05-slot-label-icons.md)); bounded first pass ([plan](../plans/2026-11-23-hmd-usability-first-pass.md)) | P9 P10 | core | M | — | promoted |
| HMD-06 | Editor/runner auto workflow generator: add all nodes from sections/packs, propose organization/descriptions/metadata, seed and refresh starter workflows ([card](cards/HMD-06-workflow-builder-runner.md)); bounded first pass ([plan](../plans/2026-11-23-hmd-usability-first-pass.md)) | P9 P10 | app | L | — | promoted |
| HMD-07 | Shared native, SVG and emoji icon contract for nodes, slots and app surfaces ([card](cards/HMD-07-shared-icons.md)); bounded first pass ([plan](../plans/2026-11-23-hmd-usability-first-pass.md)) | P9 P10 | core | M | — | promoted |
| HMD-08 | Fit examples with guides clear of controls and readable narrow-canvas zoom ([verification](../executions/2026-12-02-example-workability.md)) | P9 P10 | app | S | — | promoted |
| HMD-09 | Tooltip profiles: per-kind triggers (hover, title hover, selected, selected + title hover), short or full content, a **?** help hotspot, shared styles for node, widget, socket and link tooltips, optional interactive card ([plan](../plans/2026-12-18-editor-feedback-tooltips-links-search.md)) | P9 P10 | core | L | — | promoted |
| HMD-10 | Link drop choices: always offer a new node and insertion into the link under the pointer, highlight the target while hovering; Shift-click reconnect asks move, keep both or cancel ([plan](../plans/2026-12-18-editor-feedback-tooltips-links-search.md)) | P9 P10 | core | M | — | promoted |
| HMD-11 | Group title overlay drawn over member nodes between configurable zoom levels ([plan](../plans/2026-12-18-editor-feedback-tooltips-links-search.md)) | P9 P10 | core | S | — | promoted |
| HMD-12 | Per-node Live mode visibility, saved in `flags`, with class defaults for display nodes, toggleable while live ([plan](../plans/2026-12-18-editor-feedback-tooltips-links-search.md)) | P9 P10 | core | M | — | promoted |
| HMD-13 | Symbol-aware node search: whole operator tokens, an operator vocabulary from OP values, presets and optional outputs, word aliases ([plan](../plans/2026-12-18-editor-feedback-tooltips-links-search.md)) | P9 P10 | core | M | — | promoted |
| HMD-14 | Socket values that were never computed keep the socket label; hover cards avoid the hovered element and open menus ([plan](../plans/2026-12-18-editor-feedback-tooltips-links-search.md)) | P9 P10 | core | S | — | promoted |
| HMD-15 | Node families and class hierarchy: operator tables, search variants, documented base classes; greater/less discoverable ([card](cards/HMD-15-node-class-hierarchy.md), [plan](../plans/2026-12-18-node-class-hierarchy.md)) | P9 P10 | core | L | — | sketched |
| HMD-16 | Editor feedback 2026-12-19: wheel-scrolled menus that fit small screens, custom outputs and output widgets off by default (event outputs fire from a button), a Color widget node, the current link menu on right click, Jump ranking for large graphs ([record](../executions/2026-12-19-editor-menus-custom-outputs.md)) | P9 P10 | core | M | — | done |
| HMD-17 | Editor feedback 2026-12-24: closer slot click areas, exact names first in search, menu keys skip separators, removing exposed inputs and widgets, a smallest node size, Details and tooltips after a removal, a draft bar that leaves ([record](../executions/2026-12-24-editor-feedback.md)) | P9 P10 | core | M | — | done |
| HMD-18 | Variables that are easy to switch, rename and find, the missing everyday nodes, better collapsed nodes, controls in Live mode ([plan](../plans/2026-12-24-everyday-nodes-and-live-mode.md), [record](../executions/2026-12-24-everyday-nodes-and-live-mode.md)) | P9 P10 | core | L | — | done |
| HMD-19 | Editor feedback 2026-12-24 (second batch): property choices of every shape (the Properties menu crashed on functions), Alt + drag clone as a setting, slot colours by declared or resolved type, a larger slot name in hover cards without a placeholder ([record](../executions/2026-12-24-editor-feedback-2.md)) | P9 P10 | core | S | — | done |
| HMD-20 | Copy values and data out of a graph in view-only and Live mode: text, numbers, paths, images, file contents and whole data packs, to the clipboard or a file ([card](cards/HMD-20-copy-values-out.md)) | P9 P10 | core | M | — | seed |
