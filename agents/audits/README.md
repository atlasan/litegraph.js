# Audits

Dated reviews of the code at a stated commit. Each audit records what was true when it was written. Later fixes are noted at its top or in its **Since** column; current status lives in the [roadmap](../plans/roadmap.md). New audits start from the [audit template](../_templates/audit.md).

| Date | Audit | Scope |
|---|---|---|
| 2026-12-07 | [Watch authoring review](2026-12-07-watch-authoring.md) | Tree snapshots, branch handling, redraw, and legacy migration |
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
