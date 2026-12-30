# Practical node-authoring proposal

> **Date** 2026-12-06 · **Kind** plan · **Status** proposed · **Base** `LG/dev_node_base` @ `921b9047` plus existing uncommitted node-base work

Define a practical authoring contract from the [investigation](../memories/research/2026-12-06-node-authoring-investigation.md) and its [complete registration matrix](../memories/research/node-authoring-2026-12-06/coverage.md). Complete Basics/shared edits before applying it to other categories. This document proposes conventions and examples; it does not change the runtime or accept compatibility changes in the [lifecycle plan](2026-12-06-node-base-lifecycle.md).

## Scope and compatibility

Keep type IDs, serialized property keys, slot names/order, legacy callback arguments, public setter returns, saved execution models and host entry points. Adopt decision [0006](../memories/decisions/0006-node-metadata.md): metadata lives in `static def` with classic statics still supported. Do not introduce a mandatory factory, subclass hierarchy, per-node event bus, async hook protocol or third-party core dependency.

For existing nodes, each changed observation must have a concrete failing workflow and follow the [compatibility charter](../../docs/compatibility.md). The investigation's NAI-1–NAI-11 ledger gives alternatives, migration requirements and regression criteria. A corrected internal implementation can preserve public behavior; a prettier console line or different fallback policy can change behavior and needs a decision. A new named class is a preferred readable example, not a condition for loading an old node.

## Contributor contract

### Identity, discovery and types

Use a stable namespaced type ID such as `acme/gain`. The title describes the operation; the description states what it computes or changes; usage states how to drive it, defaults, missing values, mutation, errors and host needs. Put aliases in `def.search_aliases` rather than duplicate registered IDs. Keep persisted IDs/property keys/port names separate from display labels. Improve labels before renaming saved interfaces.

Declare exact input/output types when the contract is exact. Use a union for a real union and a wildcard only for generic values. ACTION inputs receive control and EVENT outputs emit it; use the named constants even though their representations coincide. Type labels are editor compatibility declarations, not runtime validators. Define handling of invalid values, disconnected slots, connected null/undefined, NaN and missing optional slots in code and help.

Use constructor `addInput`/`addOutput` in stable order. Where `def.inputs`/`outputs` are also supplied, keep metadata equal to constructed slots and check both. Optional ports belong in `onGetInputs`/`onGetOutputs`, retaining their original name/order when saved. Do not narrow a general slot just because one example passes a number. Preserve dynamic subgraph boundary identities and shader-context types.

Declare capabilities and `runtime` where supported, and dependencies through `LibraryManager`. Metadata should say what is actually required on each path; a family-wide browser tag can overstate the requirement for a pure splitter. `ready` is not a remedy for a constructor that throws. Keep creation cheap and avoid new constructor-side I/O, because search, docs, clones and catalog checks may instantiate nodes.

### Saved values, inputs, widgets and bindings

Use `addProperty(name, defaultValue, type, metadata)` for saved configuration. Normal programmatic/editor edits use `setProperty`; a user command wraps all its mutations in `graph.transact(label, fn)`. Do not add a history transaction for each incoming data value. Input defaults use the shared typed/automatic input widget and binding APIs rather than a second hand-built value store.

Read a bound value with `getInputOrProperty(inputName, propertyName)` (omit the second argument when names match). Its connected null/undefined remains authoritative; never write a received value back over saved fallback configuration. Do not use `value || fallback` where false/zero/empty string is valid. Disconnection restores the saved fallback. A same-object property mutation may need an explicit invalidation; `setProperty` returns early on strict identity equality and is not an immutable-object observer.

`onPropertyChanged(name, proposed, previous)` sees tentative assignment on interactive setter calls; normalize synchronously or return false to veto. Keep validation small and side effects out of the veto window in new code. The current public setter returns no acceptance result. Do not infer success from its return; read the accepted property or use a future private shared commit result inside editor internals. Do not manually dispatch the hook/event again after calling it.

Hydration is different: `configure` assigns fields incrementally, invokes property callbacks with no interactive previous value, restores ports/widgets, then calls `onConfigure(info)`. Veto is not enforced there. Make property callbacks tolerant of partial state; reconcile derived state after complete configuration. Never globally replace hydrate assignment with the interactive setter without compatibility fixtures. Non-property widgets can legitimately save `widgets_values`; do not globally declare properties authoritative over every widget. Preserve existing binding/fallback wire behavior.

