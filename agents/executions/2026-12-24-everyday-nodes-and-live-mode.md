# Everyday nodes, variables, collapsed nodes and Live mode

> **Date** 2026-12-24 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `bbfbe82a` · **Plan** [everyday nodes and Live mode](../plans/2026-12-24-everyday-nodes-and-live-mode.md)

The wider wishes of the [editor feedback](2026-12-24-editor-feedback.md), built on top of its fixes. [CHANGES](../../CHANGES.md) and the [guide](../../docs/guide.md) describe the use.

## Changes

- **Variables** (`src/nodes/base.js`): names in use, `renameEverywhere`, `type`, container 3 *graph and its parents*, and a `variables` search provider. `static titleProperty` lets a type show a property as its title; every rename path goes through `setEditableTitle`.
- **Who owns a parents variable** follows from the Variable nodes in the graphs around it, not from who writes first, so the order of execution does not matter. Two instances of a subgraph keep separate values unless a graph around them shares the name.
- **Live mode** (`isNodeShownLive`, `hasLiveControl`): a control is a visible widget that is neither the editor of an input socket nor driven by a wire. `LiteGraph.Canvas.LiveShow` is `controls` by default.
- **Collapsed nodes** (`collapsedShows`): setting and per-node choice.
- **29 nodes** in the existing packs. Each has a definition, an example and edge tests. Lists, texts and ranges have a size limit of a million.
- **Runner:** the two regular-expression nodes are a denied family, `@patterns`, because a pattern can block the process.

## Compatibility

- New Variables keep the container *all graphs*: hosts read `LiteGraph.Globals`. `LiteGraph.Node.VariableScope` changes it.
- A saved Variable without `type` or `container` loads as before, and `type` is saved only when set. The execution snapshots gained only that property (`"type": "any"`).
- Existing documents can show more nodes in Live mode. `LiveShow: "displays"` is the former rule, and `flags.live` wins.

## Verification

| Check | Result |
|---|---|
| Lint, build, strict types, package check, classic scripts | pass |
| Jest | all pass; `interop.test.js` and `reroute-editing.test.js` run on their own, because they depend on timing |
| `npm run test:integration` | 317 pass, with the saved-node baseline and the runner policy |
| `npm run check:browser` | 53/53 (Firefox 162) |
| `npm run check:execution-parity` | 5/5 |
| Editor by hand | Const Number and Const Boolean changed in Live mode, Variable menu, Rename everywhere, *Get* and *Set* in search, Note, collapsed editor with a name |

New tests: [variables](../../test/variables.test.js), [everyday nodes](../../test/everyday-nodes.test.js), and cases in [editor feedback](../../test/editor-feedback.test.js).

## Left open

- Live mode has no layout of its own: nodes stay where they are in the graph.
