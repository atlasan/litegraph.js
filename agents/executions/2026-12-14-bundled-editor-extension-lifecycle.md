# Bundled editor extension lifecycle

> **Date** 2026-12-14 · **Kind** execution · **Status** verified in the working tree · **Base** `LG/dev` @ `19c47ec8`

The bundled editor pilot adds live activation for Auto Connect, Quick Connect and Graph Status. Each extension can own shared registrations, graph listeners, and canvas contributions independently.

## Changes

- The extension registry tracks editor activation separately from graph and canvas lifetimes. Two views share one graph contribution, and a host can explicitly retain a graph scope without a view. Partial activation rolls back its contributions.
- Auto Connect cancels its pending click on deactivation, canvas disposal, graph switch, Escape, or graph configuration. It rechecks graph ownership and editability before committing one undoable edit.
- Quick Connect uses the canvas's single-claim link-release action. An earlier claim wins, an unavailable action can fall back, and a drag owned by the canvas can finish after the extension is switched off.
- Graph Status uses a shared graph observer to invalidate its viewport elements. Switching graphs or ending a viewport contribution closes its menu and clears its hit region.
- The Options and Keyboard Shortcuts panels use the existing settings and command layers. Deactivation preserves a saved remap and reveals an eligible default. An explicit unbind stays in effect.

## Verification

| Check | Result |
|---|---|
| Focused Jest suites | 82 tests and 18 snapshots passed across platform, menus, pointer gestures, node pin, canvas lifecycle, and hook order. An additional targeted test passed for activation from stored settings. |
| `npm run check:browser` with `LG_BROWSER_SMOKE=require` | 39/39 Firefox scenarios passed, including live editor switches, shortcut fallback and restoration, and one-step Auto Connect undo. |
| `npm run check` with `LG_BROWSER_SMOKE=require` | Passed on Linux with Node 22 and Firefox 162. Lint, 12 bundles, strict declarations, 1,654 Jest tests, 224 integration tests, the package and classic-script checks, 39 Firefox scenarios, and five browser/Node execution parity cases passed. |

## Follow-up

Independent graph and viewport switches, workflow persistence, additional embedders, and broader panel and overlay migration remain follow-up work. [Roadmap](../plans/roadmap.md#bundled-editor-extension-lifecycle-track)