### Execution, actions and output ownership

Choose the execution contract before choosing a mode:

| Kind | Good declaration/behavior | Legitimate variation |
|---|---|---|
| Deterministic transform | `def.execution.pure: true`; no effects, no hidden mutable-state reads; publish each requested result | Invalid input may yield undefined, a documented identity value, or a separately typed error result |
| Time/random/external-state reader | volatile only after scope tests; no deterministic claim | ALWAYS samples once per frame; ON_REQUEST samples per scope; retain saved modes |
| Stateful accumulator/mutator | explicit actions and runtime state; onExecute may publish without mutating | Some media processors evolve every tick; some state is explicitly persisted |
| Event transform/router | route in `onAction(action,param,options,slotIndex)`; forward options | Some source nodes originate actions from host subscriptions and own cleanup |
| Async/resource node | explicit initiation/reload, generation ownership, completion/error outputs if designed | A live stream publishes many values; a request publishes once; neither implies scheduler awaiting |
| Display | observe on scheduled path, prepare bounded representation, draw cached view | GPU previews may draw resources; shader nodes generate code in a compilation context |

Use constants for `ALWAYS`, `ON_EVENT`, `ON_TRIGGER`, `NEVER`, `BYPASS`, `ON_REQUEST`. Declare only modes/models whose behavior is understood; do not “fix” loaded modes in a constructor or `onConfigure`. Undeclared nodes remain supported. New declarations need legacy/default-model tests and loop/Sequence/fan-out traces. `pure: true` promises deterministic memoization across scopes; `pure: "volatile"` and undeclared ON_REQUEST nodes have scope-limited reuse (decision 0009). Mutable object readers are not deterministic merely because they have no writes.

Publish with `setOutputData`; use `triggerSlot(eventIndex,payload,null,options)` after the corresponding data output has been updated. `setDirtyCanvas` requests drawing and does not publish or invalidate execution by itself. Property touch, link stamping and drawing are separate concerns. Avoid forced upstream execution in drawing/connection previews, since it can trigger effects while editing. For object results, say whether ownership is shared, a reused buffer, a copy or immutable; changing copy semantics needs evidence. Test same-reference mutation across a wire.

Keep `onExecute(param, options)` distinct from `onAction(action,param,options,slotIndex)`. Data-only nodes may ignore arguments. Route action names separately from payload and preserve action options through nested calls. A synchronous callback returning a Promise does not make the graph await it. Do not silently add an `async` hook expecting synchronous consumers, readiness or serialization to wait.

### Lifecycle, errors, persistence and disposal

The currently available lifecycle is sufficient to express local ownership:

1. Constructor defines shape/defaults and initializes transient fields. It may have no graph/canvas.
2. `onAdded(graph)` receives an attached graph. Restored configuration may still follow; this is not a reliable “all data is loaded” signal.
3. Property hooks can run while hydrating; `onConfigure(info)` performs final reconciliation. Existing nodes that acquire resources here need an explicit compatible path before deferral.
4. Node readiness and graph `whenReady` handle declared initialization. A host may drive `runStep` manually. No constructor/configure callback can assume `start()` occurred.
5. `onStart` resumes/acquires only resources whose start policy calls for it. `onExecute` and `onAction` follow the selected model/mode; NEVER/BYPASS must not run user effects.
6. `onStop` runs on a transition from running, not every `stop()`. It may pause or release resources according to the node's documented contract. Runtime state can validly survive stop/start.
7. `onRemoved(graph)` must clean up independently and idempotently; graph may already be stopped. Removal disconnects first, invokes cleanup while `node.graph` still exists, then detaches. Pending callbacks require an epoch and captured owner check, not only `this.graph != null`.
8. Removal/clear/replace and history restoration must not leak callbacks. Promise cleanup can participate in existing tracked cleanup/`graph.whenIdle`; ordinary request completion is a different contract.

Store compiled functions, controllers, subscriptions, timers, object URLs, native handles, DOM and layout caches in transient fields, outside `properties`. `serialize` writes saved configuration; `onSerialize` may add only deliberate plain schema data. Never stringify a whole live node. `clone` and save/reopen should create fresh resources/state unless state persistence is explicitly part of the node's schema. Preserve missing-node unknown data and replacement metadata. Save source code/asset references, not executable closures or credentials copied into incidental logs.

