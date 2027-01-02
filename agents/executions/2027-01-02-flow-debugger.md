# Flow debugger

> **Date** 2027-01-02 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `15284bd5` · **Plan** [flow debugger](../plans/2027-01-02-flow-debugger.md) · **Idea** [FLW-16](../ideas/cards/FLW-16-flow-debugger.md)

Breakpoints, conditions, watches, pause and step, in the core and in the editor. A breakpoint pauses the graph after the event or step its node ran in, with the values of that moment. How to use it: [guide](../../docs/guide.md#breakpoints-pause-and-step).

## Choices

| Question | Answer |
|---|---|
| Where it stops | After the chain. An exact stop at the node (option B of the plan) is left out |
| Events that come while stopped | Wait; running or refusing them is a setting |
| Where breakpoints are kept | On this computer, by document; the document or the session by setting |

## Changes

- **Core:** `src/executiondebugger.js` (`ExecutionDebugger`), `src/tracevalues.js` (values as short text, secrets hidden), `values` and `order` in `ExecutionTrace`. The engine asks one gate, `LiteGraph._debug_gate`, which is `null` unless a debugger is active.
- **For hosts:** `LiteGraph.runHostFrame(run)`, `graph.debugStep`, the canvas event `debug-paused`.
- **Editor:** extension `litegraph.flow_debugger` with F9, menus of nodes, slots and the canvas, markers, value labels, and its parts of the Trace panel. Settings `LiteGraph.Debug.*`.
- **Panels:** `addToolPanelPart`, so an extension can add to another's panel. Showing a node from a panel puts it beside the panel. A section counts its entries and not the rows that belong to one.
- **Build:** refuses an extension that imports a core name the separate extensions bundle does not get.
- **Demo:** *Stop at a node and look*, in Editor lessons.
- **nunuStudio:** its own breakpoints are replaced by these. A breakpoint stops Play, its step advances the whole scene by 1/60 second, and the live view shows the same stop.

## Found on the way

- The editor page mixes the built library with source extensions, so two copies of the engine exist. State both need is on `LiteGraph`, not in a module.
- A host that calls `runPhase` and then `step()` would lose the step if the pause came between them. `runHostFrame` closes that.
- A trace asked once whether a graph is a running copy, also before it ran, and kept the "no".
- A press of the Button node is two runs: the button itself, then its event. Both wait, and Step takes them one at a time.

## Cost

Milliseconds per step, chain of math nodes, one machine:

| | 100 nodes | 1000 nodes |
|---|---|---|
| No breakpoint | 0.050 | 0.97 |
| One breakpoint, values at breakpoints only | 0.187 | 2.96 |
| One breakpoint, values of every call (default) | 0.295 | 4.06 |

After the last breakpoint is removed, the time is that of the first row again.

## Verification

| Check | Result |
|---|---|
| `npm run check` | pass, in two runs: lint, builds, types and 2676 Jest; then 382 integration, package checks, browser smoke 55/55, execution parity 5/5. The first run stopped at a demo snapshot and a stale callbacks page, both updated |
| Local CI, together with Layout | `Local-CI: pass bb5365f node22.23.4 jest 2702/2704 int 382/387 browser 55/55 execution parity 5/5 snapshot ok` |
| Random graphs, 600 on the engine and compiled | The same results with breakpoints and steps as without |
| Browser, example editor: the demo's steps, subgraph stop, reload, menus | pass |
| Browser, nunuStudio: Play stops, Step, Resume, Live tab, Stop | pass |
| nunuStudio LiteGraph end-to-end | 55/55 on the final build |
| `npm run bench -- --ref 15284bd5 --filter engine,events --rounds 7`, twice | No difference without breakpoints (0.93x to 1.08x, no case the same way beyond 7%) |
| `npm run bench:bytes` | within budget |

## Left open

- The exact stop at a node: not planned; decide from use.
- Breakpoints in `apps/runner` (phase 4 of the plan).
- The older demos still have the node modes from before decision 0018. Rebuilding all of them (`examples:build`) changes 32 files and one snapshot, so that is left for a change of its own; only the new demo is included here.
- Checked in the built-in browser and Firefox only.
