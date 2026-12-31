# 0018: When a held value shows on its output

> **Date** 2026-12-31 · **Kind** decision · **Status** proposed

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

Open. **Recommendation: C, with a setting that brings the old timing back**, on for new graphs and off for graphs saved before, unless the user prefers one behaviour for all. It removes the cause; A and D only describe it, and B covers one node of three.

Would settle it:

1. Whether saved graphs may change (C for all), or only new ones get it (C by document, as modes and execution models do).
2. A trial of C on the saved graphs we have: the bundled examples, and the user's own. Among the 69 bundled example files only one contains a Data Store, so they say little.
3. The compiled stepper and the runner giving the same results with C.

Until then A stands.

## Consequences

- With C, `holds` loses its three built-in users and stays for other packs, and `stale-in-loop` falls silent for built-in nodes. The guide's section on running values becomes shorter.
- C does not make loops work in the other execution models: the nodes between the store and its reader run again only under `ancestors`.
- With A or B, D is the next step.
