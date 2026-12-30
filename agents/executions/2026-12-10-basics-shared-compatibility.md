# Basics and shared compatibility fixtures

> **Date** 2026-12-10 · **Kind** execution · **Status** verified (P0 slice) · **Base** `LG/dev` @ `15a53431` plus the existing uncommitted compatibility review records · **Plan** [Node-base compatibility consolidation](../plans/2026-12-10-node-base-compatibility-consolidation.md)

Implemented the first proposal slice: a historical Basics workflow corpus and shared editor compatibility tests. Kept the node-base correctness fixes and the parallel host seams/pack flavours. A failing new test justified one small runtime correction in Details history bookkeeping. Changes remain uncommitted.

## Changes

| Deliverable | What it establishes |
|---|---|
| [Historical corpus](../../test/fixtures/node-base-compatibility/README.md) | Five minimal documents serialized by `c19e52f4`, before the implementation, plus one explicitly adapted old Watch alias document. Source fingerprints guard explicit regeneration. All six regenerated JSON files matched the fixtures in the working tree byte for byte. |
| [Basics compatibility suite](../../test/node-base-compatibility.test.js) | Historical port/link IDs, names, order, modes, positions and sizes survive JSON reopen. Connected null/undefined/falsy inputs preserve saved fallbacks; persistent arrays initialize correctly and keep mutations transient. Script retains the old output C/link while an appended input C works through undo/redo and legacy/ancestors execution. Permissions continue to reject disabled/stale code. |
| File workflows in that suite | Relative URLs remain URLs. Native drops persist only the filename/blank URL, prompt for a new drop after reopen, accept wired overrides without overwriting metadata, and accept a new drop. Queued work cancels on stopped removal/clear and on a running-to-stopped transition. Saving a pending decoder does not refetch; reopened graphs own separate requests, and an obsolete ignored-abort completion cannot settle the replacement. Runtime completion creates no document edit; a successful result survives ordinary stop/start. |
| Console and Watch workflows | Absent Console payload settings keep historical arguments; payload opt-in survives reopen. Saved text/tree display properties and geometry survive switching, undo/redo and migration. Cycles/accessors are inspected safely through real wired data. Old Watch aliases migrate once without dropping links. |
| [Shared edit suite](../../test/shared-edit-compatibility.test.js) | Canvas widget, property dialog and Details agree on accepted normalization/veto/no-op and single undo/redo. Programmatic setters keep their return/history contract. Details drag previews record one accepted edit, or none if every proposed value was rejected/normalized back. |
| [Details correction](../../src/panels.js) | Details previously created two extra revisions/history entries for a normalized no-op and a veto. Private property commits now compare accepted values around the existing setter, and panel edit/preview/commit bookkeeping honors an explicit unchanged result. Existing before/after hooks, the setter's public return and property-event timing remain intact. Accepted previews still commit as one gesture. |

Updated guide/development references, CHANGES, roadmap and the codebase map. The original dated audit/proposal remain historical records; this execution and the living indexes record P0 progress.

## Verification

| Check | Result |
|---|---|
| New focused suites | **24/24 passed**, two suites, no generated expectation snapshots |
| Required `npm run check`, initial sandboxed run | Lint, all 12 builds, strict declarations/export parity, **91 Jest suites / 1,566 tests / 46 snapshots passed**. The command stopped at integration in the restricted environment. A direct localhost probe reproduced `listen EPERM`. |
| Full integration rerun with required local socket/subprocess access | Passed without skipping tests or increasing timeouts; no runtime/test changes made to obtain the retry. |
| `npm run check:build` and `npm run check:classic` | Passed after integration; package artifacts/entries and classic globals, graph execution and shader compilation checked. |
| `npm run check:browser` with an installed Firefox executable and `LG_BROWSER_SMOKE=require` | **38/38 passed**, Firefox 162.0 |
| `npm run check:execution-parity -- --if-browser` with Firefox required | **5/5 passed**, browser and Node |
| Fixture regeneration, JSON, script syntax, documentation links and `git diff --check` | Passed |

The full gate stages were completed in order after the sandbox restriction was identified; the initial sandboxed `npm run check` command itself did not exit successfully. No clean-commit local CI was run because no commit/integration was requested. Builds updated ignored local output only; tracked milestone bundles were not refreshed.

Reproduce focused acceptance:

```sh
npm test -- --runInBand test/node-base-compatibility.test.js test/shared-edit-compatibility.test.js
```

The corpus README documents portable historical regeneration. Run `npm run check` in an environment permitting its local server/browser/subprocess fixtures. `LG_FIREFOX` can select an installed executable; `LG_BROWSER_SMOKE=require` prevents a silent browser skip.

## Boundaries and next work

This completes bounded P0 Basics/shared acceptance, not every item in the proposal. The corpus deliberately retains legitimate old contracts while asserting necessary fixes, rather than snapshotting every former answer. DOM editor checks use jsdom; the existing real-browser suite ran separately. No new physical-device, clipboard-permission or external-host acceptance is claimed.

Supported WebRTC helpers, safe remote decoders, Gamepad aliases and retained-result/session policy decisions remain the proposal's next slices. The separate shader work, host seams and pack flavours were preserved. No new compatibility profile, execution mode, public setter or node-slot migration was introduced.
