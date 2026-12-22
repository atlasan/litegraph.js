# Merged priorities: LiteGraph and nunuStudio, must-haves and quality of life

> **Date** 2026-12-22 · **Kind** plan · **Status** proposed · **Base** `LG/dev` @ `cfcd2f58`

One ordered list for the next work in both repositories. It merges four sources and reclassifies them as must-haves (correctness, compatibility, release) and quality of life (everyday editing comfort). It proposes order only; each item still starts through its own plan or track.

## Sources and what changed since

| Source | State on 2026-12-22 |
|---|---|
| `LG/dev_priorities_refresh` (`f8381078`, 2026-11-25): capability audit, 276-idea inventory, groups T1–T10 | **Superseded, not merged.** The [pipeline and priority review](2026-11-27-pipeline-priority-review.md#proposal-audit-and-delivery-order) re-ranked T1–T10 and links the commit; [remaining platform gaps](../ideas/landscape/remaining-platform-gaps.md) carries its new IDs. T1 (scoped freshness) and the T2 browser baseline are delivered. The branch is docs-only and conflicts with the living roadmap, catalog and codebase map, so it can be deleted once this plan is accepted. |
| [Roadmap](roadmap.md) "Current priorities" | Stale: it still names 0.18.1 validation and a 0.19 headless entry. Since then: 0.18.3-rc.0–rc.3 (tagged, last `v0.18.3-rc.3`), node base, reroutes R0–R9, Link tools with named outputs and wire selection, drag pan, pan key and shortcuts, host seams H1–H4. `master` is 121 commits behind `LG/dev`. |
| [Host runtime contract](2026-12-07-host-runtime-contract.md) | Stage 0 done (node base, `glshaders.js` pass / nunuStudio N18), early items C5, C6, D4, B5 and seams H1–H4 done. **Stage 1 (A1–A6, B1, B2) not started**: no `setClock`, `registerPhase`, `visitNodes`, error policy or capability registry in `src/`. |
| nunuStudio [integration audit](https://github.com/atlasan/nunuStudio_LiteGraph/blob/af3de9adb/source/lib/litegraph/INTEGRATION-AUDIT.md) | N1–N19 done; vendored LiteGraph is `78c9ac6c`, current with `LG/dev`. **17 workarounds wait on LiteGraph** (contract A1–G). A 7-part manual checklist covers paths without automated tests. |

## Must-haves

Ordered by risk to users and hosts. Each row names its done-when.

| # | Item | Why now | Done when |
|---|---|---|---|
| M1 | **Release candidate 0.18.3-rc.4 from `LG/dev`, then 0.18.3** | Everything since rc.3 (reroutes, Link tools, drag pan, shortcuts, host seams) is unreleased; `master` is 121 commits behind | `npm run ci:local -- <candidate> --full` passes; milestone bundles refreshed and `check:fresh` ok; nunuStudio re-vendored and its LiteGraph and shader Playwright suites pass; PR to `master` with the report |
| M2 | **Performance baseline on large graphs** (DEV-02) | The recent work adds per-frame hooks: link styles, overlays, reroute rendering, badge stacks, edge pan loops | A fixed large-graph fixture with recorded frame time and pointer-move cost, run before and after M1; no regression over an agreed budget |
| M3 | **Host contract stage 1: A1 host clock, A2 phases, A3 host context, A4 error policy, A6 traversal, B1 metadata, B2 capability probes** | Removes the most fragile nunuStudio workarounds: swapping the global `LiteGraph.getTime`, walking `graph._nodes`, repeating cleanup after node errors, regex-guessed capabilities | Each API is additive with tests; each lands paired with the nunuStudio change that deletes its workaround; Proving Ground stays 33/33 |
| M4 | **Link rendering seam for hosts: E1 activity link style, D2 menu item ids** | nunuStudio's Live Graph overrides `renderLinkPath`, reads `link._last_time` and sets `link_styles = []`, and its Shader Graph filters menus by English labels. The new link styles and menus make these overrides more likely to break | A built-in opt-in `activity` link style and stable menu ids; nunuStudio drops the override and label filter |
| M5 | **Automate nunuStudio's manual checklist** (deferred 2026-12-22: nunuStudio's `AGENTS.md` forbids adding automated tests) | Seven flows (toolbar subgraph ops, diagnostics bar, Graph Debug drill-down, palette and packs, script inspector, phase errors, save and reopen) are checked only by hand | Playwright specs for the seven parts in nunuStudio's suite |
| M6 | **Headless entry** (0.19 step 7) | Hosts and the runner need execution without canvas imports before the canvas split | A saved graph runs from the headless entry; ESM, CommonJS and types checked for it and `./core` |
| M7 | **Launcher on Windows and macOS** (LCH-01) | The only open 0.18 release evidence since November | One report per OS: runtime choice, launch, browser open, restart, shutdown |
| M8 | **Diagnostics store** (C4) | nunuStudio merges diagnostics from seven sources | `graph.diagnostics` with codes and fixes; nunuStudio's bar reads one store |

### M2 first measurement (2026-12-22)

Firefox 162 through WebDriver BiDi, ESM `litegraph.mini.js` from `v0.18.3-rc.3` and from `LG/dev` @ `cfcd2f58`, optional `litegraph.extensions.mini.js` with all bundled extensions. Graph: 900 `math/operation` nodes, 1,189 links, optional 119 reroutes (one on every tenth link). Canvas 1600×1000; each value is the fastest of eight batches over three page loads, in ms per redraw.

| Case | Zoom | Full redraw | Background (links, reroutes) | Foreground (nodes) | Pan step |
|---|---|---|---|---|---|
| rc.3 core | 0.35 | 13.0 | 5.6 | 6.6 | 12.8 |
| `LG/dev` core | 0.35 | 12.8 | 5.6 | 6.6 | 12.8 |
| `LG/dev` + all extensions | 0.35 | 13.2 | 6.0 | 6.8 | 13.0 |
| `LG/dev` + all extensions, `LinkStyles: []` | 0.35 | 12.0 | 5.0 | 6.8 | 12.4 |
| `LG/dev` core + 119 reroutes | 1 | 13.2 | 4.4 | 7.4 | 13.8 |
| `LG/dev` + all extensions + 119 reroutes | 1 | **24.2** | **16.0** | 7.2 | **24.0** |

The core has not regressed since rc.3. The extensions cost about 0.4 ms without reroutes. With reroutes at zoom ≥ 0.5 a redraw goes past the 16.7 ms of a 60 fps frame. The causes, from the source and hook counts per redraw:

1. **Quadratic reroute lookups.** The reroutes extension draws a ring per reroute and calls `canvas.getRerouteFlow`, which calls `graph.getRerouteLinkIds()`, which walks every link and its reroute chain. Per redraw that is reroutes × links (here about 141,000 chain walks). Below zoom 0.5 the ring falls back to a dot and skips it, which is why the zoomed-out case looks cheap. Fix: cache the reroute → links map per graph change.
2. **Link style hooks on every link.** Link tools adds a `linkStyle` resolver: 1,160–1,200 calls per redraw, even when no wire is named, hidden or selected. The default `labelled` style resolves every link too (about 1 ms here). Fix: a per-frame "anything to style" check before the per-link loop.
3. **Allocation in the hook runner.** `_runHooks` copies its handler list on every call, so each styled link allocates an array. Fix: iterate in place and copy only when a handler list changes during the run.
4. **No culling of reroutes.** `drawReroutes` draws every reroute, visible or not, and computes the floating-chain map each redraw.

**Fixed the same day:** the reroute map is built once per `drawReroutes` and off-screen reroutes are skipped; `canvas.addLinkStyle(handler, {active})` asks once per frame whether a style has work, and Link tools uses it; `labelled` caches labels per type pair; canvas hooks are copy-on-write, so `_runHooks` no longer allocates. `bun run bench:draw --base v0.18.3-rc.3` afterwards: at zoom 1 all extensions with 119 reroutes cost **1.00×** the core redraw (before: 1.83×); the core matches rc.3; every case is within the 1.25× budget. `LiteGraph.Canvas.Quality` (low, balanced default, high) now sets the visual aids at once, each still tunable.

None of this runs while the canvas is idle: the draw loop redraws only when something marks it dirty. During pan, zoom, drag, hover changes, link drags and live execution it redraws up to every animation frame, and these hooks run inside each of those redraws.

## Quality of life

Ordered by everyday editing value, then cost. All follow the standing rules: every behaviour is a setting, with tooltips, usable in the editor and from settings files.

| # | Item | Done when |
|---|---|---|
| Q1 | **Structured editors for map and list settings**: Quick node keys, link styles and hidden link types are raw JSON today | A key → node type table with a type picker and validation in Options → Settings; files keep the same JSON |
| Q2 | **Shortcuts panel covers gestures**: hold-to-pan, hold a key and click, Alt and Shift gestures, the reroute and wire gestures | The `?` panel lists gestures beside bindings, generated from the same table as the guide |
| Q3 | **Settings profiles and property presets** (X-12, X-11) | Export and import a settings profile from the editor; a preset applies to a node as one undo step |
| Q4 | **Author-ready Basics and events packs** (T3: HMD-08, usage text, static slots, one template) | Metadata preview without constructing nodes, one pack template with an expected result, one-step insert and undo |
| Q5 | **Mixed-selection inspector** (X-14) | Edit a common property of a selection in one undo step; mixed values shown as such |
| Q6 | **Keyboard and screen-reader access** (X-08) | Reach and identify nodes, slots and wires without a pointer; ARIA names for the canvas focus target |
| Q7 | **Execution trace** (T9), feeding nunuStudio's E2 debugger | A bounded node, path and scope trace with listener disposal; nunuStudio's own trace uses it |
| Q8 | **Pack enable and disable** (N-9) | Disabling removes a pack's contributions; enabling restores them; incompatible versions are reported |
| Q9 | **Movable and dockable panels** (X-13) | Layout persists across reloads |
| Q10 | **Visual fixtures** (DEV-03) | A small stable screenshot set in the browser smoke, reviewed before it gates |

## Later, kept in view

Lifecycle and custom events (T4, FLW-05/06) and document profiles (T5) start with host contract stage 2, which needs the FLW-05/06 decision. Stages 2–4 (C1 references, C2 definition library, D1 history adapter, D3 embedded graphs, F behavior pack, G material codegen, then the canvas split) follow M3. The esbuild move, runner API (X-01/X-10), graph change stream (X-03), D13 (C# port) and the tentone selective upstream review stay as listed in the pipeline review.

## Suggested order

1. M2 baseline first, then M1 (rc.4 and the release), so the release ships measured.
2. M3 and M4 together in a `LG/dev_host_stage1` track, paired with nunuStudio changes; M5 runs in nunuStudio in parallel.
3. Q1 and Q2 as one small editor slice beside M3; they touch extensions and settings, not the execution core.
4. M6 and M8, then Q3–Q5.

## Decisions to make

- Accept this order, or reorder must-haves (for example, M3 before M1).
- Delete `LG/dev_priorities_refresh` once this plan is accepted.
- Whether rc.4 is needed or the next tag is 0.18.3 final.

## History

- 2026-12-22: proposed after checking `LG/dev_priorities_refresh`, the roadmap, the pipeline review, the host runtime contract and nunuStudio's integration audit.
- 2026-12-22: execution started; M5 deferred by the user. Status in [the run record](../executions/2026-12-22-merged-priorities-run.md).
