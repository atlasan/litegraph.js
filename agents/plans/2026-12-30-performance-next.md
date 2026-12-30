# Performance: what to do next

> **Date** 2026-12-30 · **Kind** plan · **Status** proposed · **Base** `LG/dev` content at `a87f5564`, with the changes of the [performance record](../executions/2026-12-30-performance.md)

The [audit](../audits/2026-12-30-performance.md) fixed what could be fixed without changing behaviour. These proposals each need a decision. The order is by value for the effort.

## Context

The [performance suite](../../tools/bench/README.md) measures every proposal before and after. It covers idea DEV-02 and priority M2.

## Decide first

| # | Proposal | What it touches | Why |
|---|---|---|---|
| P0 | Do not lose nodes past `MAX_NUMBER_OF_NODES` (1000) | `src/lgraph.js`, `add` and `configure`. Recommended: loading a document ignores the limit, since the validated loader has its own (10000), and the limit keeps guarding nodes added by code. Alternatives: raise the default to 10000, or refuse to load with an error | A larger saved graph loads without its last nodes, and the next save makes that permanent |

## Improve

| # | Proposal | What it touches | Expected, and why | Effort | Decision |
|---|---|---|---|---|---|
| P1 | Step the runner 60 times a second by default | `RUNNER_STEP_INTERVAL` default 0 → 16 in `graphRunner.js` | Idle CPU 14% → 3%, measured. A graph that counts steps or polls every step runs about 15 times slower | S | **Yours: it changes how existing workflows run** |
| P2 | Keep one spare worker ready | `graphManager.js`: start the next worker after one is taken; the file path becomes its first message. Setting `RUNNER_SPARE_WORKERS`, default 0 | Opening goes from 350–500 ms to about the time to load the graph. Costs the memory of one idle worker | M | Default 0 or 1 |
| P3 | Undo entries that share what did not change | `src/lgraph.js`: store changed nodes and links, and a full copy every 20 entries | Per edit at 1000 nodes: from 3.2 MB and about 5 ms to roughly the size of the edit. The risk is in undo, so it needs a test that compares each restored state with a full copy | L | Whether entries stay readable by hosts that use `actionHistoryVersions` |
| P4 | Keep a picture of nodes that did not change | `lgraphcanvas.js`: draw a node into its own small canvas, reuse it until its state changes. Setting, off by default | Not measured. Browser drawing is over 90% of a frame, so it could be large when panning. Risks: blurred text while zooming, memory, and nodes that draw something new each frame | L | Prototype first, then decide |
| P5 | Fewer slow objects | Replace `delete` on nodes, widgets and links (`_fault`, `last_y`, `hidden`, `label`, `parentId`, `color`) with `undefined`, where saving allows it | Small, but it lasts for the whole life of the node | S | None |
| P14 | Find visible nodes and links without looking at all of them | `lgraphcanvas.js`: `computeVisibleNodes`, `drawConnections`, with a grid as the drag guides have | At 5000 nodes this is most of the library's 3.3 ms per frame | M | None |
| P6 | Offer the compiled stepper in the runner | `graphRunner.js`: `createCompiledStepper` behind `RUNNER_COMPILED=1` | A numeric node about 5 times faster in the suite. The stepper leaves the rest to the engine | M | None while it is off by default |

## Fix

| # | Proposal | What it touches |
|---|---|---|
| P7 | A pull through more than about 5000 pure nodes in a row overflows the stack. Walk with an explicit stack | `src/execution.js`, `ensureFresh` |
| P8 | Accept or reduce the compiler findings that keep `check:native` red | `tools/native/baseline.json`, or `copyMissingProperties` in `src/litegraph.js`, which is at the top of the list |
| P9 | Compiled Bun binaries run the engine about 2 times slower than Bun itself, though they start 3 times faster. Report it upstream with the suite's case | [Track B](2026-12-23-native-compilation.md) |

## Expand the suite

| # | Proposal | Why |
|---|---|---|
| P10 | Put `bench:bytes` in the local CI (`ci:local`), not in every `check` | It takes about 30 s and catches growth that times cannot show reliably |
| P11 | Time before a release: `--fail-over 1.3` against the last tag, on a quiet machine | A slow release is found before the tag, not after |
| P12 | A real Chromium run beside Firefox | The app's browser pane limits frames, so only the library's share could be read there |
| P13 | Cases for extensions, minimap, search and node families | Only the core is covered. `bench:draw` covers extensions on the canvas |

## Suggested order

1. P0: it loses work.
2. P5, P7 and P10: small, and no choice to make.
3. P1 and P2: decide the runner's defaults together.
4. P3: the largest gain left in the editor for big documents.
5. A prototype of P4, measured with `canvas/pan` and `canvas/drag`.

## Risks and open questions

- Times come from one laptop that was doing other work. Large ratios are safe; anything under 15% is not.
- P3 and P4 trade simple code for speed. They are worth it only for documents of 1000 nodes and more.

## History

- 2026-12-30: proposed.
