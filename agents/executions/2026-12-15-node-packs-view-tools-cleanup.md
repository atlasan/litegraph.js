# Node Packs and View Tools cleanup

> **Date** 2026-12-15 · **Kind** execution · **Status** verified in the working tree · **Base** `LG/dev` @ `0bd395c1`

Node Packs and View Tools use the bundled editor's live switches and the existing per-canvas extension scopes to clean up their report panels and minimaps.

## Changes

- The missing-nodes report has one panel per canvas. Closing the panel releases its graph and canvas listeners and its replacement action. Changing graphs, replacing the document, closing the canvas, or disabling Node Packs closes the corresponding report.
- View Tools tracks the minimap it opens on each canvas. Disabling View Tools removes those instances and preserves the saved visibility preference. Directly opened host minimaps keep their canvas ownership.
- A minimap switches graph subscriptions as soon as its viewport changes graphs. Disposal removes its DOM and subscriptions, cancels its pending redraw and prevents retired callbacks from scheduling another frame.

## Verification

| Check | Result |
|---|---|
| Focused Jest suites | 72 tests passed across packs, link view, platform, and canvas lifecycle |
| `npm run check` with `LG_BROWSER_SMOKE=require` | Passed on Linux with Node 22 and Firefox 162. Lint, 12 bundles, strict declarations, 1,656 Jest tests, 224 integration tests, the package and classic-script checks, 40 Firefox scenarios, and five browser/Node execution parity cases passed. |
| Bundled editor | Opened a real missing-nodes report and closed it with the Node Packs switch. Opened the minimap with Alt+M, disabled View Tools, and restored the minimap through the saved preference on re-enable. |
