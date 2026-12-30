# Shared node edits and Basics lifecycle proposal

> **Date** 2026-12-06 · **Kind** plan · **Status** proposed · **Base** `LG/dev_node_base` @ `921b9047` plus the uncommitted node base contract pass

Finish the shared edit and update contracts, then use File, Watch, Console and Script as reference implementations before reviewing other built-in categories. This proposal extends the [node base plan](2026-12-06-node-base.md) and addresses [audit findings NB-10–NB-12](../audits/2026-12-06-node-base.md). It proposes behavior; it does not claim that these changes are implemented.

## Context and evidence

| Owning source | Current behavior and implication |
|---|---|
| `src/lgraphnode.js:210`, `configure` | Restores fields incrementally, calls property callbacks during restoration, then restores widgets and calls `onConfigure`. Callbacks cannot assume a complete node. |
| `src/lgraphnode.js:534`, `setProperty` | Assigns the proposal, runs vetoable hooks and emits `node-property-changed`, then touches execution state and synchronizes a widget. An event listener can observe an incompletely synchronized edit. |
| `src/lgraphcanvas.js:6820`, `applyWidgetValue` | Handles coercion, widget callbacks, property writes and history. Its emitted `value` can differ from a property's accepted normalized value; a rejected property edit still travels through widget bookkeeping. |
| `src/lgraphcanvas.js:9311`, property dialog | Duplicates property assignment and hook/event dispatch instead of using the shared setter, omitting some shared bookkeeping. |
| `src/lgraph.js:567`, `stop`; `src/lgraph.js:1264`, `remove` | Stop dispatches cleanup only when transitioning from running. Removal disconnects first, invokes cleanup and then clears `node.graph`. Async cleanup is already tracked; no second lifecycle framework is needed. |
| `src/nodes/base.js:185`, File | Starts work inside property callbacks; concurrent fetches have no cancellation or stale-result guard. Decode reads the current format rather than the request's format. File drops bypass `setProperty`; Blob drops return binary text. |
| `src/nodes/base.js:726`, Watch; `src/nodes/watch.js:102`, tree rendering | Value/text formatting can recurse without bounds. Text/tree displays copy methods onto node instances and retain display state. Tree traversal reads properties directly and can invoke getters. |
| `src/nodes/base.js:1161`, Console | Uses action names as execution arguments and logs the action name in the payload position; fallback execution writes both info and debug. |
| `src/nodes/base.js:1241`, Script | Compilation and execution do not share one permission/source check. Disabled edits can leave an older function cached; execution does not recheck permission, and failures can leave a stale output. |

Source line numbers refer to the current working tree. This is a targeted source review, not evidence that every host behavior has been reproduced.

## Scope

- In: shared property commits, widget/dialog/Details parity, hydration rules, runtime invalidation, resource cleanup, safe inspection, action payloads, script permission checks, focused compatibility fixtures and author documentation.
- Include adjacent browser actions in Basics (Alert and Download) when applying timer ownership and cancellation conventions. Do not silently leave them as contradictory examples.
- Out: other built-in categories, new execution models, new event buses, general asynchronous graph execution, script sandboxing, new dependencies, serialization-version changes and tracked milestone bundles.
- Preserve the earlier uncommitted work. Leave this work uncommitted unless a commit is requested.

## 1. Common authoring model

Keep these concerns distinct in code and documentation:

| Concern | Owner and rule |
|---|---|
| Saved configuration | Typed `addProperty` declarations with descriptions/defaults; normal edits use `setProperty`. Widgets and Details are editors for that same saved configuration. |
| Effective input | Read with `getInputOrProperty`; a connected null/undefined is authoritative. Never persist an incoming value over the user's fallback. |
| Derived state | Parsed data, compiled code and display layout live outside `properties`. Invalidate only the affected cache when its dependencies change. |
| Runtime resources | Requests, readers, timers and subscriptions belong to a node or display instance. Dispose idempotently; keep tokens/controllers and handles out of serialization. |
| Publication | `setOutputData` updates outputs; `ExecutionEngine` invalidation refreshes pulled consumers; `setDirtyCanvas` requests a redraw. These operations serve different purposes. |
| Observation | Existing typed events report accepted changes. Existing hooks validate/customize synchronous behavior. A node action is a graph input; it is not an editor notification. |
| User editing | One completed gesture uses the existing history/transaction boundary. Programmatic setters remain usable without creating implicit undo entries. Runtime completions never create document edits. |