On an expected node-local failure, publish the documented error/missing-result policy and a bounded diagnostic/status. Use existing `logDiagnostic`, `setExecutionStatus`/`reportProgress` where appropriate. Do not report the entire graph as failed just because a preview fails; preserve existing throw/stop behavior. Console output must be exact and intentional, not multiple debug statements per frame. `setExecutionStatus` is available but the synchronous execution wrapper can overwrite pending async status; fixing that requires a focused status fixture, not pretending the existing protocol already awaits I/O.

For every resource define: who starts it; cancellation/retry policy; last-success retention; source replacement; ordinary stop/start; removal/clear; clone/reopen; and late callback handling. Abort where supported and still reject stale completions. A failure must not cause an unchanged source to fetch on every frame. Retry/reload should be explicit or deliberately bounded.

Draw callbacks consume prepared bounded content. They do not execute user scripts, traverse arbitrary object graphs, fetch, publish graph actions, mutate serialized values or resize the node according to incoming data. Safe object inspection must avoid getters/custom `toString`/`toJSON`, bound depth/items/text, and catch reflection traps; it is not a sandbox. Fit-to-content is an explicit undoable layout action. Clipboard failures should be visible when the feature is present, and unsupported APIs must not break headless execution.

## Worked examples

These are **new-node reference sketches**, not replacements for saved builtins. All use supported registration without requiring inheritance. The [companion example module](../memories/research/node-authoring-2026-12-06/examples.mjs) contains these classes and a deterministic harness; it is investigation material, not installed node types. Adopt a real pack ID/version and provenance before shipping them.

### 1. Pure: gain with a saved fallback

```js
class Gain {
    static inputProperties = { gain: "gain" };
    static def = {
        title: "Gain",
        description: "Multiply a numeric value by a gain.",
        usage: "Wire value; set or wire gain (default 1). Missing or nonfinite data yields undefined.",
        execution: { pure: true },
    };
    constructor() {
        this.addInput("value", "number");
        this.addInput("gain", "number");
        this.addOutput("value", "number");
        this.addProperty("gain", 1, "number");
    }
    onExecute() {
        const value = this.getInputData(0);
        const gain = this.getInputOrProperty("gain");
        this.setOutputData(0, Number.isFinite(value) && Number.isFinite(gain)
            ? value * gain : undefined);
    }
}
LiteGraph.registerNodeType("authoring/gain", Gain);
```

Gain has no hidden state/effects. Wired undefined clears the result; it never becomes the saved gain. Acceptance: 3 × fallback 1; property 2 → 6; wire 0 → 0; wire undefined → undefined; disconnect → 6; JSON reopen retains property 2 and port order. Test in ancestors and legacy with a real consumer, not only direct `onExecute` calls.

### 2. Stateful: counter that increments on action

```js
class Counter {
    static def = {
        title: "Counter",
        description: "Count step actions; reset restores zero.",
        usage: "Runtime count survives stop/start; clone and reopen begin at zero.",
    };
    constructor() {
        this.mode = LiteGraph.ON_EVENT;
        this.addInput("step", LiteGraph.ACTION);
        this.addInput("reset", LiteGraph.ACTION);
        this.addOutput("count", "number");
        this.addOutput("changed", LiteGraph.EVENT);
        this._count = 0;
    }
    onExecute() { this.setOutputData(0, this._count); }
    onAction(action, _param, options) {
        if (action !== "step" && action !== "reset") return;
        this._count = action === "reset" ? 0 : this._count + 1;
        this.setOutputData(0, this._count);
        this.triggerSlot(1, this._count, null, options);
    }
}
LiteGraph.registerNodeType("authoring/counter", Counter);
```

This intentionally has no pure declaration. Two consumers observe the same count; a pull must not increment it. Reset is runtime state, not an undoable document edit. A different counter may persist an explicit saved initial count or state snapshot; that is a different documented schema. Acceptance: two step actions, reset, publish-before-event, BYPASS/NEVER, stop/start retention, independent instances, clone/reopen reset.

### 3. Event-driven: gate forwards a payload

