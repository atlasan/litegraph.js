# Platform follow-ups collected from earlier records

> **Updated** 2026-12-02 · **Kind** idea area · **Status** living · **Base** `LG/dev` @ `00df4e7a` plus working-tree editor fixes

These IDs came from the [capability audit on the priority-refresh branch](https://github.com/atlasan/litegraph.js/blob/f8381078c70d2ca0a06071434e5bc819fd0c452c/agents/audits/2026-11-25-capabilities-and-gaps.md). The [current priority review](../../plans/2026-11-27-pipeline-priority-review.md#proposal-audit-and-delivery-order) follows changes since the audit.

| ID | Work and first acceptance check | Status |
|---|---|---|
| HMD-08 | Fit opened examples and keep narrow-canvas controls readable. | Implemented: guide docking, framing and minimum readable zoom; [verification](../../executions/2026-12-02-example-workability.md). Opening a demo resets its view; restoring intentional saved example views remains a follow-up. |
| X-14 | Show mixed values across selected nodes, groups and reroutes. Apply one shared edit in a single undo step. | Done ([record](../../executions/2026-12-30-tool-panels-and-trace.md)). |
| X-15 | Give graph tabs separate identity, dirty state, draft and resource ownership. Test switching and teardown. | Deferred. |
| X-16 | Prove per-item inputs, outputs and cleanup for a graph map using one saved subgraph definition. | Candidate. |
| X-17 | Define conflicts and undo for live linked-subgraph synchronization across instances. | Candidate. |
| X-18 | Add optional IO rails that use stable saved subgraph slot IDs. | Candidate. |
| X-19 | Convert a widget and input slot in the editor while preserving the type, fallback, connections and undo. | Candidate. |
| X-20 | Define name scope and diagnostics for virtual links, then round-trip a fixture. | Deferred. |
| X-21 | Define remote pack provenance, compatibility and an explicit install step. | Deferred. |
| X-12 | Settings files: validated `toJSON` / `load`, editor Export / Import, a startup file; profiles later ([card](../cards/X-12-settings-files-and-profiles.md)). | Done: files in R5c, profiles on 2026-12-30 ([record](../../executions/2026-12-30-tool-panels-and-trace.md)). |
| X-22 | Canvas interaction hooks for extensions: press handlers, link-drag keys, drop targets, menu providers, overlays ([card](../cards/X-22-canvas-interaction-hooks.md)). | Planned as R5b.1 ([plan](../../plans/2026-12-19-reroutes-extension-and-settings-files.md)). |
| DEV-07 | Generate hook/event tables and issue one-time compatibility diagnostics. | Delivered in [Wave 7f](../../plans/roadmap.md#wave-7-event-integration-done). |
| DEV-08 | Consolidate the tester controllers with progress, cancellation and cleanup coverage. | Housekeeping, N-3. |
