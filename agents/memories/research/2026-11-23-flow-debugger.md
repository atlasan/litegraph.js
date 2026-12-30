# Flow debugger: how can a synchronous litegraph engine pause, step and inspect?

> **Date** 2026-11-23 · **Kind** research · **Status** final · **Base** `LG/dev` @ `37b3caf`

**Question:** what would a step debugger for this fork need, and which design gives real stepping (pause, step, step over, step out, continue) without breaking the existing execution models, node code and documents? The user believes a native debug flag, with good UI events and engine logic, can make real stepping possible. Is that true, and where are its limits?

**Method:**
- Read the engine at `37b3caf`: `src/execution.js`, `src/lgraphnode.js`, `src/lgraph.js`, `src/executionstate.js`, `src/eventtarget.js`, `src/callbackhandler.js`, `src/subgraph.js`, `src/nodes/logic.js`, `src/nodes/events.js`, `src/lgraphcanvas.js`, `apps/runner/`.
- Read the donors' documentation (links below). The [execution flows landscape](../../ideas/landscape/execution-flows.md) already lists each donor's debugging feature in one line (its concept matrix, row "Debugging"); this record goes deeper and does not repeat the rest of that survey.
- **Not done:** no code, no probe, no prototype, no measurement. Every cost is an estimate **[I]**. The node-pin and exec-slot tracks of the [plan](../../plans/2026-11-23-node-pin-modes-exec-slots.md) are not merged at this commit; names taken from that plan (`drawNodePin`, the `node-pin` menu location) are marked *planned*.
- Modes are written by name (ALWAYS, ON_EVENT, ON_TRIGGER, ON_REQUEST, BYPASS, NEVER), never by number.

**Related ideas:** FLW-16 (flow debugger), USE-34 (per-node execution trace), USE-42 (breakpoints with value inspection), FLW-01 (call scopes, which a trace would group by), CFY-31 (runner → editor events). Card: [FLW-16](../../ideas/cards/FLW-16-flow-debugger.md).

## Findings

### 1. Engine facts

**Two run points.** Every node turn goes through one of two methods:

| Run point | Where | What it does |
|---|---|---|
| `doExecute(param, options)` | `src/lgraphnode.js:995` | Entry guard (`_dispatchEvent` when no dispatch is open, `:996`), mode and init checks, `ExecutionEngine.enter` (reentry, once-per-frame, max depth), then `onExecute` through `processCallbackHandlers` (`:1021`), the memo (`ExecutionEngine.remember`), and `onAfterExecuteNode` |
| `actionDo(action, param, options, slot)` | `src/lgraphnode.js:1102` | A host call is an outer entry (`_dispatchEvent`, and a pull under `ancestors`, `:1103-1108`); then `onAction` through the callback chain, and `onAfterActionedNode` |
| `_dispatchEvent(run)` | `src/lgraphnode.js:1051` | Opens a call scope (`ExecutionEngine._call = call_N`), reports an escaping error as `node-error` and rethrows by model |

`onAfterExecuteNode` / `onAfterActionedNode` fire the built-in `onExecuted` output (`src/lgraphnode.js:917-930`), so the exec slots are ordinary triggers.

**Delivery is synchronous recursion.** In every non-legacy model, `node.triggerSlot` (`src/lgraphnode.js:1190`) delegates to `ExecutionEngine.triggerSlot` (`src/execution.js:232`), which, for each link of the output:
- stamps `link._last_time` (`:243`);
- drops the event for a NEVER target (`event-dropped`, reason `mode`);
- passes it through a BYPASS target now, in every model (`:249-255`);
- for an `onTrigger` input or an ON_TRIGGER target, pulls and calls `target.doExecute` (`:256-261`);
- for an action, either queues it (deferred delivery, `:264-271`) or pulls and calls `target.actionDo` (`:274-275`).

So under `ancestors` and `event` (immediate delivery), one host event runs the whole downstream cascade on the JS stack, depth first: the first link's target and everything it triggers finish before the second link is delivered, and before the emitting node's own code after its `triggerSlot` call continues. Nodes declaring `emit: "immediate"` (Sequence `src/nodes/events.js:70`; FOR, ForEach, WHILE through `LOOP_EXECUTION`, `src/nodes/logic.js:250-253`) deliver immediately in every model.

**Code after a trigger exists, and matters.** The FOR loop (`src/nodes/logic.js:282-294`) sets its `index` output, triggers `do`, then reads `this.stopped`, which the body may have set through the `break` input (an `immediate_inputs` entry). Its `onAction("do")` calls `this.doExecute()` directly (`:310`). `graph/function`'s `call` (`src/subgraph.js:1669`) runs the inner graph, reads its outputs, then triggers `done`. Each of these relies on the downstream cascade having finished when the call returns.

