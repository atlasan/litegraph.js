# Performance suite

Measures the library in Node, Bun, a compiled Bun binary and Firefox, and the headless runner through its WebSocket. Each case can be compared with any commit.

```bash
bun run bench -- --targets node:src --filter engine --ref v0.18.3-rc.5
```

(or `npm run bench -- …`). Results go to `.lg/bench/`, which Git ignores: `latest.json`, and the last 60 runs in `runs/`.

## What to run

| I want to | Command |
|---|---|
| See everything there is | `bun run bench -- --list` |
| Check a change against the last commit | `bun run bench -- --ref HEAD --filter engine,model` |
| See what a graph costs against plain code | `bun run bench -- --targets node:src,bun:src --filter jobs` |
| See how time grows with the graph | `bun run bench -- --targets node:src --filter growth` |
| Compare runtimes and builds | `bun run bench -- --targets node:src,bun:src,bun-compiled:headless,node:mini` |
| Measure drawing | `bun run bench -- --targets firefox:src --filter canvas --ref HEAD` |
| Measure the runner | `bun run bench -- --targets runner:node,runner:bun --filter runner` |
| Find what is slow | `bun run bench -- --profile engine/turn@1000` |
| Check allocations against `budgets.json` | `bun run bench:bytes` |
| Measure a runner setting | `bun run bench -- --targets runner:node,runner:node+compiled --filter runner` |
| Get a page of the last run and the trend | `bun run bench:report`, then open `.lg/bench/report.html` |
| Use another browser | `bun run bench -- --serve 8137 --filter canvas`, then open the address |

`--rounds 5` gives steadier times, `--fail-over 1.3` exits with 1 when a case is 1.3 times slower than `--ref` in its best and in its middle round, `--all` adds the large sizes.

