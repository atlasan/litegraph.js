# Performance suite and faster engine, model, canvas and runner

> **Date** 2026-12-30 · **Kind** execution · **Status** final · **Base** `LG/dev` content at `a87f5564` (0.18.3-rc.5) · **Plan** none; [audit](../audits/2026-12-30-performance.md), [what is next](../plans/2026-12-30-performance-next.md)

A suite that measures the library in Node, Bun, compiled Bun and Firefox, and the runner over its WebSocket, with a comparison against any commit. The slow paths it found are fixed where that changes no behaviour. The rest is in the proposals.

## Changes

- **Suite:** `tools/bench/` ([README](../../tools/bench/README.md)), scripts `bench` and `bench:bytes`, allocation budgets, and tests in `tools/tests/bench.test.mjs`.
- **Execution:** a pull settles each node once. A step calls `onExecute` directly when no hook is registered. Switched-off debug logging returns at once.
- **Model:** the execution order is computed when something reads it, and in linear time. A replaced `updateExecutionOrder` or `computeExecutionOrder` is still called on every change. Nodes and loaded graphs stay in V8's fast mode.
- **Canvas:** text widths are kept per font and dropped when a web font loads. A title is measured only for a node with badges. Slot colours are not read back from the context.
- **Runner:** `RUNNER_STEP_INTERVAL` (default 0, as before). A broadcast is serialized once, and not at all without clients.
- **Fixed on the way:** `LiteGraph.getTime()` returned nothing where there is no `performance`. A drop test in `test/interop.test.js` waited 30 ms for a file read and failed on a busy machine; it now waits for the read.

## Results

> **Correction, 2026-12-31:** the Firefox and runner ratios below came from few rounds on a busy machine and are too high. The [follow-up](2026-12-30-performance-follow-up.md) repeated them against the same release: redraw 1.1 to 1.3x, pointer 2.8x, runner step 1.1 to 1.5x on Node.js. The Node.js table held.

Against `a87f5564`, best of 2 to 5 rounds, on a laptop with other work running. Ratios under 1.15 are noise.

| Node.js, from source | Before | After | Faster |
|---|---:|---:|---:|
| A node's turn in a step | 1.54 µs | 1.10 µs | 1.4x |
| An event delivery in a chain | 1.38 µs | 0.73 µs | 1.9x |
| A pull through 12 layers that split and rejoin | 1.36 ms | 30 µs | 45x |
| Create a node | 55 µs | 5.3 µs | 10x |
| Add and connect a node (100) | 142 µs | 10.4 µs | 14x |
| Remove a node (300) | 158 µs | 2.4 µs | 66x |
| Load a node (1000) | 76 µs | 31 µs | 2.4x |
| Undo and redo (100 nodes) | 22 ms | 5.8 ms | 3.9x |

| Firefox, 900 nodes, 56 in view | Before | After | Faster |
|---|---:|---:|---:|
| Redraw | 23.7 ms | 18.4 ms | 1.3x |
| Redraw nodes full of widgets | 54.6 ms | 29.0 ms | 1.9x |
| Drag a node | 29.3 ms | 19.8 ms | 1.5x |
| Pan | 32.2 ms | 21.5 ms | 1.5x |
| Step and redraw | 19.3 ms | 9.5 ms | 2.0x |
| Pointer move | 55 µs | 15 µs | 3.7x |
| The library's share of a redraw | 2.3 ms | 0.74 ms | 3.1x |

2D calls per redraw went from 3150 to 2556, and from 6300 to 5012 with widgets.

| Runner | Before | After |
|---|---:|---:|
| CPU per step, 1000 numeric nodes, Node.js | 8.3 ms | 3.5 ms |
| CPU per step, 1000 numeric nodes, Bun | 5.7 ms | 2.2 ms |
| CPU of one core, a running graph with nothing to do | 17% | 14%, or 3% with `RUNNER_STEP_INTERVAL=16` |

- **Bun** gains less in a step (about 1.15x), since it was faster before. Sorting 1000 nodes takes it 0.26 ms instead of 0.21, but once instead of on every edit.
- **Memory:** a turn allocates 276 bytes instead of 558, adding a node 11.6 kB instead of 47.6, loading one 22 kB instead of 30.
- **No reliable change:** loading the library, opening a workflow in the runner, the runner's answers to commands, compiled plans.

## Verification

| Check | Result |
|---|---|
| Lint, build, `check:types`, `check:build`, `check:classic` | pass |
| Jest | 2270 passed, 2 todo |
| Integration tests on Node.js | 321 passed |
| `check:browser` | 53 of 53, Firefox 162 |
| `check:execution-parity` | 5 of 5; 140 node types give the same results |
| `check:native` | 2 of its counts are over budget, on the base commit too ([audit](../audits/2026-12-30-performance.md), finding 12) |
| `bench:bytes` | pass, twice |

The gate's parts ran separately, not as one `bun run check`. The local CI (`ci:local`) has not run, because it needs a commit.

## Left open

- Saved graphs of more than 1000 nodes lost the rest when loaded (P0), and most other proposals: see the [follow-up](2026-12-30-performance-follow-up.md).
- Chromium was only profiled, not timed: the pane it ran in limits animation frames.
- Windows and macOS were not measured.
