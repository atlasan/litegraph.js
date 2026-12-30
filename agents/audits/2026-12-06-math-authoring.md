# Math authoring review

> **Date** 2026-12-06 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with Basics, Events and Logic work

Reviewed all 24 `math/*` registrations in [math.js](../../src/nodes/math.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md). The six Math3D types in that file and the shader Math types are separate categories. The [focused tests](../../test/math-authoring.test.js) supplement existing binding, declaration, call-scope and golden-workflow suites.

| Nodes | Findings and compatibility boundary |
|---|---|
| Converter, Bypass, To Number | Converter treated strings as lists of characters and returned text from the numeric output. Treat the full string as a scalar while retaining collection-to-vector conversion and old port order. Preserve generic Bypass identity and To Number's JavaScript conversion. |
| Range, Clamp, Lerp, Smoothstep | Range extrapolation was correct but descending output bounds clamped incorrectly, and zero looked missing in its preview. Order only the clamp bounds and show zero. Keep existing formulas and missing-input behavior for the other nodes, including Clamp's shader expression. |
| Rand, Noise, Spikes | Preserve random sampling, the shared Noise table and time-based pulse cadence. A non-finite octave count with persistence at least one could run indefinitely. Use one octave for non-finite counts. |
| Abs, Floor, Frac, Scale | Document last-output retention on missing input, signed fractional remainder and the existing factor contract. |
| Gate, Branch | Preserve input truthiness, value identity and the null inactive Branch output. |
| Average, TendTo | Average wrote the first ring slot twice at wraparound and copied physical buffer order during resizing. Advance modulo window length, keep the newest samples on resize, and reject invalid positive sizes without changing the saved setting. Retain the zero-filled startup window and TendTo's existing per-execution interpolation. |
| Operation | Keep operand binding, all saved operators and aliases, array-buffer reuse and scalar or collection output types. |
| Compare, Condition | Keep comparison coercion and optional outputs. Condition's logical operators could produce numbers on a boolean port. Coerce the logical result to a boolean and retain its complementary output. |
| Accumulate | An undefined wired increment made the saved total NaN, even after valid input returned. Skip the update for that sample. Keep the saved total and fallback increment on disconnection. |
| Trigonometry, Formula | Preserve optional trig ports, radians, amplitude and offset. Formula evaluates trusted JavaScript, and its documentation now describes the existing script permission and time input. |

The pass improves help across the category and retains type IDs, port names and indices, property keys, and execution declarations. [Implementation record](../executions/2026-12-06-math-authoring.md)