```js
class Gate {
    static inputProperties = { enabled: "enabled" };
    static def = {
        title: "Gate",
        description: "Forward an action payload only while enabled.",
        usage: "Set or wire enabled; only boolean true passes. Payload and call options are forwarded unchanged.",
    };
    constructor() {
        this.mode = LiteGraph.ON_EVENT;
        this.addInput("send", LiteGraph.ACTION);
        this.addInput("enabled", "boolean");
        this.addOutput("sent", LiteGraph.EVENT);
        this.addProperty("enabled", true, "boolean");
    }
    onAction(action, param, options) {
        if (action === "send" && this.getInputOrProperty("enabled") === true)
            this.triggerSlot(0, param, null, options);
    }
}
LiteGraph.registerNodeType("authoring/gate", Gate);
```

The payload is not the enabled fallback and is not saved. There is no timer, async completion or data cache. Acceptance: payload false/0/null/undefined arrives unchanged when enabled; connected undefined disables despite saved true; same action options travel through a subgraph/Sequence; deferred legacy delivery remains deferred.

### 4. Async/resource-owning: explicit text request

The companion `TextRequest` class has `load` ACTION and `url` string inputs, `text` data and `loaded`/`failed` EVENT outputs, and a typed URL property. Its core pattern is:

```js
load(options) {
    this.cancel();
    const owner = this.graph;
    const epoch = this._epoch;
    const url = this.getInputOrProperty("url");
    if (!owner || typeof url !== "string" || !url) return;
    const controller = this._controller = new AbortController();
    this._pending = true;
    this._task = fetch(url, { signal: controller.signal })
        .then(response => {
            if (!response.ok) throw new Error("Request failed");
            return response.text();
        })
        .then(text => {
            if (epoch !== this._epoch || this.graph !== owner) return;
            this._text = text;
            this.setOutputData(0, text);
            this.triggerSlot(1, text, null, options);
        })
        .catch(error => {
            if (epoch !== this._epoch || this.graph !== owner) return;
            this.triggerSlot(2, "Text request failed", null, options);
        })
        .finally(() => {
            if (epoch === this._epoch) {
                this._pending = false;
                this._controller = null;
            }
        });
}
cancel() {
    this._epoch++;
    this._controller?.abort();
    this._controller = null;
    this._pending = false;
}
onStop() { this.cancel(); }
onRemoved() { this.cancel(); }
onConfigure() { this.cancel(); }
```

Initialization sets `_epoch=0`, `_controller=null`, `_pending=false`, `_text=undefined`. Only an explicit load action starts work; ordinary stepping republishes cached text. A new request retains last success until successful replacement; failure retains it and emits failed. Stop cancels and next load restarts. Configure cancels but does not fetch. Reopen/clone starts with no result or resources. Error details are deliberately bounded; a real node may expose a documented structured error without URLs/secrets.

This example does not solve general async graph execution or pending overlay reporting. The existing engine can mark its synchronous action/step done while `_pending` remains true. Accept completion via loaded/failed and explicit task observation in the harness; resolve the lifecycle plan's status requirement before claiming a coherent pending overlay. Retaining action options across asynchronous completion also needs a call-scope policy test before use with looping/latent control flows.

Acceptance: manually controlled fetch/decoder promises resolve in reverse order; stop/remove/configure rejects old publication even if abort is ignored; failure emits once; a repeated load explicitly retries; URL property and wire fallback remain separate; clone/JSON excludes controller/task/data. Real browser/network permissions and HTTP/abort behavior remain separate host checks.

### 5. Display: numeric readout

```js
class Readout {
    static def = {
        title: "Readout",
        description: "Display a finite numeric input.",
        usage: "Run to observe; missing or invalid values display an em dash. Drawing never pulls upstream.",
    };
    constructor() {
        this.addInput("value", "number");
        this._text = "—";
    }
    onExecute() {
        const value = this.getInputData(0);
        const text = Number.isFinite(value) ? String(value) : "—";
        if (text !== this._text) {
            this._text = text;
            this.setDirtyCanvas(true, false);
        }
    }
    onDrawForeground(ctx) { ctx.fillText(this._text, 8, 24); }
}
LiteGraph.registerNodeType("authoring/readout", Readout);
```

This display is deliberately numeric, so conversion cannot invoke arbitrary object code. A generic Watch must use the stronger bounded inspection contract. Readout's observed text is transient; it changes only on execution. No drawing context is needed for execution, and drawing needs no data access. Acceptance: zero, missing/nonfinite, same-value redraw avoidance, headless run, draw twice without executing upstream or modifying JSON. A font/fit property would add layout invalidation and an undoable explicit fit command.

