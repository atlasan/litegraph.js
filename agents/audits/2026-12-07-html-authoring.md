# HTML authoring review

> **Date** 2026-12-07 · **Kind** audit · **Status** final · **Base** `LG/dev_node_base` @ `921b9047` with preceding node category work

Reviewed [all 12 HTML registrations](../../src/nodes/html.js) against the [contributor contracts](../plans/2026-12-06-node-authoring.md). Preserved IDs, saved property defaults, ports, widgets, modes and the selector replacement rule.

| Area | Finding and compatibility boundary |
|---|---|
| DOM Selector and DOM Selector All | Keep the single selector's false result for invalid CSS and the multiple selector's NodeList and null behavior. Missing documents yield no result. |
| Html Node and Json View | Reuse unchanged overlay children so control edits and expand state survive a graph step. Keep trusted markup for Html Node. Escape Json View text and inspect bounded own data without invoking accessors. Keep the saved checkbox expansion convention. |
| HTML Listener and HTML Remove Listener | Each node owns its registrations, and repeated adds by the same node reuse the handle. A handle still contains element, function and event. Keep current and last event data and the payload-free on_event notification. Registrations remain available while the graph is stopped, until explicitly removed or their node is removed. |
| HTML GET Value and HTML SET Value | Native checkbox and radio controls use checked state. Other inputs retain value or text semantics. Missing writes and rejected native assignments leave the control alone. |
| HTML Create El, Append Child and Remove element | Preserve trusted content and saved action behavior. Invalid creation and append operations publish a missing or failed result. Remove reports whether it detached the element. |
| HTML Css | Apply CSS names and custom properties with the native style API. JavaScript property names keep their existing behavior. |

[Regression tests](../../test/html-lifecycle.test.js) [Implementation record](../executions/2026-12-07-html-authoring.md)
