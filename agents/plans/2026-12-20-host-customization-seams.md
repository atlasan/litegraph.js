# Host customization seams found by the nunuStudio editor refresh

> **Date** 2026-12-20 · **Kind** plan · **Status** done · **Base** `LG/dev` @ `ad8cfdeb`

nunuStudio vendors `litegraph.mini.js` and on 2026-12-20 started loading the bundled editor extensions in its graph editors. Doing so exposed four places where a host can only get the behaviour it needs by working around LiteGraph. This plan proposes the LiteGraph side of each, so the host can drop its workaround instead of keeping it.

## Context

- The host has two kinds of graph canvas on one page: script graphs (no `filter`) and Shader Graph materials (`graph.filter = "shader"`).
- It uses the ESM core bundle (`build/litegraph.mini.js`) for both the runtime and the editor. Extensions must stay out of the runtime.
- The open host workarounds that already have workstreams (A1–H) are in the [host runtime contract](2026-12-07-host-runtime-contract.md). This plan adds only the new findings.
- Related ideas: X-12 (settings profiles), X-22 (canvas interaction hooks), CFY-48 (key-binding conflicts), CFY-52 (late extension loading), WGS-04 (scene object drag).

## Findings and proposals

| # | Finding | Host workaround it forces | Proposal |
|---|---|---|---|
| H1 | **Quick nodes ignore the node filter.** `placeQuickNode` (keyboard_helper) only checks that the type is registered. The search box, palette and canvas menu all honour `canvas.filter \|\| graph.filter`. Hold-a-key-and-click in a filtered graph places a node the graph does not accept. | The host would hide the quick keys with a capture-phase `keydown` listener on its Shader Graph tab. | **Bug fix.** Skip types whose `filter` differs from the canvas/graph filter, through the same check as `palette.js` (`(ctor.filter ?? null) === (graph?.filter ?? null)`). Optionally let `LiteGraph.Canvas.QuickNodes` take a map per filter: `{"": {...}, "shader": {...}}`. |
| H2 | **No ESM entry for the extensions.** They exist only inside the `full` bundles, which also carry `litegraph-editor.js` and a second copy of the core. Their sources import `../litegraph.js`, `../linkconnector.js` and `../subgraphdefs.js`. | The host's sync script copies `src/extensions/*.js` and rewrites their imports to `../litegraph.mini.js`. | Build `build/litegraph.extensions.js` (and `.mini.js`), an ES module that imports `LiteGraph`, `LinkConnector` and `SubgraphDefs` from `./litegraph.js` / `./litegraph.mini.js` and exports one registration function per extension, with no registration as a side effect. Export `registerBundledExtensions({only, except, canvas})` from the module (the core does not know the extensions), and add a package `exports` entry. |
| H3 | **Selection changes carry no cause.** Right-clicking a node selects it before the menu opens. A host that mirrors the graph selection into its own (scene) selection cannot tell this apart from a real selection. | The host watches `pointerdown` with `button === 2` in the capture phase and ignores the next `onSelectionChange` in a microtask. | Pass a reason with `selection-changed` and `onSelectionChange`: `{reason: "pointer" \| "context-menu" \| "keyboard" \| "api"}`. Keep the first argument as it is. |
| H4 | **No highlight without selection.** A host that wants the opposite direction (object selected in the scene → its nodes in the graph) can only select those nodes, which takes over the user's graph selection. | None yet. This is the next host feature, and the host should not draw its own overlay. | `canvas.setHighlight(owner, nodeIds, {style})` and `canvas.clearHighlight(owner)`. Owners stack, the highlight is drawn by the core, it is not saved, and it does not change the selection. Add an optional `canvas.revealNodes(ids)` that pans to them, as Jump does. |

## Scope

- In: H1 to H4, their declarations in `litegraph.d.cts`, and docs (`docs/guide.md`, `docs/settings.md` for H1).
- Out: per-canvas settings profiles in general (X-12 covers them). H1's per-filter map is a narrow alternative to them.

## Steps

| # | Step | Acceptance check |
|---|---|---|
| 1 | H1: filter check in `placeQuickNode`. Optionally, a QuickNodes map per filter. | Jest: a graph with `filter = "x"` and the default map places nothing. A per-filter entry places a node of its type. |
| 2 | H2: extensions ESM build, `registerBundledExtensions`, `exports` entry. | `check:types` passes. Browser smoke: the mini core plus the extensions module registers all extensions once and attaches to new canvases. |
| 3 | H3: selection reason. | Jest: right-click on an unselected node gives `reason: "context-menu"`. Click gives `"pointer"`. Existing listeners still receive `selected_nodes`. |
| 4 | H4: highlight API. | Jest and browser: a highlight survives a selection change. `clearHighlight` removes only its owner's highlight. Nothing is serialized. |

## Host follow-up (nunuStudio)

Once each step lands in `LG/dev`, the host makes these changes:
1. Drop its Shader Graph quick-key guard (H1).
2. Replace the import rewriting in `scripts/sync-litegraph.mjs` with a copy of the extensions module (H2).
3. Drop the `openingMenu` capture in `LiteGraphEditor.js` (H3).
4. Build scene → graph highlighting on H4.

All four are done in nunuStudio [`6c5dec05b`](https://github.com/atlasan/nunuStudio_LiteGraph/commit/6c5dec05b89111af3b8e5812594527c29bd81043) and aligned with `LG/dev` in [`af3de9adb`](https://github.com/atlasan/nunuStudio_LiteGraph/commit/af3de9adb8999f37d2cca8120b1a3b4344df218f). The host checks are listed in the History entry for the merge, below.

## Risks and open questions

- H2: should `registerBundledExtensions` keep the current side-effect registration for the `full` bundles? Recommended: yes, the full bundles call it themselves.
- H3: should the reasons be an open set? Recommended: a documented closed set, with `"api"` as the default.

## History

- 2026-12-20: proposed from the nunuStudio editor refresh to `ad8cfdeb`.
- 2026-12-20: accepted and implemented on `LG/dev_host_customization` (user request). Done as planned, with three changes:
  - `registerBundledExtensions` is exported from the extensions module, not set on `LiteGraph`.
  - There is no `"undo"` reason: undo changes the graph, and selection changes that follow are labelled `"api"`.
  - The extensions module is browser ESM only, with no CommonJS output.
- 2026-12-20: merged into `LG/dev` as `78c9ac6c` (`npm run check` passed on the same tree at `3132ba32`: Jest 1907, integration 247, build artifacts 14, browser smoke 46/46, execution parity 5/5). The host vendors that build, with byte-identical bundles, at [`af3de9adb`](https://github.com/atlasan/nunuStudio_LiteGraph/blob/af3de9adb8999f37d2cca8120b1a3b4344df218f/source/lib/litegraph/README.md). There, the LiteGraph and Shader Graph e2e specs pass (100/100), and the editor was checked by hand. The paired `host-seams-2026-12-20` tags cross-link both repositories.
