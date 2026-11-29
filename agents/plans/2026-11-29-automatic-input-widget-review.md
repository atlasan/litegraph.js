# Peer review and automatic widgets for typed inputs

> **Date** 2026-11-29 · **Kind** plan · **Status** accepted for 0.18.1 · **Base** `LG/dev_release_0.18.1` @ `6a4448e6` plus the working-tree input-widget changes

Give each eligible data input an editor on its socket row. A node author should usually declare the input type and its local default once. A pack supplies domain-specific type knowledge, and the canvas, Details, and execution code share one binding. Start with an independent review of the [25-node base audit](2026-11-29-input-widgets.md#base-pack-audit) and expand to the other built-in packs.

## Start with math/operation

| Port or property | Observed behavior | Proposed change and acceptance check |
|---|---|---|
| A | Accepts number, array or object. A numeric wire overwrites the saved scalar operand. A nullish wire reads the property. | Use the scalar local editor, keep all three accepted wire types, and dispatch on the effective input. Define nullish arithmetic explicitly before accessing the operand’s constructor. |
| B | Accepts a number. A connected number replaces the local property during execution. | Bind the existing input to its local number editor. Wire 7 over local 2, execute, save, reopen, and disconnect. B must return to 2. |
| OP | An enum property selects the operator and its change callback updates the cached function. | Derive one selector from its declared choices. Exercise both menu and Details edits and verify a single change callback. |
| = | Declared number, but execution also produces arrays and objects. | Keep the node in charge of computing this output. Review the type declaration against existing links, search filters and saved workflows before widening it. |

Repeat the trace on `math/compare`, which writes the converted operands back to their properties. For each pilot, capture the current behavior and the intended change in a focused fixture. Include the MAX and MIN search presets.

## One registry, contributions by type

1. Extend the existing `ValueTypeRegistry` with an automatic-input-editor policy. Use its aliases, editor resolution and widget classes. Record the local default, widget options, display of connected values, and whether automatic editing is supported. Wire compatibility and local editing are separate fields.
2. Resolve in this order: explicit node or slot choice (including socket-only), an existing compatible native widget or declared property binding, then the registered type default. Bind by an explicit association when a node already implements a port. Preserve existing saved values and avoid duplicate widgets in every entry path.
3. Start with numbers, booleans, strings and enums with known choices. Add vectors, colors and structured values when their editors can round-trip the supported representation. For unions, allow an explicitly declared local editor such as the number editor for A. Keep wildcard, event, resource and unknown inputs socket-only until a suitable policy is declared. Known inputs added dynamically receive the same resolution.
4. Give packs and extensions the same registration contract. Build on `LiteGraph.registerValueType` and the extension registry’s tracked disposer. Test aliases, conflicting registrations, unload/reload and opening a document with a contributing pack missing. Persist user values and explicit overrides. Resolve derived presentation from the registry.
5. Apply automatic widgets to existing inputs. Preserve the opt-in for creating arbitrary new inputs. Outputs keep their computation and may offer a read-only preview or an explicitly bound value output.

## Peer review and rollout

| Stage | Work and evidence required before advancing |
|---|---|
| Independent review | A reviewer other than the implementer traces both directions through widget, property, input and output binding. Review a native computed output, a promoted subgraph widget, and bindings restored from old documents. Record findings with node, reproduction, expected behavior, fix and retest. |
| Inventory | Enumerate every registered type per pack, including wrapped nodes, optional ports and nodes unavailable in the current host. For each input identify its type, local default, native widget, property alias, runtime reader and disconnect behavior. For outputs identify the producer. Flag writes from wires into local properties, nullish fallback and positional widget assumptions. Record an owner and disposition for each exception. |
| Pilot | Review the 25 base registrations and the math family first. Exercise scalar, union and enum cases with real connections in Firefox and Node. Confirm canvas and Details agree before and after execution. |
| Family rollout | Proceed through logic, strings, events, interface and subgraphs, then domain packs such as audio, graphics and network. Use each pack’s own fixtures and host where needed. Record independently verified coverage and outstanding exceptions per family. |
| Compatibility and release | Compare old and new workflows across load, edit, connect, save, reopen, disconnect and undo. Check slot indices, fan-out, layout, widget order, callbacks, computed outputs, local fallbacks and linked undefined, null, false, zero and empty string. Run the repository gate and browser/Node parity. Enable each reviewed family by default after resolving its compatibility findings. |

The [built-in family review](../audits/2026-11-29-node-families.md) records the release coverage, fixes and host-dependent checks. The peer review also identified two binding regressions. Explicitly exposing a legacy bound socket now preserves its index and attaches its editor. Exposing the operator combo on `math/condition` now creates a string socket that drives its operator. Both cases have save, reopen and disconnect regression coverage.
