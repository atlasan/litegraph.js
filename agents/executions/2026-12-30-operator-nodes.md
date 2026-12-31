# Operator nodes from one table

> **Date** 2026-12-30 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `3d321e75` · **Plan** [node families](../plans/2026-12-18-node-class-hierarchy.md) (HMD-15)

Operation, Condition, Compare * and Vector Operation each repeated their operator list, property, control, title and drawing. They now share one table type and one base class, which packs can use too.

## Changes

- `src/operators.js`: `OperatorFamily` and `OperatorNode`, also on `LiteGraph`, typed, and in every entry except the compile one. [How a pack uses them](../../docs/node-packs.md#one-node-many-operators).
- The four nodes extend `OperatorNode`. `values` and `funcs` stay on the classes that had them.
- The compile entry takes Condition's functions from the node, and no longer has a copy.
- Search reads `@` descriptors from base classes.
- *greater*, *less*, *gt*, *lt*, *gte*, *lte* and *neq* list the comparison of that name first (`4bbf3ada`).

## Compared before and after

For the four nodes, their 14 dedicated ones and Compare: definition, saved form, property info, controls, size, title and drawing for every operator plus `x`, `X` and two unknown ones, results for 14 operand pairs, and 12 searches.

| Difference | Judgement |
|---|---|
| Property info has the tooltip of the definition | Wanted |
| A new Operation node is 8 px wider | Its title was not measured before; saved sizes are kept |
| The definitions of Condition and Compare * no longer say A and B are numbers | They were wrong: both take any value |

Everything else is equal. Two things outside the comparison also changed. An unknown operator is reported when it is set or loaded, by all four nodes; Vector Operation reported it in every step and Condition and Compare * never. Operation with an unknown operator written straight into `properties`, without `setProperty`, gives A; it kept using the previous operator.

**Speed** (Node 22, 10 alternating runs, old against new):

| Node | One execution, median | Creating one, median |
|---|---|---|
| Operation | 273 → 274 ns | 65 → 29 µs |
| Condition | 356 → 372 ns | 80 → 32 µs |
| Compare * | 365 → 367 ns | 18 → 30 µs |

The best runs were 2 to 9% slower when executing, which is within the spread between runs.

## Verification

| Check | Result |
|---|---|
| `test/operator-nodes.test.js` | 12 pass: the table, a pack's own node, a node built on Operation, the four built-in nodes |
| Local CI | See the merge commit |
