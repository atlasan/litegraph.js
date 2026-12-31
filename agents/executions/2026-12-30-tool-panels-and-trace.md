# Tool panels and execution trace

> **Date** 2026-12-30 · **Kind** execution · **Status** final · **Base** `wt/roadmaps-state-review-53bd75` @ `baf89a59` · **Plan** [merged priorities](../plans/2026-12-22-merged-priorities.md), Q3, Q5 and Q7; ideas X-11, X-12, X-14 and USE-34

Five bundled extensions and one core class close the quality-of-life line of the roadmap, apart from the flow debugger. Use: [guide, Panels](../../docs/guide.md#panels) and [Tracing a run](../../docs/guide.md#tracing-a-run). Demo: *Edit many, find problems, trace a run*.

| Extension | Code | Opens with |
|---|---|---|
| `litegraph.selection_inspector` | `src/extensions/selection_inspector.js` | Alt+I, menus, or Details following the selection |
| `litegraph.node_presets` | `src/extensions/node_presets.js` | node menu, Details |
| `litegraph.settings_profiles` | `src/extensions/settings_profiles.js` | Options → Profiles, canvas menu once there is a profile |
| `litegraph.problems` | `src/extensions/problems.js` | Alt+P, canvas menu |
| `litegraph.execution_trace` | `src/extensions/execution_trace.js`, core `src/executiontrace.js` | Alt+T, canvas menu |

## Settled while building

| Question | Choice | Why |
|---|---|---|
| Core or extension | Only `ExecutionTrace` is core | It is useful without a canvas and does nothing until started |
| How a mixed value looks | The first item's value, dimmed, with a **mixed** button that gives it to all | Works the same for every kind of editor, and the shown value can be chosen too |
| Which properties are shared | Same name and type on every selected node, whatever else is selected | A group in the selection would otherwise hide them |
| What a profile sets | Every setting: the profile's value or the default | Switching back and forth gives the same state each time |
| Unsaved settings at a switch | Kept as a profile of their own | A switch must not lose anything |
| Secrets in presets | Properties and widgets named like a password, token or key are left out | Presets travel in settings files |
| Where the panels go | One at a time, in the place of Details | Movable panels are X-13 |

`PanelBuilder.editSession` now holds the one-undo-step logic that Details had to itself; both panels use it.

## Fixed on the way

An editor page loads the core twice, as a bundle and from `src/`, around one `LiteGraph` object. `InvalidData` and `NamedEvents` kept their records per copy. In the editor, a data problem reported before the diagnostics store was first read stayed out of it, and `graph.triggerNamedEvent` could miss receivers of the other copy. Both records now live on `LiteGraph`. The browser step for the Problems panel found it; `test/two-core-copies.test.js` covers both.

## Not done

- **Flow debugger (FLW-16):** breakpoints, stepping and values on wires. Its implementation was deferred by the user.
- **Trace:** values are not recorded, and there is no timeline to scrub.
- **Profiles:** no layers (project below user), and no profile inside a document.

## Verification

| Check | Result |
|---|---|
| `test/execution-trace.test.js` | 6 tests: order, own time, bounded ring, errors, refusals, subgraphs, taps chained in any order |
| `test/tool-panels.test.js` | 17 tests: undo steps, mixed values, following, presets, profiles, fixes, navigation into subgraphs, switching an extension off |
| `test/two-core-copies.test.js` | 2 tests: records shared between two copies of the core |
| Browser suite (Firefox) | 55 of 55. One new step works through the demo with the real keys |
| By eye | The five panels in the editor on Linux (built-in Chromium browser). The Trace panel was seen with a short recording only |
| Local CI | See the merge commit |
