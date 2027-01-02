# FLW-16: flow debugger (with USE-34 and USE-42)

| Field | Value |
|---|---|
| Purpose | P10 The host itself; P9 Education and visual programming (see [purposes](../purposes.md)) |
| Kind | runtime (core scheduler and events) + extension (`debugger`: panel, overlays, commands) |
| Area | [execution flows](../landscape/execution-flows.md) |
| Inspiration | UE Blueprint Debugger (step, watches, execution trace); Node-RED `node-red-debugger` (pause by holding queued messages); Blender socket inspection; TouchDesigner and Houdini cook counts and times; Unity VS live and predictive highlights; ComfyUI progress messages |
| License of the inspiration | UE, Unity, TouchDesigner, Houdini: proprietary; Blender, ComfyUI: GPL. Design reference only. Node-RED debugger: Apache-2.0 (adaptable with NOTICE; only its design is needed) |
| Effort | L (four phases; phase 1 is M) |
| Maturity | part done: breakpoints, pause and step with a stop after the chain ([record](../../executions/2027-01-02-flow-debugger.md)); the exact stop at a node is not planned (the [research record](../../memories/research/2026-11-23-flow-debugger.md) compares four options and recommends a hybrid) |
| Depends on | Wave 6 engine (`src/execution.js`); Wave 7 dispatch tap (`LiteGraph.setDispatchTap`) and event pipe (decision 0003); the node pin and exec-slot tracks of the [2026-11-23 plan](../../plans/2026-11-23-node-pin-modes-exec-slots.md); FLW-01 scopes (trace grouping); CFY-31 (runner relay) |
| Last reviewed | 2027-01-02 |

## Why

Graphs that use events, loops and on-request data are hard to follow: one click can run a whole cascade in one synchronous call, and today the only traces are a 1-second link flash, a 2-frame pin flash, `execution-state` statuses and `event-dropped` reasons. Authors need to stop the graph at a node, see the values on links and slots, step through the cascade, and see what ran, how often and how long. Teaching graphs (P9) need the same thing, slowed down.

## What it would look like here

**Recommendation: a hybrid, built in four phases** (each useful on its own; details and evidence in the [research record](../../memories/research/2026-11-23-flow-debugger.md)):

| Phase | Option | What the user gets |
|---|---|---|
| 1 | **Record** (USE-34): the dispatch tap plus per-node pre and post hooks, a ring buffer of turns with value previews | timeline scrubber, values on links and slots at any past turn, cook counts and times, "why did this not run" from the drops. Works in every model, `legacy` included, and in the runner |
| 2 | **Pause at boundaries** (USE-42): a debug scheduler overlay on the root graph (a flag, not an execution model); resumable `runStep` cursor; queued actions and host entries as frames; **pull substeps** under `ancestors` (each ancestor a step of its own, tagged with the final node it feeds, the link chain, and `ran` / `fresh`); virtual clock | breakpoints on nodes and links (conditional, hit counts, log points), pause, step, continue, run to node, input overrides |
| 3 | **Stack delivery:** immediate deliveries go on a depth-first stack with *flush on write*; FOR, ForEach, WHILE, Sequence, subgraph and `graph/function` get opt-in steppable (generator) forms | step into, over and out across event cascades and inside loops, with the same order as today |
| 4 | **Runner exact mode** (optional): `Atomics.wait` in the runner's `worker_threads` Worker | exact pause anywhere for headless graphs; not for the browser (COOP/COEP, no DOM in a Worker) |

**The answer to "can a native flag give real stepping?":** yes. The scheduler pauses for real at every boundary between node turns, which covers the deferred models completely and the immediate models for every node that triggers last. The one case it cannot see is a node that, after a trigger, reads state its subtree changed. The node contract closes it: trigger last, or declare `execution: { emit: "immediate" }` (the node then runs as one exact, opaque step, with the inside replayable), or provide a steppable form.

Pull substeps make the upstream side fully steppable and exact (a pull fires no events), but they do not close that downstream case. Forced pulls inside a running handler (`getInputData(slot, true)`) stay one opaque, recorded step.

