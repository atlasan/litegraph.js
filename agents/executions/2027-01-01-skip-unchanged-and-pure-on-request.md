# Skipping what did not change, and pure nodes on request

> **Date** 2027-01-01 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `9980d298` · **Plan** [R4 and R5 of the On Request trial](../memories/research/2026-12-31-on-request-by-size.md)

The last two proposals of the trial, as two settings that are off. [Guide](../../docs/guide.md#running-only-what-is-needed)

## Changes

- **Skip what did not change (R4), `src/execution.js`:** `LiteGraph.Execution.SkipUnchanged`. An output that gets another value, `setProperty`, `changeMode` and a refresh take a mark from all nodes that depend on them. A pull does not enter a node that still has its mark. A number, text or boolean set again is no change for a pure node, so the work also ends where a result stays the same.
- **Pure nodes on request (R5):** `ExecutionEngine.runPureOnRequest(graph)` switches the pure Always nodes of a running graph to On Request and gives back `asSaved(fn)`, which saves with the modes the nodes had. It leaves alone nodes with connected event outputs, with inputs bound to a property, on a loop of data links, or read in a host phase.
- **Runner:** `RUNNER_SKIP_UNCHANGED` and `RUNNER_ON_REQUEST`. A workflow without an execution model runs under `legacy`, where nothing is pulled; the log then says that the setting changes nothing.
- **Suite:** a line "On Request, skipping what did not change" in the growth curves, a runner case `runner/still` in which nothing changes, and the runner flags `+request` and `+skip`.

## Why both are off

- **A direct write is no longer seen by itself.** Each pull compares the property values of every node, so it notices `node.properties.x = 1`. Skipping the node skips that too: such code has to call `ExecutionEngine.touch(node)`. The library's own edits do.
- **It costs time when everything changes**, see below.
- **On Request shows a value sooner** where an event changes it in the middle of a step: within that step, not in the next.

## Results

Node.js, time per node, 1000 nodes, best of three rounds in one process (load about 5 of 8):

| Graph | Always | On Request | Skipping |
|---|---|---|---|
| Short rows, every input changes | 1000 ns | 1177 ns | 1357 ns |
| A tenth of the inputs changes | 989 ns | 549 ns | 378 ns |
| 1% changes | 970 ns | 483 ns | 273 ns |
| Nothing changes | 984 ns | 468 ns | 260 ns |
| One long row, nothing changes | 1092 ns | 288 ns | 37 ns |

The suite gave the same order on Node.js and Bun, with larger numbers on a busier machine. In "one long row, its input changes" skipping was faster too (646 against 1255 ns), because the row's results settle on the same number.

CPU time of the runner per step, 1000 nodes, best of five rounds (load 7 to 8 of 8):

| Graph | As saved | `RUNNER_ON_REQUEST` | Both settings |
|---|---|---|---|
| Everything changes | 13.8 ms | 15.0 ms | 15.4 ms |
| Nothing changes | 7.9 ms | 4.5 ms | 1.5 ms |

One run before it showed up to 2.6 times for the first row; the same graph in the engine alone, versions in turn, took 1.08 to 1.20 times, and the repeat agrees with that. `RUNNER_COMPILED=1` took 2.4 to 3.0 ms on the first graph: where most nodes compile and values change, it is the better choice.

With the settings off, `engine/*` against `LG/dev` was 0.96 to 1.17 times as fast, which is noise.

## Verification

| Check | Result |
|---|---|
| 600 random graphs, mostly On Request, with nodes that change values, modes, properties and links of others within a step: skipping against visiting | Same values in every step; no node runs more often |
| 600 random graphs, `runPureOnRequest` against the graph as saved, with and without skipping | Same outputs of every node that still runs in each step, same data read |
| A row of 50: each kind of change by itself, `touch` after a direct write, switching the setting, a compiled stepper beside it | Pass |
| The runner with the settings off, on, and with `RUNNER_COMPILED=1` | Saved and synced modes are the file's own |
| `bun run check` | Lint, builds, types, 2,621 Jest tests and 376 integration tests (5 skipped) pass. Its Firefox smoke test stopped after 39 of 55 checks on a busy machine, with icons still loading when the page moved on; run again with the parity check: 55 of 55, and 5 of 5 |
| `bun run bench:bytes` | Within the budgets |

The random graphs leave out nodes that count their runs, such as Average. Such a node ran a second time in a step when the same value was sent twice; with skipping it does not. That is in the guide and has a test.

The local CI on a clean clone, before the merge into `LG/dev`:

`Local-CI: pass a14b41f node22.23.4 jest 2621/2623 int 376/381 browser 55/55 execution parity 5/5 snapshot ok pack bun 11/11, node 11/11 bun 376/381 perf 38/38`

## Left open

- Whether the runner should turn these on by default. The numbers say it depends on the workflow.
- Compiled code does not skip: a compiled graph takes the same time whether anything changed or not.
- Nodes behind a bypassed node are looked at as before.
