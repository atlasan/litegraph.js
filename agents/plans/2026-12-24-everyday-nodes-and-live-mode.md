# Everyday nodes, variables, collapsed nodes and Live mode

> **Date** 2026-12-24 · **Kind** plan · **Status** implemented · **Base** `LG/dev` @ `bbfbe82a`

The editor feedback of 24 December had concrete faults, which are fixed ([record](../executions/2026-12-24-editor-feedback.md)), and five wider wishes. This plan covers the wishes: variables that are easy to switch and rename, the everyday nodes that are missing, and controls that stay usable when collapsed or in Live mode.

## Context

- The [node baseline](2026-12-22-node-baseline.md) reviewed every built-in type and added 73. Its [inventory](2026-12-22-node-baseline-inventory.md) is the base for step B.
- **Variable** (`basic/variable`) reads or writes a name in one of three scopes: `LiteGraph.Globals` (default, all graphs), `graph.vars` or `globalThis`. Its title is already the name. It has no type, no list of names, no rename across nodes, and a subgraph cannot reach its parent's variables: `graph.vars` belongs to one graph only.
- **Collapsed:** only `basic/*` and `widget/*` nodes show a value or an editor (`LGraphCanvas.getCollapsedWidget`, `getCollapsedNodeText`). A type opts in with `getCollapsedText` or `onDrawCollapsed`.
- **Live mode:** a node with its own drawing shows only that drawing, without its widgets, so Const Number, Const Boolean and Counter show no control. `static live = true` or `flags.live` draws the whole node.

## Scope

- In: steps A to D below. Each behaviour gets a setting or a per-node choice.
- Out: a new layout system for Live mode (panels, anchors), and any change to saved graphs' results.

## Steps

### A. Variables

| # | Step | Acceptance check |
|---|---|---|
| A1 | `varname` offers the names in use in the same scope, on the node and in Details; typing a new one creates it | Jest: the list follows adds, renames and removals |
| A2 | **Rename variable everywhere** in the node menu: every Variable of that scope and name, one undo step | Jest: rename and undo with a subgraph |
| A3 | Optional `type`: sets the slots' type; "any" stays the default | saved graphs load with the same slots |
| A4 | Scope **graph and its parents**: a subgraph finds the nearest graph that has the name, and writes there | golden execution test, two instances of one definition |
| A5 | Search lists each existing variable ("Get score", "Set score") through a search provider | Jest: `score` finds both |

Const nodes hold a value of their own; variables share one. Const nodes get the same naming comfort (the title shows on the node, A–Z in search), not sharing.

### B. Missing everyday nodes

Found by searching the catalog for everyday words. None of these has a node:

| Family | Nodes |
|---|---|
| Lists | Unique, Flatten, Shuffle, Number Range, Sum / Min / Max of a list |
| Text | Match Pattern (regular expression), Replace Pattern, Repeat, Pad, Title Case |
| Math | Logarithm, Exponential, Arctangent (2 inputs), Pi and other constants, Pick Random |
| Time | Now, Format Date, Date Difference |
| Events | On Start, Sample and Hold |
| Data | UUID, Base64 encode / decode, URL encode / decode |
| Canvas | Note (a text card without slots) |

Acceptance: each has a full definition, runs in the headless entry where it can, and passes the baseline node tests.

### C. Collapsed nodes

| # | Step | Acceptance check |
|---|---|---|
| C1 | Per node and as a setting, what a collapsed node shows: title, value, editor, or automatic (as now) | Jest and a browser check |
| C2 | Automatic covers every type with one main value, not only `basic/*` and `widget/*` | the draw benchmark does not get slower |

### D. Live mode

| # | Step | Acceptance check |
|---|---|---|
| D1 | A node with visible widgets draws them in Live mode under its own drawing, and they work | browser: change Const Number, Combo and Counter while live |
| D2 | Setting for what shows by default: controls and displays, only displays (as now), or only nodes marked by hand | saved `flags.live` always wins |

## Risks and open questions

- **V1, default scope.** New Variables could use "graph and its parents" in place of "all graphs" (now). Saved nodes keep theirs. Recommended: yes, because two documents open in one page now share names by accident.
- **V2, order.** A variable read before it is written in the same step gives the previous value. Recommended: keep it and say so in the node's help; an execution dependency would create hidden cycles.
- **V3, one node or two.** Keep one Variable node that reads or writes, or add Get and Set. Recommended: one type, with Get and Set as search entries that hide the unused slot.
- **D3, default for D2.** Recommended: controls and displays. It changes what existing documents show when Live mode opens.

Suggested order: A1, A2 and D1 first (small, most visible), then B, then A3 to A5, then C.

## History

- 2026-12-24: proposed.
- 2026-12-24: implemented, [record](../executions/2026-12-24-everyday-nodes-and-live-mode.md). V1: new Variables keep *all graphs*, because hosts read `LiteGraph.Globals`; `LiteGraph.Node.VariableScope` changes it. V2 and V3 as recommended. D3: controls and displays. C2: other types keep their title by default, because a title that changes with the value moves the wires; *title and value* is a choice.
