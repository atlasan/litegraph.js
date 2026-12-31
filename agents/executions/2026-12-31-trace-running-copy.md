# Trace of a running copy

> **Date** 2026-12-31 · **Kind** execution · **Status** final · **Base** `wt/roadmaps-state-review-53bd75` @ `c9fce28c`

Found while trying 0.18.3-rc.6 in nunuStudio: the Trace panel stayed empty during Play. Play runs a clone of the project, and `ExecutionTrace` recorded only the graph being edited.

## Change

| Where | What |
|---|---|
| `src/executiontrace.js` | A document's `isRunningCopy(other)`, set by the host, says which other root graph is a copy of it. The trace records that copy under the same paths, from its first call. Asked once per graph and recording. Option `copies` (on) |
| `src/extensions/execution_trace.js` | Setting `LiteGraph.Trace.RunningCopies` (on) |
| nunuStudio | `LiteGraphScript` accepts the clone with its own UUID; side panels open below the graph toolbar instead of over it |

Without the hook nothing changes. Refused calls of a copy count from its first run or event on, because the trace learns of the copy then.

## Verification

| Check | Result |
|---|---|
| Trace, tool panel and panel tests | 54 of 54, one new: a copy with a subgraph, another document, `copies: false`, listeners removed after stop |
| nunuStudio, *Interaction playground* | Record, Play, Stop: the four nodes that ran are listed (99 runs, 98 events and so on); before, none. Panels leave the toolbar free; a change to six nodes in the Selection panel undoes in one step |
