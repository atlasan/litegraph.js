# Always mode and default modes

> **Date** 2027-01-01 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `b813b2d0` · **Decision** [0018](../memories/decisions/0018-when-held-values-show.md)

In Always mode an event could read a value from the step before, so a running total in a loop was wrong unless the user knew to change a mode. New graphs now give the new value at once. Every built-in node also starts in the mode that suits it. Saved graphs keep their timing and their modes.

## Changes

- **Held values:** Data Store, Stepper and Semaphore set their output in the action (`publishHeld()`). On Event mode works too: a Data Store gives its saved value before the first change.
- **Calculations in Always mode** run again before an event reads them, when their inputs changed.
- **Choice:** `config.always_values` in the document, `graph.setAlwaysValues()`, **Values in Always mode** in Options, and the setting `LiteGraph.Execution.AlwaysValues`.
- **Bundled examples:** 13 of them got the new modes of their event nodes, and their stored outputs did not change. The historical examples stay as they were saved.
- **Default modes:** 15 nodes that only read or compute went from Always to On Request; 23 nodes that only react to events went to On Event.
- **Fixed:** `declareNodeExecution` was ignored for a class with its own `def.execution`.
- **Fixed, older than this work:** in a mixed compiled graph, an event that read a compiled Always node ran it as if it had never run, so a counting node counted twice in that step. The random graphs found it once they had calculations in Always mode.
- **Fixed:** replacing a node keeps its mode, also Always, as documented. Adding the new node gave it the default mode of its type.
- **Checks:** `pure-always` and `stale-in-loop` are reported for graphs with the earlier timing, and `stale-in-loop` for types that hold a value without `publishHeld()`.

## Findings

- Running Always nodes again on every read would count twice in a feedback ring, so nodes with a feedback input are left out.
- A node's own turn in the step is unchanged, so a step without events does no extra work.
- Merged with the [bypassed rows and engine readers](2027-01-01-bypassed-rows-and-engine-readers.md): what a compiled region computed for a node on the engine also looks for newer data behind calculations in Always mode. Without that a forced read gave the old value.
- Merged with [skipping what did not change](2027-01-01-skip-unchanged-and-pure-on-request.md): a change now also spreads through calculations in Always mode. Without that an event skipped a node behind one, and read its old value.
- The compiled stepper leaves calculations that an event reads to the engine, as it does for On Request nodes.

## Verification

| Check | Result |
|---|---|
| `test/always-mode.test.js`, new | Held values, chains, feedback rings, saving, undo, the setting, and the default mode of every built-in type that loads without a browser |
| `test/execution-models.test.js` | The five loop shapes are right with Always, On Request and On Event; with the earlier timing they are reported as before |
| Compiled stepper, random graphs, both timings | 31 of 31 tests pass with `COMPILE_SEEDS=600`: 300 graphs of each kind, none differ from the engine |
| Example editor | A running total in Always mode gives 6; the page readers and the mesh nodes give values; the choice shows in Options; no new console errors |
| Engine benchmark, before and after | 0.95x to 1.04x over 5 rounds, within the 15% noise of the suite |
| `bun run check` | Each step passes on the final code: Jest 2641 of 2643 (2 todo), integration 357 of 362 (5 skipped: they need a Node-RED install), browser 55 of 55, execution parity 5 of 5. Not in one run: on a loaded computer, one runner test passed its 5-second limit. It passed on repeat, and the steps after it were run on their own |
