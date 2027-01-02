# Layout and organization

> **Date** 2027-01-01 · **Kind** plan · **Status** accepted · **Base** `LG/dev` @ `b813b2d0`

Give common cleanup operations one direct action. Reserve a review step for changes to what belongs together. The first release covers the [editor controls](../../docs/guide.md#layout-and-the-node-palette) and the safety issues in the [audit](../audits/2027-01-01-layout-organization.md). The remaining cards describe possible later releases.

## Design references

| Reference | What fits here |
|---|---|
| [Houdini network layout](https://www.sidefx.com/docs/houdini/network/layout.html) and [Blueprint Assist](https://blueprintassist.github.io/features/command-list/) | Keep selection scope explicit. Offer upstream and downstream expansion later with a stop at shared nodes. |
| [Node-RED Arrange](https://nodered.org/docs/user-guide/editor/workspace/arrange) | Make edge and center alignment available directly. For mixed sizes, measure gaps between visible boxes. |
| [Houdini node API](https://www.sidefx.com/docs/houdini/hom/hou/Node) | Separate placing one node from reorganizing a network. Run the first synchronously during insertion. |
| [React Flow sub flows](https://reactflow.dev/learn/layouting/sub-flows) and [Rete Arrange](https://retejs.org/docs/guides/arrange/) | Keep parent identity and confinement separate. A later persistent parent can keep members outside a rectangle. |
| [yFiles group layout](https://docs.yworks.com/yfilesjavafx/doc/javadoc/com/yworks/yfiles/layout/RecursiveGroupLayout.html) | For recursive layout, measure the deepest frames first and treat each as a box at the parent level. |
| [Dagre](https://github.com/dagrejs/dagre) and [ELK Layered](https://eclipse.dev/elk/reference/algorithms/org-eclipse-elk-layered.html) | Use existing Dagre and built-in layered engines for flat boxes. Evaluate the existing optional ELK adapter for port constraints and nested cases before adding any engine. |
| [NetworkX condensation](https://networkx.org/documentation/stable/reference/algorithms/generated/networkx.algorithms.components.condensation.html) and [AutoAnnotate](https://autoannotate.readthedocs.io/en/latest/WorkingWithAutoAnnotate.html) | Keep cycles whole and review candidate groups individually. Treat community detection as an experiment for dense graphs. |

These are design references. No third-party code or additional runtime packages are required.

## Delivery cards

| Card | First release | Acceptance case |
|---|---|---|
| A1 · Scope | One invoking canvas. One node finds space, one frame arranges its direct contents, multiple items arrange the selection. Arrange all is explicit. | Verify menu, Quick start and command behavior. Disable the extension and exercise View Tools. |
| A2 · Apply safely | Compute on a snapshot. Validate geometry, connections, selection, locks, permissions and document before one synchronous transaction. | Change a pin during layout. Cancel a preview. Neither changes revision or history. Undo and redo an accepted edit. |
| A3 · Preserve and lock | Carry selected frames as units. A fixed member anchors its frame during arrangement. Keep locked frames and their contents stationary. | No double movement of a shared point. No guides or history for a fixed drag. Reject ambiguous overlapping memberships. |
| B1 · Inside | Work on the direct contents of one existing frame. Keep nested boxes intact. | Arrange around an anchored child without changing parents or fitting away the old members. |
| B2 · Align | Edges, centers and equal visible gaps. | Collapsed nodes and mixed sizes line up. Pins and locks supply no anchors. |
| B3 · Place | Automatic on overlap by default, configurable. Respect a clear position, the grid and frame boundaries. | Undo one inserted node and its connections together. Leave programmatic adds, load and paste alone. |
| C1 · Suggest | Preview spatial frames around free chains and separate cycles. Skip shared sources, joins, singles and accidental captures. | In a flow with a manual Prepare frame, offer Scale → View and Encode → Save independently. Keep Prepare untouched and avoid duplicate suggestions. |

## Later cards and dependencies

| Card | Proposed work | Gate |
|---|---|---|
| A4 · Membership | Choose spatial or persistent membership per group. Preview conversions both ways and explicit attach, move or detach. Persistent assignments win over unrelated overlapping rectangles. | Round-trip IDs, copy, paste, undo and old documents. Honor ancestors once across move, mute, fit and selection. |
| B1 follow-up · Recursive | Complete the four modes of Preserve, Lock, Arrange inside and Recursive. Refit bottom up. Add optional branch expansion to B2. | Mixed membership needs A4. A second run on a three-level graph must remain stable. |
| C2 · Restructure | Offer Protect existing, Restructure generated and Rebuild unlocked. Preview splits, merges, removals and changed paths. Allow manual promotion explicitly by default, on any manual edit or only on structural edits. | Record provenance before enabling changes. Protect locks at all levels. Cancel without edits and undo the accepted batch once. |
| C3 · Navigate | Show parent paths in Jump, with select-parent and direct-children actions. Consider an outline after trying paths. | Distinguish duplicate titles and keep navigation out of history. |

Start with the three settings for placement, scope and spacing. Keep advanced policies out of the first release. See [GRP-09 to GRP-11](../ideas/catalog.md#groups-notes-and-reroutes-grp) and the [roadmap](roadmap.md#recent-tracks).
