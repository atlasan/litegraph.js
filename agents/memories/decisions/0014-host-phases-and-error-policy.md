# 0014: Host phases in core, `stop` as the default error policy

> **Date** 2026-12-22 · **Kind** decision · **Status** proposed · **Base** `LG/dev_host_stage1` @ `25d5b6e4`

## Context

Stage 1 of the [host runtime contract](../../plans/2026-12-07-host-runtime-contract.md) adds phases (A2) and an error policy (A4). The plan lists two questions for them under "Decisions to record":

- **HR-1:** do phases belong in core, or in FLW-08 graph profiles?
- **HR-2:** what is the default error policy for new documents?

The evidence comes from the [nunuStudio host integration audit](../../audits/2026-12-07-nunustudio-host-integration.md), findings 2 and 3:

- nunuStudio walks `graph._nodes` for a duck-typed `onBehaviorPhase`, with descent rules that differ from one hook to the next.
- A node error stops the graph, and the host repeats the cleanup on two paths, one of which leaked spawned objects.

## Options

| Option | For | Against |
|---|---|---|
| HR-1 A: a phase registry in core (`LiteGraph.registerPhase`, `def.execution.phases`, `graph.runPhase`) | One descent rule and one error path for every host. Nodes declare phases next to their other execution needs. `checkExecution` can report an unknown phase. | Core gains a registry that only hosts use. |
| HR-1 B: phases inside FLW-08 profiles | Profiles would carry their own phase set. | Profiles do not exist yet. Phases are a runtime schedule and profiles are document settings, so hosts would wait on a design that does not need phases. |
| HR-2 A: keep `stop` as the default; hosts opt into `isolate` or `continue` through `config.on_error` | Existing documents and editors behave exactly as before. Opting in is one saved field. | A host that wants isolation has to set it on each document it creates or loads. |
| HR-2 B: make `isolate` the default for new documents | Games keep running past a faulty node. | Editors and tests rely on an error stopping the graph. A document would behave differently depending on its date. |

## Decision

Proposed (the plan's recommendations, applied on `LG/dev_host_stage1`):

- **HR-1 A.** Phases are a core registry. A profile may later choose a phase set, but it does not own the phases. `FixedStepper` stays an optional helper; the host still owns its frame loop.
- **HR-2 A.** `stop` stays the default. `isolate` and `continue` are opt-ins through the root's `config.on_error`, which `graph.getErrorPolicy()` reads. Execution, action and phase errors all go through the policy. `graph-stopped {reason}` is the one cleanup point.

The user accepting or changing these settles them.

## Consequences

- Hosts schedule phases through `graph.runPhase` and stop walking `_nodes`. nunuStudio's `dispatchPhase` becomes a call to it.
- `config.on_error` is a new optional field in saved documents. Readers that do not know it ignore it, as they do every other `config` key.
- Profiles (FLW-08) can name a phase set later without changing this API.
- Under `isolate`, a faulted node's data outputs are `undefined`, and nodes downstream must handle that.
