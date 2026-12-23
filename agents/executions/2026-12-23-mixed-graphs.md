# Mixed graphs: compiled parts between engine nodes

> **Date** 2026-12-23 · **Kind** execution · **Status** final · **Base** `wt/litegraph-native-compile-d2fa6c` @ `b0737572` · **Plan** [native compilation](../plans/2026-12-23-native-compilation.md) A6

`createCompiledStepper(graph)` no longer needs the whole graph to compile. The engine runs the step, and consecutive nodes that only compute take their turn as one compiled region ([guide](../../docs/guide.md#compiled-graphs)).

## How it works

- **The engine stays in charge.** `src/compile/mixed.js` gives `runStep` its own list for the step (`graph._step_nodes`): engine nodes as they are, regions in place of the nodes they hold. Events, pulls, errors and timing are the engine's code.
- **Borders.** A region reads what engine nodes set when the reading node's turn comes, and writes at once the outputs that engine nodes read. Other outputs wait for `flush()`.
- **Which nodes.** A node stays on the engine when it has no compiled form or a linked event, when an engine node pulls it on request, or when a wire to it feeds back. Subgraphs that cannot compile are stepped by the engine with regions of their own inside.
- **Edits within a step.** An event can change a compiled node after the step began. Each region checks its nodes before it runs, and again after an engine node it pulls has run; the engine calls `graph._compiled.handOver` before it runs a node itself. On a change, all values are written back, the nodes that ran are marked as run, and the engine takes the remaining turns.
- **Limits.** Only under the `ancestors` model. A graph that something edits in every step rests on the engine for 16 steps, doubling up to 1,024.

## Also changed

- **Engine fix.** A node declared pure that was activated after a bypass kept passing its input through until an input or property changed: the memo of its last run did not say that it had been bypassed. `test/bypass-mode.test.js` covers it and fails without the fix.
- **Stepper:** `mode`, `compiledNodes`, `runs(node)` and the option `mixed`. In a graph that used to be refused, `config.on_error` applies in mixed mode.
- **Build:** `build.py` drops `export` from what the modules of the compile entry share only with each other.

## Results

`tools/tests/compile-mixed.test.mjs` steps random graphs beside the engine and compares every value: engine nodes after each step without a flush, all nodes after a flush. They hold events, timers, counters, loops, subgraphs with event inputs, nodes that change the mode or properties of others within a step, nodes that throw, and host actions between steps.

| Check | Result |
|---|---|
| Random mixed graphs, 10 steps each, three error policies | 2,206 of 2,206 identical in the last sweeps; the test runs 30 of each of five kinds |
| Repository graphs that load in Node | 19 of 56 compile as a whole, 21 more in part, 16 stay on the engine; before, 37 did |

Earlier sweeps found about a dozen rare differences, all from edits within a step or repeated runs in one call scope; each was traced and fixed.

Microseconds per step, 100 numeric nodes with timers and counters feeding them, best case, Linux x64, on a busy machine:

| Event nodes | Bun: engine | Bun: stepper | Node: engine | Node: stepper |
|---|---|---|---|---|
| 0 | 337 | 23 (14.7×) | 505 | 55 (9.2×) |
| 4 | 346 | 50 (6.9×) | 468 | 84 (5.6×) |
| 20 | 381 | 92 (4.1×) | 554 | 188 (2.9×) |
| 60 | 567 | 174 (3.3×) | 1,020 | 308 (3.3×) |

The new tests pass (compile-mixed 10, compile-entry, native-audit and app-root 14), as does lint. The full gate runs on the merge with `LG/dev`; its Local-CI line is in the merge commit.

Merging `LG/dev` with the node baseline changed Clamp, Scale and To Fixed: their settings can now be wired. The random graphs caught it, and the three compiled forms read the wired values too. `compile-entry` also passes with 300 seeds instead of 60. The decision record moved from 0015 to 0016 and the idea from X-23 to X-25, as both numbers were taken on `LG/dev`.

## Left open

- **Many small regions gain less:** each checks its own nodes for edits in every step.
- **Regions run on one thread, in the engine's order.** Independent regions are not run in parallel.
- **More forms:** `math/noise`, most String and Objects nodes and `Reroute` still run on the engine.
- The runner still steps graphs on the engine. Linux x64 only.
