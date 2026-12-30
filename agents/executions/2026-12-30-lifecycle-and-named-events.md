# Lifecycle and named events, and pause

> **Date** 2026-12-30 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `55915bfc` · **Plan** [card FLW-05/06](../ideas/cards/FLW-05-lifecycle-and-custom-events.md)

A graph can now act on its own start, steps, pause and stop, and call events by name from anywhere below them.

## Changes

- `src/namedevents.js`, `LGraph.callEvent`: names are found in the caller's graph first, then outwards.
- `LGraph.pause`, `resume`, `paused`: the loop, `step()` and the compiled stepper hold; the clock goes on from where it stood.
- `onBeforeStop(reason)` goes to every node before the first `onStop`.
- `events/on_tick`, `on_stop`, `on_pause`, `on_resume`, `custom_event`, `call_event`, `dispatcher`, `bind_event`. `events/on_start` existed.
- Drop reasons `no-event` and `unbound`; Pause and Resume in the status chip; demo `flows/named_events.json`.

Use is described in the [guide](../../docs/guide.md#events-by-name).

## Settled while building

| Question | Choice | Why |
|---|---|---|
| `on_tick` under `event` | Fires in every step, as under the other models | A document may change its model without losing its ticks |
| When `on_stop` fires | Before the other nodes' `onStop` | After it, timers, sounds and state it might use are gone |
| `runStep()` while paused | Takes one fixed step | The editor's Step button then works as in a debugger |
| Missing name | Reported, and `done` still fires | As a call with no listener in the donor systems |
| Slot names | `started`, `tick`, `stopped`, `paused`, `resumed`, `called`, `done`, not `then` | They say what happened, as `on_start` did already |
| Parameter edit on an event | Callers that reach it follow; a slot that stays keeps its wire | Otherwise each caller is edited by hand |

Renaming an event does not rename it in its callers; they report `no-event` when they run.

## Verification

| Check | Result |
|---|---|
| `test/lifecycle-and-named-events.test.js` | 25 pass: lifecycle and call order under five execution models, inside subgraphs; lookup, order, removal, recursion limit, parameters, save and load, dispatchers, pause |
| Editor in the browser | The demo counts as described; pause holds step and clock, resume goes on; the chip shows it. Buttons were fired by script, not by mouse. Sound was not tested |
| Local CI | See the merge commit |