Use named classes, focused methods, `const`/`let`, strict comparisons, explicit property types and documented callback arguments. Avoid copying prototype methods onto live instances, duplicated hook dispatch and ad hoc direct property writes. Extract a shared helper only when at least two real callers need the same semantics; prefer node-local helpers for file loading or script compilation.

### Property commit contract

Recommended completed-edit sequence:

1. Parse/coerce editor text using the existing value type at the UI boundary. Programmatic `setProperty` does not silently start coercing every existing property.
2. Tentatively assign the value and run the existing synchronous `onPropertyChanged(name, value, previous)` hook chain. Normalization may replace `properties[name]`; false vetoes.
3. Settle the accepted value or restore the previous one. Synchronize its bound editor/local fallback and outputs without overwriting an active wire's effective value. A normalization back to the previous value is a no-op.
4. Touch execution freshness for an accepted change, then emit one `node-property-changed` event carrying the final value. Widget edits also emit their existing `widget-changed` event once, with the final widget value; they do not duplicate the property event.
5. Record the accepted user edit once and request the necessary redraw. Rejected/no-op edits create no history entry and no changed event. Existing widget pre-change hooks remain pre-change hooks; tests must distinguish them from accepted-change notifications.

Converge the property dialog on the setter and make widget/Details paths consume the same accepted result. If callers need acceptance information, use a small private result-returning implementation shared with the existing public setter; retain the public setter's return contract. Do not add a competing public setter just for these four nodes.

`onPropertyChanged` should validate, normalize and invalidate synchronously. It should not fetch, emit graph actions or evaluate user code while an edit is still vetoable. A throwing pre-commit hook restores the saved value/editor and propagates through the existing exception policy. This cannot undo arbitrary external side effects from third-party hooks. A post-commit observer error does not roll back an already accepted edit. Hook error ordering and re-entrant edits need explicit regression traces before refactoring.

**Compatibility decision required during implementation:** emitting the existing property event after widget/output synchronization changes what observers can see. Recommended: preserve hook-before-event ordering and event names/payloads, and strengthen the accepted-event invariant after tracing all current entry points. If supported host fixtures rely on earlier observation timing, retain that compatibility path and write a decision under the [compatibility charter](../../docs/compatibility.md), rather than quietly moving their events.

### Loading and runtime updates

- Loading is hydration, not a series of user edits. Preserve the existing callback availability and finish reconciliation in `onConfigure`; do not emit user-edit history or replay action inputs while loading.
- Node callbacks invoked during hydration only validate/invalidate. For File, coalesce invalidation into a node-local deferred reconciliation that reads the final accepted properties and effective wire value; property callbacks never start I/O directly. `onConfigure` establishes the completed configuration, and `onExecute` uses the same reconciliation path. An ordinary accepted URL edit may still load while the editor is stopped, preserving that authoring use case. Rejected edits and different property restoration orders must not launch work for an intermediate URL/format pair.
- Initially keep the shared loader's callback signature and behavior. Do not add an `isConfiguring` public flag or turn every restore into `setProperty` calls without a separate compatibility case.
- Async success/failure publishes only if the task still owns the current generation. It invalidates downstream data through the existing output-stamping path, reports through existing execution status/diagnostics and redraws. No graph change/history notification is emitted.
- Do not globally deduplicate equal output values: the same mutable object can change between executions. Do not execute a graph from a drawing callback or from an observer notification.
- `ready` remains constructor/dependency initialization, not the current URL request or every script edit. `whenIdle` retains its existing cleanup meaning; it must not wait for arbitrary network work that can hang.

