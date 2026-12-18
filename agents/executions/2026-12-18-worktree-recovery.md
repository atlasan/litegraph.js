# Recovery of unmerged worktree work

> **Date** 2026-12-18 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `5393662a`

Every agent worktree and local branch was checked for work that never reached `LG/dev`. For each piece, the check covered whether it had already landed in another form, whether it would break anything, and whether it overlapped later `LG/dev` work. What remained was committed to `LG/dev` one piece at a time, each after a passing gate.

## Changes

| Source | Outcome |
|---|---|
| Uncommitted Node Packs and View Tools cleanup (base `0bd395c1`) | Applied cleanly; `59938c8b` |
| Uncommitted shader authoring follow-up (base `46e86409`) | Already landed: the [shader integration](2026-12-10-shader-integration.md) (`173f2284`) composed and extended it. Nothing recovered |
| `LG/dev_HMD_debugger_notes` (flow debugger research, FLW-16 card) | Merged in `bc0c4709`; index conflict kept both rows; catalog row links the card and research |
| `LG/dev_priorities_refresh` (`f838107`) | Already reconciled on purpose by the [pipeline priority review](../plans/2026-11-27-pipeline-priority-review.md), which links its records at that SHA. Not merged |
| Untracked ComfyUI feature-fidelity probe | Added in `eece398f` |
| Uncommitted editor work (base `ec5b93c4`, 30 files): Workflows menu, Quick start, Jump, alignment guides, group menu, hidden nodes and packs, Space panning, link hover cards, empty automatic inputs, narrow widgets | Recovered in this commit, with the decisions below |

**Overlap decisions for the editor work.** Later `LG/dev` work rebuilt several of the same areas.

- **Widget labels:** `LG/dev` keeps labels on narrow nodes and shortens them with an ellipsis. The recovered work hid labels that did not fit. The shared `drawWidgetText` helper now follows the `LG/dev` policy for every widget type.
- **Tooltips:** node, widget and socket tooltips keep the `LG/dev` canvas tooltip with its style presets. Only the link tooltip uses the recovered hover card.
- **Automatic inputs:** the recovered empty-input drawing was ported with the later `LG/dev` changes (label visibility mode, bounds check). The pointer hit test no longer applies the full-widget minimum width to automatic rows, which are fitted when drawn. Without this, an empty row narrower than 60 px could not be clicked.
- **Editor menu:** the Workflows menu replaces the Demo menu and Load button. The open path asks before fetching, as `LG/dev` did. It also stops playback, closes stale reports and notices, frames narrow screens at readable zoom and reports an unreadable save before touching the graph. Saves keep the `litegraph.workflow:<name>` and `graphdemo_save` keys. Quick start and Jump follow the menu, so phones keep the menu in view.
- **Group header:** a click opens the group menu instead of muting. `toggleGroupMuted` is unchanged.

Tests written for designs that were not kept were rewritten to check the kept behaviour: narrow widget labels, the widget tooltip layout, and the corrupt-save step in the smoke test.

## Verification

| Check | Result |
|---|---|
| `LG_BROWSER_SMOKE=require npm run check` for the editor recovery | 1,677 Jest, 224 integration, 44/44 Firefox smoke, 5/5 browser/Node parity |
| `npm run check` for each earlier piece | Passed before each commit |
| `node experiments/comfy-interop/probe_feature_fidelity.mjs` with empty fixture folders | The two synthetic cases ran. A version-1 link loses `hidden`/`label` on a v1 → v1 round trip; this is an observation, not yet a fix |

## Left open

- The link hover card does not follow the tooltip style presets yet.
- The v1 link presentation loss reported by the fidelity probe.
- Run the fidelity probe against a pinned ComfyUI_frontend checkout.
- The source worktrees are still on disk. Remove them once this is accepted.
