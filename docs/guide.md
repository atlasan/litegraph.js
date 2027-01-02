# Guide

How to use the library. For the API reference, see [api/](api/index.html) (generated). For hooks, see [callbacks.md](callbacks.md). For every setting, with its values and tooltip, see [settings.md](settings.md) (generated). For setup and contracts, see [development.md](development.md).

## The pieces

| Class | Role |
|---|---|
| `LGraph` | The container: nodes, links, groups, reroutes; execution; serialization; undo |
| `LGraphNode` | Base of every node. Registration copies its methods onto your class, so you do not have to extend it |
| `LGraphCanvas` | Draws a graph on a `<canvas>` and handles interaction |
| `Editor` | Optional shell around a canvas: buttons, live mode, multiview (full builds) |

## Getting started

```html
<link rel="stylesheet" href="css/litegraph.css">
<canvas id="c" width="1024" height="720"></canvas>
<script type="module">
  import { LiteGraph, LGraph, LGraphCanvas } from "./build/litegraph.js";
  const graph = new LGraph();
  new LGraphCanvas("#c", graph);
  const a = LiteGraph.createNode("basic/const");
  const b = LiteGraph.createNode("basic/watch");
  graph.add(a); graph.add(b);
  a.connect(0, b, 0);
  graph.start();
</script>
```