**UI:** a breakpoint dot on the node pin and pin-menu entries (run to here, run this node, run with ancestors); the paused node and its active link lit; value labels on links and slots (reusing `drawLinkTooltip` formatting); a timeline scrubber; a "Debug" node panel section and a debug options tab (stack, queue, breakpoints); commands `debug.*` with the IDE keys (F9, F5, F10, F11, Shift+F11).

**Events:** `debug-session`, `debug-turn`, `debug-step`, `debug-paused`, `debug-resumed`, `debug-queue`, `debug-breakpoints` on the root graph. `execution-state` v1 is unchanged (statuses, never values).

**Safe defaults:** off unless attached; breakpoints not saved in the document unless a setting says so (`graph.extra.debug`); script conditions only with `LiteGraph.allow_scripts`; in the runner, debug commands need the same authorization as pushes.

## Prior art

- **UE Blueprint:** pauses its own VM; step into, over, out; watches; an execution trace with times ([Blueprint Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/blueprint-debugger-in-unreal-engine)).
- **Node-RED:** breakpoints on ports; pausing holds the queued messages, which can be stepped or dropped one by one ([node-red-debugger](https://github.com/node-red/node-red-debugger)). The closest model to phase 2.
- **Blender:** socket inspection shows each socket's last value on hover ([inspection](https://docs.blender.org/manual/en/latest/modeling/geometry_nodes/inspection.html)).
- **TouchDesigner, Houdini:** cook count and cook time per node, self time versus total ([TD Performance Monitor](https://docs.derivative.ca/Performance_Monitor), [Houdini perfmon](https://www.sidefx.com/docs/houdini/ref/panes/perfmon.html)).
- **Unity VS:** live highlight of active and failing nodes, and predictive marks before running ([debugging](https://docs.unity3d.com/Packages/com.unity.visualscripting@1.7/manual/vs-debugging.html)).
- **ComfyUI:** `executing`, `progress`, `execution_cached` messages, no stepping ([server messages](https://docs.comfy.org/development/comfyui-server/comms_messages)).

## Open questions

- **Virtual clock:** freeze `globaltime`, delays and timers while paused (proposed), or let wall time run and say so?
- **Host entries while paused:** queue them all (proposed, as Node-RED), drop them, or let the user choose per source (timers, network, UI)?
- **Engine statics:** move `ExecutionEngine._call`, `_depth`, `_pulling`, `_boundaryDepth`, `LiteGraph._dispatch_depth` and `NodeFunction._depth` into one run context first, as a refactor of its own?
- **Steppable forms:** a generator method beside the classic one, or one generator-based implementation that the classic path drives to completion (no drift)?
- **Value previews:** how much to copy per turn (preview text only, or `structuredClone` on request), and a size cap per record.
- **Legacy model:** trace only (proposed), or no debugger at all?
- **Predictive marks** (Unity): fold into `checkExecution` badges, or a separate idea?

## Smallest experiment

A branch with phase 1 plus a resumable `runStep` cursor and `pause` / `step` / `continue` between step turns under the `step` model, tested on `apps/editor/examples/benchmark.json`:
- **Order:** the recorded trace with and without a session attached must be identical.
- **Cost:** with no session, no measurable change in `runStep` time.

## History

- 2026-11-23: card created from the depth analysis ([research record](../../memories/research/2026-11-23-flow-debugger.md)); the user deferred the implementation and asked for the analysis first. Absorbs USE-34 (phase 1) and USE-42 (phase 2).
- 2026-11-23: pull substeps added (the user's proposal): each ancestor a step, with its final node and link chain.
- 2026-12-30: part of phase 1 built: `ExecutionTrace` (order, times, errors, refusals, scopes) and the Trace panel ([record](../../executions/2026-12-30-tool-panels-and-trace.md)). Open in phase 1: value previews and a timeline to scrub. Phases 2 to 4 (breakpoints, stepping) stay deferred by the user.
- 2027-01-02: [plan](../../plans/2027-01-02-flow-debugger.md) proposed: first a stop after the event chain with the values kept, which leaves the engine's order alone; the exact stop at a node only if that is not enough.
- 2027-01-02: built as planned ([record](../../executions/2027-01-02-flow-debugger.md)). Left out by the user's choice: the exact stop at a node (phases 2 and 3). Open: breakpoints in the runner (phase 4).
