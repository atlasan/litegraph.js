# Values that a loop changes and reads

> **Date** 2026-12-31 · **Kind** execution · **Status** final · **Base** `wt/litegraph-performance-ad122c` @ `a0e5fb91` · **Plan** [G3 of the plain code comparison](../plans/2026-12-31-plain-code-comparison.md)

A Data Store in its default mode gave a loop its old value in every round, so a running sum was wrong without a word. `graph.checkExecution()` now reports this, with a fix. No default mode, result or speed was meant to change.

## Changes

- **`stale-in-loop`** in `checkExecution()` and the Problems panel: a node that a loop's body changes by an action, that the loop reads again, and that is not On Request. The fix sets it to On Request in one undo step, also inside a subgraph. Where the node sends events and cannot be On Request, the message says to use a Data Store.
- **`holds`** in a type's execution declaration marks such nodes: Data Store, Stepper, and Semaphore for `green` and `red`. Other packs can declare it.
- **Fixed: a right sum was reported as a cycle.** With the store On Request the total was right, but every round emitted `event-dropped` with the reason `cycle`. A cycle through a node that holds its value is no longer reported; other cycles are.

## Findings

Seven graphs with a Data Store, each started from code and from a step: a sum in a For; assign then read, and read then assign, on one event; both in a Sequence; a sum and an index read after the loop.

| Data Store | Right |
|---|---|
| Always | None of the seven reliably; one in its first run only |
| On Request | All seven |
| On Event | None: the output is never set |
| Always, output set in the action (trial, not kept) | All seven |
| On Event, output set in the action (trial) | Three; the others read the output before the first change, when it is still empty |

The last two rows are the basis of [decision 0018](../memories/decisions/0018-when-held-values-show.md), which is open.

**What a round costs** (profile of the loop job, 100 rounds, Node.js 22; no change made): the time is spread over the engine. Share of the whole: `doExecute` 14%, `runStale` 11%, `ensureFresh` 7%, `getInputData` 4%, `requestOrigins` 4%, bound properties 3%, garbage collection 3%, event delivery 3%, the clock 3%. There is no single slow spot to fix. The [plan](../plans/2026-12-31-plain-code-comparison.md) lists what to try.

## Verification

| Check | Result |
|---|---|
| `bun run check` | Pass: 2,606 Jest tests, 350 integration tests (5 skipped), 55 Firefox smoke scenarios, 5 of 5 browser and Node.js parity cases |
| `bun run bench:bytes` | Pass: no allocation budget exceeded |
| New tests | Wrong before and right after the fix in five loop shapes; quiet cases that must not be reported; the fix inside a subgraph |
| The guide's example, run as printed | 3 without the fix, 6 with it |

`Local-CI: pass 5c4ed92 node22.23.4 jest 2606/2608 int 350/355 browser 55/55 execution parity 5/5 snapshot ok pack bun 11/11, node 11/11 bun 350/355 perf 38/38`

## Left open

- When a held value should show: [decision 0018](../memories/decisions/0018-when-held-values-show.md).
- Not seen by the check, so not reported: a value changed or read through a subgraph, a graph function or a named event, and the same effect in a Sequence without a loop.
- A Stepper with a connected `index` input passes that input on, so a report about it can be too strict.
