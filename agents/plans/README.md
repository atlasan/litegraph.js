# Plans

What will change, and its status. What exists today is in [docs/](../../docs/) and the [codebase map](../memories/codebase/README.md); what was done is in [executions/](../executions/README.md).

**Start here:** the [roadmap](roadmap.md) has the current waves, the branch model and the open decisions.

- 2027-01-02: [Flow debugger: breakpoints, pause and step](2027-01-02-flow-debugger.md) — built: it stops after the chain, holds events meanwhile and keeps breakpoints on this computer.
- 2027-01-01 · [Layout and organization](2027-01-01-layout-organization.md) — placement, scoped arrangement, alignment and suggested groups, with later hierarchy cards.
- 2026-12-31: [Performance suite: the same jobs as plain code and as graphs](2026-12-31-plain-code-comparison.md) — in progress; five of eleven jobs and compiled Math nodes done; a warning for loops done; more jobs, a cost curve, a cheaper check for edits and cheaper loop rounds proposed.
- 2026-12-30: [Performance: what to do next](2026-12-30-performance-next.md) — in progress; the first fixes are done, step rates, a spare worker and compile scopes too; cached node pictures a prototype.
- 2026-12-25: [Compatibility editor and foreign node packs](2026-12-25-compatibility-editor-and-packs.md) — C1 to C3, C8 and part of C4 done, the rest proposed; palettes made from a host's own node list, an editor page for other hosts' graphs, Unreal write-back, and Node-RED packs running in the runner.
- 2026-12-23: [Read and write other node editors' graphs](2026-12-23-multi-format-interop.md) — accepted, I1, I2 and I3 except Unreal write-back done; paste, round trip, host nodes and conversion for Unreal, Node-RED, React Flow, Rete and others, in independent steps.

- 2026-12-06: [Node base unification](2026-12-06-node-base.md) — accepted; shared API and Basics first, then remaining built-in categories.

- 2026-12-06: [Shared node edits and Basics lifecycle proposal](2026-12-06-node-base-lifecycle.md) — proposed; coherent property commits, hydration, file/Watch/console/script lifecycle and compatibility choices.

- 2026-12-11: [RC0 review closure](2026-12-11-rc0-review-closure.md) — done (R1 to R4, closed with RC1); canonical behavior adoption, host artifact publication, kept-owner cleanup and evidence precision.

- 2026-12-18: [Editor feedback: tooltips, link drops, search symbols, group titles and Live mode](2026-12-18-editor-feedback-tooltips-links-search.md) — done (items 1 to 7); two socket-label and tooltip bugs first, then symbol search, tooltip profiles, link drop choices, group title overlay and Live mode visibility.

- 2026-12-18: [Node families and class hierarchy](2026-12-18-node-class-hierarchy.md) — done 2026-12-30; one operator table and base class for the four operator nodes, open to packs, without changing saved types.

- 2026-12-19: [Bun track: setup, dev loop, single executables](2026-12-19-bun-track.md) — accepted, phase 1 done; `lg setup`, Bun watch scripts, measurements, a `bun build --compile` prototype and phases 2–7.
- 2026-12-19: [Reroute editing extension and settings files](2026-12-19-reroutes-extension-and-settings-files.md) — accepted, R5b and R5c done; decision R-F in detail: basic reroutes in the core (safe with extensions off), the `litegraph.reroutes` extension, canvas interaction hooks (X-22), settings quality and settings files (X-12).
- 2026-12-19: [Reroutes and wire editing](2026-12-19-reroutes-and-wire-editing.md) — done (R0–R9); one hit-test order and gesture table for wires and reroutes, drop on reroutes, waypoints while dragging, legacy `Reroute` nodes, ComfyUI-compatible documents.
- 2026-12-19: [Groups, multi-line text and tag search](2026-12-19-groups-text-and-search.md) — accepted; zoomed-out group drag, "Edit group" entry, multi-line group titles and group properties, one shared multi-line text editor and widget, search synonyms and tags on core nodes.
- 2026-12-20: [Host customization seams](2026-12-20-host-customization-seams.md) — done (H1–H4, `LG/dev_host_customization`); quick nodes honour the node filter, an ESM extensions module, a selection-change reason, and node highlight without selection, found by the nunuStudio editor refresh.

- 2026-12-22: [Merged priorities](2026-12-22-merged-priorities.md) — proposed; one must-have and quality-of-life list across LiteGraph and nunuStudio; supersedes `LG/dev_priorities_refresh`.

## Lifecycle

**Idea → proposal → plan → done**, or deferred, rejected, superseded.

| Stage | Where | Content |
|---|---|---|
| 2026-12-24 | [Everyday nodes, variables, collapsed and Live mode](2026-12-24-everyday-nodes-and-live-mode.md): what the editor feedback asks for beyond fixes, with decisions to make | Implemented |
| 2026-12-23 | [Native compilation](2026-12-23-native-compilation.md): engine hot-path fixes, an opt-in compiled execution plan, a JavaScript exporter, compiled runner and graph executables | in progress |
| 2026-11-23 | [Human feedback usability first pass](2026-11-23-hmd-usability-first-pass.md): pack/section starter generator, six explained examples, boolean/auto-watch improvements and glyph slot labels; future contracts deferred | done ([execution](../executions/2026-11-24-hmd-usability-first-pass.md)) |
| Idea | [ideas/](../ideas/README.md) | Problem or opportunity, purpose, source |
| Proposal | here, `Status: proposed` | Alternatives, tradeoffs, compatibility, a recommendation |
| Plan | here, `Status: accepted` | Outcome, scope, steps with acceptance checks |
| Wave | [roadmap](roadmap.md) | Accepted work in order |
| Decision | [memories/decisions](../memories/decisions/) | A durable architectural choice |
| Done | [executions/](../executions/README.md) | What ran and how it was verified |

New plans start from the [plan template](../_templates/plan.md).

## Index

| Date | Plan | Status |
|---|---|---|
| 2026-12-22 | [Node baseline and pack authoring](2026-12-22-node-baseline.md) — eight phases and acceptance checks for all first-party families | implemented, all eight phases |
| 2026-12-22 | [Node baseline inventory and proposed pack coverage](2026-12-22-node-baseline-inventory.md) — measured types, missing operations and family checks | accepted planning inventory |
| 2026-12-22 | [Node baseline authoring, host controls and migration contracts](2026-12-22-node-baseline-contracts.md) — both authoring styles, pack profiles and compatibility | accepted design direction, API details proposed |
| 2026-12-10 | [Native shader resource lifecycle follow-up](2026-12-10-native-shader-resource-lifecycle.md) | implemented in the compatibility checkpoint; [native recovery and actual N18 integration verified](../executions/2026-12-10-shader-integration.md); original topic preserved |
| 2026-12-10 | [Node-base result and session policy ledger](2026-12-10-node-base-result-session-ledger.md) | proposed; measured old/current workflows, two maintainer choices, lifecycle and presentation dispositions |
| 2026-12-10 | [Node-base compatibility consolidation after parallel work](2026-12-10-node-base-compatibility-consolidation.md) | in progress; [P0 verified](../executions/2026-12-10-basics-shared-compatibility.md) and [P1 host/protocol adapters verified](../executions/2026-12-10-network-host-compatibility.md), uncommitted; [NBC-3 and shader/host review](../executions/2026-12-10-node-base-follow-up.md) completed with explicit acceptance limits; result/session and GPU policies proposed |
| 2026-12-08 | [Node-base compatibility consolidation](2026-12-08-node-base-compatibility.md) | original detailed proposal; ordering superseded by December 10 follow-up |
| 2026-12-07 | [Host runtime contract](2026-12-07-host-runtime-contract.md): host clock, phases, host context, error policy, per-root execution state, open metadata and capability probes, reference kinds, definition library, diagnostics store, history adapter, debugger primitives, an optional behavior pack upstreamed from nunuStudio, typed codegen; after `LG/dev_node_base`; updated 2026-12-08 for the node base merge and nunuStudio N1–N11 (C5 replacement reports, C6 seedable ids, D4 palette filter, H4 re-vendor check, shader fixes in the `glshaders.js` pass) | proposed |
| 2026-12-06 | [Practical node authoring](2026-12-06-node-authoring.md) | proposed; evidence-backed contracts and five worked examples, Basics first |
| 2026-12-04 | [Node search](2026-12-04-node-search.md): search index, forgiving matching, connection-aware ranking, usage memory, structured search box, tunables | implemented; steps 1–9 done |
| 2026-11-29 | [Peer review and automatic widgets for typed inputs](2026-11-29-automatic-input-widget-review.md) | accepted for 0.18.1 |
| 2026-11-29 | [Typed inputs as widgets](2026-11-29-input-widgets.md) | implemented |
| 2026-11-28 | [Fork follow-up roadmap cards](2026-11-28-fork-follow-up.md) | 0.18 regression checks passed on the working tree, later work proposed |
| 2026-11-27 | [Pipeline and priority review](2026-11-27-pipeline-priority-review.md): release gates, host tracks, library work, proposals, cards and decisions | current |
| 2026-11-27 | [Legacy project compatibility and 3D editor integration](2026-11-27-legacy-projects-and-editor-integration.md): downstream browser checks, classic-script bundle, WebGLStudio upgrade, and nunuStudio integration | in progress |
| 2026-11-27 | [Browser and Node execution parity](2026-11-27-browser-node-execution-parity.md) | done ([execution](../executions/2026-11-27-browser-node-execution-parity.md)) |
| 2026-11-25 | [Validated loader for untrusted graphs](2026-11-25-graph-loader.md): `LiteGraph.validateGraphData` (`src/graphloader.js`) bounds counts, nesting, strings and coordinates, drops runtime-only fields and reports malformed links before any node is built; the runner refuses failing data with a structured report, the editor opens and drops files in repair mode; limits are `LiteGraph.Loader.*` settings; branch `LG/dev_graph_loader` | accepted |
| 2026-11-25 | [Hooks: generated doc tables, deprecation logs and strict "handled"](2026-11-25-hooks-deprecations.md): Wave 7 leftovers (N-1) and decision 0007, `LiteGraph.Hooks.StrictHandled` (next priorities step 5) | accepted |
| 2026-11-25 | [Call scopes and pure semantics](2026-11-25-call-scopes.md): flows step 4 (FLW-01 to FLW-04, FLW-14): one hierarchical scope id per step, outer call, Sequence output, loop iteration and function call; `pure: "volatile"`; a property version in the memo; a `refresh` input; the `volatile-loop-input` check; branch `LG/dev_flows_call_scopes` | done ([execution](../executions/2026-11-25-call-scopes.md)) |
| 2026-11-25 | [Browser smoke test of the built bundles](2026-11-25-browser-smoke.md) (USE-09): `editor_build.html` in a headless Firefox through WebDriver BiDi with no new dependency; link, node and reroute drags, the search box, undo; in `npm run check`, skipped without Firefox; branch `LG/dev_browser_smoke` | done ([execution](../executions/2026-11-25-browser-smoke.md)) |
| 2026-11-25 | [Next priorities after 0.18.0-dev.2](2026-11-25-next-priorities-after-0.18.0-dev.2.md): Tier 1 to a stable 0.18.0 (DEC-1 to DEC-5, call scopes, browser smoke test, validated loader, Wave 7 leftovers, launcher and npm), Tier 2 structure (core without the canvas, `no-undef`, canvas split, esbuild), Tier 3 extensions and settings, Tier 4 other projects (legacy global bundle, ComfyUI, runner API, C#), Tier 5 the 0.20 removals | accepted; Tier 1 done except step 6 |
| 2026-11-24 | [Local CI and the gated GitHub workflow](2026-11-24-local-ci.md): `tools/ci/ci.mjs` runs the workflow's steps (and optional audit, pack, ComfyUI and Bun steps) in clean clones under `.lg/ci/`, in parallel, with proof reports; the workflow is kept, gated by the `LG_GITHUB_CI` variable; branch `LG/dev_HMD_ci` | done ([execution](../executions/2026-11-24-local-ci.md)) |
| 2026-11-23 | [Node pin states, mode 4 as Bypass, exec slots on the edges](2026-11-23-node-pin-modes-exec-slots.md): mode 4 = BYPASS and ON_REQUEST = 5 with a migration, pass-through execution; exec slots placed by anchor and offset, created by default under `ancestors`; pin style registry with a mode-and-state extension, pin quick menu, graph status chip; debugger analysed and deferred; branches `LG/dev_HMD_modes`, `LG/dev_HMD_exec_slots`, `LG/dev_HMD_node_pin` | done except D (debugger notes) |
| 2026-11-23 | [Launcher and Bun commands](2026-11-23-launcher-and-bun.md): `lg.sh` / `lg.bat` and one JS helper on Bun or Node (start, stop, restart, status, info, open, logs, menu), apps on Bun, `/docs` served; intake of the 2026-11-23 findings (`LCH`, `GRP`) with candidates for later plans; branch `LG/dev_HMD_launcher` | done; candidates C-1 to C-5 open |
| 2026-11-23 | [Pre-release 0.18.0-dev.2](2026-11-23-pre-release-0.18.0-dev.2.md): everything on `LG/dev`; records hygiene, three pre-release fixes, version, release checks, PR and tag | done: merged into `master` (`0bdeff3`), tagged `v0.18.0-dev.2` |
| 2026-11-22 | [Flows track: node reference, declarations, examples](2026-11-22-flows-reference-examples.md): `docs:nodes` reference from the registry, pack descriptions and `def.usage`, a catalog test, the declaration pass, the examples manifest and Demo menu, an examples test (steps 1–3 of the flows direction) | done |
| 2026-11-22 | [Flows direction](2026-11-22-flows-direction.md): node reference, declarations, examples, call scopes, lifecycle and custom events, graph profiles (from the event flows audit) | proposed; steps 1–3 promoted |
| 2026-11-22 | [Event integration](2026-11-22-event-integration.md): one listener engine for hooks (intercept) and typed events (observe), with a fixed order, compatible API and new event targets (Wave 7) | accepted; done except generated doc tables, deprecation logs and async hooks |
| 2026-11-22 | [Panels and widgets](2026-11-22-panels-options-node-details.md): value types (one type → canvas widget and panel editor registry), a Graph/Canvas/Settings options panel with search, categories and sorting, a node details panel with sections, tooltips and one undo step per edit; branch `LG/dev_panel_and_widget` | done, merged into `LG/dev` |
| 2026-11-22 | [Events and execution](2026-11-22-events-execution.md): audit of the event mechanisms; execution models per document with `ancestors` as the default, node execution declarations, `legacy` compatibility (Wave 6) | done |
| 2026-11-21 | [Wave 5: repository and packaging](2026-11-21-wave5-repository-packaging.md): dependencies, exports, CI build freshness, docs, apps move | done, except the generated API docs out of the authored tree and one tester controller |
| 2026-11-20 | [Pre-release 0.18.0-dev.1](2026-11-20-pre-release-0.18.0-dev.1.md): wave audit, open items, release steps (tag only) | superseded by 0.18.0-dev.2; never tagged |
| 2026-11-20 | [Wave 4: ecosystem and workspace](2026-11-20-wave4-ecosystem-workspace.md): packs and missing nodes (4a), workspace state and execution (4b), links and view (4c), layout and palette (4d), catalog and boundaries (4e) | done |
| 2026-11-20 | [Wave 3: subgraph system](2026-11-20-wave3-subgraph-system.md): definitions in ComfyUI's format, linked instances, function node, promoted widgets, components | done |
| 2026-11-20 | [Wave 2: authoring core](2026-11-20-wave2-authoring-core.md): subgraph convert/unpack, groups, clipboard, search (2a); links and pointer (2b) | done |
| 2026-11-19 | [Feature harvest and priorities](2026-11-19-feature-harvest-and-priorities.md): idea catalog and wave proposal | accepted; the basis of the roadmap |
| 2026-11-18 | [Repository review and roadmap](2026-11-18-repo-review-and-roadmap.md): bugs B1–B15, phase plan | superseded by the roadmap |
| 2026-11-01 | [Workspace structure and memory](2026-11-01-workspace-structure-and-memory.md): repository and documentation model | accepted; `agents/` and `docs/` are done, the app moves were done in Wave 5c |
| 2026-11-01 | [Ecosystem study plan](2026-11-01-ecosystem-study-plan.md): research scope | done |
| 2024-05-05 | [Goals for 1.0](2024-05-05-goals-for-1-0.md): the former root `TODO.md` | historical |

The [December 11 closure](../executions/2026-12-11-node-base-closure.md) records implementation of the node-base consolidation, remaining-family reviews and shader/host acceptance. The result/session ledger remains a proposal for optional policy alternatives; current defaults stay in force.

The [publication ledger](../executions/2026-12-11-node-base-publication.md) supersedes uncommitted implementation statuses with component commits, independent clean-clone proof and a shared downstream checkpoint tag.
