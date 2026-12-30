# M4: activity link style and menu item ids

> **Date** 2026-12-22 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `25d5b6e4` · **Plan** [merged priorities, M4](../plans/2026-12-22-merged-priorities.md); rows E1 and D2 of the [host runtime contract](../plans/2026-12-07-host-runtime-contract.md)

Branch `LG/dev_link_activity_menu_ids`. The core gains a built-in, opt-in `activity` link style (E1) and stable ids for the canvas and node menu items with `LiteGraph.menus.hide` (D2). nunuStudio (`nunu_link_activity_menu_ids`) drops its `renderLinkPath` override, its `link._last_time` sampling and `link_styles = []` in the Live Graph, and its English label filter in the Shader Graph.

## Changes

- **E1, `activity` link style** (`src/linkrender.js`). A link is drawn in `LiteGraph.Canvas.LinkActivity.Color`, one unit wider (at least 2 screen pixels), for `.Duration` ms (500) after an event passed through it or its value changed. While the graph runs, a link carrying `true` stays lit (`.HoldTrue`).
  - **Turning it on:** the setting `LiteGraph.Canvas.LinkActivity` is off by default and on at the High quality level (`addQualityOptions`). Alternatively, `activity` can be listed in `canvas.link_styles` or `LiteGraph.Canvas.LinkStyles`.
  - **Replaces the white event pulse:** while activity applies, `drawConnections` skips the old pulse. `draw()` keeps redrawing the background until the last highlight has faded.
  - **Clock-agnostic:** the graph's stamps (`last_update_time`, `_last_trigger_time`, `link._last_time`) are compared only with their previous values, and every duration runs on the drawing clock. This works for nunuStudio, which swaps `LiteGraph.getTime` to engine time during `runStep`, and for per-graph host clocks (M3's A1). A first version that compared stamps with the drawing clock showed no pulse in nunuStudio; its `input-monitor` starter caught it.
  - **No execution writes:** events already stamp `link._last_time`. Data links are sampled per canvas by comparing `canvas.getLinkActivityValue(link)` (default `link.data`) with the previous redraw, in a `WeakMap`.
  - **Cost:**
    - Setting off and style not listed: nothing per link beyond one frame-counter compare in `resolveLinkStyle`.
    - On, with a stopped graph: the style is asked once per frame and returns before reading the link.
- **`link.last_time`** (`src/llink.js`): a read-only getter for the event stamp, the public name in row E1.
- **Settings** are defined by `LinkStyleRegistry.defineSettings(LiteGraph)`, which is called with one line from `src/litegraph.js` (a file M3 owns; there is a note in the coordinator folder). The generated `docs/settings.md` lists them.
- **D2, menu item ids** (`src/lgraphcanvas.js`, `src/menus.js`, `src/contextmenu.js`):
  - **Built-in items:** every built-in item of the canvas menu, the node menu and their fixed submenus has an `id` (`canvas.add-node` … `node.remove`, listed in the guide). Labels and callbacks are unchanged.
  - **Contributed items:** a `{command}` item takes the command id unless it gives one.
  - **Hiding:** `menus.hide(ids, {canvas})` returns a disposer and is counted, so overlapping hides undo independently. `isHidden(id, canvas)` asks. `filterHidden(options, canvas)` runs inside `contribute` and drops the separators a removal leaves doubled.
  - **DOM:** the menu element carries `data-menu-id`.
- Types (`src/litegraph.d.cts`), guide (*Links and the view*: link activity, menu item ids with the id table, quality table row), CHANGES (Unreleased), roadmap, codebase map.
- Tests: `test/link-activity-menu-ids.test.js`, 16 cases.

## Verification

