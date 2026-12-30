# M6: headless entry

> **Date** 2026-12-22 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `6453dd20` · **Plan** [merged priorities](../plans/2026-12-22-merged-priorities.md), item M6 (roadmap priority 3, 0.19 step 7)

`@litegraph/litegraph/headless` loads and runs saved graphs without a canvas, DOM or editor module, in ESM and CommonJS, with its own declarations. The bundle is the core file list from `build.py` minus `HEADLESS_EXCLUDED`, plus the node families that only compute. The other entries keep their files, exports and behaviour. Built on `LG/dev_headless_entry`.

## Changes

| Area | Change |
|---|---|
| `build.py` | One block after `js_files_lists`: `HEADLESS_EXCLUDED` (contextmenu, curveeditor, dragandscale, canvaspointer, linkconnector, lgraphcanvas, widgets, panels, searchbox, linkrender, minimap), `lib_headless_nodes_files` (base, events, math, math3d, strings, logic, objects) and the `litegraph.headless.js` entry. The headless list is derived from `lib_js_files`, so a new core module (M8's `diagnostics.js`, for one) joins it unless it is excluded |
| `src/litegraph.js` | `initialize`, `setupPlatform`, `registerWidgetType` and `closeAllContextMenus` read the excluded names with `typeof`. Where they are undeclared (only in the headless bundle), `LGraphCanvas`, `DragAndScale` and `ContextMenu` stay null, `widget_types` and `panel_editors` are empty, link routers and styles are not set up, and `registerWidgetType` logs at debug level and registers nothing. In every other build the names are declared, so nothing changes |
| `src/lgraph.js`, `src/lgraphgroup.js` | `attachCanvas` guards `instanceof LGraphCanvas`; a new group's colour reads `LGraphCanvas?.node_colors` |
| `src/valuetypes.js`, `src/widgets.js` | `evaluateMathExpression` moved to `valuetypes.js`, which no longer imports `widgets.js`; `widgets.js` imports it from there. The bundles export it as before; `test/widgets.test.js` imports it from its new module |
| `package.json` | Export `./headless` (import/require with types), the two artifact paths, the two declarations in `files` |
| `src/litegraph.headless.d.cts`, `.d.ts` | The bundle's 49 named runtime exports (the ESM adds `default`), and `LiteGraph` typed as `HeadlessLiteGraph`: the canvas-side members are `T \| null`, because a canvas bundle loaded in the same realm shares the one `LiteGraph` |
| `tools/check-types.mjs` | Export parity for `src/litegraph.d.cts` against `build_node/litegraph.core.cjs` (`./core` under `require`, not checked before) and for both headless declarations |
| `tools/types/consumer.mts`, `.cts` | Strict consumers import `./headless` both ways: load, set a clock, step, and a `@ts-expect-error` for using the nullable `LGraphCanvas` |
| `tools/check-build.mjs` | `./headless` in the ESM/CJS subpath loop. The headless bundles may contain no class exported by a `HEADLESS_EXCLUDED` module (read from `build.py`). They load with `LGraphCanvas`/`ContextMenu` null and no widget types, add a widget, step and serialize |
| `tools/fixtures/headless/` | `clock-graph.json` (time, ×2, running total, and a subgraph whose inner time drives its output, stepped by the host), `run.mjs` (loads it with `configureValidated`, `setClock`, 12 × `step()` at 125 ms, prints every output per step through `visitNodes` and `getOutputValue`), `clock-graph.expected.jsonl` |
| `tools/tests/headless-entry.test.mjs` | The fixture gives the golden lines from the headless ESM and CJS bundles and from `litegraph.cjs` and `litegraph.full.js`, one process per bundle; the golden lines follow the host clock (first step dt 0, then 0.125 s), and the inner graph reads the same timing |
| Docs | Getting started (entry row, "Without a canvas"), architecture (14 bundles, exports), development (entry table, `check:types` and `check:build` rows), compatibility, AGENTS/README/template build count, CHANGES Unreleased, roadmap, codebase map |

The runner stays on `litegraph_nodejs.full.cjs`. Adopting the headless entry there is not trivial. The runner needs the Node-only families (`sys`, `process`, network servers), which the headless bundle leaves out. Also, `bundlePath` falls back to the tracked snapshot, which has no headless files until the next milestone. Runner security is untouched.

## Verification

| Check | Result |
|---|---|
| `python3 build.py` | 14 bundles + 2 extension modules; headless ESM 50 exports, CJS 49, 109 node types under Node |
| `bun run check:types` | Pass, including the three new parity checks and the consumers |
| `bun run check:build` | Pass: 16 artifacts. Negative control: the same class pattern finds `LGraphCanvas` in the core bundles and not in the headless ones |
| `node --test tools/tests/headless-entry.test.mjs` / `bun test --isolate` | 5/5 on both |
| Jest, targeted: widgets, valuetypes, automatic-input-widgets, math-widget-bindings, groups-history, groups-ux, canvas-lifecycle, initialization, host-runtime | 148 tests pass |
| `bun run check:classic`, `eslint src --quiet` | Pass |
| `bun run check` (uncommitted tree on `6453dd20`) | Pass: lint 0 errors, 14 builds, types, Jest 113 suites / 1971 passed (2 todo), node:test 255/255, check:build 16 artifacts, classic, browser smoke 46/46, execution parity 5/5 |
| `npm run ci:local -- 45671037` | `Local-CI: pass 4567103 node22.23.4 jest 1971/1973 int 255/255 browser 46/46 execution parity 5/5 snapshot ok` |

## Left open

- The tracked snapshot (`build/`, `build_node/`) gets the headless pair at the next milestone build. Until then the `./headless` export resolves only in the local build and in packed releases.
- `events/timer` ticks on every step when its time lands exactly on a multiple of the interval: `time %= interval` gives 0, and 0 counts as the first tick. It always happens at the start under a host clock, whose first step has dt 0. That is why the fixture does not use the timer. Follow-up for the node owner.
- The headless set has no widget classes. A host that wants widget value clamping or coercion without drawing would need those split from the drawing code.
