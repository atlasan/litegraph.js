# Merged priorities run

> **Date** 2026-12-22 · **Kind** execution · **Status** in progress · **Base** `LG/dev` @ `25d5b6e4` · **Plan** [merged priorities](../plans/2026-12-22-merged-priorities.md)

How the [merged priorities](../plans/2026-12-22-merged-priorities.md) are carried out: one worker per independent item, each on its own `LG/dev_<topic>` branch, merged into `LG/dev` with `--no-ff` after review and `ci:local`. Each item keeps its own execution record; this one tracks status and order.

## Status

| Item | Branch | State | Record | Notes |
|---|---|---|---|---|
| M1 rc.4 prep | `LG/dev_release_rc4` (+ nunuStudio `nunu_litegraph_rc4`) | tagged `v0.18.3-rc.4` @ `4bcc905c`, [PR #13](https://github.com/atlasan/litegraph.js/pull/13) open; merged into `LG/dev` in `af50c582` | `2026-12-22-release-rc4.md` | `Local-CI: pass c7a4b31` (`--full`, 8/8 steps; 2 Jest `todo`); nunuStudio vendor `f74d1d0fd` (local), suites 141/145 (3 shader timeouts pass alone; `shadertexture.spec.mjs:819` also fails on the previous vendor), Proving Ground 33/33 |
| M2 performance | — | done | [plan, M2 section](../plans/2026-12-22-merged-priorities.md#m2-first-measurement-2026-12-22) | `bun run bench:draw` is the gate for draw and pointer changes |
| M3 host stage 1 (A1–A4, A6, B1, B2) | `LG/dev_host_stage1` (+ `nunu_host_stage1`) | merged (`a9c12080`) | `2026-12-22-host-stage1.md` | nunuStudio Playwright 144/145 (35 load timeouts pass alone with 1 worker; `shadertexture.spec.mjs:819` fails on every vendor), Proving Ground 4/4; `bun run check` next |
| M4 activity link style, menu ids | `LG/dev_link_activity_menu_ids` (+ `nunu_link_activity_menu_ids`) | merged (`9ef0ec71`) | `2026-12-22-link-activity-menu-ids.md` | |
| M5 nunuStudio checklist specs | — | deferred | — | deferred by the user (2026-12-22); nunuStudio `AGENTS.md` forbids adding automated tests |
| M6 headless entry | `LG/dev_headless_entry` | merged (`790ea14e`) | `2026-12-22-headless-entry.md` | runner stays on its bundle; `events/timer` ticks every step under a host clock (follow-up) |
| M7 launcher on Windows and macOS | — | needs the user | — | cannot be run on the Linux workstation |
| M8 diagnostics store (C4) | `LG/dev_diagnostics_store` (+ `nunu_diagnostics_store`) | merged (`41e9b8ac`) | `2026-12-22-diagnostics-store.md` | nunuStudio Playwright 144/145 (`shadertexture.spec.mjs:819` only) |
| Q1+Q2 settings editors, gestures panel | `LG/dev_settings_editors` | merged | `2026-12-22-settings-editors.md` | |
| Q3–Q10 | — | later | — | one at a time after the must-haves |

## File ownership during the parallel wave

M1 owns the milestone bundles and the version; M3 owns the runtime (`lgraph`, `execution`, `lgraphnode`, `subgraph`, `nodes/`, `litegraph.js`, `build.py`); M4 owns `linkrender`, `menus`, `contextmenu` and the link-style parts of `lgraphcanvas`; Q1+Q2 own `panels`, `settings`, `keyboard_helper`, `commands` and `keybindings`. `CHANGES.md`, the roadmap, the codebase map and the type declarations are merged in one place, at merge time.

## Merges into `LG/dev`

| Branch | Merge commit | Local-CI |
|---|---|---|
| `LG/dev_release_rc4` | `af50c582` | `Local-CI: pass c7a4b31` (`--full`) |
| `LG/dev_settings_editors` | `a2749b1e` | `Local-CI: pass d0f2fe2` |
| `LG/dev_host_stage1` (M3) | `a9c12080` | `Local-CI: pass 52a4032` |
| `LG/dev_link_activity_menu_ids` (M4) | `9ef0ec71` | `Local-CI: pass 22aa39a` |
| `LG/dev_headless_entry` (M6) | `790ea14e` | `Local-CI: pass 4567103` |
| `LG/dev_diagnostics_store` (M8) | `41e9b8ac` | `Local-CI: pass 774595b` |

## Final checks, one at a time

The user asked for the remaining full checks to run one after another (several at once pushed the load to about 30, and runner tests and benches failed for load alone). Queue: Q1+Q2 `ci:local` → M3 nunuStudio Playwright and Proving Ground (then its `ci:local`) → M1 full CI rerun if needed → M4 back-to-back `bench:draw` and its checks.

Merged tree, `LG/dev` @ `9ef0ec71` (rc.4, Q1+Q2, M3, M4 together), `npm run check`: pass. Jest 113 suites, 1971 passed (2 todo); node:test 250/250; browser smoke 46/46 (Firefox 162); execution parity 5/5.

Merged tree, `LG/dev` @ `41e9b8ac` (adds M6 and M8), `npm run check`: pass. Jest 114 suites, 1987 passed (2 todo); node:test 255/255; check:build 16 artifacts; browser smoke 46/46; execution parity 5/5.

## At merge

- M3: add decision 0014's row to `agents/memories/README.md` (the user approved this one row, 2026-12-22); renumber if another decision took 0014.
- M1 and M4 each change one line in `src/litegraph.js` (version; `LinkStyleRegistry.defineSettings`); keep both sides.
- nunuStudio: M3 and M4 both add an `N20` row to `INTEGRATION-AUDIT.md`; renumber M4's to `N21` when merging into `nunu_litegraph`.
- M3 must pass `ci:local` before M4's starts; M4 rebases nothing, the merge resolves `src/litegraph.js` (one line each).

## Left open

- ~~nunuStudio `shadertexture.spec.mjs:819` (Import Graph click intercepted by an overlay) fails on the rc.4, M3 and older vendors.~~ Fixed in nunuStudio `5b68f83be`, merged into `nunu_litegraph` as `1c45c6085`. It was a test fault: Playwright's pointer starts at (0, 0) over the File menu, which opens on hover and covers the LiteGraph tab's toolbar. The test now moves the pointer away first. 819 passes alone and in the full shader suite (36/38 with two workers; the other two were load timeouts that pass alone).

- M5 deferred by the user. M7 needs Windows and macOS machines: the user's.
