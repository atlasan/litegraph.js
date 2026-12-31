# Step rates, compile scope and runner executables

> **Date** 2026-12-31 · **Kind** execution · **Status** final · **Base** `dd7a7280` (the performance work merged with `LG/dev` at `f79407d8`; later merged with `707589a5`) · **Plan** [Performance: what to do next](../plans/2026-12-30-performance-next.md)

Decided and done: a spare runner worker by default (P2), optional step rates with presets (P1), and the choice of what runs compiled (P6). The runner now also works in all three kinds of executable Bun makes.

## Changes

- **Spare worker:** `RUNNER_SPARE_WORKERS` is 1 by default; 0 turns it off.
- **Step rates:** `StepPacer` (`src/steppacer.js`), `graph.start(0, { rate })` and `graph.setStepRate(rate)`, in the browser too. A rate is a number, `max` or `auto`; the presets are 240, 180, 120, 90, 72, 60 and 30. Without a rate nothing changes.
  - In the runner: `RUNNER_STEP_RATE`, a `rate` for one graph over the WebSocket, and a selector on the page.
  - `auto` takes the lowest preset at which no node loses work. A type declares its need in `execution.rate`; Timer, Delay, Debounce and Throttle do. Other nodes that compute in the steps get 60, a graph that only waits for events 30, and a wait that comes from a wire `max`.
- **Compile scope:** `createCompiledStepper(graph, { include, exclude })` by type, pack, node or function; `RUNNER_COMPILED` takes `graph` or a list.
- **Runner executables:** `bun run build:runner [packed|bytecode|aot]`.
- **Suite:** targets `runner:packed`, `runner:bytecode` and `runner:aot`; `+rate60`, `+auto`, `+cold` and any `+RUNNER_NAME=value`; cases for a pack, half of the nodes and one node compiled.

## What Bun does differently

| | `packed` (`bun build --compile`) | `bytecode` (the same with `--bytecode`) | `aot` (`bun compile`) |
|---|---|---|---|
| `import.meta.url` of a bundled module | the executable's | as ESM the executable's; as CommonJS, the default, **the source folder's** | its own path |
| `require` of a CommonJS bundle | wrapped in `default` | the same | as in Node.js |
| Embedded files | read whole, not streamed; an asset folder keeps only its name | the same | streamed; the folder keeps its path |

- **Fixed for it:** the worker was not found in `packed`, `bytecode` started nothing, and neither served the page. No executable held the library the page loads, so the page did not work in `aot` either, and compiled graphs could not load there.
- **Bytecode is built as ESM.** As CommonJS the executable took itself for the source folder and would have read that folder's `.env`, which can change the runner's policy.
- **Timers** are alike in Node.js and Bun. `setInterval` rounds to whole milliseconds (180 a second became 191 to 195, 72 became 75 to 76), so the pacer works to deadlines instead: within one step a second at every preset.

## Results

One laptop doing other work; differences under 15% mean nothing. CPU is of one core.

| 1000 numeric nodes, Node.js | Steps per second | CPU |
|---|---:|---:|
| `max`, the default | 645 | 106% |
| 240 | 187 | 98% |
| 60 | 60 | 44% |

An idle graph went from 22% to 9% at 60 in the same run. The time per step rises at low rates, because the processor slows down between steps: compare the CPU column. At 240 this graph does not reach its rate; late steps are dropped.

| Runner | Start | Open, no spare | Open, spare | Step, 1000 nodes | The same, compiled |
|---|---:|---:|---:|---:|---:|
| Node.js | 349 ms | 300 ms | 43 ms | 1.7 ms | 0.92 ms |
| Bun | 120 ms | 295 ms | 36 ms | 1.9 ms | 0.49 ms |
| Executable, `packed` | 84 ms | | 45 ms | 1.5 ms | 0.54 ms |
| Executable, `bytecode` | 35 ms | | 25 ms | 1.7 ms | 0.44 ms |
| Executable, `aot` | 24 ms | 84 ms | 12 ms | 2.6 ms | 0.55 ms |

`aot` starts fastest, takes the least when idle, and runs the engine slowest; compiled graphs remove that gap. A spare worker adds about 57 MB on Node.js and 34 MB on Bun.

| What is compiled (control graph, 100 nodes) | Per node, Node.js | Bun |
|---|---:|---:|
| Nothing: the engine | 1.82 µs | 1.77 µs |
| The whole graph | 0.23 µs | 0.24 µs |
| The Math pack (99 nodes) | 0.28 µs | 0.25 µs |
| Every second node | 1.82 µs | 1.60 µs |
| One node | 1.61 µs | 2.24 µs |

**Compile whole graphs or packs, not single nodes.** Each compiled region has a check of its own, which costs what a lone node saves. Leaving out a node is still useful: to see its status, or to find a fault. A pure node on request that an engine node reads cannot be compiled alone, since the reader runs it.

## Verification

`Local-CI: pass 2cb8d16 node22.23.4 jest 2596/2598 int 348/353 browser 55/55 execution parity 5/5 snapshot ok pack bun 11/11, node 11/11 bun 348/353 perf 38/38`

- New tests: `test/step-pacer.test.js`; chosen nodes against the engine on random graphs (`tools/tests/compile-mixed.test.mjs`); rates, scopes and the default spare worker (`runner.test.mjs`); paths inside executables (`app-root.test.mjs`).
- `check:native --quick`: every kind of executable runs a compiled graph at 60 steps a second, serves its page and nothing outside it, and refuses a foreign Host, a foreign Origin and a denied node. It ends red for the two counts of compiler findings that were over budget before (P8), now 4591 and 1180.
- The page's rate selector was used in a browser, served by the `packed` executable.

## Found while merging

`LG/dev` had moved `math/operation` to the new operator base class, which builds a node from its definition. The allocation check of the local CI caught that creating such a node took 16.1 kB instead of 7.8: the definition was read again for every node. `NodeDefinitions.plan` now reads it once, for every type made with `defineNodeType` too, and a node takes 8.1 kB. No budget was raised.

## Left open

- `max` stays the default rate: a lower one changes graphs that count steps.
- Compiled graphs stay an option: compiled nodes do not report their status.
- `--locked` executables do not start yet (step B3 of the [native plan](../plans/2026-12-23-native-compilation.md)); macOS and Windows were not tried.
