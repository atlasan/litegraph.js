# Performance suite: the same jobs as plain code and as graphs

> **Date** 2026-12-31 · **Kind** plan · **Status** in progress · **Base** `wt/litegraph-performance-ad122c` @ `4ddbf496`, the same content as `LG/dev` @ `464fd198`

> S1, S2 and G1 are done: [record](../executions/2026-12-31-plain-code-comparison.md). G3 is done: [record](../executions/2026-12-31-loop-held-values.md).

Add a `jobs` area to the [performance suite](../../tools/bench/README.md): real jobs, each written as plain JavaScript and as a graph, checked for the same result and reported as "times plain code". Today the suite compares LiteGraph only with itself, so it can say a step got faster and not whether it is fast.

## Context

The suite covers commits, runtimes, builds and settings (idea DEV-02, priority M2; [what is next](2026-12-30-performance-next.md)). Comparing with plain code answers three other questions:

1. **What does a graph cost** for a given job, and when does it not matter?
2. **How much of that is LiteGraph**, and how much would any graph interpreter cost?
3. **Which advice is true**: compile it, use bigger nodes, pass lists instead of looping?

## Trial

A throwaway script, two runs in each runtime, every version checked for the same result. The machine was very busy (load 23 to 27 on 8 threads), so read these as sizes, not as exact numbers. Times are for the whole job, in µs.

| Job | Version | Node.js 22 | Bun 1.5 | Times plain, Node.js |
|---|---|---|---|---|
| 8 sensor channels, 41 nodes: scale, sine, offset, clamp, root | Plain code | 0.3 | 0.2 | 1 |
| | Minimal interpreter: a loop over a list of functions | 1.3 to 1.5 | 0.4 to 0.6 | 4 to 5 |
| | The whole job in one custom node | 1.7 to 8.3 | 2.2 to 2.9 | 5 to 28 |
| | One-operation nodes (Multiply, Sine…) | 106 to 109 | 104 to 121 | about 350 |
| | The same, compiled stepper: 9 of 41 nodes compiled | 127 to 139 | 126 to 138 | 410 to 470 |
| | Operation nodes | 88 to 93 | 63 to 68 | about 300 |
| | The same, compiled stepper: all nodes compiled | 19 to 20 | 11 | about 65 |
| Clean a text of 5 words, 6 nodes | Plain code / graph | 1.8 / 22 | 0.9 / 14 | 12 |
| The same with 5000 words | Plain code / graph | 660 / 810 | 400 / 810 | 1.1 to 1.4 |
| Double 10 numbers, one node on a list | Plain code / graph | 0.08 / 5.3 | 0.07 / 3.7 | 66 to 72 |
| Double 10000 numbers | Plain code / graph | 33 / 34 | 17 / 38 | about 1 |
| Sum of squares, 100 rounds of a For node | Plain code / graph | 0.2 to 0.4 / 870 to 1460 | 0.14 / 1280 to 2430 | thousands |

### What it already shows

