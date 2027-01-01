# Bypassed rows, readers on the engine and steady budgets

> **Date** 2027-01-01 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `d573a8a9` · **Plan** [R3 and R6 of the On Request trial](../memories/research/2026-12-31-on-request-by-size.md)

The three items the [growth curves](2027-01-01-growth-curves.md) left open. Saved graphs, values and run counts stay the same, apart from the two cases under [Left open](#left-open).

## Changes

- **Rows of bypassed nodes (R6), `src/execution.js`:** each node of the row takes a turn, and each turn walked the whole row before it. A bypassed node now remembers, in its own turn, the links that its data comes from. Until one of them changes, a pull looks at those only. It walks the row as before when this is not certain: before the node's turn, in a feedback loop, or after the mode or a property of a bypassed node changed, or an event passed through one, within the step.
- **On Request nodes read by a node on the engine (R3), `src/compile/mixed.js`:** the stepper puts a compiled region right before the reader's turn, and the engine's pull finds the values there. A forced read later in that turn checks for newer data and gives the graph back to the engine if there is any. Nodes with state are included: they run only when their reader does.
  - Not for a reader with a connected event input, or one that is On Request or bypassed itself: something else can pull those at any time.
  - Readers all along one long row would each compute it again. Beyond 20,000 steps and guards plus 16 per node, those nodes stay on the engine.
- **Allocation check, `tools/bench/`:** a case gave 293 to 519 bytes because of the cases before it in the same process. Each case now has its own process, four at a time, and is measured until the number stops falling. New budgets for every case; the limit is the same.

## Results

Node.js, time per node, before and after, two comparisons on a machine in use (load 6 to 9 of 8):

| Case | Before | Now |
|---|---|---|
| Row of 100 bypassed nodes | 10.7 to 11.6 µs | 1.3 to 1.5 µs |
| The same, 1000 | 116 to 134 µs | 1.3 to 1.6 µs |
| The same, 10,000 | not measured | 1.5 µs |
| Short On Request rows, compiled, read by the engine, 1000 nodes | 0.88 to 1.05 µs | 0.26 to 0.29 µs |
| One long row, the same, 1000 nodes | 1.06 to 1.17 µs | 0.09 to 0.11 µs |

Plain turns and pulls are within 6% in the second comparison, which is noise. Three complete allocation runs of the same code differ by at most 7% in all but two cases (`families/logic@20` 1.14 times, `subgraphs/instances@20` 1.36); `engine/turn@100` gave 274 bytes each time. The check takes 27 to 37 s, as before.

## Verification

| Check | Result |
|---|---|
| 1000 random graphs of mostly bypassed nodes, with nodes that change others in the middle of a step | Same values and run counts as walking the rows. An earlier round found two differences, from a property edited within the step; fixed, with tests |
| Mixed random graphs, 200 to 300 seeds of each of the nine kinds | Same values as the engine |
| `bun run check` | Pass: 2,606 Jest tests, 367 integration tests (5 skipped), the Firefox smoke test, 5 of 5 parity cases |

The local CI on a clean clone, with the widget input editing of `LG/dev` merged in:

`Local-CI: pass 03168ee node22.23.4 jest 2621/2623 int 367/372 browser 55/55 execution parity 5/5 snapshot ok pack bun 11/11, node 11/11 bun 367/372 perf 38/38`

## Left open

- R4 (skip what did not change without visiting it) and R5 (a runner setting that runs pure nodes on request) of the trial, both for a decision.
- Two changes within a step no longer reach the nodes further along a bypassed row in the same step: a value that other code sets on the output of a bypassed node after its turn, and a mode written to `node.mode` directly instead of with `changeMode`. The next step works from the new mode, and passes the source's data on as always.
- The runner and the canvas have no curves.
