
This fork takes the 2011-2014 code for LiteGraph and renews it.

# Unreleased

* **[Group membership](docs/guide.md#layout-and-the-node-palette)** lets each frame follow its rectangle or keep explicit members. Preview conversions and transfers before applying. Persistent assignments win on overlap.
* **Breakpoints.** Press F9 on a node: when it runs, the graph pauses and the Trace panel shows what it was given and gave. Step, continue, walk through what ran, stop only on a condition, watch a slot. [Guide](docs/guide.md#breakpoints-pause-and-step) · [Record](agents/executions/2027-01-02-flow-debugger.md)
  * It stops after the event or step the node ran in, so order and results do not change. Events that come meanwhile wait. Breakpoints stay on this computer. Each of these is a setting under `LiteGraph.Debug`.
  * In code, without a canvas: `ExecutionDebugger`. It costs nothing until there is a breakpoint or a watch.
  * For hosts: breakpoints stop the copy a host runs; `graph.debugStep`, `LiteGraph.runHostFrame` and the canvas event `debug-paused`.
  * `ExecutionTrace` can record values: `values` and `order`. Its titles are those the canvas shows, such as “A + B”.
* Showing a node from the Trace or Problems panel puts it beside the panel and not behind it. `canvas.revealNodes(nodes, {area})`.
* **[Layout](docs/guide.md#layout-and-the-node-palette)** arranges a selection or the contents of a frame, aligns centers, distributes gaps and previews suggested groups. A new node finds free space on overlap by default. Switch this off in Options or use Find space on demand.
* **Fixed nodes stay put.** Pinned and locked nodes no longer initiate alignment, attract guides or create changes and undo steps when a move is blocked.
* **Demos** are rebuilt with today's nodes: nodes that only look something up run on request, values that an event changes show at once, and optional inputs such as min, max and factor are on the node. Nothing overlaps. *Savings plan* runs under `strict` again, as it says. `npm run examples:build` gives the same files each time. [Record](agents/executions/2027-01-02-demos-rebuilt.md)

# 0.18.3-rc.7

RC7 is [rc.6](#0183-rc6), which was prepared but never released, and everything on `LG/dev` since: values that an event changes show at once, new nodes start in the mode that suits them, widgets are easier to wire and edit, a trace records a graph that the host runs as a copy, and large graphs step and compile faster.

**Upgrading.** Saved graphs keep their types, slots, modes, timing and results. Coming from rc.5, read the [table of rc.6](#0183-rc6) too. These defaults changed since rc.6:

| Now | As before with |
|---|---|
| In a new graph, a value that an event changes shows at once | `LiteGraph.Execution.AlwaysValues` = `next-step` |
| New nodes that only read start On Request, and nodes that only react to events On Event | Set the mode on the node |
| Booleans on nodes are switches | `LiteGraph.Widget.ToggleStyle` = `classic` |
| A click outside a value editor applies and closes it | `LiteGraph.Canvas.ValueEditorClickOutside` = `stay` |
| A node you add by hand is selected | `LiteGraph.Canvas.SelectAddedNode` off |
| A constant or control added from an input takes its value | `LiteGraph.Canvas.NewNodeTakesValue` off |

* **Always mode gives the new value at once.** When an event changes a value in the middle of a step, every reader after that gets the new one, so a running total in a loop is right in any mode. [Guide](docs/guide.md#when-a-changed-value-shows) · [Record](agents/executions/2027-01-01-always-mode-and-default-modes.md)
  * Data Store, Stepper and Semaphore show their value in the action; calculations set to Always run again before an event reads them.
  * **For new graphs.** Graphs saved before keep their timing and results. Choose per graph with **Values in Always mode** in Options or `graph.setAlwaysValues()`, or for all graphs with the setting `LiteGraph.Execution.AlwaysValues`.
  * For your own nodes: `holds` with a `publishHeld()` method.
* **New nodes start in the mode that suits them.** Nodes that only read (Get Property, Object Keys, Object, the DOM selectors, Palette, the mesh makers) start On Request, and nodes that only react to events (Sequence, Call Event, Custom Event, the MIDI and file nodes) start On Event. Saved nodes keep their mode. [The rule](docs/guide.md#declaring-a-nodes-execution-needs)
* Fixed: `LiteGraph.declareNodeExecution` was ignored for a class with its own `def.execution`. It adds to it now.
* Fixed: replacing an old node type keeps its Always mode. The new type's default mode took its place.
* Fixed: in a partly compiled graph an event could run a compiled node, such as a subgraph, a second time in one step.
* **Widget inputs are quicker to wire.** [Guide](docs/guide.md#automatic-input-widgets) · [Record](agents/executions/2027-01-01-widget-input-editing.md)
  * Drop a link on a widget without a socket: it gets an input and is connected. Setting `LiteGraph.Canvas.LinkDropOnWidget` (off; on in the example editor).
  * A constant or control added from an input starts with the value the input had. Setting `LiteGraph.Canvas.NewNodeTakesValue` (on). Node types declare it with `static outputProperties`.
  * Fixed: a connected widget showed "undefined" until its source ran. It shows the value of a constant at once, and otherwise only its name.
* **Booleans are switches** on nodes, in Details and in the popup, where one click applies it. Setting `LiteGraph.Widget.ToggleStyle` (`switch`; `classic` is as before). Fixed: **OK** in the boolean popup saved the text "on" instead of true or false.
* **A node you add by hand is selected.** Setting `LiteGraph.Canvas.SelectAddedNode` (on). Nodes added by code are not.
* **One value editor everywhere.** Every popup that edits a value has the same look, and a click outside applies and closes it (`LiteGraph.Canvas.ValueEditorClickOutside`); before, it stayed open. It also follows `LiteGraph.dialog_close_on_mouse_leave` now, as other dialogs do. Text fields no longer explain the Enter keys; the **Apply** button's tooltip names the shortcut.
* **A loop that reads an old value is reported.** A running sum kept in a Data Store gave a wrong total without a word: in Always mode the store shows its new value only in the next step, in graphs saved before this version. [Guide](docs/guide.md#a-value-kept-from-round-to-round) · [Record](agents/executions/2026-12-31-loop-held-values.md)
  * `graph.checkExecution()` and the Problems panel report it (`stale-in-loop`) for Data Store, Stepper and Semaphore, with a fix that sets the node to On Request in one undo step. Results of existing graphs do not change.
  * Your own node types can declare it: `execution: { holds: true }`.
  * Fixed: a running sum through an On Request node gave the right total but was reported as a cycle in every round.
* **Fixed: compiling a long row of On Request nodes could freeze or fail.** With a node that cannot be compiled at its end, a row of 1000 took 34 seconds and now takes 0.05; a row of 10,000 overflowed the call stack. Which nodes compile, and their results, are the same. [Record](agents/executions/2026-12-31-compile-long-rows.md)
* **More Math nodes compile:** Add, Multiply, Sine, Round, Equal and the other nodes with one operation (30 types). A step of a graph made of them takes about a quarter of the time in the compiled stepper, which left them to the engine before. [Record](agents/executions/2026-12-31-plain-code-comparison.md)
* **Performance suite:** `bun run bench -- --filter jobs` runs five jobs as plain code and as graphs, and shows how many times the plain code's time a graph takes. [Guide](tools/bench/README.md#jobs-against-plain-code)
* **Faster: rows of bypassed nodes, and On Request nodes beside nodes that cannot compile.** Values are the same. [Record](agents/executions/2027-01-01-bypassed-rows-and-engine-readers.md)
  * A step pulled a whole row of bypassed nodes again at each of them. It now looks only at where the row's data comes from: a row of 1000 steps about 70 to 100 times faster, and the time grows with the length, not with its square.
  * In the compiled stepper, a node without a compiled form kept every On Request node behind it on the engine. They compile now: such rows step 3 to 10 times faster. The runner's compiled option gains the same.
* **Two settings for large graphs, both off.** [Guide](docs/guide.md#running-only-what-is-needed) · [Record](agents/executions/2027-01-01-skip-unchanged-and-pure-on-request.md)
  * `LiteGraph.Execution.SkipUnchanged`: a step does not look at On Request nodes that nothing before them changed. Code that writes `node.properties` or `node.mode` directly then has to call `LiteGraph.ExecutionEngine.touch(node)`.
  * `ExecutionEngine.runPureOnRequest(graph)`: pure nodes run only when something reads them, and the document keeps its modes.
  * In the runner: `RUNNER_SKIP_UNCHANGED=1` and `RUNNER_ON_REQUEST=1`.
* **`bun run bench:bytes` is steady.** Each case runs in a process of its own, and the same code gives the same bytes. [Guide](tools/bench/README.md#reading-the-results)
* **Performance suite: growing graphs.** `bun run bench -- --filter growth` runs the same work on 100 to 10,000 nodes and shows how its time grows, as a table and as charts. [Guide](tools/bench/README.md#growing-graphs)
* **Trace a graph that the host runs as a copy.** [Guide](docs/guide.md#tracing-a-run) · [Record](agents/executions/2026-12-31-trace-running-copy.md)
  * In an engine such as nunuStudio, Play runs a copy of the document, so the Trace panel stayed empty. The host sets `graph.isRunningCopy = (other) => boolean`, and `ExecutionTrace` records the copy too, under the same paths.
  * Setting `LiteGraph.Trace.RunningCopies` (on), in code the option `copies`. Without the hook nothing changes.

# 0.18.3-rc.6

RC6 is everything on `LG/dev` since rc.5: a faster engine, editor and runner; panels to edit many nodes, find problems and trace runs; events by name and pause; 29 everyday nodes; ComfyUI, FBP and glTF graphs beside the other editors; and a separate runner for Node-RED flows.

**Upgrading.** Saved graphs keep their types, slots and results. These defaults changed, and each has a setting that brings the old one back:

| Now | As before with |
|---|---|
| Alt + drag clones a node | `LiteGraph.Canvas.AltDragClone` off |
| Sockets have the colour of their type | `LiteGraph.Canvas.SlotTypeColors` off |
| Live mode shows nodes with controls | `LiteGraph.Canvas.LiveShow` = `displays` |
| Search puts basic nodes first | `LiteGraph.Search.CommonFirst` off |
| The example runner keeps a spare worker (about 57 MB) | `RUNNER_SPARE_WORKERS=0` |

For code around the library: entries in `graph.history` share their parts, so copy one before changing it, and the example runner refuses nodes of other editors by name.

* **Faster engine, editing and drawing.** Saved graphs, results and hooks are unchanged. In Node.js a step costs about 1.4 times less, an event delivery 1.9 times, loading a graph 1.9 times and undo 4.3 times; adding or removing a node no longer sorts the whole graph. In Firefox a redraw is 1.1 to 1.3 times faster and a pointer move 2.8 times. [Record](agents/executions/2026-12-30-performance-follow-up.md) · [What is next](agents/plans/2026-12-30-performance-next.md)
  * **Fixed: a saved graph of more than 1000 nodes lost the rest when it was loaded**, and saving it made that permanent. Loading now ignores `LiteGraph.MAX_NUMBER_OF_NODES`, which still limits nodes added by code.
  * **Undo** keeps one copy of what did not change: at 1000 nodes an entry takes 10 kB instead of 901, and an undo and redo with 40 entries behind them 49 ms instead of 642. Recording an edit takes about 15% longer. Entries in `graph.history` read as before, but they share their parts: copy one before changing it. Undo keeps the `graph.history` object; it used to replace it.
  * Fixed: a value a node changed in place could change the undo entries before it too.
  * Fixed: reading data through thousands of nodes in a row overflowed the call stack.
  * Links that are off screen cost less to skip: with 5000 nodes the library's share of a frame goes from 3.1 to 1.8 ms.
  * Fixed: reading data through paths that split and rejoin took twice as long with every layer.
  * Fixed: `LiteGraph.getTime()` returned nothing where there is no `performance`.
  * `graph._nodes_in_order` and `node.order` are computed when they are read. Code that replaces `updateExecutionOrder` or `computeExecutionOrder` is still called on every change.
* **Step rates.** `graph.start(0, { rate: 60 })` steps a graph at a steady rate, and `graph.setStepRate()` changes it. Presets 240, 180, 120, 90, 72, 60 and 30, `"max"`, or `"auto"`, which takes the lowest preset at which no Timer or Delay loses a tick. Without a rate nothing changes. [Guide](docs/guide.md#step-rate) · [Record](agents/executions/2026-12-31-step-rates-and-compile-scope.md)
* **Compile a pack, a type or a whole graph:** `createCompiledStepper(graph, { include, exclude })`. [Guide](docs/guide.md#compiled-graphs)
* **Runner:**
  * **A spare worker is ready by default:** a workflow opens in about 40 ms instead of 300, for about 57 MB more memory on Node.js. `RUNNER_SPARE_WORKERS=0` turns it off.
  * `RUNNER_STEP_RATE` sets the steps per second, and the page has a selector for the open graph. The default, `max`, is as before; 60 more than halves the CPU of a busy or idle graph.
  * `RUNNER_COMPILED=1` runs what only computes as compiled code, with the same values: about half the CPU per step for 1000 numeric nodes on Node.js and a quarter on Bun. It also takes `graph` or a list of types and packs. Compiled nodes do not report their status. Default off.
  * `bun run build:runner` makes one executable of the runner with Bun (experimental). [Kinds](docs/development.md#runner-executable)
* **Performance suite.** `bun run bench` measures the engine, model, canvas and runner in Node.js, Bun, compiled binaries and Firefox, and compares with any commit. `bun run bench:report` writes the last result and the trend as a page. The local CI has `--perf`, which checks allocations, and `--bench`, which times against the last release. [Guide](tools/bench/README.md)
* **Security:** `ws` 8.23.4 for the example runner and the optional network nodes. It fixes four ways a remote peer could exhaust or crash the process. The core has no dependencies. [Record](agents/executions/2026-12-31-ws-security-update.md)

* **Edit many nodes, keep values, find problems, trace runs.** [Guide](docs/guide.md#panels) · [Record](agents/executions/2026-12-30-tool-panels-and-trace.md) · Demo: *Edit many, find problems, trace a run*
  * **Selection Inspector** (Alt+I): one panel for several selected nodes, groups and reroutes. It marks values that differ and changes all of them in one undo step.
  * **Node Presets:** save a node's values under a name and apply them to other nodes of its type. A node type can bring its own (`static presets`).
  * **Settings Profiles:** save your settings under a name, switch between sets, and share them as files. Switching keeps what you had changed.
  * **Problems Panel** (Alt+P): the document's errors, warnings and notes, with a way to each node and the fixes on offer.
  * **Execution Trace** (Alt+T): which nodes ran, how often, how long and in what order. In code, also without a canvas: `new ExecutionTrace(graph)`.
  * Each one is a bundled extension you can switch off. `closePanels()` closes these panels too; the missing-nodes report is one of them now.
  * **Fixed:** in the editor, a problem with a node's data that came before the first look at `graph.diagnostics` was missing from it, and `graph.callEvent` could miss its receivers.

* **Run Node-RED flows.** [README](apps/node-red-runner/README.md) · [Record](agents/executions/2026-12-30-node-red-runner.md)
  * New app `apps/node-red-runner/`: a command that runs a Node-RED flow, or the Node-RED nodes of a LiteGraph file, with the Node-RED you have installed.
  * Run it with Node. On Bun, Node-RED loses context without a message, so the runner refuses to start there (`--allow-bun` lifts it).
  * Node types run only when `--allow` names them.

* **glTF behaviour graphs (KHR_interactivity).** [Guide](docs/guide.md#graphs-of-other-node-editors) · [Record](agents/executions/2026-12-30-khr-interactivity-format.md)
  * New format `khr-interactivity` in the optional interop module: open, edit and save the behaviour graph of a `.gltf` file. An unchanged file is written back equal. The nodes do not run.
  * Every operation of the specification can be created in `apps/compat/`, or in code with `khrInteractivityPalette()`.
  * Writing keeps the rules of the format: it sorts the nodes, gives every input a value or a type, makes new variables and events, and reports wires that glTF does not allow and inputs it had to repair.

* **Node-RED flows without positions keep their wires.** Nodes that a script wrote without `x` and `y` were read as configuration nodes, and saving the flow lost their wires. They are arranged in columns now.

* **Large graphs paste fast.** Inserting nodes computes the execution order once instead of after every wire: 2,134 nodes with 2,740 wires took 21 s and now take 0.4 s. `graph.updateExecutionOrder()` inside a callback of an insert waits until its end.
  * Fixed: nodes pasted without wires into a graph that already had nodes did not run until its next change.
  * Fixed: a graph of another editor with more nodes than `LiteGraph.MAX_NUMBER_OF_NODES` was pasted in part. It is now refused, and the message names the setting.

* **For hosts: references to scene objects, and packs that leave nothing behind.** [Guide](docs/guide.md#hosting-a-graph-in-an-engine) · [Record](agents/executions/2026-12-30-host-stage2.md)
  * A property can declare what it points at in the host (`reference: "<kind>"`, `LiteGraph.registerReferenceKind`). `graph.checkReferences()` and `graph.diagnostics` report the broken ones, `node.getReference(name)` looks one up, and `graph.remapReferences(kind, map)` renames them in one undo step.
  * `insertFragment` and `insertDefinition` take `references` to rename while inserting. New events `fragment-inserting` (can change or cancel a paste) and `fragment-inserted`.
  * The `setup(ctx)` of a pack registers phases, capabilities, value types, panel editors, search providers, link styles and more through `ctx`; unregistering the pack removes them.

* **FBP graphs (NoFlo) among the other editors.** [Guide](docs/guide.md#graphs-of-other-node-editors) · [Record](agents/executions/2026-12-30-fbp-format.md)
  * New format `fbp` in the optional interop module: paste, open, edit, copy and save graph JSON. An unchanged file is written back equal.
  * Initial packets are properties. Renaming or copying a process updates the wires, groups and exported ports that name it.

* **Events by name, lifecycle events and pause.** [Guide](docs/guide.md#events-by-name) · [Record](agents/executions/2026-12-30-lifecycle-and-named-events.md)
  * New nodes: Custom Event, Call Event, Event Dispatcher and Bind Event call and bind events by name, also from inside a subgraph. On Tick, On Stop, On Pause and On Resume join On Start.
  * New: `graph.callEvent(name, values)`, `graph.pause()`, `graph.resume()`, `graph.paused`, the events `graph-paused` and `graph-resumed`, and the node hook `onBeforeStop`. The status chip in the editor has Pause and Resume.
  * Audio nodes had `onPause` and `onUnpause`, and nothing called them; pausing the graph now pauses them.
  * New demo: *Goal: events by name and a dispatcher*.

* **Operator nodes from one table, open to packs.** [Guide](docs/node-packs.md#one-node-many-operators) · [Record](agents/executions/2026-12-30-operator-nodes.md)
  * New `LiteGraph.OperatorFamily` and `LiteGraph.OperatorNode`: a pack lists its operators once and gets the property, its list on the node, the title and search words. `family.extend(...)` builds on a built-in node under a type of your own.
  * Operation, Condition, Compare * and Vector Operation use them. Saved graphs, operators and results are unchanged. Their settings now have tooltips, and a new Operation node is wide enough for its title.
  * Fixed: Condition and Compare * described A and B as numbers only; they take any value.
  * Condition, Compare * and Vector Operation report an unknown operator once, when it is set or loaded.
  * Search reads the operators of a node class from its base class too.

* **The example runner refuses nodes of other editors by name.** [Decision](agents/memories/decisions/0017-library-and-separate-implementations.md)
  * A workflow with Node-RED, ComfyUI or other foreign nodes, also inside a subgraph, is refused with a list such as *node-red: function (node 2)*. Before, the message was only "Unknown node type". No setting allows them: each foreign system gets a runner of its own.
  * The C# port moved from `csharp/` to `apps/csharp/`. It is unmaintained and not part of the package.

* **ComfyUI workflows beside the other editors.** [Guide](docs/guide.md#create-nodes-of-another-editor) · [Record](agents/executions/2026-12-28-comfyui-format.md)
  * New format `comfyui` in the optional interop module: paste, open, edit, copy and save workflows of versions 0.4 and 1. An unchanged workflow is written back equal.
  * Build workflows in `apps/compat/` from the node list of your own ComfyUI (`/object_info`), loaded as a file or fetched with `lg palette comfyui <address>`. Choices are menus; a missing model or wire is marked.
  * Node lists loaded from files are kept in the browser (`InteropWorkbench` option `lists`).
  * Foreign nodes that are off or bypassed look so (`LiteGraph.Interop.HostLook`).
  * With `LiteGraph.Interop.PasteDetection` on, Ctrl+V now recognises a ComfyUI workflow. Dropped workflow files open as before.

* **Other editors' graphs: reuse nodes, more node lists, safer copies.** [Guide](docs/guide.md#create-nodes-of-another-editor) · [Record](agents/executions/2026-12-28-compatibility-editor-reuse.md)
  * **Keep in the node list:** any selected nodes of any format become an entry you can place again. In code: `Interop.keep`.
  * **Seven more Node-RED lists** in `apps/compat/`, turned on as needed: Dashboard, Home Assistant, InfluxDB, Cron plus, Moment, Email, Random. The report offers the list a pasted flow needs.
  * **Look:** these nodes have a strip in the other editor's colour and a mark when a needed setting is missing (`LiteGraph.Interop.HostLook`, on).
  * **Copy:** `LiteGraph.Interop.CopyAsHost` (off; on in `apps/compat/`) makes Ctrl+C give the other editor's own text. `copyInteropText` does it from a button.
  * **Safer writing:** `Interop.write(…, {verify: true})` reads its text again and reports what did not come back; a credential typed in here is named before it leaves. In a complete Node-RED file, nodes join the tab of the nodes they are wired to.
  * The page keeps the graph, kept nodes and chosen lists in the browser, and has **New** (undoable).
  * Changed: nodes whose editor stores no size are at least 110 wide. A field that only looks like a credential, such as Email's `token` setting with its default, is no longer emptied.

* **Search puts basic nodes first.** [Guide](docs/guide.md) · [Record](agents/executions/2026-12-26-search-basic-nodes.md)
  * *num* lists Number and Const Number before Length, and *text*, *list*, *set* and *get* lead with Const String, Const Array and Variable. An exact title stays first; favourites and nodes you use often can still win.
  * Setting `LiteGraph.Search.CommonFirst` (on). The weight is `common` in `nodeSearch.configure({weights})`; the `strict` preset sets it to 0.
  * A node type declares it with `static def = { common: 1 }` (a primitive) or `0.25` (an everyday node), or `LiteGraph.declareNodeSearch(types, { common })`.
  * *greater*, *less*, *gt*, *lt*, *gte*, *lte* and *neq* list the comparison of that name first. *greater* and *less* listed Compare first.

* **Build Node-RED flows here.** [Guide](docs/guide.md#create-nodes-of-another-editor) · [Record](agents/executions/2026-12-25-compatibility-editor.md)
  * New page `apps/compat/`: pick Node-RED nodes from their own list, set and wire them, and save a file that Node-RED runs. The nodes do not run in LiteGraph.
  * `InteropWorkbench` in the optional interop module puts the same toolbar, node list and inspector into your own page.
  * `Interop.addPalette`, `paletteTypes`, `paletteType`, `onChange` and `create`; `Interop.write(graph, {format, complete: true})` writes a whole file instead of nodes to paste.
  * `lg palette node-red <folder or address>` makes the node list of any pack. `--hide <type>` keeps a node out of view.
  * A pasted Node-RED flow gets the right inputs for node types on a loaded list, instead of guessed ones. An edited `outputs`, `name` or the rules of a Switch change the node at once.

* **Editor feedback from nunuStudio, 24 December.** [Record](agents/executions/2026-12-24-editor-feedback-2.md)
  * Fixed: **Properties → varname** on a Variable threw `choices.map is not a function`, and the editor did not open. Choices of a property or prompt now take every shape LiteGraph allows: an array, an enum object (key shown, value stored), a function that returns one of those, or a built-in list name. `PanelBuilder.normalizeChoices` gives them as `{value, label}` and never throws. An enum whose `values` is a function opens a select too, and an enum object now preselects the stored value.
  * **Alt + drag clones a node** and drags the copy, as in classic LiteGraph and ComfyUI; Shift as well keeps the copy's input links. Settings `LiteGraph.Canvas.AltDragClone` and `LiteGraph.Canvas.AltDragCloneKeepInputs`, both on. Before, it needed `LiteGraph.alt_drag_do_clone_nodes = true`, which only the demo editor set. The legacy flags now default to `null` (follow the settings); `true` or `false` still override them.
  * Fixed: Alt + drag took two undo steps, and one more for each input link kept with Shift. The copy, its links and the drag are now one step.
  * **Slots are coloured by type** (`LiteGraph.Canvas.SlotTypeColors`, on): the colour of the type's links, for the declared type or, on a slot of any type such as a Variable set to *any* or a Watch, the type of its link, else of its value. Unconnected slots are darker. A slot's `color_on` / `color_off` and `default_connection_color_byType` still win. Off gives the classic grey and green.
  * **Socket hover card:** the slot name is larger. Before a value exists the card shows only the name, without "no value yet"; the plain tooltip drops that line too.
  * Removed a leftover `console.warn` from the node Properties menu.

* **Editor feedback, 24 December.** [Record](agents/executions/2026-12-24-editor-feedback.md) · [What is next](agents/plans/2026-12-24-everyday-nodes-and-live-mode.md)
  * **Exposed properties can be taken back.** The Input, Output and Widget buttons in Details and in the node menu now remove what they added; **Expose all** removes everything once all is exposed. The property keeps its value. Slots and widgets of the node type itself stay. In code: `node.unexposeSlotValue`, `node.removePropertyWidget`.
  * **Search:** in the orders A–Z, Category, Recently inserted and Most inserted, a node named what you typed comes first, then names that contain it (`LiteGraph.Search.StrongFirst`). *button* in Category order listed JSON Parse and Gamepad before Button.
  * **Smallest size when resizing** (`LiteGraph.Node.ResizeLimit`: any size, keep sockets visible, keep all content visible), also per node in **Appearance → Smallest size** and Details.
  * Details stays open and empty when its node is removed, and shows the next node you select (`LiteGraph.Panel.NodeRemoved`: `close` closes it, as before).
  * The unsaved draft bar goes away after 3 edits (`LiteGraph.Editor.DraftBarEdits`). The draft is kept, and **Restore earlier draft…** in the canvas menu brings the bar back. Before, new edits overwrote it in storage after 2 seconds.
  * Combo, Color and Inner Slider show in Live mode.
  * Fixed: widgets of nodes drawn whole in Live mode (`flags.live`, `static live`) were nearly transparent.
  * **Variables are easy to switch, rename and find.** The title of a Variable is its name: renaming the node switches it, with the names in use as suggestions. The node menu has **Variable** with those names and **Rename everywhere**, which reaches subgraphs in one undo step. Search offers *Get score* and *Set score* for each variable of the document (`LiteGraph.Search.Variables`).
    * New `type` (any, number, string…), shared by every node of the variable; it sets which wires fit.
    * New container *graph and its parents*: a subgraph uses the variable of the graph around it. `LiteGraph.Node.VariableScope` picks the container of new nodes; the default stays *all graphs*.
  * **Live mode shows controls.** Nodes with something to operate, such as Const Number, Const Boolean, Const String and Counter, are drawn whole and work. An open document can show more nodes in Live mode than before: `LiteGraph.Canvas.LiveShow` set to `displays` gives the former rule, `marked` shows only nodes marked by hand. **Show in Live mode** on a node always wins.
  * **Collapsed nodes** show the title, the value, both, or an editor: for all nodes with `LiteGraph.Node.CollapsedShow`, per node in **Appearance → When collapsed, show** and Details. An editor on a collapsed node that you renamed shows that name.
  * **29 everyday nodes.** Lists: Unique Items, Flatten List, Number Range, Sum, Average, Smallest and Largest in List, Shuffle List, Pick Random. Text: Match Pattern, Replace Pattern, Repeat, Pad, Title Case, Base64 and URL encode and decode. Math: Logarithm, Exponential, Arctangent, Math Constant. Values: Now, Format Date, Date Difference, Unique Id. Events: On Start, Sample and Hold. Canvas: Note.
    * The runner refuses the two pattern nodes unless started with `RUNNER_ALLOW_TYPES=@patterns`: a pattern can block it for a long time.
  * Fixed: the arrow keys stopped on separators in menus.
  * Fixed: a node's card stayed on the canvas after the node was removed.
  * Fixed: Number, Knob, Button, Toggle, Horizontal Slider and Progress drew over the widgets added for their properties.

* **Sockets are clicked where they are drawn.** A press took a 30 × 20 box around every socket, far more than its drawing; on a small node such as Sequence the boxes met in the middle and one press could hit an input and an output. Presses, right clicks, middle clicks and hover now use the drawn shape plus 2 units.
  * `LiteGraph.Canvas.SlotHitMargin` sets that margin (0: exactly the drawing), `LiteGraph.Canvas.SlotHitMarginTouch` (6) the one for a finger. The areas where a dragged link can be dropped are unchanged.
  * Fixed: a socket drawn over the resize corner started a resize. The nearest socket wins where areas overlap.
  * `node.getSlotInPosition(x, y, margin)` takes a margin, and `node.getSlotDrawBounds(isInput, slot)` gives the box a slot is drawn in.

# 0.18.3-rc.5

RC5 is `LG/dev` @ `e8f21597`: the reviewed node baseline with node profiles, compiled graphs, the headless entry, import and export for other node editors, host runtime contract stage 1, the diagnostics store, and text, number and settings editors. Some types moved to other packs: read the **Upgrade notes** in the node baseline sections before updating a host that picks packs by id. The [RC5 record](agents/executions/2026-12-23-release-rc5.md) has the release checks.

* **Text and number editors.** One editor serves the canvas and Details: long text, single-line and single-word fields, length limits, and numbers with arithmetic previews and step controls. New Text nodes wrap and clip, with a choice of collapsed preview; saved ones keep whole lines. [Guide](docs/guide.md#editing-text-and-numbers) · [Record](agents/executions/2026-12-23-text-editors.md)
* **Faster graph steps.** Under the `legacy` execution model a node run costs about a quarter of what it did, and under the default model about 20% less (numeric graph, Bun). [Record](agents/executions/2026-12-23-native-compilation.md)
  * Call ids (`options.action_call`) made outside a call scope are now a counter (`12_exec_4f`), not a random UUID. They keep the `<node id>_<kind>_` prefix, are unique within the process and are never saved. They no longer draw from `Math.random` or `LiteGraph.setIdSource`.
* **Compiled graphs.** The new entry `@litegraph/litegraph/compile` runs a graph that only computes as pre-resolved closures, with exactly the engine's values. `createCompiledStepper(graph)` compiles what it can, leaves the rest to the engine and follows edits; `compileGraph(graph)` gives the plan or every blocking node with its reason. Node types declare their form in `static def.compile`. Opt-in; the other entries carry none of it. [Guide](docs/guide.md#compiled-graphs) · [decision 0016](agents/memories/decisions/0016-compiled-execution.md)
  * **Mixed graphs.** In a graph with events or other nodes that cannot be compiled, the engine runs those and the numeric parts between them run compiled, 3 to 7 times faster in the measured graphs. `stepper.mode` is `compiled`, `mixed` or `engine`; `{mixed: false}` turns it off. [Record](agents/executions/2026-12-23-mixed-graphs.md)
* **Fixed: a node activated after a bypass stayed bypassed** until one of its inputs or properties changed, for nodes declared pure under the default execution model.
* **Runner as an executable.** Compiled with Bun, the runner keeps its workflows in `LG_HOME`, or beside the executable, and reads no `.env`. From source nothing changes.
* **Compatibility of the built-in nodes** (node baseline, phase 8). [What is kept and what is not verified](docs/compatibility.md#built-in-nodes) · [Record](agents/executions/2026-12-23-node-baseline-compatibility.md)
  * **Upgrade notes.**
    * Loading this version where an older LiteGraph is already loaded now stops with an error that names it. Two versions cannot share a page or process: they share one global `LiteGraph`.
  * Registering node types is several times faster in Node.js. The library loads in about half the time, and faster than 0.18.3-rc.4 with fewer types.
  * Fixed: a graph did not load when a node with an inner graph, such as Shader Graph, was of a missing type or a pack that is off. It loads as a placeholder and keeps that graph.
  * Fixed: a graph with Crop Image or Fade Images did not load in Node.js.
  * Fixed: a profile change that brings nodes back reported success when a listener had cancelled the reload. It now throws and keeps the old profile, as the other direction did.
  * Fixed: a saved JSON Editor node lost its size on load.
  * The default code of a new Audio Script node (`audio/script`) is the same in minified bundles and on Bun.
  * `check:execution-parity` also compares the results of 140 node types in Firefox and Node.js.

* **Finding and learning nodes** (node baseline, phase 7). Saved graphs are unchanged. [Tutorial](docs/node-packs.md) · [Record](agents/executions/2026-12-23-node-baseline-discovery.md)
  * **Upgrade notes.**
    * A new Const Number goes below 0. Its `min` was 0; saved nodes keep the value they were saved with. A saved node without `min`, from before that setting, also goes below 0 now.
    * The search box and Add Node no longer list types this host cannot run, as the palette already did. `is:unsupported` finds them and the setting `LiteGraph.Search.ShowUnsupported` lists them. `LiteGraph.nodeSearch.search()` called from code is unchanged.
    * Add Node shows the listed name of a type, such as Volume instead of Gain. The wire suggestions show names instead of type ids. Each has the description as its tooltip.
    * A socket's hover card also says what the slot is for. `LiteGraph.Node.TooltipSlotHelp` turns that off.
  * **Const Number:** `unsigned` keeps the value at 0 or above. Search also offers Integer, Unsigned Number and Unsigned Integer.
  * **Tutorial:** [Build a node pack](docs/node-packs.md) writes one pack both ways, with an example graph, a page to try it (`/apps/node-pack/`) and tests.
  * `LiteGraph.nodeSearch.offering({graph, canvas, query})` is the rule all four surfaces share, for menus of your own.
  * Details shows the description of every property a node type describes, also for nodes written as a class.
  * The generated node reference has a section per node, with its inputs, outputs, settings and examples.
  * Fixed: a search preset set its properties without the node's own checks, so a control could keep the old limits. A wire suggestion with preset inputs added them as outputs.

* **Every other built-in node reviewed** (node baseline, phase 6). Type ids, slots, defaults and saved graphs are unchanged. [Guide](docs/guide.md#packs-and-missing-nodes) · [Record](agents/executions/2026-12-23-node-baseline-remaining.md)
  * **Upgrade notes.**
    * Some types moved to other packs. A host that chooses packs by id should add `litegraph/browser` (File, Download, Alert), `litegraph/scripting` (Script, Evaluate, Method Widget, Event Function), `litegraph/math-tools`, `litegraph/object-tools` and `litegraph/color`. The six vector helpers moved from `litegraph/math` to `litegraph/math3d`.
    * The `standard` profile still runs every pack, but its menus and search no longer offer the browser and scripting types. The `essential` profile does not run them. List the packs in the profile's `visible` or `enabled` to change that.
    * `graph.checkCapabilities()` now also reports File, Download, Alert and Gamepad where the host lacks what they need.
    * Scale/Offset and Warp now follow their saved `precision`, which they ignored. A graph that saved another value than the default gets that number format.
  * Every bundled type has a full definition: description, use, typed slots and described properties.
  * Fixed: Operation, Shader, Mix, Edges, LUT, Encode, Channels, Gradient, Depth Range, Kuwahara and xDoG textures failed at their first draw in the bundles.
  * Fixed: Average Colour gave nothing unless a host called `onPreRenderExecute`. It now measures on each step; hosts that call it are served as before. Its fast mode also sampled only the first and last rows of the texture.
  * Fixed: Texture Shader Graph with high precision and no alpha, and Canvas 2D textures with high precision on WebGL 2, gave a WebGL error.
  * Fixed: the geometry nodes that register once WebGL is ready belong to `litegraph/geometry`; before, they had no pack.
  * Fixed: a device sensor no longer starts when its permission arrives after the node was removed.
  * Search finds a node by its canvas title too, when the listed name differs: Volume is also found as Gain.
  * `LiteGraph.packs.open(id)` reopens a registered pack for types that register later.
  * `bun run check:shaders` also draws every texture and effect node, in WebGL 1 and 2.
* **Essential nodes** (node baseline, phase 5). 73 new types; graphs saved before keep their slots, layout and results. [Guide](docs/guide.md#essential-nodes-at-a-glance)
  * **Upgrade notes.**
    * The new ids are built in, for example `math/add`, `math/equal` and `string/trim`. A pack that registers its own type under one of them still replaces it. When that pack is absent, a document that used it now gets the built-in node, whose ports may differ, instead of a missing-node report.
    * Some canvas titles are clearer, and saved nodes without their own title show the new one: Random (was Rand), Select (Gate), Route (`math/branch`, was Branch), Branch Event (`events/branch`), If (`logic/IF`). Search still finds the old names.
    * The search entries MAX, MIN, SIN, COS, TAN and the comparison operators now add the dedicated type instead of a preset of Operation, Trigonometry or Condition. The wire menus do the same.
  * New: dedicated arithmetic, comparisons and rounding; Null, Type Of, Is Defined, Is Null, Is Valid, Coalesce, Fallback, To Boolean, JSON Stringify and Assert; text nodes such as Trim, Replace, Join and Format; Xor, All and Any; Make Object, Get Path and other object nodes; On Change, edges, Toggle State, Previous Value, Debounce and Throttle.
  * New pack `litegraph/lists`: Make List, Sort, Filter by Field and ten more. They return new lists.
  * Every Essential type has a full definition: description, use, example, typed slots and described properties.
  * New Lerp, Range, Random, Scale, To Fixed, Split, Array[i] and Table nodes show their settings on the node. Saved ones keep their layout.
  * The Scripting and Web pack flavours include the lists pack.
  * A class made by `defineNodeType` inherits from `LGraphNode` instead of getting a copy of its methods, which makes registration faster.
  * Three demos that use only Essential packs.
* **Invalid data, Multiply and reviewed nodes** (node baseline, phase 4). Saved graphs keep their results. [Guide](docs/guide.md#invalid-data) · [Decision](agents/memories/decisions/0015-invalid-data-policy.md)
  * **Upgrade notes.**
    * A new JSON Parse node clears its object when the text is not JSON, and when there is no text. Nodes in graphs saved before keep the last object (`on_invalid: "keep"`) until you choose **Upgrade** in the node menu or call `graph.upgradeNodes()`. Code that creates `basic/jsonparse` and relies on the last object should set `on_invalid` to `"keep"`.
    * `math/multiply` is now a built-in type. A pack that registers its own under that id still replaces it, and a document that needs such a pack no longer reports the type as missing.
    * In the wire menu of a number output, `A*B` adds Multiply instead of Operation.
  * An invalid-data policy, `recover` (default), `fallback` or `stop`, chosen by the node, the graph (`config.on_invalid_data`), the host (`policy.invalidData`) or the setting `LiteGraph.Execution.InvalidData`. Nodes use `getValidInput()` and `reportInvalidData()`. The root graph emits `invalid-data` and `invalid-data-cleared`, and `graph.diagnostics` lists the open problems. Multiply and JSON Parse follow it.
  * `math/multiply`: two numbers, found by name, product, times, `*` and `×`. An operator given as a search alias now ranks above an operator in a title or a list of choices.
  * Clamp has inputs and controls for `min` and `max`, over the same saved properties. JSON Parse gains `fallback` and the optional outputs `failed`, `valid` and `error`.
  * `static upgrades` on a node class, with `graph.getNodeUpgrades()` and `graph.upgradeNodes()`, offers changed behavior to saved nodes.
  * A node built by `defineNodeType` keeps its saved value while a wire drives the input.
  * Registration fills the classic `desc` and `usage` statics from `static def` when a class has none.
* **Node profiles and host policy** (node baseline, phase 3). Off until a host attaches one; existing hosts and graphs are unchanged. [Guide](docs/guide.md#node-profiles-and-host-policy)
  * `LiteGraph.profiles.attach(graph, {profile, policy})` decides which packs a graph or a canvas uses and offers. Built-in profiles: `standard`, `essential`, `all`, `empty`. A type that is off loads as an inactive placeholder that keeps its values and links, and comes back when its pack is enabled.
  * A host policy is final. It limits packs, locks packs or the whole profile, and denies actions (`create`, `delete`, `connect`, `edit`, `run`, …) in the graph and node methods, so menus, keys, paste, drop and search all follow it. `edit: false` makes a graph read-only.
  * `LiteGraph.profiles.canPerform(action, {graph, canvas, type})` returns the decision with a reason for the user. The root graph emits `action-denied`.
  * Pack manifests gain `tier` (essential, extended, specialist, development) and `requires.packs`. `getMissingNodes()` entries gain `blocked` when a type is registered but off.
  * `configure` no longer copies `status`, `_subgraph_node`, `_configuring`, `_configureReason`, `_clearing`, `_removingNodes` and `_transaction` from a document onto the graph.
* **Node baseline, phases 1 and 2.** Additive; existing nodes and packs are unchanged. [Plan](agents/plans/2026-12-22-node-baseline.md) · [Guide](docs/guide.md#two-ways-to-write-a-node)
  * `LiteGraph.defineNodeType(type, def, methods)` registers a node from its definition: declared slots, properties and bound controls are built for you. Classes registered with `registerNodeType` publish the same definition.
  * `LiteGraph.checkNodeDefinition(type)` lists where a node differs from its published definition, for the tests of a node pack.
  * Definitions gain `properties`, `family`, `examples` and `dynamic`.
  * `tools/node-inventory.mjs` accounts for every registered type, and checks that the 275 types from before this work keep their slots, defaults and results.
* **Graphs of other node editors.** The optional module `@litegraph/litegraph/interop` (`build/litegraph.interop.js`, `.mini.js`; in no other bundle, registers nothing on load) reads text copied from other editors. [Plan](agents/plans/2026-12-23-multi-format-interop.md) · [Guide](docs/guide.md#graphs-of-other-node-editors)
  * Node-RED flows are read, edited and written back; unchanged flows come back equal. Unreal Engine graphs are shown with titles, pins, default values, wires, reroutes and comments.
  * Langflow and Flowise flows, and `{nodes, edges}` of any React Flow app, are read, edited and written back; unchanged flows come back equal. `reactFlowFormat(profile)` makes a format for another tool built on React Flow.
  * Rete v1 and Drawflow graphs are read, edited and written back; unchanged files come back equal. Drawflow modules are groups, and bends in its wires are reroutes. A format can now read and write bends (`points` of an edge).
  * BaklavaJS (versions 1 and 2), JSON Canvas (Obsidian's `.canvas`) and n8n graphs are read, edited and written back; unchanged files come back equal. Renaming or copying an n8n node also updates the wires and expressions that name it. A format's node can now carry a `color`, a `size` that is written back, and a text shown on it (`body`).
  * `tools/convert-graph.mjs` (`lg convert`) converts files of these editors to LiteGraph files and back from the command line. [Guide](docs/guide.md#convert-files-on-the-command-line)
  * `Interop.load(graph, text)` adds such a graph without a canvas, and `graph.insertFragment(fragment, pos)` does so for any fragment.
  * Node-RED: credentials in plain fields such as `apiKey` are removed too, not only the `credentials` block.
  * `registerInterop({only, except, canvas})`, `Interop.read` / `insert` / `write` / `detect`, and `Interop.registerFormat` for other formats. Canvas menu: Paste from another editor…, Copy as Node-RED…; node menu: Show original data.
  * A [host policy](docs/guide.md#node-profiles-and-host-policy) covers these graphs too: `paste` for Ctrl+V and the dialog, `drop` for dropped files, `import` for Replace graph, and `create` for all of them.
  * Credentials in pasted text are removed unless `LiteGraph.Interop.KeepSecrets` is on.
  * Ctrl+V can paste such a graph straight from the system clipboard (`LiteGraph.Interop.PasteDetection`), and copying nodes can also write it (`LiteGraph.Interop.CopyToSystemClipboard`), so the newest copy wins. Both are off for library users and on in `editor_build.html`. Dropped `.json`, `.txt` and `.canvas` files with a foreign graph offer Add to graph or Replace graph (`LiteGraph.Interop.FileDrop`). Node menu: Copy as Node-RED….
* **Clipboard and drop seams.** `canvas.addPasteKeyHandler`, `canvas.offerDroppedGraph`, and the canvas events `selection-copied` and `graph-text-dropped` (cancelable). [Guide](docs/guide.md#graphs-of-other-node-editors)
* **Fixes found on the way.** Dropping several files on a node reads each of them, not the first one repeatedly. `canvas.insertFragment` returns `skipped`, the types it could not create, and logs a warning. The loader warns (`input-has-several-links`) when a document has several links into one input; they still load. A pasted or duplicated node keeps the size it was given; it went back to its default size.

* **Headless entry.** `@litegraph/litegraph/headless` (ESM `build/litegraph.headless.js`, CommonJS `build_node/litegraph.headless.cjs`, types `src/litegraph.headless.d.ts` / `.d.cts`) loads and runs saved graphs without a canvas, DOM or editor module. It holds the graph classes, the loader, settings and the other registries, and the basic, events, math, math3d, string, logic and objects nodes. [Getting started](docs/getting-started.md#without-a-canvas) · [Plan](agents/plans/2026-12-22-merged-priorities.md) (M6)
  * There `LiteGraph.LGraphCanvas`, `DragAndScale` and `ContextMenu` are `null`, there are no link routers or styles, widgets stay plain value objects that still save their values, and `registerWidgetType` ignores the class. The other entries are unchanged.
  * `tools/fixtures/headless/` has a saved graph stepped on a host clock (`graph.setClock`, `graph.step`): the headless ESM and CommonJS bundles print the same lines as `litegraph.cjs` and `litegraph.full.js`.
  * `check:types` checks declared against runtime exports for `./headless` (ESM and CommonJS) and for `./core` under `require`; `check:build` loads `./headless` both ways and fails if a canvas, DOM or editor class reaches the headless bundles.
  * Internal: `evaluateMathExpression` moved from `src/widgets.js` to `src/valuetypes.js`. The bundles still export it.

* **Table editors for map and list settings, and gestures in the shortcuts panel.** [Plan](agents/plans/2026-12-22-merged-priorities.md) (Q1, Q2)
  * Options → Settings edits `LiteGraph.Canvas.QuickNodes` as a key → node type table (a node type picker, duplicate keys flagged and not saved, unknown types warned about), and `LiteGraph.Canvas.LinkStyles` and `LiteGraph.Canvas.HiddenLinkTypes` as ordered lists with add, move and remove. The stored value and settings files are the same JSON; **Edit as JSON** stays on each row. A setting asks for it with `editor: "map"` or `"list"` and `editorOptions` in its definition, so any other setting can use the same editors.
  * The **Keyboard Shortcuts** panel (`?`) lists the pointer and hold gestures beside the key bindings (hold Space to pan, hold a key and click, Alt, Shift and Ctrl gestures, the reroute and wire gestures), searchable, with the setting that changes each and a mark when its extension is off. The rows are one table, `DEFAULT_GESTURES` in `src/keybindings.js`; hosts add rows with `LiteGraph.keybindings.gestures.add(rows)`. The guide's gesture tables are generated from it (`bun run docs:gestures`) and `check` fails when they drift.
* **Host runtime contract, stage 1.** Additive APIs for engines that embed LiteGraph; without them nothing changes. [Plan](agents/plans/2026-12-07-host-runtime-contract.md) · [Guide](docs/guide.md#hosting-a-graph-in-an-engine)
  * Host clock: `graph.setClock({now})`, `graph.now()` and `graph.step({dt, time, fixed_dt})`. Every inner graph reads the step's timing, so Timer and Delay count simulated time and roots on different clocks step independently without touching `LiteGraph.getTime`.
  * Phases: `LiteGraph.registerPhase(name, {order, fixed})`, `def.execution.phases` with `onPhase(name, {dt, time})`, and `graph.runPhase(name)`. It enters subgraph instances, skips `graph/function` bodies and NEVER/BYPASS nodes. `LiteGraph.FixedStepper({rate, max_steps})` is a catch-up accumulator. `checkExecution` reports an unregistered phase (`unknown-phase`).
  * Host context: `graph.host`, read through by inner graphs, and `node.getHost()`; never saved, ignored by `configure` and dropped by the loader.
  * Error policy: the root's `config.on_error` is `stop` (default, as before), `isolate` (fault the node and skip it until `clearFault()` or restart, keep running) or `continue`. `node-error` carries `{policy, phase}`; `graph-stopped {reason}` fires once per stop.
  * `graph.visitNodes(fn, {descend, skip_modes})` and `node.getOutputValue(slot)`.
  * Host metadata: `def.meta.<namespace>` (or `LiteGraph.declareNodeMeta`) in `getNodeDefinition(type).meta`, `listNodeDefinitions({meta})`, `LiteGraph.getNodeSlots(type)`; `_propertiesForSerialization()` is a documented hook.
  * Capability probes: `LiteGraph.registerCapability(name, {probe, description})`, with the built-ins registered the same way; `graph.checkCapabilities()` gives one issue per missing capability.
* **Diagnostics store.** `graph.diagnostics` collects a document's problems and notes in one list for a host's diagnostics bar: entries `{code, severity, source, path, message, fix?}`, `report()`, `clear(source)`, `setProvider(source, fn)`, `refresh()` and the event `diagnostics-changed`. It is fed by `node-error`, `event-dropped`, `load-report` and dropped links, and by providers for missing nodes, execution checks and missing capabilities (one `info` per capability per document). Providers rerun after the document changes, so fixing a cause clears its entry; a missing node type that is registered again, or an isolated node, comes with a fix. Nothing is collected until a host reads `graph.diagnostics`. [Plan](agents/plans/2026-12-07-host-runtime-contract.md) (C4) · [Guide](docs/guide.md#hosting-a-graph-in-an-engine)
* **Link activity and menu item ids for hosts.** [Plan](agents/plans/2026-12-22-merged-priorities.md) (M4)
  * A built-in, opt-in `activity` link style: while a graph runs, a link lights up for a moment after an event passed through it or its value changed, and a link carrying `true` stays lit. Setting `LiteGraph.Canvas.LinkActivity` (off; on at High quality), with `.Duration`, `.Color` and `.HoldTrue`; or list `activity` in `canvas.link_styles`. It replaces the white event pulse. Off, it costs nothing; on, a stopped graph costs one check per link. `link.last_time` reads the last event time; `canvas.getLinkActivityValue(link)` picks the value compared.
  * Built-in canvas and node menu items carry stable ids (`canvas.add-node`, `node.rename`, … [listed in the guide](docs/guide.md#links-and-the-view)); a `{command}` item contributed with `LiteGraph.menus.register` takes the command id. `LiteGraph.menus.hide(ids, {canvas})` hides items by id on one canvas or all. Labels and callbacks are unchanged. The menu element carries `data-menu-id`.

# 0.18.3-rc.4

RC4 is `LG/dev` @ `25d5b6e4`: reroute editing, Link tools named outputs and wire selection, drag pan and pan key, keyboard shortcuts, host customization seams H1–H4 and the drawing performance fixes with quality levels. The [RC4 record](agents/executions/2026-12-22-release-rc4.md) links release CI and the nunuStudio re-vendor checks.

* **Host customization seams.** [Plan](agents/plans/2026-12-20-host-customization-seams.md)
  * Hold-a-key-and-click quick nodes honour the node filter, as the canvas menu does: a key places nothing where the graph does not accept its type. `LiteGraph.Canvas.QuickNodes` can hold a map per filter (`{"shader": {"1": "shader/const"}}`). `quickNodeKeys(canvas)` returns the map that applies.
  * `build/litegraph.extensions.js` and `.mini.js`: the bundled editor extensions as an ES module over the core bundle, registering nothing on load. `registerBundledExtensions({only, except, canvas})` picks them; package export `@litegraph/litegraph/extensions`.
  * Selection changes carry a reason: `onSelectionChange(selected, {reason})` and `selection-changed {reason}` (`pointer`, `keyboard`, `context-menu`, `api`); `canvas.withSelectionReason(reason, fn)`.
  * `canvas.setHighlight(owner, nodes, {color})`, `clearHighlight(owner)`, `getNodeHighlights(node)` and `revealNodes(nodes)`: outline nodes without selecting them, per owner, not saved.

* **Link tools** adds [named outputs](docs/guide.md#named-outputs). Connect an input by name, rebind a wire, or move a name and all its links to another output. Ctrl-click toggles a wire and Ctrl+Alt-drag selects wires for hide, show, delete and endpoint navigation.

* **Faster drawing with reroutes and link styles, and a drawing quality setting.** Zoomed in with Reroute editing, each reroute ring rebuilt the reroute map over every link, so a redraw scaled with reroutes × links (24 ms instead of 13 ms on 900 nodes and 119 reroutes); the map is now built once per redraw, and off-screen reroutes are skipped. Link styles get a per-frame `active(ctx)` check (`canvas.addLinkStyle(handler, {active})`), Link tools uses it, the default `labelled` style caches labels per type pair, and canvas hooks no longer copy their list on every call. `LiteGraph.Canvas.Quality` (`low`, `balanced` default, `high`) sets the visual aids at once, each still tunable; extensions extend it with `LiteGraph.addQualityOptions`. `bun run bench:draw` measures it in Firefox.
* **More keyboard shortcuts.** Ctrl+G with nothing selected adds an empty group at the pointer (`LiteGraph.Canvas.GroupWithoutSelection`). Holding a key and clicking empty canvas places a node mapped to it, `1` to `5` by default (`LiteGraph.Canvas.QuickNodes`, editable, and `.Enabled`). Extensions can take presses on empty canvas with `canvas.addPressHandler("canvas", …)`.
* **The view moves while you drag nodes.** Dragging nodes, reroutes or a group near or past the canvas edge pans the view, and holding Space during the drag pans with the pointer. The dragged items stay under the pointer and the drag stays one undo step. Settings: `LiteGraph.Canvas.DragPan.Enabled`, `.Distance`, `.Speed`, `.Acceleration` and `.SpacePan`, all on by default. `LiteGraph.Canvas.PanKey` (default `space`) can add Ctrl, Shift or Alt, held on its own, as a pan key, for touchpads the system turns off while a key is held. Link-drag edge panning shares the mechanism and now also speeds up past the edge, up to twice `LiteGraph.Canvas.LinkPan.MaxSpeed`; inside the canvas it behaves as before.

* Dragging a group now moves the reroutes inside it, including shared points. Ctrl-drag still moves only the frame.

* **Link tools** lets you name or hide a wire, open its menu from a badge and temporarily reveal hidden wires with Alt+L. Link names and visibility survive saving, pasting, reconnecting and ComfyUI 0.4 and 1.0 conversion.

* **Groups when zoomed out, Edit group, multi-line text, search synonyms.** [Plan](agents/plans/2026-12-19-groups-text-and-search.md)
  * Zoomed out, a press on a group's big overlay title moves the group (`LiteGraph.Group.TitleOverlayDrag`, on), and optionally a press on its body (`LiteGraph.Group.FarBodyDrag` below `LiteGraph.Group.FarZoom`, off).
  * Right-clicking a group lists **Edit Group** and **Select nodes** first (`LiteGraph.Group.MenuPosition`). The group menu starts with **Edit group…**, a group panel with a multi-line title, colour, font size and properties.
  * Group titles can have several lines (`LiteGraph.Group.MultilineTitle`, `TitleMaxLines`); `LiteGraph.canvasFillTextMultiline` keeps line breaks. Groups have `properties`, saved only when set.
  * One title editor: node and group titles use the canvas prompt, in one undo step; a multi-line prompt adds lines with Enter and applies with Ctrl+Enter. `LiteGraph.Node.MultilineTitle` (off) makes node titles multi-line too.
  * Multi-line text widgets can show several rows on the node (`options.lines`, `LiteGraph.Widget.TextLines`, default 1). Const String has a `multiline` property.
  * Search tries synonyms for words with no direct match: *text* and *string*, *list* and *array*, *float* and *number*, *bool* and *toggle* (`LiteGraph.Search.Synonyms`, `NodeSearch.registerSynonyms`). A test keeps every core node described and tagged.

* **`lg setup`: one place to check and fix the setup.** `./lg.sh setup` (`lg setup` on Windows, `bun run setup`, `npm run setup`; alias `doctor`) checks Bun, Node against `.nvmrc`, npm, Python, git, the dependencies against `package-lock.json`, the local build and Firefox, then offers each fix: the dependency install (Bun from the npm lockfile, else `npm ci`), the build, and the official Bun installer, which runs only after a yes. `--check` exits 1 when the gate cannot run, `--json` is for tools, `--yes` runs the automatic fixes and `--install-bun` adds the installer. The menu has a **Setup check**, and `lg start` and the menu point to `lg setup` when dependencies or Bun are missing. New scripts `editor:bun:watch` and `graphrunner:bun:watch` restart the servers with `bun --watch`. [Bun track](agents/plans/2026-12-19-bun-track.md)

* **Custom outputs off by default.** **Create output**, **Expose as output** and output widgets need `LiteGraph.Node.CustomOutputs` (*Allow custom outputs and output widgets*) or `static allowCustomOutputs = true` on the node type; disabled entries name the setting. A computed output never offers a widget; one found in an older document is read-only and shows the output's value instead of replacing it. A custom event output gets a button that fires it, also after reloading. The node API (`exposeSlotValue`, `attachSlotWidget`) is unchanged.
* **Color** widget node (`widget/color`): a colour picker that publishes a colour value and fires `change`; it is the default node for a colour input.
* Long context menus fit the space below where they open (also when scaled) and scroll with the mouse wheel; the wheel over a menu no longer reaches the canvas.
* The link menu opens on a right click as well as a left click on the link centre, with **Insert node…**, **Add reroute**, **Go to source**, **Go to target** and **Delete link**.
* **Jump** ranks whole and leading title matches first, shows the group a node is in, and says how many matches are beyond the first 100.
* **Bun is the default toolchain; npm and Node 22 remain supported.** Scripts that chain scripts (`check`, `check:all`, `check:fresh`, `check:classic`, `start`) run through `tools/run-scripts.mjs`, which keeps the package manager that started them, so `bun run check` stays on Bun and `npm run check` on npm (`LG_PM` overrides). The local CI runs `bun run check` when Bun is installed (`LG_CI_PM=npm` restores `npm run check`); the install stays `npm ci`. `package-lock.json` is the only lockfile: `bun install --frozen-lockfile --ignore-scripts` installs the same versions, and `bun.lock` is git-ignored. Docs lead with Bun commands. Jest, the node:test suite and the package check still run on Node. [Decision 0013](agents/memories/decisions/0013-bun-first-toolchain.md)

* **Demos rebuilt.** The Basics, Flows, Audio and MIDI, Graphics, Editor-and-widgets and Network demos are richer scenarios with one visual language: a header note, titled colored sections that read left to right (controls, sources, logic, events, state, outside world, results), role-colored nodes and a guide with steps and an expected result for every demo. Among them: Counter panel, Coin flip, Times table, Turnstile, Calculator board, Signal lab, Savings plan, Order form, Welcome tour, Sound lab, Generative melody and Node features gallery. New: **Street lights at dusk**, **Synth voice with LFO** and **Canvas drawing**. Menu ids are unchanged. Four files frozen as legacy-profile compatibility fixtures stay byte-identical under a hidden Historical category; their rebuilt demos have new files.
* The demos are authored in code (`tools/examples/`, `npm run examples:build`), which checks overlaps, frame size and one link per event output; `tools/examples/run-demo.mjs` prints what a demo's result nodes show after a headless run.
* `apps/editor/js/demos.js` is refactored: the same nine `features/*` demo node types with the same slots, without the unused demo functions.
* Operation and Condition nodes show a custom title instead of always showing `A + B`; the default title still shows the operator.

* **Workflows menu.** The current editor's **Demo** menu and **Load** button become one **Workflows** menu: Empty, Demos, named browser saves under **My workflows** (delete with confirmation), and **Recovery** for the page backup and the last save. Saves keep the existing `litegraph.workflow:<name>` and `graphdemo_save` keys, so earlier saves still open. **Download** names the file after the workflow. Opening a workflow still asks before discarding changes, stops playback and closes stale reports and notices; an unreadable save shows a notice without touching the graph. The legacy editor keeps its Demo menu.
* **Quick start** adds a connected example, node browsing, framing and organization. The pack generator wraps category groups across rows.
* **Jump** (Alt+J) finds and frames groups, annotations and nodes. Drags align nodes and groups with visible guides (`LiteGraph.Canvas.SnapToItems`); Shift suppresses them.
* The group header button opens a group menu instead of muting on click. **Mode for all nodes** remembers each node's prior mode and **Restore previous node modes** brings it back, also after saving and reopening. `toggleGroupMuted` is unchanged.
* Search, Add Node and the Nodes palette leave out hidden nodes and hidden packs (`hidden: true` on a node `def` or a pack manifest). The editor's demo helpers live in a hidden `litegraph/editor-demos` pack.
* Opening a subgraph with an event input or an input without a registered value editor no longer stops canvas rendering.
* Space pans after clicking Play or Step, with a hand cursor while panning.
* Empty automatic inputs show only their socket label, so Plot and other drawing nodes stay visible; hover the label and click **+** to set a value.
* Link hover shows a card with the output name, type and a bounded value sample. Toggle, slider, colour and vector widgets fit narrow nodes, and the slider shows its value again when it has a label.

* **Operator search.** `>`, `<=`, `!=`, `&&` and `a>b` match whole operators: Compare's presets, Condition (its OP values), titles and slot names; `>` no longer lists `->` conversions. Words such as *greater*, *less*, *not equal* and *and* find the same nodes, and *gives boolean* / *takes number* filter by slot type. `NodeSearch.OPERATORS` holds the vocabulary. Settings `LiteGraph.Search.Operators` and `LiteGraph.Search.TypeWords`.
* **Tooltip profiles.** The node card can show on node hover, title hover, selected, selected + title hover or never (`LiteGraph.Node.TooltipMode`); widget and socket cards have their own switches. A short profile shows title, type and optionally the mode; an optional **?** in the title shows the full description. The link card can be switched off or take the shared style. Cards fit their text.
* **Socket value cards.** Hovering a socket shows the same value card as a link's centre (name, type tag, coloured value, *no value yet* before a run), beside the socket. `LiteGraph.Node.SocketCard` `tooltip` restores the plain card.
* **Interactive tooltip** (opt-in, `LiteGraph.Node.TooltipInteractive`): a card you can hover into, select text in and edit the title and description, one undo step each.
* **Link drop choices.** A link dropped in empty space from a connected slot asks: a new node, or insert into one of its links, outlining the node an insert goes to. Shift-dragging a connected input onto another input asks: move, keep both, or cancel. `ContextMenu` gained `onClose` and per-entry `onHover`; `LinkConnector.dropOnNode` takes `{keepOriginal}`. Settings `LiteGraph.Canvas.LinkDropChoices`, `ReconnectChoice`.
* **A moved link comes back when its menu is dismissed.** Dragging a link by its centre into empty space opens the new-node menu as before; closing it without connecting a node puts the link back, without an undo step. A connected node makes the move one undo step. `LiteGraph.Canvas.MovedLinkOnDismiss` `remove` keeps the link removed; `LinkConnector.dropOnEmpty({hold})` returns a `held` move to settle.
* **Group title overlay** (opt-in, `LiteGraph.Group.TitleOverlay`): between two zoom levels, group titles are drawn over their nodes.
* **Live mode visibility.** Nodes can be shown or hidden in Live mode (`flags.live`, saved), from the node menu, Details, or **Edit Live visibility** while live. Watch is shown by default (`static live`, setting `LiteGraph.Canvas.LiveClassDefaults`).
* **Wire hit testing.** `canvas.hitTest(x, y)` says what is under a point: a slot, node, reroute, a link's centre marker, the wire itself (with the segment between reroutes and the position along it), a group, or empty canvas. Grab sizes are screen pixels at any zoom (`LiteGraph.Canvas.Reroute.WireHitRadius` 6, `HitRadius` 9). Pointer gestures are unchanged; this is step R1 of the [reroute plan](agents/plans/2026-12-19-reroutes-and-wire-editing.md).
* **Drop a link on a reroute.** From an input, it is fed by the reroute's source through the reroute; from an output, every link through the reroute is rewired to it and keeps its route; a floating chain on an input becomes a link again. A ring and a hint show what the drop does, or why not (type, own source, self-feed); one undo step. `LinkConnector.planRerouteDrop`, `dropOnReroute`, `lastRefusal`.
* **Reroute gestures.** A double click on a reroute selects its chain instead of removing it (`LiteGraph.Canvas.Reroute.DoubleClick` `remove` restores the old behaviour). Alt+click removes one reroute and keeps its links; Shift+Delete deletes the selection with the links through its reroutes (`litegraph.edit.deleteWithLinks`, `deleteSelected({withLinks})`). `LiteGraph.Canvas.Reroute.Drag` `link` makes a plain drag start a link and Shift-drag move. `canvas.selectRerouteChain(reroute)`.
* **Waypoints while dragging a link.** Press R while dragging a link (or click empty canvas in click-to-connect) to drop a reroute and go on from it; the link runs through them in order, as one undo step, and Escape removes them. Released on empty space they stay as a floating chain, and a node picked from the release menu is routed through them. The release menu has **Add reroute here**. A moved link dropped on empty space now gives its reroutes to a node connected from the menu. `LiteGraph.Canvas.Reroute.Waypoints`, `canvas.addLinkWaypoint`, `LinkConnector.addWaypoint`, `graph.addFloatingLink`.
* **Settings files.** `LiteGraph.settings.toJSON()` and `load(file)` write and read `.lgsettings.json` files: each value is checked (`settings.check`) and refused values are reported with a reason; `strict`, `prefix`, values kept for extensions not loaded yet, and `asDefaults` for a host's startup file. **Options → Settings** has **Export settings…**, **Import settings…** and **Reset settings…**. The editor loads `?settings=<url>` (same origin) as defaults. Example: `apps/editor/settings/classic-reroute-gestures.lgsettings.json`.
* **Every setting is complete:** a tooltip, labelled choices and a number range for every setting of the core and the bundled extensions, a description for each toggleable extension (shown on its enable switch), and `test/settings-quality.test.js` to keep it so. Favourite and recent palette types are stored state and leave the Settings tab.
* **Reroute editing is an extension.** The core keeps basic, compatible reroutes: load, save and draw (ComfyUI 0.4 and version 1), floating reroutes, a drag moves one, Shift-drag starts a link, a double click selects, and the link marker opens its menu or moves the target end. The advanced gestures and their `LiteGraph.Canvas.Reroute.*` settings move to the **Reroute editing** extension (`litegraph.reroutes`), on by default, so nothing changes until it is switched off (**Settings → Extensions**). `LiteGraph.Canvas.Reroute.DoubleClick` gains `none`. Extension enable switches now have a tooltip (the extension's description).
* **Canvas interaction hooks** (experimental): `canvas.addPressHandler`, `addLinkDragKeyHandler`, `addClickConnectHandler`, `addLinkDropTarget`, `addContextMenuHandler`, `addOverlay`, `addReleaseSettler`, `addNodeDragEndHandler`, and the menu locations `link` and `link-release`, so extensions change pointer and link behaviour without patching the canvas.
* **Every reroute gesture is a setting.** The key (`WaypointKey`, R; empty for none), the click-to-connect click (`ClickToConnectClick` `waypoint` / `end`), the wire double click (`WireDoubleClick`), the wire menu (`WireMenu`), Alt+click (`AltClick`), drops on reroutes (`DropOnReroute`), **Add reroute here** (`ReleaseMenuReroute`) and the route a menu node takes (`MenuNodeRoute`), all under `LiteGraph.Canvas.Reroute.*` with tooltips in the editor's Settings tab.
* **Reroutes on a wire.** Drag a wire anywhere along it to add a reroute and bend it, in the segment you grabbed; a double click adds one; Alt+click deletes the link; a right click opens the link menu with **Add reroute here**. **Changed:** a plain drag on the link's centre marker adds a reroute instead of moving the link; Shift-drag moves the link, and `LiteGraph.Canvas.Reroute.WireDrag` `move-input` restores the old drag (`off` leaves wires to panning). `LiteGraph.Canvas.Reroute.NodeOnWire` `insert` (off by default) inserts a single unlinked node dropped on a wire. `graph.addReroute(pos, link, {segment})`, `canvas.insertRerouteOnWire`, `canvas.wireAt`.
* **Fewer reroutes by accident (changed defaults).** A drag on a wire body now pans and selects like empty canvas; reroutes are added by a double click on a wire, or by dragging a link's centre marker, the only drag that makes one (`LiteGraph.Canvas.Reroute.WireDrag` `reroute` and `MarkerDrag` `move-input` give the earlier drags back). A link that runs through reroutes draws no centre marker: its reroutes are its handles (`LinkMarkers` `last` / `all`). Dragging a floating reroute starts a link through its whole chain, from or to the side it hangs from (`FloatingDrag` `connect-here` / `move`; `LinkConnector.startFromReroute(reroute, graph, {wholeChain})`). A right click on a reroute opens its link's menu with **Select chain** and **Remove reroute**, and hovering it shows the link card (`Menu`, `HoverCard`; `canvas.showRerouteMenu`, `getRerouteMenuOptions`).
* **Auto-connect keeps existing links.** It uses inputs that have no link, never replaces one (`LiteGraph.AutoConnect.ReplaceLinks` restores replacing), and lets unconnected outputs pick first (`FreeOutputsFirst`, `ConnectedOutputs`). `graph.autoConnectNodes(from, to, {replace, freeOutputsFirst})` returns the links made; `node.connectByType` takes `doNotUseOccupied`.
* **Group title overlay at every zoom out:** `LiteGraph.Group.TitleOverlayMinZoom` defaults to 0, so the titles stay when zoomed out all the way.
* **Reroute drawing.** With Reroute editing on, a reroute is a ring with an arrow showing the flow; spline curves pass smoothly through reroutes instead of looping when a route turns back; hovering a reroute highlights its links along their whole path; a handle on a hovered ring starts a link through it; an unconnected reroute shows a hint. Settings `LiteGraph.Canvas.Reroute.Shape`, `RingSize`, `Tangents`, `ChainHover`, `Nub`, `FloatingHint`. Canvas hooks `addRerouteRenderer`, `addLinkPathDirections`; `LGraphCanvas.pathTangents`, `canvas.getRerouteFlow`, `canvas.over_reroute`; the spline router takes direction vectors (`vectorDirs`). A press on a reroute now uses the same grab distance as `hitTest` (`LiteGraph.Canvas.Reroute.HitRadius`, at least the drawn size). A floating chain of one reroute no longer draws a centre circle.
* **Reroute commands.** **Straighten reroutes** (`Q`): the selected or hovered reroutes line up with their source, like Unreal's Q (`LiteGraph.Canvas.Reroute.StraightenTo` `target` for the input side), also in a reroute's menu; **Select the chains**; **Remove the reroutes on links** (links stay; shared reroutes stay for the other links); **Insert a reroute** (`R`) on the wire under the pointer. Commands `litegraph.reroute.*`; `graph.straightenReroutes(ids, {to})`, `graph.unrouteLinks(links)`.
* **Legacy Reroute nodes run.** ComfyUI's `Reroute` node is a built-in pass-through node type (hidden from the add-node lists): documents made with it load, run (values and events, in the editor and the runner) and save unchanged; its output takes its source's type. **Convert to a native reroute** (node menu, command `litegraph.reroute.convertNodes`) and **Convert to a Reroute node** (reroute menu, `litegraph.reroute.convertToNodes`) turn them into native reroutes and back, keeping every route, as one undo step. `LiteGraph.Compat.RerouteNodesOnLoad` `convert` does it on load. `graph.convertRerouteNodes`, `graph.convertReroutesToNodes`, `RerouteNode`, `isRerouteNode`; menu location `reroute`.
* **Settings reference and a wires guide.** [docs/settings.md](docs/settings.md) lists every setting of the core and the bundled extensions (id, name, type, default, values, tooltip, and the core or extension that defines it), generated from the registry by `npm run docs:settings`; a test fails when it is stale. The guide's new "Wires and reroutes" section gathers the reroute docs, with one table of every wire and reroute gesture, whether the core or the Reroute editing extension provides it, and its setting.
* ComfyUI version 1 export writes subgraph definitions in the version 1 form too: top-level `reroutes` and `parentId` on links, instead of 0.4's `extra.reroutes` and `linkExtensions`.
* **Faster snapping.** Alignment compares only nearby nodes and groups (`LiteGraph.Canvas.SnapRange`, `SnapMaxItems`), found through a grid: about 0.37 ms instead of 10.7 ms per pointer move on a 5000-node graph.
* Connected sockets without a value yet keep their name instead of showing `undefined` or `null`, and their hover card says *no value yet*. A computed `null` still shows in the card. The Watch value display shows its input name until a value arrives.
* Socket hover cards sit beside the socket, outside the node, so they no longer cover the hovered knob or widget; without room there they go above or below the hovered row. No node or link card is drawn while a context menu, such as the link insertion menu, is open.

* Fixed side panels (Options, node panel) losing their title, search toolbar and tabs when a switch was toggled after scrolling down: the hidden switch input no longer scrolls the whole panel.

* Fixed `bun run editor` and `npm run editor` failing with `ENOSPC` when the Linux file watch limit is exhausted.

* **Live editor extension switches.** Auto Connect, Quick Connect, and Graph Status can be switched off and on from Options. Their graph and viewport contributions clean up independently. A shortcut assigned to an inactive extension uses the available default and restores its saved assignment on re-enable.
* **Node Packs and View Tools.** Their live switches close each viewport's missing-nodes report or extension-owned minimap. Minimap visibility is restored from the saved preference on re-enable, and host-owned minimaps stay visible.

# 0.18.3-rc.3

RC3 marks the verified host dependency/render-check closure as a new linked checkpoint. Library package/runtime metadata and the host vendor are promoted together; previous release tags remain unchanged. The [RC3 closure](agents/executions/2026-12-14-rc3-closure.md) links full release CI and exact host build/save/reopen/export proof.

## Host integration

* [Post-RC2 host closure](agents/executions/2026-12-13-host-dependency-render-checks.md): resolve all 13 recorded production dependency findings, track the root lock and compile browser JSHint from patched sources. The standalone runtime remains byte-identical to RC2.
* Calibrate only Portal/Star Wars software-rendering case budgets; the complete 163-case host gate now passes without a CLI timeout override or baseline/assertion changes. Production save/reopen and ZIP playback pass. RC0, RC1 and RC2 tags remain unchanged.
* Review recent Tentone changes for selective integration; ISP/NodeScript removals are not imported.

# 0.18.3-rc.2

RC2 carries the post-RC1 loader compatibility repair and reference cleanup into a linked release checkpoint. Accepted current/legacy policies and saved graph topology remain unchanged.

The [RC2 closure ledger](agents/executions/2026-12-13-rc2-closure.md) links full library release CI, the 277-file host publication and actual binary save/reopen/ZIP playback. It explicitly records two host render-case timing limits and the existing host dependency audit findings; it does not claim an all-green stock host suite or a clean host audit.

## Fixed

* **Host loader override compatibility:** the linked nunuStudio follow-up restores public `ObjectLoader.parseObject()` dispatch for projects and descendants while keeping canonical preflight before resources. Nested imports have independent choices and restore their outer scope on success or failure.

## Documentation

* The compatibility reference distinguishes historical proposals and tagged acceptance from the [post-RC1 follow-up](agents/executions/2026-12-12-loader-dispatch-followup.md). Kept configuration explicitly documents retained unused subgraph definitions. RC0 and RC1 tags remain unchanged.

# 0.18.3-rc.1

Production acceptance: the [RC1 closure ledger](agents/executions/2026-12-12-rc1-closure.md) links the host publication rebuild, canonical save/reopen and exported ZIP playback proof, with unchanged RC0 tags.

## Fixed

* **Kept graph ownership:** `configure(data, true)` retires replaced node owners, detaches old groups and clears obsolete lookup/link/route state before IDs are reused. Async cleanup remains observable through `whenIdle`, even when another owner throws. Graph identity, retained settings, clock and active scheduling remain intact; no Stop/Start callbacks are replayed. An obsolete pending start is canceled.
* **Canonical host behavior policies:** the linked nunuStudio loader adopts profiles on shared, unused and local behavior definitions before resource construction, so save-before-Play and fresh playback preserve one deliberate choice. Explicit policies and input data are preserved.

# 0.18.3-rc.0

## Known limitations

* The [independent completion review](agents/audits/2026-12-11-rc0-independent-review.md) identifies missing profile adoption for historical nunuStudio shared/local behavior definitions and older tracked host application outputs. The verified source-integration checkpoint does not close those paths.
* The pre-existing `configure(data, true)` path can orphan displaced resource owners; it needs a separate compatibility review and cleanup repair.

## Added

* **Versioned compatibility profiles (NBC-4/5):** document/node `litegraph_compatibility` markers preserve explicit current/legacy semantics through clone, nested/linked graphs and reopen. Ambiguous affected imports require a deliberate profile, with typed host/resolver APIs and an editor choice. The dry-run-first `tools/migrate-compatibility.mjs` adopts metadata without rewiring and keeps non-overwriting backups.
* **Explicit graph owner disposal:** `LGraph.releaseResources()` releases owned resources without clearing saved nodes/interfaces; pending cleanup remains observable through `whenIdle`. Ordinary legacy network Stop retains its session; owner disposal/reconfiguration/removal always releases it and retires host callbacks.
* **Historical output policies:** legacy Selector/Property Reader holds and Image's completed edit-to-step frame are explicit, while current defaults and stale-resource/security fixes remain. File/JSON/Script contracts are unchanged. Historical source fixtures, native image ownership and metadata-only bundled-example migration have compatibility coverage.

* **Host-approved WebSocket objects:** `network/websocket.registerObjectDecoder(name, decode)` installs a synchronous, per-node converter with an idempotent disposer. Unknown markers still stay plain data; MIDIEvent remains built in. Converter failures/async results fall back safely, and registrations are not saved or cloned. Catalog entries add type-only `RemoteObjectDecoder`, `WebSocketClientNode` and `WebRTCNode` interfaces.

* **Pack flavours:** `LiteGraph.packs.registerFlavor({id, title, description, packs})` names a selection of packs that the palette, the search box and the Add Node menu offer; the others stay registered and loadable, and `is:all` in a search lists them. Built-in flavours `all` (default), `scripting`, `media` and `web`; `setDefaultFlavor(id)` for hosts; the user's choice in `LiteGraph.Packs.Flavor`, and single packs turned on or off in `LiteGraph.Packs.Tunings` (`setOffered`). `isOffered`, `offersType`, `describeOffers`, `subscribeOffers`, `palette.offers`. [Host runtime contract](agents/plans/2026-12-07-host-runtime-contract.md) B5.

* **Host seams from the nunuStudio audit:** `LiteGraph.palette.list`, `groups` and `searchGroups` take `graph` and then keep only the types whose `filter` equals the graph's, as the canvas menu does (`acceptsInGraph(type, graph)`). `LiteGraph.setIdSource(fn)` makes new graph, subgraph definition, slot and fragment ids reproducible for generators and tests. An automatic node replacement that drops a link now logs a `graph/load` warning naming the node and slot; `configured {replaced}` still lists them. [Host runtime contract](agents/plans/2026-12-07-host-runtime-contract.md) D4, C6 and C5.

* **Node search learns undeclared slots safely:** the setting `LiteGraph.Search.ProbeSlots` (`safe` by default, `all`, `off`) lets the search box and the palette create one node of a type that declares no slots, once, to rank it for a dragged link. `safe` skips types with `audio`, `midi`, `network` or custom capabilities. Before, the box never did, so with the editor's type filter a dragged number offered 5 nodes instead of 85. `search`, `contextMatch`, `matchesQueryFilters` and `knownSlots` accept `probe: "safe"`; `NodeSearch.mayProbe`, `probeSetting`, `PROBE_SAFE_CAPABILITIES` and `packTitle`; `usage.subscribe(listener)`; `listSearchProviders()` entries gain `detachable`.

* **Node search metadata:** node definitions have `tags` (shown labels) and `keywords` (hidden synonyms), from `static tags` / `static keywords`, `static def`, the pack manifest's `tags` and tags derived from the execution declaration and event slots. `LiteGraph.declareNodeSearch` adds them to registered types. The built-in packs and common nodes are tagged (for example *Lerp*: `mix`, `interpolate`). `getNodeSearchText` includes them; ranking uses them.
* **Node search box:** rewritten as `NodeSearchBox` (`src/searchbox.js`); `showSearchBox` keeps its options, hooks and return value. Rows show the title with the matched letters, the category, slot types with the connecting slot marked, badges and a favourite star; a details pane shows description, usage and slots; the footer shows the count and the sort mode. The dragged link's type is a removable chip instead of two slot-type lists (`LiteGraph.Search.TypeSelects` brings the lists back). An empty query browses favourites, recents and categories. New keys: Shift+Enter (add and keep open), PageUp/PageDown, Ctrl+Home/End, Alt+1…9, Tab completion, Ctrl+D, →/← in categories. Listbox ARIA (`role=combobox`/`listbox`/`option`, `aria-activedescendant`). Settings `LiteGraph.Search.Limit` (100), `.Debounce` (60 ms, was 250), `.ShowDetails`, `.ShowSlots`, `.GroupBy`. The prefixes `c:`, `s:`, `p:` and `t:` list their values (`listQueryPrefixes`). `search()` gains several contexts, `contextMode: "rank"`, `generic`, `probe` and `accept`; `knownSlots(def)`.
* **Node search providers:** `LiteGraph.nodeSearch.registerSearchProvider({id, kind, items, create | insert})` adds kinds of results that rank with node types (text, slot types, usage, sort). Built-in providers: `presets` (the search box extras of `registerSearchboxExtra`, now matched with the full query and ranked instead of listed first by substring) and `subgraphs` (the document's subgraph definitions, inserted as linked instances, connected to a dragged link). `search(text, {providers, graph})`; results gain `kind` and `id`; `providerItems`, `resolveItem`, `insertItem`, `NodeSearch.applyPresetData`.
* **Node search ranking and usage:** results rank by favourites, recently inserted types and a frecency of insertions (`LiteGraph.nodeSearch.usage`: `record`, `toggleFavorite`, `count`, `frecency`, `clear`), on top of the text and slot scores; dragging from a node favours its category and pack, and deprecated or experimental types lose a little. Settings `LiteGraph.Search.Weights` (presets `balanced`, `strict`, `habit`), `LiteGraph.Search.Sort` (`relevance`, `az`, `category`, `recent`, `frequent`) and `LiteGraph.Search.RememberUsage`; counts in the hidden `LiteGraph.Search.Usage`. `configure({preset, weights, sort, halfLife})`, `registerRanker`, `rankState`, `rankBonus` and `sortResults` from code. The search box and the palette record insertions and share favourites and recents (the palette shows 12 of the 30 kept). Options → **Forget node search history** clears recents and counts.
* **Node search query language:** `"phrases"`, exclusions with a leading `-` (`-vec3`, `-"to string"`, `-c:math3d`), `p:pack`, `#tag` / `t:tag`, `is:favorite|recent|deprecated|experimental` (the last two also show what the settings hide), and `i:` / `o:` alone for "has inputs / outputs". Filter values with spaces go in quotes. `LiteGraph.nodeSearch.registerQueryPrefix` adds prefixes and `listQueryPrefixes` lists them; `parseQuery` returns each token with its position. Queries without the new syntax parse as before.

## Changed

* **Node search polish:** letters in order (the subsequence tier) use the tightest match and must sit closer in words of up to 4 letters, so `add` no longer finds *Delay* or *Destination*. Highlighted letters follow the title as written when normalizing changes its length (Hangul, kana with voicing marks, ligatures). The search box returns near the pointer when its list gets shorter, outlines the row Enter adds, shows the details of the row under the pointer, shortens multi-type slot chips, keeps the footer's sort list readable and shows pack titles instead of ids. The open Nodes palette follows stars and recents set in the search box.
* **Nodes palette search:** queries use the same ranking, sort and category or pack grouping as the canvas search box. Results are flat and ranked by relevance by default. Browsing with an empty query keeps the pack and category tree and Recent list.
* **Node search box rows:** a row's text is no longer the node type: the type is in `data-type` (as before), the title and other parts are in child elements (`.lg-sb-title`, `.lg-sb-path`, …). At most 100 rows show by default (was unlimited), and an empty query browses favourites, recents and categories instead of listing every node.
* **Node search matching:** forgiving and faster. Words split on camelCase and punctuation, initials match (`tuc` → *toUpperCase*), typos match (one edit from 4 letters, two from 8), and letters in order match last. Tags, keywords and the pack are searched with their own weights, and words in query order rank higher. Results carry the matched title ranges. The search keeps an entry per definition and caches slot types, so typing never constructs nodes. The setting `LiteGraph.Search.Fuzzy` and `LiteGraph.nodeSearch.configure({fuzzy, weights})` tune it. The ranking differs from 0.18: for example `trig` now finds *Trigonometry* before *TriggerEvent*.
* **Node search while dragging a link:** results are graded by slot type (exact, multi-type member, related, wildcard; `NodeSearch.slotMatch`), with `LiteGraph.isValidConnection` as the guard. Wildcard nodes such as *Watch* are offered for a number output, ranked after exact types and marked generic, instead of in a separate pass; event outputs find action inputs. Inserting a result connects the slot the search found (a node with `*` and `number` inputs gets the link on `number`). `i:` / `o:` filters accept compatible slots the same way. `search(text, {context, fallback})` returns each result's `slot` and `group`. A word that matches only the category part of a type (`string` in `string/toFixed`) now scores as the category, and all words inside one title earn a bonus.


## Added

* Click a socket to pick up a wire and click again to connect or open the connection menu. Escape cancels, and Shift-click reconnect keeps the original wire in place until the drop. The default-on setting can be disabled for drag-only editing. Typing in the empty-drop connection menu opens compatible node search at the drop point.
* The editor adds contextual shortcuts for the right-click menu, Details, fitting the graph, zooming, and panning. A searchable Keyboard Shortcuts panel supports rebinding, conflict confirmation, and restoring defaults. Registered commands emit `command-executed` on their canvas.

* `npm run capture:examples` captures the visible examples through the local Firefox driver, with selectable editor pages, narrow-screen captures and a JSON workability report.

* Preview nodes can opt into background drawing at overview zoom with `draw_background_in_overview`.
* Automatic typed input widgets share their local value with Details and declared property bindings. Selected nodes can show or hide these editors or inherit the graph and editor preference. The math family preserves saved operands while wired, including when a wire carries `undefined`.

* Restored the **legacy editor** with its original shell and a catalog of original and new upstream-compatible demos. Both editors link to each other from the toolbar. The minimal legacy editor and canvas embed example have their own pages.
* Both full editors have collapsible **Demo** menus. In the current editor, insert a node from either occupied slot and undo the insertion in one step.
* The current editor can expose a typed widget or property as an input or output. Connected inputs retain undefined and restore their saved local value on disconnect. Bulk exposure reuses existing bindings and preserves native ports. Arbitrary new inputs require a node type to opt in. An unconnected input uses its editable local value, and each binding can control when its widget is visible.
* Double-click an expanded node title to rename it. Node tooltips offer built-in help, custom text saved with the workflow, and display settings. The node menu puts common actions first and groups socket and appearance commands.
* The editor has a **New** button, named saves, and a warning before discarding unsaved work. The Nodes palette supports category collapse and shared search filters. Context menus offer configurable keyboard navigation and search. Link dragging supports edge panning and holding Space for manual panning.

## Changed

* The Basics pack includes actionable per-node usage text and explicit class implementations for Length and Not. Saved type IDs, property names and port ordering are preserved.
* Shared node slot readers handle invalid indices and detached connections safely; connection predicates consistently return booleans. Input type declarations include named lookups and nullable/legacy numeric results.

* Socket and widget labels are visible by default at editing zoom, including on narrow nodes. Canvas options offer hover-only labels and separate overrides for near, midrange and overview zoom.

* Connected socket values appear on hover by default, with tooltip-only, always-visible, and hidden modes. Open Details from the node menu or toolbar. Binding actions share compact, color-coded icons and tooltips across the inspector and menus. Socket, widget, and node tooltips share the existing canvas tooltip style and visibility, with adjustable font size, maximum width, and three style presets.

* Full local CI verifies the dependency-free core against an installed tarball on Bun and Node, including graph persistence and missing optional integrations.

* Number widgets support click-to-replace typing and wheel steps. Connected input rows dim their live values, and wired number and choice widgets hide their edit arrows. As the canvas zooms out, controls become compact editable widgets below 100%, with an optional centred node type at overview zoom. Tooltips stay readable at screen size, group titles show their full text on hover, and keyboard menu filters appear as you type. Settings control both thresholds, live previews, type colors and text shade.
* Compact **Sequence** nodes start with two inputs and two outputs, add spare ports as connections change, and offer horizontal and vertical layouts. Collapsed base nodes show an editable primary widget or a value preview where available. Built-in nodes declare more specific data types. Event markers are smaller and dedicated execution arrows default to the node title, with placement and port controls in the node menu. Link labels are on by default and use the slot types at both ends. The canvas menu displays **Options**.

## Fixed

* **Node logger on Bun:** reject ancestor cycles before native JSON serialization so cyclic logs keep the existing invalid-JSON result promptly. Shared sibling references and `toJSON` formatting retain standard JSON behavior.

* **Optional Socket.IO server security:** pin Engine.IO 6.6.13 for GHSA-c8pq-854x-25q2 (bounded polling request buffering). Core remains dependency-free; the existing ws 8.23.0 pin and host protocols are unchanged.

* **Remaining node-base compatibility:** Libraries accept callback-only and Promise managers, suppress obsolete responses, report empty searches correctly, and retain the saved `load` port alongside the historical `register` action. Introspection keeps live graph references and guards recursive stepping. Containing-subgraph removal releases opted-in resources without deleting saved interfaces. Node Sys preserves linked false/zero, owns concurrent direct children through actual close, cancels detached observers, and repairs service status/discovery/fallback helpers. Existing port positions, property defaults, modes and ordinary Stop policies remain.

* **Shader graph compatibility and ownership:** preserve saved dynamic ports/Uniform links and legacy Step value wiring; dedicated execution ports do not become uniforms. Correct GLSL function signatures, cubemap uniforms and stage helpers. Shader-owned programs/targets clean up on replacement/removal, while input textures stay borrowed. LiteGL rebuilds internal caches after native context restoration; repeated recovery and feedback are verified on WebGL 1/2. Successful native Shader edits retain program identity, and failed edits keep the prior program while freeing failed allocations.

* **Gamepad host metadata compatibility:** restore the exact historical `zero`, `buttons`, `mapping`, `mapping_array` and hat constants on the registered node constructor. The 13-label host table remains separate from native button indices; native sampling, output ports and saved graphs keep the current fixes. The catalog adds a type-only `GamepadInputConstructor` interface.

* WebRTC restores the Promise-returning `handleOffer` / `handleAnswer` host helpers as deprecated adapters to the guarded signaling queue (one warning per helper, no removal date). `setupDataChannel()` again accepts a host-assigned channel without arguments, keeps the same channel open and releases previously bound channels after host reassignment. SDP completion remains separate from ICE gathering; retired peers cannot publish late results.

* Details no longer creates undo entries for property edits that are vetoed or normalize back to the current value. Accepted drag previews still form one undo step. Historical Basics workflows now cover saved ports and geometry, Script C, File sources and decoding, Console arguments, Watch migration/displays and shared editor compatibility.

* Node search box: Enter or the arrows while an input method composes no longer add a node or move the selection; ← in a typed `c:` filter no longer clears it; a click on the details pane or footer no longer leaves the keyboard (and Esc) without a target; Ctrl+C and other keys that change no text keep the selected row; Alt+1…9 work with Option on macOS and use the rows of the text just typed; Ctrl+D acts on the first row like Enter; a star toggled while browsing moves the row between Favourites and Recent at once; Shift+Enter from a dragged input no longer moves the link from the first new node to the next; splicing into a link no longer offers subgraph definitions, which cannot be spliced; the node goes to the canvas centre on high-DPI screens when the box opens without a pointer event.
* Node search: `is:favorite` and `is:recent` check presets and subgraphs by their own key; the same-pack ranking bonus applies (it compared pack objects); a search provider whose `items()` returns something that is not a list is skipped instead of breaking the search.

* The node search dialog stays within the viewport at canvas zoom. Choosing a sort from its footer also updates the effective order when a host configured a sort override.
* Query-dependent node search providers insert the item shown in the search box. Palette recents apply the row limit after filtering to registered node types.

* WebGL texture and FX passes render through scratch space when a sampled texture also serves as the destination. Texture nodes that reuse an input still publish that texture, and Lens, FX and Vigneting keep their separate output textures. Bokeh keeps its previous texture alive until a replacement has rendered.

* WebGL Texture accepts native image and DDS drops, reads its optional input regardless of the name output, and clears stale dimensions and previews when the source is missing. Color preserves its saved fallback when driven by channel inputs. Downsample keeps its previous result available through feedback and returns scratch textures to the pool after a failure.

* Watch Tree clicks expand only the targeted branch and request a canvas redraw. Changing or disconnecting the input refreshes the tree without running the upstream node. Tree inspection uses the stored array length without invoking a proxy getter.

* Interface controls keep saved values separate from wired inputs. Number, Knob and H.Slider record each drag as one edit. Button clears its pressed output on release or cancellation. Progress, Text and Panel handle degenerate ranges, multiline alignment and style edits.

* HTML previews retain their child elements while markup is unchanged. Json View renders values as text and skips getters. DOM listeners belong to the node that registered them. HTML controls use checked state, CSS supports custom properties, and removing an attached element reports success.

* Network requests publish before their completion events and discard obsolete responses. WebSocket honors reconnect timing and intentional disconnects. WebRTC exchanges offers and answers through its saved ports. Socket.IO and OSC clean up replaced clients, and Node listeners rebind after endpoint edits.

* Audio routes disconnect independently and oscillators restart without losing their graph links. Source and Convolver ignore stale decode results. MediaSource stops all capture tracks on graph stop or removal. Audio Script honors script permission and passes audio through while disabled. Audio Signal clamps edge bins and clears missing data.

* MIDI Input accepts browser-generated port IDs, publishes received data before dispatch and releases subscriptions on stop or removal. MIDI Output uses the correct packet length for short messages. Note processing preserves channels, MIDI File ignores obsolete loads, and MIDI Keys releases the pitch originally pressed.

* Input Gamepad clears stale state when a controller disconnects and handles missing, blocked or partial Gamepad API data. Native button presses now fire the optional named events, and generic directional-pad and home events carry the correct names.

* Color Palette handles single-stop palettes and clears both outputs when no usable stops remain. It skips malformed settings and interprets shorthand hex colors correctly. The legacy Hex output keeps its CSS rgba format.

* Graphics Image and Video release replaced media, and Webcam releases capture even when permission resolves after stop or removal. Video accepts a seek to zero. Fade preserves the saved blend setting while wired, Crop clears old frames, and drawing nodes apply their saved style without changing the shared canvas settings.

* Objects Evaluate enforces script permission. Method Widget clears its cached receiver results on disconnection. Property readers clear missing results, and JSON Editor+ supports root and sibling editing with own-property paths.

* Strings To Fixed clamps out-of-range precision before formatting. To Table clears the table and row count when input is absent. String nodes have explicit usage and preserve their saved ports and execution modes.

* Geometry keeps point normals aligned, preserves topology through transforms, refreshes extrusion on upstream revisions, enforces connection limits and clears stale mesh attributes. Geometry Eval honours the script permission and updates its revision when code is changed.

* Math3D matrix and Euler conversion support the bundled gl-matrix signature and preserve LiteGL's rotation convention. Normalize handles zero vectors, Rotate Vec3 passes through when its quaternion is missing, Remap Range retains the last raw sample, and vector splitters clear component outputs on input loss.

* Math Average advances its rolling window correctly and keeps recent samples when resized. Converter parses numeric text as a scalar, Range clamps descending intervals, and Condition always publishes booleans. Accumulate skips undefined increments, and Noise falls back to one octave for non-finite counts.

* Logic boolean nodes read wired optional inputs by index and exclude execution ports. Selector publishes the selected value when it is undefined. Sequence retains precedence for a valid wired list during property edits. FOR and WHILE reject non-finite loop ranges or limits safely, and ForEach discards invalid invocations.

* Events Trigger sends the current branch on every execution when change-only mode is off. WaitAll excludes dedicated exec ports from its barrier. Counter and Timer publish data before their events. Delay advances work queued during delivery on the next step. Data Store honours its serialize setting, even with transient cyclic data. WaitAll and Stepper port additions support undo.

* Dropped File nodes reopen with a prompt to drop the file again. New saves keep the filename as metadata and leave the URL empty for older readers. File status tracks the active request through decoding, completion, failure and cancellation.

* Basics Script checks permission before compiling or running. File discards superseded loads and returns dropped Blobs as Blobs. Watch handles cyclic values and accessors in its value, text and tree displays.
* The property dialog uses the shared setter and bound widgets publish accepted values. Console supports opt-in action payload logging. Alert and Download cancel pending browser callbacks on removal.

* Fixed numeric constant precision edits and maximum editor bounds, persistent array initialization/reset, stale array length/setter outputs, shallow comparison key checks and cross-type inequality. Global variables use `globalThis`, JSON constants ignore unrelated edits, empty Alert configuration is safe, and Script offers C as an optional input.

* Search from the canvas context menu now opens node search on both right-click and `A`, and places the chosen node at the original pointer position.

* Example guides dock clear of graph controls, narrow toolbars keep playback reachable, and canvas sizing uses one DPI implementation. Demo switching clears stale workflow panels/notices, stops playback and confirms unsaved changes; malformed local saves show a notice. All editor presets enable undo and restore their defaults when switched. The reverb example no longer contains dangling links. Sequence registration works before runtime initialization, and browser preset pages no longer load Node-only system modules.

* **Network dependencies:** pin `ws` to 8.23.0 and override nested copies to the same version, addressing the automatic-pong memory exhaustion advisory throughout the Socket.IO and Engine.IO dependency tree. Upgrade Engine.IO to 6.6.12 to fix unhandled errors during invalid upgrades. Socket.IO polling and WebSocket event delivery and graph shutdown are checked on both Bun and Node.

* Bun release checks now isolate integration test files. The legacy random-console demo reproduces its recorded values, the built-in catalog starts with a clean registry, and the browser module fixture checks successful evaluation and errors on both runtimes. `bun run check:bun` runs the native Bun integration suite and launcher after a local build. Requested Bun CI checks now fail the run on errors; example random and clock stubs cover only synchronous graph execution after browser setup.

* **Linked subgraph persistence:** saving a root graph after an interface edit refreshes linked siblings before their ports, links and promoted values are serialized. Undo and redo from either the root or the open subgraph preserve moved ports, outer wires and instance-owned values. Renaming a promoted input updates the widget label and socket together.
* **Workflow URL errors:** a failed, cancelled or timed-out request reports the error through the load callback and the editor's load report. The current graph stays open.
* **Installation guide:** the instructions use the fork's Git tag or a local release tarball.
* Removed the stale wire that prompted a load warning in the **Function nodes** demo.

# 0.18.0

This version includes the changes in the tagged `0.18.0-dev.2` pre-release and the additions and fixes below. See the [upgrade notes for `0.18.0-dev.2`](#0180-dev2-2026-11-23-dev-pre-release) when upgrading from older versions.

## Added

* **Panel dismissal:** choose manual close, outside click, or a configurable focus-loss timeout. Node search has an X and dismisses on an outside click while staying open when the pointer moves away.

* **Guided editor lessons:** the Demo menu has workflows and step-by-step guides for all nine modern editor extensions, with focused lessons on reroutes, groups, widgets and subgraphs. The legacy editor offers a single upstream-compatible number demo.

* **Legacy editor:** `/editor/editor_legacy.html` opens, runs and saves upstream 0.4 workflows using the pinned original LiteGraph runtime. The default editor includes the fork extensions, undo and redo, and property bindings.

* **Host-driven graph execution:** `graph.start(0, { manual: true })` starts the graph lifecycle without adding a second frame loop. The embedding host calls `runStep()` from its own loop. The option is supported by `startAsync()` and survives a deferred start.

* **Classic browser build:** `npm run build:classic` writes `.lg/classic-build/litegraph.classic.js` for legacy hosts such as WebGLStudio. It exposes the legacy globals and runs through the same LiteGraph core as the ESM build. `npm run check` includes a classic-script smoke check. [Build and loading guide](docs/development.md#classic-browser-script)

* **Host material shaders:** the shader node pack exposes `LiteGraph.Shaders.ShaderContext` so hosts such as WebGLStudio can generate GLSL for their existing material templates. The classic build smoke check exercises this API. [Build and loading guide](docs/development.md#classic-browser-script)

* **`LiteGraph.Hooks.StrictHandled`** (setting, off by default; [decision 0007](agents/memories/decisions/0007-hook-handled-rule.md)): when on, every hook site counts only `true` or `{return_value: true}` as handled. Eight sites accept more today (node `onMouseDown`, `onDblClick`, `onDropItem`, `onDropFile`, `onAddPropertyToPanel`; canvas `onDropItem`, `onShowNodePanel`); `CallbackHandler.handledAt(name, result, legacy)` is their shared rule. See `docs/callbacks.md`.
* **Generated callback tables:** the hook and typed-event tables of `docs/callbacks.md` are generated from the maps in `src/litegraph.d.cts` (`npm run docs:callbacks`, `tools/hook-docs.mjs`), with the handler arguments and event payloads; a test fails when they are stale.
* **Compatibility charter** (`docs/compatibility.md`, linked from `AGENTS.md`): the targets (this library's API and documents, the original LiteGraph API, ComfyUI workflows, WebGLStudio and other hosts), how far each is kept, how each is checked, and the rules for compatibility changes ([decision 0008](agents/memories/decisions/0008-legacy-compatibility-scope.md)).
* **Call scopes** (flows step 4, FLW-01 to FLW-04, FLW-14; [plan](agents/plans/2026-11-25-call-scopes.md), [decision 0009](agents/memories/decisions/0009-call-scopes.md)). Outside `legacy`:
  * Every run belongs to a call scope: a root scope per frame and per outer event, and a child scope per Sequence output, loop iteration (FOR, ForEach, WHILE) and `graph/function` call. `ExecutionEngine.scopeId`, `ExecutionEngine.iterate(node, k, fn)`, and the `branches` declaration.
  * `pure: "volatile"` declares a node that reads time, randomness or outside state: ON_REQUEST by default under `ancestors`, run once per call scope. Declared by `math/rand`, `math/formula` and `basic/time`.
  * A **refresh input** (Inputs menu of an ON_REQUEST node, `ExecutionEngine.addRefreshInput`) runs the node again and restamps its outputs.
  * `checkExecution` reports `volatile-loop-input`: a loop input fed by a volatile ON_REQUEST node.

* **Validated loader for untrusted graphs** (`src/graphloader.js`, plan `agents/plans/2026-11-25-graph-loader.md`, idea X-04): `LiteGraph.validateGraphData(data, {repair, limits, allowType})` checks a serialized graph before any node is constructed and returns `{ok, data, report}`. It bounds node, link, group and definition counts, subgraph and value nesting, string, properties and document sizes and coordinates (settings `LiteGraph.Loader.*`), drops runtime-only fields (private keys, prototype keys, class members, `on…` callbacks, runtime state), reports malformed links, and asks a type hook about every node type. `graph.configureValidated(data, options)` validates and loads, and emits `load-report`. `GraphLoader` is exported with the defaults and `formatReport`.
* **Browser smoke test** (`npm run check:browser`, USE-09): `apps/editor/editor_build.html` in a headless Firefox through WebDriver BiDi, with real pointer and key input. It loads the page and the built bundles, links two nodes by dragging, drags a node, adds a reroute from the link menu and drags it, inserts a node from the search box with Enter, then undoes each step with Ctrl+Z, checking the graph every time; any page error fails it. It needs no npm dependency (Node's built-in `WebSocket`, `tools/browser/firefox-bidi.mjs`) and skips with a message when no Firefox is found (`LG_FIREFOX` picks one, `LG_BROWSER_SMOKE=require` makes it mandatory). The local CI summary shows its count (`browser 9/9`, or `browser skip`).

* **Shared reroute regression:** the browser smoke test reconnects one branch with Shift-drag, checks one-step undo, and reopens the saved workflow.

* **Browser and Node execution parity:** `npm run check:execution-parity` compares saved graphs across stop/start and reopen, including WaitAll state and explicit deferred queue clearing in linked subgraph instances.

## Changed

* **Development builds** go to `.lg/local-build/`. The checked-in bundles serve as a compatibility snapshot and are refreshed at agreed milestones. The full local CI pack check installs the newly built package.

* **Deferred queue clearing:** `graph.stopAsync({dropQueued: true})` and a runner stop request with `dropQueued: true` clear pending actions in the graph and its linked instances.
* **Unavailable execution models:** graphs preserve the requested model on save and stay inspectable with execution paused. `graph.getExecutionBlockReason()` exposes the reason. The Editor gates Play, Step and graph dispatch. The Node runner returns the reason on open or sync and refuses Start. Run `npm run check:execution-parity` to compare both hosts.
* **Opened files are validated:** `graph.load(fileOrUrl, callback)` and the Editor's file drop go through `graph.configureValidated` in repair mode: oversized files are refused, runtime-only fields dropped and malformed links removed, and the Editor shows a notice. The setting `LiteGraph.Loader.OnOpen` (`repair`, `strict`, `off`) picks the mode. The `load()` callback now receives `{ok, error, report}`. `configure()` is unchanged.
* **Runner:** every opened or pushed workflow is validated in strict mode before it is built, with the node-type policy plugged in as the type hook (`typePolicy` in `nodePolicy.js`; `assertAllowedGraph` still runs afterwards). A refusal carries the structured report: `{error, report}` from the graph manager and `{type: "error", data: {message, report}}` on the WebSocket. A workflow that fails its first load now answers the open request with the error instead of crashing the worker.
* **Upgrade note for extension authors: return `true` (or `{return_value: true}`) to mark a hook as handled.** With the setting off, a hook result such as `1` or `{return_value: 1}` that one of the eight lenient sites above counts as handled still works, and logs one warning per hook naming `LiteGraph.Hooks.StrictHandled`. A later release may turn the setting on by default; nothing is removed.
* **Deprecated, logged once per name, no removal date:** `host.cb_handler` (read or assigned), `handler.callbacks_handlers` and `host.callbackhandler_setup()` keep working. Use `registerCallbackHandler`, `onHook`, `unregisterCallbackHandler` and `hasCallbackHandlers` on the host, and `LiteGraph.setDispatchTap` for tracing; `callbackhandler_setup()` needs no replacement. The library no longer uses these names itself (`initialize()` and `setupPlatform()` no longer create the hook registry; it is created when a handler is first registered).
* **Development environment:** Node.js 22 is pinned in `.nvmrc` (`nvm use`); Bun is the preferred script and app runner (`bun run check`, `editor:bun`, `graphrunner:bun`); installs stay on `npm ci` and `package-lock.json`.
* **`no-undef` is an error in `eslint.config.js`:** browser and Node globals come from the `globals` package (new dev dependency, 13.24.0, already in the lock through ESLint), and the scripts in `src/nodes/nodejs_only/` and `src/nodes/libraries/` get the `LiteGraph` script-scope globals. `tools/tests/undeclared-names.test.mjs` now checks that the config keeps the rule on and that `src/` is clean.
* **Pulled values under `ancestors` and the newer models** (call scopes; `legacy` and its golden snapshots unchanged):
  * a deterministic pure node (`pure: true`) keeps its value across frames and calls, and runs again only on newer input data, a property change or a graph edit (it used to run once per frame);
  * volatile and **undeclared** ON_REQUEST nodes run once per call scope, so a loop iteration or a Sequence output gets a fresh value (it used to be once per frame or outer call);
  * `setProperty` inside a call is seen by the next pull in the same call;
  * `options.action_call` is the call scope id (`call_3/7.s1`); Sequence no longer builds ids with `Math.random`, and triggers no longer draw a uuid;
  * a volatile node saved in ALWAYS mode keeps it: no `pure-always` warning, and "Apply the model's node modes" leaves it;
  * the `random-console` example keeps Rand ALWAYS, so the Watch and the log show the compared value.

## Fixed

* **Linked subgraph widgets:** renaming and reordering exposed ports preserves each linked instance’s promoted widget values through commit and reopen.

* **Demo loading:** workflows load even when `graph.load()` has no callback. The Demo menu frames the selected workflow and shows its guide after a successful load.

* A pending graph start now waits for cleanup that begins during node initialization. Host-driven graphs resume once and keep scheduling under the host's control.

* **WaitAll:** pending inputs now use their own instance state. The node can complete another cycle after runtime initialization and resets its pending inputs on completion.

* **`check:types` checked the wrong declarations under `ci:local`:** its temporary consumer had no `package.json`, so when the temporary directory sat inside a checkout (`ci:local` puts `TMPDIR` under `.lg/ci/work/`), TypeScript's package self-reference resolved `@litegraph/litegraph` to that checkout's declarations instead of the commit under test. A run from a checkout on another branch then failed (or passed) for the wrong reason. The consumer now has its own `package.json`.
* **Event flows audit findings 1–4:** ON_REQUEST random, time and state readers were stale across loop iterations and Sequence outputs; a property edit inside one call was not seen; two call ids existed; `graph/function` ran in its caller's scope (see call scopes above).

# 0.18.0-dev.2 (2026-11-23): dev pre-release

This is a pre-release for testers, tagged `v0.18.0-dev.2` on `master` (2026-11-24); nothing is published to npm. It contains everything on `LG/dev`: roadmap Waves 0–7, the flows track, the panels track, the editor examples, the launcher, the node pin and mode numbering 2, and the group UX (sections below, newest first). It supersedes `0.18.0-dev.1`, which was prepared but never tagged; that content is kept below and ships in this release.

**Upgrade notes:**
- **Mode numbering 2:** `LiteGraph.BYPASS` is now 4, as in ComfyUI, and `LiteGraph.ON_REQUEST` moved from 4 to 5 ([decision 0004](agents/memories/decisions/0004-mode-4-bypass.md)).
  - **Code** that uses the constants keeps working; code that writes the number 4 for ON_REQUEST must use `LiteGraph.ON_REQUEST`.
  - **Saved documents** carry `litegraph_modes: 2`, and older ones are renumbered on load:
    - a document with `litegraph_version` (saved since 2026-11-18) has its 4 turned into 5;
    - a document without it is read as ComfyUI does, with 4 meaning BYPASS.
  - **Files from builds older than 2026-11-18:** set `LiteGraph.Compat.UnmarkedMode4` to `"on_request"`, or rewrite them with `node tools/migrate-modes.mjs --unmarked=on_request file.json`.
  - **Older builds** do not know mode 5.
- **Execution model:** new graphs (`new LGraph()` and new editor documents) run under the `ancestors` execution model: an action reaches a node with an `onExecute` at once, and ON_REQUEST inputs are pulled before it. Opt out with `LiteGraph.default_execution_model = "legacy";`. Documents saved without `config.execution` load as `legacy`, and projects that assign a legacy flag get `legacy` automatically.
- **Deprecated legacy flags:** `use_deferred_actions`, `refreshAncestorsOnActions`, `refreshAncestorsOnTriggers`, `ensureUniqueExecutionAndActionCall`, `ensureNodeSingleExecution`, `ensureNodeSingleAction` and `preventAncestorRecalculation` still work for `legacy` documents and log once when assigned. Removal no earlier than 0.20.
- **Hook errors:** a throwing hook handler no longer stops the chain. The other handlers and the default `onX` run, then the first error is rethrown to the caller (Wave 7).
- **`onShowNodePanel` returning `false`** no longer suppresses the built-in node panel; return a truthy value (such as `true`) to replace it.
- **New APIs:** `LiteGraph.events` and the listener options (`onHook`, `once`, `signal`, `"*"`, `priority`, `ctx.listen`); execution models (`graph.setExecutionModel`, `LiteGraph.registerExecutionModel`) and node execution declarations; value types (`LiteGraph.valueTypes`, `registerValueType`) and the panels (`registerPanelEditor`, `registerPanelSection`, `PanelBuilder`).
- **Optional dependencies:** the package has no required dependencies. Network and system integrations are optional, and a missing one is reported with its install command.
- **From 0.18.0-dev.1** (below): subgraphs are saved as definitions (`LiteGraph.subgraph_format = "inline"` for older builds); full bundles no longer turn on `allow_scripts`, debug logging or the editor UX flags; exports list each bundle by path; apps live in `apps/`; some node types were renamed, with automatic replacements on load.

# 0.18.0-dev.2: launcher, node pin and modes, groups, essentials

Plans: `agents/plans/2026-11-23-launcher-and-bun.md`, `agents/plans/2026-11-23-node-pin-modes-exec-slots.md`. Records: `agents/executions/2026-11-24-groups-ux.md`.

## Added

* **Editor starter workflows:** preview all registered types in a selected pack/category without constructing nodes, then insert available nodes in category groups as one transaction. Report setup-sensitive/unsupported types and creation failures; export inventory metadata and refresh from the registry as packs expand. No automatic execution or wiring.
* **Explained essentials:** six new Demo examples (boolean/actions, structured watch, text watch, linked number widget, bypass and slot icons), with collapsible instructions, expected results and settings; editor toolbar controls stay reachable beside playback controls.
* **Automatic Watch display:** opt-in `auto` on canonical `basic/watch`, with declared/observed type feedback and bounded, cycle-aware object previews that do not invoke getters. Existing displays/defaults remain available.
* **Glyph slot labels:** optional `label_icon` and `label_mode`, node and canvas defaults, shared drawing/measurement text, original name/type in socket menus. SVG asset management is deferred.
* **Everyday values:** boolean search aliases, usage, explicit true/false slot feedback and saved-property/widget agreement; linked `basic/const` widgets use the link while preserving their local fallback.
* **Launcher:** `lg.sh` and `lg.bat` run `tools/lg/lg.mjs` on Bun when it is installed, else on Node.js (`LG_RUNTIME` picks one). Commands `start`, `stop`, `restart`, `status`, `open <editor|tester|runner|docs>`, `logs`, `info`, and a coloured menu without arguments. Servers run in the background with a pid record and a log in the git-ignored `.lg/`; ports from `LG_EDITOR_PORT` / `LG_RUNNER_PORT` or `.lg/config.json`. See `docs/getting-started.md#the-launcher`.
* **npm scripts:** `lg`, `editor:bun`, `graphrunner:bun`.
* **Bypass mode** (`LiteGraph.BYPASS`, 4): the node's code does not run.
  * Each data output takes the value of the input whose type fits.
  * Events go on to its event outputs at once.
  * It is valid under every execution model.
  * `ExecutionEngine.passThrough` and `bypassSource` implement it.
* **Exec slot layouts:** the built-in `onTrigger` / `onExecuted` slots can sit on the node edges.
  * Setting `LiteGraph.Node.ExecSlotLayout`: `rows` is the default, as before. `edges` puts them on the line between title and body at both ends; on vertical nodes they go above the pin and at the bottom.
  * Custom layouts use anchors plus offsets (`LiteGraph.registerExecSlotLayout`, `node.exec_slot_layout`).
  * One geometry is used by links, rows, sizes and hit tests: `LGraphNode.getExecSlotPos`, `getSlotDir`, `isExecSlot`.
  * Slot indices never change.
* **Exec slots per execution model:** dropping an event link on a node creates its exec slots under `ancestors` (model rule `exec_slots`).
  * The setting `LiteGraph.Node.ExecSlots` (`auto` / `on` / `off`) overrides the rule, and so does an assigned `LiteGraph.do_add_triggers_slots`.
  * `ExecutionEngine.execSlotsFor(graph)` resolves it.
* **Node pin (the title box):**
  * Core:
    * `LGraphCanvas.drawNodePin`, `isOverNodePin` and the style registry (`LiteGraph.registerNodePinStyle`, setting `LiteGraph.Node.PinStyle`; `classic` is the look of before);
    * `node.last_run_time`;
    * the menu location `"node-pin"` (`LiteGraph.menus.has`), opened by a right-click on the pin, or on the title with `LiteGraph.Node.TitleQuickMenu`, with "More…" for the full menu.
  * The `node_pin` extension:
    * the `modes` style: a shape and colour per mode, run-state rings, a run glow;
    * the quick menu: Mode, Bypass, Mute, Rename, Collapse, Run now, Info;
    * the commands `litegraph.node.setMode`, `toggleBypass` (Ctrl+B), `toggleMute` (Ctrl+M), `collapse`, `run`, `info`.
* **Graph status chip** (`graph_status` extension, setting `LiteGraph.Canvas.GraphStatus`): the execution model and run state on the canvas; a click switches the model or starts and stops the graph.
* **Editor:** the `modes` pin style and the graph status chip are on by default.
* **Mode migration:** `LGraph.migrateModes`, the setting `LiteGraph.Compat.UnmarkedMode4`, and `tools/migrate-modes.mjs` (`--check`, `--unmarked`). The examples and test fixtures are migrated.
* **Group settings:** `LiteGraph.Group.BodyDrag` (`pan` / `move`), `LiteGraph.Group.TitleScale`, `TitleMinPx`, `TitleMaxPx`; `LGraphGroup.opts.toggle_size`, `toggle_max_px`, `toggle_min_px`; `LGraphCanvas.getGroupTitleFontSize`, `getGroupTitleHeight`, `isOverGroupTitle`, `groupPressMoves`. See the guide's Groups section.
* **The editor server serves `/docs`** (the generated API and the reference pages) and resolves its paths from the repository root, so it starts from any working directory.

## Changed

* **ComfyUI interop:**
  * mode 4 imports and exports as native BYPASS instead of NEVER plus `extra.comfy_bypassed`;
  * ON_REQUEST exports as ALWAYS with `litegraph_mode: 5`;
  * an older `litegraph_mode: 4` marker still reads as ON_REQUEST.
* **Groups:**
  * a drag on a group's empty body pans the view; the title bar or Alt+drag moves the group (`LiteGraph.Group.BodyDrag = "move"` for the old behaviour);
  * group titles keep a readable size at every zoom, 12 to 48 px on screen (`LiteGraph.Group.TitleScale` off for the old behaviour);
  * the header toggle looks like the node pin, is at most 14 px on screen, hides when tiny, and the title no longer runs under it.
* **Repository: local CI, GitHub CI off by default.** `npm run ci:local` (`tools/ci/ci.mjs`, also `lg ci`) runs the workflow's steps (`npm ci --ignore-scripts`, `check`, build freshness) in a clean clone of any commit, several refs in parallel, with optional `npm audit`, packed-install, ComfyUI-probe and Bun steps, and writes a proof report (`report.json`, `report.md`, logs with hashes, a `Local-CI: pass <sha> ...` line for commit trailers, git notes and PR comments). `.github/workflows/validate.yml` is kept, its job gated on the repository variable `LG_GITHUB_CI` = `on`; `npm run ci:github -- on|off|status` is the switch. `npm run check:all` (`check` plus `check:fresh`) runs both in the working tree.
* **Bypassed nodes get no `onStart`**, like NEVER nodes. **`checkExecution` skips them.**
* **`LiteGraph.do_add_triggers_slots` is unassigned by default**, so the document's model decides; the editor no longer sets it to false.
  * A type that refuses ON_TRIGGER still gets `onTrigger` when an event link is dropped on it; before, the drop failed silently.
  * Slots made by the helpers carry `exec: "trigger" | "executed"`.

## Fixed

* **Space-bar panning works again.** The key binding lookup threw on the space key (`KeybindingRegistry.fromEvent` gave `" "`, which `normalize` refused), so the canvas never saw it. Space plus a press now pans as a pointer gesture, over nodes and groups too; space plus a move pans as before, and losing focus ends it (state audit N-4).
* **The node menu no longer throws** when exec slots are on and a `getMenuOptions` hook returns its own short list (it set `options[1].disabled`).
* **Node types declared `runtime = "node"` (or `executionEnvironment = "node"`) also run on Bun**, which implements the Node.js APIs they use; before, they were disabled with "cannot run in bun". A `"bun"` declaration still means Bun only. `LGraphNode.runtimeMatches(declared, runtime)` holds the rule.

# 0.18.0-dev.2: editor examples

Audit: `agents/audits/2026-11-23-editor-examples.md`; record: `agents/executions/2026-11-23-editor-examples.md`.

## Changed

* **Every editor example states its execution model** (`config.execution`, `ancestors` except "Stepped accumulate" under `strict` and "Reactive form" under `event`) with the model's node modes applied, nodes at least as large as `computeSize()`, and a note that says what it shows and what to click. Before, all of them loaded as `legacy`.
* **Rewritten examples:** "Node execution modes" (one box per mode, including BYPASS and NEVER, and a note on the models), "WHILE loop", "Event chain reads fresh values" (its variable was never set, so the branch always took false) and "Timer, random and branch" (under `legacy` the logged value was not the one compared). "Copy and paste", "Autoconnect" and the others keep their content, resized and laid out, with notes.
* **New examples:** a **Basics** category (Widgets to Watch, Button, counter and watch, Sequence and branch, FOR loop, WHILE loop, Strings, Objects and JSON) and one example per flow category (Numbers and math for dataflow, Realtime wave, Stepped accumulate, Reactive form).
* **The examples test is stricter** (`tools/tests/examples.test.mjs`): explicit model, modes applied, no `checkExecution()` issue under the document's own model, no node smaller than `computeSize()`, a note in each example, 20 steps plus a press on every Button without errors, outputs snapshotted; and every flow category has an example.

## Fixed

* **A removed `network/websocket` node kept reconnecting** every few seconds (also after loading another document): only the current socket reconnects now.
* **`applyExecutionModelModes()` changes inside subgraph instances were lost on save:** the subgraph definition was written from the registry, unchanged. The instance now counts as edited, so its definition is synced.
* **`basic/jsonparse` did nothing on its `parse` action before the graph ran,** and fired `done` before setting its object output. It now reads the text when the action arrives and sets the object first.
* **`widget/toggle` and `widget/combo` fired their change event before updating their value output,** so under the `event` model (no frames) a Watch triggered by the event showed the old value.
* **`widget/number` showed 0.7 as "1" after loading** (its decimals were only set when the step was edited); **`widget/hslider` output -1** until it had been drawn.
* **Group titles wrapped past the group's right edge and under its header toggle.**
* Debug output removed: `console.warn("DBG", "WidgetButton", ...)` on every button click, a warning per audio input connection, and a `console.warn` on double-clicking a Number widget.

# 0.18.0-dev.2: pre-release fixes

Plan: `agents/plans/2026-11-23-pre-release-0.18.0-dev.2.md`; audit: `agents/audits/2026-11-23-state-audit.md`.

## Fixed

* **The editor turned scripts back on after its presets (D-1):** `apps/editor/js/code.js` set `LiteGraph.allow_scripts = true` after `js/defaults.js`, overriding the `mobile` and `event_based` presets. `js/defaults.js` is now the only place (on for the default page, off for those presets).
* **`apps/editor/editor_event_based.html` did not load (D-2):** it loaded ES modules as classic scripts and a missing jQuery file. It now loads modules like `index.html`, with the `event_based` preset.
* **The generated API docs (`docs/api`) were stale (D-3):** regenerated with `npm run docs`; they now cover every `src/` module and the execution models. The `LGraphCanvas` class comment is attached to the class again, so its page is generated.
* **`graph.triggerInput(name, value)` threw and bypassed the engine (D-5):** it called `onTrigger` on the nodes with that title, a method no bundled node has. It now runs each of them as a trigger does (`doExecute(value)`: model rules, execution state, `node-error`), drops NEVER nodes with `event-dropped` (`mode`), and still calls a node's own `onTrigger` method.
* **Assigning `graph.executionModel` was silently ignored (D-6):** it now calls `setExecutionModel(name)` (one undo step; an unknown name throws).
* **The `o:` and `i:` search filters missed types without `def` slots that were never created (D-8):** such a type is now probed once (`new Class()`, cached per class).
* **`npm run docs` exited 1** on TypeScript-style type expressions: the plugin `docs/jsdoc-ts-types.cjs` turns them into types JSDoc accepts and keeps the original text in the description.

## Added

* **Library badges:** a node waiting for its libraries shows "loading libraries", one whose libraries failed shows "library error" with the message. Setting `LiteGraph.Node.LibraryBadge` (default on).

# 0.18.0-dev.2: panels and widgets

Plan: `agents/plans/2026-11-22-panels-options-node-details.md`.

## Added

* **Value types** (`LiteGraph.valueTypes`, `src/valuetypes.js`): one registry maps each type to its canvas widget, panel editor, default options, coercion, validation, formatting and help, with aliases (`INT`, `FLOAT`, `COMBO`, `COLOR`, …) and base types. Also `LiteGraph.registerValueType` / `getValueType`, and `ctx.valueTypes.register` in extensions.
* **`addWidget` for any value type:** `int`, `float`, `color`, `vec2`/`vec3`/`vec4`, `text`, `resource`, and the ComfyUI-style names. Two new canvas widgets: `ColorWidget` (swatch and colour picker) and `VectorWidget` (one drag field per component).
* **`LGraphCanvas.applyWidgetValue(node, widget, value)`**: the shared widget write path (value-type coercion, callbacks, bound property, history, `widget-changed`).
* **Options panel:** Graph, Canvas and Settings tabs. Canvas options have labels, tooltips and categories (`LGraphCanvas.optionInfo`), host-added options appear under Other, and "Save canvas as defaults" saves to the `LiteGraph.Canvas.Defaults` setting. Every `LiteGraph.settings` definition can now be edited there. Search covers all tabs.
* **Node details panel:**
  - a header and sections: General, Properties (`section`, `order`, `hidden`), Widgets, Inputs, Outputs, Execution, Advanced;
  - an editor that fits each value, with tooltip, description, examples, reset and a modified marker;
  - one undo step per edit, live refresh, and follow selection (`LiteGraph.Panel.FollowSelection`, on in the Editor).
* **Both panels:** search, sorting, a modified-only filter, remembered collapsed sections, a resizable width and a docking side (settings `LiteGraph.Panel.*`).
* **Panel API:** `LiteGraph.registerPanelEditor`, `LiteGraph.registerPanelSection` (also `ctx.panels` in extensions), `PanelBuilder`, `PanelHost`, `defaultPanelEditors`; `createPanel` gains `addRow`, `addSection`, `addTabs`, `addToolbar` and `addNote`.
* `apps/editor/server.js` reads `PORT`.

## Fixed

* A `graph/input` switched to `boolean` drew and behaved as a number widget. A number input reset its value to 0 on every load.
* The node panel inserted the node type and description as HTML. They are now set as text.
* `vec3`, `color`, `text`, `array` and `resource` properties could not be edited in the node panel. `min` and `max` were ignored there.
* The property dialog refused `vec3`, `color`, `int` and the other value types ("unknown type").
* Node panel edits used `beforeChange`/`afterChange` without a transaction. They are now one undo step each, and those hooks still fire.

# 0.18.0-dev.2: Wave 7 (event integration)

Plan: `agents/plans/2026-11-22-event-integration.md`; audit: `agents/audits/2026-11-22-event-handling.md`.

Hooks (CallbackHandler) and typed events now run on one listener core (`ListenerList` in `src/eventtarget.js`). Assigning `onX` callbacks (`node.onExecute = fn`, prototype methods, `LiteGraph.onNodeTypeRegistered = fn`) works exactly as before: it is the default callback of the hook chain. `registerCallbackHandler` still returns a numeric id, and `processCallbackHandlers` returns the same values.

## Changed

* **A throwing hook handler no longer stops the chain.** The remaining handlers and the default `onX` still run, then the first error is rethrown to the caller; later errors are logged. Before, the chain stopped at the throw and the default did not run.
* **Registering a handler during a dispatch takes effect from the next dispatch.** Before, it re-ran earlier handlers, and a handler that registered on every call never returned.
* **Groups and reroutes:** selecting or deselecting one now also fires the canvas `onSelectionChange` hook, as `selection-changed` already did.
* **Ordering changes** (the order golden, `test/hook-order.test.js`, pins the rest; every point that has a hook and a typed event fires the hook chain, then the legacy `onX` in its place, then the event):
  * **The node property dialog** (`showEditPropertyValue`) now fires `node-property-changed` after `onPropertyChanged`, as `setProperty` does; it fired no event before.
  * **The property dialog records its history entry after `onPropertyChanged`, and none when the hook vetoes** (returns `false`). Before, the entry was recorded before the hook, so a vetoed edit left an undo step, and `changed` / `graph-changed` fired before the hook.
* **A vetoable hook that vetoes skips its typed event** (open decision 3): `setProperty` and the property dialog (`onPropertyChanged` → `node-property-changed`), and `connect` (`onConnectInput` / `onConnectOutput` → `link-connected`), which already behaved so. Hooks whose result is not a veto (`onSelectionChange`, `onOpenSubgraph`, `onNodeAdded`, ...) always fire their event.
* **`onShowNodePanel` returning `false` no longer counts as handled:** the built-in node panel opens, as with no result (`openNodePanel` reads the result with `CallbackHandler.valueOf`). Before, any non-null result, `false` included, suppressed it.
* **`selection-changed` always carries `items`** (nodes, groups and reroutes); before, only group and reroute selection set it.
* **Hosts share one hook implementation** (`installHooks`). The handler registry is created when first needed: reading `cb_handler` (still a `CallbackHandler`, still assignable) or registering a handler. Nodes and graphs that nobody hooks no longer allocate one. A dispatch with no handler only calls `onX`: about 4× faster than before (`runStep` on `benchmark.json` about 15% faster). `callbacks_handlers[name]` exists only for names that had a handler registered; before, every dispatched name created an empty entry.

## Added

* `obj.onHook(name, fn, opts)` returns a disposer; `hasCallbackHandlers(name)`; handler options `once` (alias of `call_once`) and `signal` (unregister on abort).
* `CallbackHandler.is(result, value)`, `CallbackHandler.handled(result)` and `CallbackHandler.valueOf(result)` read hook results the way the library does.
* `CallbackHandler.objectOf(result, fallback, arrays)`: the rule of the menu and slot-list hooks (`getMenuOptions`, `getExtraMenuOptions`, `getSlotMenuOptions`, `onGetInputs`, `onGetOutputs`, `onMenuNodeInputs`, `onMenuNodeOutputs`); those sites use it, unchanged in behaviour (`test/hook-results.test.js` pins every result-reading site).
* `CallbackHandler.fireHookThenEvent(owner, name, args, emitter, type, detail, {veto})`: fires a hook and then its typed event in the documented order, skipping the event after a veto.
* **Dispatch tap:** `LiteGraph.setDispatchTap(fn)` calls `fn({owner, name, phase, ms, error})` after every hook dispatch (`phase: "hook"`) and typed event dispatch (`"event"`), for tracing and profiling (a per-node execution trace: `name === "onExecute"`). Unset, a dispatch pays one null check.
* **Typed hook names** in `litegraph.d.cts`: `LiteGraphHooks`, `LGraphHooks`, `LGraphNodeHooks`, `LGraphCanvasHooks`, `LGraphGroupHooks`. `registerCallbackHandler` and `onHook` infer the handler arguments per host; unknown names still compile. `npm run check:types` fails when a hook dispatched in `src/` is not declared.
* **`LiteGraph.events`:** `node-type-registered`, `node-type-replaced`, `node-type-unregistered`, `graph-created`, `canvas-created`.
* Graph events `group-added` and `group-removed`.
* Typed events: a `priority` option, and `"*"` listeners that receive every event of a target.
* Extension context: `ctx.listen(target, name, fn, opts)` registers a hook for hook names (`onX`, `on_x`, `getXMenuOptions`) and a typed listener otherwise; disposed with the extension.
* `onAddPropertyToPanel` and `onShowCustomPanelInfo` (node panel) are hooks too.
* `npm run check:types` also fails when a typed event is emitted but not declared; `blueprint-error`, `link-drag-start` and `link-drag-end` are now declared on the canvas.

## Fixed

* **Dropping on a node without `onDropItem` threw** a TypeError (a `null` hook result was read as an object).
* **Mouse down ran the canvas `onClear` hook** (with `onMouse` as its default); it now runs the `onMouse` hook.
* **A `once` / `call_once` handler could run twice** when a handler dispatched the same name again (hooks and typed events).
* **Removed listeners stayed attached to their `AbortSignal`**, so a long-lived signal kept them alive.

# 0.18.0-dev.2: flows track (node reference, declarations, examples)

Plan: `agents/plans/2026-11-22-flows-reference-examples.md`.

## Changed

* **An ALWAYS node with a connected event output is no longer pulled for its first value** (`ancestors`). Running it inside a pull dropped its events as `refreshing`; it now runs at its turn (audit finding 10).
* **`ancestors/check_subgraph.JSON`:** its root counter was saved in ON_REQUEST mode with connected event outputs. It is now ALWAYS, so the example checks clean and drops no events. The golden tests read frozen copies of their examples (`test/fixtures/golden-examples/`), so their snapshots are unchanged.
* **New constants are ON_REQUEST under `ancestors`:** a new `basic/const`, `boolean`, `string`, `data` or `array` node, like the pure math nodes, runs when a consumer pulls it. `legacy` documents and loaded nodes keep their modes; "Apply the model's node modes" converts an old document.
* **A ticking node is never re-run by a pull:** this covers `math/accumulate` and `math/average`, among others. Before, under the `event` and `step` models, a forced pull from an event re-ran them, so they advanced more than once per step.
* **`node.actionDo(action)` called from host code pulls the node's ON_REQUEST inputs first under `ancestors`**, as a delivered event does. The guide's loop example now calls `loop.actionDo("do")`.

## Added

* **Node reference:** `npm run docs:nodes` (`tools/node-reference.mjs`) writes `docs/nodes/README.md`, one page per pack and `nodes.json` from the registry. The pages are generated locally and git-ignored; committing them is an open decision (D9).
* **`def.usage`** (or a static `usage`): a short how-to for a node type, returned by `getNodeDefinition(type).usage`. The FOR, ForEach, WHILE, IF, Sequence, Timer, Delay and Function nodes have one.
* **Every builtin pack has a `description`**, and every bundled node type has a description. New titles: Spikes, Process info, File read/write/delete/exists/list.
* **Declaration pass:** 36 more node types declare their execution needs (86 of 273 bundled types):
  * pure: the basic constants and conversions, `logic/sequence`, `math/noise`, the math3d nodes;
  * ticks: `math/average`, `tendTo`, `spikes`, `accumulate`, `audio/adsr`, `texture/temporal_smooth`, `linear_avg_smooth`;
  * ON_EVENT by default: `events/once`, `waitAll`, `filter`, `log`, `basic/alert`.

  Volatile nodes (time, random, widgets) stay ALWAYS, with a comment, until FLW-02.
* **Examples library:** `apps/editor/examples/index.json` describes all 34 example files: `id`, `file`, `title`, `description`, `category`, `profile`, `flow`, `tags`, `packs`, `level`, plus `needs` for network and audio. The editor's Demo menu is built from it, with one group per category (flows, subgraphs, editor and widgets, audio, graphics, network); `wip` examples are hidden. The example files keep their paths.
* **`LiteGraph.packs.listTemplates()`:** the templates of the active packs (manifest `templates[]`, with a `url` or inline `data`). The Demo menu lists them in their category.
* **Examples test** (`tools/tests/examples.test.mjs`): every non-wip example loads without missing nodes and checks clean under `ancestors` after the model's modes are applied. It runs 5 steps without errors or dropped events, and its link data matches `tools/fixtures/examples-outputs.json`. Network and audio examples load and check only.
* **Catalog test** (`tools/tests/node-catalog.test.mjs`): every bundled type is created (browser types with jsdom, Web Audio and WebGL stand-ins), described, in a described pack, and listed once in the reference.

# 0.18.0-dev.2: Wave 6 (events and execution models)

Plan: `agents/plans/2026-11-22-events-execution.md`.

## Changed

* **New graphs run under the `ancestors` execution model.** A graph created in code (`new LGraph()`) or a new document in the editor delivers actions immediately and pulls ON_REQUEST data before them. **The one behaviour change:** an action reaches a node that has an `onExecute` at once, not at its next turn in the step. Opt out with one line: `LiteGraph.default_execution_model = "legacy";`. Projects that assign any legacy flag (`use_deferred_actions`, `refreshAncestorsOnActions`, …) get `legacy` automatically.
* **Editor pages** set `LiteGraph.default_execution_model = "ancestors"` instead of assigning the legacy flags (`js/defaults.js` and its `debug`, `mobile` and `event_based` presets).
* **Documents keep their behaviour:** a document saved without `config.execution` loads as `legacy` and is saved without the field. New documents save the model they run under.

## Deprecated

* **The legacy execution flags** `use_deferred_actions`, `refreshAncestorsOnActions`, `refreshAncestorsOnTriggers`, `ensureUniqueExecutionAndActionCall`, `ensureNodeSingleExecution`, `ensureNodeSingleAction` and `preventAncestorRecalculation`: still readable and writable, used by `legacy` documents; each logs once when assigned, naming its replacement model. Removal no earlier than 0.20.

## Added

* **Execution models** (`src/execution.js`): `ancestors`, `step`, `strict`, `event` and `legacy`, chosen per document in `config.execution`. `graph.executionModel`, `graph.setExecutionModel(name)` (one undo step), `LiteGraph.registerExecutionModel(name, rules)`, `getExecutionModel`, `listExecutionModels`, `LiteGraph.ExecutionEngine`.
* **`event-dropped {node, path, reason, setting?, message}`** on the root graph for every refused event (`reentry`, `refreshing`, `no-handler`, `mode`, `stopped-queue`, `max-passes`, `max-depth`, `cycle`, `once-per-frame`), plus one warning per node and reason.
* Settings `LiteGraph.Execution.MaxEventDepth` (256) and `LiteGraph.Execution.MaxEventPasses` (64, was a fixed 64 in the function node); reaching either is reported and names the setting.
* `graph.stop({dropQueued: true})` clears actions waiting for deferred delivery.
* **Node execution declarations:** `static def.execution` (or `LiteGraph.declareNodeExecution(types, decl)`) with `models`, `modes`, `default_mode`, `emit: "immediate"`, `ticks`, `pure`, `loop`, `immediate_inputs`; read through `getNodeDefinition(type).execution`. The events, logic, base, math and strings packs and `graph/function` declare theirs.
* **Mode restrictions:** `changeMode`, the node panel, the Mode menu and the group's "Mode for all nodes" refuse modes a type declares invalid (Timer and Delay: Always or Never; TriggerEvent: not On Request). The message names `LiteGraph.Execution.AllowAnyMode`, which lifts it; a group change lists the nodes it skipped. `LiteGraph.getValidNodeModes(node)`.
* **New nodes get the model's default mode** when their type declares one (pure math, logic and string nodes are On Request under `ancestors`; loops On Event). Loaded nodes keep their modes; `graph.applyExecutionModelModes()` applies the defaults in one undo step.
* **`graph.checkExecution()`**, `execution-check {report}` after a load, and an execution badge (setting `LiteGraph.Node.ExecutionBadge`, on in the Editor).
* FOR, ForEach and WHILE have a `completed` output.
* **Graph info:** the canvas menu's "Options (execution: <model>)" (with `LiteGraph.showCanvasOptions`, on in the Editor) opens the Options panel with an "Execution model" combo (one undo step) and an optional "Apply the model's node modes (N)" button (one more undo step).
* **Execution state for event runs:** a node run by an action, a trigger or a pull reports `running` then `done`, once per change. The runner page draws the streamed `execution_state` on the open workflow and keeps it per workflow.

## Fixed

* **Errors in event chains are reported (B9):** an action, trigger or execution that throws outside a step emits `node-error {error, node, path}` on the root graph and sets the failing node's execution state to `error`, as `runStep` does. The error is still rethrown to the caller.
* **`onStart` reaches every node that can run (B10),** not only ALWAYS nodes. NEVER nodes still get none.
* **Inner graphs share their parent's clock (B13):** a subgraph's `starttime` is the root's, so `getTime()`-based nodes inside agree with the outside, and the first inner step no longer measures from the clock origin.
* **ForEach `break` stops the loop (B5),** and ForEach no longer reads its `do` action input as data.
* **Payload and call options are forwarded (B15)** by WaitAll (the completing event's payload), Semaphore, Once and Stepper. Sequence no longer changes its caller's `options` object.
* **Six `html/*` nodes start in ON_EVENT mode (B11)** (`event_listener`, `event_listener_remove`, `create_element`, `append_child`, `remove_element`, `apply_element_css`); they set the undefined `LiteGraph.ON_ACTION` and so ran every step.
* **Loops and Sequence under deferred models (B1, B2, B4, B5):** FOR, ForEach, WHILE and Sequence deliver their events immediately in every model but `legacy`, so the body sees each index, WHILE stops on its condition and Sequence keeps its slot order; `break` reaches a running loop. A WHILE stopped by `properties.cycleLimit` reports it.
* **Switch and IF no longer fire on every step (B14):** `events/switch` fires when its selection changes; `logic/IF` in ALWAYS mode branches when its condition changes (triggered, it always branches).
* **DataStore stores the input value at the time of the event (B15).**
* **Subgraph nodes in any mode deliver inner events (B6)** under the `step` and `strict` models (and `ancestors` / `event`, which deliver immediately); events entering a subgraph see fresh interface data.
* A forced pull (`getInputData(slot, true, true)`) no longer logs a "CHECK THIS" warning on every call; the unused `LiteGraph.allowMultiOutputForEvents` flag is gone (B16; `allow_multi_output_for_events` is the real one).

# 0.18.0-dev.1 (2026-11-22): never tagged, superseded by 0.18.0-dev.2

This pre-release was prepared but never pushed or tagged; its content ships in 0.18.0-dev.2. It contains roadmap Waves 0–5 (sections below, newest first):
- the runner lockdown;
- the platform layer;
- authoring ports from the MIT standalone;
- the subgraph system;
- packs and the workspace;
- packaging and the apps layout.

**Upgrade notes:**
- **Saved documents:** subgraphs are saved as ComfyUI-style definitions (`LiteGraph.subgraph_format = "definitions"`). Set `"inline"` if older builds must read the files.
- **Full bundles:** they no longer enable `LiteGraph.allow_scripts`, debug logging or the editor's UX flags. Set them yourself if you relied on them.
- **Dependencies:** the package has no required dependencies. Network and system integrations are optional, and a missing one is reported with its install command.
- **Exports:** they list each bundle by its path; the `./build/*` wildcards are gone.
- **Apps:** they live in `apps/`. Old URLs and the old runner path keep working.
- **Node types:** some were renamed (watch nodes, `network/server/*`). Old documents load through automatic replacements.

# 0.18.0-dev.1: Wave 5 and pre-release fixes

## Changed

* **Apps:**
  * The editor, tester and runner moved to `apps/editor`, `apps/tester` and `apps/runner`. Old URLs (`/editor/…`, `/editor_tester/…`) and `node headless/graphrunner/server/index.js` keep working.
  * Third-party browser libraries moved to `vendor/`.
  * The editor pages share one defaults module (`js/defaults.js?preset=…`).
* **Runner:** old type prefixes in `RUNNER_ALLOW_TYPES` / `RUNNER_DENY_TYPES` cover exactly the types they covered before the catalog cleanup.

* **Packaging:**
  * The package has no required dependencies. Network and system integrations (`socket.io`, `socket.io-client`, `ws`, `osc-js`, `ps-list`, `diskusage`, `node-os-utils`, `node-windows`, `chalk`, `node-fetch`) are `optionalDependencies`. A node that needs a missing one names it and the install command.
  * Exports list each bundle by its path; the `./build/*` and `./build_node/*` wildcards are gone.
* **Full builds no longer include the editor's debug defaults:** script evaluation (`LiteGraph.allow_scripts`), debug logging and the editor UX flags stay at the library defaults. Set them yourself if you relied on them.
* Ctrl+drag on a group's title moves the group without its nodes; Ctrl on the group body still box-selects.

## Added

* "Insert subgraph › From file…" (`canvas.pickBlueprintFile`).
* `npm run check:fresh`; CI fails on stale committed builds.
* Docs: `docs/getting-started.md`, `docs/architecture.md`.

## Fixed

* Runtime dependency advisories (12, 10 of them high) are resolved: `engine.io`, `engine.io-client`, `socket.io-adapter`, `socket.io-parser`, nested `ws`, `brace-expansion`, `cross-spawn`, `js-cookie`.

# 0.18.0-dev.1: Wave 4e, catalog and boundaries

## Changed

* One watch node: `basic/watch` with a `display` property (`value`, `text`, `tree`); `basic/watch_advanced` and `watch/value` load as it.
* Network and process type names: servers under `network/server/*`, `network/socketio`, `sys/processInfo`; the old names load through automatic replacement mappings, and the runner's `RUNNER_ALLOW_TYPES` / `RUNNER_DENY_TYPES` still accept them.
* Converting to a subgraph and unpacking keep reroutes on both sides of the boundary.
* A node replacement keeps the node's size (grown if the new type needs more room).

## Removed

* `src/nodes/jquery.js` (never in a build); `jquery/select` is offered as `html/dom_selector`.

## Fixed

* A document whose missing types were all replaced automatically no longer reports a load error (`configure` returned true, so the runner refused it).

# 0.18.0-dev.1: Wave 4d, layout and palette

## Added

* `graph.autoLayout({engine, nodes, direction, spacing})`: one undo step; engines in `LiteGraph.layout` (`dagre`, loaded on demand; `layered`, built in; `LayoutRegistry.elkEngine` for elkjs); setting `LiteGraph.Layout.Engine`; command `litegraph.layout.auto` in the canvas menu.
* `LiteGraph.palette` (`NodePalette`): groups by pack and category, search, favourites (`LiteGraph.Palette.Favorites`), recent types, previews, `insert`; dropping `LGraphCanvas.NODE_DRAG_MIME` data on the canvas inserts a node.
* The Editor's node palette panel ("Nodes" button, `NodePalettePanel`, setting `LiteGraph.Editor.Palette`).
* Development dependency `@dagrejs/dagre` 3.1.3 (MIT) for the Node layout test; the library is registered as an optional LibraryManager library.

# 0.18.0-dev.1: Wave 4c, links and view

## Added

* `RenderLink`, link routers (`LiteGraph.linkRouters`, `canvas.link_router`; "spline", "linear", "straight" built in) and link styles (`LiteGraph.linkStyles`, setting `LiteGraph.Canvas.LinkStyles`: `spotlight`, `dim-by-type`, `hidden`, `labelled`; `LiteGraph.Canvas.HiddenLinkTypes`).
* `MiniMap` (`canvas.showMinimap` / `hideMinimap` / `toggleMinimap`) with decoration layers, redrawn on events only.
* The `view_tools` extension: `litegraph.canvas.toggleMinimap` (Alt+M, setting `LiteGraph.Canvas.Minimap`) and `litegraph.links.spotlight` / `dimByType` / `labels` / `hidden`, also in the canvas menu.
* `DragAndScale.unbindEvents()`.

## Changed

* `renderLink` draws through the active router and styles; the three render modes draw the same paths as before. Hidden links are not hit-testable.
* Panning the canvas is a `CanvasPointer` gesture.

# 0.18.0-dev.1: Wave 4b, workspace state and execution

## Added

* `graph-changed {kind, kinds, action, revision}` (one per recorded change, code edits coalesced; bubbles from subgraphs with kind `subgraph`) and the canvas event `viewport-changed`.
* `graph.isModified`, `markSaved()`, `markModified()` and `modified-changed`; the Editor shows "• modified".
* Draft autosave in the Editor (`DraftAutosave`, settings `LiteGraph.Editor.Autosave` / `AutosaveDelay`) with a restore offer after a reload.
* The execution-state protocol `LiteGraph.ExecutionState` (v1), `graph.reportExecutionState`, `graph.applyExecutionState`, `node.reportProgress`, `node.setExecutionStatus`, the `execution-state` event; the runner broadcasts `execution_state`.
* Canvas overlays for node status, progress and errors (setting `LiteGraph.Canvas.ExecutionOverlays`); node and definition `icon` drawn before the title (`drawNodeTitleText`).

## Changed

* A widget bound to a property writes the property before the change is recorded, so the history entry includes it.

# 0.18.0-dev.1: Wave 4a, packs and missing nodes

## Added

* `LiteGraph.packs` (`PackRegistry`): pack manifests (`id`, `version`, `requires.litegraph`, `nodes`, `extensions`, `libraries`, …), attribution of node types registered in a pack's `setup`, an index of known packs that are not installed, version ranges, and the settings `LiteGraph.Packs.AllowIncompatible` and `LiteGraph.Packs.Disabled`. `getNodeDefinition(type).pack`.
* Built-in node files declare builtin packs `litegraph/<family>`.
* Provenance stamping: `properties.pack` / `properties.pack_ver` on new nodes of non-builtin packs (setting `LiteGraph.Packs.Stamp`).
* `graph.getMissingNodes()` and the `missing-nodes` event; placeholders show their missing type as the title.
* `LiteGraph.registerNodeReplacement(mapping)`, `graph.replaceNode(node, mapping)` and `graph.replaceNodes()` (one undo step); `auto` mappings apply while loading (setting `LiteGraph.Packs.AutoReplace`); `node-replaced` event.
* The `node_packs` extension: the missing-nodes panel (opened by the Editor after a load), commands `litegraph.nodes.showMissing`, `litegraph.nodes.replaceMissing`, `litegraph.nodes.replace`, and "Replace with …" in the node menu.

## Changed

* The runner checks the type an automatic replacement loads as against its denylist (`assertAllowedGraph(..., {replacedType})`).

# 0.18.0-dev.1: Wave 3c, components and blueprints

## Added

* `LiteGraph.registerSubgraphType(type, definition, options)`: subgraph components as node types, with an "update" badge, `updateFromSource` and the command `litegraph.subgraph.updateFromSource` for newer registered revisions.
* `graph.insertDefinition(definition | id, {pos, linked, definitions})` and `graph.insertBlueprint(json)`; "Insert subgraph" in the canvas menu.
* 43 subgraph acceptance tests adapted from the MIT Comfy-Org/litegraph.js standalone.

## Fixed

* Loaded subgraph definitions with empty `linkIds` or without `version`, `name`, `widgets` or IO boxes are completed on load.

# 0.18.0-dev.1: Wave 3b, subgraph authoring

## Added

* A clickable subgraph breadcrumb (`closeSubgraphTo`, `getBreadcrumb`, `getBreadcrumbAt`).
* The `subgraph_tools` extension: `litegraph.subgraph.open/close/closeAll/convert/unpack/makeUnique/removeUnusedDefinitions`.
* Interface editing: "Add subgraph input/output" from a link release (`exposeSlot`), "Move up/down in the interface" (`moveInterfaceSlot`), and refusal of duplicate interface names.
* Promoted widgets: `promoteWidget` / `unpromoteWidget` / `isWidgetPromoted` and the matching node menu entries. Values belong to each instance, and ComfyUI `widgets_values` load into them.
* `node.getPath()`, `graph.resolvePath(path)`, and `path` in `node-error` events.

## Changed

* Leaving a subgraph on the canvas commits it only after an edit.

## Fixed

* `node-error` named no node (`node` was `false`); it now names the innermost failing node, also from inside subgraphs.
* The subgraph path at the top of the canvas never showed.

# 0.18.0-dev.1: Wave 3a, subgraph definitions

## Added

* Subgraph definitions in the ComfyUI form: `definitions.subgraphs`, interface links through `-10`/`-20`, stable slot ids. `SubgraphDefs` converts documents (pure JSON).
* `graph.subgraphs` (the definition registry), `graph.rootGraph`, `graph.serialize({format})`, `LiteGraph.subgraph_format` and `LiteGraph.subgraph_max_depth`.
* Linked subgraph instances: `commitDefinition` (leaving a subgraph on the canvas commits it), `refreshFromDefinition`, `makeUnique` ("Make unique" in the node menu), the setting `LiteGraph.Subgraph.PasteLinked`, and the graph events `subgraph-definition-changed` / `subgraph-forked`.
* `graph/function` rebuilt: it calls a definition (`call` / `done`), keeps its own state and passes events through. Older documents migrate.

## Changed

* Documents are saved with subgraphs as definitions by default (`LiteGraph.subgraph_format = "definitions"`). Set it to `"inline"` for readers older than this release.
* Subgraph instances keep stored fields they do not model, such as ComfyUI's `widgets_values`.
* ComfyUI export writes subgraphs as definitions and maps modes inside them. Documents written by this runtime are no longer detected as ComfyUI workflows.
* The runner's node policy checks every subgraph definition, used or not.

## Fixed

* Opening a subgraph in `editor_build.html` threw (`attachCanvas` refused the editor's canvas).

## Removed

* `input.hard_coded_value` / `output.hard_coded_output`, only used by the old function node.

# 0.18.0-dev.1: Wave 2b, links and pointer

## Added

* Link dragging:
  * A link dropped on a node body connects to the highlighted compatible slot, a free one first (`LiteGraph.snap_link_to_slot`).
  * The canvas events `link-drag-start` and `link-drag-end` (`outcome`: connected, rejected, dropped, cancelled).
  * Shift-drag from a reroute starts a new link routed through it. Dragging a link's center marker moves the link.
  * `canvas.showLinkReleaseAction(action, dropped, e)`.
* The `quick_connect` extension: the settings `LiteGraph.LinkRelease.Action` / `ShiftAction`, and the command `litegraph.link.chainSelection`.
* Node, group, reroute and link drags are `CanvasPointer` gestures, one undo step per drag. Selected reroutes move with the selection.
* Floating reroutes:
  * ComfyUI `floatingLinks` are modelled (`graph.floating_links`).
  * Removing a routed link keeps its reroutes on the remaining end (`LiteGraph.keep_floating_reroutes`).
  * `graph.routeLink(link, parentId)`.
* Node badges (`LiteGraph.nodeBadges`, `node.badges`; id, source and lifecycle badges behind settings) and title buttons (`node.addTitleButton`, `onTitleButtonClick`).
* Group header toggle: mutes or unmutes the group's nodes (`LiteGraph.Group.HeaderToggle`).

## Fixes

* Pressing an already selected node dropped the rest of the selection (or toggled the node off with Shift), so a multi-selection could not be dragged.
* Clicking a reroute or a group title selected it, then cleared the selection on release.
* Reroute drags lost the movement inside the click tolerance.
* The group corner handle did not work when the canvas options omitted its size.

# 0.18.0-dev.1: Wave 2a, authoring operations

## Added

* `LGraph.convertToSubgraph(nodes)` and `LGraph.unpackSubgraph(node)` (B2, B3):
  * Conversion creates one input per outside source and one output per inside source. Event links become event ports, and internal links are kept.
  * Unpack bridges links that pass straight through.
  * Each is one undo step, and a failed conversion is rolled back.
  * The node menu offers "Convert to subgraph" and "Unpack subgraph"; the canvas menu offers "Convert selection to subgraph".
* Groups:
  * `LGraphGroup.resizeTo(items, padding)`, `fitToContents()` and `setNodesMode(mode)`.
  * The group menu offers "Fit to contents" and "Mode for all nodes".
  * `canvas.groupSelected()` wraps the selection in a group; it is in the canvas menu and on Ctrl+G.
* Clipboard fragments:
  * `canvas.serializeSelection()` captures the nodes, their links, reroute chains and the selected groups.
  * `canvas.insertFragment(fragment, pos, {select, connectUnselected})` inserts a fragment as one undo step, with fresh ids.
  * Copy and paste keep groups and reroutes. Ctrl+Shift+V reconnects inputs from unselected nodes.
* Node search (`LiteGraph.nodeSearch`, `src/nodesearch.js`):
  * Results are ranked.
  * Filters: `i:`, `o:`, `c:`, `s:`.
  * A definition-filter registry. Deprecated nodes are hidden unless `LiteGraph.Search.ShowDeprecated` is on.

## Fixes

* `Subgraph.buildFromNodes` threw, and "Convert to subgraph" left an empty subgraph node behind.
* Copying marked nodes with a `_relative_id` that was never cleared. A node left over from an earlier copy could then be treated as part of a later selection.
* `registerNodeAndSlotType` stored `undefined` when it was given a class or a type string.
* "Add Group" can now be undone.

# 0.18.0-dev.1: Wave 1, platform layer

## Added

* Widget classes (`src/widgets.js`):
  * `BaseWidget` with Button, Toggle, Slider, Number, Combo and Text widgets; `LiteGraph.registerWidgetType` adds custom types.
  * `addWidget` returns class instances. Plain-object widgets and custom `draw`/`mouse` widgets keep working.
* Widget inputs:
  * `node.addWidgetInput(widget)`, or `addWidget(..., {socket: true})`, puts the input on the widget's row. While it is linked the widget is disabled, and `node.getWidgetValue(name)` returns the link's value.
  * Dropping a link anywhere on the row connects it.
* Unified selection:
  * `canvas.selectedItems` covers nodes, groups and reroutes.
  * `selectItem`, `deselectItem` and `isItemSelected` manage it; `moveSelected` and `deleteSelected` are one undo step each.
  * Clicking a group title or a reroute selects it. Rectangle selection, Delete and the keyboard moves include groups and reroutes.
* `CanvasPointer` gesture handlers (`onClick`, `onDoubleClick`, `onDragStart`, `onDrag`, `onDragEnd`, `finally`). Reroute dragging uses them.
* `LiteGraph.menus`: canvas and node context-menu contributions. Extensions get `menus` and `ctx.onEvent`.
* `LiteGraph.persistPlatformState(storage)`: settings and user key bindings survive reloads. The Editor turns it on unless `skip_persistence` is set.
* `LibraryManager.describeLibraries()` and `probeLibraries()`.
* Typed events: `link-connected`, `link-removed`, `node-property-changed`, `widget-changed`, `execution-step`, `node-error` and `selection-changed`.

* `LiteGraph.commands` (CommandRegistry): named operations with `when()`. A command marked `mutatesGraph` runs in `graph.transact()`, so it is one undo step.
* `LiteGraph.keybindings` (KeybindingRegistry): default, user and unset layers. Text entry is ignored. `LGraphCanvas.processKey` runs bound combos first.
* `LiteGraph.settings` (SettingsRegistry): declared settings with defaults, migrations, `onChange`, binding onto existing flags, and a storage adapter (`SettingsRegistry.localStorageAdapter`).
* `LiteGraph.registerExtension(def)` / `LiteGraph.extensions`: everything an extension registers (commands, bindings, settings, hooks) is removed by the returned disposer. It also has a disabled list, `requires`, and per-canvas hooks through `onCanvas`.
* Node definitions:
  * `LiteGraph.getNodeDefinition(type)` / `listNodeDefinitions(filter)`, built from an optional `static def` plus the classic statics. They are readable without creating a node.
  * `LiteGraph.declareCapabilities(selector, caps)`, `getRuntimeCapabilities`, `getMissingCapabilities`, `isNodeTypeSupported`. Every node family declares what it needs: webgl, audio, midi, dom, node, sys or network.

## Changed

* The renamer, autoconnect and keyboard_helper extensions are built on commands and key bindings. A keyboard move or a rename is one undo step, and autoconnect switches itself off after one click. The `registerExtension_*` helpers remain.
* The search box matches titles, aliases and descriptions as well as the type.

## Fixes

* Number entry no longer runs `eval()` on the typed text. A regex was supposed to guard it, but it let `1;alert(1)` through. A small arithmetic parser replaces it.
* Text widgets reported their old value as the new one, and toggles reported no previous value. Both now report the right values.
* `SettingsRegistry.setStorage` now reports changed values to `onChange`.
* A widget gesture (click, or a drag until pointer up) is one undo step, instead of one full-graph snapshot per value change.
* Inserting a node from the search box can be undone, also when nothing gets connected.
* Dragging a group by whole units is recorded in history.
* The canvas receiving key events becomes `LGraphCanvas.active_canvas`, and `prompt()` uses its own canvas. F2 and Shift+→ no longer fail before the first pointer input.
* Runner (found in the Wave 0 review): script nodes are disabled unless `RUNNER_ALLOW_SYS=1`, `geometry/eval` is refused, and the Host check accepts IPv6 `HOST` and default-port origins.

# 0.18.0-dev.1: Wave 0, safety and correctness

## Security

* Graph runner: the WebSocket accepts only same-origin browser pages (Origin check) and the runner's own host names (Host check against DNS rebinding); HTTP requests with a foreign Host get 403. Extra names: `RUNNER_ALLOWED_HOSTS`.
* Graph runner: node types that run commands, read, write or delete files (`sys/fileRead`, `sys/fileWrite`, `sys/fileDelete`), control processes/services, open listening network servers (WebSocket, Socket.IO, OSC, UDP), or load remote libraries are refused at any subgraph depth unless `RUNNER_ALLOW_SYS=1`. `RUNNER_ALLOW_TYPES` allows chosen types, prefixes or families again (e.g. `@outbound,sys/fileRead`); `RUNNER_DENY_TYPES` adds more.
* Graph runner: the rest of decision D1 is denied by default too, in named families: `@host-read` (`sys/fileList`, `sys/fileExists`, `sys/processList`, `sys/serviceList`, `sys/info`, `server/process/NodeProcessInfo`, besides `sys/fileRead`), `@outbound` (`network/httprequest`, `network/websocket`, `network/SocketIO`, `network/webrtc`, `basic/file`) and `@databases` (`mysql/*`). Refusals suggest the family, the startup log shows each family's state, and an unknown family stops the runner with the list of valid ones.
* Graph runner: script nodes (`math/formula`, `basic/script`, `objects/evaluate`) no longer evaluate code (`LiteGraph.allow_scripts` is off) unless `RUNNER_ALLOW_SCRIPTS=1` (or `RUNNER_ALLOW_SYS=1`); a workflow that contains them gets a note in the runner log saying so. `geometry/eval` is refused.
* Graph runner: every refusal says how to allow it. A refused workflow lists all its refused types with a ready `RUNNER_ALLOW_TYPES=…` value; refused hosts and origins name `RUNNER_ALLOWED_HOSTS` / `RUNNER_ALLOWED_ORIGINS`; the active policy is logged at startup.
* Graph runner: `RUNNER_ALLOWED_ORIGINS` lets chosen pages (e.g. the editor at `http://127.0.0.1:8000`) open the WebSocket.
* LibraryManager: `allowAnyPackageSpec` lets `npmInstall` take git, URL and path specs from trusted sources; specs starting with `-` (npm flags) and, on Windows, shell metacharacters stay refused.
* Graph runner: IPv6 `HOST`/`RUNNER_ALLOWED_HOSTS` entries without brackets are accepted, and an Origin matches a Host that spells out the default port.
* LibraryManager: `npmInstall` runs without a shell and only accepts plain package specs; remote server scripts (`server.remote`) are refused unless `allowServerRemoteCode` is set, because `vm` is not a sandbox.
* `ws` raised to 8.22.1.

## Fixes

* CallbackHandler: `stop_replication` also stops the default callback; `result_priority` works; `is_default` handlers are skipped by `prevent_default`; `call_once` handlers run exactly once.
* LGraphCanvas: the constructor no longer replaces its CallbackHandler halfway through (handlers registered during construction were lost).
* LGraphCanvas: `getTopGraph()` no longer throws before a subgraph was opened; closing a subgraph restores the parent view; `setCanvas` moves listeners to the new element; the canvas is focusable (`tabIndex`); a stop/start no longer leaves two render loops.
* Search box: a failed insertion still closes its change (`afterChange`), and its refresh timer is cleared on close.
* LGraphGroup: `getBounding` returns the group rectangle, so nested groups are found and move with their parent; a group is no longer its own child.
* `LibraryManager.waitAllLibrariesLoaded()` rejects on failure or timeout instead of polling forever.
* `LiteGraph.VERSION` now equals the package version; `build.py --update-version` matches the class field and accepts `--patch`.

## Added

* `LGraphCanvas.dispose()`: stops rendering, detaches the graph, unbinds listeners; used by the editor's mini-window and multiview.
* `LGraph.validateLinks({repair})`: reports and repairs inconsistent link tables and slot references.

## Removed

* `server.js` (unused static server on all interfaces), the unused runner `server/logger.js`, `.eslintignore`, and the unbuilt `extensions/options_panel.js`.

# For 0.8.x "The Middle Class":

## Non-Breaking

* Replacing/revising alot of old event handler code
* Cleaned up alot of loops and condition logic
* Fixed over 400 linting errors

## Breaking

* Replaced the IIFE with ES6 modules
* Replaced ES5 classes with ES6 ones
* Replaced LiteGraph.*class* with just *class*
* SubgraphOutput's location on screen is glitched

# For 0.9.x "On Lint Bunnies":

## Non-Breaking

* Fixed multiscreen
* Fixed fullscreen close button
* Fixed low FPS handling
* Fixed dialog CSS mistake
* HttpRequestNode input is acknowledged
* Fix links sometimes not being correct when copy pasting nodes
* Added favicon
* Fixed SubgraphOutput location glitch
* ESLint down to 24 errors so far

## Breaking

* Removed LiteGraph.closeAllContextMenus in favor of ContextMenu.closeAll()
* Removed LiteGraph.pointerAddListener in favor of addEventListener()
* Removed LiteGraph.pointerRemoveListener in favor of removeEventListener()
* Removed some unused/blank methods
* Removed Mesh.compile in favor of Mesh.upload

* Removed LiteGraph.pointerevents_method
* that was a property ("mouse"|"pointer") intended for retrocompatibility moving towards verified stable
* used trickly like : e.type == LiteGraph.pointerevents_method+"down" : mousedown pointerdown
* ? what does this break ?

* All mouse events are now *pointer* events

# For 0.10.x/master

## Breaking

* Integrated Atlasan's fork

- Small nodes: configurable title truncation/reveal, content width threshold and widget bounds; per-canvas resize minimum supports opting into `[0, 0]` while retaining the default minimum.