- **The cost is per node, not per amount of data.** A node costs about 2 to 3 µs here (1.8 on a quieter machine, see the [record](../executions/2026-12-31-step-rates-and-compile-scope.md)). A node with 20 µs of work or more therefore loses about 10% or less. Small sums lose nearly everything.
- **Most of the cost is LiteGraph's own.** The minimal interpreter also keeps every value and is some 70 times faster than the engine. It does far less: no modes, events, status or links to follow. It marks the floor, not a target.
- **Compiled graphs still have room**: with every node compiled they take about 14 times as long as the minimal interpreter in Node.js, and 20 in Bun.
- **The compiler misses the newer nodes (G1).** 30 pure `math/*` types have no compiled form, among them Multiply, Add, Sine and Equal; so do 18 `string/*` and 13 `basic/*` types. With few of them compiled, the compiled stepper was slower than the engine.
- **Loops are the most expensive way to work (G2)**: 9 to 24 µs a round for three nodes. A node that takes the whole list costs next to nothing extra.
- **A loop can give a wrong total without a word (G3).** A Data Store in its default mode, Always, is not run again inside a loop, so a running sum keeps only its last round: 9801 instead of 328350. On Request gives the right sum. This was the documented rule, but `graph.checkExecution()` reported nothing. It does [now](../../docs/guide.md#a-value-kept-from-round-to-round).

## Scope

- In: jobs in Node.js, Bun, compiled Bun and Firefox; the report's new column; the fixes G1 to G3 as separate work.
- Out: comparing with other node editors or with WebAssembly; making the timings fail a run.

## The jobs

Each job is one file with up to five versions, all given the same inputs and checked for the same output.

| Version | What it is | What it tells |
|---|---|---|
| `plain` | What a programmer would write, in one function | The base, 1× |
| `steps` | A list of functions and a value array, one entry per node | The floor of any graph interpreter |
| `one-node` | The plain function in one node | The fixed cost of a graph and a step |
| `graph` | Base nodes, wired as a user would | What people get |
| `compiled` | The same graph through the compiled stepper, with the number of nodes compiled | What compiling gives back |

| # | Job | Sizes | What it isolates |
|---|---|---|---|
| J1 | Sensor channels: scale, sine, offset, clamp, root | 8 and 100 channels | Many tiny nodes |
| J2 | Clean a text: trim, lowercase, replace, split, join | 5 and 5000 words | Node work against node cost |
| J3 | Change a list in one node | 10 and 10000 numbers | Passing data by reference |
| J4 | Sum in a loop, with For and Data Store | 10 and 100 rounds | Events, scopes and pulls |
| J5 | The same sum with one node on a list | 10 and 100 items | The advice "pass lists" |
| J6 | Order records: read fields, compute a total, build an object | 1 and 100 records | Objects and paths |
| J7 | Rules: compare, AND/OR, branch, counter | 10 and 100 rules | Branching; plain code skips what it does not need |
| J8 | Only one of 100 inputs changed | 1 and 100 changed | Where a graph can win: plain code recomputes all, On Request nodes do not |
| J9 | Vectors: move and normalize points | 10 and 1000 points | Allocation of small arrays |
| J10 | A function used 20 times: call it, or a subgraph | 20 | Cost of subgraphs against calls |
| J11 | Set up once and run once: build, configure and one step | 40 nodes | Short jobs, where loading dominates |

Beside the jobs, one **curve**: a node that works for 0, 1, 10, 100 and 1000 µs, as plain call and as a node. It gives one number to publish: how much work a node must do before the graph costs under 10%.

## Steps

| # | Step | What it touches | Acceptance check | Effort |
|---|---|---|---|---|
| S1, done | The `jobs` area with J1 to J5 | New `tools/bench/scenarios/jobs.mjs` and `tools/bench/jobs/`, `core/suite.mjs` | `bun run bench -- --filter jobs` runs in Node.js and Bun; a version with another result is a `PROBLEM` | M |
| S2, done | "Times plain" in the report, and the cost per node over plain | `core/report.mjs`, `core/html.mjs`: a case names its base case | The text and the page show the ratio; a test covers it | S |
| S3 | The curve | A `bench/work` node in `packs/probe.mjs` | The 10% point is printed with the run | S |
| S4 | J6 to J11 | More files in `tools/bench/jobs/` | As S1; J8 also checks how many nodes ran | M |
| S5 | Allocation budgets for the graph versions | `budgets.json` | `bun run bench:bytes` covers them; ratios stay informative only | S |
| S6 | A short guide: when a graph is fast enough, and how to make it so | `docs/guide.md`, with numbers from a quiet machine | Every claim names its case | S |

Fair play, checked in S1: inputs change every run, results are used so nothing is optimized away, plain code is ordinary code and not tuned, and every job says what the graph does in addition.

## Fixes it points to

| # | Fix | What it touches | Expected |
|---|---|---|---|
| G1, done for `math/*` | Compiled forms for the one-operation nodes | `src/compile/forms.js`: the 30 `math/*` types first, then `basic/*`, `logic/*` and `string/*` | J1 compiled goes from no gain to about 5 times faster, as with Operation nodes |
| G2, profiled | Make a loop round cheaper | `src/execution.js`; see [Investigations](#investigations) | No single slow spot, so several small gains or a compiled loop body |
| G3, done | Report a stored value that a loop cannot refresh | `graph.checkExecution()`, with a fix that sets the node to On Request | A note instead of a wrong total. The default mode stays |
| G4 | Check for edits without visiting every node in every step | `CompileGuard.current` in `src/compile/plan.js`: it compares each node's mode, hooks and properties, because `node.properties.x = 1` is not announced | The check takes over 40% of a compiled step; without it a node takes 0.03 µs instead of 0.18 |

**Recommended order:** G4 and G2, measured by J1 and J4; then S3 and the rest. When a held value should show at all is the user's [decision 0018](../memories/decisions/0018-when-held-values-show.md).

## Investigations

Questions to answer before building; none is approved work.

| # | Question | How | Decides |
|---|---|---|---|
| I1 | How much of a loop round is needed? Its cost is spread: `doExecute` 14%, `runStale` 11%, `ensureFresh` 7%, the rest under 5% each | Leave out one part at a time in J4 (clock, bound properties, origins, status) and measure | Whether small gains add up to 1.5 times or more |
| I2 | Can the pure nodes in a loop's body run compiled between rounds? | A trial on J4 with the forms of G1, by hand | Whether G2 is worth more than I1 gives |
| I3 | What changes if held values show at once? | Option C of 0018 on the examples, the tests, the compiled stepper and the user's own graphs | Decision 0018 |
| I5 | Should graphs run On Request throughout, for the runner and for speed? | [First trial](../memories/research/2026-12-31-on-request-by-size.md) over 10 to 10,000 nodes: 1.4 to 4.5 times faster in the engine when part changes or is read; compiling long rows is [fixed](../executions/2026-12-31-compile-long-rows.md), the suite has the [curves](../executions/2027-01-01-growth-curves.md), and [R3 and R6](../executions/2027-01-01-bypassed-rows-and-engine-readers.md) are done; R4 and R5 are [settings](../executions/2027-01-01-skip-unchanged-and-pure-on-request.md), off | Whether the runner turns them on by default |
| I4 | Can the loop check follow subgraphs, functions and named events without a false alarm? | Only if 0018 stays with A or B: collect real graphs first | Option D of 0018 |

## Risks and open questions

- **Ratios can mislead.** "350 times slower" for 0.1 ms of work is still 0.1 ms. The report shows the time beside every ratio.
- **Plain code is easier for the engine to optimize**, and a different JavaScript version moves the ratio without any change here. So ratios inform and never fail a run.
- **The numbers above need a repeat** on a quiet machine before they go into `docs/`.

## History

- 2026-12-31: proposed, with the trial above.
- 2026-12-31: S1, S2 and G1 (Math) done; G4's cause found.
- 2026-12-31: G3 done; G2 profiled; investigations I1 to I4 added.
- 2026-12-31: I5 added with a first trial over growing sizes.
- 2027-01-01: growing sizes and their curves added to the suite (R2 of the trial).
