# glTF behaviour graphs as an interop format

> **Date** 2026-12-30 · **Kind** execution · **Status** final · **Base** `wt/roadmaps-state-review-53bd75` @ `758dd970` · **Plan** [compatibility editor and packs](../plans/2026-12-25-compatibility-editor-and-packs.md), C9

The optional interop module reads and writes the behaviour graph of a `.gltf` file (`khr-interactivity`). The nodes are not run.

## Changes

- `src/extensions/interop_khr.js`, written from the public KHR_interactivity specification. None of its text and none of the sample files is in the repository.
- `khrInteractivityFormat`, `khrInteractivityPalette` and `interopKhrInteractivityExtension` in the types; the node list `apps/compat/palettes/khr-interactivity.json` is generated from the same table.
- `interopLayout` (columns by wires) moved from the FBP format to the shared part, for any format without positions.
- An insert computes the execution order once, at its end (`LGraph._holdExecutionOrder`). A callback that steps the graph during an insert still gets the current order.
- Fixed on the way:
  - Pasted nodes without wires did not run in a graph that already had nodes, until its next change.
  - A foreign graph above `LiteGraph.MAX_NUMBER_OF_NODES` was pasted in part. It is refused now, and the message names the setting.

Use and limits are in the [guide](../../docs/guide.md#graphs-of-other-node-editors).

## Settled while building

| Question | Choice | Why |
|---|---|---|
| Positions and titles | In `extras.litegraph` of a node, once one was moved or named | The format has no place for them, and `extras` is what glTF leaves to tools |
| Order of the nodes | Sorted when writing a changed graph | The format wants a node after the ones it reads from |
| Loops of data wires, a second wire on a flow output | Left out and reported | glTF does not allow them |
| `.glb` | Not opened; the guide says so | It is a binary container; the JSON part alone would lose the rest |
| The rest of the file | Kept with the graph and written back | Saving must not cost the user the model |

## Verification

The published files are those of `KhronosGroup/glTF-Test-Assets-Interactivity` at tree `2df474fc`: 361 files, read in memory. For `.glb` files a script took out the JSON part, and the node limits were raised.

| Check | Result |
|---|---|
| Valid published files | 174 of 174 written back equal after saving and opening the graph; 48,041 nodes, 147 operations |
| Files the repository marks invalid | 187: 120 equal, 58 written differently, 9 refused. The 58 were not looked at one by one |
| Large graph (2,134 nodes, 2,740 wires) | Insert 20.9 s before, 0.42 s now; reading 0.3 to 0.5 s, writing 0.1 to 0.3 s |
| `test/interop-khr.test.js`, `test/insert-order.test.js` | pass |
| Checks every writable format must pass (`test/interop-workbench.test.js`) | pass for `khr-interactivity` |
| Compatibility editor in the browser | A `.gltf` with five nodes dropped on the canvas: format found, arranged in columns, saved as `.gltf` with the same nodes; no console errors |
| Opening a written file in another glTF tool | not tried |
| Local CI | See the merge commit |