**Deferred queues.** Under `step` and `strict` (and when `delivery === "deferred"`), an action is pushed to `target._waiting_actions` (`src/execution.js:266-267`) and run by `executePendingActions` (`src/lgraphnode.js:976`) at the target's turn in the next `runStep`. A queued action waiting while the graph is stopped is reported once (`stopped-queue`). Subgraph boundaries flush the inner queues, up to `MaxEventPasses` passes (`ExecutionEngine.flushInner`, `src/execution.js:305`).

**Pull.** `ExecutionEngine.pull` (`src/execution.js:204`) runs `ensureFresh` (`:210`) on each request origin (ON_REQUEST, BYPASS, or an ALWAYS node with no value yet). `ensureFresh` recurses into the origin's own inputs first (cycle detection with a `visiting` set), then runs it unless the memo is fresh (`isFresh`, `:160`: same frame or call, no newer input stamp). While `_pulling > 0`, any event fired is dropped as `refreshing` (`:237`). **[I]** A pull therefore has no event side effects inside the graph: it is the safest part of the engine to step.

**The step loop.** `LGraph.runStep(num, do_not_catch_errors, limit)` (`src/lgraph.js:638`) loops over `_nodes_executable`; for each node it runs the queued actions, then (ALWAYS or BYPASS) a frame pull and `doExecute` (`:666-677`); then it emits `execution-step` (`:681`). `limit` (`:664`) caps the number of nodes run, which is the only built-in "run to here" today. `graph.start` drives it from `requestAnimationFrame` or `setInterval` (`src/lgraph.js:468`). Subgraph nodes call `this.subgraph.runStep()` from their `onExecute` (`src/subgraph.js:149`).

**Process-wide statics.** The engine keeps nesting state in statics: `ExecutionEngine._version`, `_call`, `_depth`, `_pulling` (`src/execution.js:38-45`), `_boundaryDepth`, `LiteGraph._dispatch_depth` (`src/litegraph.js:197`), and `NodeFunction._depth` (`src/subgraph.js`). **[I]** They assume that a run never yields to the event loop half way. A debugger that pauses must save and restore them per paused run, or two graphs in one page interfere.

**Observation points that already exist:**

| Point | Where | What it gives a debugger | Limit |
|---|---|---|---|
| Dispatch tap `LiteGraph.setDispatchTap(fn)` | `src/litegraph.js:374`; `ListenerList.tap` `src/eventtarget.js:25`; hooks `src/callbackhandler.js:87`; events `src/eventtarget.js:149` | `{owner, name, phase, ms, error}` for every hook (`onExecute`, `onAction`, …) and every typed event, with its duration | Called **after** the dispatch (post-order), with no arguments or values; it cannot pause or veto |
| Callback handlers `node.onHook(name, fn, {priority})` | `src/callbackhandler.js:57` | A per-node **pre-hook** (priority ≥ 0 runs before the default `onX`) and post-hook (negative), with the arguments; `prevent_default` can skip the node's code | Per node instance, so it is attached on every node; synchronous, so it cannot pause either |
| `execution-state` | `src/executionstate.js`; `LGraph.reportExecutionState` `src/lgraph.js:162` | Status per node path (`queued`, `running`, `done`, `error`, `skipped`), `progress`; the same protocol in the runner | Statuses only, never values (by design, v1) |
| `node-error` | `src/lgraph.js:527` | The failing node and its path, from `runStep` and from event entries | After the fact |
| `event-dropped` | `src/execution.js:114` | Why an event was refused: `reentry`, `refreshing`, `no-handler`, `mode`, `stopped-queue`, `max-passes`, `max-depth`, `cycle`, `once-per-frame` | Only when someone listens |
| `link._last_time` | `src/execution.js:243`, `src/lgraphnode.js:1249` | When an event last travelled a link; the canvas flashes the link for 1 s (`src/lgraphcanvas.js:5291`) | One timestamp, no history |
| `link.data`, `output._data`, `link._data_version` | `setOutputData` `src/lgraphnode.js:530-560`; `ExecutionEngine.stamp` `src/execution.js:134` | The last value on every link, and a global version stamp that tells which links changed | Only the last value |
| `drawLinkTooltip` | `src/lgraphcanvas.js:4788` | Shows `link.data` at the link centre on hover (30 characters, `toToolTip()` for objects); `onDrawLinkTooltip` can replace it | Hover only |
| `execute_triggered` / `action_triggered` | `src/lgraphcanvas.js:4972`, `:5138` | A 2-frame flash of the node pin | Not a state |

**The runner already runs each graph in a Worker.** `apps/runner/server/graphManager.js:63` starts one `node:worker_threads` Worker per graph (`apps/runner/graphRunners/graphRunner.js:1`) and relays `execution-state` to the editor. This matters for option D below.

### 2. Options

#### A. A native debug flag: a steppable scheduler inside the engine