| Check | Result |
|---|---|
| Jest, new suite | 16/16 (activity on/off, fading, data pulses, HoldTrue, host clock behind and ahead of the drawing clock, no link reads while stopped, legacy pulse replaced, ids, hide per canvas and global, separators, `data-menu-id`) |
| Full Jest (before the clock fix) | 111 suites, 1,927 passed, 2 todo |
| `bun run bench:draw --base v0.18.3-rc.3`, back to back, Firefox, 900 nodes / 1,189 links / 119 reroutes | within budget, back to back; see below |
| nunuStudio `test/e2e/litegraph` + `test/e2e/shader*` (parallel, load 11→30) | 60 passed, 85 failed; 124 of the error lines were the 60 s test time limit |
| Same failures, 1 worker | 76 passed; second pass on the remaining 9: 7 passed. Left: `shadertexture.spec.mjs:819` (known baseline failure) and `litegraph-starters` `input-monitor` (a real regression, below) |
| After the clock fix: `input-monitor` alone | 2/2 passed |
| After the clock fix: `test/e2e/litegraph`, 2 workers | 55/55 passed (4.3 min) |
| `bun run check` (after the clock fix) | pass: lint, 12 builds, types, Jest 111 suites / 1,929 passed / 2 todo, integration 247/247, browser smoke 46/46 (Firefox 162), execution parity 5/5 |
| Manual, nunuStudio editor (served from the M4 worktree) | **Input monitor** starter, Run, Graph Debug: pressing W lit the links that carried the key in `#75f8c6` (15 of 74 sampled frames during the presses), with no link labels; none remained 1.5 s later. New **Shader Graph** asset, right-click on its canvas: **Add Shader Node** first (id `canvas.add-node`), no Search, Insert subgraph or Convert selection to subgraph; every entry carries `data-menu-id` |

### Draw bench

Each value is the fastest redraw in ms. **vs core** is the ratio to the core-only case at the same zoom; the budget is 1.25×.

Final pair (after the clock fix, load average 5.1–5.8; head first, then base):

| Case | Zoom | Base `25d5b6e4` ms | vs core | Head ms | vs core |
|---|---|---|---|---|---|
| rc.3 core | 0.35 | 18.6 | 0.91 | 20.8 | 1.09 |
| core | 0.35 | 20.4 | 1.00 | 19.0 | 1.00 |
| core + extensions | 0.35 | 18.2 | 0.89 | 18.4 | 0.97 |
| core + extensions + reroutes | 0.35 | 19.4 | 0.95 | 22.4 | 1.18 |
| rc.3 core | 1 | 25.4 | 1.09 | 24.6 | 1.05 |
| core | 1 | 23.4 | 1.00 | 23.4 | 1.00 |
| core + reroutes | 1 | 26.6 | 1.14 | 25.8 | 1.10 |
| core + extensions | 1 | 26.8 | 1.15 | 28.2 | 1.21 |
| core + extensions + reroutes | 1 | 25.4 | 1.09 | 26.2 | 1.12 |

Both runs are within the budget. Two earlier pairs agree:
- Before the fix, at load 6–8.6: base max 1.13×, head max 1.16×.
- After the fix, at load 4.7–8.7: base had one case at 1.27× (core + extensions at 0.35), head max 1.18×. Head core at zoom 1 measured 34.2 ms in that pair, against 30.2 ms for rc.3 core in the same run; the final pair re-measured it at 23.4 ms, equal to base.

**The closest case, `core + extensions` at zoom 1 (1.21× in the final pair).** `LinkActivity` is off there, as in every bench case: the bench sets no setting. To rule out the per-frame `_linkActivityOn()` call and the compare, the whole bench ran 3 more times, alternating head and base at load 3.4–6.5:

| Run | Head core + ext ms | Head core ms | Base core + ext ms | Base core ms |
|---|---|---|---|---|
| 1 | 23.2 | 27.4 | 24.6 | 66.6 (outlier) |
| 2 | 24.8 | 23.6 | 24.2 | 23.8 |
| 3 | 21.8 | 24.6 | 22.4 | 22.2 |

The head medians (23.2 ms with extensions, 24.6 ms core) do not differ from base (24.2 ms with extensions, 23.8 ms core); the spread across runs is about 3 ms either way. The 1.21× was a slow sample.

Two earlier runs at load averages of 26 to 39 were not usable: the unchanged base itself went over budget, and identical cases swung 2–3× between runs.

## Left open

- `npm run ci:local -- 22aa39aa`: `Local-CI: pass 22aa39a node22.23.4 jest 1929/1931 int 247/247 browser 46/46 execution parity 5/5 snapshot ok`.
- After M3's A1 (`graph.setClock`) merges, nunuStudio's clock swap goes away; the activity style does not depend on either.
- The host runtime contract's E1 and D2 rows can be marked done when the coordinator merges this branch.
