# Host runtime contract

> **Date** 2026-12-07 · **Kind** plan · **Status** proposed · **Base** `LG/dev` @ `46e86409` (node base first series merged in `b6e7a37`); nunuStudio `nunu_litegraph` @ `5101ab956`

**State (2026-12-30):** stages 1 and 2 are done here ([stage 1](../executions/2026-12-22-host-stage1.md), [stage 2](../executions/2026-12-30-host-stage2.md)). Open: their adoption in nunuStudio with H4, WebGLStudio exercising A1–A4, then stage 3.

Make LiteGraph a runtime an engine can embed, not only a document it can load. An engine host (nunuStudio first, WebGLStudio second) should be able to do all of the following through public, additive APIs:

- step graphs on its own clock and phases;
- keep a faulty node from killing an object's script;
- attach its own context, capabilities, references and node metadata;
- share definitions across many root graphs;
- own undo;
- debug a running graph.

The generic parts nunuStudio has already built (event bus, scoped variables, state machine, tween, game-time delay, interfaces, trace and breakpoints) then move upstream as an optional pack. Engine bindings stay in the host.

## Context

- **Evidence:** [nunuStudio host integration audit](../audits/2026-12-07-nunustudio-host-integration.md), findings 1–16 (cited below as **A#**). The host-side counterpart is nunuStudio's [`source/lib/litegraph/INTEGRATION-AUDIT.md`](https://github.com/atlasan/nunuStudio_LiteGraph/blob/nunu_litegraph/source/lib/litegraph/INTEGRATION-AUDIT.md).
- **Prerequisite:** the node base contract on `LG/dev_node_base`:
  - [node base](2026-12-06-node-base.md)
  - [node authoring](2026-12-06-node-authoring.md)
  - [basics lifecycle](2026-12-06-node-base-lifecycle.md)

  Its first series (every built-in family except WebGL shader graphs, Libraries, introspection, Node process/system and subgraph contracts) is merged into `LG/dev` in `b6e7a37` ([integration](../executions/2026-12-08-node-base-integration.md), [handoff](../executions/2026-12-07-node-base-handoff.md)). It is not on `origin/LG/dev` yet. WebGL shader graphs (`glshaders.js`) are the next category, and the handoff lists the nunuStudio host suites as an open acceptance check.

  Every node and API here follows its rules:
  - metadata in `static def` (decision 0006);
  - typed `addProperty`/`setProperty`;
  - runtime resources in transient fields;
  - no closures in `properties`;
  - user edits inside `graph.transact`.

  That plan scopes out new event buses and async execution *for the node base work*. This plan adds the event bus as an optional pack, not as core node behavior.
- **Ideas this absorbs or grounds:**
  - NUN-05 (generic host scene contract);
  - FLW-05/06 (lifecycle and custom events);
  - FLW-08 (profiles; phases are separate);
  - FLW-16, USE-34, USE-42 (debugger);
  - X-03 (change stream);
  - WGS-03 (shared templates);
  - 3D-05 (codegen targets).
- **Milestone:** milestone 5 of the [legacy projects and editor integration plan](2026-11-27-legacy-projects-and-editor-integration.md). Shared code is extracted only where both hosts use the same contract, and this plan defines that contract.
- **Roadmap fit:** stage 1 is additive and runs beside 0.19 step 7 (headless entry). The canvas split (step 9) should follow D1 and D4, so hosts stop reading private canvas fields before those fields move.

## Principles

- Core stays independent of three.js, LiteScene and LiteGUI. Hosts add engine nodes and adapters; core adds seams.
- Additive first: current behavior is the default (`stop` on error, wall clock, no phases). No serialized format changes without a decision under [compatibility](../../docs/compatibility.md).
- Every seam comes with a removal in the reference host. A seam no host uses is not finished.
- One registration surface: host registrations are tracked and disposed together (B3).

## Since the audit

New evidence from the node base merge and from nunuStudio's own integration work (`64f675909`, `ed5a90d87`, `5101ab956`, tasks N1–N11 of its [integration audit](https://github.com/atlasan/nunuStudio_LiteGraph/blob/nunu_litegraph/source/lib/litegraph/INTEGRATION-AUDIT.md)).

| Evidence | Effect on this plan |
|---|---|
| The node base merge changes no API nunuStudio calls. The private fields it reads (`_first_pixel_shader`, `_second_pixel_shader`, `_second_vertex_shader`, `pixel_shader`, `default_code`, `presets`, `_codeparts`, `_uniforms`, `_functions`, `shader_destination`) are unchanged, and `glshaders.js` is untouched. Events nodes change ordering, though: Delay advances work queued during delivery on the next step, and Counter and Timer publish before firing. nunuStudio's examples use them. | Stage 0 adds a re-vendor check (H4). The `glshaders.js` pass must keep those fields or do B4 first. |
| The node base adds two host-usable seams: `static reportsExecutionStatus` and `_propertiesForSerialization()` (`src/lgraphnode.js`). It also fixes the `onPropertyChanged` veto contract (return `false`). | A4 and C1 build on them. Make `_propertiesForSerialization` public before hosts depend on it (B1). |
| nunuStudio renamed 24 node types through `registerNodeReplacement({auto: true})`. Old projects, nested subgraphs and the validated loader all migrate. | Type renames need no new API, so C3 narrows to migrations within one type (port or property changes). |
| Replacement carries links over by slot name. A renamed input drops its link unless the mapping lists `inputs`. `configure` reports automatic replacements, dropped links included, in `configured {replaced}` (documented in `docs/callbacks.md`). But nothing logged the loss, nunuStudio did not listen, and a replacement inside a subgraph is reported only on that subgraph. Only nunuStudio's legacy specs caught it. (The first version of this row said the results were discarded; that was wrong.) | New C5: log dropped links as a load warning; the host listens to `configured`. |
| nunuStudio built its node palette on `LiteGraph.palette` (`NodePalette`). The model works for a host, but `definitions()` and `list()` ignore `graph.filter` (`src/palette.js:34`), so the host filters `shader::` types itself. `NodePalettePanel` lives only in the editor bundle. | New D4: palette queries honor a graph's filter. Shipping a panel in core stays optional. |
| nunuStudio's Graph Debug now opens subgraph and function nodes and sets breakpoints by `node.getPath()`. It still reads `link._last_time` and subclasses `renderLinkPath`. | E1 and E2 are unchanged. The host-side drill-down is the reference behavior for E2. |
| `LiteGraph.uuidv4()` uses `Math.random` (`src/litegraph.js:1662`). Subgraph definition and slot ids are random, so nunuStudio's Proving Ground generator rewrites them to get reproducible files. | New C6: an id source a host or a test can seed. |
| nunuStudio keeps the overlapping nodes (Scene Events vs phases, Keyboard and Mouse vs Input Action, Set Position, Rotation and Scale vs Set Transform) and shares their code instead of deprecating. | F follows the same rule: upstream nodes complement the host's simple nodes. FLW-05/06 names should not force hosts to deprecate their own. |

## Workstreams

### A. Runtime hosting (0.19, additive)

| # | Change | API sketch (proposal) | Removes in nunuStudio | Acceptance check |
|---|---|---|---|---|
| A1 | **Host clock** (A1) | `graph.setClock({now()})`, inherited by inner graphs. `graph.step({dt, time, fixed_dt})` sets timing on the root and every inner graph, then runs one step. `elapsed_time` is the current step's `dt`. `graph.getTime()` replaces direct `LiteGraph.getTime()` reads in time, timer and delay nodes. `LiteGraph.getTime` stays the default clock. | the `LiteGraph.getTime` swap and `setGraphFrame` (`LiteGraphScript.js:152-171, 374-390`) | Two roots stepped alternately with different clocks report independent `time`/`dt`. A subgraph reads its root's clock. `events/timer` fires on simulated time. No global is written during a step. |
| A2 | **Phases** (A2) | `LiteGraph.registerPhase(name, {order, fixed})`. Nodes declare `def.execution.phases: ["late", …]` and implement `onPhase(phase, {dt, time})`. `graph.runPhase(name, {dt, time})` uses one descent rule: honor `NEVER`/`BYPASS`, enter subgraph instances, skip `graph/function` bodies (they run when called). Optional `LiteGraph.FixedStepper({rate, max_steps})` accumulator for hosts. | `dispatchPhase`'s `_nodes` walk, `onBehaviorPhase`, and the two descent rules | A phase node in a nested subgraph runs once per `runPhase`; one inside a function body does not until it is called. Phases run in registered order. Fixed steps catch up at most `max_steps`. `checkExecution` reports a node whose declared phase is unregistered. |
| A3 | **Host context** (A5) | `graph.host`: non-serialized, set on the root, read through by inner graphs; `node.getHost()`. Stripped by `validateGraphData` like other runtime fields. | the `owners` WeakMap and `scriptContext()` (`LiteGraphContext.js`) | Serialize → configure keeps no host. A pasted subgraph reads its new root's host. |
| A4 | **Error policy** (A3) | `config.on_error`: `stop` (default, today), `isolate` (mark the node faulted, skip it until `node.clearFault()` or restart, keep the graph running) or `continue`. `node-error` carries `{policy, phase}`. One `graph-stopped {reason}` event is the single cleanup point. Phase and action errors go through the same policy. | the two cleanup paths, including the one that leaks spawns | Under `isolate`, a throwing node is skipped and its downstream gets `undefined`, while the rest keeps ticking. `stop` behaves as today. Each stop reason fires `graph-stopped` exactly once. |
| A5 | **Execution state per root graph** (A4) | Move `_version`, `_scope` and `_depth` onto the root (`graph.execution`). The static accessors delegate to the root currently dispatching, for compatibility. | nothing directly; this is a safety fix for multi-root hosts | A deep event chain in root A does not reduce root B's `MaxEventDepth`. Scope ids from interleaved roots do not collide. |
| A6 | **Public traversal and output values** (A14) | `graph.visitNodes(fn, {descend: "instances" \| "all", skip_modes})`; `node.getOutputValue(slot)`. | private `_nodes` reads (eight sites), `output._data` and `link.data` reads | Lint rule or grep: no reads of `_nodes` in example hosts. |

### B. Registration and metadata

| # | Change | API sketch | Removes in nunuStudio | Acceptance check |
|---|---|---|---|---|
| B1 | **Open metadata** (A6) | `def.meta.<namespace>`: a plain JSON object frozen into the definition by `describeNodeType`. `listNodeDefinitions({meta: (m) => …})`. Make the node base's `_propertiesForSerialization()` a documented hook, so host nodes keep transient state out of saved properties. | the parallel catalog `registerNunuNode` and the `createNode`-to-read-ports call | Host metadata round-trips through `getNodeDefinition`. Ports come from `def.inputs`/`outputs` without constructing a node. |
| B2 | **Capability probes** (A6) | `LiteGraph.registerCapability(name, {probe, description})`. The built-ins are registered the same way. `getMissingCapabilities` and `supportedOnly` read the registry. | regex capability guessing (`LiteGraphNodeCatalog.js:20-28`) | A host-registered `xr` probe that returns false hides `xr` nodes under `supportedOnly` and yields one `info` diagnostic per graph, not one per node. |
| B3 | **Host registrations as a pack** | Done ([record](../executions/2026-12-30-host-stage2.md)). Extend `LiteGraph.packs.register(manifest, setup)` so `setup(ctx)` receives tracked registrars: node types, phases, capabilities, reference kinds (C1), search providers, link styles, value types. `packs.unregister(id)` disposes them all. `registerExtension` stays the editor and platform surface. | scattered registration in the host | Unregistering the nunu pack leaves no nunu type, phase or capability registered. Re-registering is idempotent. |
| B5 | **Pack flavours** (from N12) | `packs.registerFlavor({id, packs})`; built-in `all`, `scripting`, `media`, `web`; `setDefaultFlavor` for hosts; settings `LiteGraph.Packs.Flavor` and `.Tunings` (`setOffered`); the palette, the search box (filter `core.packs`, lifted by `is:all`) and the Add Node menu offer only the active flavour's packs. Later, FLW-08 profiles name a flavour. | about 200 vendored types offered unfiltered in script graphs (N12) | Done (`ec7212ad`, [record](../executions/2026-12-09-pack-flavors.md)): a host flavour hides a pack from all three surfaces while its nodes still load; tunings and the user's choice win (`test/pack-flavors.test.js`). |
| B4 | **Replace an implementation, keep the id** (A15) | `LiteGraph.replaceNodeImplementation(type, Class)` checks port names and order against the registered definition and keeps `def` unless it is overridden. Shader sources move into `def.meta.glsl` or public statics. | private `_first_pixel_shader` reads, silent re-registration of about 46 ids | A mismatched port signature throws with a diff. Saved graphs of the replaced type load unchanged. |

### C. Documents

| # | Change | API sketch | Removes in nunuStudio | Acceptance check |
|---|---|---|---|---|
| C1 | **Reference kinds** (A7) | Done ([record](../executions/2026-12-30-host-stage2.md)). `LiteGraph.registerReferenceKind(kind, {remap(value, map), validate(value, host), resolve(value, host), describe(value, host)})`. A property opts in with `addProperty(name, v, type, {reference: kind})`. `insertFragment`, `insertDefinition`, clone and `graph.remapReferences(kind, map)` apply it. Events `fragment-inserting` (mutable) and `fragment-inserted`. The `resource` value type's `pick` resolves through the kind. | `remapGraphNodes` and the `nunu_uuid` JSON walk; paste remap in `LiteGraphScript.js:416-427` | Pasting a fragment with a remap map rewrites every reference, in nested subgraphs too. Unknown references survive verbatim. `validate` errors appear in diagnostics (C4) with the node path. |
| C2 | **Definition library** (A8) | `new LiteGraph.DefinitionLibrary()`, shared by many roots (`graph.library = lib`, runtime link). Each entry is `{id, revision, graph, parameters: [{name, type, default, reference?}], interfaces, events}`. An instance saves `{definition: id, revision, overrides}` plus an optional embedded snapshot for portability. Fork and make-local; revision upgrade prompts. Keeps the ComfyUI `definitions.subgraphs` shape as the embedded form. | `BehaviorGraph` definition, parameter, override, attach and make-local logic; the per-instance `localBehavior` copy | Editing a definition updates every linked root. A document opened without the library falls back to its snapshot. Overrides survive a revision bump when parameter names match. |
| C3 | **Migration per node type** | `def.version` + `static migrate(data, from_version)`, run by `configure` and the validator, recorded in `load-report`. Renaming a type already works through `registerNodeReplacement({auto: true, inputs})`, so this covers port or property changes within one type. | only execution-model migration exists today | A v1 node saved before a port rename loads as v2 with its links kept. The report lists it. |
| C4 | **Diagnostics store** | `graph.diagnostics`: entries `{code, severity, path, source, message, fix?}`, a `report()`/`clear(source)` API and a `diagnostics-changed` event. Fed by `node-error`, `event-dropped`, `execution-check`, `load-report`, `missing-nodes` and capabilities. | merging seven sources in `LiteGraphScript.getDiagnostics` | The host diagnostics bar renders the store alone. Fixing a cause clears its entry. |
| C5 | **Report automatic replacements** | `configured {replaced}` already lists replacements and dropped links. A dropped link also logs a `graph/load` warning naming the node path and slot. Later, C4 stores it. | nothing to remove: nunuStudio now lists dropped links in its diagnostics bar | Done (`2263dcc3`): loading a graph whose renamed input lacks an `inputs` mapping warns once; with the mapping, it does not (`test/packs.test.js`). |
| C6 | **Seedable ids** | `LiteGraph.setIdSource(fn)` (default `uuidv4`), used for subgraph definitions, boundary slots, graph ids and fragment remaps. Generators and tests can pass a deterministic source. | the Proving Ground generator's pass that rewrites build-generated ids | Done (`2263dcc3`): two builds with the same source serialize identical documents (`test/host-seams.test.js`). |

### D. Editor

| # | Change | API sketch | Removes in nunuStudio | Acceptance check |
|---|---|---|---|---|
| D1 | **History adapter** (A9) | `graph.setHistory(adapter)` with `{record({label, before, after}), undo, redo}`. In host-owned mode LiteGraph keeps no stack of its own. Entries stay snapshots at first; diffs later (X-03). Public `canvas.getSubgraphPath()` and `canvas.openSubgraphPath(path, views)`. | `GraphHistory.js` reading `_graph_stack`, `_view_stack` and `_subgraph_node` | Host undo restores the graph and the open nested view without private fields. |
| D2 | **Menu item ids** (A13) | Every built-in canvas and node menu item gets a stable `id`; `menus.hide(id)`. | label filtering in `ShaderGraphEditor.js:85-86` | Translated labels do not change filtering. |
| D3 | **Embed a graph of another kind** (A12) | `canvas.openSubgraph(graph, {owner, filter})` | faked `_subgraph_node` / `_is_subgraph` | A shader graph opens from a texture node and returns. |
| D4 | **Palette respects the graph filter** | `palette.list({graph})`, `groups()` and `searchGroups()` skip types whose `filter` differs from the graph's, as the canvas menu does (`acceptsInGraph`). Without `graph` nothing changes. The search box still shows filtered types in an ordinary graph; aligning it is a separate behavior change. | `GraphNodePalette.accepts` | Done (`2263dcc3`): an ordinary graph lists no shader types and a shader graph lists only its own (`test/host-seams.test.js`). |

### E. Debugging

| # | Change | API sketch | Removes in nunuStudio | Acceptance check |
|---|---|---|---|---|
| E1 | **Activity link style** (A10) | A built-in opt-in `activity` resolver for `linkStyles` that reads a public `link.last_time` and a sampled value. | the `renderLinkPath` override and `link_styles = []` | A running graph shows pulses with no canvas subclass. |
| E2 | **Debugger primitives** (FLW-16) | `graph.debug`: breakpoints by node path, `pause()`, `step()` (one step or one phase), `onBreak`. Opt-in bounded value samples in `ExecutionState` (watches). A trace ring buffer through `setDispatchTap`. | `BehaviorRuntime.toggleBreakpoint` and `trace` | Breaking inside a nested subgraph pauses the root; `step` advances one phase; watches cost nothing when off. |

### F. Behavior pack (optional, upstream from nunuStudio)

This is a separate pack (`behavior`), not core nodes. It is built on A1–A4 and C2.

| Piece | Source in nunuStudio | Shape upstream |
|---|---|---|
| `LifetimeScope` | `BehaviorRuntime.js` | Core utility: `graph.lifetime`, disposed on stop and remove |
| `LiteGraph.Runtime` (a world shared by many roots) | `BehaviorRuntime` | Typed event bus with FIFO boundary delivery and a queue limit; game-time scheduler (`delay`, `advance`); interfaces (call by name, depth limit); bounded trace. Bound to roots through `graph.host` or `graph.runtime`. |
| Scoped variables | `BehaviorGraph.js:231-266` | Declared, typed variables with scopes `graph`, `owner`, `world`, `session`. The host maps owner and world. |
| Nodes | `litegraph_nodes/LiteGraphBehaviorNodes.js`, `LiteGraphLifecycleNodes.js`, the `phase/*` nodes | `on_phase` (A2), `emit`/`receive` (named with FLW-06), `delay`, `state`, `state_machine`, `tween` (easing), `variable_get`/`variable_set`, `interface`/`call`, `parameter` (C2) |

nunuStudio keeps everything engine-specific:
- objects, transforms, physics, camera, lights, materials, XR;
- spawn, templates, possession and motors;
- save slots (as a storage adapter);
- scene change;
- input device bindings;
- three.js texture and fx passes.

**Settle FLW-05/06 first.** Write one decision covering lifecycle names (`on_start` vs the `ready` phase), custom event names and payload typing, before flows step 5 or F starts, so the events are not built twice.

### G. Codegen (later)

Replace the order-driven `onGetCode` with a typed pass in topological order:
- per-node `def.codegen[target]`;
- diagnostics by node path;
- no litegl templating in core.

Targets: GLSL (three.js `ShaderMaterial` chunks) first, then TSL/WGSL (3D-05).

This removes nunuStudio's `math/func`, `input/uniform`, `output/fragcolor` and `computeMaterialMask` patches and its regex uniform scan (A11).

**Before G: the node base `glshaders.js` pass.** It is the next node base category, and it should take nunuStudio's patches in `source/core/materials/shader-material-nodes.js` as input and upstream the generic ones as plain fixes:
- `math/func` slots that follow the selected function's signature, and the legacy `step` migration;
- `input/uniform` for `samplerCube`;
- function deduplication per shader stage.

Leave `output/fragcolor.propagateDestination` for material masks and `computeMaterialMask` to G, since they shape the host's material pipeline. Keep every field nunuStudio reads (see [Since the audit](#since-the-audit)), or land B4 first.

**Status (2026-12-08):** the pass is in progress, uncommitted, on `LG/dev_node_base`. Its working copy already covers the first three items, plus a `round` helper. It also changes two things nunuStudio overrides:
- `addFunction(name, code, destinations)` takes a third argument;
- `_uniforms` is reset on each compile.

nunuStudio's `MaterialShaderContext` overrides `addFunction(name, code)`, drops `round`, and replaces `math/func` methods globally. When the pass lands, nunuStudio removes the patches it duplicates and runs H4 again. The [node base compatibility plan](2026-12-08-node-base-compatibility.md) (proposed, P2) validates the same slice; coordinate on function signatures and dynamic socket identity there.

### H. Records and pipeline

| # | Step | Acceptance check |
|---|---|---|
| H1 | Merge `origin/LG/dev_nunu-status`; update the `docs/ecosystem.md` pin and `ideas/landscape/nunustudio.md` (A16) | The records match nunu `nunu_litegraph` HEAD |
| H2 | The `docs/ecosystem.md` nunu check runs every `test/e2e/litegraph*.spec.mjs` and the Proving Ground spec, not just `litegraph.spec.mjs` | Recorded run with 33/33 |
| H3 | Each stage that changes the bundle records the vendored revision nunuStudio was checked with. nunuStudio's `npm run sync-litegraph` copies a build and writes the revision into its README. | An execution record per stage |
| H4 | Vendor `LG/dev` at the node base merge into nunuStudio (`npm run sync-litegraph -- --local`) and run its LiteGraph and shader suites. This closes the node base handoff's nunuStudio acceptance check, including the Events ordering changes. | `test/e2e/litegraph*` and the shader specs pass; the Proving Ground reaches 33/33  Done for `46e86409`: [record](../executions/2026-12-08-nunustudio-node-base-check.md). Repeat after each node base category. |

## Stages

| Stage | Contents | Gate |
|---|---|---|
| 0 | Node base: the first series is merged (`b6e7a37`, local `LG/dev`) and passed H4 in nunuStudio; push it, then the `glshaders.js` pass with nunuStudio's shader fixes (G). H1; H4 again after the pass. | node base acceptance checks; H4 passes |
| 1 | A1–A6, B1, B2 (additive; beside the 0.19 headless entry) | `npm run check`. Each item is paired with a nunuStudio change that deletes the workaround, and the Proving Ground stays 33/33. |
| 2 | Done here ([record](../executions/2026-12-30-host-stage2.md)): FLW-05/06 decision; B3, C1, C4, D2, E1 (C5, C6 and D4 done early, merged in `2263dcc3`; B5 done early, merged in `ec7212ad`) | Same, plus WebGLStudio exercises A1–A4 for milestone 5 |
| 3 | C2, C3, D1, D3, E2, F | Behavior pack used by both hosts; nunuStudio deletes `BehaviorRuntime`'s generic half |
| 4 | G; then the canvas split (0.19 step 9) | No host reads private canvas fields |

## Decisions to record

| ID | Question | Recommendation |
|---|---|---|
| HR-1 | Phases in core, or in FLW-08 profiles? | Core registry (A2); a profile may choose a phase set |
| HR-2 | Default error policy for new documents | Keep `stop`; hosts opt into `isolate` |
| HR-3 | Library reference format | `{definition, revision, overrides}` plus an embedded snapshot in the ComfyUI shape |
| HR-4 | Behavior nodes: core pack or separate package | In-repo optional pack, off by default |
| HR-5 | Reference opt-in: property type `ref:object` or metadata `{reference}` | Metadata; keep types for editing |

## Risks and open questions

- A1 changes when timer and delay nodes read time. Keep `LiteGraph.getTime` as the fallback, so graphs without a clock behave as before.
- A5 touches the hot dispatch path. Benchmark `runStep` before and after.
- C2 overlaps linked subgraphs and components. One library must not leave three ways to share a graph; components should become library entries.
- F's names must match FLW-06. Until HR decisions exist, nunuStudio keeps its own nodes.
- Each stage changes the bundle nunuStudio vendors. Re-vendor and run the host suite every time (H2, H3, H4).
- Node behavior fixes can change a host's results without changing an API. The node base Events ordering changes are the first case, so each node base category merge needs H4.

## History

- 2026-12-07: proposed from the [nunuStudio host integration audit](../audits/2026-12-07-nunustudio-host-integration.md).
- 2026-12-08: updated for the node base merge (`b6e7a37`) and nunuStudio tasks N1–N11 (`5101ab956`). Adds C5, C6, D4 and H4, routes the shader fixes through the `glshaders.js` node base pass, and narrows C3 to migrations within one type.
- 2026-12-08: H4 done for `46e86409`; nunuStudio passed 141 of 142 browser tests, and the one timing failure passed alone ([record](../executions/2026-12-08-nunustudio-node-base-check.md)).
- 2026-12-09: C5, C6 and D4 done on `LG/dev_host_seams` ([record](../executions/2026-12-09-host-seams.md)); nunuStudio adopts them. Corrected the replacement row: `configured {replaced}` already reported dropped links.
- 2026-12-09: clean-clone CI passed on `1287ed2c`; `LG/dev_host_seams` merged into `LG/dev` in `2263dcc3`.
- 2026-12-09: B5 pack flavours added for nunuStudio N12 and done on `LG/dev_pack_flavors`.
- 2026-12-09: clean-clone CI passed on `1ea89f60`; `LG/dev_pack_flavors` merged into `LG/dev` in `ec7212ad`.
- 2026-12-22: stage 1 (A1–A4, A6, B1, B2) implemented on `LG/dev_host_stage1` ([record](../executions/2026-12-22-host-stage1.md)). A1 keeps `graph.getTime()` (seconds since start) and adds `graph.now()` for clock reads. A5 waits: A2 and A4 did not need it.
- 2026-12-30: C1 and B3 implemented, which completes stage 2 on this side ([record](../executions/2026-12-30-host-stage2.md)). nunuStudio has not adopted them yet, so its workarounds and H4 stay open.