## 2. File lifecycle

Implement one node-local request path for URL and dropped-file sources, with explicit internal idle/loading/ready/error state. Reuse existing execution-state reporting; do not introduce a parallel public status system.

- Capture the effective source and format at request start. Key URL work by the original URL plus format; proxy rewriting changes the transport URL only. Track a monotonic generation, an AbortController for fetch and a reader/cancellation handle where required.
- Deduplicate unchanged effective inputs. Starting a newer source/format invalidates and aborts older work. Check generation again after response decoding: abort alone cannot prevent an already-resolved Promise from completing.
- Recommended output: clear the previous result to null when a new nonempty load begins; publish the decoded value immediately on success. A wired null/undefined remains that exact value, cancels work and never falls back to the saved URL. An empty local URL clears to null. Errors publish null and one diagnostic for the attempt; normal aborts are not errors.
- Treat the synchronous execution turn and the asynchronous I/O lifetime separately when reporting status: a step completing must not mark a pending fetch done. Start I/O effects at the deferred reconciliation boundary and trace status through completion/cancellation; do not make `onExecute` return a Promise that the engine does not await.
- Report HTTP status and decoding failure usefully. Do not log full response bodies. Automatic execution does not repeatedly retry a failed unchanged URL. Offer an optional appended `reload` action for intentional retries; it is an additive API proposal, not a required new default port.
- A dropped Blob is returned as a Blob. Text, JSON and ArrayBuffer decoding use their real APIs and the captured format. Invalid JSON and read errors enter the same error path as fetch failures.
- A file drop is one user transaction: store the display filename through the property path, attach the transient source and reconcile once. A filename is not a replayable URL. Recommend an additive saved `source_kind` property (`url` or `dropped`), defaulting to `url` when absent from old documents. Reopened dropped sources publish null and request another drop; they must not accidentally fetch the saved filename as a relative URL. Dropped bytes/handles remain transient. An explicit local URL edit selects URL mode; a connected URL overrides the local source without overwriting it, and disconnect restores the local source. Type changes re-decode a still-available dropped File. This adds property metadata without changing existing IDs, slot order or the document version; confirm the name/compatibility before implementation.
- Stop cancels work started by the running graph; the next start/manual execution can restart the same source. Removal, clear and replacement always invalidate ownership and cancel. Removing an already-stopped graph must still work because `stop()` alone does not dispatch cleanup in that case.
- Preserve successful data across an ordinary stop/start unless a newer source or error invalidated it. Runtime controller/reader state is never serialized or shared by clones. Cleanup returns a settled/caught Promise only where required by existing graph cleanup tracking.

**Behavior choices:** clearing old data on replacement and immediate completion publication improve correctness but change when consumers see data. Add reference traces under legacy/ancestors/step/strict and decide compatibility before merging. Do not mark the file node pure as part of this cleanup.

## 3. Watch displays

Keep `basic/watch` as one node with value/auto/text/tree displays and retain both legacy type replacements.