## Tests contributors should add

For each real node, choose assertions tied to its promises rather than copying the implementation. Preserve a minimal saved workflow as a regression fixture when changing a contract.

| Layer | Minimum useful evidence |
|---|---|
| Definition and construction | discover by ID/alias; metadata correct; slots/property types/order; optional dependencies absent; no unexpected external work during introspection |
| Data/action contract | real connected graph; missing/null/undefined/falsy and invalid values; publication before event; exact payload/options; mutation/ownership and error retention |
| Model/mode | legacy/default plus declared supported models; fan-out/loop/Sequence; ON_REQUEST freshness; BYPASS/NEVER no effects; respect saved mode |
| Editing and history | setter/widget/Details/dialog parity where supported; normalization/veto/no-op; bound/unbound input defaults; one undo/redo with earlier baseline; no effect replay |
| Persistence | JSON serialize/configure and clone; legacy fixtures; property-order variation; widgets/bindings/optional slots; no transient resources/data unless specified |
| Ownership | deferred completion after replacement/remove/clear; ignored abort; stopped removal; idempotent cleanup; stop/start policy; asynchronous cleanup settling |
| Actual editor/host | discover → create → wire/rewire → edit → run/stop → undo/redo → save/reopen. Separate browser, GPU/media/device, native-platform and embedded-host evidence |

Do not create a large synthetic test that only asserts every method exists. Cumulative catalog construction remains useful, but a node gets behavioral coverage only for the paths asserted. Existing fixtures and the full gate are the baseline; add focused cases for material behavior changes. For runtime work run `npm run check`; do not refresh tracked milestone bundles. Commit and clean local CI come later only when requested under the repository workflow.

## Roadmap mapping and sequence

| Priority | Existing track / scope | Concrete next deliverable and exit criterion |
|---|---|---|
| P0 | Node base unification, lifecycle stage A | Characterize all edit paths and hydration. Resolve NAI-1/10 compatibility, converge shared edits, exact traces and one-step undo; do not spread a new setter contract first. |
| P1 | Node base unification, lifecycle B | File generations/cancellation and real dropped-format tests; decide retention/source identity separately; stopped/removal/reopen acceptance. |
| P1 | Node base unification, lifecycle C | Safe Watch mode rendering and display disposal; preserve replacement/schema; explicit fit/copy interactions verified in browser. |
| P1 | Node base unification, lifecycle D/E | Console routing and timer ownership, Script permission/source lifecycle; maintainer chooses output compatibility; runner security unchanged. |
| P2 | Node base plan step 4, 0.18.1 metadata, Events | Finish all 25 Basics types and shared binding contracts before Events. Each category gets a named slice, source matrix update and real saved workflows; no new wave number. |
| P3 | Flows/call scopes FLW-01–04 follow-ups | Math/string/logic then objects/event flow; audit determinism and mutable object stamps instead of blanket pure declarations. |
| P3 | Existing host and browser/Node parity tracks | UI/DOM, network/Node resources and subgraph/function effects. Host-specific adapters and onReady behavior measured independently. |
| P4 | Existing runtime catalog follow-ups | GPU/shader/geometry, audio/MIDI/device and source-only families with actual capabilities; do not promote source-only MySQL/three.js without dependency/platform review. |
| Parallel existing milestone | Additive headless entry for 0.19 | Continue package/core compatibility and manual host scheduling without recasting browser/media nodes as headless. |

## Decisions to make before implementation changes behavior

- Which observers require legacy event timing? Can truthful payload fixes land independently of moving notifications?
- File: retain last success, or clear on replace; what stable asset/source-kind schema is safe for old documents and old readers?
- Console: retain old argument/level shape by default for loaded graphs, and how should a new profile be saved?
- Script: after enforcing permission, clear or retain last successful output on error/disable? Preserve DATA across stop/start and source replacement unless a reset is explicitly added.
- Watch: retain public legacy formatter as compatibility API while builtin displays use bounded inspection? How will custom display setup/disposal be additive?
- Async status: how will pending work coexist with synchronous done reporting without adding awaitable hooks? How do async completion events enter call scopes?

## History

- 2026-12-06: proposed from source inventory, deterministic probes, fixture review and existing visual-programming research. Runtime implementation and commits deferred as requested.
