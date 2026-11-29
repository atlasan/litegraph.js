# Typed inputs as widgets

> **Date** 2026-11-29 · **Kind** plan · **Status** implemented · **Base** `LG/dev_release_0.18.1` @ `6a4448e6`

A number input such as Gain can display its socket and number editor on one row. Entering 2 sets its local value. Connecting a wire carrying 7 makes execution read 7. Disconnecting restores 2, including after saving and reopening the workflow. The node author can optionally expose Gain as a property or output.

## Value and display contract

| State | Execution reads | Editor shows |
|---|---|---|
| Input has no wire | The saved local value, including false, zero or an empty string | The registered editor for the input type |
| Input has a wire | The upstream value, including null or undefined | A read-only live value or a hidden editor, according to the display setting |
| Wire removed | The same local value as before connection | The editable local value |

A property binding is optional. When present, Details and the canvas edit the same local value. Hosts can still use standalone widgets, socket-only inputs, and action buttons. Event sockets retain their trigger behavior. An explicitly exposed value output publishes the effective value. A native computed output continues to publish the node’s result.

## Delivery sequence

1. Inventory the base nodes and record which ports their execution code reads or writes, which widgets have callbacks, and which properties declare binding restrictions. Require an explicit association where equal names have different meanings.
2. Route input-first, widget-first and property-first authoring through the same binding resolver. Use the existing slot descriptors, widget implementations and value-type registry. Repeated exposure must resolve to one input, at most one bound output, and one widget. Preserve slot order and links when loading older documents.
3. Resolve the effective value consistently for synchronous reads, execution, Details and output publication. Preserve the local fallback separately from incoming data. Exercise false, zero, empty string, null and undefined, plus inputs that already consume a wire internally.
4. Give the socket menu, node menu and Details the same **In**, **Out** and **Widget** actions. Bulk exposure must skip restricted properties and support one-step undo. Only node types opting into arbitrary custom inputs offer that creation command.
5. Verify with a number, a boolean, an enum, an existing computed output and an event input. For each applicable case, edit, connect, execute, save, reopen, disconnect and undo. Compare the canvas, Details and headless execution results. Check that callbacks fire once and changing visibility preserves the value and connections.

The implementation uses link presence to select the effective value, retains the local binding through execution and serialization, and restores it on disconnect. Regression coverage includes headless value reads and the editor’s linked widget display.

## Base pack audit

The table covers all 25 registrations in `src/nodes/base.js`, including the two wrapped functions. A native property association is explicit because port labels can also describe computed results.

| Node under `basic/` | Input, widget and execution behavior |
|---|---|
| time | Both time outputs come from the graph clock. |
| empty | No data ports or properties. |
| const | The number widget owns the local value. A wired widget forwards its value, including undefined. The native number output remains node-owned. |
| boolean | The toggle owns the local boolean. The optional action toggles it. The output reads the wired widget when connected. |
| string | The text widget and file-drop editor share the local string. The output reads the wired widget when connected. |
| object | The output publishes the instance’s object. |
| file | The URL property and text widget correspond to the native URL input. An empty or undefined wire suppresses the local URL. File contents are a computed output. |
| jsonparse | The parse button and action read the current JSON input. Empty or undefined input skips parsing. The object output retains the last successful parse. |
| data | The JSON text property drives a parsed output. The property callback updates a cache. A connected edit preserves the widget’s saved local text. |
| array | The native array input supplies the array and length when connected. The text widget supplies the local parsed array. The persistence setting controls reparsing. |
| array_length | Computes length from its array input. Missing data skips the operation. |
| set_array | The index widget binds to the index property. The array and element are separate operands. An undefined element skips mutation. |
| array[] | The index property corresponds to the native index input. A missing array or index produces undefined. |
| array_append | The array and element are operands. The output reports success. |
| table[][] | The row property corresponds to row and the column property to col. Missing coordinates produce undefined. |
| variable | A connected input writes the selected variable. Disconnecting returns the node to reading the variable. |
| length | Wrapped function computes length and returns zero for a missing value. |
| not | Wrapped function applies boolean negation to its input. |
| download | The data input supplies the payload. The action and button initiate a download. The filename is a separate property. |
| watch | Displays data from its native input. Auto display distinguishes a missing connection from connected undefined. The display property selects a presentation. |
| cast | Passes the incoming value through directly. |
| console | The message property corresponds to the native msg input. Falsy wired messages are valid. Log, warn and error are actions. |
| alert | The text widget binds to the message property. An action displays the message. |
| script | A, B and optional C are script operands. The source property configures the program. |
| CompareValues | A and B use native inputs or their local properties. Running the comparison preserves local operands. The operation widget binds to OP. |