- The node owns the raw observed value. A display owns formatted text, layout and interaction state. Switching displays disposes old display resources/state and activates the new display without replacing callbacks on the node instance.
- Keep the existing display registry extension point and optional tree registration in `watch.js`. Delegate resize and property invalidation through stable node callbacks; introduce optional display callbacks only additively, with documented arguments and no requirements on existing custom displays.
- Create a bounded inspection layer for all displays: cycle/depth/item/character limits, own data descriptors and explicit accessor markers. Handle null/undefined, BigInt, functions, symbols, typed arrays, null-prototype objects and thrown reflection operations. Do not call getters, `toJSON` or custom `toString` merely to render. Proxies may run reflection traps; catch failures and bound traversal, without claiming inspection is a sandbox.
- Reuse the same safe traversal for tree expansion; tree mode must not retain its current direct `data[key]` reads. Preserve value/text presentation where safe, including existing numeric precision, but mark cycles/truncation consistently.
- Invalidate layout on formatted content, available width/height, font, clipping and display changes. Compare dimensions by value; do not retain aliases to a mutable `size` array as a previous-size snapshot. Use the existing `onResize`/`setSize` path rather than relying on an unverified resize-end callback.
- Drawing consumes prepared inspection content and may rebuild a dirty text-measurement/layout cache using its canvas context; it performs no raw-value traversal, data pull, compilation, file work or document mutation. Connection changes observe available data without forcibly running upstream side effects. Detect mutations of the same input reference on the next scheduled observation.
- Replace Toggle full/Full Width/Full Height with explicit fit actions implemented through `setSize` in one graph transaction. Preserve legacy property names (`font_family`, `font_size`, `clip`, `clip_area`, `display`) and separate text/tree clipping rules.
- Replace TODO Copy with a working, capability-aware Copy displayed text action. Copy the bounded displayed representation, handle clipboard rejection visibly, and avoid arbitrary value serialization. Keep unsupported browser APIs out of headless execution.

**Compatibility cost:** inspection becomes safer but may show markers where legacy formatting called user code. Preserve `Watch.toString` if host fixtures use it; add an internal formatter and migrate built-in displays before considering deprecation. Do not rename the registry or reinterpret saved display properties.

## 4. Console and browser actions

- Preserve `onAction(action, param, options, slotIndex)` and `onExecute(param, options)` as distinct contracts. Both use a small logger method; action names select levels and never masquerade as payloads.
- Recommended Console behavior: resolve msg from its input/property and write it once at the requested level. Action payload is separate; expose `include_payload` as an opt-in property if a use case needs a second console argument. Ordinary execution uses log once; unknown actions are ignored with a bounded diagnostic.
- Preserve default slot order and optional log/warn/error names. Use ACTION on action inputs even though EVENT has the same numeric representation. Preserve saved modes; do not add a pure declaration or force loaded nodes into a new mode.
- Before changing legacy console output, capture existing golden traces and caller expectations. Recommended for new nodes: the clean single-message behavior. If preserving older output matters, use an explicit serialized behavior choice and an old-document default on load, rather than a process-global setting that silently changes documents.
- Reuse the timer ownership rules for Alert and Download: capture the intended message/data when the action is accepted, cancel pending callbacks on removal/clear, and document whether ordinary stop cancels or preserves a pending user action. Keep false/zero/empty-string payloads valid. Release created object URLs and avoid downloading after node removal.
- Logging, clipboard work and downloads do not change document history. Only changing saved options or invoking a layout edit does.

## 5. Script lifecycle

Treat Script as trusted synchronous code behind the existing `LiteGraph.allow_scripts` gate; keep the A/B/optional C, DATA and node arguments and current source limit.

- One compiler path handles initialization, completed configuration, source edits and explicit `compileCode` calls. Source changes invalidate the old function even when scripts are disabled. Editing invalid text may remain saved for correction, but must not execute a previously compiled source.
- Check permission before compilation **and before every execution**. Direct `compileCode` calls must not bypass the gate. Permission changes currently have no per-node event: execution checks the live flag and the source/version cache rather than installing polling or another event bus.
- Compile lazily at the next permitted execution so a new Script works with its default source and enabling scripts does not require another edit. Property/restore callbacks never evaluate user code. Catch non-string source, length violations and syntax failures with useful bounded diagnostics.
- Recommended result policy: disabled, invalid or failed execution publishes undefined and an appropriate status, instead of keeping a stale prior success. Preserve the existing caught-error behavior; reporting a node error must not silently introduce a new whole-graph stop policy. Log once per source/permission/error transition rather than every frame. Re-enabling compiles the current source, not a cached older program.
- DATA is mutable instance-local runtime state: retained across ordinary stop/start, fresh for clones/reopen. Do not serialize compiled functions or DATA. Replacing source preserves DATA unless a separately documented reset action is introduced.
- Keep existing forbidden-token filtering during this pass; it is not a sandbox. Removing it broadens accepted programs and needs a separate compatibility/security decision. Runner restrictions and permission defaults stay intact.
- Preserve saved outputs, including historical optional C output data if present, without treating that old output as the actual C input. Fixtures must cover loading that shape and adding the new optional C input without moving A, B or out.

