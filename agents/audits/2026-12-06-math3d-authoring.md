# Math3D authoring review

> **Date** 2026-12-06 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with Basics, Events, Logic and Math work

Reviewed all 21 `math3d/*` registrations in [math3d.js](../../src/nodes/math3d.js) and [math.js](../../src/nodes/math.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md). The [focused tests](../../test/math3d-authoring.test.js) execute the bundled math libraries and round-trip saved wiring.

| Nodes | Findings and compatibility boundary |
|---|---|
| Vec2/Vec3/Vec4 splitters | Component outputs retained old coordinates after input disappeared. Publish the missing value to every component. Keep port names and order. |
| Vec2/Vec3/Vec4 joins | Preserve saved component fallbacks and reusable Float32Array output identity. Document copying for retained snapshots. |
| Mat4 and Euler to Quaternion | Calling the bundled gl-matrix degree-scalar function with a radians vector could yield NaNs. Dispatch by host signature and preserve the saved units flag, yaw/pitch/roll permutation and LiteGL convention. Mat4 reads only three rotation components. |
| Quaternion to Euler | Preserve the host quat.toEuler helper, saved output type and radians-to-degrees conversion. Plain gl-matrix has no inverse helper here. |
| Operation | Preserve scalar broadcast, result type, operators, aliases and the reusable vector buffer. |
| Vec3 Scale, Length, Lerp, Dot | Preserve factor bindings, formulas, missing-input behavior and result types. Document which results reuse storage. |
| Vec3 Normalize | Dividing a zero vector by its length produced three NaNs. Return zero in the existing buffer. |
| Quaternion and Rotation | Preserve component ordering, saved default angle and axis, optional normalization and degrees input. Axis-angle conversion expects a unit axis. |
| Rotate Vec3 | The missing-quaternion branch omitted the output index. Publish the vector to the existing result port. |
| Multiply Quaternion and Slerp | Preserve multiplication order, interpolation factor binding, output storage and port types. |
| Remap Range | Retain the raw source separately so missing input cannot cause repeated remapping. Clamp source components between ordered bounds and preserve the signed span for remapping. Keep midpoint behavior on a zero-width source axis. |

Conditional registration, execution declarations, IDs, saved properties and optional ports retain their existing contract. The tests cover the bundled gl-matrix and LiteGL APIs without a GPU. [Implementation record](../executions/2026-12-06-math3d-authoring.md)
