# Growing graphs in the performance suite

> **Date** 2027-01-01 · **Kind** execution · **Status** final · **Base** `wt/litegraph-performance-ad122c` @ `060ce3ea` · **Plan** [R2 of the On Request trial](../memories/research/2026-12-31-on-request-by-size.md)

The suite runs the same work on 100 to 10,000 nodes and shows how its time grows, as a table and as a chart. Nothing in `src/` changed. [Guide](../../tools/bench/README.md#growing-graphs)

## Changes

- **Cases:** `--filter growth` (`scenarios/growth.mjs`) has 35 curves: six situations in five versions each, and five kinds of work on a whole graph. They are left out of a run without a filter and of the allocation budgets.
- **Results must agree:** every version is compared with Always (`like`), and a difference fails the run.
- **Report:** time per node at each size, and "twice the size": how many times longer the work takes on a graph twice as large, from the three largest sizes. From 3 it says `steep`. It informs and never fails a run.
- **Order of the cases:** the first version measured in a process was up to four times faster than the same one later (Bun: 0.36 against 1.4 µs a node), because the JavaScript engine had seen only its calls. Every curve now runs for a moment before anything is timed.
- **Long runs in Firefox:** the page never paused between cases, so a run over 60 s was given up as stuck. It pauses now, for every area.
- A time just under a unit was printed as `1.00e+3 ns`; it is `1.00 µs` now.

## Results

Best of two rounds on a machine in use (load 2.7 of 8). Times per node for 1000 nodes, a tenth of the inputs changing:

| Version | Node.js 22 | Bun 1.5 | Firefox 162 |
|---|---|---|---|
| Always | 1.00 µs | 1.00 µs | 0.92 µs |
| On Request | 0.56 µs | 0.66 µs | 0.58 µs |
| Always, compiled | 0.11 µs | 0.07 µs | 0.10 µs |
| On Request, compiled | 0.11 µs | 0.07 µs | 0.10 µs |
| On Request, compiled, read by the engine | 1.19 µs | 1.16 µs | 1.22 µs |

- **On Request against Always** in Node.js at 1000 nodes: 1.8 times faster when a tenth changes, 2.0 when nothing does, 3.5 when a tenth is read, 3.8 on a long unchanged row; about 15% slower when everything changes.
- **Steps grow with the graph** in every version: twice the nodes take 2.0 to 2.8 times as long up to 3000 nodes. At 10,000 a node costs up to twice as much as at 1000, and in Bun more; those numbers are from a run before the order of the cases was evened out.
- **Loading, saving, ordering and compiling** grow 1.8 to 2.6 times. The [long-row fix](2026-12-31-compile-long-rows.md) holds.
- **One curve is steep: a row of bypassed nodes**, 4.1 to 5.1 times (R6).
- **One reader without a compiled form** makes an On Request row about ten times slower than compiled, at every size (R3).

## Verification

| Check | Result |
|---|---|
| `bun run bench -- --targets node:src,bun:src,firefox:src --filter growth --rounds 2` | Same results in all versions and runtimes; 232 s |
| The page of the report, light and dark | 21 charts, nothing wider than the page |
| `bun run check` | Pass: 2,606 Jest tests, 356 integration tests (5 skipped), the Firefox smoke test, 5 of 5 parity cases. The pause was then limited to timed runs, and the suite's 7 tests, lint and a Firefox run passed again |
| `bun run bench:bytes` | Two of three runs pass; one had `engine/turn@100` over its budget (663 bytes, limit 534) |

The local CI on a clean clone, before the merge into `LG/dev`. A first run of the same commit was stopped from outside (SIGTERM) in the middle of Jest, with no failed test; this is the second, complete run:

`Local-CI: pass fdfe22e node22.23.4 jest 2606/2608 int 356/361 browser 55/55 execution parity 5/5 snapshot ok pack bun 11/11, node 11/11 bun 356/361 perf 38/38`

## Left open

- The runner and the canvas have no curves. Their cases can take `curve` too.
- **The budget of `engine/turn@100` is unreliable:** with the same code it measures 293 to 519 bytes in 16 runs, near its limit of 534. It needs a steadier measurement, not a higher budget.
- R3 to R6 of the trial.