## Steps and acceptance checks

| Stage | Deliverable | Acceptance check |
|---|---|---|
| A | Characterize and converge shared edits | Trace setter, widget, Details and property dialog: accepted value, normalization, false veto, normalized no-op, throw, re-entry, hook/event order, widget sync, downstream freshness and exactly one undo. Test hydration in both property orders and conflicting legacy widget values. |
| B | File reconciliation and disposal | Deferred fetch/decoder tests resolve in reverse order; clear URL while pending; switch format/proxy; input overrides property including null/undefined; failed unchanged source does not loop; reload is explicit; stop/restart/remove/clear/replace prevent late publication; real Blob, ArrayBuffer and invalid-JSON drop tests; pending I/O is not reported done at step completion; clone/reopen contain no handles/bytes. |
| C | Watch display ownership and safe rendering | Each display handles cycles, deep/large data, accessors and failing reflection; same-reference mutation refreshes; repeated display switches do not retain handlers; font/size edits invalidate layout; fit is undoable; copy failure is visible; drawing does not execute upstream nodes or change graph serialization. |
| D | Console/action semantics | Spy on exact level, argument count and values for action and execution paths; connected null/undefined and falsy values; payload opt-in; old document compatibility; stop/remove behavior for Alert/Download timers and object URLs. |
| E | Script permission/source lifecycle | Disabled compile/execute; default source on first run; edit while disabled; re-enable; syntax/size/type errors; runtime throw; stale output removal; optional C legacy fixture; DATA isolation and stop/reopen behavior. Preserve runner denial checks. |
| F | Reference docs and release gate | Update guide, callback/API declarations if changed, CHANGES, roadmap, map and one execution record. `npm run check`: lint, 12 builds, strict consumers, unit/integration, package/classic, browser and execution parity. Browser fixture covers edit/run/stop/restart/save/reopen and Watch switches. |

Use deterministic deferred promises for async ordering and exact event traces for edits; avoid wall-clock sleeps as proof of correctness. Use real browser File/Blob/clipboard capability behavior where it cannot be established headlessly. Do not hide integration timeouts by increasing limits or skipping tests. Before a later merge, commit only when requested, then run clean-commit local CI under the repository workflow.

## Risks and open questions

| Choice | Recommendation | Alternative / reason to revisit |
|---|---|---|
| Event timing | Notify after accepted property/widget/output state is coherent; preserve hook-before-event order | Preserve a supported observer timing through an explicit compatibility path if fixtures require it |
| File output while replacing source | Clear to null, publish current generation on completion | Keep old data behind an explicit documented stale-data policy if existing consumers need it |
| Dropped source persistence | Add saved source kind; keep bytes transient and require a new drop after reopen | Treat all old unmarked files as URL sources; do not infer source kind from filename syntax |
| Console output shape | Single message; payload opt-in for new nodes | Serialize a legacy output mode for old documents if golden/host traces depend on current extra arguments |
| Script error/disabled output | Publish undefined; never run stale source | Keep last success only as an explicit documented policy, not accidentally |
| New public facilities | Reuse existing events, execution state, cleanup and transactions | Propose an additional API only after proving reuse cannot express a required contract |

These are proposed defaults, not accepted compatibility changes. Resolve consequential choices using the owning fixtures and the compatibility charter before implementation changes their observable behavior. Keep the four nodes as examples of the shared contract; do not grow four independent update systems.

## History

- 2026-12-06: proposed after source review of the remaining node base work and the shared widget/dialog/property paths. Runtime files were not changed for this proposal.