A debug session on the root graph (`graph.debugger`, off by default) makes the engine hand each node turn to a scheduler instead of running it on the spot. The scheduler is a stack of **frames**: a frame is one pending turn (`execute`, `action`, `pull`, `step-turn`, or a host entry) with its node, input, param and call options.

**Where it can pause, and how exactly:**

| Boundary | Today | Under the debug scheduler | Exact? |
|---|---|---|---|
| Between node turns in `runStep` | a `for` loop (`src/lgraph.js:665`) | `runStep` keeps a cursor (frame, index, phase: queued actions or own turn) and returns when paused; the next `step`/`continue` resumes at the cursor | yes |
| Between queued (deferred) actions | `executePendingActions` loop (`src/lgraphnode.js:982`) | each queued action is its own frame | yes |
| Host entries (UI click, network, timer, MIDI) | `actionDo` / `doExecute` / `triggerSlot` from outside a dispatch | while paused, a new entry is queued as a root frame and shown in the queue (as Node-RED does); the user can step it, run it or drop it | yes |
| A data pull | `ensureFresh` recursion | each ancestor becomes a *pull substep*, deepest first, tagged with the node it feeds and the link chain (see *Pull substeps* below) | yes: pulls fire no events (`refreshing` drop) |
| An immediate delivery, from a node whose trigger is the last thing its handler does | `triggerSlot` → `target.actionDo` on the stack | the delivery is recorded in the emitting turn's frame-local list; when the handler returns, the list is pushed on the stack in reverse, so the first link's subtree runs first | yes (see below) |
| An immediate delivery followed by more code in the same handler | runs the subtree before the code continues | see *flush on write* and *opaque turns* | partly |

**Can a depth-first stack keep the immediate-delivery order?** Yes, for every handler whose triggers come at its end. Immediate delivery is a pre-order depth-first walk: the subtree of link 1 of output 0, then link 2, then output 1, and so on. If each handler's deliveries are collected in emission order and pushed in reverse when the handler returns, the stack pops them in the same order, and each popped turn pushes its own children above its siblings. That is the same order. Sequence (`src/nodes/events.js:95-103`) fits: it only triggers.

It is **not** exact when the handler's code after a trigger depends on the subtree having run:
1. **Writes after a trigger:** FOR sets `index`, triggers, sets `index` again. With the deliveries held back, every body iteration would read the last index.
2. **Reads after a trigger:** FOR reads `this.stopped`, which `break` sets during the body. Held back, the loop never sees the break.
3. **Direct calls:** `FOR.onAction` calls `this.doExecute()`; `graph/function` calls `subgraph.runStep(1)` and then reads the outputs. The caller expects the work to be done when the call returns.
4. **Reentry and depth:** today `A → B → A` is dropped as `reentry` because A is still executing (`ExecutionEngine.enter`, `src/execution.js:283`). With A's handler already returned, the scheduler must check reentry against the **logical** chain of frames, not `nodes_executing`, and count `MaxEventDepth` the same way.
5. **Errors:** a node that wraps `triggerSlot` in `try/catch` no longer catches its subtree's errors. **[I]** Rare in the registry.

**Rules that close most of the gap:**
- **Flush on write:** while a turn has held deliveries, a write by that turn (`setOutputData`, `setProperty`, another `triggerSlot` to an output whose deliveries must be ordered after them, a direct `doExecute`/`actionDo` call) first runs the held deliveries synchronously, as today. Writes are visible to the engine, so case 1 and case 3 stay exact; the flushed subtree is an *opaque* step (below).
- **Declared immediate nodes are opaque:** a node that declares `emit: "immediate"` says that its code relies on the subtree finishing. Its turn runs exactly as today (case 2 stays exact) unless it also provides a steppable form (option C).
- **Opaque turns:** an opaque turn is run in one step, as today, with the recording of option B switched on inside it. The UI shows it as one step with a "show inside" that replays the recorded inner turns. Exactness is kept; only the pause is coarser.

What stays inexact: a node **without** an `emit: "immediate"` declaration whose code reads, after a trigger, state that the subtree changes (case 2 without the declaration). The engine cannot see reads. **[I]** The core registry has this pattern only in the loops, which declare it.

**The node-author contract that makes it exact:**
1. *Tail triggers:* do the writes, then trigger; do not read, after a trigger, state that downstream nodes change.
2. Otherwise declare `execution: { emit: "immediate" }` (already defined, already used by the loops), which makes the node opaque under the debugger.
3. Or provide a steppable form (option C) to be both exact and steppable inside.
4. Node code calls other nodes through `triggerSlot`/`trigger`, not `doExecute`/`actionDo` on another node (those are host entries).

**Pull substeps (under `ancestors`).** Steps are not only node turns: each ancestor that a pull runs is a substep of its own, and it says which node the data is for and through which links. (Proposed by the user on 2026-11-23.)

