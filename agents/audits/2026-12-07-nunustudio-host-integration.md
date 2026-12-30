# nunuStudio as a LiteGraph host

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev` @ `2405b437`; nunuStudio `nunu_litegraph` @ `81752030`

A Claude Code session reviewed how nunuStudio hosts LiteGraph, to decide what moves into LiteGraph core and what stays in the host. It only read code: nunuStudio's script graphs, behavior layer, Shader Graph materials and editor tabs against `src/` on `LG/dev`. Nothing was run.

- The plan that follows from this audit is the [host runtime contract](../plans/2026-12-07-host-runtime-contract.md).
- The nunuStudio side of the review, with the fixes that need no LiteGraph change, is in nunuStudio's [`source/lib/litegraph/INTEGRATION-AUDIT.md`](https://github.com/atlasan/nunuStudio_LiteGraph/blob/nunu_litegraph/source/lib/litegraph/INTEGRATION-AUDIT.md). In a sibling checkout it is at `../nunuStudio_LiteGraph/source/lib/litegraph/INTEGRATION-AUDIT.md`.
- nunuStudio paths below are prefixed `nunu:`.

## Context

nunuStudio vendors `build/litegraph.mini.js` for both its editor and its exported runtime. Milestone 4 of the [legacy projects and editor integration plan](../plans/2026-11-27-legacy-projects-and-editor-integration.md) is done, and more was built on it:

- per-object script graphs on the engine frame loop;
- fixed-step tick phases (`ready`, `beforePhysics`, `afterPhysics`, `frame`, `late`);
- shared behavior definitions with parameters, overrides, scoped variables, typed events, interfaces, state machines and tweens;
- templates, input actions and contexts, save slots;
- Graph Debug, with trace, breakpoints and value apply;
- Shader Graph materials.

Several sources confirm it runs end to end:

- the 14 starter projects;
- the 33-row Graph Proving Ground;
- about 40 LiteGraph and about 68 shader Playwright tests.

The host uses LiteGraph's document APIs well: `validateGraphData`, `configureValidated`, `transact`, typed `events`, `getMissingNodes`, `getExecutionBlockReason`, `start(0, {manual: true})`, `onHook`, `menus.register`, subgraph definitions.

It uses none of the extension seams: `registerExtension`, `packs`, `declareCapabilities`, `static def`, `registerSearchProvider`, `linkStyles`, `registerValueType`, `registerPanelSection`.

Everything a game runtime needs, it builds itself, often through private members or process-wide patches.

## Findings

| # | Severity | Finding | Evidence (`path:line`) | Since |
|---|---|---|---|---|
| 1 | high | No host clock. To step a graph on engine time, the host swaps the process-wide `LiteGraph.getTime` around `runStep` and writes `starttime`, `globaltime`, `elapsed_time` and `fixedtime_lapse` itself, recursing into subgraphs (it re-implements `_shareTiming`). The swap is not re-entrant. Callbacks outside the swap (phases, event boundaries, scheduled tasks) see wall-clock time **[I]**. `runStep` computes `elapsed_time` in `finally`, so `dt` lags one step. | `src/lgraph.js:646-712`, `src/litegraph.js:2007`; `nunu:source/core/objects/script/LiteGraphScript.js:152-171, 374-390` | open |
| 2 | high | No phases. The host walks `graph._nodes` and calls a duck-typed `onBehaviorPhase(phase, delta)`. The subgraph descent rules differ per hook: phases skip `graph/function`, `sampleRuntimeState` does not. Fixed-step catch-up (60 Hz, at most 5 steps) lives in the host scene. | `nunu:LiteGraphScript.js:304-330, 368`; `nunu:source/core/objects/Scene.js:247-318` | open |
| 3 | high | A node error stops the whole graph (`node-error`, then stop). The host has to reproduce cleanup on two paths, and its phase path skips part of it (spawn and material release). | `src/lgraph.js:695-700`; `nunu:LiteGraphScript.js:212-221` vs `:318-324` | open |
| 4 | medium | `ExecutionEngine` keeps `_version`, `_scope` and `_depth` as statics. Every object graph in the process shares one event-depth budget and scope stack **[I]**: inferred from code, not reproduced. | `src/execution.js:46-52, 185-205` | open |
| 5 | medium | No per-graph host context. The host keeps a `WeakMap` from graph to script and resolves through `node.graph.rootGraph`. It reads `graph.ancestorsCall` to avoid sampling input twice. | `nunu:source/core/objects/script/LiteGraphContext.js:2-31, 8` | open |
| 6 | medium | Closed definition metadata. `describeNodeType` drops host fields, so the host keeps a parallel catalog (`accepts`, `effect`, `phase`, `capabilities`). It guesses capabilities by regex over type names and creates a node just to read its ports. `getRuntimeCapabilities` and `getMissingCapabilities` check a fixed list, so a host cannot register `scene`, `xr` or `storage` probes. | `src/litegraph.js:410, 677-702`; `nunu:LiteGraphNodeCatalog.js:7-54` | open |
| 7 | medium | No reference kinds or remap hooks. On paste and instancing the host walks serialized JSON for `properties.nunu_uuid`. `insertFragment` and `node.configure` copy properties verbatim. | `src/lgraphcanvas.js:2573-2618`; `nunu:BehaviorGraph.js:294-300` | open |
| 8 | medium | Subgraph definitions are per root graph, and components (`registerSubgraphType`) are global to the process. Neither is a project library shared by many roots. The host stores a full definition copy (`localBehavior`) in every instance and implements parameters, overrides, attach and make-local itself. | `src/lgraph.js:2731-2797`; `nunu:LiteGraphScript.js:483-485`, `nunu:BehaviorGraph.js` | open |
| 9 | medium | History is internal, keeps a full snapshot per change, and cannot be delegated. The host snapshots the whole graph into its own undo and reads `_graph_stack`, `_view_stack` and `_subgraph_node` to restore nested views. | `src/lgraph.js:1813, 3202`; `nunu:source/editor/gui/tab/litegraph/GraphHistory.js:9-10, 34-69` | open |
| 10 | medium | No debugger primitives or value watches; `ExecutionState` carries no values. The host builds breakpoints on `onHook("onAfterExecuteNode")`. Graph Debug overrides `renderLinkPath`, reads `link._last_time`, and clears `link_styles` instead of registering a link-style resolver. | `src/executionstate.js`; `nunu:LiveGraphTab.js:44-80`, `nunu:BehaviorRuntime.js:137-156` | open |
| 11 | medium | Shader codegen is order-driven (`sendEventToAllNodes("onGetCode")`), stores its state in `_codeparts`, `_uniforms` and `_functions`, and is coupled to litegl templating. The host globally re-patches `math/func`, `input/uniform`, `output/fragcolor` and `Shaders.computeMaterialMask`, and adds uniforms by regex. | `src/nodes/glshaders.js:107, 343-431`; `nunu:source/core/materials/shader-material-nodes.js:390-465, 638-714`, `nunu:ShaderGraphMaterial.js:249-275` | open |
| 12 | low | No public way to embed a graph of a different kind (a shader graph inside a texture node). The host fakes `_subgraph_node` and `_is_subgraph`. | `nunu:litegraph_nodes/LiteGraphShaderTextureNodes.js:29-31` | open |
| 13 | low | Canvas menu items have no stable ids. The host filters core entries by English label ("Search", "Insert subgraph", "Add Node"). | `nunu:source/editor/gui/tab/material/ShaderGraphEditor.js:85-86` | open |
| 14 | low | No public cached-output accessor. `serialize` drops output values, so the host reads `output._data` and `link.data`. | `nunu:LiteGraphSpawnContext.js:150-160` | open |
| 15 | low | About 46 vendored texture, fx and `math3d` type ids are re-registered with three.js implementations. They read the vendored GLSL through private fields (`_first_pixel_shader` and others). There is no supported "replace implementation, keep id and ports" path. | `nunu:litegraph_nodes/LiteGraphTexture*.js`, `TextureShaderTarget.js` | open |
| 16 | low | Records have drifted: `docs/ecosystem.md` pins nunu `34e8c849`, 76 commits old; `ideas/landscape/nunustudio.md` still describes three r119 and a stub; `origin/LG/dev_nunu-status` is unmerged. | `docs/ecosystem.md`, `agents/ideas/landscape/nunustudio.md` | open |

### Overlap with planned LiteGraph work

| nunu already ships | LiteGraph idea or plan | Risk |
|---|---|---|
| Lifecycle and typed scene events (`nunu/phase/*`, `behavior/emit`, `behavior/receive`) | FLW-05 lifecycle events, FLW-06 custom events and dispatchers (flows step 5, next) | Same ground, built twice with different names and semantics |
| Fixed-step phases | FLW-08 graph profiles | Different concepts; profiles have no phase |
| Scoped variables (graph, object, scene, session) | `basic/variable` (process, `graph.vars`, window), not saved | No plan |
| Breakpoints and trace | FLW-16, USE-34, USE-42, `LG/dev_HMD_debugger_notes` | Debugger proposal not written yet |
| Per-object behaviors with parameters | WGS-03 shared templates, linked subgraphs, promoted widgets | Nearest primitive exists; there is no library |
| Object binding by UUID | NUN-05, WGS-01, WGS-04 | All seed or sketched |

## Verdict

LiteGraph is ready to be hosted as a document (load, validate, migrate, edit, observe), but not as a runtime embedded in an engine. Five gaps account for most of the host workaround code:

- clock (1);
- phases (2);
- error policy (3);
- execution state per root graph (4);
- host context (5).

Findings 6 to 10 then let generic host code (the event bus, scoped variables, state machine, tween, definition library, debugger) move upstream.

Sequence it after the node base contract on `LG/dev_node_base` ([node base](../plans/2026-12-06-node-base.md), [node authoring](../plans/2026-12-06-node-authoring.md)), which this work builds on. Settle FLW-05/06 against finding 2 and the overlap table before flows step 5 starts. Follow-ups are in the [host runtime contract](../plans/2026-12-07-host-runtime-contract.md).
