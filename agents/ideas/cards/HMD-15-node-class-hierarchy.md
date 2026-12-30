# HMD-15: Node families and class hierarchy

| Field | Value |
|---|---|
| Purpose | P9, P10 (see [purposes](../purposes.md)) |
| Kind | core hook / node family |
| Area | [human feedback usability](../landscape/human-feedback-usability.md) |
| Inspiration | Direct human feedback, 2026-12-18 |
| License of the inspiration | — (own concept) |
| Effort | L |
| Maturity | done 2026-12-30 ([record](../../executions/2026-12-30-operator-nodes.md)) |
| Depends on | HMD-13 (symbol search), [node base unification](../../plans/2026-12-06-node-base.md), decision 0006 |
| Last reviewed | 2026-12-18 |

## Why

Comparison and arithmetic nodes each re-implement the same operator pattern (an `OP` property, combo widget, title and search presets). Greater, less and similar operations exist only as hidden optional outputs or combo values, so users conclude they are missing. Pack authors have no documented way to derive a node from a more general one.

## What it would look like here

An operator table in `static def.operators` from which widgets, titles, search entries and the node reference are generated. Search variants such as *Greater than* create the general node with its operator preset. Later, documented base classes (`OperatorNode`, `ComparisonNode`) that work with the registration rule copying `LGraphNode` methods only where missing. Saved type IDs, property names and ports do not change.

## Prior art

- Within this repository: `math/condition`, `math/operation`, `math3d/operation` and `basic/CompareValues` each implement the same `OP` pattern separately. The three.js nodes use `extends` between node classes.
- Node editors commonly offer one math node with an operation selector and list each operation separately in search.

## Plan

[Node families and class hierarchy](../../plans/2026-12-18-node-class-hierarchy.md): inventory, operator table, search variants, Compare surface, base classes, generalization.
