# Diagnostics store (C4)

> **Date** 2026-12-22 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `6453dd20` · **Plan** [host runtime contract](../plans/2026-12-07-host-runtime-contract.md) row C4, item M8 of the [merged priorities](../plans/2026-12-22-merged-priorities.md)

`graph.diagnostics` on `LG/dev_diagnostics_store`, paired with nunuStudio `nunu_diagnostics_store`. One store per root graph collects a document's problems and notes for a host's diagnostics bar. It is additive and canvas-free (`src/diagnostics.js` imports only `packs.js`), and nothing is collected until a host first reads `graph.diagnostics`.

## Changes

| Part | LiteGraph | nunuStudio |
|---|---|---|
| Store | `GraphDiagnostics`: entries `{id, code, severity, source, path, message, fix?, count}` plus `node`, `nodes`/`paths`, `key`, `data`; `report`, `clear(source, filter)`, `remove`, `list(filter)`, `counts`, `nodeOf`, `toJSON`, `dispose` | The bar renders `list()` and follows `diagnostics-changed` |
| Event feeds | `node-error` (fix "Clear fault" for an isolated node), `event-dropped` (per node and reason, counted; reason `mode` not kept), `load-report` and the links `configured` dropped (`load`) | `loadIssues` and the dropped-link listener deleted; repairs reported into `load` |
| Providers | `setProvider`/`refresh`; built in `missing-nodes` (fix when the type or its replacement is registered), `execution` (block reason, `checkExecution`), `capabilities` (one `info` per missing capability per document) | `hostDiagnostics` is the `nunu` provider: behavior, bindings, `operationError`, legacy model (its button is now the entry's fix), "Uses X" notes |
| Clearing | Providers replace their entries; `clearFault`/`clearFaults`, `start`, node removal and a new document clear the event entries; undo and redo keep `load` | `getDiagnostics` is a one-line read of the store (existing suites and the Proving Ground generator call it) |
| Cost | Repeat reports only count. Providers rerun after `graph-changed`/`execution-model-changed` only when someone listens to `diagnostics-changed` (once per microtask), else on the next read; never per step. `diagnostics-changed` at most once per microtask. `start` and `clearFault` add one optional-chained call. | Play clones and spawned scripts carry the store's listeners but never run providers unless read |

Also: `_diagnostics` joins `LGraph.HOST_RUNTIME_FIELDS`; one `build.py` line (after `execution.js`); types appended to `src/litegraph.d.cts` (plus `LGraph.diagnostics` and the `diagnostics-changed` event row); regenerated `docs/callbacks.md`; guide section in "Hosting a graph in an engine"; CHANGES; roadmap track; codebase map.

Node property changes do not rerun providers: nodes may call `setProperty` every step. Hosts call `refresh(source)` for causes the graph does not see (nunuStudio does on each bar update).

## Verification

| Check | Result |
|---|---|
| `test/diagnostics.test.js` | 16 tests pass: no store until read, report/count/clear, coalesced event, `toJSON`, each feed and provider, fixing a cause clears its entry, lazy providers, failing provider |
| Related Jest suites (`host-runtime`, `packs`, `graph-loader`, `execution*`) | 286 pass |
| `python3 build.py`, `node tools/check-types.mjs`, `eslint src` (changed files) | Pass; the CJS core bundle exports `GraphDiagnostics` and reports an unavailable model headless |
| nunuStudio editor by hand (`webpack serve`, port 8473, this worktree), `legacy-litegraph.isp` | Clean graph: no entries. Adding an unbound Scene Object shows its warning in the bar; binding it clears it. A throwing node under `isolate` shows its error live with **Clear fault**; clicking it clears the entry. Removing the bound scene object adds "refers to an object that is not in this scene"; restoring it clears it. No new console errors |
| nunuStudio syntax (`node --check` as modules) on the two changed files | Pass (the repo's eslint parser fails on optional chaining in these files, as on base) |
| `bun run check` (uncommitted tree, on the coordinator's go) | Pass: lint, 14 build artifacts, types, Jest 114 suites / 1987 passed (2 todo), node:test 250/250, browser smoke 46/46, execution parity 5/5 |
| nunuStudio Playwright `--project=current --workers=2 test/e2e/litegraph test/e2e/shader`, port 8475 (server confirmed to serve the `nunu_diagnostics_store` worktree) | 144/145 in 16.4 min. Only `shadertexture.spec.mjs:819` fails, the known baseline failure (also on rc.4 and older vendors). Graph Proving Ground: all four specs pass, including "proves every system, stops cleanly and reopens" and the published runtime |
| `npm run ci:local -- 774595be` | `Local-CI: pass 774595b node22.23.4 jest 1987/1989 int 250/250 browser 46/46 execution parity 5/5 snapshot ok`. At the merge, `GraphDiagnostics` joins the headless export list (`src/litegraph.headless.d.cts`), which M6 added meanwhile |

## Left open

- An editor view of the store (an extension, behind a setting with a tooltip). Not built: the brief made it optional, and the core change is useful without it.
- C1 `validate` errors should report into the store when reference kinds land.
- nunuStudio's "Uses X" notes and LiteGraph's missing-capability notes can both name one capability; they say different things (uses, lacks), so both stay.
