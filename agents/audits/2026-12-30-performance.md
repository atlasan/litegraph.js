# Performance: engine, model, canvas and runner

> **Date** 2026-12-30 · **Kind** audit · **Status** final · **Base** `LG/dev` content at `a87f5564` (0.18.3-rc.5)

Measured with the [performance suite](../../tools/bench/README.md) on Node 22.23, Bun 1.5 and Firefox 162, and profiled in Node and Chromium. The fixes are in the [first](../executions/2026-12-30-performance.md) and [second](../executions/2026-12-30-performance-follow-up.md) execution records; what is open is in the [proposals](../plans/2026-12-30-performance-next.md).

## Findings

| # | Severity | Finding | Evidence | Since |
|---|---|---|---|---|
| 0 | high | **A saved graph of more than 1000 nodes loses the rest.** `LiteGraph.MAX_NUMBER_OF_NODES` is 1000: `add` refuses further nodes with a log line, `configure` reports success, and saving writes the 1000 that loaded. The validated loader accepts up to 10000, so it does not help. A 1500-node document loaded 1000 and saved 1000 | `src/lgraph.js`, `add`; `src/litegraph.js` | Fixed: loading ignores the limit |
| 1 | high | A pull walked every path to a node, not every node. Time doubled with each layer where paths split and rejoin: 12 layers took 1.4 ms, and 40 would never end | `src/execution.js`, `pull` and `ensureFresh` | Fixed |
| 2 | high | Every added, removed or connected node sorted the whole graph, so building one was quadratic | `src/lgraph.js`, `updateExecutionOrder` | Fixed |
| 3 | high | `delete` on every added node put it in V8's slow dictionary mode for the rest of its life | `src/lgraph.js`, `add`; `src/executionstate.js` | Fixed for these, `_fault`, slot data and widget positions. Open for `color` and link fields (P5) |
| 4 | medium | A class whose `getTitle` reads properties threw and caught an error in every construction | `src/lgraphnode.js`, `computeSize` | Fixed |
| 5 | medium | A node's step went through the hook dispatch even with nothing registered, and a switched-off log call still copied its arguments | `src/callbackhandler.js`, `src/litegraph.js` | Fixed |
| 6 | medium | Each node measured its title on every frame to place badges it did not have, and every label was measured again | `src/lgraphcanvas.js`, `getNodeTitleDecorations`, `fitText` | Fixed |
| 7 | low | Slot colours were read back from the 2D context, which serializes them | `src/lgraphcanvas.js`, `drawNode` | Fixed |
| 8 | medium | A running graph in the runner steps about 900 times a second and uses 9 to 17% of a core with nothing to do | `apps/runner/graphRunners/graphRunner.js` | Setting added; the default is open (P1) |
| 9 | medium | Opening a workflow takes 350 to 500 ms, nearly all of it a new worker loading the library | `apps/runner/server/graphManager.js` | Setting `RUNNER_SPARE_WORKERS` added: 37 ms; the default is open (P2) |
| 10 | medium | Each undo entry is a copy of the whole document: 3.2 MB and about 5 ms per edit at 1000 nodes | `src/lgraph.js` | Fixed: 10 kB an entry kept; the edit costs about 15% more. Undo no longer copies the whole history |
| 11 | low | A pull recurses, so a long row of pure nodes overflows the stack: between 5000 and 8000 nodes now, between 2000 and 3000 before | `src/execution.js`, `ensureFresh` | Fixed: no recursion |
| 12 | low | `check:native` fails on the base commit: 4141 compiler findings and 1100 in loops, over budgets of 4122 and 969 | `tools/native/baseline.json` | Open (P8); 4132 and 1087 after the fixes |

## What did not help

- **Keeping the background canvas instead of resizing it each frame** (`ctx.reset()` or `clearRect`). No reliable difference with one draw per frame, so the code is unchanged.
- **Node's compile cache for the runner's workers.** The gain was within the noise.
- **The minified bundle.** It loads and steps like the full one.
- **Batching the runner's execution-state messages.** A node reports a status only when it changes, so a graph of event chains sent none while running.

## Where the time goes now

- **A step** costs about 1 µs per node, spread over many small parts. No single part stands out any more. A compiled plan does the same work in 15 to 30 ns ([decision 0016](../memories/decisions/0016-compiled-execution.md)).
- **A frame** at zoom 1 with 56 visible nodes takes about 18 ms in Firefox, and the library's own share is under 1 ms. The rest is the browser drawing about 2500 calls. Fewer calls is the only lever left (P4).
- **Graph size still counts, a little.** With the same 56 nodes in view, the library's share is 0.5 ms at 900 nodes and 1.8 ms at 5000, because every frame looks at every node and link. Links off screen are now skipped from the boxes of their nodes. A pointer move costs 16 and 48 µs.

## Verdict

Findings 1 to 3 made cost grow faster than the graph, and they are gone. Finding 0 lost work, and loading now ignores the limit. What else remains needs a choice, because it changes a default, costs memory or changes how something is drawn.
