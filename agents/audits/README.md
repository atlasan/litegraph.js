# Audits

Dated reviews of the code at a stated commit. Each audit records what was true when it was written. Later fixes are noted at its top or in its **Since** column; current status lives in the [roadmap](../plans/roadmap.md). New audits start from the [audit template](../_templates/audit.md).

| Date | Audit | Scope |
|---|---|---|
| 2027-01-01 | [Layout and organization](2027-01-01-layout-organization.md) | Scope, insertion timing, membership, fixed gestures and undo at the development baseline. |
| 2026-12-30 | [Performance](2026-12-30-performance.md) | Where time and memory go in the engine, model, canvas and runner; 13 findings, one of them lost nodes past 1000 |
| 2026-12-23 | [Native compilation](2026-12-23-native-compilation.md) | What `bun compile` and graph compilation give: startup, memory and per-node cost, compiled runner, 9 findings |
| 2026-12-23 | [Graph import, export and paste seams](2026-12-23-graph-io-seams.md) | What exists for reading and writing other editors' graphs; 10 findings on the clipboard, one link per input, unknown types on paste and placeholders |
| 2026-12-13 | [Host dependency audit scope](2026-12-13-host-dependency-security-scope.md) | Historical 13-flag/provenance snapshot; [post-RC2 repair closes the findings](../executions/2026-12-13-host-dependency-render-checks.md) |
| 2026-12-12 | [Independent final RC1 review](2026-12-12-rc1-independent-final-review.md) | Library and actual host production checks; public loader override regression and remaining verification boundaries |
| 2026-12-11 | [Independent RC0 functionality and completion review](2026-12-11-rc0-independent-review.md) | Source/host state, behavior-definition persistence, emitted artifacts and kept-owner cleanup; closure not complete |
| 2026-12-11 | [Node-base compatibility closure](2026-12-11-node-base-closure.md) | Remaining packaged families; NBC disposition, narrow detach/adapter repairs and explicit acceptance limits |
| 2026-12-10 | [Node-base compatibility after parallel integration](2026-12-10-node-base-compatibility-follow-up.md) | Current reconciliation of host seams, pack flavours, downstream acceptance and NBC-1–8 |
| 2026-12-08 | [Node-base compatibility and change classification](2026-12-08-node-base-compatibility.md) | Fresh before/after catalog and behavior comparison; necessary repairs versus API, policy and presentation changes |
| 2026-12-07 | [nunuStudio as a LiteGraph host](2026-12-07-nunustudio-host-integration.md) | How nunuStudio hosts LiteGraph at `81752030`: 16 findings on clock, phases, error policy, host context, metadata, references, definitions, history, debugging and shader codegen; overlap with flows and debugger ideas |
| 2026-12-07 | [WebGL FX authoring review](2026-12-07-webgl-fx-authoring.md) | Shared render targets, feedback and reuse identity |
| 2026-12-07 | [WebGL Textures authoring review](2026-12-07-webgl-textures-authoring.md) | Texture source, preview, fallback and pool ownership |
| 2026-12-07 | [Watch authoring review](2026-12-07-watch-authoring.md) | Tree snapshots, branch handling, redraw, and legacy migration |
| 2026-12-07 | [Interface authoring review](2026-12-07-interface-authoring.md) | Widget bindings, pointer gestures, saved controls and rendering |
| 2026-12-07 | [HTML authoring review](2026-12-07-html-authoring.md) | DOM ownership, preview identity, control bindings and saved compatibility |
| 2026-12-07 | [Network authoring review](2026-12-07-network-authoring.md) | Browser and Node lifecycle, message delivery and saved compatibility |
| 2026-12-07 | [Audio authoring review](2026-12-07-audio-authoring.md) | Native audio routes, resource ownership, script permission and saved compatibility |
| 2026-12-07 | [MIDI authoring review](2026-12-07-midi-authoring.md) | Message encoding, device subscriptions and saved compatibility |
| 2026-12-07 | [Input authoring review](2026-12-07-input-authoring.md) | Gamepad polling, neutral data, press events and saved compatibility |
| 2026-12-07 | [Color authoring review](2026-12-07-color-authoring.md) | Palette stops, output ownership and saved compatibility |
| 2026-12-07 | [Graphics authoring review](2026-12-07-graphics-authoring.md) | All Graphics registrations, canvas state and media lifecycle |
| 2026-12-07 | [Objects authoring review](2026-12-07-objects-authoring.md) | All Objects registrations, ownership, permissions and saved compatibility |
| 2026-12-07 | [Strings authoring review](2026-12-07-strings-authoring.md) | All Strings registrations, text coercion and saved compatibility |
| 2026-12-06 | [Geometry authoring review](2026-12-06-geometry-authoring.md) | Active Geometry registrations, geometry revisions and LiteGL boundaries |
| 2026-12-06 | [Math3D authoring review](2026-12-06-math3d-authoring.md) | All Math3D registrations, host signatures and saved vector wiring |
| 2026-12-06 | [Math authoring review](2026-12-06-math-authoring.md) | All Math registrations, saved bindings, numeric contracts and state |
| 2026-12-06 | [Logic authoring review](2026-12-06-logic-authoring.md) | All Logic registrations, value routing, saved compatibility and loop safety |
| 2026-12-06 | [Events authoring review](2026-12-06-events-authoring.md) | All Events pack registrations, execution and saved compatibility |
| 2026-12-06 | [Shared node API and Basics](2026-12-06-node-base.md) | Slot/property contracts, constants, arrays, comparison and concrete remaining async/display work |
| 2026-11-29 | [0.18.1 node families](2026-11-29-node-families.md) | Built-in and optional source inventory, host boundaries, input and diagnostic review findings |
| 2026-11-23 | [Editor examples](2026-11-23-editor-examples.md) | The 34 editor examples in the browser: model, `checkExecution`, sizes, observability, purpose; 3 library findings |
| 2026-11-23 | [State audit](2026-11-23-state-audit.md) | Whole project after Waves 6–7, flows and panels: delivered work, open items classified (MUST, FIX, NICE, IDEA, DECISION), record inconsistencies, release readiness |
| 2026-11-22 | [Wave 7 review](2026-11-22-wave7-review.md) | Independent review of the event core: differential fuzz against the old CallbackHandler, call-site equivalence; 5 findings fixed in `0f5bf77` |
| 2026-11-22 | [Event flows audit](2026-11-22-event-flows-audit.md) | The event and execution system after Wave 6 by layer, the registry's declarations (49 of 293), the examples under each model, the call-id probe; 13 findings mapped to FLW ideas |
| 2026-11-22 | [Event handling](2026-11-22-event-handling.md) | CallbackHandler, typed events and legacy `onX`: how each works, where they overlap, defects E1–E11 with probes |
| 2026-11-22 | [Wave 6 verification](2026-11-22-wave6-verification.md) | Independent gate, records and browser check of the events and execution wave |
| 2026-11-19 | [Improvements ledger](2026-11-19-improvements-ledger.md) | What happened to each proposal in the 2025 automated wishlists |
| 2026-11-19 | [Fork inventory and gap analysis](2026-11-19-fork-inventory.md) | Every subsystem: maturity, overlaps, unify or expand candidates, risks |
| 2026-11-19 | [PR #5 (Wave 0) review](2026-11-19-wave0-pr5-review.md) | Independent check of the Wave 0 safety branch, including the runner script-node finding |
| 2026-11-19 | [Upstream issue triage](../memories/research/2026-11-19-upstream-issue-triage.md) | 50 upstream defects checked against this fork |
| 2026-11-18 | [Repository review](../plans/2026-11-18-repo-review-and-roadmap.md) | Bugs B1–B15 and P0 items, with a phase plan |