Bundles initialize themselves. If you import from `src/`, call `LiteGraph.initialize()` after the classes load. Node.js usage is covered in [development.md](development.md#entry-points).

## Defining a node

```js
class Sum {
  static title = "Sum";
  static def = { description: "Adds two numbers", search_aliases: ["add", "plus"] };
  constructor() {
    this.addInput("A", "number");
    this.addInput("B", "number");
    this.addOutput("A+B", "number");
  }
  onExecute() {
    this.setOutputData(0, (this.getInputData(0) ?? 0) + (this.getInputData(1) ?? 0));
  }
}
LiteGraph.registerNodeType("math/my_sum", Sum);
```

- **`static def`** feeds the search box and `LiteGraph.getNodeDefinition(type)`. It accepts `display_name`, `description`, `usage` (a short how-to), `category`, `search_aliases`, `tags`, `keywords`, `capabilities`, `deprecated`, `experimental`, `hidden`, `inputs`, `outputs`, `properties`, `family`, `examples`, `dynamic` and `execution`. A definition is read without creating a node; undeclared slots and properties are `null` in it.
- **Search tags and keywords:** `tags` are short labels shown in search results; `keywords` are hidden synonyms (`keywords: ["join", "append"]`). Both are lower-cased. A definition's `tags` also include its pack's `tags` (pack manifest field) and derived tags: `pure`, `volatile`, `ticks`, `loop` and `branches` from `execution`, and `event` when a declared slot carries events. `LiteGraph.declareNodeSearch(types, {tags, keywords, common})` adds them to registered types without editing the classes, for example wrapped functions or another pack's nodes.
- **Basic nodes:** `common` says how basic a node is for search: `1` for a primitive (Const Number, Variable), `0.25` for an everyday node (Add, If), `0` (default) for the rest. Search ranks basic nodes higher when the words match their name, aliases or keywords. Use it sparingly in your own packs.
- **Node reference:** `npm run docs:nodes` writes `docs/nodes/` from the registry: a README with the packs, one page per pack and `nodes.json` for tools. A pack page lists its types with their slots and execution declarations, then says how to use each one: inputs, outputs, settings and examples. The pages are generated locally and not committed (roadmap decision D9). Run `npm run build` first, to generate the bundled catalog from the current sources.
- **Classic statics** still work: `title`, `desc`, `title_color`, `shape`, `priority`, `skip_list`.
- **`LiteGraph.wrapFunctionAsNode(type, fn, inputTypes, outputType)`** turns a plain function into a node.
- **Optional libraries:** list them in `this.libraries` / `this.requiredLibraries`. The node's `ready` promise settles once they are loaded.

**Node fields:**

| Field | Purpose |
|---|---|
| `size` | `[w, h]` of the body, below the title |
| `properties` | User-editable values; serialized |
| `flags` | User state: `collapsed`, `pinned`, `allow_interaction`… |
| `shape` | `LiteGraph.BOX_SHAPE`, `ROUND_SHAPE` or `CARD_SHAPE` |
| `resizable`, `horizontal`, `clip_area`, `widgets_up`, `widgets_start_y` | Layout |

**Slots:**
- `node.inputs[i]` and `node.outputs[i]` hold `{name, type, link | links, label?, dir?, color_on?, color_off?}`.
- An input has at most one link. An output can have many.

### Two ways to write a node

[Build a node pack](node-packs.md) is a tutorial that writes the same pack both ways, with an example graph and tests. This section is the reference.

Both ways publish the same definition, so search, tooltips, hosts and the node reference treat them alike. Choose per node.

**Declarative.** `LiteGraph.defineNodeType(type, def, methods)` builds the declared slots, properties and controls, and registers the class it makes. The methods hold the behavior.

```js
LiteGraph.defineNodeType("acme/multiply", {
  display_name: "Multiply",
  description: "Multiply two numbers.",
  search_aliases: ["product", "times"],
  properties: { A: { default: 1, type: "number" }, B: { default: 1, type: "number" } },
  inputs: [
    { name: "A", type: "number", property: "A" },
    { name: "B", type: "number", property: "B" },
  ],
  outputs: [{ name: "Product", type: "number" }],
}, {
  onExecute() {
    const a = this.getValidInput("A", { expected: "number" });
    const b = this.getValidInput("B", { expected: "number" });
    this.setOutputData(0, a === undefined || b === undefined ? undefined : a * b);
  },
});
```

- An input with `property` edits that property on the node. A connected wire takes precedence, and the local value returns when it is disconnected. Read the input (`getValidInput`, `getInputOrProperty`), not `this.properties`: an incoming value never replaces the saved one. `widget: false` hides the control and `widget: "slider"` picks one.
- A property is a default value, or `{default, type, description, ...editor options}` such as `min`, `max`, `step` and `values`. Each node gets its own copy of an array or object default.
- `optional: true` offers a slot in the slot menus instead of building it.
- `methods.setup(title)` runs once, after the declared parts exist.
- A wrong definition throws a `TypeError` naming every problem, and nothing is registered.

**Manual.** Write a class, build everything in its constructor and describe it in `static def`. Use this for custom construction, drawing or slots that change. `family` names the configurable type a fixed variant comes from, and `dynamic: {inputs: {type, pattern, min}}` says how a slot list grows.

**One node, many operators.** `class extends LiteGraph.OperatorNode` with an `OperatorFamily` table gives the `OP` property, its list, the title and search words. Operation, Condition, Compare * and Vector Operation are built this way, and a pack can extend them under its own type. [How to](node-packs.md#one-node-many-operators)

**Check either one in your tests.** `LiteGraph.checkNodeDefinition(type)` creates one node and lists where it differs from its definition: slot names, order and types, property defaults and bound controls. An empty list means they match. [`test/define-node-type.test.js`](../test/define-node-type.test.js) builds Multiply both ways and compares them.

**Changing a node that saved graphs use.** Keep the slot order and names, and add new inputs at the end. If a class builds bound inputs that older graphs do not have, call `NodeDefinitions.dropLooseControls(this)` in `onConfigure`: the old node keeps its layout and the setting stays in Details, where it can be exposed. If the behavior changes, let old nodes keep theirs and offer the change:

```js
static upgrades = [{
  id: "json-parse-clear-invalid",
  title: "clear the object when the text is not JSON",       // the node menu shows "Upgrade: …"
  description: "Text that is not JSON clears the object, instead of keeping the last one.",
  applies: (node) => node.properties.on_invalid === "keep",
  apply: (node) => node.setProperty("on_invalid", "inherit"),
}];
```

`graph.getNodeUpgrades({filter, deep})` lists what a document could take, and `graph.upgradeNodes({filter, deep})` applies it, as one undo step per graph. Both work without an editor. The file changes when you save it, and applying upgrades again finds nothing.

### Invalid data

A node may get data it cannot use: a word where it needs a number, or text that is not JSON. The **invalid-data policy** says what happens then.

| Policy | The node | The graph |
|---|---|---|
| `recover` (default) | Publishes `undefined` and fires no success event | Goes on; the problem is reported once and clears with the next valid value |
| `fallback` | Uses its documented replacement; without a valid one it recovers | Goes on; the substitution is reported |
| `stop` | Publishes `undefined` | Stops, whatever `config.on_error` says. `node-error` names the node and its path |

The first of these that the host allows decides: the node's `on_invalid` property, `graph.config.on_invalid_data` on the root graph (saved with it), the host policy's `invalidData.default`, then the setting `LiteGraph.Execution.InvalidData`. A host bounds the choice with `policy: { invalidData: { allow: ["recover", "stop"], default: "recover" } }`; one allowed policy is a lock ([host policy](#node-profiles-and-host-policy)).

- **`node.getValidInput(name, {expected, property, accept, fallback, reason})`** reads an input, or its saved property when nothing is wired. `expected` is `number`, `string`, `boolean`, `array` or `object`, or any words together with an `accept(value)` function. It returns `undefined` when there is nothing to use. The fallback is the value saved on the node unless you pass one. `NaN` counts as a number.
- **`node.reportInvalidData({slot, expected, reason, fallback})`** is for other checks, such as parsing. It returns the replacement, or `undefined`. Call `node.clearInvalidData(slot)` when the data is good again. `reason` is shown to the user, so never put the value in it. Outside a step or an event, for example after a download, `stop` stops the graph without throwing.
- **A wire that carries `null` or `undefined` is not invalid.** The node is waiting: it publishes nothing and reports nothing.
- **Handling it in the graph:** a node that offers the optional outputs `valid` (boolean) and `error` (string) gets them filled in. Add the property with `on_invalid: InvalidData.PROPERTY`.
- **Watching it:** the root graph emits `invalid-data` and `invalid-data-cleared`, `graph.diagnostics` lists the open problems, and `graph.getInvalidDataNodes()` returns the nodes.

An exception in a node's code is not invalid data; it follows `config.on_error`. Multiply, JSON Parse and the Essential nodes added with them use the policy. Older built-in nodes keep their behavior.

### Node authoring contracts

Give a node a stable type ID and stable port names and indices. Use `static def.description` to explain its operation and `static def.usage` to explain how to drive it. Existing nodes can also supply `static desc` and `static usage`. Mention defaults, mutation and host requirements where they affect the person wiring the graph.

Declare saved settings with `addProperty(name, value, type)`. For an interactive edit, `setProperty` assigns the proposal and runs `onPropertyChanged(name, value, previous)`. The callback can normalize the property or veto the edit by returning false. Read the accepted property after the setter returns. A property-event listener can currently see the new property before its bound widget has synchronized. Use `graph.transact(label, fn)` around a user command that should undo in one step.

Loading follows a different sequence. `configure` calls property callbacks as it restores individual fields, without enforcing the interactive veto. Reconcile dependent values in `onConfigure` after slots and widgets have been restored. Keep validation synchronous and schedule effects only after the effective configuration is known. A stopped editor may still load a node, disconnect it or remove it.

For an input with a saved fallback, use `getInputOrProperty(inputName, propertyName = inputName)`. A wire carrying `null` or `undefined` takes precedence over that property; do not replace it using `||` or `??` unless the node explicitly defines that behavior.

| Shared reader | Missing slot or link behavior |
|---|---|
| `getInputData(indexOrName)` | Missing slot: `undefined`. Existing disconnected input: its local editor value, otherwise `null`. Wired values are returned unchanged. |
| `getInputDataType(indexOrName)` | Missing slot, action input or unavailable link: `null`. A connected type can be a string or a numeric legacy type. |
| `getInputInfo(index)`, `getOutputInfo(index)`, `getInputLink(index)`, `getInputNode(index)`, `getOutputNodes(index)` | Missing index or unavailable connection: `null`. Info readers still return an existing disconnected slot. |
| `getOutputData(index)` | Missing slot: `null`. Existing slot: the last published value, possibly `undefined`. |
| `isInputConnected(index)`, `isOutputConnected(index)` | Always a boolean; invalid indices produce `false`. |

Choose output and lifecycle behavior according to what the node does. Document what a downstream node observes on disconnect, failure and the next execution.

| Node behavior | Authoring rule | Check with a connected graph |
|---|---|---|
| Pure transform | Compute from effective inputs and saved parameters. Declare purity only when a repeated pull has no side effects or hidden mutable inputs. | Wire zero, false or an empty string, disconnect, and check the fallback and output. |
| Stateful node | Specify who owns mutable data, what advances it and whether stop/start retains it. | Mutate an existing object in place, fan out to two readers, then save and reopen. |
| Event router | Receive control on an ACTION input and forward the payload and execution options through an EVENT output. Publish dependent data before triggering consumers. | Trigger twice and verify delivery order, payload and downstream data. |
| File or resource owner | Capture the source and decoder for each request. Abort obsolete work where supported and check ownership before publishing. Release resources in `onRemoved`, including when the graph is already stopped. | Resolve two requests in reverse order, then remove the node while a third is pending. |
| Display | Sample on execution, prepare a bounded representation and draw from it. Use own data descriptors to preview objects with accessors. | Observe a cycle and a same-reference mutation, then redraw twice and verify that upstream execution counts stay fixed. |

The investigation includes runnable examples of all five patterns. [Worked examples](../agents/memories/research/node-authoring-2026-12-06/examples.mjs)

**Basics behavior:** Number constants synchronize precision, step and both bounds with the editor; precision is an integer from 0 to 12, and step must be positive. Persistent arrays initialize from their saved text, retain mutations, and reset when `value` changes. Nonpersistent arrays reparse each execution; blank text means an empty array, and invalid JSON retains the last valid array. `Array Length` publishes `null` on missing/unsupported data. `Set Array` replaces an existing nonnegative index in place and republishes its input even when no replacement occurs. `Compare *` compares values only within the same type, uses shallow own-property equality for objects, and makes `!=` the complement of `==`.

### Editing and running Basics nodes

Property edits in Details, the property dialog and canvas widgets record accepted values. A vetoed edit or one normalized back to the current value does not create an undo step; accepted drag previews remain one undoable edit. Programmatic `setProperty` calls do not create history entries by themselves.

The property dialog and bound widgets both call `setProperty`. A widget change event carries the accepted value after normalization. A veto or an edit normalized back to the old value leaves the widget at its previous value and adds no widget history entry. Existing property-event timing still applies.

| Node | Behavior |
|---|---|
| JSON Parse | `on_invalid` says what malformed text does: clear the object (default), use `fallback` (JSON text), stop the graph, or keep the last object. `done` fires when there is an object, also a fallback. The optional output `failed` fires when there is none. Missing or empty text clears the object and reports nothing. Graphs saved before this setting keep the last object until upgraded from the node menu. |
| Const Number | Positive or negative by default. Turn `unsigned` on to keep the value at 0 or above; set `precision` to 0 for whole numbers. Search offers both as Integer, Unsigned Number and Unsigned Integer. These settings and the bounds limit editing, not a wired value. Saved nodes keep the lowest value they were saved with. |
| Script | Checks `LiteGraph.allow_scripts` at compilation and execution. After a source edit, the next permitted execution compiles the saved source. A disabled or failed run retains the last published output. |
| File | A URL or format change supersedes the pending request. The last successful result remains available while its replacement loads. A newly dropped file saves its name with an empty URL. Reopening asks for another drop and outputs `null`. Connected URLs override the local source, and entering a URL replaces it. Older workflows with only a URL field, including relative URLs, load as before. |
| Watch | Value, text and tree displays inspect bounded data. Cycles and accessors have visible markers. Text offers undoable size controls and a copy command when the browser exposes clipboard writing. |
| Console | Log, warn and error actions use the message input or saved fallback. Enable `include_payload` to print the action payload as the second argument. By default the second argument is the historical action name. |
| Alert and Download | Each action captures its input before the delayed browser callback. Removing the node or clearing the graph cancels queued callbacks and releases download URLs. |

## Execution

`graph.runStep()` runs one cycle (a **frame**); `graph.start(interval)` runs frames continuously. Nodes run in topological order: nodes with no inputs first, ties broken by `priority`. Data written with `setOutputData` is stored on the link and read with `getInputData`.

A host that already has a frame loop can call `graph.start(0, { manual: true })` instead. This runs the normal start lifecycle and waits for pending initialization when necessary. Once the graph is running, call `graph.runStep()` from the host’s frame loop and `graph.stop()` on shutdown. `startAsync(0, { manual: true })` is available when the caller needs a promise.

### Step rate

`graph.start()` steps on every animation frame, or about 1000 times a second where there are none. A rate makes it steady and leaves the processor free:

```js
graph.start(0, { rate: 60 });       // steps per second
graph.setStepRate("auto");          // change it while the graph runs
graph.step_rate;                    // what it runs at now
LiteGraph.StepPacer.RATES;          // the presets: 240, 180, 120, 90, 72, 60, 30
```

- **A number** is steps per second. The average is exact; a step that comes too late is dropped, not made up for.
- **`"max"`** is as often as timers fire: about 1000 in Node.js and Bun, 250 in a browser.
- **`"auto"`** looks at the nodes and takes the lowest preset at which none loses work: 30 when the graph only waits for events, 60 when something computes in the steps, more for a Timer, Delay, Debounce or Throttle shorter than that, and `"max"` when the time comes from a wire. It looks when the graph starts and when you set it again.
- **A slower rate changes graphs that count steps,** such as Average, Tend To or Previous Value. Timers keep their time, to within one step.
- A node type that needs more says so: `static def = { execution: { rate: 120 } }`, or `rate: (node) => 1000 / node.properties.every_ms`.

### Hosting a graph in an engine

An engine that embeds LiteGraph (nunuStudio first) drives graphs through these additive APIs. Without them, everything behaves as before ([host runtime contract](../agents/plans/2026-12-07-host-runtime-contract.md), stage 1).

```js
const graph = new LGraph(data);
graph.host = { scene, owner };                  // the host's context: runtime only, never saved
graph.setClock({ now: () => engine.time * 1000 }); // ms; inner graphs read it too
graph.config.on_error = "isolate";              // "stop" (default), "isolate" or "continue"
graph.start(0, { manual: true });
graph.events.on("graph-stopped", ({ detail }) => release(detail.reason)); // once per stop

LiteGraph.registerPhase("late", { order: 20 });
const fixed = new LiteGraph.FixedStepper({ rate: 60, max_steps: 5 });
function frame(dt) {
  fixed.advance(dt, (step, time) => graph.runPhase("physics", { dt: step, time }));
  graph.step({ dt, time: engine.time });        // one frame on host timing
  graph.runPhase("late", { dt });
}
```

- **Clock (A1).** `graph.setClock({now})` sets the clock of a graph and its inner graphs; `graph.now()` reads it (ms; `LiteGraph.getTime()` without one). `graph.step({dt, time, fixed_dt})` (seconds) runs one frame (`onBeforeStep`, `runStep`, `onAfterStep`) on that timing: in every inner graph `elapsed_time` is `dt`, `getTime()` is `time` and `fixedtime_lapse` is `fixed_dt`. Without `dt`, the time since the last step on the graph's clock; without `time`, the last step's time plus `dt`. Timer and Delay count simulated time. Nothing global is written, so roots on different clocks step independently. `runStep` keeps its wall-clock timing when you call it directly.
- **Phases (A2).** `LiteGraph.registerPhase(name, {order, fixed})` and `listPhases()`. A node declares its phases in `static def = { execution: { phases: ["late"] } }` and implements `onPhase(name, {dt, time, phase, graph})`. `graph.runPhase(name, {dt, time})` runs it on a running graph, inner graphs included: it enters subgraph instances (not disabled ones), skips `graph/function` bodies (they run when called) and NEVER and BYPASS nodes, and returns how many nodes ran it. `checkExecution` reports a declared phase that is not registered (`unknown-phase`). `new LiteGraph.FixedStepper({rate, max_steps})` is an accumulator: `advance(dt, fn)` calls `fn(step_dt, time)` per whole step, at most `max_steps` per frame, and drops the rest (`dropped`).
- **Host context (A3).** `graph.host` is any value, set on the root and read through by inner graphs; `node.getHost()` reads it. It is never serialized, `configure` ignores a `host` field and the loader drops it. A pasted or moved subgraph reads its new root's host.
- **Error policy (A4).** The root's `config.on_error` (saved with the document, read by `graph.getErrorPolicy()`):
  - `stop` (default): as before, the error stops the graph.
  - `isolate`: the failing node is faulted (`node.fault`), its data outputs become `undefined` and steps, actions and phases skip it until `node.clearFault()`, `graph.clearFaults()` or the next `start`; the rest keeps running. `graph.getFaultedNodes()` lists them.
  - `continue`: the error is reported and the node keeps running.

  Execution, action and phase errors all go through the policy. `node-error` carries `{policy, phase}` (`phase`: `step`, `execute`, `action` or the phase name). `graph-stopped {reason, error, node}` fires once per stop, whatever stopped the graph (`stop`, `error`, or the `reason` passed to `stop({reason})`): it is the one place a host releases what the graph owned.
- **Traversal and output values (A6).** `graph.visitNodes(fn, {descend, skip_modes})` with `descend` `"none"` (default), `"instances"` (the phase rule) or `"all"`; `fn(node, graph, depth)` returns `false` to skip a node's inner graph or `LGraph.VISIT_STOP` to end. `node.getOutputValue(slot)` (index or name) reads what an output holds now, the value its links carry.
- **Host metadata (B1).** `static def = { meta: { nunu: { accepts: "Object3D" } } }`, a static `meta`, or `LiteGraph.declareNodeMeta(types, "nunu", value)` puts plain JSON in `getNodeDefinition(type).meta`, frozen. `listNodeDefinitions({meta: (m) => m.nunu?.effect === "write"})` or `{meta: "nunu"}` filters by it. `LiteGraph.getNodeSlots(type)` gives `{inputs, outputs, properties}` from `def.inputs`/`outputs` when declared, else from one probe node, cached. Override `_propertiesForSerialization()` to keep transient state out of saved properties (return a new object; never edit `this.properties`).
- **Capability probes (B2).** `LiteGraph.registerCapability("xr", {probe: () => !!navigator.xr, description: "WebXR"})`. The built-ins (`browser`, `node`, `sys`, `dom`, `webgl`, `audio`, `midi`, `network`) are registered the same way (`listCapabilities()`). Registered capabilities are checked by `getMissingCapabilities`, `isNodeTypeSupported` and `listNodeDefinitions({supportedOnly})`; unregistered names are not, as before. `graph.checkCapabilities()` returns one `info` issue per missing capability, naming every node that needs it.
- **References to the host's objects (C1).** A property whose value points outside the graph declares the kind of thing: `reference: "scene-object"` in its definition or in `addProperty(name, value, type, {reference})`. The host says once how that kind works; every function is optional:

  ```js
  LiteGraph.registerReferenceKind("scene-object", {
    validate: (id, scene) => scene?.has(id) || `no object ${id}`, // true or nothing: fine
    resolve: (id, scene) => scene?.get(id),                       // node.getReference("target")
    describe: (id, scene) => scene?.get(id)?.name,                // LiteGraph.referenceKinds.describe(node, "target")
    pick: (ctx) => chooseObject(ctx),                             // the Pick button of `resource` properties
  });
  graph.insertFragment(fragment, pos, { references: { "scene-object": { oldId: "newId" } } });
  graph.remapReferences("scene-object", new Map([["oldId", "newId"]])); // in place, one undo step
  graph.checkReferences(); // [{ message, node, property, value, … }], also in graph.diagnostics
  graph.events.on("fragment-inserting", ({ detail }) => { detail.references["scene-object"] = idsOfTheCopy(); });
  ```

  - `scene` above is `node.getHost()`. A value is one id or a list of them; for another shape, give the kind a `remap(value, map)`. Values the map does not know stay.
  - Inner graphs are included. When an insert renames references inside a subgraph, that copy gets a definition of its own and the original keeps its ids; copies inserted together go on sharing one.
  - `fragment-inserting` (root graph, before a paste, clone or insert) carries a copy of the fragment and the `references` to rename; a listener can change both or cancel. `fragment-inserted` follows with the nodes, groups and skipped types.
  - Property changes do not rerun the check: call `graph.diagnostics.refresh("references")`. `remapReferences` does not touch definitions that no node uses.
- **One pack for all of it (B3).** Register the host's phases, capabilities, kinds, value types and nodes in the `setup(ctx)` of a pack, and unregistering the pack removes them together ([packs](#packs-and-missing-nodes)).
- **Diagnostics store (C4).** `graph.diagnostics` is one list of a document's problems and notes for a host's diagnostics bar, created on first read (until then nothing is collected), one per root graph; inner graphs return their root's. An entry is `{id, code, severity, source, path, message, fix?, count}`, plus `node`, and `paths`/`nodes` when it names several nodes. `severity` is `error`, `warning` or `info`; `path` is a node path (`node.getPath()`) or null for the whole document; `fix` is `{label, run()}`.

  ```js
  const store = graph.diagnostics;
  graph.events.on("diagnostics-changed", () => bar.render(store.list()));
  store.setProvider("host", (graph) => unboundNodes(graph).map((node) => ({ code: "unbound", node, message: `${node.title} is not bound` })));
  window.addEventListener("scene-changed", () => store.refresh("host")); // a cause outside the document
  ```

  | Source | From | Cleared when |
  |---|---|---|
  | `node-error` | `node-error`; an isolated node gets the fix "Clear fault" | `clearFault`/`clearFaults`, the next `start`, the node is removed, another document loads |
  | `event-dropped` | `event-dropped`, one per node and reason (`count` counts repeats; a muted target's drops are not kept) | the next `start`, the node is removed, another document loads |
  | `invalid-data` | `invalid-data`, one per node and input; an error under `stop`, else a warning | the node gets a usable value, the next `start`, the node is removed, another document loads |
  | `load` | `load-report` (`configureValidated`, `load`, drops) and links `configured` dropped when a replacement could not place them | another document loads (undo and redo keep them) |
  | `missing-nodes` | provider: `getMissingNodes`, one error per type; a fix when the type or its replacement is registered | the provider stops returning it |
  | `execution` | provider: `getExecutionBlockReason` (error) and `checkExecution` (warnings) | same |
  | `capabilities` | provider: `checkCapabilities`, one `info` per missing capability for the whole document | same |
  | `references` | provider: `checkReferences`, one entry per property its reference kind finds fault with | same |

  `report(entry)` adds an entry or updates the one with the same source, code, path and `key`; a repeat only raises `count` and emits nothing. `clear(source?, {path, code, key, node})` removes entries. `setProvider(source, fn)` adds a provider (or replaces a built-in one; `null` removes it and its entries); providers rerun on `refresh(source?)` and after a `graph-changed`: within the microtask when someone listens to `diagnostics-changed`, else on the next read, so a store nobody shows costs only its event listeners. Their result replaces their source's entries, so fixing a cause clears its entry. `list({source, severity, path, code})` gives the entries most severe first. `diagnostics-changed {sources, counts, size}` fires at most once per microtask. `toJSON()` gives plain data (no nodes, a fix keeps its label) for another process. Property changes do not rerun providers (nodes may set properties every step): call `refresh`.

**Modes** (`node.mode`) say when a node runs:

| Mode | Runs |
|---|---|
| `ALWAYS` (0) | Every frame |
| `ON_EVENT` (1) | Only when an action reaches it |
| `NEVER` (2) | Never (muted) |
| `ON_TRIGGER` (3) | When an event arrives on its trigger input (`onTrigger`) |
| `BYPASS` (4) | Its code never runs; it acts as a wire (below) |
| `ON_REQUEST` (5) | Only when a node downstream needs its value (a pull) |

**Bypass** is ComfyUI's mode 4.
- **Data:** a bypassed node gives each data output the value of the input whose type fits, taking the input at the same index first, then the first input of a fitting type. An output with no fitting input gets `undefined`.
- **Events:** an event that reaches it goes on to its connected event outputs, at once in every execution model.
- **What does not run:** its own code (`onExecute`, `onAction`) and `onStart`.
- **Modes:** BYPASS is valid under every model, like NEVER.

**Mode numbering 2.** Before 2026-11-23, ON_REQUEST was 4 here ([decision 0004](../agents/memories/decisions/0004-mode-4-bypass.md)). Saved documents carry `litegraph_modes: 2`, and `configure` renumbers older ones:
- a document with `litegraph_version` but no `litegraph_modes` was written by this library before the change, so its 4 becomes 5;
- a document with neither (ComfyUI, upstream litegraph) keeps 4 as BYPASS. For files saved by builds older than 2026-11-18, set `LiteGraph.Compat.UnmarkedMode4` to `"on_request"`, or rewrite them with `node tools/migrate-modes.mjs --unmarked=on_request file.json`.

ComfyUI's legacy `Reroute` nodes load as pass-through nodes and save unchanged; `LiteGraph.Compat.RerouteNodesOnLoad` `convert` turns them into native reroutes on load (see Legacy Reroute nodes).

### Execution models

How events are delivered and when ON_REQUEST nodes run is chosen **per document**, in the root graph's `config.execution` (it applies to all subgraphs):

| Model | Delivery | Data refresh | Use it for |
|---|---|---|---|
| `ancestors` | immediate | before an action, a trigger and an ALWAYS node's turn, the target's ON_REQUEST inputs are pulled | **The default for new graphs.** Loops, logic and event flows with a steady frame |
| `step` | actions to nodes that have an `onExecute` wait for the node's turn in the next frame | none | The old core default |
| `strict` | like `step` | none | Each node executes at most once per frame |
| `event` | immediate | none | Pure push wiring |
| `legacy` | from the global flags | from the global flags | Documents saved without the field, exactly as before |

If a document names a model unavailable on the host, it opens for inspection with execution paused. Saving preserves the requested name. Check `graph.getExecutionBlockReason()` before offering execution. Register the missing model or explicitly choose an available one, then start the graph.

```js
graph.executionModel;                 // "ancestors"
graph.setExecutionModel("step");      // one undo step
graph.applyExecutionModelModes();     // the model's declared default modes, one more undo step
LiteGraph.registerExecutionModel("mine", { delivery: "immediate", refresh: "ancestors", frame_pull: true });
```

**The ancestors frame.** In each frame, before an ALWAYS node runs, its ON_REQUEST inputs are pulled. When a pulled node runs again depends on what it declares (see call scopes below):
- **Deterministic** (`pure: true`): only when one of its inputs has newer data (`setOutputData` stamps a data version on the links), one of its properties changed, or the graph was edited. It keeps its value across frames and calls.
- **Volatile** (`pure: "volatile"`) **and undeclared** ON_REQUEST nodes: once per **call scope**, and again on newer input data or a property edit.

So two consumers of one pure node run it once, and a loop body re-runs exactly the pure nodes that depend on the index. An ALWAYS node gives this frame's value (its first one, if it never ran yet); an event also refreshes the deterministic ones it reads (next section). A pulled node gets no `param`, and an event fired while it is pulled is dropped (`refreshing`): event emitters cannot be ON_REQUEST. `getInputData(slot, true)` is a pull too: memoized for ON_REQUEST origins; under the other models it runs the origin under the same rules. A node that changes an output object in place must call `setOutputData` again, or consumers keep their memo.

#### When a changed value shows

An event can change a value in the middle of a step: a loop that writes a Data Store, a button that moves a Stepper. In a new graph every reader after that gets the new value, in Always mode too:

- **Nodes that keep a value** (Data Store, Stepper, Semaphore, Counter, ...) set their output in the action, not only at their next turn.
- **Calculations in Always mode** (declared `pure: true`) run again before an event reads them, when their inputs changed. Nodes in a feedback ring count their turns, so they run once per step only.
- **Everything else in Always mode** runs once per step: nodes that write, run code, draw or follow the clock.

A graph saved before 0.18.3-rc.7 keeps the earlier timing, where such a value shows from the next step on. Each document says which it uses:

```js
graph.config.always_values;           // "at-once" in new graphs; absent in older ones, which means "next-step"
graph.setAlwaysValues("at-once");     // one undo step; also in Options, Graph tab: Values in Always mode
LiteGraph.settings.set("LiteGraph.Execution.AlwaysValues", "at-once");  // or "next-step": for all graphs, whatever they say
```

`legacy` documents always keep their own timing.

**Call scopes.** Outside `legacy` every run belongs to a call scope, with an id such as `call_3/7.s1/5.i2`:
- a **root scope** per frame (`frame_N`) and per event chain started outside a step (`call_N`: a click, a timer, a network message);
- a **child scope** per Sequence output (`<id>.sK`, from the `branches` declaration), per loop iteration of FOR, ForEach and WHILE (`<id>.iK`; WHILE evaluates its condition in the iteration's scope), and per `graph/function` call (`<id>.fK`).

Inside one scope every consumer of a volatile node sees the same value; the next iteration or Sequence output gets a new one. `options.action_call` is the scope id (one call id; `ExecutionEngine.scopeId` reads it). A loop or a custom node opens a scope per iteration with `ExecutionEngine.iterate(node, k, fn)`.

**Property edits.** `setProperty` bumps the node's property version, so the next pull in the same call sees the edit. A direct write to `node.properties` is seen at the next pull by a deterministic node (it compares its property values), but within one call scope only `setProperty` is seen.

**Regenerating a value: the refresh input.** An ON_REQUEST node's Inputs menu offers **Refresh** outside `legacy`: an ACTION input (`refresh: true`; `ExecutionEngine.addRefreshInput(node)`) that runs the node again now and restamps its outputs, so pure nodes downstream follow at their next pull. Use it for a deterministic node that reads outside state, instead of making it ALWAYS.

**Where the model comes from.**
- A document with `config.execution` runs under that model; a document without it loads as `legacy` and is saved without it.
- `new LGraph()` and new Editor documents use `LiteGraph.default_execution_model` (`"ancestors"`) and save it.
- A project that assigns any legacy flag (`use_deferred_actions`, `refreshAncestorsOnActions`, `refreshAncestorsOnTriggers`, `ensureUniqueExecutionAndActionCall`, `ensureNodeSingleExecution`, `ensureNodeSingleAction`, `preventAncestorRecalculation`) gets `legacy` for new graphs, unless it sets `default_execution_model` itself. The flags are deprecated: each logs once when assigned, and they are removed no earlier than 0.20.
- **Opt out** with one line: `LiteGraph.default_execution_model = "legacy";`.

**Graph info:** with `LiteGraph.showCanvasOptions` (on in the Editor) the canvas menu offers "Options": an "Execution model" combo (one undo step) and, when nodes differ from the model's declared defaults, "Apply the model's node modes (N)" (another undo step; never automatic).

### Declaring a node's execution needs

**Which mode should a node start in?** The built-in nodes follow one rule, and a test checks each of them:

| The node | Default mode | Declare | Examples |
|---|---|---|---|
| Only gives a value made from its inputs | On Request | `pure: true` | Math, Logic, Strings, constants, Palette |
| Only reads something that can change by itself | On Request | `pure: "volatile"` | Time, Random, Get Property, DOM Selector, meshes |
| Only acts when an event arrives (no `onExecute`) | On Event | `default_mode: LiteGraph.ON_EVENT` | Sequence, Call Event, Filter Event, MIDI Output, file nodes |
| Runs its code when triggered | On Trigger | the mode in its constructor | If |
| Watches a value or the clock, keeps a value, writes, draws, plays or runs code | Always | nothing, or `ticks: true` | Timer, Branch, Data Store, widgets, textures |

Always is the safe choice when you are unsure: results are the same, and the node only runs more often than it has to. A node that sends events cannot be On Request. Saved graphs keep the modes they were saved with; **Apply the model's node modes** in the graph's options changes them in one undo step.

Optional; undeclared types are valid everywhere and start ALWAYS.

```js
class MyLoop {
  static def = { execution: {
    emit: "immediate",            // its events are delivered now, with a refresh, in every model but legacy
    immediate_inputs: ["break"],  // these action inputs are never queued
    loop: true,                   // checkExecution reports it without a body
    modes: [LiteGraph.ALWAYS, LiteGraph.ON_EVENT, LiteGraph.NEVER],  // valid modes (NEVER always is)
    models: { strict: false },    // not valid under "strict"
    default_mode: LiteGraph.ON_EVENT,  // the mode new nodes get outside legacy
  } };
}
// adds to what the class declares
LiteGraph.declareNodeExecution(["my/add", "my/mul"], { pure: true });  // ON_REQUEST by default under "ancestors"
LiteGraph.declareNodeExecution(["my/now"], { pure: "volatile" });      // ON_REQUEST, once per call scope
LiteGraph.getNodeDefinition("events/timer").execution;  // { ticks: true, modes: [0, 2], ... }
```

- `pure: true`: safe to re-run; new nodes are ON_REQUEST under `ancestors`. Declared by the math, math3d, logic and string packs, and the basic constants and conversions (`basic/const`, `boolean`, `string`, `data`, `array`, `length`, `not`).
- `pure: "volatile"`: reads the time, randomness or outside state; new nodes are ON_REQUEST under `ancestors` and give a new value per call scope (frame, event, loop iteration, Sequence output). Declared by `math/rand`, `math/formula` (its `TIME`), `basic/time`, `basic/object`, the nodes that read an object or the page (`objects/get_property`, `html/dom_selector`, …) and those that make a mesh (`geometry/polygon`, …). A volatile node saved in ALWAYS mode keeps it: one value per frame, shared by every reader (no `pure-always` warning, and "Apply the model's node modes" leaves it).
- `branches: true`: each event output opens a child call scope (Sequence).
- `holds: true`, or the names of the action inputs that do it: an action changes a value the node keeps. Give the class a `publishHeld()` that sets the outputs from that value: it is called after such an action when the graph shows [values at once](#when-a-changed-value-shows). Without it the outputs follow at the next run, and `checkExecution` reports [a loop that reads them](#a-value-kept-from-round-to-round). Declared by Data Store, Stepper and Semaphore (`green`, `red`). A node that always sets its output in the action, as Counter does, needs neither.
- `rate`: the steps per second the type needs, or a function of the node, for the `"auto"` [step rate](#step-rate).
- `ticks: true`: needs the step loop; a pull never re-runs it. Declared by Timer, Delay, `math/average`, `tendTo`, `spikes`, `accumulate`, `audio/adsr` and the two texture smoothers.
- Nodes that only react to events default to ON_EVENT outside `legacy`, such as `events/once`, `sequence`, `call_event`, `basic/alert`, `midi/output` and `sys/fileRead`.
- **Widgets, devices and nodes that run code stay undeclared, so ALWAYS** (`widget/*`, `input/gamepad`, `objects/evaluate`, …). An undeclared node set ON_REQUEST by hand runs once per call scope. `basic/variable` is not pure: with its input connected it writes. The node reference (`npm run docs:nodes`) shows every type's declaration.
- **Host calls:** `node.actionDo(action)` from your code is an event entry. Under `ancestors` it pulls the node's ON_REQUEST inputs first, as a delivered event does. Calling `node.onAction(...)` directly bypasses the engine.
- `changeMode`, the node panel, the Mode menu and the group's "Mode for all nodes" refuse a mode the type declares invalid. The refusal (`node.mode_refusal`) names `LiteGraph.Execution.AllowAnyMode`, the setting that lifts it; a group lists the nodes it skipped. `LiteGraph.getValidNodeModes(node)`.
- A new node of a declared type gets its model's default mode when it is added; a loaded or replaced node keeps the mode it has. To start one in Always mode from code, set `node.mode` after `graph.add(node)`: before that, Always looks like no choice.
- `graph.checkExecution()` returns `{model, issues}`: an invalid model or mode, a `ticks` node that is not stepped (also inside a non-ALWAYS subgraph node), an ON_REQUEST event emitter, a loop without a body, a pure node left ALWAYS (only with the earlier timing, where an event can read its old value), and a loop input that comes from a volatile ON_REQUEST node (`volatile-loop-input`: the loop reads it once, while a body that reads it again gets a new value per iteration), and a value that a loop changes and reads but cannot refresh (`stale-in-loop`, [below](#a-value-kept-from-round-to-round)). An issue may carry `fix: {label, run()}`, which the Problems panel offers; `run()` is one undo step. A root graph emits `execution-check {report}` after loading when someone listens; the setting `LiteGraph.Node.ExecutionBadge` (on in the Editor) shows the issues as node badges.

### Running only what is needed

Two settings for large graphs. Both are off, and both need the `ancestors` model (the default for new graphs).

**Skip what did not change:** `LiteGraph.Execution.SkipUnchanged`, or `LiteGraph.ExecutionEngine.skipUnchanged = true`. A step looks at every On Request node that is read, also when nothing changed. With the setting, a change marks the nodes that depend on it and a step looks at those only.

- A number, text or boolean that is set again is no change, so work also ends at a node whose result stays the same. An object sent again always counts as changed.
- It pays off when part of the graph changes in a step. When everything changes, a step takes about 10 to 15% longer.
- Connections, `setProperty`, `changeMode` and widgets are noticed. **After code writes `node.properties.x` or `node.mode` directly, call `LiteGraph.ExecutionEngine.touch(node)`.** Without the setting a direct write to a property is seen by itself.
- It applies to nodes declared [`pure`](#declaring-a-nodes-execution-needs). Any other On Request node still runs in each step that reads it, but not a second time in that step because the same value was sent twice.
- Nodes behind a bypassed node are looked at as before, and so is a graph that a compiled stepper runs in `mixed` mode. A graph compiled as a whole does not use the setting.

**Run pure nodes on request without changing the document:**

```js
const pure = LiteGraph.ExecutionEngine.runPureOnRequest(graph);
pure.nodes;                                       // the nodes it switched, subgraphs included
const data = pure.asSaved(() => graph.serialize()); // with the modes they had
pure.restore();
```

Pure nodes in Always mode become On Request, so those that nothing reads do not run. These stay as they are: nodes with connected event outputs or with inputs bound to a property, nodes on a loop of data links, and nodes read in a [host phase](#hosting-a-graph-in-an-engine). Where an event changes a value in the middle of a step, a node that reads it later gets the new value at once, also in a graph [with the earlier timing](#when-a-changed-value-shows). Code that reads a link later, such as a timer of your own, gets the value of the last time it was asked for. Nodes added afterwards keep their mode.

The runner has both as [`RUNNER_ON_REQUEST` and `RUNNER_SKIP_UNCHANGED`](development.md#graph-runner).

### Compiled graphs

The parts of a graph that only compute can run compiled: closures with every slot resolved in advance, no engine work per node. A graph with events keeps the engine for those. `@litegraph/litegraph/compile` is a separate entry; load it beside any other one. It uses no `eval`, so it works with scripts disabled.

```js
import { LGraph } from "@litegraph/litegraph/headless";
import { createCompiledStepper } from "@litegraph/litegraph/compile";

const stepper = createCompiledStepper(graph, {
    onChange: ({ mode, issues }) => console.log(mode, issues), // "compiled", "mixed" or "engine"
});
stepper.step({ dt: 1 / 60 }); // instead of graph.step
stepper.value(node, 0);       // the current value of an output
stepper.flush();              // write the values back, for the editor or a save
```

The stepper compiles as much as it can and follows edits by itself. `stepper.mode` says how the graph runs:

- **`compiled`:** all of it, without the engine.
- **`mixed`:** the engine runs the step, and runs of nodes that only compute take their turn as one compiled region. Events, async nodes, hooks on a node and the graph's error policy work as always. `stepper.runs(node)` tells whether a node is compiled, `compiledNodes` counts them and `issues` lists the others with the reason. Pass `{mixed: false}` to turn it off.
- **`engine`:** nothing compiles, the execution model is not `ancestors` (the default), the graph has step hooks or listeners, or something edits it in every step.

**Choose what compiles** with `include` and `exclude`; the rest runs on the engine, and `exclude` wins:

```js
createCompiledStepper(graph, { include: ["math/", "basic/const"] });       // types; "math/" takes all that begin so
createCompiledStepper(graph, { include: { packs: ["litegraph/math"] } });  // the types of a pack
createCompiledStepper(graph, { exclude: { nodes: [12, "3:7"] } });         // nodes by id, path or object
createCompiledStepper(graph, { exclude: (node) => node.flags.debug });
createCompiledStepper(graph, { mixed: false });                            // the whole graph or nothing
```

A subgraph node stands for its contents. Compile whole graphs or packs: a single node between engine nodes gains nothing, because each compiled region checks for edits. A pure On Request node that an engine node reads stays with its reader.

A mixed graph gains less than a compiled one: the engine's own nodes cost what they did, and every region checks for edits.

`compileGraph(graph)` gives the plan of a whole graph alone: `{ok, issues, step(time), value, flush, isCurrent}`. It skips the check for edits in every step, which is several times faster; call `isCurrent()` yourself after anything may have changed.

**What compiles.** `issues` lists every node that does not, with its reason; for `compileGraph` one is enough to refuse the graph. The Math nodes, except Formula, Noise and Spikes, the vector nodes of Math3D, the pure Logic nodes, constants, simple controls, Watch and subgraphs compile (`BUILTIN_COMPILED_FORMS` lists the types). Nodes with connected events, On Event or On Trigger nodes, nodes with execution hooks, promoted subgraph widgets, inputs bound to a property and feedback loops stay on the engine.

**On Request nodes** compile when everything that reads them compiles, and also when a node on the engine reads them at its own turn: the stepper computes them just before that turn. They stay on the engine when their reader has a connected event input, or is On Request or bypassed itself, or when so many engine nodes read along one long row that computing it for each would cost more than the graph.

**What differs.** Values are exactly the engine's. Until `flush()`, the links and outputs of compiled nodes keep their old data and a Watch shows its old value; what a node on the engine reads is always current. Compiled nodes do not update their execution state and call counters. In a graph compiled as a whole there is no `execution-step`, and an error in a node reaches the caller of `step` with the node as `error.node`; `config.on_error` applies only in the other modes.

**Your own node types** declare their form next to `onExecute`, and it must set the same values:

```js
class Twice {
    static def = { compile: { closure(node, io) {
        const a = io.in(0), out = io.out(0);  // positions in the value array
        return (values) => { values[out] = values[a] * 2; };
    } } };
    onExecute() { this.setOutputData(0, this.getInputData(0) * 2); }
}
```

`io.inOr(name)` is `getInputOrProperty`, `io.widget(name)` is `getWidgetValue`, and `io.keep(slot)` is an output that a step may leave as it was. A property read while compiling stays fixed until an edit; list the properties the node writes itself in `state`. Throw to refuse the node with a reason. A subclass that overrides `onExecute` needs its own form.

### Loops

FOR, ForEach and WHILE deliver their body immediately in every model but `legacy`, fire `completed` when done, and stop within the loop on `break`. Each iteration is a call scope. Under `ancestors`, compute the loop's data with pure ON_REQUEST nodes: deterministic ones re-run only when the loop changed their inputs, volatile ones (`math/rand`) once per iteration.

```js
const graph = new LGraph();                                  // ancestors
const add = (type, props = {}) => {
  const node = LiteGraph.createNode(type);
  Object.assign(node.properties, props);
  graph.add(node);
  return node;
};
const start = add("basic/const", { value: 0 });
const count = add("basic/const", { value: 3 });
const loop = add("logic/CycleFOR");                          // ON_EVENT (declared default)
const double = add("math/operation", { OP: "*", B: 2 });     // pure: ON_REQUEST
const store = add("basic/data_store");
start.connect(0, loop, 0);  count.connect(0, loop, 1);
loop.connect(1, double, 0);                                  // index -> A
double.connect(0, store, 0);                                 // pulled before each body action
loop.connect(0, store, 1);                                   // body: assign
loop.actionDo("do");                                         // or wire a button or a Timer to "do": stores 0, 2, 4
store.properties.data;                                       // 4; double ran once per index
```

#### A value kept from round to round

A running sum reads what the round before it stored. Keep it in a Data Store, in any mode:

```js
const graph = new LGraph();                                  // ancestors, values at once
const add = (type, props = {}) => {
  const node = LiteGraph.createNode(type);
  Object.assign(node.properties, props);
  graph.add(node);
  return node;
};
const start = add("basic/const", { value: 0 });
const count = add("basic/const", { value: 4 });
const loop = add("logic/CycleFOR");
const sum = add("math/operation", { OP: "+" });
const total = add("basic/data_store", { data: 0 });
start.connect(0, loop, 0);  count.connect(0, loop, 1);
total.connect(0, sum, 0);                                    // the total so far
loop.connect(1, sum, 1);                                     // + index
sum.connect(0, total, 0);
loop.connect(0, total, 1);                                   // body: assign

loop.actionDo("do");
total.properties.data;                                       // 6 = 0 + 1 + 2 + 3
```

- **A graph saved before 0.18.3-rc.7** shows a stored value only in the next step, so each round reads the old one and the total above is 3. `graph.checkExecution()` and the Problems panel report it (`stale-in-loop`), with a fix that sets the store to On Request. Or choose [values at once](#when-a-changed-value-shows) for the whole graph.
- The check follows the wires of one graph. It does not see a value that is changed or read through a subgraph, a graph function or a named event, nor the same effect in a Sequence without a loop.
- Only the `ancestors` model runs nodes again within a loop. In the others a loop cannot keep a running value this way, and nothing is reported.

A WHILE that reaches `properties.cycleLimit` with its condition still true reports it (`event-dropped`, setting `properties.cycleLimit`). WHILE is not valid under `strict`, which forbids re-running the condition in a frame.

**Readiness:** `await graph.whenReady()` waits for every node that is still loading its dependencies.

## Events and actions

Event outputs fire actions on connected inputs:

```js
class Player {
  constructor() {
    this.addInput("play", LiteGraph.ACTION);
    this.addOutput("finished", LiteGraph.EVENT);
  }
  onAction(action, data) {
    if (action === "play") this.start();
  }
  onExecute() {
    if (this.done) this.triggerSlot(0);   // fires "finished"
  }
}
```

- **Delivery** follows the document's model. `ancestors` and `event` deliver immediately, with ON_REQUEST inputs pulled first under `ancestors`. Under `step` and `strict`, an action to a node with `onExecute` waits for that node's turn. An input named `onTrigger` (or an ON_TRIGGER node without `onAction`) runs the node's `onExecute`.
- Ordinary stop/start retains deferred actions on the loaded instance. Reopening a saved workflow starts with empty queues. Use `graph.stop({dropQueued: true})` or `await graph.stopAsync({dropQueued: true})` to discard actions already queued in the graph and its nested instances.
- **Exec slots** are any node's built-in `onTrigger` input (an event there runs `onExecute`) and `onExecuted` output (fired after the node executed or ran an action).
  - **How they are made:** `node.addOnTriggerInput()` / `addOnExecutedOutput()` append them, so the indices of the other slots never change, and mark them with `slot.exec`.
  - **Creating them on drop:** dropping an event link on a node's body creates them and switches the node to ON_TRIGGER (a type that refuses that mode keeps its mode and still gets `onTrigger`). This happens under the `ancestors` model (the model rule `exec_slots`), or when `LiteGraph.do_add_triggers_slots` is assigned true. The setting `LiteGraph.Node.ExecSlots` (`auto` / `on` / `off`) overrides both.
  - Right-click the node and open **Execution slots → Placement** to override the editor setting `LiteGraph.Node.ExecSlotLayout` for that node. The same menu adds and removes the dedicated ports.
    - The default `title` layout places the outlined input and filled output high on the node.
    - The `rows` layout places the ports alongside the data slots.
    - `edges`: arrows without labels on the line between title and body, at both ends; on a vertical node (`horizontal` slots), `onTrigger` above the pin and `onExecuted` at the bottom in the same column. The other slots keep their rows.
    - Your own layout: `LiteGraph.registerExecSlotLayout(name, {normal, vertical})`, where each slot is `{x, y, dx, dy, dir}`. Anchors are `left` / `center` / `right` / `pin` and `top` / `title` / `body` / `middle` / `bottom`; offsets are in canvas units or `"N%"`. `LiteGraph.exec_slot_layout`, `node.exec_slot_layout` or a class's static `exec_slot_layout` pick one.
- **Subgraphs:** an event entering a subgraph node sees fresh interface data, and a subgraph node in any mode but NEVER delivers its inner events (bounded by `LiteGraph.Execution.MaxEventPasses` and `LiteGraph.subgraph_max_depth`).
- **Refused events** emit `event-dropped {node, path, reason, setting?, message}` on the root graph (when someone listens) and warn once per node: `reentry`, `refreshing`, `no-handler`, `mode` (a NEVER target), `stopped-queue`, `max-passes`, `max-depth` (`LiteGraph.Execution.MaxEventDepth`, 256), `cycle`, `once-per-frame`, `no-event`, `unbound` ([events by name](#events-by-name)). `paused` is an event refused while a debugger had paused the graph.
- **Errors** in an event chain outside a step are reported like errors in a step (`node-error` with the path, an `error` state); outside `legacy` they are rethrown only when `LiteGraph.throw_errors`.

Built-in `events/*` nodes delay, count, filter and sequence events. New Sequence nodes use a compact left-to-right layout with two inputs and two outputs. They add a spare as each side fills, trim unused trailing automatic slots and fire connected outputs in slot order. Open **Sequence options** from the node menu to switch to top-to-bottom, turn automatic slots off, or add a manual port.

### Events by name

A **Custom Event** starts a chain of events and has a name. **Call Event** runs it from the same graph or from a subgraph inside it, without a wire. The host can call it too:

```js
graph.callEvent("hit", { amount: 3 }); // returns how many nodes have the name; 0: nothing
```

- **Which one answers:** the caller's own graph is searched first, then the graphs around it up to the root. The nearest graph with the name answers. Two events with one name in one graph both run, in the order they were added.
- **Values:** list them in `parameters`, as `amount:number, target:string`. Each one is an output of the event and an input of its callers; an edit on the event updates the callers.
- **Order:** the event runs first, then `done` fires. Each call reads current data.
- **An Event Dispatcher** runs every Custom Event bound to it, in binding order, and is called by name in the same way. **Bind Event** binds and unbinds while the graph runs. Bindings are not saved and end with a stop, so bind from On Start. **Add handler** in its menu makes a Bind Event and a Custom Event.
- **Problems** are reported as `event-dropped`: `no-event` when nothing has the name, `unbound` when a dispatcher has nothing to call.

The demo *Goal: events by name and a dispatcher* shows all of it. A node of your own can receive events by name through `NamedEvents`.

### Pause

`graph.pause()` holds the steps and the clock, and `graph.resume()` goes on where the clock stood. `graph.paused` says which. While paused, `start()`'s loop and `step()` do nothing, events still work, and a direct `runStep()` takes one step of `fixedtime_lapse`. A host that calls `runStep()` for every frame checks `graph.paused` itself. Nodes get `onPause` and `onUnpause`; the root graph emits `graph-paused` and `graph-resumed`. Stopping ends a pause. In the editor, the status chip has Pause and Resume.

### Tracing a run

`ExecutionTrace` records which nodes of a document run, in what order, for how long and with what error, inside subgraphs too. It is in the core, so it also works without a canvas.

```js
const trace = new ExecutionTrace(graph, { limit: 500 });
trace.start();
graph.runStep();
trace.stop();
trace.summary(); // per node: { path, title, type, executions, actions, dropped, errors, ms, selfMs, maxMs, lastMs }
trace.entries(); // the last 500 calls: { seq, kind, path, scope, depth, start, ms, selfMs, error, reason }
```

- `ms` includes the nodes a node called, `selfMs` does not. Entries are in the order the calls ended; `depth` and `start` give the nesting.
- `kind` is `execute`, `action`, or `dropped` for a run the execution rules refused, with the `reason`. `dropped: false` leaves those out.
- It costs nothing until `start()`. While it records, every hook in the process is timed, so read the times as a comparison between nodes.
- **A host that runs a copy** of the document, as an engine's Play does, sets `graph.isRunningCopy = (other) => boolean` on the edited root graph. The trace then records the copy too, under the same paths. It asks once per graph and recording. Refused calls of a copy count from its first run or event on. `copies: false`, or the setting `LiteGraph.Trace.RunningCopies` for the panel, leaves copies out.
- `values: 200` also keeps what each call was given and gave, as text of at most that many characters taken at that moment (`entry.values`). `order` on the trace numbers the calls in the order they began. Both are off by default.
- It uses the dispatch tap (`LiteGraph.setDispatchTap`) and passes on to a tap that was set before.

### Breakpoints, pause and step

Select a node and press **F9**. When the node runs, the graph pauses, the canvas goes to the node and the [Trace panel](#panels) shows what the node was given and gave.

- **It stops after the chain, not in it.** The step or event the node ran in finishes first. So order and results are those of a run without the debugger, and something a later node deleted is already gone. The values shown are those of the moment the node ran.
- **Step** runs the event that waits longest, or else one step of the graph. **Continue** goes on. **Pause** stops without a breakpoint.
- **Events that come meanwhile wait:** clicks, timers, messages. The setting `LiteGraph.Debug.EventsWhilePaused` can run or refuse them instead. This is only so when a debugger paused the graph; `graph.pause()` lets events through.
- **Edit** at a breakpoint: stop every Nth time, only if an input equals, differs from, or is above or below a value, or log the values without stopping.
- **Watch values**, in the menu of a slot, keeps the last values of that slot.
- **Breakpoints stay on this computer,** by document, and are never in the saved file. `LiteGraph.Debug.KeepBreakpoints` can keep them in the document or only until the page closes. A document saved without an `id` gets one with its next save; until then they are lost when it is loaded again.
- **A node that does not run does not stop.** That includes nodes a step skips because nothing changed. The Trace panel lists refused runs with the reason.
- **Cost:** nothing without breakpoints and watches. With one, every call in the document is recorded, about 3 µs each. `LiteGraph.Debug.RecordValues` = `breakpoints` is faster.
- The settings are `LiteGraph.Debug.*`. F5, F10 and F11 belong to the browser, so the other commands (`litegraph.debug.continue`, `.step`, `.pause`) come without a key: set your own in **Keyboard Shortcuts**.

The same without a canvas:

```js
const debug = new ExecutionDebugger(graph);
debug.addBreakpoint("3:7", { every: 10 });                                  // a node or its path, also in subgraphs
debug.addBreakpoint(node, { when: { input: "B", is: "below", value: 1 } }); // or log: true
debug.events.on("paused", ({ detail }) => console.log(detail.hit.path, detail.hit.inputs, detail.calls));
debug.step();
debug.resume();
debug.detach(); // nothing stays installed
```

In the editor, `documentDebugger(graph)` gives the one the panel uses.

**For a host that runs a copy** of the document (`graph.isRunningCopy`, above):
- Breakpoints set in the editor stop the copy. Listen to `graph-paused` and `graph-resumed` on it to hold the rest of your scene.
- `graph.debugStep = () => {…}` on the copy replaces the plain step, when a step of yours is more than one graph.
- `LiteGraph.runHostFrame(() => {…})` makes several calls one frame, such as `runPhase` and then `step()`. The pause comes after the frame and never inside it.
- The canvas that shows the stop emits `debug-paused`: bring its tab to the front there.

The demo *Stop at a node and look* shows all of it.

### Essential nodes at a glance

The Essential packs hold what most graphs need. Every type explains itself in the editor, with a use, an example and typed slots. The tables of each family below list only what to watch for.

| Family | Nodes |
|---|---|
| Values | Number, Boolean, String, Object, Array, Data, Null, Variable, Type Of, Is Defined, Is Null, Is Valid, Coalesce, Fallback, To Boolean, To Number, To String, Cast, JSON Parse, JSON Stringify, Assert, Watch, Now, Format Date, Date Difference, Unique Id |
| Math | Add, Subtract, Multiply, Divide, Modulo, Power, Minimum, Maximum, Increment, Decrement, Negate, Absolute, Sign, Round, Floor, Ceiling, Square Root, Sine, Cosine, Tangent, Clamp, Range, Normalize, Lerp, Random, Logarithm, Exponential, Arctangent, Math Constant |
| Comparisons and logic | Equal, Not Equal, Less Than, Greater Than (and their "or Equal" forms), In Range, AND, OR, NOT, Xor, All, Any, Select, Route, If, For, For Each, While |
| Text | Concatenate, Join, Split, Format, Trim, Replace, Lowercase, Uppercase, Slice, Index Of, Contains, Starts With, Ends With, To Fixed, Match Pattern, Replace Pattern, Repeat, Pad, Title Case, Base64 and URL encode and decode |
| Lists | Make List, Concat, Insert, Remove At, Slice, Includes, Index Of, Reverse, First, Last, Sort, Filter by Field, Pluck Field, Unique, Flatten, Number Range, Sum, Average, Smallest, Largest, Shuffle, Pick Random |
| Objects | Make Object, Get Property, Get Path, Has Key, Keys, Values, Entries, Remove Key, Merge |
| Events and state | Timer, Counter, Delay, Debounce, Throttle, On Change, Rising Edge, Falling Edge, Toggle State, Previous Value, Trigger, Sequence, Wait All, Once, On Start, On Tick, On Stop, On Pause, On Resume, Custom Event, Call Event, Event Dispatcher, Bind Event, Sample and Hold |

- **A missing value means wait.** When an input has no value, the new value nodes clear their result until it arrives. Wrong data follows the [invalid-data policy](#invalid-data).
- **Nothing is changed in place.** The new list and object nodes return a new list or object. Set Property and Append still change what they receive.
- **Dedicated or configurable.** Add, Equal or Sine do one thing and show their operands on the node. Operation, Condition, Compare and Trigonometry choose the operator in a setting; Operation also works on lists and objects.
- Three demos use only these packs: [`data-processing`](../apps/editor/examples/essentials/data-processing.json), [`automation`](../apps/editor/examples/essentials/automation.json) and [`reusable-logic`](../apps/editor/examples/essentials/reusable-logic.json).

### Built-in Basics nodes

| Node | Behavior to account for when authoring a graph |
|---|---|
| Is Defined, Is Null and Is Valid | JSON `null` is defined and null. A disconnected value is neither. Is Valid also rejects NaN and infinities, such as a division by zero. `0`, `false` and empty text are valid. |
| Coalesce and Fallback | Coalesce gives the first of several values that is neither null nor missing. Fallback has one replacement and says whether it was used. |
| To Boolean | Reads numbers and words such as `yes`, `off` and `true`. Other text, lists and objects are invalid data, never a silent `true`. |
| Assert | Passes the value on while the condition holds. Otherwise it reports `message` through the invalid-data policy; `on_invalid: "stop"` stops the graph. |

### Built-in Events nodes

| Node | Behavior to account for when authoring a graph |
|---|---|
| Trigger | With `only_on_change` enabled, the first sample establishes a baseline. With it disabled, each execution emits the current truth branch. A change emits that branch before `change`. |
| Sequence and Stepper | Sequence delivers its event outputs in slot order. Stepper selects one output and advances on `step`. Layout, optional ports and saved slot indices carry through a reopen. |
| WaitAll | Each action input needs one arrival per round. Dedicated execution ports are outside the barrier. The last arrival provides the outgoing payload. |
| Counter and Timer | Counter publishes `num` before `change`. Timer publishes the optional boolean `tick` before `on_tick`, regardless of where the optional port was added. |
| Delay | Positive durations use graph time. Events queued during a delivery begin counting down on the following step. A duration of zero or less keeps immediate delivery. Non-finite durations are ignored. |
| On Change, Rising Edge and Falling Edge | The first value sets the starting point and fires nothing; `emit_first` on On Change fires for it too. An object counts as changed when it is another object, not when its content changes. |
| On Tick | Fires once per step, under every execution model, after its outputs are set. `graph.start()` or a host's `step()` drives it. |
| On Stop | Fires before any node gets `onStop`, so the nodes it starts still work. Work that waits for a later step does not run. |
| Custom Event, Call Event, Dispatcher and Bind Event | See [Events by name](#events-by-name). |
| Toggle State and Previous Value | Each node keeps its own state and starts over with the graph. State outputs are set before the event fires. |
| Debounce and Throttle | Times are milliseconds of graph time, so they pause with the graph. Debounce passes the last event after the quiet time. Throttle passes the first event of an interval; `trailing` adds the last one. Stopping the graph drops a waiting event. |
| Data Store | Capture a value with `assign` or Store. With `serialize` off, runtime data stays available to the graph and the saved value is null. |

WaitAll and Stepper record the + button as one undoable port edit. As with other categories, preserve existing type IDs, port names and execution declarations when improving node help.

### Built-in Logic nodes

| Node | Behavior to account for when authoring a graph |
|---|---|
| XOR, All and Any | XOR takes two values. All and Any test a list: for an empty list All is true and Any is false. |
| Selector | Round and wrap `sel` across the available data choices. Dedicated execution ports are outside that list. The output follows the selected value, including linked `undefined`. |
| Sequence | Select an item from a comma-separated string or an array using a rounded, wrapping index. A valid wired list takes precedence over a property edit. The last valid list stays available when subsequent input is missing or invalid. |
| AND, OR, NOT and CompareBool | AND and OR test truthiness across data ports. NOT inverts truthiness. CompareBool uses loose equality across its data inputs. Dedicated execution ports are outside the comparisons. |
| IF | A trigger routes to the branch selected by `condition`. In Always mode, the regular step emits only when the condition changes. |
| FOR and ForEach | Publish the iteration data before the body event. FOR finishes without running the body when the range is non-finite or cannot advance. ForEach takes a snapshot of the array and cancels an invocation with invalid input. |
| WHILE | Re-evaluate the condition each iteration and stop at `cycleLimit`. Zero and non-finite limits use the established default of 999. WHILE requires a model that supports repeated pulls within the step. |

### Built-in Math nodes

| Node | Behavior to account for when authoring a graph |
|---|---|
| Multiply | Two numbers, each set on the node or wired. A factor that is not a number follows the [invalid-data policy](#invalid-data). Search finds it as product, times, `*` and `×`. Use Operation for lists, objects or another operator. |
| Add, Subtract, Divide, Modulo, Power, Minimum and Maximum | Give the same results as Operation on numbers. Dividing by zero gives infinity or NaN; Is Valid tells them apart from a usable number. |
| Round, Square Root and Normalize | Halves round up, so -2.5 becomes -2. The root of a negative number and a Normalize range with equal ends are invalid data. |
| In Range | Both ends are included, and they may be given in either order. |
| Sine, Cosine and Tangent | Angles are in radians. |
| Clamp | `min` and `max` are inputs with a control. While `in` or a wired limit has no value, the last output stays. When `min` is above `max`, the result is `max`. Graphs saved before the limits had inputs keep a one-row node. |
| Converter | Add a named numeric or vector output. Text is parsed as one scalar. Collections supply components, and a scalar vector conversion fills the remaining components with zero. |
| Range | Use `out` for extrapolation and `clamped` to stay between the destination bounds. The destination can descend. |
| Compare and Condition | Compare provides separate numeric comparisons. Condition selects one operator and publishes complementary booleans, including for logical operators. |
| Average | The window contains the most recent samples and starts with zeros. Resizing keeps recent samples and pads a larger window with zeros. The saved workflow stores the window length. |
| Accumulate | The total is a saved property. A connected `undefined` skips the increment. Disconnecting restores the saved increment. |
| Noise and Rand | Noise samples a session table and uses one octave for a non-finite octave count. Rand draws a fresh value within the selected execution scope. |

Formula uses trusted JavaScript expressions behind the existing script permission. Stateful nodes such as Average and TendTo advance when executed. The execution declarations determine which nodes can be pulled on demand.

### Built-in Math3D nodes

| Node | Behavior to account for when authoring a graph |
|---|---|
| Vector split and join | Split nodes publish x, y, z and w in port order. They forward missing input to the component outputs. Join nodes use the saved component values for unwired inputs and reuse a Float32Array. Copy it to keep a snapshot. These helpers need no gl-matrix. |
| Vec3 Normalize and Rotate Vec3 | Normalize leaves a zero vector at zero. Rotate Vec3 passes its vector through when the quaternion is missing. |
| Mat4 and Euler to Quaternion | Mat4 composes translation, rotation and scale. The saved `R_in_degrees` setting selects degrees or radians. Euler to Quaternion accepts degrees and honours its saved yaw, pitch and roll option. Both use the Euler convention of the installed host. |
| Quaternion to Euler | Outputs degrees using the host's `quat.toEuler` helper. LiteGL provides this helper. |
| Remap Range | The two outputs report the remapped value and the source clamped to its source bounds. Descending source intervals work per axis. The node reuses the last valid source sample when the input disappears. |

The editor's bundled gl-matrix accepts three Euler degree scalars. LiteGL supplies a radians-vector helper with its own rotation order. Math3D uses the appropriate signature, so host-specific rotation order remains part of the workflow's runtime requirements.

### Built-in Geometry nodes

| Node | Behavior to account for when authoring a graph |
|---|---|
| Points 3D | Regular grids may generate fewer points than requested. Normals, when enabled, have one XYZ triple per point. Analytic point modes work without LiteGL. Mesh-sampling modes require a mesh host. |
| Points to Instances | Produces a reusable array of matrices. With autoupdate enabled, source identity, revisions and orientation changes can rebuild it. |
| Transform | Transforms packed vertices or instance matrices. It retains topology and other supported buffers, and updates normals with an inverse transpose when available. Without mat4, the input passes through. |
| Polygon and Extrude | Polygon generates an XZ line loop. Extrude follows source revisions and generates side triangles. It retains the saved cap settings for compatible round trips. |
| Geometry Eval | Runs trusted vertex code when `LiteGraph.allow_scripts` is enabled. Otherwise the input passes through. Successful recomputations publish a new output revision. |
| Connect Points | Builds line-pair indices within the distance and probability settings. `max_connections` caps the number of outgoing pairs per source vertex. Zero is unlimited. |
| LiteGL adapters and render nodes | Mesh conversion and rendering use LiteGL. Mesh to Geometry exposes shared CPU buffers. Render Mesh and Render Points also depend on the host's camera setup. |

Geometry producers that reuse one object should advance `_version` when its data changes. Consumers may keep cached buffers until that revision changes. When an output shares buffers with its source, copy before editing if the source needs to remain intact.

### Built-in Strings nodes

Compare uses loose equality. Concatenate joins values in order and passes the other operand through if either input carries `undefined`. Contains performs a case-sensitive substring search or checks array membership.

Split uses its saved separator when the separator input is null or undefined. A blank separator splits on a space. To Table splits trimmed lines into fields and outputs `null` with zero rows when the input is empty, disconnected or invalid. Its delimiter handling leaves quotes as ordinary characters.

To Fixed formats numbers with 0–100 decimal places. Out-of-range precision is clamped at execution time, so a saved value outside the valid range can still be opened and edited.

Join, Format and the other new text nodes keep empty fields and Unicode text, and treat separators and search text literally. Positions count UTF-16 units, as in JavaScript, and start at 0; a negative position counts from the end. Replace changes every match unless `all` is off. Trim, Lowercase and Replace also take a list of texts. Format fills `{name}`, `{0}` and `{address.city}`; `{{` writes a brace, and `missing` decides what an unknown name becomes.

### Built-in Lists nodes

| Node | Behavior to account for when authoring a graph |
|---|---|
| Make List and Concat | A free input appears when the last one is wired. In Make List a wire without a value gives `null`, so positions stay the same. |
| Insert, Remove At and Slice | Negative positions count from the end. Insert at -1 appends. Remove At outside the list removes nothing. |
| Sort | `auto` sorts numbers by value and everything else as text; choose `number` for numeric text. Missing values go last in both orders. `field` sorts objects by a field or path. |
| Filter by Field and Pluck Field | A field may be a path such as `address.city`; without one, the item itself is compared. Text typed in `value` is read as a number, boolean or text to match. Pluck Field gives `null` for a missing field. |
| Includes and Index Of | Compare the exact value: `"1"` is not `1`, and an object matches only itself. |

### Built-in Objects nodes

| Node | Behavior to account for when authoring a graph |
|---|---|
| Make Object | `fields` lists the field names, and each becomes an input. Renaming a field keeps its wire. A field without a value is left out. |
| Has Key, Get Path, Values, Entries and Remove Key | Read own fields only, so `toString` is not a key. Get Path tells a field that is `null` from one that is missing with `found`. Remove Key returns a copy. |
| Properties and Object Keys | List own enumerable keys. An absent input yields an empty list. |
| Get Property and Property Widget | Read a named property. Get Property publishes undefined for a missing key. Property Widget keeps its picker and value current as the input changes. |
| Method Widget | Refresh lists callable data properties without invoking getters during discovery. Select a method, wire its arguments and trigger execute or new. The node clears method and result when it loses the receiver. |
| Evaluate Object | Evaluates a trusted JavaScript expression only when `LiteGraph.allow_scripts` is enabled. Disabled or invalid expressions output null. |
| Event Function | Produces a callback that fires the existing executed port. Call arguments are omitted. |
| Set Property and Merge Objects | Set Property mutates the incoming object. Merge retains its output, lets B overwrite A on each execution, and keeps older keys until Clear. Copy output data before storing independent snapshots. |
| JSON Editor+ | Navigate own JSON fields and use set to apply the selected value. A blank selection addresses the root. Paths use the existing dotted format. |

### Built-in Graphics nodes

| Node | Behavior to account for when authoring a graph |
|---|---|
| Plot and Frame | Plot keeps recent samples across the visible width. Frame previews the image or canvas it receives. |
| Image | Set a URL for a reusable source. A dropped file lasts for the current session and must be selected again after reopening. The frame is null while a replacement loads. |
| Image Fade and Crop Image | Both reuse their output canvases. Fade uses its saved fade value when no usable number arrives. Crop clears its canvas each step and outputs null when the source image is missing. |
| Canvas, Draw Image and Draw Rectangle | Canvas provides a shared drawing surface. Both draw nodes modify that surface and restore its drawing settings. Draw Rectangle uses its saved color. Opacity scales the canvas's current alpha for that draw. |
| Video | A normalized time input from 0 to 1 seeks and pauses the video. The time and duration outputs report seconds. Replacing the URL clears the old frame and timing data. |
| Webcam | Run the graph to request browser camera permission. Stopping the graph or removing the node releases capture. Optional outputs report the frame dimensions and stream events. |

### Built-in Color nodes

Palette interpolates between the usable stops in `colorA` through `colorD`, in that order. Enter three- or six-digit hex RGB values, with an optional `#`. Four- and eight-digit values use their RGB channels. Empty and invalid stops are skipped. A single stop gives the same color at every factor. With no usable stops, both outputs are null.

Wire `f` to choose a position from 0 to 1. Values outside that range are clamped, and missing or non-numeric inputs use the midpoint. `Color` publishes a fresh three-channel array scaled to 0–1. The legacy `Hex` output publishes an opaque CSS `rgba(...)` string.

### Built-in Input nodes

Gamepad polls the host's Gamepad API on each graph step. Press a button to make the controller available to the browser. The node scans for a connected controller starting at the zero-based `gamepad_index`. Values within the `threshold` dead zone are reported as zero.

The default outputs expose the left stick components and `button_pressed`. Add optional outputs for stick vectors, the right stick, triggers, buttons and the directional pad. Stick vectors are reused between steps. Unavailable controllers and missing controls produce neutral data. Directional outputs retain their numeric masks of left 1, right 2, up 4 and down 8. The `hat` output combines them.

`button_pressed` sends the button name when a press begins, including `up`, `down`, `left`, `right` and `home`. Optional named events such as `a_button_event` fire without a payload. Both read the same sampled controller state as the data outputs.

### Built-in MIDI nodes

| Nodes | Behavior to account for when authoring a graph |
|---|---|
| MIDI Input, Output, and CC | Device nodes use Web MIDI. Select a port and start the graph to listen. Input updates its data output before emitting events. Output accepts a MIDI event or bytes on Send. CC reads the last known controller value. |
| MIDI Event, Filter, and Show | Event builds a message from the selected command, zero-based channel, and data bytes. Assign copies an incoming message. Filter uses `-1` for unrestricted fields and Learn saves the next message as its filter. Show displays the latest message. |
| MIDI Generator, Transpose, and Quantize Pitch | Generator accepts comma-separated notes and emits a matching note-off. Transpose shifts notes by semitones. Quantize uses the nearest scale note with lower-note precedence on ties. Both preserve the channel and pass through non-note messages. |
| MIDI fromFile and Play | File loading needs the host's MidiParser. Enter a reusable URL or reselect a dropped file after reopening. Play sends MIDI through and uses AudioSynth for local audio when available. |
| MIDI Keys | Incoming notes light the keys and pass through. The on-canvas keyboard releases the original pitch when the pointer leaves the held key or is released. |

Existing wired controls on MIDI Event, Generator, Transpose, and Play retain their sampled values according to the node's legacy behavior. MIDI File retains its existing playback clock and track cadence.

### Built-in Audio nodes

| Nodes | Behavior to account for when authoring a graph |
|---|---|
| Source and Convolver | Enter a reusable URL or drop an audio file. Replacing a source releases the prior load. Source also ends the voices from the old file. Dropped files must be selected again after reopening. |
| MediaSource | Running the graph requests microphone permission. The optional Play and Stop actions unmute and mute input. Stopping the graph or removing the node releases capture. |
| Oscillator and Destination | Start the graph to play the oscillator. Stopping and restarting creates a new native oscillator and keeps the graph's audio connections. Destination uses the browser's audio output. |
| Gain, Mixer, Delay, Biquad Filter, Dynamics Compressor, and ADSR | These nodes use native Web Audio processing. Wire audio between their audio ports. Numeric inputs control parameters while preserving saved settings. |
| Analyser, Visualization, and Signal | Analyser reuses byte arrays for spectrum and waveform data. Connect the spectrum to Signal to read a frequency in hertz. Visualization draws the sampled bytes. |
| Audio Script | Custom processing requires trusted code and `LiteGraph.allow_scripts`. With scripts disabled, audio passes through. |

### Built-in Network nodes

| Nodes | Behavior to account for when authoring a graph |
|---|---|
| WebSocket client | Set the endpoint, then run the graph. Use actions to send messages, or enable automatic data input sends. Reconnect waits for the configured interval. Incoming data is published before its event. |
| HTTP Request | Set or wire `url`, then use Fetch or the request action. Successful responses publish text before `ready`. Failures clear the output and trigger the optional `error` event. A new request replaces an earlier one. |
| WebRTC | Wire the initiating peer's offer into the answering peer, then wire the answer back. STUN and TURN settings are available for remote connections. The graph exchanges signaling through these ports. |
| Socket.IO and browser OSC clients | Both require their optional libraries and connect from the browser. Trigger SEND to send a message. The OSC client uses a WebSocket bridge. |
| Node.js WebSocket, Socket.IO, OSC, and UDP servers | Use the Node bundle. Set the listener endpoint and run the graph, or use explicit actions where available. UDP publishes decoded JSON or raw text. OSC publishes the received message object. |

Stopping a graph or removing a node closes its owned connections or aborts its pending request. Server nodes can finish closing asynchronously. Hosts can use `stopAsync` or `whenIdle` to wait for the port to be released.

#### Gamepad host metadata

`LiteGraph.getNodeType("input/gamepad")` exposes the historical `zero`, `buttons`, `mapping`, `mapping_array` and `CENTER/LEFT/RIGHT/UP/DOWN` fields. `buttons` has 13 labels ending in `home`; `mapping_array` and `mapping` cover the first 12 buttons. These host metadata tables are separate from native Gamepad indices: native button 12 is `up`, and native 16 is `home`. Their contents do not remap controller sampling. The hat bits remain left=1, right=2, up=4, down=8 and center=0. Use the catalog's type-only `GamepadInputConstructor` interface for a typed constructor lookup. No new runtime constructor export is required.

#### Results and resource phases

Built-in nodes have distinct result contracts. File keeps its last successful data while another valid source loads, then publishes the new result or clears on an error; a missing wired source is published as missing. Selector publishes the selected input even when it is undefined. A property reader publishes the current object's property and propagates an absent object. Image replacement clears its old frame immediately and publishes a frame after the next execution with a loaded image. These contracts do not imply one universal missing-value sentinel.

For explicit held state, use `basic/data_store` and send `assign` when the value should be captured. It retains that value until another assignment, also [from round to round of a loop](#a-value-kept-from-round-to-round); `serialize` controls whether the capture is saved. This is a deliberate graph edit when migrating an implicitly held workflow, rather than an automatic rewrite of old documents.

Readiness, configure, Start, Stop and removal have different jobs. A dependency becoming ready does not grant ownership of a removed node's resources. Configure restores saved configuration; transient requests, sessions and device handles are not restored from JSON. Start may rearm acquisition; execution/manual stepping may perform it. Stop cancels pending File work and closes graph-owned WebSocket/WebRTC sessions, while completed File data and WebSocket's last received values can remain inspectable. WebSocket Start permits reconnection on execution; WebRTC needs fresh signaling after closing. Removal releases resources and invalidates their callbacks. Neither Stop nor removal can revoke an already shared JavaScript object held by another node.

The compatibility review's [result/session ledger](../agents/plans/2026-12-10-node-base-result-session-ledger.md) distinguishes current behavior from pending decisions about historical held values and persistent host sessions. Existing defaults are unchanged by this follow-up.

#### WebRTC host helpers

`network/webrtc` keeps `handleOffer(json)` and `handleAnswer(json)` for hosts written against earlier versions. Each returns a Promise for the same queued SDP work as `applyDescription(json, "offer" | "answer")`; repeated identical descriptions share that work. The old names log a deprecation warning once per helper per loaded runtime, have no removal date, and keep the existing caught-error behavior. New hosts can call `applyDescription` or use the graph's offer/answer inputs.

These Promises finish the queued SDP operations, not ICE gathering. Offer/answer outputs are published when gathering completes. A stopped, removed or replaced peer cannot publish a late answer or failure through the current node. `setupDataChannel()` still binds the channel already assigned to `dataChannel`; `setupDataChannel(channel)` accepts one explicitly. Rebinding the same channel does not close it, and replacing a channel releases the one previously owned by the node.

#### Host-approved WebSocket objects

A type-1 packet can carry `{object_class: "Point", x: 3, y: 4}` in its `data` field. Unknown markers remain plain data, even when a constructor with that name exists on `LiteGraph`. MIDIEvent keeps its built-in decoding by default. A host that needs another object type can install a synchronous converter on a particular live node:

```js
class Point {
    constructor(x, y) { this.x = x; this.y = y; }
}
const socket = LiteGraph.createNode("network/websocket");
const dispose = socket.registerObjectDecoder("Point", data => {
    if (typeof data.x !== "number" || !Number.isFinite(data.x) ||
        typeof data.y !== "number" || !Number.isFinite(data.y)) {
        throw new TypeError("Point coordinates must be finite numbers");
    }
    return new Point(data.x, data.y);
});
// Call dispose() when this conversion is no longer wanted.
```

Only type-1 payloads with their own string `object_class` field are eligible, after room filtering. The converter returns the value published before the receive events; false, zero, empty string, null and undefined are valid results. A registered converter takes precedence for its exact marker, including an explicit host override of MIDIEvent. A converter that throws or returns a Promise/thenable falls back to the original data, warns once for that registration, and never publishes an asynchronous result. Converters must validate the fields they use; they are trusted host code, not code provided by a workflow or packet.

Registrations remain on that node across ordinary Stop/reconnect, are cleared on removal, and are not serialized or copied to clones. Install them again on newly loaded nodes. The disposer is idempotent and cannot remove a newer registration for the same marker. Saved properties cannot register executable converters. This provides a migration path for supported non-MIDI packets without restoring the former unrestricted constructor lookup.

TypeScript hosts can use `LiteGraph.createNode<WebSocketClientNode>("network/websocket")` or `LiteGraph.createNode<WebRTCNode>("network/webrtc")`, importing those types from the catalog entry. They are instance interfaces, not runtime constructor exports; `RemoteObjectDecoder` describes the converter callback.

### Built-in HTML nodes

| Nodes | Behavior to account for when authoring a graph |
|---|---|
| DOM Selector and DOM Selector All | Query the host document using CSS. Selector returns the first match, null when there is no match, or false for invalid CSS. Selector All returns a static NodeList for a valid query and null for an invalid or missing selector. |
| Html Node and Json View | Html Node renders trusted markup and preserves its child elements until the markup changes. Json View displays keys and values as text, limits nesting, and inspects own data without invoking getters. |
| HTML Listener and HTML Remove Listener | Add a listener with an action and pass its handle to the remove node. Repeating an add for the same node, element, and event type reuses the handle. Each listener node owns its registrations until explicit removal or node removal. |
| HTML GET Value and HTML SET Value | Read or set a control value or text content. Checkboxes and radio buttons use checked state. Null or undefined writes leave the element unchanged. |
| HTML Create El, Append Child, and Remove element | Create produces a detached element from the selected tag and trusted content. Append and Remove mutate the DOM and report their outcome. |
| HTML Css | Apply an inline style using a CSS property name or its JavaScript form. Custom properties such as `--accent` use the native style API. |

### Built-in Interface nodes

| Nodes | Behavior to account for when authoring a graph |
|---|---|
| Button | Click the node or Activate when collapsed. The event carries the saved message. The boolean output goes low when the press ends or is cancelled. |
| Toggle and Combo | Changes publish the effective value before the event. Toggle uses its wire while connected and the saved value after disconnecting. Set Combo choices with a semicolon-separated list. |
| Number, Knob, H.Slider, and Inner Slider | Number supports clicks, vertical drag and typed edits. Knob drags vertically, H.Slider drags horizontally, and Inner Slider uses the built-in slider. The direct drags save one edit per gesture. |
| Progress and Text | Connect a value or use the saved setting. Progress limits its bar to the configured range. Text displays multiline strings or formatted numbers. |
| Panel | Draws a decorative gradient with a configurable border radius and shadow. |

### Watch tree display

Choose **Tree** on `basic/watch` to expand objects and arrays. Click **Load More** to reveal additional sampled children, and resize the node to show more rows. Expansion state stays in the current editor session. The tree refreshes when the graph samples a value or its input connection changes, and it inspects own data without invoking getters.

Workflows saved as `watch/value` reopen as `basic/watch` with Tree selected, keeping their input link, size, execution mode, and clipping setting.

### WebGL textures

- **Texture** reads an available texture from its optional `in` port, the current drop, or the named texture in the host's repository, in that order. With no source it clears the texture and optional dimensions. Its Filter setting changes magnification on the shared texture. A dropped image or DDS file is loaded into the current session. A saved graph keeps the name, so reopening requires that name to resolve in the host's repository.
- **Color** outputs a 1×1 texture. Optional RGB, RGBA and channel inputs override the saved color for the current sample. Disconnecting restores the saved components.
- **Downsample** halves the dimensions of a 2D texture per iteration, with a minimum of 1×1. The output is backed by the GPU texture pool and is held by the node until a successful replacement or removal. Use a copy when retaining it independently of later executions.

### WebGL effects and texture reuse

- **Lens**, **FX**, and **Vigneting** use a separate output texture for the saved **reuse** setting, as they do for **copy**. **Pass through** returns the incoming texture directly.
- **Bokeh** uses an image and a mask. Connect **Blurred** to supply a separate blurred image, and set a shape asset or connect **Shape** for the highlights. A wired Shape takes precedence over the saved asset.
- **Operation**, **Warp**, **LUT**, **Mix**, **Edges**, and **Matte** update their selected texture in **reuse** mode. The same texture object goes downstream, so other consumers of that texture can see its new pixels. **Mix** can select the wider input when **size_from_biggest** is enabled. Choose **copy** to keep the source pixels available to other branches.

## Widgets

Open **Details** from the editor toolbar. Node types can opt into **Create input** with `static allowCustomInputs = true`. Declared optional inputs and property bindings are available independently. Custom outputs are off by default: **Create output**, **Expose as output** and widgets on outputs appear only when `LiteGraph.Node.CustomOutputs` (Options: *Allow custom outputs and output widgets*) is on, or when the node type sets `static allowCustomOutputs = true`; a type can refuse them with `false`. A disabled entry names the setting. With them on, the Outputs section can create a typed port; its widget is the output's value, and an event output gets a button that fires it. A computed output never offers a widget. A widget on a computed output from an older document only shows the output's value. The Inputs section can attach widgets to existing data ports. The Properties and Widgets sections can expose a value as an input or output, show a property widget, or bind a standalone widget to a property. The node’s right-click menu offers the same controls under **Create input**, **Create output**, and **Expose value**. Use **Expose all** to expose eligible visible properties as inputs, outputs, or widgets in one undo step. Existing bindings are reused. A same-name native port with no binding declaration keeps its own behavior and the new property port receives a distinct name. An unconnected input uses its editable local value. A connected input uses the wire even when it carries undefined, null, false, zero, or an empty string. Disconnecting restores the local value, including after saving and reopening. Node authors can declare native associations with `static inputProperties = { column: "col" }` to reuse an existing socket when exposing a property. The port’s **Slot widget** menu controls when to show the widget.

```js
this.addWidget("slider", "Gain", 0.5, (v) => {}, { min: 0, max: 1 });
this.addWidget("combo", "Mode", "red", null, { values: ["red", "green"], property: "mode" });
this.addWidget("number", "Size", 4, null, { min: 1, max: 64, step: 1, socket: true });
```

| Built-in type | Value |
|---|---|
| `number` | Drag or type a number. Arithmetic is allowed, through a safe parser |
| `slider` | A number with a slider |
| `combo` (alias `enum`) | Choose from `values` (an array or a `{label: value}` object) |
| `text` (alias `string`) | A compact preview with a [single-line or multiline editor](#editing-text-and-numbers) |
| `toggle` (alias `boolean`) | On / off |
| `button` | Runs its callback |
| `color` | A swatch and its text. Click the swatch to open the colour picker (the alpha suffix is kept), or the label to type any CSS colour |
| `vector` | One draggable field per component. It is used for `vec2`, `vec3` and `vec4` |

**Widgets by value type:** `addWidget` also takes any [value type](#value-types). `addWidget("int", "Count", 3)` gives a number widget with `step: 1` that rounds. `addWidget("vec3", "Offset")` starts at `[0, 0, 0]`. `addWidget("INT")`, `addWidget("FLOAT")`, `addWidget("COLOR")` and the other ComfyUI-style names work too. The widget keeps the type name it was given.

**Options:** `property` binds the widget to `node.properties[name]`. Set `this.serialize_widgets = true` to save widget values.

**Widget input:** `socket: true` (or `node.addWidgetInput(widget)`) puts an input on the widget's row. While that input is linked, the widget is disabled and `node.getWidgetValue(widget)` returns the linked value.

**Custom types:** extend `BaseWidget`, implement `draw(ctx, node, width, y, H, env)` and `onPointer(event, env)`, then call `LiteGraph.registerWidgetType("mytype", MyWidget)`.

### Editing text and numbers

Double-click the body of **Text** (`widget/text`) to edit its saved value. Open **Details** for its display settings. A connected input supplies the displayed value and makes the field read-only. Disconnect it to return to the saved value.

* **Layout** starts with **Wrap lines** and **Clip to node** on. Resize the node to reflow the text. An ellipsis marks hidden content. Turn off clipping to let lines extend below the node, or turn off both options for unrestricted lines. Explicit line breaks and legacy `\n` escapes work in every mode.
* **Collapsed text** defaults to a one-line preview. Choose the first line, the node title, or the title and value together. The collapsed node only draws its header.
* **Appearance** controls the font, size, color and glow. **Numbers** sets the decimal places for numeric inputs.

In **Text**, **Const String** and multiline fields, press Enter to insert a line and Ctrl+Enter or ⌘+Enter to apply. Escape cancels. Details also applies edits on blur. Automatic text fields start compact and expand when you paste multiple lines, press Shift+Enter or exceed 80 characters. Long text in Details grows to a scrollable, resizable field. Selecting, copying, pasting and undoing text work inside the editor.

Number popups select the current value for replacement and preview the result of expressions such as `2*8+1`. Use the − and + buttons or the arrow keys to step. Shift multiplies the step by ten and Alt divides it by ten. Enter applies the result. Invalid expressions keep the editor open.

Node authors can set `multiline` to `true` or `false` to force a mode. `singleWord` disallows whitespace and takes precedence over multiline. `maxLength` uses the browser's UTF-16 length limit. These options constrain editing and leave incoming wire data unchanged.

```js
this.addProperty("notes", "", "string", { multiline: true });
this.addWidget("text", "Key", "", null, { singleWord: true, maxLength: 32 });
canvas.prompt("Label", label, save, event, { multiline: false, maxLength: 60 });
canvas.prompt("Speed", speed, save, event, { type: "number", min: 0, max: 10, step: 0.25 });
```

The fifth argument of `canvas.prompt` still accepts the original multiline boolean. A custom display can set `autoInputWidget: false` and `showValue: false` on its input to avoid duplicate controls and connected previews. Implement `getCollapsedText()` to supply a summary in the collapsed header.

## Value types

`LiteGraph.valueTypes` says, for each type of value, how it is edited: its canvas widget, its panel editor, default options, coercion, validation, formatting, and the help the panels show. The same entry serves `node.addWidget(type)`, the node panel's property rows, settings, subgraph inputs and the property dialog.

```js
LiteGraph.registerValueType("percent", {
    base: "number",                       // inherits everything else; options are merged
    aliases: ["PERCENT"],
    label: "Percentage",
    description: "A number from 0 to 100.",
    examples: ["50", "12.5"],
    widget: "slider",                     // canvas widget (LiteGraph.widget_types)
    editor: "slider",                     // panel editor (LiteGraph.panel_editors)
    options: { min: 0, max: 100, step: 1, unit: "%" },
});
```

| Type | Aliases | Canvas widget | Panel editor |
|---|---|---|---|
| `boolean` | `bool`, `toggle`, `BOOLEAN` | toggle | switch |
| `number` | `float`, `double`, `FLOAT` | number | number field (arithmetic, arrow keys, drag the label) |
| `int` | `integer`, `INT` | number (`step: 1`, rounded) | number field |
| `slider` | | slider | range and number |
| `string` | `str`, `STRING` | text | text field |
| `text` | `multiline`, `textarea` | text | growing text area (Ctrl+Enter applies); on the node, `options.lines` rows (default `LiteGraph.Widget.TextLines`) |
| `enum` | `combo`, `COMBO`, `select` | combo | select (with a filter above 12 choices) |
| `color` | `colour`, `COLOR` | color | swatch, picker, text, presets |
| `vec2`, `vec3`, `vec4` | `VEC3`, … | vector | X / Y / Z / W fields |
| `array`, `object` | `list`, `json`, `dict` | text | JSON (a parse error keeps the old value) |
| `code` | | text | the code pad |
| `resource` | `file`, `url`, `texture`, `image` | text | text, plus a "…" button when `options.pick(ctx)` is given |

**Choices of a property** (`values` of an `enum`, `choices` offered while typing a text) take every shape: an array of texts or of `{value, label}`, an object (an enum map: the key is shown and picked, its value is stored, as in `basic/variable`'s `container`), a function of `{target, name, options}` that returns one of those, or the name of a built-in list (`nodeTypes`, `linkStyles`, `slotTypes`). `PanelBuilder.normalizeChoices(source, ctx)` turns any of them into `[{value, label}]` and never throws.

**Customizing, from the broadest change to the narrowest:**
1. **Change a type everywhere:** `registerValueType("number", {...LiteGraph.getValueType("number"), editor: "slider"}, {replace: true})`. The disposer it returns restores the built-in type.
2. **Change how a type is edited in panels:** `LiteGraph.registerPanelEditor(name, {create(ctx) {...}})` (see [Panels](#panels)).
3. **Change how a type is drawn on the canvas:** `LiteGraph.registerWidgetType(name, cls)`.
4. **For one node class:** use the property info in `addProperty(name, value, type, info)`, `static widgets_info`, or `static "@prop"`.
5. **For one node instance:** use `onGetPropertyInfo(name)` and `onAddPropertyToPanel(...)`.

Extensions register value types as `ctx.valueTypes.register(...)`, and they are removed with the extension.

## Panels

**Node details panel:** right-click a node and choose **Details**, or select it and use **Details** in the editor toolbar. It has:
- a header with the type, id, category, pack, deprecated and experimental chips, a warning about missing capabilities, the description and `def.usage`;
- these sections: General (title, mode, colour, shape, collapsed, pinned), Properties, Widgets, Inputs, Outputs (a link selects the node at the other end), Execution (declaration, state, `checkExecution` issues) and Advanced (position, size, colours, JSON).

Each edit is one undo step, and a drag (scrub, slider, colour picker) is one step too. The panel updates when the node changes on the canvas. Its ⌖ button makes it follow the selection (setting `LiteGraph.Panel.FollowSelection`, which is on in the Editor).

**Several items at once:** select two or more nodes, groups or reroutes and press Alt+I, or choose **Edit selection…** in a menu. While Details follows the selection it changes to this panel by itself (setting `LiteGraph.Panel.InspectSelection`).
- It shows the fields that the selected items share. **mixed** marks a field whose values differ: the field shows the first item's value, the tooltip lists the others, and a click gives that value to all.
- Each edit is one undo step. A field changes only the items it applies to: Mode the nodes, Colour nodes and groups, X and Y everything that is not pinned. Properties are those every selected node has, with the same type.
- In code: `showSelectionInspector(canvas)`, and `registerSelectionField({id, label, kinds, info, get, set})` for a field of your own. `registerPanelSection` with `panel: "selection"` adds a section; `ctx.items` holds the items.

**Presets:** right-click a node and choose **Presets → Save as preset…** to keep its values under a name, then apply them to other nodes of its type. Details has the same list. Applying one is one undo step, also for several selected nodes.
- They are the setting `LiteGraph.Node.Presets`, so settings files carry them. Properties whose name suggests a password, token or key are never saved.
- A node type brings its own with `static presets = { Loud: { properties: { gain: 2 } } }`.
- In code: `listNodePresets(type)`, `saveNodePreset(node, name)`, `applyNodePreset(nodes, name)`, `removeNodePreset(type, name)`.

**Problems panel** (Alt+P): the errors, warnings and notes of the document, live. The → button shows the node, also inside a subgraph; some problems offer a fix. It lists `graph.diagnostics`, so what a host or pack reports there appears too. `LiteGraph.Problems.Show` sets the level, `LiteGraph.Problems.Highlight` the outlines on the canvas.

**Trace panel** (Alt+T): press **Record** and run the graph to see which nodes ran, how often and how long, and the last calls in order. It stops when it closes. In an engine that runs a copy, it shows the copy if the host [says so](#tracing-a-run). See [Tracing a run](#tracing-a-run) for the same in code, and `LiteGraph.Trace.*` for its limits. With breakpoints it also shows the stop and its values ([guide](#breakpoints-pause-and-step)).

**Options panel:** opened with "Options" in the canvas menu (`LiteGraph.showCanvasOptions`). It has three tabs:
- **Graph:** the execution model, with help and document facts.
- **Canvas:** this canvas's options with labels, tooltips and categories (`LGraphCanvas.optionInfo`). "Save canvas as defaults" writes them to `LiteGraph.Canvas.Defaults`, which new canvases apply.
- **Settings:** every `LiteGraph.settings` definition, grouped by category, each with a name, a tooltip (the **?** shows it) and, for choices and numbers, labelled options and a range. Its footer has **Export settings…** (only what you changed, or all), **Import settings…** and **Reset settings…** (favourites, recent nodes and panel layout are kept).

**Settings files** (`.lgsettings.json`) hold settings as data, never code:

```json
{ "litegraph_settings": 1, "about": "optional text", "values": { "LiteGraph.Canvas.Reroute.DoubleClick": "remove" } }
```

- `LiteGraph.settings.toJSON({changed = true, prefix, includeHidden})` writes one; `load(file, {strict, prefix, asDefaults})` applies one and returns `{applied, unchanged, pending, refused}`.
- Every value is checked against its setting (`settings.check(id, value)`): a wrong type, a number out of range or a choice that is not an option is refused, with a reason naming what is allowed, and changes nothing. `strict` throws on the first refusal before applying anything.
- A value for a setting no extension has defined yet is kept, and checked when that setting is defined.
- A setting defined with `fromFile: false` is never set from a file.
- **Startup file:** `asDefaults: true` makes the file's values the defaults: what the user changed still wins and nothing is stored. The editor does this with `?settings=<url>` (same origin only), or `?settings` alone for a `settings.json` beside the page. A host calls `LiteGraph.settings.load(file, {asDefaults: true})` itself.
- Example: [apps/editor/settings/classic-reroute-gestures.lgsettings.json](../apps/editor/settings/classic-reroute-gestures.lgsettings.json) brings back the reroute gestures from before the reroute editing work.
- **Writing settings:** every setting needs a `name`, a `type`, a `tooltip` (what each value does, and what off means) and a valid `default`; combo options are `{text, value}` and numbers have `min` and `max`. Stored state that is not a preference is `hidden: true`. A toggleable extension needs a `description`, which its enable switch shows as its tooltip. `test/settings-quality.test.js` checks all of this for the core and the bundled extensions.

**Settings profiles** (Options → **Profiles**) are named settings files to switch between. **Save settings as profile…** keeps what you changed; **Use** sets every setting to the profile's value, or to its default when the profile does not name it.
- What you had changed before a switch is kept as the profile *Before the last switch*.
- A profile can switch other extensions on and off. It never sets hidden state such as favourites, settings marked `fromFile: false`, or `allow_scripts`.
- A host brings its own: `getSettingsProfiles().register("Teaching", file)`, with a settings file as above. Users can switch to it but not change it. `use(name)`, `save(name)`, `add(name, file)`, `list()` and `remove(name)` do the rest.

**Map and list settings** (Options → Settings) show a table instead of a JSON box: **Quick node keys** (`LiteGraph.Canvas.QuickNodes`) is a key → node type table with a picker of the registered node types; **Active link styles** (`LiteGraph.Canvas.LinkStyles`) and **Slots whose links stay hidden** (`LiteGraph.Canvas.HiddenLinkTypes`) are ordered lists. A row that is not valid (an empty or duplicate key, a duplicate item) is flagged and the value is not saved until it is fixed; a name that is not registered (yet) only gets a warning, because an extension may register it later. Entries that are not text, such as the map under a node filter's name in Quick node keys, stay as they are, and **Edit as JSON** shows the raw value. The stored value and settings files are the same JSON as before. A setting of your own asks for the same editors in its definition: `{id, type: "json", editor: "map" | "list", editorOptions: {keyLabel, valueLabel, itemLabel, choices, warnUnknown, keyCase, validateKey, validateValue, addLabel}}`, where `choices` is an array, a function, or one of `nodeTypes`, `linkStyles`, `slotTypes`.

Under **Options → Settings**, search for **Panel auto-hide**. **Manual close** keeps panels open until you close them. **Click outside** closes when you click elsewhere. **After losing focus** waits for the **Panel focus-loss timeout** (1,200 ms by default). Returning to the panel cancels the timer. The preference also applies to the node palette and the starter workflow panel.

**Both panels** have:
- search (across all tabs), sorting (category or declared order, A–Z, modified first), and a "Modified" filter;
- reset to default (↺) and a "?" toggle that shows the description and examples;
- remembered collapsed sections, a resizable width, and a ⇆ button that docks the panel on the other side (settings `LiteGraph.Panel.*`).

**Property info keys** (all optional) are read from `addProperty(name, value, type, info)`, `widgets_info`, `"@prop"` or `onGetPropertyInfo`:

| Key | Effect |
|---|---|
| `label` | Row label (the property name stays the key) |
| `tooltip` | Shown on hover |
| `description`, `examples` | Shown by the row's "?" toggle |
| `min`, `max`, `step`, `precision`, `unit` | Numbers: clamping, arrow and drag steps, display |
| `values` | Choices: an array, a `{label: value}` map, or a function |
| `widget` / `editor` | Pick an editor by name (`"slider"`, `"code"`, a registered one) |
| `readonly` | Shown as text, not editable |
| `multiline`, `placeholder` | Text fields |
| `section`, `order`, `hidden` | Grouping, ordering, hiding in the node panel |
| `default_value` | Enables reset and the modified marker (`addProperty` sets it) |

```js
class Mixer {
    constructor() {
        this.addProperty("gain", 0.5, "number", { min: 0, max: 2, step: 0.01, tooltip: "Output level", description: "Multiplies the mixed signal.", examples: ["0.5", "1.5"] });
        this.addProperty("tint", "#3399ff", "color", { section: "Look" });
        this.addProperty("offset", [0, 0, 0], "vec3", { section: "Transform" });
    }
}
```

**Adding sections:**

```js
LiteGraph.registerPanelSection({
    id: "stats", panel: "node", title: "Stats", order: 10,
    when: (node) => node.inputs?.length > 0,
    render: (section, { panel, node }) => panel.addRow({ name: "inputs", value: node.inputs.length, info: { type: "int", readonly: true } }),
});
```

`panel: "options"` with `tab: "graph" | "canvas" | "settings"`, or a new tab id with `tabTitle`, adds a section to the options panel. Extensions use `ctx.panels.registerSection` and `ctx.panels.registerEditor`.

**Building panels:** `canvas.createPanel(title, options)` keeps the former API (`addWidget`, `addHTML`, `addButton`, `addSeparator`, `clear`, `close`, …) and adds `addRow(spec)`, `addSection`, `addTabs` / `useTab`, `addToolbar`, `addNote`, `applyFilter` and `applySort`. Theme panels with the `--lg-panel-*` CSS variables.

## Drawing and interaction

`onDrawBackground(ctx, canvas)` and `onDrawForeground(ctx, canvas)` draw in node coordinates: `(0, 0)` is the top-left of the body. Only the foreground is drawn in live mode.

**Pointer and key hooks:**
- `onMouseDown(e, pos, canvas)`: return `true` to consume the event.
- Also `onMouseMove`, `onMouseUp`, `onMouseEnter`, `onMouseLeave`, `onDblClick`, `onKeyDown` and `onKeyUp`.

**Link tooltips:** give the output value a `toToolTip()` method to replace `[Object]`.

**Dragging links:**
- Dropping a link on a node body connects it to the slot that is highlighted while you hover: a compatible free slot first. `LiteGraph.snap_link_to_slot = false` turns this off.
- Shift-drag from an output moves all its links. Shift-drag from a linked input moves that link.
- A left or right click on a link's center marker opens the link menu: **Insert node…**, **Add reroute**, **Remove reroutes**, **Go to source** and **Go to target** (select and frame that node) and **Delete link**. A right click on the wire itself opens the same menu with **Add reroute here** at that point.
- Shift-drag on a wire or its marker moves the link's target end, as a plain drag did before (`LiteGraph.Canvas.Reroute.WireDrag` `move-input` brings that back without Shift).
- The canvas emits `link-drag-start` and `link-drag-end` (`outcome`: `connected`, `rejected`, `dropped` or `cancelled`), and `link-dropped-on-empty`, which is cancelable.

```js
canvas.events.on("link-drag-end", (e) => console.log(e.detail.outcome, e.detail.link));
```

**Badges and title buttons:**

```js
node.badges = [{ text: "v2" }];                                       // or functions of the node
LiteGraph.nodeBadges.register((node) => node.mode === 2 ? { text: "muted" } : null);
node.addTitleButton({ name: "run", text: "▶", onClick: (node, canvas) => node.trigger("run") });
```

Badges that would cover the title text are left out; buttons are always drawn.

| Setting | Default | Shows |
|---|---|---|
| `LiteGraph.Node.IdBadge` | off | the node id |
| `LiteGraph.Node.SourceBadge` | off | the node source, when it is not core |
| `LiteGraph.Node.LifecycleBadge` | on | "deprecated" / "experimental" |
| `LiteGraph.Node.LibraryBadge` | on | "loading libraries" while a node waits for its libraries, "library error" (with the message) when they failed |
| `LiteGraph.Group.HeaderToggle` | on | an ellipsis that opens the group menu |
| `LiteGraph.Canvas.SnapToItems` | on | align nearby nodes and groups with visible guides |

### Wires and reroutes

Reroutes are points a link passes through. They belong to the graph, not to a node, and are saved the way ComfyUI saves them (0.4 `extra.reroutes` and version 1 `reroutes` / `floatingLinks`).

**Basic reroutes and the Reroute editing extension:** the core loads, saves and draws reroutes (ComfyUI 0.4 and version 1), keeps floating ones, and has the basic gestures: a drag moves a reroute, Shift-drag starts a link from it, a double click selects it, and a link's centre marker opens the link menu (a drag on it moves the target end). Everything else below (drag and double-click modes, Alt+click, drops on reroutes, reroutes added along a wire, waypoints, **Add reroute here**, node on wire, Shift+Delete with links, the reroute commands and the ring drawing) comes from the **Reroute editing** extension (`litegraph.reroutes`, `src/extensions/reroutes.js`). It is on in the bundles and the editor; switch it off in **Options → Settings → Extensions** or with `LiteGraph.extensions.setEnabled("litegraph.reroutes", false)` for the basic, compatible behaviour. Its settings are the `LiteGraph.Canvas.Reroute.*` rows in the table at the end of this section, except the two hit radii, `LinkMarkers`, `Menu` and `HoverCard`, which the core owns.

**Gestures:** the setting column names `LiteGraph.Canvas.Reroute.*` settings. **Core** gestures also work with the Reroute editing extension off.

<!-- gestures:reroute:start -->
| Where | Gesture | What it does | Setting | From |
|---|---|---|---|---|
| Reroute | drag | moves it, with the rest of the selection | `Drag` | core |
| Reroute | Shift-drag, or drag its nub | starts a link from its source, routed through it | `Drag`, `Nub` | core; the nub: extension |
| Floating reroute | drag | starts a link through its chain | `FloatingDrag` | extension |
| Reroute | double click | selects its chain (core: the reroute) | `DoubleClick` | extension |
| Reroute | right click | its menu: the link's items, **Select chain**, **Remove reroute**, **Straighten reroute (Q)**, **Convert to a Reroute node** | `Menu` | core; Straighten and Convert: extension |
| Reroute | hover | the link card; the links through it light up | `HoverCard`, `ChainHover` | core; the highlight: extension |
| Reroute | Alt+click | removes it; its links stay | `AltClick` | extension |
| Selected reroutes | Delete / Shift+Delete | removes them / also the links through them | | core / extension |
| Selected or hovered reroutes | `Q` | straightens them | `StraightenTo` | extension |
| Wire | double click | adds a reroute there | `WireDoubleClick` | extension |
| Wire | right click | the link menu, with **Add reroute here** | `WireMenu` | extension |
| Wire | Alt+click | deletes the link | `AltClick` | extension |
| Wire | drag | pans and selects, like empty canvas | `WireDrag` | extension |
| Wire or centre marker | Shift-drag | moves the link's target end | | extension |
| Wire under the pointer | `R` | inserts a reroute in that segment | | extension |
| Centre marker | click or right click | the link menu | `LinkMarkers` | core |
| Centre marker | drag | adds a reroute and moves it (core: moves the target end) | `MarkerDrag` | extension |
| Dragged link | `R`, or a click while click-connecting | drops a waypoint | `Waypoints`, `WaypointKey`, `ClickToConnectClick` | extension |
| Dragged link | release on a reroute | connects through it | `DropOnReroute` | extension |
| Dragged link | Escape | removes the waypoints of that drag | | extension |
| Dragged link | release on empty space | the menu, with **Add reroute here** | `ReleaseMenuReroute`, `MenuNodeRoute` | extension |
| Dragged node | drop on a wire | inserts the node into that link | `NodeOnWire` | extension (off by default) |
<!-- gestures:reroute:end -->

Keys can be changed in **Keyboard Shortcuts**. A settings file (`.lgsettings.json`, see [Panels](#panels)) brings back older gestures: [classic-reroute-gestures.lgsettings.json](../apps/editor/settings/classic-reroute-gestures.lgsettings.json).

**Reroutes:**
- Dragging a reroute moves it; Shift-drag starts a new link from the output that feeds it, routed through it. `LiteGraph.Canvas.Reroute.Drag` `link` swaps the two.
- Dragging a floating reroute (one connected on one side only) starts a link from the chain's free end: from an output, the new link connects through the whole chain; from an input, you drag toward an output and the input is fed through the chain. Shift-drag still moves it. `LiteGraph.Canvas.Reroute.FloatingDrag`: `connect` (default, the whole chain), `connect-here` (only the reroutes up to the one dragged), `move`.
- A right click on a reroute opens the same menu as a link's centre marker, for the link through it (one submenu per link when it is shared), plus **Select chain** and **Remove reroute**, and the items for the reroute itself: **Straighten reroute (Q)** and **Convert to a Reroute node** (menu location `reroute`). Hovering it shows the link card. `LiteGraph.Canvas.Reroute.Menu` and `HoverCard` turn these off.
- A double click selects its chain: every reroute on the links through it (`canvas.selectRerouteChain`). `LiteGraph.Canvas.Reroute.DoubleClick` `remove` removes it instead.
- Drop a dragged link on a reroute: from an input, the input is fed by the reroute's source, routed through it; from an output, every link through the reroute takes that output as its source and keeps its route, and a floating chain left on an input becomes a link again. While dragging, the reroute shows a ring and what the drop would do ("Rewire 2 links to this output"), or a dashed ring and why not; a refused drop shows the reason and puts a moved link back. `LinkConnector.planRerouteDrop` / `dropOnReroute`.
- Alt+click removes one reroute; its links stay. Delete removes the selected reroutes the same way; Shift+Delete also removes the links through them.

**Adding reroutes on a wire:** reroutes are added on purpose, not by every drag.
- A double click on a wire adds a reroute there and selects it.
- Dragging a link's centre marker adds a reroute there and moves it with the pointer: one undo step. This is the only drag that creates one (`LiteGraph.Canvas.Reroute.MarkerDrag` `move-input` moves the link's target end instead).
- A link that runs through reroutes has no centre marker: its reroutes are its handles (`LiteGraph.Canvas.Reroute.LinkMarkers`: `last` draws one on the last segment, `all` on every segment, as before).
- Dragging the wire body pans and selects like empty canvas. `LiteGraph.Canvas.Reroute.WireDrag` `reroute` adds a reroute in the grabbed segment instead (a link that already has reroutes keeps their order); `move-input` moves the target end.
- Alt+click on a wire deletes the link.
- `LiteGraph.Canvas.Reroute.NodeOnWire` `insert`: a single node with no links, dragged onto a wire, is inserted into that link where it was dropped, in the move's undo step. Off by default.
- In code: `graph.addReroute(pos, link, {segment})` (segment 0 is next to the origin), `canvas.insertRerouteOnWire(link, segment, pos)`, `canvas.wireAt(x, y)`.

**How reroutes look:** with the Reroute editing extension, a reroute is a ring with an arrow pointing from the output toward the input, so it does not look like a link's centre marker. Zoomed out below half size it is a plain dot.
- Curves pass smoothly through reroutes: at each one the wire follows the line from the point before it to the point after it, so a route that turns back does not loop (`LiteGraph.Canvas.Reroute.Tangents` `horizontal`: every segment leaves rightwards, as before). Only the spline link style; linear and straight links keep their corners.
- Hovering a reroute highlights every link through it along its whole path and rings the other reroutes on them (`ChainHover`).
- A hovered or selected ring shows a small handle on its flow side: dragging it starts a new link from the reroute's source, through the reroute, like Shift-drag (`Nub`).
- Hovering an unconnected reroute shows what it can do: "Unconnected route: drag to connect, or drop a link here" (`FloatingHint`).
- `Shape` `dot` and `RingSize` change the look. With the extension off, reroutes are the classic dots.
- In code: `canvas.addRerouteRenderer(draw)` draws reroutes another way, `canvas.addLinkPathDirections(fn)` sets the directions segments leave and enter with (the spline router takes vectors, `vectorDirs`), `LGraphCanvas.pathTangents(points)`, `canvas.getRerouteFlow(reroute)`, `canvas.over_reroute`.

**Reroute commands** (Reroute editing, category `reroute`; keys can be changed in **Keyboard Shortcuts**):
- **Straighten reroutes** (`Q`, `litegraph.reroute.straighten`): the selected reroutes, or the hovered one, take the height of the point before them on their route, as Unreal's Q does; selected neighbours end up on one line, as one undo step. `LiteGraph.Canvas.Reroute.StraightenTo` `target` lines them up with the input side instead. Also **Straighten reroute (Q)** in a reroute's right-click menu.
- **Select the chains** (`litegraph.reroute.selectChain`): every reroute on the links through the selected reroutes.
- **Remove the reroutes on links** (`litegraph.reroute.removeOnLinks`): selected wires and the links through selected reroutes or attached to selected nodes (or the hovered link) become direct; reroutes that no other link uses are removed, shared ones stay.
- **Insert a reroute** (`R`, `litegraph.reroute.insert`): on the wire under the pointer, in that segment; elsewhere a notice says to point at a wire.
- **Convert Reroute nodes to native reroutes** and **Convert the selected reroutes to Reroute nodes**: see Legacy Reroute nodes below.
- In code: `graph.straightenReroutes(ids, {to})`, `graph.unrouteLinks(links)`.

**Legacy Reroute nodes:** documents made with ComfyUI's `Reroute` node load with a built-in pass-through `Reroute` node type (core pack `litegraph/core`, hidden from the add-node lists). It has one `*` input and one output that fans out; the output takes the type of what feeds it (through other Reroute nodes), and the type a document saved is kept on load. Values and events pass through it, in the editor and in the runner, and the document saves unchanged.
- **Convert to native reroutes:** right click a Reroute node → **Convert to a native reroute** (the selected Reroute nodes, or this one), or the command `litegraph.reroute.convertNodes` (the selected ones, or every one in the graph). Each node becomes a reroute where it was, on the same routes, as one undo step; a node connected on one side leaves a floating chain.
- **And back:** a reroute's right-click menu → **Convert to a Reroute node**, or `litegraph.reroute.convertToNodes` for the selected reroutes. Reroutes with only a floating chain, or with links from more than one source, stay.
- `LiteGraph.Compat.RerouteNodesOnLoad` `convert` converts them when a document loads (default `keep`).
- In code: `graph.convertRerouteNodes(nodes?)`, `graph.convertReroutesToNodes(reroutes)`, `isRerouteNode(node)`. A host that registers its own `Reroute` type keeps it: the built-in one is registered only when the type is free.

**Waypoints while dragging a link:** lay out the route as you draw the link.
- While dragging a link, press **R**: a reroute is dropped at the pointer and the link goes on from it. In click-to-connect, a click on empty canvas does the same, and a double click ends the link there.
- The link that connects runs through the waypoints in the order you placed them, from either end. Dropped on a reroute, the waypoints join its route. The waypoints and the connection are one undo step.
- **Escape** removes the waypoints of that drag and leaves no undo step.
- Released on empty space, the waypoints stay as a floating chain on the slot, to finish later. A node picked from the release menu is connected through them.
- The release menu has **Add reroute here**: it leaves a reroute at the drop point, at the end of the slot's route, as a floating chain.
- Each part is a setting (table below): `Waypoints`, `WaypointKey` (R by default), `ClickToConnectClick`, `ReleaseMenuReroute`, `MenuNodeRoute`. In code: `canvas.addLinkWaypoint(pos)`, `LinkConnector.addWaypoint` / `removeLastWaypoint`, `graph.addFloatingLink(end, parentId)`.

**Dragging nodes and reroutes:** pressing a selected node or reroute keeps the selection, so the drag moves all of it, selected reroutes included. A click without a drag selects just that item. Each drag is one undo step.

**Floating reroutes:** when a link that runs through reroutes is removed, its reroutes stay, attached to the end that remains. They are drawn dashed, saved as ComfyUI `floatingLinks`, and you can drag from them, or drop a link on them, to connect again. Set `LiteGraph.keep_floating_reroutes = false` to drop them with the link.

**What is under the pointer:** `canvas.hitTest(x, y)` (graph space) returns `{kind}`: `slot` (`node`, `slot`, `isInput`), `node`, `reroute`, `marker` (a link's centre), `wire` (`link`, `segment` counted from the origin through its reroutes, `pos`, `t` along the segment), `group` or `canvas`, in that order. A slot counts where it is drawn (`LiteGraph.Canvas.SlotHitMargin`), and in its wider drop area while a link is dragged. Nodes win over the wires and reroutes drawn under them. Wires are those of the last frame drawn.

**Settings:** the full list, with every value, is in [settings.md](settings.md#litegraph--canvas--reroute).

| Setting | Default | What it does |
|---|---|---|
| `LiteGraph.Canvas.Reroute.WireHitRadius` | 6 | how close, in screen pixels, the pointer must be to a wire to be on it, at any zoom (`canvas.hitTest`) |
| `LiteGraph.Canvas.Reroute.HitRadius` | 9 | the same for a reroute; zoomed in, the drawn reroute is the minimum |
| `LiteGraph.Canvas.Reroute.LinkMarkers` | `reroutes` | a link with reroutes draws no centre marker, its reroutes are its handles; `last`: a marker on the last segment; `all`: on every segment (legacy) |
| `LiteGraph.Canvas.Reroute.Menu` | `true` | a right click on a reroute opens its link's menu; `false`: the canvas menu |
| `LiteGraph.Canvas.Reroute.HoverCard` | `true` | hovering a reroute shows its link's card |
| `LiteGraph.Canvas.Reroute.Drag` | `move` | a drag moves a reroute and Shift-drag starts a link from it; `link` swaps them |
| `LiteGraph.Canvas.Reroute.DoubleClick` | `select-chain` | a double click selects every reroute on the links through it; `remove` removes it (the old behaviour); `none` does nothing |
| `LiteGraph.Canvas.Reroute.FloatingDrag` | `connect` | dragging a floating reroute starts a link through its whole chain; `connect-here`: only up to the dragged reroute; `move`: moves it |
| `LiteGraph.Canvas.Reroute.MarkerDrag` | `reroute` | dragging a link's centre marker adds a reroute there; `move-input` moves the link's target end |
| `LiteGraph.Canvas.Reroute.WireDrag` | `off` | the wire body pans and selects like empty canvas; `reroute`: a drag adds a reroute and bends it; `move-input` moves the link's target end |
| `LiteGraph.Canvas.Reroute.NodeOnWire` | `off` | `insert`: a single unlinked node dropped on a wire is inserted into that link |
| `LiteGraph.Canvas.Reroute.Waypoints` | `true` | waypoints while dragging a link; `false` turns the key and the click below off |
| `LiteGraph.Canvas.Reroute.WaypointKey` | `r` | the key that drops a waypoint while a link is dragged (`Insert`, `w`…); empty for none |
| `LiteGraph.Canvas.Reroute.ClickToConnectClick` | `waypoint` | a click on empty canvas while click-connecting drops a waypoint (a double click ends the link); `end` ends the link there, as before |
| `LiteGraph.Canvas.Reroute.WireDoubleClick` | `true` | a double click on a wire adds a reroute; `false` leaves it to the canvas |
| `LiteGraph.Canvas.Reroute.WireMenu` | `true` | a right click on a wire opens the link menu with **Add reroute here**; `false` opens the canvas menu |
| `LiteGraph.Canvas.Reroute.AltClick` | `true` | Alt+click removes a reroute (its links stay) or deletes a wire's link |
| `LiteGraph.Canvas.Reroute.DropOnReroute` | `true` | a link dropped on a reroute connects through it; `false`: the reroute is empty canvas for a drop |
| `LiteGraph.Canvas.Reroute.ReleaseMenuReroute` | `true` | **Add reroute here** in the menu of a link released on empty space |
| `LiteGraph.Canvas.Reroute.StraightenTo` | `source` | **Straighten reroutes** (`Q`) lines reroutes up with the point before them; `target`: with the point after them |
| `LiteGraph.Canvas.Reroute.Shape` | `ring` | a ring with an arrow showing the flow; `dot`: the classic dot |
| `LiteGraph.Canvas.Reroute.RingSize` | 6 | the ring's radius in graph units (3–20); it can be grabbed at least that far out |
| `LiteGraph.Canvas.Reroute.Tangents` | `smooth` | spline curves pass through reroutes along their neighbours; `horizontal`: each segment leaves rightwards and arrives leftwards |
| `LiteGraph.Canvas.Reroute.ChainHover` | `true` | hovering a reroute highlights the links through it and rings their reroutes |
| `LiteGraph.Canvas.Reroute.FloatingHint` | `true` | hovering an unconnected reroute shows what it can do |
| `LiteGraph.Canvas.Reroute.Nub` | `true` | a handle on a hovered or selected ring; dragging it starts a link through the reroute |
| `LiteGraph.Canvas.Reroute.MenuNodeRoute` | `true` | a node picked from that menu is connected through the waypoints, or the moved link's reroutes; `false`: a direct link |
| `LiteGraph.Compat.RerouteNodesOnLoad` | `keep` | legacy `Reroute` nodes stay nodes when a document loads; `convert` turns them into native reroutes |

### Tooltips, link drops, group titles and Live mode

Every behaviour below is a setting in `LiteGraph.settings` and appears in the editor's **Options**. The defaults keep the earlier behaviour unless the table says otherwise. The reroute and wire settings are in [Wires and reroutes](#wires-and-reroutes).

| Setting | Default | What it does |
|---|---|---|
| `LiteGraph.Node.TooltipMode` | `hover` | when the node card shows: `hover`, `title` (title bar hover), `selected`, `selected-title`, `off` |
| `LiteGraph.Node.TooltipWidgets`, `TooltipSockets` | `node` | widget and socket cards: like the node card, always on `hover`, or `off` |
| `LiteGraph.Node.TooltipContent` | `full` | `full` (description and usage), `short` (title, type and category), `short-full` |
| `LiteGraph.Node.SocketCard` | `value` | the card on socket hover: the link centre's value card (the name in a larger font, type tag, coloured value; only the name before a value exists), beside the socket; `tooltip`: the plain text card |
| `LiteGraph.Node.TooltipShowMode` | off | add the node mode to short cards |
| `LiteGraph.Node.TooltipHelpButton` | off | a **?** in node titles; hovering it shows the full description whatever the other settings |
| `LiteGraph.Node.TooltipInteractive` | off | the node card is a DOM card you can hover into, select text in and **Edit** (title, description; one undo step each). Escape, blur or leaving closes it |
| `LiteGraph.Node.TooltipStyle`, `TooltipFontSize`, `TooltipMaxWidth` | `classic`, 12, 310 | look of node, widget and socket cards; a card is as narrow as its text allows |
| `LiteGraph.Node.ResizeLimit` | `free` | how far a node can be shrunk by its corner: `free`, `slots` (every socket stays on it) or `content` (sockets, labels and widgets). `node.flags.resize_limit` overrides it for one node |
| `LiteGraph.Panel.NodeRemoved` | `keep` | the details panel when its node is removed: stays open for the next node selected, or `close` |
| `LiteGraph.Canvas.SlotTypeColors` | `true` | slots are filled with their type's link colour: the declared type, or for a slot of any type (a Variable set to *any*, a Watch) its link's type, else the type of its value; unconnected slots are darker. A slot's `color_on` / `color_off` and the canvas palettes by type still win. Off: the classic grey and green |
| `LiteGraph.Canvas.AltDragClone`, `AltDragCloneKeepInputs` | `true`, `true` | Alt + drag on a node adds a copy and drags it; with Shift too the copy keeps the original's input links. The legacy flags `LiteGraph.alt_drag_do_clone_nodes` and `alt_shift_drag_connect_clone_with_input` override them when set to `true` or `false` (`null`, the default, follows the settings) |
| `LiteGraph.Canvas.SlotHitMargin` | 2 | how far around a drawn socket a press, right click or hover still counts as on it, in graph units; 0: exactly the drawing. Link drops keep their own, wider areas |
| `LiteGraph.Canvas.SlotHitMarginTouch` | 6 | the same for a finger; `SlotHitMargin` is the minimum |
| `LiteGraph.Canvas.LinkTooltip` | `hover` | the card on a link centre, or `off` |
| `LiteGraph.Canvas.LinkTooltipStyle` | `card` | the link card's own look, or `shared` (the `TooltipStyle` preset) |
| `LiteGraph.Canvas.LinkDropChoices` | `ask` | a link dropped in empty space from a slot that already has links asks: **New node for this link…** or **Insert into link to …** (hovering an insert entry outlines the node it goes to). `insert`: straight into the link, as before |
| `LiteGraph.Canvas.MovedLinkOnDismiss` | `restore` | a link moved by its centre (or detached from a socket) and released in empty space opens the new-node menu. Closing the menu, or clicking the canvas, without connecting a node puts the link back with no undo step; a connected node makes the move one undo step. `remove`: the link stays removed, as before |
| `LiteGraph.Canvas.LinkDropOnWidget` | off (on in the example editor) | a link dropped on a widget without a socket gives the widget an input and connects it, as one undo step, when the types match. While you drag, a dot shows where the input will sit. Off: the drop goes to a matching socket of the node |
| `LiteGraph.Canvas.NewNodeTakesValue` | `true` | a constant or control added from an input (middle click, a dropped link, the search) starts with the value the input had, so adding it changes no result. Off: it starts with its own default |
| `LiteGraph.Canvas.SelectAddedNode` | `true` | a node added by hand (menu, search, a socket, a dropped file) becomes the selection; with Shift+Enter in the search, all the added ones. Nodes added by code are not selected |
| `LiteGraph.Canvas.ValueEditorClickOutside` | `apply` | a click outside the popup that edits a value keeps what you typed and closes it, as a field in Details does; `discard`: closes without applying; `stay`: stays open. An invalid value is never applied. The popup also closes when the pointer leaves it before you typed, with the same switch as other dialogs: `LiteGraph.dialog_close_on_mouse_leave` |
| `LiteGraph.Widget.ToggleStyle` | `switch` | on/off widgets and the Toggle node are drawn as a switch, as in Details; a widget's own `on` / `off` words are written beside it. `classic`: the light with its text. Colours: `LiteGraph.WIDGET_SWITCH_ON_COLOR` and `WIDGET_SWITCH_OFF_COLOR` |
| `LiteGraph.Canvas.ReconnectChoice` | `ask` | Shift-dragging a connected input onto another input asks: move the link, keep both links, or cancel (closing the menu cancels). `move`: as before |
| `LiteGraph.Group.TitleOverlay` | off | zoomed out from `TitleOverlayMaxZoom` (0.6) down to `TitleOverlayMinZoom` (0: however far), draw each group's title over its nodes |
| `LiteGraph.Group.TitleOverlayDrag` | on | a press on a drawn overlay title moves its group, even over a node. Off: the overlay is display only |
| `LiteGraph.Group.FarBodyDrag` | off | below the zoom `LiteGraph.Group.FarZoom` (0.5), a press on a group's empty body moves the group, whatever `BodyDrag` says |
| `LiteGraph.Group.MenuPosition` | `top` | right-clicking a group's body puts **Edit Group** and **Select nodes** first; `bottom`: after the canvas entries, as before |
| `LiteGraph.Group.MultilineTitle` | on | group titles are edited in a text box (Enter adds a line, Ctrl+Enter applies) and each line is drawn; the title band grows with the lines |
| `LiteGraph.Group.TitleMaxLines` | 0 | most title lines drawn (0: all); the band never grows beyond it |
| `LiteGraph.Node.MultilineTitle` | off | node titles are edited in a text box too (still drawn on one line) |
| `LiteGraph.Widget.TextLines` | 1 | rows shown by a multi-line text widget that sets no `lines` of its own; 1 keeps the one-line look |
| `LiteGraph.Search.Synonyms` | on | a word with no direct match is also tried as its synonyms (*text* / *string*, *list* / *array*, *float* / *number*, *bool* / *toggle*, …), ranked below direct matches |
| `LiteGraph.Canvas.LiveShow` | `controls` | what Live mode shows without a choice on the node: `controls` and displays, `displays` only, or `marked` nodes only |
| `LiteGraph.Node.CollapsedShow` | `auto` | what a collapsed node shows: `auto`, `title`, `value`, `title-value`, `editor` |
| `LiteGraph.Node.VariableScope` | `litegraph` | the container of new Variable nodes: `litegraph` (all graphs), `graph and its parents`, `graph` |
| `LiteGraph.Search.Variables` | on | search offers *Get* and *Set* for each variable of the document |
| `LiteGraph.Canvas.LiveClassDefaults` | on | node types with `static live = true` (Watch) are drawn whole in Live mode |
| `LiteGraph.Search.Operators` | on | `>`, `<=`, `a>b` match whole operators (titles, slot names, presets, enum values such as Condition's OP), and words such as *greater* or *not equal* find them; `->` no longer matches `>` |
| `LiteGraph.Search.TypeWords` | on | *gives boolean* / *returns number* filter outputs (like `o:`), *takes string* inputs (like `i:`) |

**Live mode visibility.** A node is drawn in Live mode by its own choice (`node.flags.live`, saved with the document), else its class's `static live`, else the earlier rule (it draws content with `onDrawForeground` or `onDrawBackground`). A node shown by choice or class is drawn whole, with its title and widgets. **Show in Live mode** in the node menu and the Details switch toggle it (one undo step). In Live mode, **Edit Live visibility** in the canvas menu shows hidden nodes faintly so they can be toggled. Canvas methods: `isNodeShownLive(node)`, `setNodesShownLive(nodes, shown)`.

- **Controls:** with `LiteGraph.Canvas.LiveShow` at `controls` (the default) a node with something to operate on its face is drawn whole too: a visible widget that is not the editor of an input socket and not driven by a wire. `displays` leaves those out, and `marked` shows only nodes with **Show in Live mode** on.

**Collapsed nodes.** `LiteGraph.Node.CollapsedShow` says what they show: `auto` (an editor or the value for basic and interface nodes, the title for the rest), `title`, `value`, `title-value` or `editor`. A node has its own choice in **Appearance → When collapsed, show** (`flags.collapsed_show`). A type can still answer `getCollapsedText()` or draw with `onDrawCollapsed`.

**Variables.** The title of a Variable is its name, so renaming the node switches it to another variable; **Variable** in its menu lists the names in use and has **Rename everywhere**.

- `container` says who shares the value: all graphs, this graph, the whole page, or *graph and its parents*. With the last one a subgraph uses the variable of the nearest graph around it that shares the name, or keeps its own when there is none.
- `type` belongs to the variable: setting it on one node sets it on all of them. Values are not converted.
- Read before it is written in the same step, a variable gives the value of the step before.
- A node type of your own can show a property as its title the same way with `static titleProperty = "name"`.

**The node pin** is the box at the left of the title. A click there collapses the node.
- **Look:** the setting `LiteGraph.Node.PinStyle` picks a style.
  - `classic` is the default and the look of before: the execution status, the node's `boxcolor`, or a mode colour with `LiteGraph.node_box_coloured_by_mode`, and a flash on runs with `node_box_coloured_when_on`.
  - `modes` comes with the `node_pin` extension and is on in the Editor. Its shapes are:
    - ALWAYS: a green dot
    - ON_EVENT: an orange diamond
    - ON_TRIGGER: a blue triangle
    - ON_REQUEST: a teal ring
    - NEVER: a grey ring with a slash
    - BYPASS: a violet ring with a bar

    A ring shows the run state (running, error, queued), a glow fades after each run (`node.last_run_time`), and a node's `boxcolor` still fills the pin.
  - Your own styles: `LiteGraph.registerNodePinStyle(name, (node, canvas) => ({shape, fill, stroke, glow, mark}))`.
  - A node can still draw its own pin with `onDrawTitleBox`.
- **Quick menu:** a right-click on the pin opens the items contributed to the `"node-pin"` menu location, then "More…" for the full node menu. With nothing contributed, it is the node menu as before. The setting `LiteGraph.Node.TitleQuickMenu` opens the quick menu from the whole title.
- **The `node_pin` extension** contributes:
  - Mode ▸, Bypass, Mute, Rename, Collapse, Run now, Info…;
  - the commands `litegraph.node.setMode`, `toggleBypass` (Ctrl+B), `toggleMute` (Ctrl+M), `collapse`, `run` and `info`. Each acts on the node and the rest of the selection as one undo step, and a refused mode is shown with the setting that lifts it.

**The graph status chip** (the `graph_status` extension, setting `LiteGraph.Canvas.GraphStatus`, on in the Editor) shows the document's execution model and whether the graph runs, at the top left of the canvas. A click opens a menu to switch the model (one undo step) or to start and stop the graph.

## Editing, undo and selection

**Undo:** wrap programmatic edits in a transaction so they undo as one step. Undo history is recorded when `LiteGraph.actionHistory_enabled` is set (the editor defaults set it). Entries in `graph.history` share the parts that did not change between them: read them, and copy one before you change it.

```js
graph.transact("Add pair", () => { graph.add(a); graph.add(b); a.connect(0, b, 0); });
```

**Selection:** `canvas.selectedItems` covers nodes, groups, reroutes and wires. Selection itself belongs to the canvas. Moving, grouping or deleting a selection is one undo step. Only positionable items move or form a group.

**Selection reason:** `onSelectionChange(selected, {reason})` and the `selection-changed` event say what changed the selection: `"pointer"`, `"keyboard"`, `"context-menu"` (a node selected to open its menu) or `"api"` (code). A host that mirrors the selection elsewhere can skip `"context-menu"` changes. Code can label its own changes with `canvas.withSelectionReason(reason, fn)`.

**Highlight without selection:** `canvas.setHighlight(owner, nodes, {color})` outlines nodes (objects, or ids in the graph shown) without selecting them, for example the nodes bound to an object selected in a host's scene. Each owner holds one highlight, replaced when set again; `clearHighlight(owner)` or the returned function removes it. Highlights are not saved. `canvas.revealNodes(nodes)` frames those of them in the graph shown.

**Subgraphs:** `graph.convertToSubgraph(nodes)` turns nodes into a subgraph node. It creates one input per outside source and one output per inside source, and event links become event ports. `graph.unpackSubgraph(node)` reverses it. Both are one undo step, and both are in the node menu ("Convert to subgraph", "Unpack subgraph").

**Subgraph definitions:** every subgraph node uses a *definition* (`node.properties.subgraph_id`), kept in the root graph's registry `graph.subgraphs`. Copies of a subgraph node in one document share their definition:
- Edit one (open it, change it, leave it) and the others follow, as one undo step; outer links stay, matched by slot id.
- "Make unique" in the node menu gives a node its own definition.
- Pasting content whose definition id is already known but whose content differs creates a new definition instead of replacing the known one.

| Setting or flag | Default | Effect |
|---|---|---|
| `LiteGraph.subgraph_format` | `"definitions"` | `"definitions"`: the ComfyUI form, where instances reference `definitions.subgraphs`. `"inline"`: instances keep their inner graph as well, so builds older than 0.10.x Wave 3 can still run them (`graph.serialize({format})` chooses per call) |
| `LiteGraph.subgraph_max_depth` | 32 | Nesting limit when loading definitions, and the call depth of function nodes |
| `LiteGraph.Subgraph.PasteLinked` | on | Pasted or duplicated subgraph nodes share their definition; off: each gets a copy |

**Working inside subgraphs:**
- **Navigation:** the ▼ title button or a double click opens a subgraph. The path at the top ("Root › Outer › Inner") is clickable: a click on an outer level leaves down to it.
- A `graph/input` node shows a **Value** control on the canvas when its type has a registered widget. Event inputs and unsupported types keep the stored value hidden. Switching back to a supported type restores the control and converts the stored value to that type.
- **Interface:** inside a subgraph, dropping a link from a slot on empty space offers "Add subgraph input" or "Add subgraph output". `graph/input` and `graph/output` nodes have "Move up/down in the interface", and a name already used by another slot is refused. Outer links follow renames and reorders, and so do the other linked instances. Promoted controls keep each instance’s value when their interface input is renamed or moved. Saving the root graph applies pending interface edits to linked instances before writing the document. Undo and redo preserve the in-progress edit and its control values.
- **Promoted widgets:** "Promote widget" in an inner node's menu shows that widget on the subgraph node. Its value belongs to that instance, and a link into the input overrides it. The definition keeps the inner widget's default.
- **Commands:** the `subgraph_tools` extension adds `litegraph.subgraph.open`, `close`, `closeAll`, `convert`, `unpack`, `makeUnique` and `removeUnusedDefinitions`.
- **Paths:** `node.getPath()` addresses a node from the root ("3:7:2"), and `graph.resolvePath(path)` finds it. `node-error` events carry the innermost failing node and its `path`.

**Components and blueprints:**
- **Components:** `LiteGraph.registerSubgraphType("my/blur", definition, {revision: 1})` makes a definition a node type: it shows in search and menus, and inserting it gives the document the definition.
- **Saving:** documents save components as plain subgraph instances (`properties.component`), so a document opens where the component is not registered.
- **Updates:** registering a higher revision shows an "update" badge on older instances. "Update from my/blur" (or `litegraph.subgraph.updateFromSource`) refreshes every linked instance as one undo step.
- **Blueprints:** `graph.insertDefinition(definition)` inserts a copy with a new id; `{linked: true}` with a document definition id shares it instead. `graph.insertBlueprint(json)` takes a definition or a whole document with `definitions.subgraphs`. The canvas menu's "Insert subgraph" lists the document's definitions.

**Function nodes:** `graph/function` calls a definition of the document. Pick it in the node's `function` combo; `call` (action input or button) pushes the inputs, runs it once, pulls the outputs and fires `done`. Each function node keeps its own state between calls. A function cannot call a definition it is inside of.

**Groups:** `group.resizeTo(items)` and `group.fitToContents()` change a group's size; `group.setNodesMode(mode)` sets the mode of each member node. See [group membership](#layout-and-the-node-palette) for spatial and persistent frames. The group menu offers "Fit to contents" and "Mode for all nodes".
- **Dragging:**
  - the title bar moves the group with its member nodes, nested groups and reroutes as of drag start. Ctrl on the title moves the group alone;
  - the empty body pans the view, like empty canvas; Alt+drag on the body moves the group; Ctrl+drag on the body box-selects;
  - the corner handle resizes.

  The setting `LiteGraph.Group.BodyDrag` is `pan` (default) or `move`, where a body drag moves the group as in older LiteGraph.
- **Zoomed out:** three separate settings. `LiteGraph.Group.TitleOverlay` shows the big titles over the nodes; `TitleOverlayDrag` (on) lets a press on a big title move the group; `FarBodyDrag` (off) lets a press on the body move it below the zoom `FarZoom`. `canvas.getGroupFarDragTarget(x, y, node)` says which group such a press moves.
- **Edit group:** right-clicking a group's body lists **Edit Group** and **Select nodes** first (`LiteGraph.Group.MenuPosition`). **Edit group…** opens the group panel: title (multi-line), colour, font size and the group's properties; `canvas.openGroupPanel(group)` opens it, and the `onShowGroupPanel` callback can replace it. **Title** edits the title in place.
- **Multi-line titles:** a title with line breaks draws each line (`LiteGraph.Group.MultilineTitle`, `TitleMaxLines`); the title band and `fitToContents` make room for them. The title stays a plain string, so other editors read it unchanged.
- **Properties:** `group.properties` holds free data; `group.setProperty(name, value)` (with `onPropertyChanged`, which may refuse) and `removeProperty(name)`. Saved as `properties` only when there are some.
- **Title size:** with `LiteGraph.Group.TitleScale` (on by default) the title stays between `LiteGraph.Group.TitleMinPx` (12) and `TitleMaxPx` (48) pixels on screen: readable when zoomed out, not huge when zoomed in. Off, it scales with the canvas as before. The title band (selection and title drag) follows the drawn size: `canvas.getGroupTitleFontSize(group)`, `getGroupTitleHeight`, `isOverGroupTitle`.
- **Group actions** open from the title ellipsis or **Edit Group** in the context menu. **Mode for all nodes** records each member’s original mode. **Restore previous node modes** works across successive mode changes and saving and reopening. It leaves individually edited nodes and nodes outside the group alone. Hide the ellipsis with `LiteGraph.Group.HeaderToggle`.
- **Alignment** shows dashed guides when a dragged node or group comes within five screen pixels of a matching edge or centre. A guide takes priority over grid rounding along its axis. Group resizing can align the right and bottom edges. Hold Shift to ignore item guides or disable `LiteGraph.Canvas.SnapToItems`. Only nodes and groups within `LiteGraph.Canvas.SnapRange` screen pixels (300) are compared, and of those the `LiteGraph.Canvas.SnapMaxItems` nearest (12; 0 for no limit). A grid built at the start of the drag finds them, so large graphs stay smooth.

**Jump** opens a searchable list of groups, annotations and nodes in the current graph. Press Alt+J with canvas focus, type a title, type name, node ID or note text, then use Up, Down and Enter to select and frame a match. Whole and leading title matches come first, groups and notes before other nodes; a node in a group shows that group's title. The list shows 100 matches and says how many more there are. Escape closes the list. View Tools exposes the command `litegraph.canvas.jump`.

**Clipboard and fragments:** `canvas.serializeSelection()` returns a fragment: nodes, their links, reroute chains and the selected groups. `canvas.insertFragment(fragment, pos)` inserts it with fresh ids as one undo step, so snippets and templates use the same path as paste. `graph.insertFragment(fragment, pos)` does this without a canvas, and without `pos` keeps the places.

**Search:** double-click empty canvas, or release a dragged link and choose **Search**. Each row shows the node's title (matched letters marked), its category, its slot types (the one that will connect is marked; a slot that takes several types shows the first and how many more, as `number+2`), badges (preset, subgraph, deprecated, experimental, pack title) and a favourite star; the pane beside the list shows the description, usage and slots of the row under the pointer, else the selected row. Until a key selects a row, an accent bar marks the first one, which Enter adds. With an empty query the box lists your favourites, recent nodes and the categories to browse. A dragged link shows as a chip (`takes number`); remove it to search every node.

| Key | Does |
|---|---|
| ↑ / ↓, PageUp / PageDown, Ctrl+Home / Ctrl+End | move through the results |
| Enter | add the node and close |
| Shift+Enter | add the node and keep the box open; the next one goes below |
| Alt+1…9 (Option+1…9 on macOS) | add that row |
| Tab | complete a filter value (`c:ma` → `c:math`) or a filter name (`is` → `is:`) |
| Ctrl+D | add or remove the selected row (else the first) from your favourites |
| → / ← | enter or leave a category while browsing; ← in a `c:` filter you typed moves the caret |
| Esc | close |

Keys go to an input method while it is composing (Enter commits the text, Esc cancels it). Clicking the details pane or the footer keeps the keyboard in the search field. Keys that do not change the text (Ctrl+C, Shift) keep the selected row.

Settings: `LiteGraph.Search.Limit` (rows shown, 100; `LGraphCanvas.search_limit` still wins when set), `.Debounce` (60 ms after the last key), `.ShowDetails`, `.ShowSlots`, `.GroupBy` (`none`, `category`, `pack`), `.ProbeSlots` (see *Dragging a link*) and `.TypeSelects` (the two slot-type lists of earlier versions instead of the chip, with `search_filter_enabled`). Choosing a sort in the footer saves the preference and replaces a conflicting programmatic sort override. A host can open a subclass with `LGraphCanvas.SearchBox = MySearchBox` (extends `NodeSearchBox`).

Use its X, press Esc, or click outside to dismiss it. Moving the pointer away keeps it open. Every word must match somewhere: the title, the type, aliases, tags, keywords, the category, the pack or the description (strongest to weakest). Matching is forgiving:

- camelCase and punctuation split words: `upper case` finds *toUpperCase*, `xyz` finds *Vec3->XYZ*;
- initials: `tuc` finds *toUpperCase*, `mtn` finds `math/to_number`;
- typos: one wrong, missing, extra or swapped letter from 4 letters (`clmap` → *Clamp*), two from 8;
- letters in order: `mltpy` → *Multiply*.

A word that matches nothing directly also tries its synonyms, ranked below direct matches: *text* finds the string nodes and *string* the Text widget (`LiteGraph.Search.Synonyms`; `NodeSearch.registerSynonyms(["gizmo", "widget"])` adds a group).

Exact titles rank first, then words, prefixes, initials, substrings, typos and letters in order. Words in query order rank higher (`xyz to vec3` puts *XYZ->Vec3* first). The setting `LiteGraph.Search.Fuzzy` (`typo`, `subsequence` or `off`) turns the forgiving tiers down; `LiteGraph.nodeSearch.configure({fuzzy, weights})` does the same from code and changes the field weights. Phrases and filters can be added to the words:

| Syntax | Keeps nodes |
|---|---|
| `"to upper"` | with these words next to each other, in this order (no typos) |
| `i:number` | with an input that accepts that type (including wildcard inputs, ranked lower); `i:` alone: with inputs |
| `o:string` | with an output that gives that type; `o:` alone: with outputs |
| `c:math` | in that category or a subcategory |
| `s:core` | from that source |
| `p:strings` | from a pack whose id or title contains it |
| `#pure`, `t:pure` | with a tag that is, or starts with, the word |
| `is:favorite`, `is:recent` | marked as favourite, or recently inserted, in the Nodes palette |
| `is:deprecated`, `is:experimental` | deprecated or experimental, including ones the settings hide |
| `is:unsupported` | that need something this host lacks, such as MIDI or WebGL |

A leading `-` excludes: `-vec3` drops nodes with a word starting `vec3` (anywhere but the description), `-"to string"` a phrase, `-c:math3d` a category, `-i:` nodes with inputs. A filter value with spaces goes in quotes (`p:"my pack"`). Prefixes are case-insensitive; an unknown prefix is an ordinary word (`http:x`). `LiteGraph.nodeSearch.registerQueryPrefix("src", {describe, match(def, value, context)})` adds a prefix, and `listQueryPrefixes()` lists them for help and completion.

**Dragging a link:** when a link is dropped on empty canvas, the search shows only nodes that can take it (with `LiteGraph.search_filter_enabled`; otherwise it ranks them first). Exact types rank above multi-types (`number,string`) above wildcards (`*`), which are marked as generic. Inserting a result connects the slot the search found, not just the first slot that fits. With Shift+Enter from a dragged input, only the first node takes the link (an input has one). The search reads slots from the node definition (`static def` inputs and outputs, the precise path) or the slot-type registry. For a type that declares neither, the setting `LiteGraph.Search.ProbeSlots` decides: `safe` (default) creates one node of the type, once, to learn its slots, unless its definition declares a capability other than `browser`, `dom` or `webgl` (an `audio`, `midi` or `network` node may open an audio context, a device or a connection when created); `all` creates any type; `off` never creates one, and such types are listed without ranking (left out with the type filter on). Packs whose nodes have side effects on creation should declare a capability, or their slots in `static def`. An event output finds action inputs only. `LiteGraph.isValidConnection` has the final word, so a host that accepts more types (aliases, conversions) sees them too, ranked as related. From code: `LiteGraph.nodeSearch.search(text, {context: {from: "output", type: "number"}})` gives each result its `slot` (`index`, `name`, `type`, `grade`; `index` is -1 for a type that declares no slots in its definition, whose slot is then found on the inserted node with `bestNodeSlot(node, context)`) and `group` (`match`, `generic`); `fallback: true` returns the other matches (group `other`) when nothing connects. Pass `probe: false` to evaluate connection contexts and `i:` / `o:` filters without constructing nodes, or `probe: "safe"` for the setting's rule (`NodeSearch.mayProbe(def, probe)`, `NodeSearch.probeSetting()`). `NodeSearch.slotMatch(wanted, slotType, direction)` returns the grade: 3 exact, 2 member, 1.5 related, 1 wildcard, 0 none.

**Ranking and habits:** a result's score adds its text score, the slot grade while dragging a link, and your habits: favourites, recently inserted types and how often you insert each one (a frecency that halves every 14 days), so a type you use daily this week outranks one you used daily last month. With an empty query, favourites and recents come first. While dragging from a node, nodes of its category and pack get a small bonus; deprecated and experimental types lose a little when they are shown at all. Every insertion from the search box or the palette is recorded (`LiteGraph.nodeSearch.usage.record(type)`), and `usage.subscribe(listener)` reports changes, so the open Nodes palette shows stars and recents set from the search box. Favourites and recents are the palette's (`LiteGraph.Palette.Favorites`, `LiteGraph.Palette.Recent`); counts go in the hidden setting `LiteGraph.Search.Usage`. **Options → Forget node search history** clears recents and counts and keeps favourites (`usage.clear()`; `clear({favorites: true})` drops them too). The setting `LiteGraph.Search.RememberUsage` off stops recording, and recents and counts stop ranking.

| Setting | Values |
|---|---|
| `LiteGraph.Search.Weights` | `balanced` (default); `strict`: text only, no typos or letters in order, no habits, no basic nodes first (close to 0.18); `habit`: favourites, recents and frequency weigh more |
| `LiteGraph.Search.Sort` | `relevance` (default), `az` (title), `category` (then relevance), `recent` (recently inserted first), `frequent` (most inserted first) |
| `LiteGraph.Search.StrongFirst` | on: in every order, the node named what you typed comes first, then names that contain it, then the rest. Off: the order alone decides |
| `LiteGraph.Search.CommonFirst` | on (default): basic nodes rank higher when the words match their name, so *num* lists Number and Const Number before Length. An exact title stays first, and favourites and habits can still win. By title and by category, primitives lead the names that contain the words. Off: all nodes rank alike |
| `LiteGraph.Search.RememberUsage` | on (default) / off |

From code: `LiteGraph.nodeSearch.configure({preset, weights, sort, fuzzy, halfLife})` (`null` returns an option to its setting; a weight set to `null` drops its override; `NodeSearch.WEIGHTS` lists the weights and `NodeSearch.PRESETS` the presets), `search(text, {sort, node, now})`, and `registerRanker(id, (def, state) => points, {weight})` for a term of your own, such as "used in this project" (`state` has the usage snapshot, the source node's definition, the query and the context; the disposer removes it). Results have `favorite`.

**Presets, subgraphs and other kinds of results:** the search box also lists the presets registered with `LiteGraph.registerSearchboxExtra(type, description, data)` and the document's subgraph definitions, ranked with the node types (text, slot types, habits). A preset is found by its description and connects like its node type; choosing it inserts that node with `data` applied, and `onSearchBoxSelection` still receives the description. A subgraph definition is found by its name and inserts another instance that shares the definition; definitions that would contain the graph being edited, and component definitions (already node types), are left out. Hosts add their own kinds with `LiteGraph.nodeSearch.registerSearchProvider({id, kind, items(ctx), create(item, ctx) | insert(item, ctx)})` (returns a disposer). Each item is `{id, title, type?, description?, aliases?, tags?, keywords?, category?, inputs?, outputs?}`: with a `type` it inherits that node type's slots and flags. `search(text, {providers: true, graph})` includes them: every result has `kind` (`node`, `preset`, `subgraph`, …) and `id` (the node type, or `provider:item`, also its usage key), and `insertItem(result, {graph, pos})` inserts one as one undo step.

**What is offered:** the search box, the Nodes palette, Add Node and the wire suggestions offer the same types. They leave out hidden and deprecated types, types this host cannot run (setting `LiteGraph.Search.ShowUnsupported`), types that belong in another kind of graph, and what the pack flavour, node profile or host policy excludes. All four show the name and description of the definition. A host's own menu can use the same rule: `const offered = LiteGraph.nodeSearch.offering({ graph, canvas })` returns `(type) => boolean`. The palette also leaves out subgraph inputs and outputs, which are added from their subgraph.

Deprecated nodes are hidden unless the setting `LiteGraph.Search.ShowDeprecated` is on, or the query asks for `is:deprecated`. `LiteGraph.nodeSearch.registerFilter(...)` adds more filters (`lift: "flag"` lets an `is:` flag switch one off), and `LiteGraph.nodeSearch.search(text)` runs the same search without the UI; each result has `type`, `score`, `def` and `ranges` (the matched characters of the title).

To keep a helper node out of Search, Add Node and the Nodes palette, give its class `static def = { hidden: true }` or use the classic `static skip_list = true`. For a whole pack, set `hidden: true` on its manifest. Pack visibility applies to every member, including nodes registered before a manifest update. Hidden types remain available to `createNode`, saved workflows and `getNodeDefinition`. Use `listNodeDefinitions({ includeHidden: false })` for a visible inventory. The current editor uses a hidden `litegraph/editor-demos` pack for its `features/*` examples.

**Default keys:**

| Key | Action |
|---|---|
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+A | Select all |
| Ctrl+C, Ctrl+V | Copy, paste |
| Ctrl+Shift+V | Paste, keeping links from unselected nodes |
| Delete | Delete selection |
| Shift+Delete | Delete selection, with the links through the selected reroutes |
| Alt+J | Jump to a group, annotation or node |

**Gestures:** hold and pointer gestures that go with the keys. The **Keyboard Shortcuts** panel (`?`) lists the same table beside the bindings. A gesture from an extension is marked off there when the extension is off.

<!-- gestures:canvas:start -->
| Where | Gesture | What it does | Setting | From |
|---|---|---|---|---|
| Canvas, nodes or groups | hold Space and move or drag | pans the view; a hand cursor marks pan mode. Clicking Play or Step returns keyboard focus to the canvas so Space keeps panning during playback | `LiteGraph.Canvas.PanKey` | core |
| Empty canvas | drag, or middle-button drag | pans the view | | core |
| Node, group or reroute | Ctrl or Shift + click | adds to the selection | | core |
| Empty canvas or a group's body | Ctrl + drag | selects the nodes, groups and reroutes inside the rectangle | | core |
| Empty canvas | double click | opens node search at the pointer | | core |
| Empty canvas or a group's body | hold a key and click | places the node mapped to that key (defaults 1 number, 2 string, 3 boolean, 4 watch, 5 console) and selects it, as one undo step, where the graph accepts its type | `LiteGraph.Canvas.QuickNodes`, `LiteGraph.Canvas.QuickNodes.Enabled` | extension |
| Group body | drag | pans, like empty canvas (Ctrl+drag box-selects) | | core |
| Group title | drag | moves the group with its members | | core |
| Node | Alt + drag (add Shift to keep its input links) | adds a copy of the node and drags the copy, as one undo step | `LiteGraph.Canvas.AltDragClone`, `LiteGraph.Canvas.AltDragCloneKeepInputs` | core |
| Group body | Alt + drag | moves the group | | core |
| Dragged nodes, reroutes or a group | hold Space | pans the view with the pointer while the dragged items stay under it; release Space to move them again | `LiteGraph.Canvas.DragPan.SpacePan` | core |
| Dragged nodes, reroutes or a group | near or past the canvas edge | pans the view that way while the pointer stays there | `LiteGraph.Canvas.DragPan.Enabled` | core |
| Socket | click, then click a compatible socket or node | picks up a wire and connects it; Escape cancels the pending wire | `LiteGraph.Canvas.ClickToConnect` | core |
| Connected socket | Shift + click | picks the link up to reconnect it; the original stays until the wire is dropped | | core |
| Dragged link | hold near the canvas edge | pans the view toward that edge | `LiteGraph.Canvas.LinkPan.Enabled` | core |
| Dragged link | hold Space and move | pans the view by hand while the wire stays active | | core |
| Wire or centre marker | Ctrl + click | toggles the link in the selection | | extension |
| Canvas | Ctrl + Alt + drag (add Shift to keep the selection) | selects the wires the rectangle crosses | | extension |
<!-- gestures:canvas:end -->

With the bundled extensions (full builds, or `editor_build.html`), these keys are added:

| Key | Action |
|---|---|
| `A` | Open the right-click menu at the pointer (or the center of the canvas) with no selection; arm Auto-connect with nodes selected |
| `D` | Toggle Details for the selected or hovered node |
| F2 | Rename |
| Arrows | Move the selection one grid step, or pan the viewport with no selection |
| Shift+→ | Search and connect |
| Tab / Shift+Tab | Walk connected nodes |
| `F` / Shift+F | Focus the selection / fit the whole graph, including groups and reroutes |
| `=` / `-` | Zoom in or out around the viewport center |
| `?` | Open Keyboard Shortcuts |
| Ctrl+G | Group the selection. Nothing selected: an empty group at the pointer (`LiteGraph.Canvas.GroupWithoutSelection`) |
| `Q` | Straighten the selected reroutes, or the hovered one (Reroute editing) |
| `R` | Insert a reroute on the wire under the pointer (Reroute editing); while dragging a link, drop a waypoint |

The `quick_connect` extension adds:
- The settings `LiteGraph.LinkRelease.Action` and `LiteGraph.LinkRelease.ShiftAction` (`context-menu`, `search-box` or `none`). They choose what a link released on empty space opens, where `LiteGraph.release_link_on_empty_shows_menu` is on.
- The command `litegraph.link.chainSelection`, which connects the selected nodes left to right.

Open **Keyboard Shortcuts** from the canvas menu or **Options** to search by command, key or gesture. Below the commands it lists the gestures of the table above, grouped, each with a tooltip naming the setting that changes it. The table is `DEFAULT_GESTURES` in `src/keybindings.js`; this guide's two gesture tables are generated from it (`bun run docs:gestures`; `bun run check` fails when they differ). A host adds its own with `LiteGraph.keybindings.gestures.add({id, group, where, gesture, does, settings?, from?, ext?})`, which returns a function that removes the row. Click a key to change or remove it, or use **+** to add another. A key shared by contextual defaults (such as `A`) still appears under each relevant command. Replacing a shared key requires confirmation. **Restore defaults** clears your custom shortcuts. The editor saves changes in `LiteGraph.Keybindings.UserLayer` through the platform settings adapter.

**Auto-connect** (`A` with nodes selected, then click a target node) connects the selected nodes' outputs to the target's compatible inputs. It uses inputs that have no link and never replaces an existing one; outputs without links pick first. `LiteGraph.AutoConnect.ReplaceLinks` (off) allows replacing when no free input fits, `FreeOutputsFirst` (on) and `ConnectedOutputs` (on) tune the order and which outputs take part. In code: `graph.autoConnectNodes(from, to, {replace, freeOutputsFirst, keep_alredy_connected})` returns the links made.

Native editing keys (select all, copy, paste, delete, undo and redo) use the core registry. The `keyboard_helper` extension adds the view and navigation keys, and `autoconnect` supplies Auto-connect's `A` binding. Escape while connecting and hold-to-pan with Space are canvas interactions. Hosts can install their own defaults through `LiteGraph.keybindings` and listen to `canvas.events.on("command-executed", ...)` for the command ID and its source.

## Extensions

In the bundled editor, use **Options → Settings → Extensions** to switch the bundled extensions on or off, for example Auto Connect, Graph Status, Reroute editing, Selection Inspector, Node Presets, Settings Profiles, Problems Panel or Execution Trace. Each switch takes effect immediately across the editor's canvases. Auto Connect cancels its pending click, Quick Connect yields to the canvas's normal link handling, and Graph Status removes its overlay and closes its menu. Node Packs closes its missing-nodes reports, and View Tools removes the minimaps it opened. Saved extension preferences return when the feature is re-enabled.

If a saved shortcut points to an inactive extension command, the shortcut uses an applicable default while the extension is off. **Keyboard Shortcuts** shows the inactive assignment and the current fallback. Re-enabling the extension restores the saved assignment. An explicitly unbound key stays unbound.

**Bundled extensions as a module.** The `full` bundles register every bundled extension when loaded. A host that loads the core bundle (`litegraph.js` or `litegraph.mini.js`) and keeps the extensions out of its runtime can load `build/litegraph.extensions.js` (or `.mini.js`, which imports `litegraph.mini.js`; the package export is `@litegraph/litegraph/extensions`). The module registers nothing until asked:

```js
import { registerBundledExtensions } from "@litegraph/litegraph/extensions";
registerBundledExtensions({ except: ["litegraph.graph_status", "litegraph.subgraph_tools"] });
```

`only` keeps just the named extensions; unknown names throw. `BUNDLED_EXTENSIONS` lists the definitions.

```js
LiteGraph.registerExtension({
  name: "my.tools",
  label: "My tools",
  toggleable: true,
  setup(ctx) {
    ctx.onGraph((graph, scope) => {
      scope.onEvent("execution-model-changed", (event) => {
        console.log(event.detail.model)
      })
    })
    ctx.onCanvas((canvas, scope) => {
      scope.onEvent("canvas-graph-changed", () => canvas.setDirty(true, true))
      scope.on("onDrawOverlay", (info, ctx2d) => {
        ctx2d.fillText("My tools", 20, 90)
      })
    })
  },
})
```

- **Activation.** An extension that opts in with `toggleable: true` stays listed while inactive. Hosts can use `LiteGraph.extensions.isEnabled(name)` and `setEnabled(name, enabled)`. Declare commands in `commands` when their saved shortcuts should be recognizable before first activation. A required extension can be switched off once its active dependents are switched off.
- **Ownership.** The top-level context owns shared commands, menus, panel sections, value types, and listeners. `onCanvas` and `onGraph` each supply an owner-specific context with `on`, `onEvent`, and `addDisposer`. Use that context for listeners and resources belonging to its target. A setup function can also return its cleanup. Cleanup runs in reverse registration order and also runs on partial setup failure.
- **Graphs and views.** A graph shared by two canvases has one graph contribution per extension. A canvas graph switch updates its graph associations and emits `canvas-graph-changed`. A host can retain graph contributions without a view by calling `const release = LiteGraph.extensions.retainGraph(graph)` and calling `release()` when the owner retires the graph.
- **Settings and undo.** `ctx.settings.define({ id, default, bind })` declares a user setting. `LiteGraph.persistPlatformState()` keeps settings and the user shortcut layer across reloads. When a setting writes an extension-owned host flag, register a disposer for that live effect as well. A command with `mutatesGraph: true` groups edits into one undo step.
- **Canvas interaction hooks** (experimental). An extension can take part in what the pointer and keys do, before the core's basic behaviour. Each `canvas.add…` call returns a disposer (pass it to `scope.addDisposer`); handlers run by `{order}` (default 0), then registration, and a throwing handler is logged and skipped. The Reroute editing extension is built only on these.
  - `addPressHandler(kind, handler)`: a press on a `reroute`, a `wire`, a link's `marker` (the `hitTest` result with `pos`) or empty `canvas` (with `pos` and the `group` whose body is under it, or null); return true after setting `canvas.pointer` handlers (`onClick`, `onDoubleClick`, `onDragStart`, `finally`) to claim it.
  - `addLinkDragKeyHandler(handler)`: a key while a link is dragged (keybindings are paused then). `addClickConnectHandler(handler)`: a click while click-to-connect holds a wire.
  - `addPasteKeyHandler(handler)`: the Paste command, run by a key, before LiteGraph's own clipboard is pasted. Return true to take over: the key keeps its browser default, so the document gets a `paste` event with the system clipboard. The events `selection-copied` and `graph-text-dropped` (cancelable: skip opening the file) cover the other two ways in and out; a host that opens dropped files itself calls `canvas.offerDroppedGraph(file, pos, open)`.
  - `addLinkDropTarget({hover, drop, draw})`: something other than a node that a dragged link can be dropped on; `canvas._linkDropTarget` holds the hovered one.
  - `addContextMenuHandler(handler)`: a right click outside nodes, before the canvas menu. `addOverlay(draw)`: draws over the links and reroutes, in graph space.
  - `addReleaseSettler(handler)`: routes the links made from the menus of a link released on empty space. `addNodeDragEndHandler(handler)`: the end of a node drag, inside its undo step.
  - `addBoxSelectionHandler((rect, event) => boolean)` receives a normalized graph-space Ctrl-drag rectangle. Return true to claim it. `linksInRectangle(rect)` checks the same sampled routes as pointer hit testing and returns each visible link once.
  - Menu locations `slot` (standard socket menu with `ctx.node` and `ctx.slot`), `link` (the link menu; `ctx.at` is the clicked point and segment) `link-release` (the menu of a link released on empty space; `ctx.dropped`) and `reroute` (the menu of a reroute; `ctx.reroute`, `ctx.links`; once, even when the reroute is shared) take menu contributions like `canvas` and `node`.
- **Link release.** A `link-dropped-on-empty` listener can use `canvas.tryLinkReleaseAction(event, action)`. A priority-ordered listener can claim the drop by offering an available action or choosing `"none"`. An unavailable action leaves the drop open for later listeners or the canvas fallback. Other listeners still receive the event. [Callback order](callbacks.md#hooks-and-typed-events-at-the-same-point)

## Graphs of other node editors

The optional module `@litegraph/litegraph/interop` (`build/litegraph.interop.js`, or `.mini.js` over `litegraph.mini.js`) reads graphs copied from other node editors, shows them, and writes some of them back. No other bundle contains it, and it registers nothing until asked:

```js
import { registerInterop, Interop } from "@litegraph/litegraph/interop";
registerInterop();                       // or { only: ["node-red"] }, { except: ["unreal"] }

const result = Interop.insert(canvas, text);       // one undo step; result.ok, .issues, .nodes
const { text: flows } = Interop.write(graph, { format: "node-red" });
```

| Format | Read | Write |
|---|---|---|
| Node-RED (`node-red`): flow JSON, whole files or a copied selection | yes | yes. Unchanged flows are written back equal; edits to titles, settings, places, wires and on/off are included, and copied nodes get new ids |
| Langflow (`langflow`): exported flows | yes | yes, equal when unchanged; titles, notes, settings, places and wires are included |
| Flowise (`flowise`): exported chatflows and agentflows | yes | yes, as Langflow |
| React Flow (`react-flow`): `{nodes, edges}` of any app built on it | yes; ports the nodes do not state come from the wires | yes, as Langflow |
| Rete v1 (`rete`): `editor.toJSON()`, also inside another file | yes; frames and comments are kept but not shown | yes, equal when unchanged; settings, places and wires are included |
| Drawflow (`drawflow`): `editor.export()`, also inside another file | yes; each module is a group, bends in wires are reroutes | yes, as Rete, with moved, added and removed bends |
| BaklavaJS (`baklava`), versions 1 and 2: `editor.save()` | yes; subgraph definitions are kept but not shown | yes, equal when unchanged; titles, settings, places and wires are included |
| JSON Canvas (`json-canvas`): Obsidian's `.canvas` files | yes; cards keep size, colour and text, groups are groups | yes, as BaklavaJS, with text, size, colour and groups |
| n8n (`n8n`): exported or copied workflows | yes; sticky notes around nodes are groups, others show their text | yes, as BaklavaJS, with notes and on/off; a new title also changes the wires and expressions that name the node |
| FBP (`fbp`): graph JSON of NoFlo and other flow-based tools | yes; initial packets are properties, groups are drawn around their members | yes, as BaklavaJS, with packets and group members; a new title also changes the wires, groups and exported ports that name the process |
| glTF Interactivity (`khr-interactivity`): the behaviour graph in a `.gltf` file (KHR_interactivity), or the graph alone | yes; sockets have the types of the specification, variables and events go by name | yes, equal when unchanged; settings, values, wires, new variables and events are included, places and titles in `extras.litegraph` |
| ComfyUI (`comfyui`): saved workflows, versions 0.4 and 1 | yes; muted and bypassed nodes look so; reroutes and the insides of subgraphs are kept but not shown | yes, equal when unchanged; titles, values, places, sizes, wires, groups, mute and bypass are included |
| Unreal Engine (`unreal`): nodes copied from a Blueprint, Material or other graph | view: titles, pins, default values, wires, reroutes, comments | not yet |

- **In the editor:** right-click the canvas → **Paste from another editor…**, paste, check the report, **Add to graph**. **Copy as Node-RED…** (or the name of another editor) appears once the graph has nodes of that format; it writes the selected ones, or all of them. A node's menu has **Show original data** and the same copy command. `editor_build.html` has this turned on.
- **Ctrl+V:** with `LiteGraph.Interop.PasteDetection` on, Ctrl+V looks at the system clipboard. A graph it recognises lands at the pointer; notes such as removed credentials show as a notice, and a text it cannot read opens the dialog. Anything else pastes LiteGraph's own copy. Text fields and Ctrl+Shift+V work as before.
- **Copy:** with `LiteGraph.Interop.CopyToSystemClipboard` on, copied nodes also go to the system clipboard as text. Turn it on together with paste detection: then the newest copy always wins, and nodes can be pasted into LiteGraph on another site, where they are checked like an opened file.
- **Copy for the other editor:** with `LiteGraph.Interop.CopyAsHost` on, Ctrl+C on nodes that all belong to one editor puts that editor's own text on the system clipboard, ready to paste there. LiteGraph reads the same text back. A mixed selection is copied as LiteGraph nodes. It is off by default and on in the [compatibility editor](#create-nodes-of-another-editor).
- **Look:** a strip on the left has the colour the other editor gives the node, and a small triangle marks one that lacks a setting it needs, as far as a loaded node list knows. `LiteGraph.Interop.HostLook` (on) turns both off.
- **Defaults:** paste detection and the clipboard copy are off for library users and on in `editor_build.html`. A host turns them on for its users with `LiteGraph.settings.load({litegraph_settings: 1, values: {"LiteGraph.Interop.PasteDetection": true, "LiteGraph.Interop.CopyToSystemClipboard": true}}, {asDefaults: true})`.
- **Dropped files:** a `.json`, `.txt`, `.canvas` or `.gltf` file with a recognised graph, dropped on empty canvas, opens the dialog with **Add to graph** and **Replace graph** (each one undo step). Other files open as before. `LiteGraph.Interop.FileDrop` (on) turns this off.
- **These nodes do not run.** Every node of a format has the type `interop/<format>`. What the other editor called it and its original data are in `node.interop`, saved with the graph; its own settings are in `node.properties`. A graph opened without the module keeps them as missing nodes.
- **Several wires into one input:** a LiteGraph input holds one link, so such an input gets one slot per wire, and writing joins them again.
- **Reports:** what cannot be shown as it was is listed in `issues` (`{level, code, message, node?}`): wires to nodes that were not copied, wires from a node to itself, guessed inputs.
- **Flows with a name or view** (Langflow, Flowise, React Flow, Rete, Drawflow, BaklavaJS, n8n, FBP) come in a group that keeps the rest of the file. Copying the whole flow writes that file again; copying some nodes writes only nodes and edges.
- **Credentials** in pasted text are removed and the report names them. `LiteGraph.Interop.KeepSecrets` (off) or `{keepSecrets: true}` keeps them. A credential typed in here later is written with the graph, and the report says so (`secrets-included`).
- **Checked output:** `Interop.write(graph, {format, verify: true})` reads its own text again and reports nodes or wires that did not come back (`not-verified`). The dialogs and the compatibility editor always do this. It cannot tell whether the other editor accepts the text.
- **Untrusted text** is bounded by the `LiteGraph.Loader.*` limits, checked by the [validated loader](#untrusted-documents), never evaluated and never rendered as HTML.
- **Switches:** each format is an extension (`litegraph.interop.` with `unreal`, `node-red`, `react-flow`, `langflow`, `flowise`, `rete`, `drawflow`, `baklava`, `json-canvas`, `n8n`, `fbp`, `khr-interactivity` or `comfyui`) that needs `litegraph.interop`; turn them on and off in Options → Settings → Extensions.
- **Your own format:** `Interop.registerFormat({id, title, detect, parse, write})` takes pure functions; the types are in `src/litegraph.interop.d.ts`.
- **An app built on React Flow** needs only a profile that says where its titles, ports and settings are. Everything left out works as in React Flow:

```js
import { reactFlowFormat } from "@litegraph/litegraph/interop";
Interop.registerFormat(reactFlowFormat({
    id: "my-tool", title: "My tool", certainty: 0.95,
    knows: (node) => node.type === "myNode",                       // recognises the tool's files
    name: (node) => node.data.caption,
    rename: (node, title) => { node.data.caption = title; },
    ports: (node) => node.data.sockets.map((s) => ({ key: s.id, dir: s.isInput ? "in" : "out", name: s.name })),
}));
```

Limits of React Flow, Langflow and Flowise: they have no on/off state here, so a disabled node is written as it was; Langflow files from before 1.0 are read, and a wire redrawn in one is written in the current style; a Langflow component's code is kept with the original data and is neither shown as a setting nor run.

Limits of Rete and Drawflow: they have no on/off state either. The program finds a node by its name, so a title changed here is not written; the report says so. Rete stores no bends: reroutes added here are left out. Files from before Rete 1.0 (ports as lists) are not recognised, and Rete v2 has no file format of its own. A file with several graphs shows the first and keeps the others. Drawflow wires cannot go from one module to another. The HTML inside Drawflow nodes stays with the original data and is never rendered.

Limits of BaklavaJS and JSON Canvas: no on/off state. BaklavaJS 1 does not say which ports are inputs: ports without a wire are shown as inputs, and the report counts them. In JSON Canvas a title is the first line of a text card or the label of a group; files and links have none to change. Wires to a group are kept but not shown. Cards are free text, so credentials in them are not found.

Limits of ComfyUI: a file lists the values of a node without their names. They are numbered until a [node list](#create-nodes-of-another-editor) of your ComfyUI is loaded. An input that belongs to a value is a socket only when the file has a wire on it. Moving a node leaves its reroutes where they were. Copied nodes are a small workflow of their own, which ComfyUI opens as a new workflow and does not add to the open one. Seeds above 9007199254740991 lose their last digits, as in every JavaScript program.

ComfyUI has two ways in. This one keeps a workflow as it is, beside graphs of other editors. `ComfyInterop`, in the full and extensions bundles, turns a workflow into the graph itself, for hosts with node classes of the same names. A workflow file dropped on a normal canvas is still opened that way. Only the canvas of an `InteropWorkbench` takes it as foreign nodes.

Limits of n8n: a workflow does not list the ports of its nodes. They come from its wires and from well-known node types; a node without an incoming wire may show an input it does not have. n8n needs unique names, so a title already in use gets a number. Renaming follows `$('Name')`, `$items('Name')`, `$node["Name"]` and `$node.Name`; a name put together in code is not found. Credentials are removed by field and header name; a key written inside code or a prompt is not.

FBP: an initial packet is a property named after its port, such as `encoding`. Add a property to send a new packet and remove one to take it away; the second packet of a port is called `in (2)`, and `in[1]` is the port with that index. Drag a node into the box of a group or out of it to change its members. Processes without a position are arranged by their wires, and keep these places in the file once you move one of them.

Limits of FBP: no on/off state. A file does not list ports: they come from wires, packets and exported ports, and a process without any shows `in` or `out`. Exported ports, and connections from a process to itself, are kept but not shown. Credentials are found by port and field name and by the connection's `secure` mark. The text form (`.fbp`) is not read.

glTF Interactivity: a value or setting is a property; `null` is the default of its type (for a number NaN, so give inputs a value). In **variable/get** and **variable/set** write the name of a variable; one nobody has yet is made when the graph is written, and the report says so. The same goes for events. `cases`, `pointer`, `message`, `variables` and `inputFlows` change the sockets; for **flow/sequence** and **flow/multiGate** list the outputs in `outputs`. A single number for a vector input is written for each of its parts. Writing sorts the nodes, because glTF wants every wire to lead forward.

Limits of glTF Interactivity: the nodes do not run here. A file that breaks the rules is repaired when written, and the report says what changed: inputs that were missing or had another type (`repaired`), and nodes in the wrong order (`wrong-order`). Binary `.glb` files are not read: save the model as `.gltf`. glTF allows no loops and one wire per flow output: a wire that breaks this is left out and reported. It has no on/off state. A new event has no values yet; events of the file keep theirs. Of a file with several graphs, the chosen one is shown and the others are kept. A pointer such as `/nodes/3` is text here: nothing checks that the model has that node. Large models: LiteGraph refuses more than `LiteGraph.MAX_NUMBER_OF_NODES` (1000) nodes, and a glTF file with embedded data stays in the graph whole.

### Create nodes of another editor

`apps/compat/` is an editor for graphs of other hosts: run `bun run editor` (or `npm run editor`) and open `http://127.0.0.1:8000/apps/compat/`. It has the node lists of Node-RED 4.1 and seven of its packs, the operations of glTF Interactivity, and nodes you keep, for every format.

- **Left:** the node list. Click an entry to add it in the middle of the view, or drag it onto the canvas. Configuration nodes, such as an MQTT broker, are ordinary boxes without wires.
- **Node lists**, under it: turn on the lists you need (Dashboard, Home Assistant, InfluxDB, Cron plus, Moment, Email, Random), or load your own (**Load a list…**). Loaded lists are kept in this browser until you remove them. When a graph has nodes of a list that is off, the report offers to turn it on.
- **Keep in the node list:** select one or more nodes and keep them, with their settings and the wires between them. They become one entry under *Kept*. This also works for formats that have no node list, such as n8n or Langflow: paste a graph, keep its nodes, build with them. Credentials and wires to other nodes are left out. **Save my kept** writes them as a node list for someone else. Kept Unreal nodes can be placed but not written back.
- **Right:** *Node* edits the settings, each as one undo step. Lists and objects are JSON. *Original* shows what the other editor will get. *Report* lists what is missing, such as an empty required setting.
- **Top:** **Copy** gives the selected nodes, or all, to paste into the other editor. **Save file** writes a complete file: nodes without a tab join the tab of the nodes they are wired to, or get a new one, because Node-RED runs only what is on a tab. **Paste…** and **Open…** work for every format above. **New** empties the canvas, and Ctrl+Z brings it back.
- **After a reload** the graph, the kept nodes and the chosen lists come back. They are stored in this browser and sent nowhere. That includes a password typed into a setting, so enter those in the other editor.

The nodes do not run here; [`apps/node-red-runner`](../apps/node-red-runner/README.md) runs Node-RED ones. The marks and the report follow the rules Node-RED uses for its own red triangles: required settings that are empty, and missing configuration nodes. A pack's own checks in code are not known here.

**Your own packs:** make a node list and choose **Load a list…**. The first command reads an installed package, the second asks a running Node-RED without a login:

```bash
node tools/palette.mjs node-red node_modules/node-red-contrib-moment -o moment.json
```

```bash
node tools/palette.mjs node-red http://localhost:1880 -o mine.json
```

A pack declares its nodes in JavaScript. The command (also `./lg.sh palette`) runs that code once, in a separate process without files, other processes or your environment. It can still reach the network, so use packs you trust. The node list is data only, and loading one runs nothing. A default the pack makes up anew each time, such as a webhook address, is left empty. `--hide <type>` keeps a node known but out of the list.

**ComfyUI:** the list comes from your own server and is not shipped. Open `http://127.0.0.1:8188/object_info` in a browser, save the page as a file, and choose **Load a list…**. Or let the command ask the server (it needs a build):

```bash
node tools/palette.mjs comfyui http://127.0.0.1:8188 -o my-comfyui.json
```

- Models, samplers and other choices become menus. A workflow that names a model your server does not have gets a mark, and so does a needed input without a wire.
- The list names the models and input files on that server: look at it before you share it.
- Nodes with inputs that grow or change, and nodes with widgets of their own, are left out, and the report names them. Such nodes can still be pasted and [kept](#create-nodes-of-another-editor).

**In your own page:** the parts of that editor are one component. Leave out the elements you do not need:

```js
import { Interop, InteropWorkbench, registerInterop } from "@litegraph/litegraph/interop";
registerInterop({ canvas });
Interop.addPalette(await (await fetch("node-red-core.json")).json());    // returns a function that removes it
const workbench = new InteropWorkbench(canvas, { toolbar, palette, inspector, format: "node-red",
    packs: [{ id: "mine", title: "My nodes", format: "node-red", load: () => fetch("mine.json").then((r) => r.json()) }],   // lists to turn on
    kept: { load: () => localStorage.getItem("kept"), save: (text) => localStorage.setItem("kept", text) },                 // where kept nodes go
    // lists: { load, save }: where node lists loaded from files go; both may be async
});
await workbench.setPack("mine", true);
workbench.dispose();
```

**In code**, also without a canvas:

```js
const { ok, node, issues } = Interop.create(graph, "node-red", "function", { pos: [100, 100] });
node.setProperty("outputs", 2);                                          // the node gets two outputs
const { text } = Interop.write(graph, { format: "node-red", complete: true, verify: true });
const { entry } = Interop.keep(graph, [node], { title: "My function" });  // a palette entry; works for every format
Interop.addPalette({ litegraph_palette: 1, format: "node-red", types: [entry] });
Interop.create(graph, "node-red", entry.id, { pos: [400, 100] });         // several nodes come back in `nodes`
```

Your own format can be kept without extra code. For node lists it takes part with the hooks `create`, `changed`, `check`, `palette` (reads the other editor's own list) and `summary` (lines shown in a node); `detach` clears what ties a kept node to its old file; the types are in `src/litegraph.interop.d.ts`.

### Convert files on the command line

`tools/convert-graph.mjs` (also `./lg.sh convert`) turns files of these editors into LiteGraph files and back, with the same readers and writers as the editor. It is part of the repository, not of the package, and needs a build.

```bash
node tools/convert-graph.mjs flows.json -o flows.litegraph.json
```

```bash
node tools/convert-graph.mjs flows.litegraph.json -o flows-new.json
```

- **Formats** are recognised by content; `--from` and `--to` name them, `--list` shows them. A LiteGraph file goes back to the editor its nodes came from. `--to` with the file's own format writes it again without its credentials.
- **Several files** go into a folder with `--out-dir`. Without `--out` or `--out-dir` the result goes to standard output, and `-` reads standard input.
- **Nothing is replaced** unless `--force` is given. `--check` writes nothing and prints the report; `--json` prints it as JSON.
- **Credentials** are removed when another editor's file is read, unless `--keep-secrets` is given. `--set LiteGraph.Loader.MaxNodes=20000` changes a setting for this run.
- **Exit codes:** 0 all converted, 1 a file failed, 2 wrong arguments.
- **Not possible:** from one foreign format to another, because their nodes have no counterparts; and writing Unreal Engine graphs. Nodes inside LiteGraph subgraphs are not looked at.

In code, `Interop.load(graph, text)` does the same without a canvas:

```js
const graph = new LiteGraph.LGraph();
const { ok, issues } = Interop.load(graph, text);  // adds the nodes; Interop.insert needs a canvas
```

ComfyUI workflows work here too; `ComfyInterop` in the full and extensions bundles is the way to open one as native nodes.

## Changes, saved state and execution state

```js
graph.events.on("graph-changed", (e) => e.detail.kinds);   // ["node-added"], ["link"], ["layout"], ...
graph.events.on("modified-changed", (e) => e.detail.modified);
graph.isModified;  graph.markSaved();  graph.markModified();
canvas.events.on("viewport-changed", (e) => e.detail.scale);
```

- **`graph-changed`** fires once per recorded change (one per transaction). Edits from code that record no history entry (`setProperty`, a widget value set by code) are reported once, after the current step. A change inside a subgraph also reaches the root graph with kind `"subgraph"`. A load reports `kind: "configure"`.
- **Modified:** a loaded document is clean; any change makes it modified; `markSaved()` cleans it, and undo back to the saved revision cleans it too. The Editor shows "• modified" and prefixes the page title.
- **Draft autosave (Editor):** the modified document is written to `localStorage` (`litegraph.editor.draft`) 2 s after the last change; after a reload the Editor offers to restore it and never restores silently. Settings `LiteGraph.Editor.Autosave`, `LiteGraph.Editor.AutosaveDelay`; `DraftAutosave` is usable on its own. The bar goes away after `LiteGraph.Editor.DraftBarEdits` edits (3; 0: never), and **Restore earlier draft…** in the canvas menu brings it back: the earlier draft has its own copy (`litegraph.editor.draft.earlier`) until you restore or discard it.

**Execution state** (`LiteGraph.ExecutionState`, protocol `v: 1`): one message shape for the page and the runner.

A node whose work spans execution turns can set `static reportsExecutionStatus = true` and call `setExecutionStatus(status, message)` itself. This opts out of automatic turn status for that node type without changing when it executes. File reports `running` through fetch and decoding, then `done` or `error` for the current request. Cancellation clears pending status and superseded requests cannot settle the replacement. A reopened drop reports `skipped` with the filename until a source becomes available.

```js
{ v: 1, kind: "status" | "progress" | "error" | "reset", path: "3:7", status: "running", value: 2, max: 4, message, time }
graph.events.on("execution-state", (e) => e.detail.message);  // root graph
node.reportProgress(2, 4);  node.setExecutionStatus("running");  node.setExecutionStatus(null);
graph.applyExecutionState(messageFromRunner);
```

For nodes using automatic status, `runStep` sends one `done` per node and reports errors with the failing node's path; `start()` sends a `reset`. A node run by an action, a trigger or a pull (not its own turn in the step) sends `running` then `done`, once per change. An error in an event chain outside a step (an action from a widget, the canvas or `trigger`) is reported the same way: `node-error {error, node, path}` on the root graph and an `error` state on the failing node; it is then rethrown to the caller. The runner broadcasts the same messages as `execution_state`. The canvas draws them: a coloured title box, an outline while running or failed, a progress bar, and the error text (setting `LiteGraph.Canvas.ExecutionOverlays`). A node or definition `icon` (a glyph or an image) is drawn before the title.

## Links and the view

**Link tools** (`litegraph.link_tools`) adds **Name link…**, **Rename link…** and **Hide link** or **Show link** to a wire’s menu. Clear the wire name to use its output name or automatic label. Hiding a wire leaves execution unchanged. Click either endpoint badge to reopen the menu. A shared output lists its hidden wires by destination. The canvas menu also lists **Named and hidden links…**.

### Named outputs

1. Right-click an output socket and choose **Name output…**. Enter a name such as `gain`.
2. Right-click an empty input and choose **Connect by name…**. The picker lists compatible outputs in this graph. Duplicate names show the node ID and slot index. The resulting wire is hidden and has endpoint badges.
3. To change one connection, choose **Rebind to named output…** on the input or wire. Its visibility, explicit label and reroutes stay with it.
4. To change the source for every consumer, right-click an unnamed replacement output and choose **Move name and all links here…**. Check the link count before choosing. This moves all outgoing links of the named output, including visible ones, in one undo step. Existing links of the replacement stay connected. If a node refuses the change, the graph rolls back.

**Rename output binding…** updates the displayed name. Clear it to remove the alias. Explicit wire names still take precedence. The alias is stored on the output as `linkName` and survives copy and paste. Connections run by ordinary graph endpoints, so renaming, disabling Link tools or pasting another output with the same name cannot redirect execution. The picker stays inside the current graph, including when editing a subgraph.

### Select and edit wires

**Ctrl-click** a wire or its center marker to toggle it. **Ctrl+Alt-drag** a box across wires to select them, or add **Shift** to keep the current selection. Ordinary Ctrl-drag still selects nodes, groups and reroutes. A routed wire counts once even when several segments cross the box. Hidden wires become selectable after you reveal them.

Right-click empty canvas and open **Selected links** to find a wire by its endpoints and jump to its source or target. **Hide selected links**, **Show selected links** and **Delete selected links** affect only wires, each in one undo step. Their command IDs are `litegraph.links.hide`, `litegraph.links.show` and `litegraph.links.delete`. The **Delete** key removes the entire selection, including any selected nodes. Switching off Link tools clears the wire selection and leaves other selected items alone.

Press **Alt+L** to reveal hidden wires in this view and again to restore them. Type filters still apply. Switching off Link tools removes its badges, shortcuts and visibility rule. Saved data stays intact. The independent `hidden` and `labelled` styles still apply when enabled.

In core, `graph.setLinkPresentation(link, { label: "gain", hidden: true })` is one undoable edit. Pass `null` for either field to clear it. Native and ComfyUI 0.4 saves keep six-field tuples and store overrides in `extra.linkPresentation` by link ID. ComfyUI 1.0 exports use link fields. Explicit object fields win on import, including `false` and empty strings.

Extensions can register a per-view style with `canvas.addLinkStyle(resolver, {active})`; `active(ctx)` is asked once per frame, and while it returns false the resolver is not called for any link, so a style with nothing to show costs nothing per link. Badge clicks use `canvas.addPressHandler("overlay", handler)`. Register both disposers with the canvas scope. Overlay handlers run outside nodes before wire and reroute presses.

Click an input or output socket to pick up a wire, then click a compatible socket or node to connect. Escape cancels the pending wire. A click on empty canvas drops a waypoint reroute and the wire goes on from it; a double click ends the wire there, as a drop on empty space (see waypoints in [Wires and reroutes](#wires-and-reroutes); `LiteGraph.Canvas.Reroute.Waypoints`). Shift-click a connected socket to reconnect it; the original stays in the graph until you drop the wire. The same sockets also support click and drag. Turn off **Click to connect** in **Options → Settings** (`LiteGraph.Canvas.ClickToConnect`) if you prefer drag only.

Dropping a fresh wire on empty space can open a connection menu. With the default menu keyboard settings, start typing to open node search with the text already entered. Search keeps the original socket, its type filter, and the drop position. An occupied socket can offer to insert a node on its existing link; when several outgoing links exist, choose the link to insert on first. The Quick Connect settings also let you open search directly or skip the menu entirely.

Hold a wire near the edge of the canvas to pan the view. Hold **Space** and move the pointer while a wire is active to pan manually. **Options → Settings → Canvas / LinkPan** controls edge panning, the distance from the edge, acceleration, and speed.

Dragging nodes, reroutes or a group moves the view the same way. Near or past the canvas edge the view pans by itself and keeps panning while the pointer is held there. Holding **Space** during the drag pans the view with the pointer. Either way the dragged items stay under the pointer, and the drag stays one undo step. The settings are under **Canvas / DragPan**, separate from the link ones:

| Setting | Default | Effect |
|---|---|---|
| `LiteGraph.Canvas.DragPan.Enabled` | `true` | edge panning while dragging items |
| `LiteGraph.Canvas.DragPan.Distance` | `48` px | how close to the edge, in screen pixels, panning starts; `0` turns it off |
| `LiteGraph.Canvas.DragPan.Speed` | `640` px/s | the speed at the edge |
| `LiteGraph.Canvas.DragPan.Acceleration` | `1800` px/s² | how fast it reaches that speed; `0`: at once |
| `LiteGraph.Canvas.DragPan.SpacePan` | `true` | Space pans with the pointer during the drag |

The pan key is Space. **Canvas / PanKey** (`LiteGraph.Canvas.PanKey`) can add a modifier: `space,ctrl`, `space,shift` or `space,alt` make that key, held on its own, pan like Space, in every case above. This helps where the system turns the touchpad off while other keys are held, such as Linux's "disable touchpad while typing". While the modifier pans, its own clicks and drags (Ctrl or Shift to select, Alt to clone) pan instead.

For links and items alike, the speed grows from nothing at the inner side of the margin to the speed setting at the edge. Past the edge it keeps growing, up to twice the setting one edge distance outside. Holding Space pauses edge panning.

A menu taller than the space below where it opens fits the window and scrolls with the mouse wheel, the keyboard or its scrollbar; the wheel over a menu never zooms the canvas. Context menus support **↑/↓** to select, **→** to open a submenu, **←** or **Esc** to return, and **Enter** to activate. Each submenu has its own filter. Choose **Search** in the canvas menu to add a node at the position where you opened the menu, using either right-click or **A**. Change **Context menu keyboard controls** in **Options → Settings** to navigate without the filter or turn off keyboard handling.

**Menu item ids.** Every built-in item of the canvas and node menus has a stable `id`, the same in every language, so a host filters or replaces items by id instead of by their English label. The label (`content`) and the callbacks are unchanged. `LiteGraph.menus.hide(ids, {canvas})` hides items by id on one canvas, or on all of them without `canvas`, and returns a disposer; `LiteGraph.menus.isHidden(id, canvas)` asks. Hiding works on the top level and on fixed submenus (**Appearance**, **Slots and widgets**), and drops the separators it leaves doubled. Items contributed with `LiteGraph.menus.register` keep their own `id`; a `{command}` item takes the command id unless it gives one. The menu shows the id as `data-menu-id` on the item element.

```js
LiteGraph.menus.hide(["canvas.search", "canvas.insert-subgraph"], { canvas });
const options = canvas.getCanvasMenuOptions().map((item) => item?.id === "canvas.add-node" ? myAddMenu : item);
```

| Menu | Ids |
|---|---|
| Canvas | `canvas.add-node`, `canvas.search`, `canvas.add-group`, `canvas.insert-subgraph`, `canvas.options`, `canvas.live-visibility`, `canvas.shortcuts`, `canvas.group-selected`, `canvas.convert-to-subgraph`, `canvas.align`, `canvas.close-subgraph` |
| Node | `node.rename`, `node.details`, `node.collapse` (also Expand), `node.properties`, `node.mode`, `node.live`, `node.slots`, `node.appearance`, `node.clone`, `node.to-subgraph`, `node.promote-widget` (one per widget; the item has `widget`), `node.align`, `node.remove` |
| Node → Slots and widgets | `node.optional-inputs`, `node.optional-outputs`, `node.input-widgets`, `node.execution-slots`, `node.create-input`, `node.create-output`, `node.expose-all`, `node.expose-value` |
| Node → Appearance | `node.pin`, `node.colors`, `node.shapes`, `node.tooltip`, `node.resize` |

A node class with its own `getMenuOptions` keeps its items as it returns them; the core items added after them (Details, Clone, Remove…) carry ids.

```js
// routers: how a link runs ("spline", "linear", "straight" built in; canvas.link_router picks one by name)
LiteGraph.linkRouters.register("diagonal", {
  path(ctx, rl, offsety) { ctx.moveTo(rl.a[0], rl.a[1]); ctx.lineTo(rl.b[0], rl.b[1]); },
  point(rl, t) { return [rl.a[0] + (rl.b[0] - rl.a[0]) * t, rl.a[1] + (rl.b[1] - rl.a[1]) * t]; },
});
canvas.link_router = "diagonal";

// styles: how a link looks right now; active ones compose in order
LiteGraph.linkStyles.register("errors-red", (rl) => rl.link?.error ? { color: "#e44", width: 4 } : null);
LiteGraph.settings.set("LiteGraph.Canvas.LinkStyles", ["spotlight", "errors-red"]);

const minimap = canvas.showMinimap();       // or the canvas menu / Alt+M
minimap.addLayer("bookmarks", (ctx, map) => { const [x, y] = map.toMap([0, 0]); ctx.fillRect(x, y, 3, 3); });
```

- **Drawing quality:** **Options → Settings → Canvas → Drawing quality and visual aids** (`LiteGraph.Canvas.Quality`) is `low`, `balanced` (the default) or `high`. Choosing a level sets the visual options it covers once, and each stays tunable on its own afterwards:

  | Setting | Low | Balanced (default) | High |
  |---|---|---|---|
  | `LiteGraph.Canvas.LinkStyles` | `[]` | `["labelled"]` | `["labelled", "dim-by-type", "spotlight"]` |
  | `LiteGraph.Canvas.LinkActivity` | `false` | `false` | `true` |
  | `LiteGraph.Canvas.ValueTypeColors` | `false` | `true` | `true` |
  | `LiteGraph.Canvas.ConnectedValues` | `false` | `true` | `true` |
  | `LiteGraph.Canvas.OverviewNodeType` | `false` | `false` | `true` |
  | `LiteGraph.Group.TitleOverlay` | `false` | `false` | `true` |
  | `LiteGraph.Canvas.Reroute.LinkMarkers` | `reroutes` | `reroutes` | `last` |
  | `LiteGraph.Canvas.Reroute.Shape` (Reroute editing) | `dot` | `ring` | `ring` |
  | `LiteGraph.Canvas.Reroute.Tangents` (Reroute editing) | `horizontal` | `smooth` | `smooth` |
  | `LiteGraph.Canvas.Reroute.ChainHover`, `.Nub` (Reroute editing) | `false` | `true` | `true` |

  Extensions add their own options with `LiteGraph.addQualityOptions({id: {low, high}})` (balanced is each setting's default; returns a disposer); `LiteGraph.applyQuality(level)` applies a level from code.
- **Built-in styles:** `spotlight` (links of the selection stay bright, the rest fade), `dim-by-type` (while connecting, or for `canvas.link_type_focus`), `hidden` (`link.hidden`, or types in `LiteGraph.Canvas.HiddenLinkTypes`; not drawn and not clickable), `labelled` (enabled by default, shows the link’s explicit label or the concrete types shared by its endpoints). A style returns `{visible, alpha, color, width, dash, label}`; `alpha` multiplies and `visible: false` wins.
- **Link activity:** **Options → Settings → Canvas → Highlight links that carried data recently** (`LiteGraph.Canvas.LinkActivity`, off by default; on at High quality) lights a link for `LiteGraph.Canvas.LinkActivity.Duration` ms (500) in `.Color` and a little wider after an event passed through it (`link.last_time`) or its value changed, and keeps a link carrying `true` lit while the graph runs (`.HoldTrue`). It replaces the white event pulse. The same `activity` style can be listed in `canvas.link_styles` or `LiteGraph.Canvas.LinkStyles` for one view or all of them. A value change is noticed by comparing `link.data` with the value seen at the previous redraw (`===`), so an object changed in place does not pulse; a host can return a comparable key from `canvas.getLinkActivityValue(link)`. The style compares the graph's time stamps (`last_update_time`, `link.last_time`) only with their previous values and times the highlight on the drawing clock, so a host that steps the graph on its own clock still gets pulses. While the graph has not stepped for a second and nothing fades, the style reads no link at all, and with the setting off it costs nothing. The canvas keeps redrawing the links until the last pulse has faded; while the graph runs, redrawing is the host's job as before.
- To **insert into a connection**, right-click either occupied slot and choose **Insert Node**, pick a connection if the output has several, and choose a compatible node. One undo restores the original wire.
- **Minimap.** Open it from the canvas menu or with **Alt+M**. It follows the graph in that viewport and redraws in response to graph, viewport, selection and execution-state changes. A click or drag centres the view. View Tools restores the saved minimap preference when re-enabled. A minimap opened directly by the host with `canvas.showMinimap()` stays under the canvas's ownership.
- **Pointer:** panning (left drag on empty canvas, middle drag) is a `CanvasPointer` gesture; `DragAndScale` binds no listeners for a canvas, and `unbindEvents()` removes the ones a standalone `bindEvents` added.

## Layout and the node palette

The bundled **Layout** extension (`litegraph.layout`) adds these actions to the editor. Right-click the canvas after selecting items. Quick start → Organize follows the same selection.

| Selection | Action |
|---|---|
| One node | **Find space** moves only that node if it overlaps another. |
| Several nodes or frames | **Arrange selection** follows the wires. A frame moves with its contents. A fixed member anchors the frame. |
| One frame | **Arrange inside group** keeps the frame in place and treats each nested frame as one box. |
| Nothing | **Arrange all** works around fixed items. The explicit command is also available with a selection. |
| Two or more movable nodes | **Align** uses visible edges or centers. The node menu uses the clicked node as a reference. Three or more nodes also offer equal horizontal or vertical gaps. |

**Group membership…** is in the group menu. Choose a mode for this frame and review what will join (+) or leave (−). **Apply** saves one undo step. **Cancel** leaves the graph untouched.

- **Spatial** is the default for new and existing frames. Membership follows the rectangle. Switching back to Spatial releases the frame’s assignments.
- **Persistent** starts with the current direct members. Nodes, child frames and reroutes stay assigned even outside the frame. Moving a new node inside does not add it. Select the frame together with other items before opening the command to add them. Check an item to attach it or move it from the named owner. Uncheck it to detach it.
- An explicit assignment wins when frames overlap. An enclosing parent still carries its child’s contents once. Each child keeps its own membership mode. Unlock affected frames and restore pending group modes before transferring protected members.

For hosts, `group.setMembership("persistent")` captures the current contents. Pass a second argument with the complete list of direct members to replace them, including an empty list to clear them. Use `group.setMembership("spatial")` to release them. The method returns true only for an applied change. `group.getMembers()` includes descendants and `group.getMembers(true)` lists direct members. Only persistent groups save `litegraphMembers`, with separate node, group and reroute IDs. Copy the members along with the group to preserve those assignments on paste.

**Lock group** fixes the frame and its members. Unlock it from the group menu. A pinned or locked node provides no alignment guide or reference. Trying to move it leaves the graph revision and undo history alone. Hosts can use `node.flags.locked` or `node.flags.pinned` and check `LiteGraph.isPositionLocked(item)`.

**Suggest groups** draws dashed outlines around separate ungrouped branches and cycles. Review the member names, uncheck any frames you want to skip, then choose **Apply** or **Cancel**. Shared inputs, joins and existing groups stay outside. The preview creates ordinary spatial frames. Arrange and Align preserve membership and refuse conflicts. If the graph changes while an engine or preview is open, run the command again.

**Options → Settings → LiteGraph → Layout** controls automatic placement, scope with no selection, spacing and the engine. A new node moves only on overlap. The editor checks the final bounds after sizing and connecting the node, including when adding on a wire. If a group has no room, choose another spot. Turn off **Find space for new nodes** to allow overlaps. Manual Find space still works. Loading, pasting and direct `graph.add` calls keep their own placement rules.

Each accepted operation is one undo step. The extension uses the built-in layered engine if an optional engine library fails to load. Turn off Layout under **Extensions** to restore ordinary insertion and the View Tools command. Hosts can also register only Layout from the extensions module.

```js
const ctx = LiteGraph.commands.contextFor(canvas);
const { executed, result } = LiteGraph.commands.execute("litegraph.layout.arrange", ctx);
if (executed) await result;
```

The direct graph API works independently of the editor extension.

```js
await graph.autoLayout();                                   // every node, engine from LiteGraph.Layout.Engine ("dagre")
await graph.autoLayout({ nodes: selected, engine: "layered", direction: "TB", spacing: { node: 40, rank: 80 } });
LiteGraph.layout.register("elk", LiteGraph.layout.constructor.elkEngine(new ELK()));   // elkjs, optional
```

- **One undo step** per layout; a selection keeps its top-left corner; pinned nodes stay; reroutes between moved nodes follow; groups made only of moved nodes are fitted.
- **dagre** (`@dagrejs/dagre` 3.1.3) is loaded on first use through the LibraryManager (browser: pinned CDN URL; Node: `npm install @dagrejs/dagre`). When it cannot load, the error says so and names the `layered` engine, which needs nothing.
- **View Tools** delegates `litegraph.layout.auto` to Layout when enabled. Otherwise it calls the direct graph API for two or more selected nodes or the full graph.

The Editor's **Nodes** button opens the palette. With an empty query, browse by pack and category and see recently inserted node types. Star a node to add it to favourites, hover for a preview, and drag or double-click to insert. Use **Expand all** and **Collapse all** when sections are visible.

With a query, the palette and the canvas search box use the same matcher, filters and ranking. For example, `c:math i:number` finds math nodes that accept a number. The palette includes node types supported by the host. Presets and linked subgraph definitions are available in the canvas search box.

Both search views use **Node search order** (`LiteGraph.Search.Sort`: relevance, A–Z, category, recent or frequent) and **Node search: group results** (`LiteGraph.Search.GroupBy`: none, category or pack). Search results are flat by default. Groups appear in the order of their first match and keep the selected sort order within each group.

Hosts can use `LiteGraph.palette.searchGroups({query, favoritesOnly, sort, groupBy})` for ranked sections, `groups()` for the pack and category browse tree, or `list()` for definitions. Pass `graph` to any of them to keep only the types that belong in that graph: those whose `filter` equals the graph's, the rule the canvas menu uses, so a shader graph gets its shader nodes and an ordinary graph gets none of them (`acceptsInGraph(type, graph)` checks one type). Without `graph`, every type is listed. The palette also exposes `toggleFavorite(type)`, `recent()`, `preview(type)`, and `insert(canvas, type, pos)` (one undo step). To insert by drag and drop, set `LGraphCanvas.NODE_DRAG_MIME` to the node type in the drag data.

## Node titles, controls and tooltips

Double-click an expanded node's title to rename it. The node menu puts **Rename**, **Details**, and **Collapse** or **Expand** first, with socket and widget commands under **Slots and widgets**.

Hover over a socket to see its label, type, and live value. Connected values appear next to the socket on hover when there is room. In **Options → Settings**, search for **Socket value display** to choose **Tooltip only**, **Always beside socket**, or **Hide values**. Unconnected editors and standalone widget controls keep their own display behavior.

Properties and widgets in **Details** use compact binding buttons. Blue marks input, green marks output, and violet marks widget. Hover over each button for its action and current status. The right-click **Slots and widgets** menu uses the same icons and labels.

Collapsed base nodes can show a live value preview. Numeric constants and toggles keep their primary widget in the title bar, where you can still edit the value. Multiline text uses a single-line preview. Click the collapse control to see the complete node again.

Hover over a node to read its built-in description and usage. Use **Details** or **Appearance → Edit tooltip** to save a custom note with that node. Node, widget, and socket tooltips share the same appearance and visibility settings. In **Options → Settings**, search for **tooltip**. Choose **Classic**, **Neutral**, or **High contrast**, and adjust the font size and maximum width in screen pixels. The visibility setting offers `hover`, `selected` (only on hovered selected nodes), and `off`. Inline socket values have a separate display setting. Turn off `LiteGraph.Node.TooltipUsage` to show descriptions without usage notes.

Hover over a link centre to inspect the output's label, type and value. The card sizes itself in screen pixels and moves above or below the pointer. Long values wrap, with an ellipsis between the beginning and end when space runs out. Arrays preview up to 12 items and objects up to six fields.

## Renamed node types

The catalog cleanup (0.18) renamed some types. Documents with the old names load as the new ones (automatic replacement mappings, setting `LiteGraph.Packs.AutoReplace`), and runner settings still accept the old names.

| Old | New |
|---|---|
| `basic/watch_advanced` | `basic/watch` with `display: "text"` |
| `watch/value` | `basic/watch` with `display: "tree"` |
| `server/network/websocketserver` | `network/server/websocket` |
| `nodejs/network/SocketIO_server`, `…/OSC_server`, `…/UDP_server`, `…/osc_bridge` | `network/server/socketio`, `…/osc`, `…/udp`, `…/osc_bridge` |
| `network/SocketIO` | `network/socketio` |
| `server/process/NodeProcessInfo` | `sys/processInfo` |
| `jquery/*` (never built; the file was removed) | `jquery/select` is offered as `html/dom_selector` |

Converting nodes to a subgraph keeps reroutes: points inside the selection move into the subgraph, the others stay on the outside links; unpacking joins them again.

## Packs and missing nodes

A pack is a manifest (plain JSON) for a group of node types. The code is whatever you already imported; node types registered inside `setup` belong to the pack.

```js
const dispose = LiteGraph.packs.register(
  { id: "acme-audio", version: "1.2.0", requires: { litegraph: ">=0.10" } },
  (ctx) => {
    ctx.registerNodeType("acme/filter", Filter);
    ctx.registerValueType("audio-bus", { base: "string" });
  },
);
LiteGraph.getNodeDefinition("acme/filter").pack; // { id: "acme-audio", version: "1.2.0", builtin: false }
LiteGraph.packs.index([{ id: "far", version: "3.0.0", nodes: ["far/thing"] }]); // known, not installed
```

- **Built-in packs:** the built-in nodes are builtin packs `litegraph/<family>` (`litegraph/math`, …), each with a `description`, a `tier` and, for most specialist packs, the `capabilities` it needs. `LiteGraph.packs.describe()` lists them.
- **Packs by need:** nodes that need more than their neighbours have a pack of their own, while their type ids stay as they were:

| Pack | Types | Why it is separate |
|---|---|---|
| `litegraph/browser` | `basic/file`, `basic/download`, `basic/alert` | Needs a browser or the network |
| `litegraph/scripting` | `basic/script`, `objects/evaluate`, `objects/method_widget`, `objects/event_function` | Runs text as code or calls live objects |
| `litegraph/math-tools` | `math/average`, `math/formula`, `math/noise`, `math/smoothstep`, `math/spikes`, `math/tendTo` | Extended, not needed in every graph |
| `litegraph/object-tools` | `objects/json_editor`, `objects/properties`, `objects/property_widget` | Editors and inspectors |
| `litegraph/color` | `color/palette` | Plain data; the other graphics nodes need a canvas |

- **What goes with the pack:** what `setup` registers through its `ctx` is removed when the pack is unregistered, and replaced when it is registered again with a setup. A pack listed in `LiteGraph.Packs.Disabled` when it registers again loses it too, but keeps its node types until it is unregistered. `ctx` has `registerNodeType`, `defineNodeType`, `registerCapability`, `registerPhase`, `registerReferenceKind`, `registerValueType`, `registerNodeReplacement`, `registerExtension`, `registerPanelEditor`, `registerPanelSection`, `registerSearchProvider`, `registerLinkStyle`, `registerLinkRouter`, `registerLayout` and `registerFlavor`, plus `track(dispose)` for a cleanup of your own. Keep `ctx` to register more later, once a library has loaded. What `setup` registers on `LiteGraph` directly is not tracked, except node types.
- **Adding to a pack from elsewhere:** code without that `ctx` goes between `LiteGraph.packs.open("my-pack")` and `LiteGraph.packs.close()`, so its node types belong to the pack.
- **Provenance:** new nodes of non-builtin packs get `properties.pack` and `properties.pack_ver`; a loaded node keeps what it was saved with.
- **Missing types:** a node of an unregistered type loads as a placeholder that saves back unchanged. `graph.getMissingNodes()` lists them by type, with the pack they come from (stamp, index, or ComfyUI's `cnr_id`) and a registered replacement. The root graph emits `missing-nodes {report, reason}` after loading, and the Editor shows the report.
- **Replacements as data:**

```js
LiteGraph.registerNodeReplacement({
  old_type: "acme/old", new_type: "acme/scale",
  inputs: { x: "value" }, outputs: { y: "out" }, properties: { factor: "k" },
  set: { properties: { mode: "log" } },
  auto: false, // true: replaced while loading (our own renames)
});
graph.replaceNode(node);   // one undo step; keeps id, title, links and mapped values
graph.replaceNodes();      // every placeholder that can be replaced or rebuilt
```

A linked slot the mapping cannot place is removed and listed in `dropped`. Slots are matched by name, so a replacement that renames a slot lists it in `inputs` or `outputs`. Automatic replacements are reported in `configured {replaced}`, and dropped links are also logged as a `graph/load` warning that names the node and slot. Commands: `litegraph.nodes.showMissing`, `litegraph.nodes.replaceMissing`, `litegraph.nodes.replace` (also in the node menu).

The missing-nodes report belongs to the canvas that opened it. Closing that view, switching its graph, or replacing the reported graph's contents closes its panel and releases its listeners. The **Node Packs** switch controls the editor panel and commands. The pack registry still supplies the node types, missing-node data, and replacement mappings.

| Setting | Default | Effect |
|---|---|---|
| `LiteGraph.Packs.Stamp` | true | Stamp nodes of non-builtin packs |
| `LiteGraph.Packs.AutoReplace` | true | Apply `auto: true` replacements while loading |
| `LiteGraph.Packs.AllowIncompatible` | false | Register a pack whose `requires.litegraph` does not match (refused otherwise, naming this setting) |
| `LiteGraph.Packs.Disabled` | `[]` | Pack ids whose `setup` does not run (built-in packs are exempt; a node profile can switch those off) |
| `LiteGraph.Packs.Flavor` | the host's default, else `all` | The flavour: which packs are offered when adding nodes |
| `LiteGraph.Packs.Tunings` | `{}` | Packs the user turned on (`true`) or off (`false`) over the flavour |
| `LiteGraph.Nodes.ShowMissingOnLoad` | true | The Editor opens the missing-nodes panel after a load |

**Flavours:** a flavour is a named selection of packs that the palette, the search box and the Add Node menu offer. Packs outside it stay registered: their nodes load, run and save as before, and `is:all` in a search lists them (it lifts every definition filter). Types that belong to no pack are always offered. Built-in flavours: `all` (the default), `scripting` (events, logic, math, strings, objects), `media` (adds audio, MIDI, graphics, WebGL textures, shaders and effects, geometry, gamepads) and `web` (adds interface widgets, HTML, network, Socket.IO, libraries).

```js
LiteGraph.packs.registerFlavor({ id: "acme/game", title: "Game", packs: ["litegraph/events", "litegraph/math", "acme/"] }); // ids, "prefix/", or "*"
LiteGraph.packs.setDefaultFlavor("acme/game");  // the user's LiteGraph.Packs.Flavor still wins
LiteGraph.packs.setOffered("litegraph/audio", true);  // a tuning; null goes back to the flavour
LiteGraph.packs.describeOffers();               // [{id, title, types, inFlavor, tuned, offered}, …] for a packs panel
LiteGraph.packs.subscribeOffers(() => redraw());
```

A flavour is the user's preference and applies to the whole page. To decide which packs a graph may use at all, use a [node profile](#node-profiles-and-host-policy).

`isOffered(packId)` and `offersType(type)` answer for one pack or type; `LiteGraph.palette.offers(type)` is the palette's view of the same.

**Templates:** a pack can ship example graphs in its manifest's `templates[]`. Each entry is `{id, title, description, category, profile, flow, tags, packs, level}` plus a `url` (relative, http or https) or an inline `data` graph. `LiteGraph.packs.listTemplates()` returns the valid templates of the active packs. The editor lists them under **Workflows → Demos** in their category, next to the examples of `apps/editor/examples/index.json`, which uses the same fields.

### Node profiles and host policy

A **node profile** says which packs a graph or a canvas uses. A **host policy** is the limit your application sets on every profile. Both are off until you call `attach` or `setHostPolicy`; without them nothing changes.

```js
const { profiles } = LiteGraph;
profiles.attach(graph, {
  profile: "essential",
  policy: {
    enabled: ["*", "!litegraph/network"],  // never the network pack, whatever the profile says
    locked: ["litegraph/audio"],           // the user cannot change this pack
    actions: { delete: false },            // nobody deletes nodes in this graph
    reason: "Managed by your school.",     // added to every refusal
  },
});
profiles.canPerform("create", { graph, type: "network/http" });
// { allowed: false, code: "host", reason: "The host does not allow the pack \"Network\" (litegraph/network). Managed by your school.", … }
```

| Pack state | In the menus | In a graph |
|---|---|---|
| Enabled and visible | Listed | Loads and runs |
| Enabled, not visible | Left out; `is:all` in a search lists it, unless the host hides it | Loads and runs |
| Not enabled, incompatible or missing | Left out | Loads as an inactive placeholder that keeps its values and links and saves back unchanged |

- **Profiles:** `{id, title, enabled, visible, extends}`. An omitted list inherits from `extends`, else means every pack; an empty list stays empty. Listing a pack as visible does not enable it. Built in: `standard` (every pack runs; Essential and Extended packs are offered), `essential`, `all` and `empty`. Add your own with `profiles.define(profile)`.
- **Selectors:** `*`, a pack id, a prefix (`"acme/"`), `tier:essential` (also `extended`, `specialist`, `development`, from the manifest's `tier`), and `unpacked` for types registered outside any pack. `!` before one leaves it out, in any order. Subgraphs (`litegraph/core`) always load unless the policy says `!litegraph/core`.
- **Where a profile applies:** a graph's profile covers its subgraphs. A canvas can have its own, which only narrows its graph, so two editors on one page can differ. `profiles.setHostPolicy(policy)` covers every graph and also keeps refused packs from running their `setup`; call it before packs register and graphs load. Node types stay registered for the page.
- **Policies are final.** They are copied and frozen, a second `setHostPolicy` or a second policy for the same graph throws, and a misspelt field throws. Nothing in a document or a settings file can lift them.
- **Invalid data:** `invalidData: { allow, default }` in a policy bounds what nodes do with data they cannot use ([Invalid data](#invalid-data)).
- **Requirements between packs:** `requires: { packs: { "acme-base": "^1.2" } }` in a manifest. A pack whose requirement is off is off too, with the reason; nothing is switched on for it.

**Changing a profile.** `profiles.preview(graph, "essential")` lists the packs that change, the nodes that would become placeholders or come back, and missing requirements. `profiles.change(graph, "essential")` is the user's change: it is refused when the host locked the profile, or when a requirement is missing (`{ partial: true }` goes ahead without those packs). If nodes are affected, it stops a running graph and loads the document again, so values that are not saved are lost; undo history is kept, and the graph stays stopped. `profiles.refresh(graph)` brings placeholders back after a pack was registered. `profiles.describe(graph)` lists every pack with its state and reason, for a pack manager.

**Actions** a policy can deny with `actions: { name: false }`:

| Action | What it stops |
|---|---|
| `create`, `delete`, `clone`, `connect`, `expose` | The matching graph and node methods, from any menu, key or script |
| `edit` | Property, mode and other changes, undo, and every action in the row above plus paste, drop and templates: the graph is read-only |
| `paste`, `drop` | Pasting and dropping on a canvas, also [graphs of other editors](#graphs-of-other-node-editors) |
| `import` | Opening documents: `graph.configureValidated()`, `graph.load()` and dropped files |
| `run` | Every start, step and event; use it for a graph that must not run |
| `trigger` | Actions started by hand while the graph is stopped |
| `setup`, `profile` | Pack setup (page policy only), and changing the profile |
| `export`, `template` | Checked by the node panel's Copy JSON and by the example editor. Check them in your own buttons with `canPerform` |

A refusal shows its reason on the canvas and emits `action-denied {action, type, code, reason}` on the root graph. `graph.configure()` and `graph.serialize()` are the host's own calls and are not stopped. Nodes that change their graph while it runs are not user edits, but they cannot add a type that is off. For your own changes to a locked graph, use `profiles.asHost(() => graph.remove(node))`; it is synchronous, and types that are off stay off.

Profiles govern LiteGraph's own actions. They do not isolate other JavaScript on the page. The runner keeps its own Origin, Host, node type and script checks.

To try one in the example editor, open `editor_build.html?profile=essential`.

## Saving and loading

```js
const data = graph.serialize();    // JSON-safe; version 0.4, compatible with ComfyUI's layout
graph.configure(data);             // emits "configuring" (cancelable), then "configured"
```

Typed events (`graph.events.on("changed", …)`) and [callback handlers](callbacks.md) report changes.

### Reproducible ids

New graph ids, subgraph definition ids, boundary slot ids and remapped fragment ids come from `LiteGraph.uuidv4()`, which returns random UUIDs. A generator or a test that must save the same document twice sets a source first:

```js
let next = 0;
const previous = LiteGraph.setIdSource(() => `gen-${++next}`); // null restores random UUIDs
build(graph);
LiteGraph.setIdSource(previous);
```

The source returns a unique string per call; an empty result falls back to a random UUID. Ids already in a document never change.

### Untrusted documents

`configure()` trusts its data: it copies every field it finds. For a file, a drop or a pushed document, validate first. `LiteGraph.validateGraphData(data, options)` checks the document before any node is constructed and never changes it:

```js
const { ok, data: clean, report } = LiteGraph.validateGraphData(data, {
    repair: true,                                // fix malformed links, slots and coordinates
    allowType: (type, { path, node }) => type !== "sys/runCommand" || "not here", // optional type policy
    limits: { maxNodes: 2000 },                  // per-call overrides of the settings below
});
if (ok) graph.configure(clean);                  // or graph.configureValidated(data) for both steps
else console.warn(GraphLoader.formatReport(report));
```

- **Bounds:** counts of nodes, links, groups and subgraph definitions in the whole document, nesting of subgraphs and of values, string, properties and document sizes, and finite coordinates within `MaxCoordinate`. Bounds are never repaired.
- **Runtime-only fields are dropped** with a warning: keys starting with `_`, `__proto__` / `constructor` / `prototype` at any depth, members of the graph and node classes (`runStep`, `getTitle`), `on…` callbacks and runtime state (`graph`, `widgets`, `libraries`, `status`). Other unknown fields, such as another editor's, are kept for round trips.
- **Links:** a malformed entry or a duplicate id is an error. A link naming a missing node or slot, and a slot reference to a missing link, are warnings (`configure()` keeps them inert). `repair` removes them all.
- **Report:** `{ok, repaired, issues, counts}`. Each issue has `severity` (`error` or `warning`), a `code` (`too-many-nodes`, `string-too-long`, `bad-coordinate`, `dangling-link`, `dropped-field`, `type-refused`, …), a JSON `path` (`$.nodes[2].properties.text`) and a `message`. `data` is a cleaned copy, or `null` when the result is not ok.
- **`graph.configureValidated(data, {source, repair = true})`** validates and loads, and leaves the graph unchanged when the document is refused. It emits `load-report {report, ok, source}` when there is something to report. `graph.load(fileOrUrl, callback)` and the Editor's file drop use it, as the setting `LiteGraph.Loader.OnOpen` says. The Editor shows the report as a notice.
- **The runner** validates every pushed or opened workflow in strict mode, with its node-type policy as `allowType`, and refuses failing data with the report (`{type: "error", data: {message, report}}` on the WebSocket).

| Setting | Default | Bounds |
|---|---|---|
| `LiteGraph.Loader.MaxNodes` | 10000 | nodes in the document, subgraphs and definitions included |
| `LiteGraph.Loader.MaxLinks` | 50000 | links in the document |
| `LiteGraph.Loader.MaxGroups` | 2000 | groups in the document |
| `LiteGraph.Loader.MaxDefinitions` | 1000 | subgraph definitions, nested blocks included |
| `LiteGraph.Loader.MaxDepth` | 32 | nesting of subgraphs and definition blocks |
| `LiteGraph.Loader.MaxValueDepth` | 64 | nesting of objects and arrays in one value |
| `LiteGraph.Loader.MaxStringLength` | 1048576 | characters in one string |
| `LiteGraph.Loader.MaxPropertiesSize` | 4194304 | approximate JSON size of one node's `properties` or `widgets_values` |
| `LiteGraph.Loader.MaxDocumentSize` | 67108864 | approximate JSON size of the document |
| `LiteGraph.Loader.MaxCoordinate` | 10000000 | absolute value of positions, sizes and bounds |
| `LiteGraph.Loader.OnOpen` | `repair` | how `graph.load()` and the Editor's drop check files: `repair`, `strict`, or `off` (`configure()` as before) |

When opening a workflow, the editor reports repaired links and validation errors. Missing node types appear in the missing-nodes panel so you can identify the required pack or choose a replacement.

## Automatic input widgets

Click the centre of a number widget or numeric input row, to type a value or arithmetic expression. Enter applies it and Escape cancels. Scroll over an editable number to step through its range. Ctrl-wheel or a trackpad pinch zooms the canvas. Wired inputs show a dimmed live value, and the existing visibility menu can hide an explicitly attached widget while connected.

At normal zoom, **Color values by slot type** uses the socket hue for widget values. Set **Value text shade** to zero for an exact match, above zero for lighter text, or below zero for darker text. **Show connected widget and socket values** toggles live readouts.

Empty automatic inputs show just the socket label. Hover over the label of an unconnected input to see **+** and click to set a value. Zero and false stay visible. On nodes that draw their own content, such as Plot, standalone input values use compact text so the drawing stays visible.

At 100% zoom, input widgets show their full controls. Below **Minimum zoom for widget controls and type colors**, compact controls stay editable and give the value priority over its label. Hover for details at a fixed screen font size. Below **Minimum zoom for compact widgets** (45% by default), the canvas hides values. Enable **Show node type in the centre when zoomed out** for a subdued type label. Preview nodes can set `this.draw_background_in_overview = true` in their constructor to keep painting their expanded body with `onDrawBackground` at overview zoom. Set both zoom thresholds to zero to keep controls visible. Group titles are clipped by default. Hover their title band for the full text, or enable **Allow group titles to extend past their bounds**. Keyboard menu filters open on the first typed character. Clearing the query or pressing Escape hides the filter.

A supported typed input has a local editor on its socket row and in Details. Edit the local value while disconnected. Connecting a wire gives its value precedence, including `undefined`, zero, false and the empty string. Disconnecting restores the local value. The wire, socket index and local value survive saving and reopening the workflow.

Choose **Automatic input widgets** in the node menu to **Show**, **Hide**, or **Use default** for selected nodes. The graph option overrides the editor setting when set. **Use default** returns a node to the graph policy, or to the editor setting when the graph inherits it. The editor shows eligible widgets by default. Visibility only changes presentation.

In a node, call `this.getWidgetValue("value")` to read the wire, bound property or standalone widget. A numeric constant uses `this.getWidgetValue("value", parseFloat)` to accept old numeric strings on disk. The conversion applies only to the disconnected value. Controls that change interaction while wired can query `isWidgetLinked(widget)`.

An output that gives out a property unchanged is declared with `static outputProperties = { value: "output name" }`, as the constants and controls do. The editor then shows that value on a connected widget before the first run, and a node added for an input takes the input's value.

Node authors can associate an existing input with a property through `inputProperties`. Packs can supply an automatic editor through the value type registry. Event sockets and types without a declared editor keep their ordinary socket. Creating arbitrary custom inputs remains an opt-in node capability.

## Everyday values and inspection

`basic/boolean` is a persistent true/false value with a toggle widget. Its optional `toggle` action input inverts the stored value; it does not turn the boolean output into an event. Search for “toggle”, “bool”, “true” or “false”. The saved value is authoritative if a legacy document's widget value disagrees.

`basic/const` can use a linked widget input (`node.addWidgetInput("value", "number")`). While linked, execution uses the incoming value and the widget is disabled. Disconnecting restores the saved local value; linking never overwrites that fallback.

`basic/watch` keeps its existing `value`, `text` and `tree` displays. Choose `auto` for a declared/observed type summary and a bounded preview of scalars, arrays and objects. Auto reports simple known-type mismatches without coercing the value or rejecting the link. It distinguishes an unconnected input from a connected `undefined` value. It previews own enumerable data properties, marks accessors without invoking them, detects cycles, limits depth/entries/text and clips drawing to the node. Unknown/custom types are displayed without claiming schema validation. Auto gives a small node room when selected; live data never resizes it. Tree inspection still requires the watch pack.

See [Examples and starter workflows](examples.md) for guided lessons and the editor's whole-section/pack inventory generator.

## Glyph slot labels

Slots may declare a `label_icon` string (a glyph or emoji) and optional `label_mode`: `"text"`, `"icon+text"` or `"icon"`.

```js
this.addInput("enabled", "boolean", { label_icon: "◉" });
this.addOutput("result", "number", { label_icon: "🔢", label_mode: "icon" });
this.properties.slot_label_mode = "icon+text"; // optional per-node default
```

Precedence is slot `label_mode`, node `properties.slot_label_mode`, then canvas `slot_label_mode` (default `"icon+text"`). The Canvas options panel exposes **Nodes → Slot labels**. Missing or unsupported icons fall back to text. `LiteGraph.getSlotLabel(node, slot, canvasMode)` supplies the display text used for drawing and minimum-size measurement. Original slot names, types and link anchors stay unchanged; right-click an icon-bearing socket to see its name and type. Widget inputs retain their widget labels and placed exec slots retain their existing arrow presentation.

These are display-only strings, never HTML or asset URLs. Node-title icons continue to accept text/emoji or already loaded image objects through `node.icon` or `static def.icon`. SVG asset loading and an icon registry remain future work.

### Diagnostic logging

Graph opening reports errors, missing node types and repaired links at the default **Warnings and errors** level. Open **Settings → Diagnostic logging** to select a threshold. **Trace** includes detailed traces and diagnostic payloads. Programmatic hosts can set `LiteGraph.debug_level` to `1` for warnings and errors, `4` for detailed traces, or `-1` for silence. Packs can emit diagnostics through `LiteGraph.logDiagnostic(severity, source, message, ...details)` using `error`, `warn` or `trace` and the source node's registered type. Graph nodes that explicitly print user-supplied values keep their console behavior.

### Small node presentation

Free resize retains `LiteGraph.NODE_MIN_SIZE` (default `[50, 0]`). Set
`canvas.node_min_size = [0, 0]` to opt into unrestricted shrinking on one canvas,
or pass `node_min_size` in its constructor options. With `free_resize = false`,
the computed content minimum still applies.

Small node presentation is configurable per canvas (also in the Nodes options):

- `node_title_overflow`: `"selected"` (default), `"hover"`, `"both"`, `"never"`, or `"always"`. Titles truncate with an ellipsis and reveal in full under the chosen condition.
- **Socket and widget labels** (Options → Canvas → Nodes, `node_label_visibility`): **Show at editing zoom** (`"zoom"`, default) or **Show on hover** (`"hover"`). The three **Labels at … zoom** options independently override that setting with **Show**, **Show on hover**, or **Hide**. By default, near (100% and above) and midrange (45–99%) inherit the general setting; overview (below 45%) hides names. **Minimum zoom for widget controls and type colors** and **Minimum zoom for compact widgets** in Settings move the boundaries. Labels forced on in overview use compact previews; zoom in to edit them. Button captions stay visible at editing zoom so their actions are identifiable.
- `node_content_min_width`: `0` by default, so width alone does not hide content. Set a positive threshold to hide slot labels, inline values and widgets below that width.
- `node_content_reveal`: `"hover"` (default), `"selected"`, `"both"`, or `"never"`.
- `node_bound_widgets`: `true` hides widget rows that cannot fit inside the body or are narrower than `node_widget_min_width` (default `60` graph units, configurable down to `0`). Hidden widgets cannot be clicked. Set `false` for legacy overflow.

Sockets and links keep their anchors, including when a node is shorter than its
slot rows. Hover reveal does not expand the node or move connections; widgets
still require sufficient room. Resize the node to recover hidden controls.
Custom foreground drawing remains the node author's responsibility. Explicit
node/canvas clipping can also clip revealed titles.

#### Shader graphs and GPU ownership

`texture/shaderGraph` preserves saved dynamic input order, Uniform nodes and their links. Dedicated execution ports are not shader uniforms. GLSL function nodes use the actual function signature, while an older Step graph with a linked third value port keeps that link. Hosts may retain their own argument labels through the public node hooks without replacing code generation. `LGShaderContext.addFunction(name, code, destinations)` supports stage-local helpers; omitting destinations retains shared helpers and the existing code-block fields.

The shader graph owns its cached native program and output render target. It releases them on reconfiguration/removal, including removal of a containing subgraph, and releases an old target after a size, format or context change. Inputs are borrowed and are never deleted by that cleanup. Ordinary Stop retains the completed GPU result. Output texture identity stays stable during uninterrupted rendering, including feedback; a resized or restored target has a new identity. Copy a frame into separately owned storage when it must outlive its producer or a resize. A host context used only for code generation can call `LGShaderContext.dispose()` repeatedly without losing its templates or code generation.

LiteGL's `GL.create` owns native context recovery: `context_generation` advances on `webglcontextrestored`, internal framebuffer/pool state and reserved `:` caches are reset, and `onrestorecontext` runs after that reset. Named host resources remain in their dictionaries; the host must reupload/reacquire their invalid native handles in its restoration callback. Shader nodes acquire fresh programs and targets lazily, and publish no frame while the context is lost. No graph node destroys the host's context or installs a competing restoration listener. `Shader.updateShader` retains its native program identity after successful edits, frees replaced owned stages, and keeps the previous program on compilation/link failure; `Shader.delete()` releases owned handles once through their original context.

Run `npm run check:shaders` after changes to shader generation or native GPU ownership, as well as `npm run check`. The shader check uses native Firefox WebGL 1 and 2 pixel readback for generation, feedback, repeated restoration, resize/removal and context switching. Software WebGL acceptance does not replace physical-device or external-host acceptance.


#### Libraries, introspection and Node system compatibility

Library Include accepts the native manager Promise and older callback-only managers; each current load publishes once. Stop, removal or configure invalidates that node's observers without aborting a shared manager load. Search cancels only its own HTTP request. Pending/error retains its last success; an empty successful result publishes `[]` and empty first-result fields. Register accepts both the declared `load` action and historical `register`, registers the descriptor and then fires ready; registration itself fetches no script. Existing remote-code/npm permissions still apply to loading. Selector uses the accepted property setter and holds its previous output when no registered selection exists.

`litegraph/graph` exposes its live owning graph after attachment/reopen. Its step action runs the graph callbacks once and ignores recursive stepping while that graph is already stepping. Start/Stop continue to delegate to the owner.

Node Sys command/process nodes own every direct child they create, including concurrent commands with `killPrevious=false`. Removal, configure and containing-subgraph detach invalidate late callbacks and request child termination; cleanup waits for actual close, and reports a refused termination. This is direct-child ownership, not a process-tree or forced-kill guarantee. Linked `false` and `0` remain authoritative. Ordinary Stop retains the existing command lifetime; it does not implicitly undo an external service action. System/process/service queries publish only the current observation. Service Manager status records the last adapter call result, not an OS health query: Windows retains immediate method-invocation reporting, while Linux awaits the adapter Promise. Service List can use built-in command discovery/listing without optional service-manager packages; real platform adapters require separate acceptance.

The [nunuStudio LiteGraph integration](https://github.com/atlasan/nunuStudio_LiteGraph/blob/nunu_litegraph/source/lib/litegraph/README.md) and its [compatibility provenance](https://github.com/atlasan/nunuStudio_LiteGraph/blob/nunu_litegraph/source/lib/litegraph/COMPATIBILITY.md) describe the host adapter and vendored build. Uncommitted verification records in either checkout can be newer than those branch links; use matching source/bundle hashes before claiming acceptance.

The [node-base checkpoint ledger](../agents/executions/2026-12-11-node-base-publication.md) relates the committed components and the shared annotated tag in both repositories.


### Versioned session and retention policies (0.18.3-rc.0)

New graphs save `config.litegraph_compatibility: {version: 1, profile: "current"}`. The affected nodes also save a top-level `litegraph_compatibility` marker. Explicit node markers override the document default; nested graphs and linked definitions retain their saved policies. This marker is independent of `config.execution`, mode numbering and the library version. `legacy` here means the bounded NBC-4/5 policies, not a rollback of permission, decoder, routing or resource-safety fixes.

An unmarked document containing WebSocket, WebRTC, Selector, Property Reader or Image needs an explicit import choice. Both historical and checkpoint documents used 0.18.1, so that version is not a classifier. Unknown marker versions/profiles/fields refuse before constructing nodes or replacing the current graph. Other unmarked documents can load normally because these policies do not change their behavior.

```js
// Deliberate classification at a known historical import boundary:
graph.configure(oldDocument, false, {compatibilityProfile: "legacy"});
// Saved explicit policies win over an import default:
graph.configure(markedDocument, false, {compatibilityProfile: "current"});
// An unattended project loader can supply its deliberate default:
graph.unmarkedCompatibilityProfile = "legacy";
// Or resolve only when needed. Return null to leave the existing graph unchanged:
graph.compatibilityResolver = request => chooseProjectProfile(request.paths);
```

`LGraph.prepareCompatibility(document, options)` provides the same metadata-only adoption without constructing nodes or changing the input. Raw `configure` throws an error with code `compatibility-required` and affected paths; `configureValidated` returns a refused report. The Editor prompts once for the unmarked document import; saved graphs no longer need a choice. Runtime resolver functions/defaults are never installed from serialized fields. A host should scope a project choice to that import rather than carry it into unrelated projects.

For an intentional per-node override, set `node.litegraph_compatibility = {version: 1, profile: "current"}` (or `legacy`). The marker survives clone/save/reopen without changing properties, port order, geometry, IDs or links. Adoption never inserts Data Stores or rewrites wiring. Use explicit Data Store capture for newly authored held-state workflows.

#### NBC-4: Stop and owner disposal

Current WebSocket/WebRTC nodes close node-owned sessions on Stop. Legacy nodes retain their transport and established notification route across ordinary Stop. Both profiles close/invalidate on reconfigure and removal. WebRTC needs fresh signaling after disposal; no live peer/channel/socket/callback is saved.

`graph.releaseResources()` is the explicit owner-disposal phase: it visits opted-in resource owners, including disabled descendants, without deleting nodes or graph interfaces. Stop it first when ending a running owner's lifetime. `whenIdle()` observes pending cleanup, including work from other owners if a synchronous owner fails. Repeated release is safe for the built-in owners. This also retires live host decoder registrations; ordinary legacy Stop retains them. Persistent shared services belong to a host owner outside the graph; releasing a graph bridge must not destroy an independently owned service.

#### NBC-5: output retention

Current Selector publishes its actual selected value, including undefined. Legacy holds its previous output only when the selection is undefined; false, zero, empty string and null still publish. Current Property Reader propagates an absent object; legacy holds for an absent object but still publishes undefined for a missing property on an existing object.

Current Image clears immediately on replacement. Legacy retains only the completed frame between a valid URL/native-file edit and the next execution. At that next execution a pending replacement publishes null in both profiles. The old completed image remains usable until that boundary, then its owned URL/element releases; stale requests never regain ownership. Removal/owner disposal releases both completed and pending resources. Start can reacquire a saved URL after explicit owner disposal; native-file bytes are not restored from JSON.

File's valid-loading last-success behavior, error/missing-source handling, canceled-request rejection, Script last-success contract and script permissions remain unchanged. JSON Parse keeps its last result in graphs saved before `on_invalid` existed; new nodes follow the [invalid-data policy](#invalid-data). No universal sentinel or hold-last switch is introduced.

#### Explicit metadata migration

```sh
# Preview only; never guesses a profile:
node tools/migrate-compatibility.mjs --profile legacy old-graph.json
# Adopt missing metadata, keeping existing saved profiles and a non-overwriting backup:
node tools/migrate-compatibility.mjs --profile legacy --write old-graph.json
```

The tool preflights every input, never executes a node, preserves node/port/geometry data and file permissions, and refuses unsupported profiles or an existing backup before replacing files. Four curated bundled examples carry legacy markers with frozen pre-node-base provenance; unrelated imports are not classified from their filenames.

Node Sys Log rejects ancestor cycles before native JSON serialization, keeping its existing `[Invalid JSON]` result prompt on Bun as well as Node. Shared references in separate branches and `toJSON` conversion remain ordinary JSON.

### Kept graph configuration (0.18.3-rc.1)

`graph.configure(document, true)` retains graph-level identity, revision (unless supplied), clock, variables and scheduling state while **replacing** its contents. It does not append nodes. Old owners retire exactly once, old ID lookups disappear, and incoming IDs/ports/positions stay as saved. An omitted `config` retains existing settings alongside the adopted profile; an explicit `config` remains authoritative. Obsolete links/routes and group ownership are cleared. The root subgraph definition registry, including unused definitions, remains available under `keep_old`; use ordinary full configuration when replacing that library state.

`whenIdle()` observes asynchronous retirement, including descendants and pending work when another owner throws synchronously. Invalid compatibility imports refuse before retiring the existing contents. A pending Start belonging to the old contents is canceled. Kept configuration does not replay Stop/Start or reset a running host's clock. Hosts must await retirement before stepping or acquiring conflicting resources; when starting a new owner lifetime, stop before configuration and use `startAsync()` after cleanup.

```js
graph.stop();
graph.configure(replacement, true);
await graph.whenIdle();
await graph.startAsync(0, {manual: true});
```