**Targets** are `<runtime>:<build>`: `node`, `bun`, `bun-compiled` and `firefox` with `src`, `headless`, `full`, `standard` or `mini`; `runner:node` and `runner:bun` start `apps/runner`, and `runner:packed`, `runner:bytecode` and `runner:aot` the [executables](../../docs/development.md#runner-executable) Bun makes of it (their CPU time is read on Linux only). A `+` adds a setting: `+compiled`, `+graph` (whole graphs only), `+rate60`, `+auto`, `+cold` (no spare worker), `+request` (`RUNNER_ON_REQUEST`), `+skip` (`RUNNER_SKIP_UNCHANGED`), or any one as `+RUNNER_COMPILED=math/`. Every build except `src` needs `bun run build` first, and so does the runner, which loads the local build.

## Reading the results

- **Time** is the fastest of many short batches, over all rounds. Other work on the machine only adds time, so the fastest is the closest to the cost of the code.
- **Differences under 15% mean nothing** in one run on a busy machine. Repeat with `--rounds 5` before believing them. The header shows the load.
- **Allocations** are steadier than times. That is why the budgets hold bytes. Each case runs in a process of its own and is measured until the number stops falling, so most cases repeat within 2%, also on a busy machine. `subgraphs/instances@20` was seen at 1.36 times, so a budget still fails only above 1.5 times.
- **2D calls** are listed under the canvas table. They are the same on every machine.
- **Canvas frames** are drawn one per animation frame, as an editor does. `canvas/library` draws to a context that does nothing: the library's share without the browser's.
- **A base too slow to finish** a canvas case is reported as an error: before the lazy execution order, building the 5000-node page took over a minute.
- **`check` values**: every target must compute the same result. A difference is a `PROBLEM` and exit code 1.

## Jobs against plain code

A job is written in up to five versions, all given the same inputs:

| Version | What it is |
|---|---|
| `plain` | One function, as a programmer would write it |
| `steps` | A list of functions and an array for their values: the least any graph interpreter does |
| `one-node` | The plain function in one node: the fixed cost of a graph |
| `graph` | Base nodes, wired as a user would |
| `compiled` | The same graph through the compiled stepper |

"Times plain" divides a version's time by the plain code's. Read it beside the time: 400 times almost nothing is still very little. The cost is per node, so it shows in jobs of many tiny nodes and disappears in nodes with real work. The plain code depends on what the JavaScript engine makes of it, so the ratios inform and never fail a run.

To add a job, copy a file of `jobs/` and list it in `scenarios/jobs.mjs`. A result that is not the plain code's is a `PROBLEM`.

## Growing graphs

`--filter growth` runs the same work on 100, 300, 1000 and 3000 nodes, and on 10,000 with `--all`. It takes about a minute per target and is left out of a run without a filter.

| Cases | What they show |
|---|---|
| `growth/wide-*`, `growth/deep-*` | One step in Always and On Request, by the engine (also with [`SkipUnchanged`](../../docs/guide.md#running-only-what-is-needed)) and compiled, when all, a tenth or none of the inputs change, or a tenth of the rows is read. All versions must compute the same |
| `growth/*-request-reader` | The compiled stepper when a node without a compiled form reads each row: only that node and the input run on the engine |
| `growth/work-*` | Load, save, compute the order, compile a long row, and step a row of bypassed nodes |

The result is a table for each situation, with a chart in `bun run bench:report`. **Time is per node, so a flat line is good:** twice the nodes take twice the time. "Twice the size" says how many times longer the whole work takes on a graph twice as large, from the three largest sizes: 2 follows the size, 4 its square. From 3 it is marked `steep`. Large graphs no longer fit the processor's caches, so up to about 2.5 is normal, and in Bun up to 3 at 10,000 nodes. The mark informs and never fails a run.

With `--ref`, every case is also listed with its change. An older commit can be too slow for the large sizes: before `7a9b69ab`, compiling a row of 1000 took half a minute. Then name the sizes: `--filter "/^growth.*@(100|300)$/"`.

To draw another scenario as a line, give it `curve: { group, line }` and at least three sizes. `like: '<scenario>'` makes another result than that scenario's a `PROBLEM`.

## Structure

| Path | Holds |
|---|---|
| `run.mjs` | The command: targets, rounds, comparison, exit code |
| `core/` | Timing, loading a build, the case list, the report as text and as a page, another commit's sources |
| `packs/graphs.mjs` | Graph shapes: control graph, chain, lattice, document |
| `packs/probe.mjs` | The `bench/*` nodes, for paths no base node isolates |
| `scenarios/` | The cases, one file per area |
| `jobs/` | Jobs written as plain code and as graphs, one file each |
| `hosts/` | How a case is run: process, compiled binary, browser page, runner |

Scenarios use the base nodes where they can. `bench/*` nodes exist only where a base node's own work would hide the engine's. The suite raises `LiteGraph.MAX_NUMBER_OF_NODES`, whose default of 1000 would cut the large cases short.

## Add a case

Add an object to the file of its area in `scenarios/`:

```js
{
    id: 'engine/my-case', title: 'What a reader should know', unit: 'node', sizes: [100, 1000],
    setup({ graphs, LiteGraph }, size) {
        const { graph } = graphs.chain(size, 'bench/add');
        return {
            run: () => graph.runStep(1),   // timed
            ops: size,                     // one run counts as this many units
            check: () => graph.iteration,  // optional: the same in every target
            before: () => {},              // optional: before each run, not timed
            teardown: () => {},            // optional
        };
    },
}
```

- `needs: ['canvas']` or `['compile']` skips targets without it; `paced: true` draws once per animation frame.
- A new area is a new file, listed in `core/suite.mjs`.
- Runner cases (`scenarios/runner.mjs`) have `run(client, graphs, size)` instead, and talk to the server.
- Then run `bun run bench -- --bytes --update-budgets --filter <case>` and commit `budgets.json`.

## In the local CI

`bun run ci:local HEAD --perf` checks allocations and can fail the run. `--bench` times against the last release tag and only informs. See [development](../../docs/development.md#performance-suite) for when to run what.

`tools/tests/bench.test.mjs` runs the engine cases for a moment in the gate, so a scenario cannot rot unnoticed.

Related: `bun run bench:draw` compares the canvas with extensions and reroutes, and `bun run check:native` audits Bun's compiled builds. See [development](../../docs/development.md#performance-suite).
