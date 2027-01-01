# On Request everywhere, over growing graphs

> **Date** 2026-12-31 · **Kind** research · **Status** trial, proposals open · **Base** `LG/dev` @ `29b17b7e`

**Question:** for the runner and for speed, should every node be On Request, except those that must act? Measured on graphs from 10 to 10,000 nodes instead of at one size.

**Answer:** in the engine, yes when only part of the graph changes or is read; it costs 10 to 35% more when everything changes. A fully compiled graph is far faster than either, and the mode then hardly matters. Using both together needs two fixes first.

## Trial

A throwaway script. Sources publish only when their value changes, outputs are Always (something must ask), everything between is a pure Operation node. **Wide:** rows of six nodes. **Deep:** one row. Six versions gave the same results in every finished case. Node.js 22 and Bun 1.5, medians of five short samples on a machine in use (load 3 to 4 on 8 threads): read them as sizes. At 10,000 nodes all versions were in memory together and the numbers scatter by a factor of two, so they are left out of the table.

How many times faster On Request is than Always in the engine (Node.js; under 1 is slower):

| Graph | 100 nodes | 1000 | 3000 |
|---|---|---|---|
| Wide, all values change | 0.87 | 1.5 (one disturbed sample set; 0.8 to 1.0 at other sizes) | 0.80 |
| Wide, 10% change | 1.4 | 1.5 | 1.9 |
| Wide, 1% change | 1.6 | 1.8 | 2.1 |
| Wide, nothing changes | 1.6 | 2.3 | 2.1 |
| Wide, all change, 10% is read | 3.2 | 4.2 | 4.5 |
| Deep, value changes | 0.87 | 0.83 | 0.75 |
| Deep, nothing changes | 3.8 | 2.9 (Bun) | not measured |

One step of the wide graph with 1000 nodes and 10% changing, in µs:

| Version | Node.js | Bun |
|---|---|---|
| Always | 1340 | 1590 |
| On Request | 879 | 795 |
| Always, compiled except sources and outputs | 430 | 390 |
| On Request, the same | 857: nothing compiled | 1490: nothing compiled |
| Always, all compiled | 143 | 59 |
| On Request, all compiled | 163 | 71 |

## Findings

1. **Skipped nodes are not free.** With nothing changed, 2 of 1000 nodes in a row ran, yet the step still took a third of the time of running all: the pull visits every node to learn that it is fresh.
2. **Compiled graphs do not use "unchanged".** They take the same time whether everything or nothing changed.
3. **One reader without a compiled form stops the compiling of all On Request nodes behind it** ("a node on the engine reads it on request"). The same nodes in Always mode stay compiled.
4. **Defect: that case can freeze.** Compiling a row of such nodes took 37 ms for 100, 259 ms for 200, 2.3 s for 400 and 34 s for 1000. `MixedPlan.build` in `src/compile/mixed.js` takes out one node per round and checks all others again. It affects anyone who uses the compiled stepper on a long row, the runner's compiled option included.
5. **Defect: compiling a row of 10,000 On Request nodes overflows the call stack** in Node.js (`run` in `src/compile/plan.js` calls itself). The engine's own pull was fixed for this before.

## Proposals

| # | Proposal | Touches | Effort |
|---|---|---|---|
| R1, [done](../../executions/2026-12-31-compile-long-rows.md) | Fix both defects: take out a whole chain at once; a loop instead of recursion | `src/compile/mixed.js`, `plan.js`, tests with rows of 1000 and 10,000 | S |
| R2, [done](../../executions/2027-01-01-growth-curves.md) | Growing sizes in the suite: an area `growth` with this trial, and a curve per version in the report | `tools/bench/scenarios/`, `core/report.mjs` | M |
| R3, [done](../../executions/2027-01-01-bypassed-rows-and-engine-readers.md) | Keep On Request nodes compiled when an engine node reads them: compute them before that node's turn, as for Always | `src/compile/mixed.js`; must keep "runs only when read" for nodes that are not pure | M |
| R4, [done as a setting](../../executions/2027-01-01-skip-unchanged-and-pure-on-request.md), off | Skip what did not change without visiting it: a change marks what depends on it | `src/execution.js`, `src/compile/` | L, a trial first |
| R5, [done](../../executions/2027-01-01-skip-unchanged-and-pure-on-request.md), off | A setting that runs a graph's pure nodes on request without changing the saved modes, for the runner | `apps/runner`, `src/execution.js` | M, after R1 and R3 |
| R6, [done](../../executions/2027-01-01-bypassed-rows-and-engine-readers.md) | Pull a row of bypassed nodes once per step. In the engine each of them pulls the whole row before it: 1.6 s for 2000 in a row, 5.7 s for 4000 | `src/execution.js` | S to M |

All six are done. Left: whether R4 and R5 should be on by default in the runner.

**What cannot be On Request:** outputs and other nodes that act (they are what asks), nodes that send events, and nodes that need every step (Timer, Delay, smoothing). New pure nodes already start On Request under `ancestors`; graphs saved in Always keep it. For values kept in loops, On Request is also the right mode ([0018](../decisions/0018-when-held-values-show.md)).
