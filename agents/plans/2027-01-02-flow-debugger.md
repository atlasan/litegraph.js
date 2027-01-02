# Flow debugger: breakpoints, pause and step

> **Date** 2027-01-02 · **Kind** plan · **Status** built, with the recommended choice in all three ([record](../executions/2027-01-02-flow-debugger.md)) · **Base** `LG/dev` @ `15284bd5`

Stop a graph at a node, look at the values it had there, and go on step by step: in the editor, in subgraphs and in a host that runs a copy (nunuStudio's Play). Results and order stay exactly as without the debugger, and it costs nothing while it is off.

## Context

- The [research of 2026-11-23](../memories/research/2026-11-23-flow-debugger.md) ([FLW-16](../ideas/cards/FLW-16-flow-debugger.md)) compared five designs. Part of its first phase exists: `ExecutionTrace` and the Trace panel record order, times, errors and refusals, but no values.
- **Why it is hard.** In the default model (`ancestors`) an event runs everything it leads to in one JavaScript call. A browser cannot stop in the middle of a call, so stopping *at* a node means splitting that call.
- **Changed since the research:**
  - `graph.pause()` and `resume()` hold the steps and the clock. Events still run while paused.
  - Values that an event changes show at once ([decision 0018](../memories/decisions/0018-when-held-values-show.md)). More code now reads, inside a chain, what the chain has just changed, so holding a delivery back (design A of the research) needs more care than it did.
  - Compiled graphs leave a node with hooks to the engine, so a breakpoint there keeps working.
  - `graph.isRunningCopy` links a document to the copy a host runs.
- nunuStudio has a breakpoint of its own (`BehaviorRuntime.toggleBreakpoint`): it pauses after the node ran and shows no values.

**Tried on the 0.18.3-rc.7 build, with a throwaway script:** a hook that runs before a node (`node.onHook`) reads the inputs the node is about to get, and may call `graph.pause()`. The running event chain, or the running step with its other nodes, finishes first; then the graph stands still. A step by hand then moves the clock by one fixed step.

## Choice 1: where it stops

| | A. After the chain, with the values kept | B. At the node itself |
|---|---|---|
| What happens | The node's inputs, properties and outputs are kept as it runs. The event chain or step finishes, then the graph pauses | The graph stops before the node runs; what follows has not happened yet |
| Looking around | Walk back and forth through what ran, with the values of each moment | The live graph at that moment |
| Step | Runs the next graph step or the next waiting event, for real | Runs the next node |
| Changing a value before the node runs | No | Yes |
| Order and results | Unchanged: the engine is not touched | Need a second way to run event chains, proven equal to the first. Loops and nodes that read after they trigger run as one block |
| Endless chains | Cannot be stopped; `MaxEventDepth` still ends recursion | Can be stopped between nodes |
| Engine | No change for breakpoints; holding events (choice 2) adds a check where outside events enter | `runStep`, event delivery and pulls |
| Size | Medium | Large |

**Recommendation: A first, and B only if A turns out not to be enough.** A answers most questions ("what did this node get, and why?"), cannot change results, and its panel, markers, settings and commands are the same ones B would use.

## Choice 2: events that arrive while paused

Clicks, timers and network messages.

| Option | Effect |
|---|---|
| **Hold** (recommended) | They wait in a list. Step takes the next one; Continue runs all of them in order |
| Run | As `graph.pause()` does today: the graph can go on changing while you look |
| Drop | They are refused and listed in the trace |

Hold applies only while a debugger has paused the graph. A plain `graph.pause()` stays as it is.

## Choice 3: where breakpoints are kept

| Option | Effect |
|---|---|
| **On this computer, per document** (recommended) | Still there after a reload; never in the saved file or in someone else's copy |
| In the document | Shared with the graph; the file changes when you set one |
| Only until the page closes | Nothing is stored |

## What it looks like (with A)

- **Marker:** a dot on the node, from its menu, a command or F9. Hollow when switched off.
- **At a stop:** the node is highlighted and the canvas moves to it, also inside a subgraph. The links show the values of that moment.
- **Panel:** the Trace panel gets Continue, Step and Stop, the list of breakpoints, and the kept values of the selected call. No second panel.
- **Conditions:** every time, every Nth time, or when an input equals, differs from, or is above or below a value. No script is run.
- **Log only:** record the values and do not stop.
- **Watches:** pin an input or output to the panel and see its last values.

In code, also without a canvas:

```js
const debug = new ExecutionDebugger(graph);              // extends what ExecutionTrace records
debug.addBreakpoint("3:7", { every: 10 });               // a node path, also inside subgraphs
debug.on("paused", ({ path, inputs, outputs }) => {});
debug.step(); debug.resume(); debug.detach();
```

Names are a proposal. The class belongs to the core, the panel and markers to the Trace extension.

## Settings

All under `LiteGraph.Debug.*`, in Options and in settings profiles.

| Setting | Default | Meaning |
|---|---|---|
| `Breakpoints` | on | Off: breakpoints stay, nothing stops and no hook is attached |
| `EventsWhilePaused` | `hold` | Choice 2: `hold`, `run`, `drop` |
| `HeldEvents` | 1000 | The most events kept; later ones are refused and listed |
| `KeepBreakpoints` | `computer` | Choice 3: `computer`, `document`, `session` |
| `RecordValues` | `breakpoints` | Keep values for `breakpoints` and watches only, or for `all` recorded calls (slower) |
| `ValueLength` | 200 | Characters kept of a text or object. Numbers and booleans are kept whole |
| `FollowStop` | on | Move the canvas to the node where it stopped |
| `RunningCopies` | on | Also stop the copy a host runs |

## Steps (with A)

| # | Step | Acceptance check |
|---|---|---|
| 1 | `ExecutionDebugger` in the core: breakpoints, conditions, kept values, pause | Same order and results with and without it in every model, also in subgraphs and compiled graphs; `bench` and `bench:bytes` unchanged without breakpoints |
| 2 | Hold, step and continue | Held events run in order, once; stop and clear leave nothing behind |
| 3 | Markers, panel, commands, settings | Browser test: set a breakpoint, stop, look at values, step, continue, reload |
| 4 | Running copy; nunuStudio uses it in place of its own breakpoint | A breakpoint set in the editor stops Play; nunuStudio's graph tests pass |
| 5 | Guide, demo, types, API pages, codebase map | The demo runs in the example tests |

Steps 1 to 3 are useful without 4. Afterwards, decide about B from real use.

## Out of scope

- B, the exact stop at a node, until A has been used.
- Breakpoints in the example runner. Later: it runs each graph in a worker, where an exact stop is possible, and it needs the runner's access checks.
- Stopping inside a node's own code. That is the browser's debugger.

## Risks and open questions

- **A stops late.** When a chain deletes or overwrites something, that has happened by the time the graph pauses. The guide and the panel have to say so.
- **Objects changed in place:** the kept text shows the object at that moment; opening it shows it as it is now.
- **Nodes that are skipped** (`SkipUnchanged`, or still fresh) do not run, so they do not stop. The trace should say why.
- **Host time:** a host that steps the graph sees `graph-paused`. Whether the rest of its scene stops too is the host's choice; nunuStudio pauses everything today.
- **Keys:** F5, F10 and F11 belong to the browser. Only F9 is proposed by default; the rest are commands to bind.

## History

- 2027-01-02: proposed. The user asked for a plan before any code.
- 2027-01-02: accepted with A, hold and this computer; the exact stop (B) is left out. Built. Different from the plan: `RecordValues` is `all` by default, because walking through what ran needs the values of every call, and `Pause`, `Calls`, `WatchValues`, `OpenPanel`, `ShowValues` and `Color` were added. The editor part is an extension of its own that adds to the Trace panel, so each can be switched off alone.
