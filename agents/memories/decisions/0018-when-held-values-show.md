# 0018: When a held value shows on its output

> **Date** 2026-12-31 · **Kind** decision · **Status** accepted 2027-01-01 (option C, by document)

## Context

Three built-in nodes keep a value that an action changes, and set their output only when they run next: Data Store, Stepper (`index`) and Semaphore (`is_green`). Counter and Sample and Hold set theirs in the action itself.

In the default mode, Always, a node runs once per step. A graph that changes the value and reads it within one step therefore reads the old one. A running sum in a loop keeps only its last round: 3 instead of 6 for 0 + 1 + 2 + 3.

Seven graphs, each started from code and from inside a step ([record](../../executions/2026-12-31-loop-held-values.md)):

| Data Store | Right results |
|---|---|
| Always, as now | None of the seven reliably; one is right in its first run only |
| On Request, as now | All seven |
| On Event, as now | None: the output is never set |
| Always, setting the output in the action (trial) | All seven |
| On Event, output set in the action (trial) | Three; the others read the output before the first change, when it is still empty |

`graph.checkExecution()` now reports the loop cases with a fix. What stays open is whether the user should have to know this.

## Options

| Option | For | Against |
|---|---|---|
| A. Keep Always, report it (now) | No graph changes; the fix is one click | A new user still builds the wrong sum first. A Sequence without a loop, subgraphs and named events are not reported |
| B. New Data Stores start On Request under `ancestors` | New graphs are right, saved graphs keep their mode; math nodes do the same already | The same node behaves differently in old and new graphs. Its output slot is set only when something reads it, so a host that reads the slot directly sees an old value. Stepper and Semaphore cannot follow: they send events |
| C. The three nodes set their output in the action | Right in Always and On Request, with or without a loop, and in existing graphs; one rule for all nodes that hold a value. For On Event the node must also set its starting value when it is added or loaded | Saved graphs that read in the same step get the new value where they got the old one. A graph that relies on that one-step delay changes its result |
| D. Extend the report to Sequence, subgraphs and named events | Finds more without changing a result | More rules to keep free of false alarms, and unnecessary after C |

## Decision

**Option C, by document** (accepted 2027-01-01), and more widely than proposed: Always mode has to work, whatever a node's default mode is.

1. **Held values:** Data Store, Stepper and Semaphore set their output in the action, through `publishHeld()`, which other packs can use.
2. **Calculations:** an event refreshes the deterministic nodes in Always mode that it reads. The same wrong result came from them: a multiplication set to Always gave a loop the result of the last step. Nodes in a feedback ring are left out, because they count their turns.
3. **By document:** new graphs save `config.always_values: "at-once"`. A graph without the field keeps the earlier timing. The setting `LiteGraph.Execution.AlwaysValues` can choose one timing for all graphs.
4. **Default modes:** each built-in type starts in the mode that suits it, by [one rule](../../../docs/guide.md#declaring-a-nodes-execution-needs).

Data Store keeps Always as its default: it is right in every mode now, and its output is also there for a host that reads it directly.

## Consequences

- `holds` stays. It names the actions after which `publishHeld()` is called, and a data cycle through such a node is a running value. `stale-in-loop` remains for graphs with the earlier timing and for types without `publishHeld()`.
- `pure-always` is reported only with the earlier timing, where it can give an old value.
- Nodes in Always mode that are not declared deterministic (they write, run code, or read outside state) still run once per step.
- The other execution models do not run the nodes between a store and its reader again, so loops with a running value need `ancestors`, as before.
- Option D is not needed for new graphs.
