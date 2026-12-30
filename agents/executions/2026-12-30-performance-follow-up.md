# Performance follow-up: lost nodes, undo, runner and pipeline

> **Date** 2026-12-30 · **Kind** execution · **Status** final · **Base** `818636fe`, compared with 0.18.3-rc.5 · **Plan** [Performance: what to do next](../plans/2026-12-30-performance-next.md)

The first proposals of the plan, done: P0, P3, P7, P10, P11 and P13, the options of P2 and P6, and parts of P5 and P14. No default changed. The one change in what a graph does on load is that nodes past 1000 are no longer lost.

## Changes

- **Loading** ignores `LiteGraph.MAX_NUMBER_OF_NODES`. The limit still stops code that adds nodes.
- **Pulling data** uses a loop with its own stack. Tested with 20000 nodes in a row; it overflowed between 5000 and 8000.
- **Undo entries** reuse the unchanged nodes, links, groups and fields of the entry before (`src/historyshare.js`). Undo loads a copy of one entry; it used to copy the whole history through JSON twice.
  - An entry is JSON data of its own. Before, an object in a widget's value stayed shared with the live node, so a later edit changed the older entry. Reproduced on `818636fe`, gone now.
- **Off-screen links** are skipped from the boxes of their nodes. A node class or slot that places its connections itself is still asked.
- **Slow objects:** `_fault`, slot data and widget positions are set to `undefined` instead of deleted.
- **Runner:** `RUNNER_SPARE_WORKERS` and `RUNNER_COMPILED`, both off by default. If a compiled step throws, the engine takes over that graph and applies its error policy.
- **Suite:** node families, search, long undo and minimap; runner targets with a setting on; a history of runs and `bench:report`; a slowdown counts only when the best and the middle round are both slower.
- **Local CI:** `--perf` and `--bench`, both in `--full`.

## Results

Against 0.18.3-rc.5. Node.js: 3 rounds in the local CI. Firefox: 5 rounds. The machine was doing other work.

| Case | 0.18.3-rc.5 | Now | Faster |
|---|---:|---:|---:|
| A node's turn in a step (1000) | 1.45 µs | 1.07 µs | 1.4x |
| An event delivery in a chain | 1.52 µs | 0.81 µs | 1.9x |
| A pull through 12 layers that split and rejoin | 1.40 ms | 30 µs | 47x |
| Create a node | 54 µs | 5.6 µs | 9.7x |
| Add and connect a node (100) | 147 µs | 11.7 µs | 13x |
| Remove a node (300) | 181 µs | 2.4 µs | 74x |
| Load a node (1000) | 59 µs | 30 µs | 1.9x |
| Record an edit (1000 nodes) | 5.6 ms | 6.5 ms | **0.86x** |
| Undo and redo (100 nodes) | 19.5 ms | 4.5 ms | 4.3x |
| Undo and redo with 40 entries (1000 nodes) | 642 ms | 49 ms | 13x |
| Firefox: redraw, 900 nodes | 23.9 ms | 19.8 ms | 1.2x |
| Firefox: drag a node | 22.3 ms | 17.4 ms | 1.3x |
| Firefox: pan | 18.3 ms | 16.6 ms | 1.1x |
| Firefox: the library's share of a redraw | 1.66 ms | 0.58 ms | 2.9x |
| Firefox: pointer move | 46 µs | 16 µs | 2.8x |

| Memory and runner | Before | Now |
|---|---:|---:|
| Kept per undo entry, 1000 nodes | 901 kB | 10 kB |
| Library's share of a frame, 5000 nodes (against `818636fe`) | 3.10 ms | 1.82 ms |
| Open a workflow, with `RUNNER_SPARE_WORKERS=1` | 310 ms | 38 ms |
| CPU per step, 1000 numeric nodes, Node.js, with `RUNNER_COMPILED=1` | 2.99 ms | 0.78 ms |
| The same on Bun | 1.34 ms | 0.88 ms |

- **Slower:** recording an edit takes about 15% longer, for comparing it with the entry before. The smaller history pays for it: with entries piling up, 40 edits in a row took 12.2 ms each instead of 14.3.
- **No reliable change:** loading the library (20 starts each, medians 297 and 310 ms), search, saving, opening a workflow without a spare worker.
- **Runner step with default settings:** 1.5x in one comparison with rc.5, 1.1x in the next.

## Verification

`Local-CI: pass 14510a0 node22.23.4 jest 2275/2277 int 325/325 browser 53/53 execution parity 5/5 snapshot ok pack bun 11/11, node 11/11 bun 325/325 perf 35/35 bench 35/35`

A clean clone of the commit; the 2 Jest tests not passed are `todo`. Commits after it change documentation only. New tests: `test/performance-paths.test.js` (every undo entry against a full copy, links on and off screen, 20000 nodes in a row, the node limit), and the runner, suite and CI tests in `tools/tests/`.

## Left open

- The runner's defaults (P1, P2) need a decision; cached node pictures (P4) need a prototype.
- `check:native` was not run again. Two of its counts were over budget before this work (P8).
- Chromium, Windows, macOS and a quiet machine (P12, P17).
