# Performance: what to do next

> **Date** 2026-12-30 · **Kind** plan · **Status** in progress · **Base** `LG/dev` content at `a87f5564`, with the changes of the [performance record](../executions/2026-12-30-performance.md); updated after the [follow-up](../executions/2026-12-30-performance-follow-up.md)

The [audit](../audits/2026-12-30-performance.md) fixed what could be fixed without changing behaviour. Most of the first proposals are done; the rest needs a decision, a prototype or another machine.

## Context

The [performance suite](../../tools/bench/README.md) measures every proposal before and after. It covers idea DEV-02 and priority M2.

## Decide

| # | Proposal | What it touches | Why | Recommended |
|---|---|---|---|---|
| P1 | Step the runner 60 times a second by default | `RUNNER_STEP_INTERVAL` default 0 → 16 in `graphRunner.js` | Idle CPU 14% → 3%, measured. A graph that counts steps or polls every step runs about 15 times slower | Yes, in a release that says so |
| P2 | Keep a spare worker by default | `RUNNER_SPARE_WORKERS` default 0 → 1 in `graphManager.js` | Opening a workflow takes 37 ms instead of about 310. One more loaded library stays in memory | Yes |
| P6 | Run compiled by default | `RUNNER_COMPILED` default 0 → 1 in `graphRunner.js` | About 4 times less CPU per step for 1000 numeric nodes on Node.js, 1.5 times on Bun. Compiled nodes do not report their status to the runner page | Not yet: leave it an option until it has been used for a while |

## Improve

| # | Proposal | What it touches | Expected, and why | Effort |
|---|---|---|---|---|
| P4 | Keep a picture of nodes that did not change | `lgraphcanvas.js`: draw a node into its own small canvas, reuse it until its state changes. Setting, off by default | Not measured. Browser drawing is over 90% of a frame, so it could be large when panning. Risks: blurred text while zooming, memory, and nodes that draw something new each frame. Prototype first, with `canvas/pan` and `canvas/drag` | L |
| P5 | Fewer slow objects, the rest | `delete` on `color`, and on `hidden`, `label` and `parentId` of links. Code outside may test these with `in` | Small | S |
| P14 | Find visible nodes with a grid, as the drag guides do | `computeVisibleNodes`. It calls each node's `onBounding`, so a grid needs a rule for nodes that change their box | The library's share at 5000 nodes, 1.8 ms, could halve. Little below that size | M |
| P15 | Take undo entries without writing out every node | `lgraph.js`, `historyshare.js`: write only nodes touched since the last entry. A change made in place, such as `node.properties.x = 1`, is not announced today, so it would be missed | An edit at 1000 nodes costs 6 ms, nearly all of it writing the document out | L |
| P16 | Search without building a result for every type | `nodesearch.js` | A key press costs 0.7 to 1.3 ms and 0.9 MB. Not noticeable yet; watch it as packs grow | S |

## Fix

| # | Proposal | What it touches |
|---|---|---|
| P8 | Accept or reduce the compiler findings that keep `check:native` red | `tools/native/baseline.json`, or `copyMissingProperties` in `src/litegraph.js`, which is at the top of the list |
| P9 | Compiled Bun binaries run the engine about 2 times slower than Bun itself, though they start 3 times faster. Report it upstream with the suite's case | [Track B](2026-12-23-native-compilation.md) |

## Expand the suite

| # | Proposal | Why |
|---|---|---|
| P12 | A real Chromium run beside Firefox | The app's browser pane limits frames, so only the library's share could be read there. The machine used so far has no Chromium |
| P17 | One run on a quiet machine, and on Windows and macOS | Frame times here vary by up to 2 times between rounds |

## Done

| # | What | How it ended |
|---|---|---|
| P0 | Nodes past 1000 were lost when loading | Loading ignores `MAX_NUMBER_OF_NODES`; the limit still guards nodes added by code |
| P3 | Undo entries share what did not change | 901 kB → 10 kB an entry at 1000 nodes. `actionHistory` and `graphSave` read as before |
| P6 | Compiled stepper in the runner | `RUNNER_COMPILED=1` |
| P2 | Spare workers | `RUNNER_SPARE_WORKERS=<n>` |
| P7 | A long row of pure nodes overflowed the stack | Tested with 20000 |
| P10, P11 | Performance in the local CI | `--perf` (allocations, can fail a run) and `--bench` (times against the last release tag, informs) |
| P13 | More cases | Node families, search, minimap, long undo. Extensions stay in `bench:draw` |

## Risks and open questions

- Times come from one laptop that was doing other work. Large ratios are safe; anything under 15% is not.
- P4 and P15 trade simple code for speed. They are worth it only for documents of 1000 nodes and more.

## History

- 2026-12-30: proposed (P0 to P14).
- 2026-12-30: P0, P3, P7, P10, P11 and P13 done; P2 and P6 available as settings; part of P5 and P14 done; P15 to P17 added.
