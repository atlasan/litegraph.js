# Jobs as plain code and as graphs, and compiled number nodes

> **Date** 2026-12-31 · **Kind** execution · **Status** final · **Base** `wt/litegraph-performance-ad122c` @ `a98c343d` (`LG/dev` at `47807190`) · **Plan** [Performance suite: the same jobs as plain code and as graphs](../plans/2026-12-31-plain-code-comparison.md)

The suite now runs five jobs (J1 to J5) as plain JavaScript and as graphs and reports "times plain" (steps S1 and S2). The 30 Math nodes with one operation compile (G1).

## Changes

- **Jobs:** `tools/bench/jobs/` has one file per job; `scenarios/jobs.mjs` runs its versions on the same inputs, another one in every run. A version whose result is not the plain code's is a `PROBLEM`.
- **Report:** a "times plain" column in the text and on the page, beside the time. The allocation check leaves the jobs out.
- **Probe nodes:** `bench/value` (an input the host sets) and `bench/apply` (one function as a node). The suite now also loads the list nodes from `src/`, so `editor/search` looks through more types than in earlier runs.
- **Compiler:** one form serves every number node made with `defineDataNode`, through its `compute`; Multiply uses it too. While all values are numbers it calls `compute`. For anything else, and for problems `compute` throws, it runs the node's own `onExecute`, so policies, reports and the `valid` and `error` outputs are the engine's.

## Results

Node.js 22 and Bun 1.5, the machine busy (load 9 on 8 threads). Differences under 15% mean nothing.

**Compiled sensor job, before and after**

| Graph | Runtime | Compiled nodes | Before | After | Engine, after |
|---|---|---|---|---|---|
| 41 nodes | Node.js | 9 → 41 | 61 µs | 16 µs | 68 µs |
| 41 nodes | Bun | 9 → 41 | 74 µs | 15 µs | 82 µs |
| 501 nodes | Node.js | 101 → 501 | 796 µs | 178 µs | 803 µs |
| 501 nodes | Bun | 101 → 501 | 946 µs | 215 µs | 1086 µs |

**Times plain code**, one round; the time of the graph in brackets

| Job | Node.js | Bun | Firefox |
|---|---|---|---|
| Sensor, 41 nodes | 380 (52 µs) | 780 (106 µs) | 410 (61 µs) |
| The same, compiled | 150 (21 µs) | 73 (10 µs) | 83 (12 µs) |
| Text of 5 words, 6 nodes | 11 (12 µs) | 21 (12 µs) | 28 (11 µs) |
| Text of 5000 words | 1.4 (782 µs) | 1.8 (589 µs) | 2.1 (500 µs) |
| Double 10 numbers, one node | 41 (2.8 µs) | 44 (2.7 µs) | 54 (4.2 µs) |
| Double 10000 numbers | 0.7 (33 µs) | 0.8 (13 µs) | 0.8 (28 µs) |
| Sum of squares, 100 rounds of For | 3600 (775 µs) | 9900 (986 µs) | 3200 (810 µs) |
| The same sum with list nodes | 77 (17 µs) | 120 (13 µs) | 61 (14 µs) |

- **Lists instead of loops:** for 100 items the list nodes are 45 to 80 times faster than the For node.
- **Under 1 for the long list** is no magic: Operation reuses its result list, and the plain code makes a new one.

## Found

- **What is left in a compiled step (G4):** `isCurrent`, the check for edits, takes over 40% of it at 501 nodes. `compileGraph` alone, which leaves the check to its caller, takes 0.03 µs a node where the stepper takes 0.18.

## Verification

- Compiled against engine on random graphs, 400 for each of the 3 execution models, now with words, missing values, `on_invalid` policies and `valid`/`error` outputs on number nodes; mixed graphs with their usual count.
- New test: six number nodes under every policy, fed numbers, words, `true`, `null`, `undefined` and `NaN`; same values, reports, errors and events as on the engine, and links left alone until `flush()`.
- The jobs give the plain code's result in Node.js, Bun, a compiled Bun binary and Firefox.
- `Local-CI: pass aefa32a node22.23.4 jest 2597/2599 int 350/355 browser 55/55 execution parity 5/5 snapshot ok pack bun 11/11, node 11/11 bun 350/355 perf 38/38` (with `LG/dev` at `251c9b20` merged)
- `bun run check`: passed (Jest 2596 of 2598, 2 to do; integration 350 of 355, the others skipped; execution parity 5 of 5). `bun run bench:bytes`: within budget, none raised.

## Left open

- J6 to J11, the cost curve, budgets and the guide (S3 to S6); G2, G3 and G4 of the plan.
- The one-operation nodes of the other families still have no compiled form. The form takes any `compute` over numbers; those of Text and Basics need one that checks other types.