*Where pulls happen.* Before a node runs, never inside it:
- before a delivered action or trigger (`this.pull(target)`, `src/execution.js:252`, `:260`, `:274`);
- before a host action (`src/lgraphnode.js:1106`);
- before a step turn when the model has `frame_pull` (`src/lgraph.js:671`).

Each pull is a tree walk: `requestOrigins` picks the ON_REQUEST and BYPASS origins (and an ALWAYS node with no value yet), and `ensureFresh` visits each origin's own origins first (`src/execution.js:204-227`).

*What a substep carries:*

| Field | Meaning |
|---|---|
| `for` | the path of the node that will run with this data (the final node) |
| `reason` | why that node runs: `action`, `trigger`, `step-turn` or `entry` |
| `via` | the link chain from the final node back to this ancestor, e.g. `[L12, L5]` |
| `path` | the ancestor being refreshed |
| `result` | `ran`, `fresh` (the memo was current, nothing ran), `pass-through` (a BYPASS origin), or `cycle` (the `cycle` drop) |

*Order.* Node 7 receives `do` through L9 and reads node 4 through L12, which reads node 5 through L5:

```
1. pull node 5   for 7 (action "do"), via L12 ← L5   ran
2. pull node 4   for 7 (action "do"), via L12        ran
3. action "do" on node 7 (from L9)
```

A second consumer of node 4 in the same frame or call shows `pull node 4 … fresh`, which makes the memo visible. ComfyUI's `execution_cached` does the same.

*Why it is exact.*
- A pull fires no events: events fired while pulling are dropped as `refreshing`, `src/execution.js:237`.
- The substeps run when the delivery is taken off the stack. That is the same moment as today relative to the final node's run, because today `pull(target)` runs just before `actionDo` / `doExecute`.
- Freshness is checked when each substep runs, not when the pull is planned. A branch that ran in between may already have refreshed an ancestor, and it is then reported `fresh`.
- Writes made by the emitting node after its trigger have already been flushed (flush on write), so the pulled values are today's.

*What it does not fix.* Pull substeps make the upstream side (what feeds a node) fully steppable. They do not touch the downstream side: a node reading, after a trigger, state that its subtree changed (case 2 above) is a push problem and keeps the rules above.

*Pulls that cannot be substeps:*
- A forced pull inside a running handler, `getInputData(slot, true)` (`src/lgraphnode.js:648`): the handler needs the value back on the spot. It runs as one opaque step and is recorded, so the inner pulls can be replayed.
- The legacy `refreshAncestors` path (`src/lgraphnode.js:3030`): `legacy` gets the trace only.

*Stepping and UI.*
- `step()` visits each substep, and `stepOver()` on a delivery runs its substeps and the node as one step.
- A session option `skipFreshSubsteps` hides `fresh` results from stepping. They stay in the trace.
- While a substep is paused, the `via` links are lit in a *pull* colour (not the event colour), the final node gets a *target* outline, and the stack panel nests the substeps under their delivery.

**Model or flag?** Not a registered execution model: `ExecutionEngine.registerModel` (`src/execution.js:52-60`) accepts only `delivery`, `refresh`, `frame_pull`, `once_per_frame` and `default_mode`, and a document keeps its own model (`ancestors`, `step`, …) while it is debugged. The debugger is an **overlay** on the root graph's runtime, beside the model. The legacy model keeps its own code paths (`src/lgraphnode.js:1223` onwards) and gets the trace only (option B), not stepping.

**Cost:**
- Off: one null check per delivery in `ExecutionEngine.triggerSlot`, per turn in `runStep`, and per `getInputData` if input overrides are supported **[I]**.
- On: one frame object per turn, the statics saved and restored per paused run, a virtual clock (below). Slower than today, which is acceptable in a debug session **[I]**.
- Effort: L. The scheduler touches `triggerSlot`, `runStep`, `executePendingActions`, `ensureFresh`, the subgraph boundaries and the entry guard.

