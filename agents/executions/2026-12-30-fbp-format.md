# FBP graphs as an interop format

> **Date** 2026-12-30 · **Kind** execution · **Status** final · **Base** `wt/roadmaps-state-review-53bd75` @ `7856f6a0` · **Plan** [compatibility editor and packs](../plans/2026-12-25-compatibility-editor-and-packs.md), C9

The optional interop module reads and writes the JSON graphs of NoFlo and other flow-based tools (`fbp`).

## Changes

- `src/extensions/interop_fbp.js`, written from the public [schema](https://github.com/flowbased/fbp/blob/master/schema/graph.json) and published graphs. No code of NoFlo is used, and none of its files is in the repository.
- `fbpFormat` and `interopFbpExtension` in the types; `fbp` in `registerInterop`.

Use and limits are in the [guide](../../docs/guide.md#graphs-of-other-node-editors).

## Settled while building

| Question | Choice | Why |
|---|---|---|
| Initial packets | Properties named after their port | They are what a user edits; as nodes they would crowd the graph |
| Ports of a process | From wires, packets and exported ports; else `in` and `out`, reported | The file does not list them |
| `IN` and `in` | One port unless `caseSensitive` is true; each connection keeps its spelling | The default of the format |
| Groups | A box around the members; only a node dragged over its edge changes them | The file has names, no place, and a box may cover others |
| No positions | Columns by wires; all are written once one node moved | None of the published graphs has positions |
| Exported ports of a removed process | Kept and reported | Deleting them would be a silent loss |

## Verification

| Check | Result |
|---|---|
| Published graphs | The 15 JSON graphs in `noflo/noflo` at `b3158fb` that have processes and no comments, read in memory, saved, opened and written: 15 of 15 give the same text. None has positions, labels or groups, so those rest on the tests below |
| `test/interop-fbp.test.js` | 13 pass: equality and order, names, labels, packets, wires, indexes, case, copies, groups, layout, credentials, detection, odd names |
| Checks every writable format must pass (`test/interop-workbench.test.js`) | pass for `fbp` |
| Editor in the browser | A graph like `linecount/count.json` pasted through the dialog: format found, report shown, four nodes in columns, two groups; written again without a complaint |
| Opening a written file in NoFlo or an FBP editor | not tried |
| Local CI | See the merge commit |