**Compatibility:**
- Documents: nothing is saved by default (breakpoints live in the editor session; see section 3).
- Node code: unchanged. Tail-triggering nodes become steppable; others are opaque.
- Behaviour while paused: the world keeps going. `graph.start`'s loop, timers (`events/timer`, `events/delay`), network and MIDI nodes still fire. The session holds the graph's loop and queues host entries. `LiteGraph.getTime()` keeps running, so a **virtual clock** (frozen while paused) is needed for `globaltime`, `elapsed_time`, delays and timers to behave as if no time passed **[I]**. Node-RED users asked for the same: timers that keep firing while paused ([forum](https://discourse.nodered.org/t/node-red-flow-debugger-1-0-0-released/47044)).
- ComfyUI and WebGLStudio documents: unaffected. No mode or number is reused.

#### B. Record and replay (the tap plus wrappers)

Record every turn while the graph runs normally, then scrub through the recording.

- **Sources:** the tap gives the timing and the error of each hook, post-order (`src/callbackhandler.js:87`). Pre-hooks with `node.onHook("onExecute" | "onAction", fn, {priority: 1})` give the arguments before the turn, and negative-priority hooks the state after it. `setOutputData` stamps give which links changed. `event-dropped` and `node-error` give refusals and failures.
- **A record:** `{seq, parent, path, kind, input, param preview, input previews, output previews, stamp, ms, error, scope}`. Values are stored as previews (type, size, a short text as `drawLinkTooltip` makes it), with a deep copy (`structuredClone`) only on request, because images, buffers and scene objects are large or not clonable **[I]**.
- **Can:** works in every model including `legacy`, in the browser and in the runner (records travel like `execution-state`); timeline, cook counts and times (USE-34), "why did this not run" (drops), and values on links at any past turn. Zero change to the engine's order.
- **Cannot:** pause, change a value and continue, or stop a side effect. Replay shows; it does not re-run.
- **Cost:** off: nothing (the tap is already a null check). On: a pre and post hook per node, a ring buffer. Effort: M.
- **Compatibility:** none of the document is touched. Hooks are per node, so nodes added during the session need the `node-added` path.

#### C. Generators (resumable handlers)

Make execution resumable by writing handlers as generators: the engine runs `*onExecuteSteps()`, which `yield`s each emission, and resumes it when the subtree is done.

- **For the whole engine:** every node would have to `yield* this.triggerSlot(...)`; existing node code (about 170 trigger calls in 20 node files, a rough `grep`) and every ComfyUI or plugin node would break. Making the engine `async` instead would break `runStep`'s synchronous contract and every caller of `doExecute`. **Rejected.**
- **For a few control nodes, opt-in:** a node may declare a steppable form next to its classic one, e.g. `*onExecuteSteps(param)` that yields `this.emit(slot, param)`. The debug scheduler runs the generator, pushes the emission's subtree, and resumes the generator after it, so code after the emission sees the subtree's effects. FOR becomes exact and steppable inside, including `break`:
  ```js
  *onExecuteSteps(param) {
      for (let k = start; k < start + n; k++) {
          this.setOutputData(1, k);
          yield this.emit(0, param);       // the body runs here, step by step
          if (this.stopped) break;         // sees a break from the body
      }
      yield this.emit("completed", param);
  }
  ```
  Outside a debug session the classic handler runs, so nothing changes. Candidates: FOR, ForEach, WHILE, Sequence, subgraph nodes (`runStep` of the inner graph as a sub-scheduler), `graph/function` `call`. **[I]** Two forms of one node can drift; a shared helper or a test that runs both forms on the same graph and compares the trace would guard it.
- **Cost:** a generator object per turn of these nodes, only in a debug session. Effort: M for the core control nodes.

#### D. A Worker paused with `Atomics.wait`

Run the graph in a Worker. At every boundary (or at any hook, even after a trigger in the middle of a handler) the Worker posts a snapshot and blocks on `Atomics.wait` over a `SharedArrayBuffer`; the editor wakes it with `Atomics.notify`.

- **Can:** pause anywhere, with the JS stack intact, so the semantics are **exact** for every node, even code after a trigger. No node contract needed.
- **Cannot, in the browser:**
  - `SharedArrayBuffer` needs a cross-origin isolated page: `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (or `credentialless`). Every cross-origin image, script and iframe the editor loads must then allow it ([MDN, SharedArrayBuffer security requirements](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer#security_requirements)).
  - `Atomics.wait` is not allowed on the main thread ([MDN, Atomics.wait](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Atomics/wait)), so the graph must live in the Worker, apart from the canvas.
  - Nodes that need the DOM, WebGL, WebAudio, widgets or the canvas cannot run in a Worker (see the [node runtime catalog](../codebase/node-runtime-catalog.md)). The editor would see a mirror of the graph, kept in sync by messages.
  - A blocked Worker cannot receive `postMessage`; commands and breakpoints must be written into the shared buffer.
- **In Node (the runner):** `worker_threads` has `SharedArrayBuffer` and `Atomics.wait` with no header, and `receiveMessageOnPort` reads a message synchronously while blocked ([Node docs](https://nodejs.org/api/worker_threads.html#workerreceivemessageonportport)). The runner already runs one Worker per graph (`apps/runner/server/graphManager.js:63`) and relays `execution-state`. Pausing blocks only that graph.
- **Cost:** in the runner: M (a control block, a wait at the hooks, debug messages on the WebSocket). In the browser: XL, and it changes how the editor is hosted.
- **Compatibility:** the runner's security rules stay (Origin/Host checks, node denylist, script lockdown); debug commands need the same authorization as pushes. In the browser, cross-origin isolation can break existing embeds **[I]**.

#### E. The hybrid (recommended)

Real pauses where the engine can stop between node turns, and replay inside the cascades it cannot split:
- A (the debug scheduler) for all boundaries: step-loop turns, queued actions, host entries, pulls, and immediate deliveries of tail-triggering nodes, with flush on write;
- C (steppable forms) for the core control nodes, so loops, Sequence, subgraphs and functions can be stepped inside, exactly;
- B (recording) always on in a session: it fills the timeline, the values and the cook counts, and makes opaque turns inspectable;
- D only in the runner, as an exact backend for headless graphs, later.

| | Pause | Exact | Every node | Legacy | Browser | Runner | Effort |
|---|---|---|---|---|---|---|---|
| A alone | between turns | except reads after a trigger in undeclared nodes | yes (coarser for opaque turns) | no | yes | yes | L |
| B alone | no | yes (nothing changes) | yes | yes | yes | yes | M |
| C alone | inside declared nodes | yes | no | no | yes | yes | M |
| D | anywhere | yes | browser: no (DOM nodes) | yes | needs COOP/COEP | yes | M runner / XL browser |
| **E = A + B + C** | between turns, inside control nodes | yes, except the undeclared-read case, which is documented | yes | trace only | yes | yes | L |

**Recommendation.** The user's direction holds: a native flag with a scheduler and good events gives **real** stepping, not a simulation, at every boundary between node turns, and that covers the deferred models completely and the immediate models for every node that triggers last. The one hole (an undeclared node reading, after a trigger, state its subtree changed) cannot be detected, so it is closed by contract: the existing `emit: "immediate"` declaration makes such a node opaque (one exact step plus replay). Build it in this order, each phase useful on its own:
1. **Trace (B):** recording, timeline, values on links, cook counts and times. This is USE-34.
2. **Pause at boundaries (A, first half):** a resumable `runStep`, queued actions and host entries as frames, pull substeps (each ancestor, with its final node and link chain), breakpoints, step, continue, virtual clock.
3. **Stack delivery (A, second half, plus C):** immediate deliveries on the stack with flush on write; steppable forms for FOR, ForEach, WHILE, Sequence, subgraph and `graph/function`; step over and step out across cascades.
4. **Runner exact mode (D, Node only), if needed.** The browser Worker variant is not recommended.

### 3. Events and API sketch

All names are proposals.

**Session:**
```js
const dbg = LiteGraph.Debugger.attach(graph, { clock: "virtual", record: { values: "preview", limit: 10000 } });
dbg.detach();                        // back to normal execution; queued host entries run or are dropped (option)
```

**Typed events, on the root graph** (they go through the same event pipe as the other typed events, decision [0003](../decisions/0003-event-pipe.md)):

| Event | Detail | When |
|---|---|---|
| `debug-session` | `{state: "attached" \| "detached"}` | attach, detach |
| `debug-turn` | `{seq, parent, path, kind: "execute" \| "action" \| "pull" \| "entry", input?, link?, scope, depth}`; a `pull` substep adds `{for, reason, via}` | before a turn or substep runs |
| `debug-step` | `{seq, path, ms, error?, outputs: [{slot, stamp, preview}], dropped?: [...]}`; a `pull` substep adds `result: "ran" \| "fresh" \| "pass-through" \| "cycle"` | after a turn ran (opaque turns carry `inner: n`) |
| `debug-paused` | `{reason: "breakpoint" \| "step" \| "pause" \| "error" \| "run-to" \| "data", seq, path, link?, stack, queue}` | the scheduler stopped |
| `debug-resumed` | `{command: "step" \| "over" \| "out" \| "continue" \| "run-to"}` | a command resumed it |
| `debug-queue` | `{entries: [{id, path, kind, param preview}]}` | a host entry was queued or dropped while paused |
| `debug-breakpoints` | `{breakpoints}` | the set changed |

`execution-state` v1 is **not** changed: messages keep carrying statuses, never values. Paused and pending turns map to existing statuses (`running` for the paused turn, `queued` for frames on the stack). The runner relays the debug events under their own message kind (CFY-31).

**Breakpoints:**
```js
dbg.setBreakpoint({ node: "3:7", on: "enter" | "leave" | "error", condition, hits, log });
dbg.setBreakpoint({ link: 42, on: "event" | "data" });  // data: a new stamp on the link
dbg.removeBreakpoint(id); dbg.enableBreakpoint(id, false); dbg.breakOnError = true;
```
- **Keyed by node path** (`getPath()`), so they work inside subgraphs.
- **Conditions:** structured by default, `{input: "value", op: ">", value: 23}`, `{param: ...}`, `{hits: 5}`. A JavaScript predicate only when scripts are allowed (`LiteGraph.allow_scripts`), following the runner's script lockdown and the safe-defaults rule.
- **Log points:** `log: "index = {index}"` records and goes on, without pausing (as VS Code log points).
- **Data breakpoints** fire inside `setOutputData`, inside the writing node's handler, so the pause happens at the next boundary, with the writer named in `debug-paused`.
- **Not saved in the document** by default. A setting may save them under `graph.extra.debug`, which other loaders ignore.

**Commands:**

| Command | Meaning on the frame stack |
|---|---|
| `pause()` | stop at the next boundary |
| `step()` (step into) | run one turn or one pull substep; subtree turns are their own steps |
| `stepOver()` | run the current turn (with its pull substeps) and every frame it pushes; stop at the next frame at the same or a lower depth |
| `stepOut()` | run until the parent frame resumes (out of a loop iteration, a subgraph, a function call) |
| `continue()` | run until a breakpoint, an error (if `breakOnError`) or the end |
| `runTo(path)` | a one-shot breakpoint on a node; replaces today's `runStep(1, false, limit)` use |
| `stepFrame()` | in a step-driven graph: finish the current `runStep` |

**Custom execution** (also useful outside a session, as editor commands):

| Call | Today's building blocks |
|---|---|
| `dbg.runNode(path)`: run one node, no pull | `node.doExecute()` through `_dispatchEvent` |
| `dbg.runNode(path, {pull: "ancestors"})`: with its data ancestors | `ExecutionEngine.pull(node)` then `doExecute` |
| `dbg.fire(path, slot, param)`: fire an event output | `node.triggerSlot(slot, param)` |
| `dbg.overrideInput(path, slot, value, {once})`: force an input value | new: an override map read by `getInputData` (`src/lgraphnode.js:602`) in a session only |
| `dbg.drop(entryId)`, `dbg.skip()`: drop a queued entry, skip the paused turn | new |
| `dbg.inspect(path)`: inputs, outputs, properties, memo, `exec_version`, last records | reads existing fields |

### 4. UI design

| Piece | Where | Design |
|---|---|---|
| **Breakpoint mark** | the node pin (top-left title box), *planned* `drawNodePin` and pin style registry | a red dot over the pin (hollow when disabled, a small "?" for a condition, a diamond for a log point); click on the pin with a modifier toggles it; the *planned* `node-pin` menu gets "Toggle breakpoint", "Edit condition", "Run to here", "Run this node", "Run with ancestors" |
| **Paused node** | the pin and the node outline | a yellow arrow on the pin and a thick outline; the paused turn's input slot is marked |
| **Active link** | link rendering (`src/lgraphcanvas.js:5291`) | the link of the current delivery stays lit while paused (instead of the 1 s flash); links with frames on the stack drawn dashed; during a pull substep, its `via` links in a pull colour and its final node with a target outline; a link breakpoint is a dot at the link centre |
| **Value labels** | links and slots | while paused (or scrubbing), a label at each link centre with the value preview, reusing `drawLinkTooltip`'s formatting (`src/lgraphcanvas.js:4788`), and next to the data slots of the selected node (as Blender's socket values); opt-in, with a zoom threshold |
| **Timeline scrubber** | a bottom bar | one tick per turn, coloured by kind, nested by depth; dragging it replays the recording onto the canvas (pin states, lit links, values); the scrubber is read-only (no re-execution) |
| **Node panel section** | `LiteGraph.registerPanelSection({panel: "node", ...})` (`src/litegraph.js:640`) | "Debug": breakpoint fields, last inputs and outputs, cook count, last and average time, recent records, "override input" |
| **Debug panel** | an options-panel tab (`registerPanelSection({panel: "options", tab: "debug"})`) | the stack, the queue (with step and drop per entry), breakpoints, watches |
| **Commands** | `LiteGraph.commands.register` (`src/commands.js:23`) | `debug.toggle-breakpoint`, `debug.pause`, `debug.continue`, `debug.step`, `debug.step-over`, `debug.step-out`, `debug.run-to`, `debug.run-node`, `debug.run-with-ancestors`, `debug.attach`, `debug.detach` |
| **Key bindings** | `LiteGraph.keybindings.add` (`src/keybindings.js:90`) | F9 breakpoint, F5 continue, F6 pause, F10 step over, F11 step into, Shift+F11 step out (the common IDE set; UE uses the same F10 / F11) |

The extension packaging follows the plan's split: the scheduler, the events and the run points in the core; the panel, the overlays and the commands in an extension `debugger`, opt-in.

### 5. Donors

The [landscape](../../ideas/landscape/execution-flows.md#concept-matrix) has a one-line entry per donor; the details that matter for this design:

| Donor | What it does | What to take | License |
|---|---|---|---|
| **Unreal Blueprint** ([Blueprint Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/blueprint-debugger-in-unreal-engine), [UE 4.26 Debugging](https://docs.unrealengine.com/4.26/en-US/ProgrammingAndScripting/Blueprints/UserGuide/Debugging)) | Breakpoints on nodes pause the game in PIE; step into, over, out; pin **watches** consolidated across the call stack and refreshed on pause; an **execution trace** (most recent node first) with times; hovering a pin shows the last value but does not refresh | step commands, watches on slots, the trace list | proprietary: design reference |
| **Unity Visual Scripting** ([predictive and live debugging](https://docs.unity3d.com/Packages/com.unity.visualscripting@1.7/manual/vs-debugging.html), [relations](https://docs.unity3d.com/Packages/com.unity.visualscripting@1.7/manual/vs-relations.html)) | Live: active nodes in blue, the failing node in red. **Predictive:** before running, a node that may fail is yellow and one that will fail is orange; relations show which inputs an output needs | predictive marks fit `checkExecution` and the node pin; live highlight is `execution-state` | Unity Companion License: design reference |
| **Node-RED** ([node-red-debugger](https://github.com/node-red/node-red-debugger), [announcement](https://discourse.nodered.org/t/node-red-flow-debugger-1-0-0-released/47044)) | Breakpoints on node **ports**; pause by hand or at a breakpoint; while paused, the **queued messages** are listed per port, and can be stepped one by one or dropped; subflow outputs cannot hold a breakpoint; conditional breakpoints were planned | the closest model to option A: pause = hold deliveries in a queue; the queue panel; per-message step and drop | Apache-2.0: adaptable with NOTICE (design only needed) |
| **Blender** ([Viewer node](https://docs.blender.org/manual/en/latest/modeling/geometry_nodes/output/viewer.html), [socket inspection](https://docs.blender.org/manual/en/latest/modeling/geometry_nodes/inspection.html)) | Socket inspection: the value of each socket at the last evaluation on hover; simple values shown next to the socket; geometry summarised (types and counts); values not logged during render | value previews by type, summaries for big data, opt-out of logging for speed | GPL: design reference |
| **TouchDesigner** ([Performance Monitor](https://docs.derivative.ca/Performance_Monitor), [Cook](https://docs.derivative.ca/Cook)) | Info pop-up per operator (middle click): **cook count** and last cook time; the Performance Monitor lists one frame's cooks in order with times and can trigger on a slow frame | cook count and time in the node panel; "pause on a slow frame" as a condition | proprietary: design reference |
| **Houdini** ([performance monitor](https://www.sidefx.com/docs/houdini/ref/panes/perfmon.html), [TOPs performance](https://www.sidefx.com/docs/houdini/tops/perf.html)) | Cook, Cook (Self), Cook Count, average, min and max per node; work items coloured by relative cook time | self time versus total time (a turn with its subtree), a heat colouring of nodes | proprietary: design reference |
| **ComfyUI** ([server messages](https://docs.comfy.org/development/comfyui-server/comms_messages)) | WebSocket messages `execution_start`, `execution_cached` (skipped nodes), `executing` (node about to run; null when done), `progress` (value, max), `executed` (only for a UI output), `execution_error`, `execution_interrupted`, `execution_success` | the `cached` / skipped report (this fork's memo hits), and that `execution-state` already matches `executing` + `progress`; no stepping in ComfyUI | GPL-3.0: design reference |

**[I]** None of the donors steps *inside* a synchronous cascade on one thread: UE pauses its VM (it owns the interpreter), Node-RED holds messages because its delivery is asynchronous, the others only record. This fork can do what Node-RED does at its boundaries (option A), and what UE does inside the control nodes that are written to be resumable (option C).

## Consequences for this fork

- **FLW-16** moves from *seed* to *investigated*: the [card](../../ideas/cards/FLW-16-flow-debugger.md) states the recommendation (option E, four phases). USE-34 is phase 1; USE-42 is phase 2.
- **Deferred:** no code now (user decision 2026-11-23, [plan](../../plans/2026-11-23-node-pin-modes-exec-slots.md) track D). The roadmap and the catalog are updated by the main session.
- **Contract to write down when phase 3 starts:** "tail triggers, or declare `emit: "immediate"`, or provide a steppable form" belongs in the node-authoring guide; a lint in `checkExecution` could flag nodes that call `doExecute`/`actionDo` on another node **[I]**.
- **Before phase 2:** the engine statics (`_call`, `_depth`, `_pulling`, `_boundaryDepth`, `_dispatch_depth`, `NodeFunction._depth`) need one save and restore point (a run context object), which is a refactor worth doing on its own.
- **Ties to other work:** FLW-01 scopes give the trace its grouping (per loop iteration, per Sequence output); the node pin (track C) gives the breakpoint mark its home; the exec slots (track B) are where step arrows and active links are drawn; CFY-31 carries debug events from the runner.
- **Smallest experiment:** a branch with only phase 1 plus a resumable `runStep` cursor and `pause` / `step` / `continue` between step turns under `step`, tested on `apps/editor/examples/benchmark.json` for ordering (the recorded trace with and without the session must be identical) and cost (off: no measurable change).
