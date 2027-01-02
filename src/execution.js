import { LiteGraph } from "./litegraph.js";
// the legacy flags (LEGACY_EXECUTION_FLAGS) are defined with their accessors in litegraph.js

/**
 * Execution models and the execution engine (Wave 6, plan agents/plans/2026-11-22-events-execution.md).
 *
 * A model is a named set of rules, chosen per document in the root graph's `config.execution`:
 * - `ancestors` (default for new graphs): events are delivered immediately; before an action, a
 *   trigger or an ALWAYS node's turn in the step, the target's ON_REQUEST data ancestors are pulled:
 *   a deterministic pure node again only when its inputs, its properties or the graph changed; any
 *   other ON_REQUEST node (declared `pure: "volatile"`, or undeclared) once per call scope. With
 *   values at once (`valuesAtOnce`), an event also refreshes the deterministic ALWAYS nodes it reads;
 * - `step`: deferred delivery (today's core default);
 * - `strict`: deferred delivery, each node executes at most once per frame;
 * - `event`: immediate delivery, no refresh;
 * - `legacy`: documents saved without the field; the process-wide flags decide, exactly as before.
 *
 * The core methods (`triggerSlot`, `actionDo`, `doExecute`, `getInputData(force)`, `runStep`,
 * the subgraph boundaries) keep today's code for `legacy` and delegate to this engine otherwise.
 *
 * Call scopes (flows step 4, plan agents/plans/2026-11-25-call-scopes.md): a root scope opens per
 * step (`frame_N`) and per outer entry (`call_N`); a child scope opens per Sequence output
 * (`<id>.sK`, nodes declaring `branches`), per loop iteration (`<id>.iK`, `iterate`) and per
 * `graph/function` call (`<id>.fK`). Every opening is a new object, so two openings never share a
 * memo; the string id (`call_3/7.s1/5.i2`) is the `action_call` outside `legacy`.
 */

/** reasons carried by `event-dropped {node, path, reason, setting?}` */
export const EVENT_DROP_REASONS = Object.freeze([
    "reentry", "refreshing", "no-handler", "mode", "stopped-queue", "max-passes", "max-depth", "cycle", "once-per-frame",
    "no-event", "unbound", "paused",
]);

const NO_ORIGINS = Object.freeze([]);

const RULE_DEFAULTS = Object.freeze({
    delivery: "deferred",
    refresh: "none",
    frame_pull: false,
    once_per_frame: false,
    default_mode: 0, // LiteGraph.ALWAYS
    exec_slots: false, // create onTrigger / onExecuted when an event link is dropped on a node
});

/** one pull through the ON_REQUEST ancestors of a node */
class PullWalk {
    /** node -> true on the current path (meeting it again is a cycle), false once it is known to be current */
    nodes = new Map();
    /** how many are known to be current, and the edits and graph version that holds for */
    settled = 0;
    edits = 0;
    version = 0;

    /** @returns {boolean|undefined} true: on the path; false: current; undefined: not visited, or changed since */
    stateOf(node, edits) {
        if (this.settled && (this.edits !== edits || this.version !== node.graph?._version)) this.forget();
        return this.nodes.get(node);
    }

    forget() {
        for (const [node, active] of this.nodes) if (!active) this.nodes.delete(node);
        this.settled = 0;
    }

    /** the node is current as of now */
    settle(node, edits) {
        const version = node.graph?._version;
        if (this.settled && (this.edits !== edits || this.version !== version)) this.forget();
        this.edits = edits;
        this.version = version;
        this.settled++;
        this.nodes.set(node, false);
    }
}

export class ExecutionEngine {
    static models = new Map();
    static LEGACY = Object.freeze({ name: "legacy", legacy: true, title: "Legacy (global flags)", description: "Documents saved without a model: the global flags (use_deferred_actions, refreshAncestorsOn*, ...) decide, as before Wave 6." });

    /** a global data version, stamped on links by setOutputData */
    static _version = 0;
    /** the current call scope `{id, parent}` (a new object per opening), or null outside any run */
    static _scope = null;
    static _callCount = 0;
    static _childCount = 0;
    static _callIds = 0;
    /** nesting of actions and executions in non-legacy models (MaxEventDepth) */
    static _depth = 0;
    /** counts property edits: a pull looks again at the nodes it settled before one */
    static _edits = 0;
    /** counts what can change the data of a row of bypassed nodes other than its sources: changes of their modes and properties, events passed on */
    static _wiring = 0;
    /** skipUnchanged: which time it was switched on (0: off), and what the marks of settled nodes are good for */
    static _regime = 0;
    static _epoch = 0;
    static _epochs = 0;
    /** nesting of pulls (triggers fired while pulling are dropped as "refreshing") */
    static _pulling = 0;
    /** true while an event's data is pulled: deterministic ALWAYS nodes are then refreshed too */
    static _forEvent = false;

    /**
     * Registers an execution model.
     * @param {string} name
     * @param {{delivery?: "deferred"|"immediate", refresh?: "none"|"ancestors", frame_pull?: boolean, once_per_frame?: boolean, default_mode?: number, title?: string, description?: string}} rules
     */
    static registerModel(name, rules = {}) {
        if (typeof name !== "string" || !name) throw new TypeError("execution model: a name is required");
        if (name === "legacy") throw new Error("execution model: \"legacy\" is built in and cannot be replaced");
        const model = Object.freeze({ ...RULE_DEFAULTS, ...rules, name, legacy: false });
        if (!["deferred", "immediate"].includes(model.delivery)) throw new Error(`execution model ${name}: delivery must be "deferred" or "immediate"`);
        if (!["none", "ancestors"].includes(model.refresh)) throw new Error(`execution model ${name}: refresh must be "none" or "ancestors"`);
        this.models.set(name, model);
        return model;
    }

    static getModel(name) {
        if (name === "legacy") return this.LEGACY;
        return this.models.get(name) ?? null;
    }

    static listModels() {
        return ["legacy", ...this.models.keys()].map((name) => this.getModel(name));
    }

    /** The model a new graph gets: `LiteGraph.default_execution_model`, or `legacy` once a legacy flag was assigned. */
    static resolveDefaultModel() {
        const lg = LiteGraph;
        if (lg._default_execution_model_set) return lg._default_execution_model;
        if (lg._legacy_flags_assigned?.size) return "legacy";
        return lg._default_execution_model ?? "ancestors";
    }

    /** the name of the model a graph runs under (resolved from its root) */
    static modelNameFor(graph) {
        const root = graph?.rootGraph ?? graph;
        if (!root) return this.resolveDefaultModel();
        const name = root.config?.execution;
        if (typeof name === "string" && name) return this.getModel(name) ? name : "legacy";
        if (root._execution_from_document) return "legacy";
        return this.resolveDefaultModel();
    }

    /** the rules a graph runs under */
    static rulesFor(graph) {
        // asked for on every node turn: a document that names a registered model needs one lookup
        const named = this.models.get((graph?.rootGraph ?? graph)?.config?.execution);
        return named ?? this.getModel(this.modelNameFor(graph)) ?? this.LEGACY;
    }

    /**
     * Whether ALWAYS nodes show a new value within the step that changes it (decision 0018), instead
     * of from their next turn on. The setting LiteGraph.Execution.AlwaysValues decides when it is not
     * "document"; else the root graph's `config.always_values`. A document saved without the field
     * keeps the next step; a new one shows values at once. Never under `legacy`.
     */
    static valuesAtOnce(graph) {
        const root = graph?.rootGraph ?? graph;
        if (!root || this.rulesFor(root).legacy) return false;
        const setting = this.setting("LiteGraph.Execution.AlwaysValues", "document");
        if (setting !== "document") return setting === "at-once";
        return root.config?.always_values ? root.config.always_values === "at-once" : !root._execution_from_document;
    }

    // ---- settings ------------------------------------------------------------------------------

    static setting(id, fallback) {
        try {
            const value = LiteGraph.settings?.get(id);
            return value === undefined ? fallback : value;
        } catch {
            return fallback;
        }
    }

    /**
     * Whether dropping an event link on a node creates its exec slots (`onTrigger`, `onExecuted`):
     * the setting LiteGraph.Node.ExecSlots when "on" or "off"; else an assigned
     * `LiteGraph.do_add_triggers_slots`; else the model's `exec_slots` rule (on under `ancestors`).
     */
    static execSlotsFor(graph) {
        const setting = this.setting("LiteGraph.Node.ExecSlots", "auto");
        if (setting === "on") return true;
        if (setting === "off") return false;
        if (LiteGraph._do_add_triggers_slots !== undefined) return LiteGraph._do_add_triggers_slots;
        return !!this.rulesFor(graph).exec_slots;
    }

    static get maxEventDepth() { return Number(this.setting("LiteGraph.Execution.MaxEventDepth", 256)) || 256; }
    static get maxEventPasses() { return Number(this.setting("LiteGraph.Execution.MaxEventPasses", 64)) || 64; }

    // ---- reporting -------------------------------------------------------------------------------

    /**
     * Reports a refused event or execution: `event-dropped {node, path, reason, setting?, message}` on
     * the root graph (only when someone listens), plus one `log_warn` per node and reason.
     */
    static drop(node, reason, extra = {}) {
        const graph = node?.graph;
        const root = graph?.rootGraph ?? graph;
        const message = extra.message ?? `${node?.type ?? "node"} ${node?.id ?? ""}: event dropped (${reason})${extra.setting ? `; setting ${extra.setting}` : ""}`;
        if (node && reason !== "mode") { // a muted (NEVER) target is intentional: event only, no warning
            node._dropped_reported ??= new Set();
            if (!node._dropped_reported.has(reason)) {
                node._dropped_reported.add(reason);
                LiteGraph.log_warn?.("execution", message);
            }
        }
        if (root?._events?.has("event-dropped")) {
            root._emit("event-dropped", { node: node ?? null, path: node?.getPath?.() ?? null, reason, ...extra, message });
        }
        return false;
    }

    // ---- data versions and memo -----------------------------------------------------------------

    /** stamps the links of an output with a new data version (called by setOutputData) */
    static stamp(links, graph) {
        if (!links?.length || !graph) return;
        const version = ++this._version;
        for (const id of links) {
            const link = graph.links[id];
            if (!link) continue;
            link._data_version = version;
            if (this._regime) this._newValue(link, graph, version);
        }
    }

    // ---- skipping what did not change --------------------------------------------------------------

    /**
     * On: a pull does not visit On Request nodes that nothing before them changed (setting
     * LiteGraph.Execution.SkipUnchanged, off). An output that gets another value, setProperty and
     * changeMode mark what depends on them; a number, text or boolean set again is no change for a
     * deterministic node. Code that writes `node.properties` or `node.mode` directly calls `touch(node)`.
     */
    static get skipUnchanged() { return this._regime > 0; }
    static set skipUnchanged(on) {
        if (!!on === this.skipUnchanged) return;
        this._epoch = this._regime = on ? ++this._epochs : 0;
    }

    /** forgets which nodes are settled: after changes of modes or of what runs the graph */
    static _unsettle() { if (this._regime) this._epoch = ++this._epochs; }

    /** whether setting `data` on a link that holds `held` is a change; an object may have changed inside */
    static isNewValue(held, data) {
        return !Object.is(held, data) || (data !== null && (typeof data === "object" || typeof data === "function"));
    }

    /** a link has another value: what depends on it has to be looked at again */
    static _newValue(link, graph, version) {
        link._value_version = version;
        const target = graph.getNodeById(link.target_id);
        if (target?._settled_in) this._spread(target);
    }

    /**
     * Takes the mark from a node and from all that depends on it. A node without one has none
     * behind it: a node is settled only when the On Request nodes it reads are.
     */
    static _spread(first) {
        first._settled_in = 0;
        const { graph } = first, open = [first];
        if (!graph) return;
        while (open.length) {
            for (const output of open.pop().outputs ?? []) {
                for (const id of output.links ?? []) {
                    const link = graph.links[id], target = link && graph.getNodeById(link.target_id);
                    if (!target?._settled_in) continue;
                    target._settled_in = 0;
                    open.push(target);
                }
            }
        }
    }

    /** true while nothing before a node has changed since a pull settled it */
    static _isSettled(node) {
        return node._settled_in === this._epoch && node._settled_version === node.graph?._version && node.mode === LiteGraph.ON_REQUEST;
    }

    /**
     * Marks a node whose value stands until something before it changes. An event also runs the
     * calculations in ALWAYS mode before it (`refreshedByEvents`): they get the mark too, so that a
     * change spreads through them. It does not skip their turns.
     */
    static _markSettled(node) {
        const { graph } = node;
        if (node.mode !== LiteGraph.ON_REQUEST || !graph || graph._compiled || node._exec_memo?.values === undefined) return;
        const marked = new Set([node]);
        for (const reader of marked) { // grows while it runs
            for (const input of reader.inputs ?? []) {
                const link = input.link == null || this.isEventType(input.type) ? null : graph.links[input.link];
                if (!link) continue;
                if (link._value_version > reader._exec_memo.stamp) return; // changed while or after the node ran
                const origin = graph.getNodeById(link.origin_id);
                if (!origin || this._isSettled(origin)) continue;
                if (this.refreshedByEvents(origin)) {
                    if (origin._settled_in === this._epoch && origin._settled_version === graph._version) continue;
                    if (!this.isFresh(origin)) return;
                    marked.add(origin);
                } else if (this._runsInPull(origin)) return;
            }
        }
        for (const one of marked) {
            one._settled_in = this._epoch;
            one._settled_version = graph._version;
        }
    }

    /** the newest data version on a node's data inputs; `values`: of the last other value, not of the same one set again */
    static inputStamp(node, values = false) {
        let stamp = 0;
        const graph = node.graph;
        for (const input of node.inputs ?? []) {
            if (input.link == null || input.type === LiteGraph.ACTION || input.type === LiteGraph.EVENT) continue;
            const link = graph.links[input.link];
            const version = (values ? link?._value_version : link?._data_version) ?? 0;
            if (version > stamp) stamp = version;
        }
        return stamp;
    }

    // ---- call scopes -----------------------------------------------------------------------------

    /** the current scope id (`call_3/7.s1`), or null outside any run */
    static get scopeId() { return this._scope?.id ?? null; }

    /** opens a root scope `<prefix>_N` when none is open; returns the scope to restore */
    static openRoot(prefix) {
        const outer = this._scope;
        if (!outer) this._scope = { id: `${prefix}_${prefix === "call" ? ++this._callCount : this._callCount++}`, parent: null };
        return outer;
    }

    /** a child scope of the current one for a node (`<node id>.<tag>`), or null under legacy */
    static scopeFor(node, tag) {
        if (!node?.graph || this.rulesFor(node.graph).legacy) return null;
        const parent = this._scope;
        const id = `${node.id}.${tag}`;
        return { id: parent ? `${parent.id}/${id}` : id, parent };
    }

    /**
     * The call id of a run, action or trigger outside any scope: `<node id>_<kind>_<n>`, unique in
     * this process. A counter, not a UUID: `legacy` takes one per node run, and call ids are never saved.
     */
    static newCallId(node, kind) { return `${node.id}_${kind}_${(++this._callIds).toString(36)}`; }

    /** runs fn in a scope (null: in the current one) */
    static inScope(scope, fn) {
        if (!scope) return fn();
        const outer = this._scope;
        this._scope = scope;
        try {
            return fn();
        } finally {
            this._scope = outer;
        }
    }

    /** runs one loop iteration in its own child scope (`<node id>.i<k>`); under legacy just runs it */
    static iterate(node, k, fn) {
        return this.inScope(this.scopeFor(node, `i${k}`), fn);
    }

    // ---- memo ------------------------------------------------------------------------------------

    /** true for a node declared `pure: true` (not volatile): its value depends on its inputs and properties only */
    static isDeterministic(node) {
        const decl = this.declarationOf(node);
        return !!decl?.pure && !decl.volatile;
    }

    /**
     * Whether a node's last run is still valid: no newer input data, no property edit (setProperty)
     * and no graph change since, and it was not bypassed or activated; then either it ran in the
     * current call scope, or it is deterministic and its property values are the ones it ran with
     * (a direct write to `node.properties` is seen too).
     */
    static isFresh(node) {
        const memo = node._exec_memo;
        if (!memo || memo.regime !== this._regime || memo.props !== (node._props_version ?? 0) || memo.graph !== node.graph?._version || memo.bypassed !== (node.mode === LiteGraph.BYPASS)) return false;
        if (this.inputStamp(node, memo.byValue) > memo.stamp) return false;
        if (memo.scope !== null && memo.scope === this._scope) return true;
        return memo.values !== undefined && this.sameValues(memo.values, node.properties);
    }

    static remember(node) {
        const byValue = this._regime > 0 && this.isDeterministic(node);
        const memo = { scope: this._scope, regime: this._regime, byValue, stamp: this.inputStamp(node, byValue), props: node._props_version ?? 0, graph: node.graph?._version, bypassed: node.mode === LiteGraph.BYPASS, values: undefined, wire: null };
        if (memo.bypassed) memo.wire = this._wireOf(node);
        // a deterministic node stays valid across calls: keep its property values to compare
        // (the last run's list again when nothing changed: it is never written to)
        if (byValue || this.isDeterministic(node)) {
            const last = node._exec_memo?.values;
            memo.values = last !== undefined && this.sameValues(last, node.properties) ? last : node.properties ? Object.values(node.properties) : null;
        }
        node._exec_memo = memo;
    }

    /**
     * Where the data of a bypassed node comes from, through the bypassed nodes before it, as of its own
     * turn in this step: `{sources: [{link, origin}], version, frame, wiring}`. With it a pull looks at
     * the sources only, not at the whole row again at every node of the row. Null when that is not
     * certain: before its turn, or behind a bypassed node that has none (a cycle); then a pull walks the row.
     */
    static _wireOf(node) {
        const { graph } = node;
        if (!this._scope || !graph || (graph._step_node !== node && !this._currentWire(node))) return null;
        let sources = null, merged = null;
        for (const input of node.inputs ?? []) {
            if (input.link == null || this.isEventType(input.type)) continue;
            const link = graph.links[input.link], origin = link && graph.getNodeById(link.origin_id);
            if (!origin) continue;
            let found;
            if (origin.mode === LiteGraph.BYPASS) {
                const wire = this._currentWire(origin);
                // pulling another input may have changed a source after this one was settled
                if (!wire || !this._sourcesCurrent(wire)) return null;
                found = wire.sources;
            } else found = [{ link, origin }];
            if (!sources) { sources = found; continue; } // a row shares one list
            merged ??= new Set(sources);
            for (const source of found) merged.add(source);
        }
        return { sources: merged ? [...merged] : sources ?? NO_ORIGINS, version: this._version, frame: graph._frame, wiring: this._wiring };
    }

    /** the wire of a bypassed node, if it is from this step and nothing but its sources can have changed since */
    static _currentWire(node) {
        const memo = node._exec_memo, wire = memo?.wire;
        return wire && memo.scope === this._scope && memo.graph === node.graph._version && wire.frame === node.graph._frame && wire.wiring === this._wiring ? wire : null;
    }

    /** true when an object's own values are, in order, the remembered ones */
    static sameValues(values, properties) {
        if (!properties) return values === null;
        if (values === null) return false;
        let index = 0;
        for (const key in properties) {
            if (values[index++] !== properties[key]) return false;
        }
        return index === values.length;
    }

    /** an edit of a node: its memo is no longer valid (setProperty calls it; so does code that writes a property or the mode directly) */
    static touch(node) {
        node._props_version = (node._props_version ?? 0) + 1;
        this._edits++;
        if (node.mode === LiteGraph.BYPASS) this._wiring++; // an unwired input passes a property on
        if (this._regime) this._spread(node);
    }

    // ---- refresh input (FLW-03) --------------------------------------------------------------------

    /** true when an input slot is a refresh input (an ACTION slot marked `refresh: true`) */
    static isRefreshInput(input) {
        return !!input?.refresh && input.type === LiteGraph.ACTION;
    }

    /** whether the node menu offers a refresh input: an ON_REQUEST node without one, outside legacy */
    static offersRefresh(node) {
        return !!node?.graph && node.mode === LiteGraph.ON_REQUEST && !this.rulesFor(node.graph).legacy
            && !(node.inputs ?? []).some((input) => this.isRefreshInput(input));
    }

    /** adds a refresh input to a node (once); returns its slot */
    static addRefreshInput(node) {
        const existing = (node.inputs ?? []).findIndex((input) => this.isRefreshInput(input));
        if (existing >= 0) return existing;
        node.addInput("refresh", LiteGraph.ACTION, { refresh: true, nameLocked: true, removable: true, optional: true });
        return node.inputs.length - 1;
    }

    /** runs a node again now (its memo is dropped) and restamps its outputs; consumers follow on their next pull */
    static refresh(node) {
        if (!node?.graph || node.mode === LiteGraph.NEVER) return false;
        node.graph._compiled?.handOver(node); // src/compile/mixed.js
        node._exec_memo = null;
        if (this._regime) this._spread(node);
        this.ensureFresh(node);
        return true;
    }

    // ---- pull ------------------------------------------------------------------------------------

    /**
     * The nodes a pull runs for a node's data inputs (direct origins): ON_REQUEST and BYPASS nodes,
     * and an ALWAYS node that never ran yet (its first value, e.g. a constant before its first turn).
     */
    static requestOrigins(node) {
        const graph = node.graph;
        let origins = NO_ORIGINS; // most turns pull nothing: allocate only when there is an origin
        for (const input of node.inputs ?? []) {
            if (input.link == null || input.type === LiteGraph.ACTION || input.type === LiteGraph.EVENT) continue;
            const link = graph.links[input.link];
            const origin = link && graph.getNodeById(link.origin_id);
            if (!origin || origins.includes(origin)) continue;
            if (this._runsInPull(origin) && !(this._regime && this._isSettled(origin))) {
                if (origins === NO_ORIGINS) origins = [];
                origins.push(origin);
            }
        }
        return origins;
    }

    /** whether a pull runs this origin */
    static _runsInPull(origin) {
        // a bypassed node is a wire: pulling through it refreshes what it passes on
        if (origin.mode === LiteGraph.ON_REQUEST || origin.mode === LiteGraph.BYPASS) return true;
        if (this._forEvent && this.refreshedByEvents(origin)) return true;
        // a first value, but not of a ticking node, and not of one with a connected event output: run in a
        // pull, its events would be dropped as "refreshing" (audit finding 10); both give their value at their turn
        return !origin._exec_memo && !!origin.onExecute && (origin.mode === LiteGraph.ALWAYS || (origin.mode === LiteGraph.ON_EVENT && this.showsHeld(origin)))
            && !this.declarationOf(origin)?.ticks && !this.emitsEvents(origin) && !origin.graph._compiled?.hasRun(origin);
    }

    /** true when a node has an event output with links (its events cannot fire inside a pull) */
    static emitsEvents(node) {
        return (node.outputs ?? []).some((o) => (o.type === LiteGraph.EVENT || o.type === LiteGraph.ACTION) && o.links?.length);
    }

    /**
     * True for an ALWAYS node that an event refreshes before it reads it: a deterministic one, in a
     * graph with values at once. A node with a feedback input counts its turns, so it only runs in them.
     */
    static refreshedByEvents(node) {
        if (node.mode !== LiteGraph.ALWAYS || !node.onExecute || !this.isDeterministic(node) || !this.valuesAtOnce(node.graph)) return false;
        const graph = node.graph;
        for (const input of node.inputs ?? []) {
            if (input.link == null || this.isEventType(input.type)) continue;
            const origin = graph.getNodeById(graph.links[input.link]?.origin_id);
            if (origin && origin.order >= node.order) return false;
        }
        return true;
    }

    /** pull() for an event that reaches the node: with values at once, deterministic ALWAYS ancestors are refreshed too */
    static pullForEvent(node) {
        const outer = this._forEvent;
        this._forEvent = true;
        try {
            this.pull(node);
        } finally {
            this._forEvent = outer;
        }
    }

    /** a forced read of one origin (`getInputData(slot, true)`); outside a run ALWAYS nodes are left alone */
    static refreshOrigin(node) {
        const outer = this._forEvent;
        this._forEvent = true;
        try {
            if (node.mode === LiteGraph.ON_REQUEST || node.mode === LiteGraph.BYPASS || (this._scope && this.refreshedByEvents(node))) this.ensureFresh(node);
        } finally {
            this._forEvent = outer;
        }
    }

    // ---- held values -----------------------------------------------------------------------------

    /** true when a node's actions show what they change at once: its type declares `holds` and has `publishHeld()` */
    static showsHeld(node) {
        return typeof node.publishHeld === "function" && !!this.declarationOf(node)?.holds && this.valuesAtOnce(node.graph);
    }

    /** after an action: a node that holds a value sets its outputs now, not only when it runs next */
    static publishHeld(node, action) {
        if (typeof node.publishHeld !== "function" || !node.graph) return;
        const holds = this.declarationOf(node)?.holds;
        if (holds && (holds === true || holds.includes(action)) && this.valuesAtOnce(node.graph)) node.publishHeld();
    }

    /**
     * Pulls the ON_REQUEST data ancestors of a node: each runs at most once per frame or call,
     * unless one of its inputs has a newer data version. For a node's own turn, ALWAYS ancestors are
     * never re-run; for an event see `pullForEvent`.
     */
    static pull(node, walk) {
        if (!node?.graph || !node.inputs) return;
        const origins = this.requestOrigins(node);
        if (origins === NO_ORIGINS) return;
        walk ??= new PullWalk();
        for (const origin of origins) this.ensureFresh(origin, walk);
    }

    /**
     * Runs an ON_REQUEST node if it is not fresh (its own ON_REQUEST inputs first). `walk` is the
     * pull this belongs to: a node several paths lead to is settled once, not once per path.
     */
    static ensureFresh(node, walk = new PullWalk()) {
        if (!this._entersPull(node, walk)) return;
        // a loop with its own stack: a row of thousands of nodes would overflow the call stack
        let frame = this._openPull(node, walk, null);
        try {
            while (frame) {
                if (frame.next < frame.origins.length) {
                    const origin = frame.origins[frame.next++];
                    if (this._entersPull(origin, walk)) frame = this._openPull(origin, walk, frame);
                    continue;
                }
                const done = frame.node;
                if (frame.wire && !this._sourcesCurrent(frame.wire)) { // a source changed: the whole row, after all
                    frame.wire = null;
                    frame.origins = this.requestOrigins(done);
                    frame.next = 0;
                    continue;
                }
                frame = frame.outer;
                walk.nodes.delete(done); // off the path before it runs
                this._settle(done, walk);
            }
        } finally {
            for (; frame; frame = frame.outer) walk.nodes.delete(frame.node);
        }
    }

    /** puts a node on the path of a pull, with what has to be current before it; one that needs nothing is settled at once */
    static _openPull(node, walk, outer) {
        const wire = node.mode === LiteGraph.BYPASS && node.graph ? this._currentWire(node) : null;
        let origins = NO_ORIGINS;
        if (wire) {
            for (const { origin } of wire.sources) {
                if (!this._runsInPull(origin)) continue;
                if (origins === NO_ORIGINS) origins = [];
                origins.push(origin);
            }
        } else if (node.graph && node.inputs) origins = this.requestOrigins(node);
        if (origins === NO_ORIGINS && (!wire || this._sourcesCurrent(wire))) {
            this._settle(node, walk);
            return outer;
        }
        walk.nodes.set(node, true);
        return { node, origins, wire, next: 0, outer };
    }

    /** true while no source of a bypassed node was set again since the node took its data */
    static _sourcesCurrent(wire) {
        for (const { link } of wire.sources) if (link._data_version > wire.version) return false;
        return true;
    }

    /** false for a node this pull settled already, and for one on the current path (a cycle, reported) */
    static _entersPull(node, walk) {
        if (node.graph?._compiled?.serves(node)) return false; // compiled, and computed for this read
        if (this._regime && this._isSettled(node)) return false;
        const state = walk.stateOf(node, this._edits);
        if (state && !this._heldCycle(node, walk)) this.drop(node, "cycle", { message: `${node.type} ${node.id}: ON_REQUEST cycle while pulling data; the cycle is not re-run` });
        return state === undefined;
    }

    /**
     * True when the cycle a pull met passes through a node that holds its value, such as a running
     * sum: Add reads the Data Store that keeps its result. The value held from before ends it.
     */
    static _heldCycle(node, walk) {
        let inside = false; // the map keeps the order of the path; the cycle begins where the node is on it
        for (const [entry, onPath] of walk.nodes) {
            inside ||= entry === node;
            if (inside && onPath && this.declarationOf(entry)?.holds) return true;
        }
        return false;
    }

    /** the inputs of a node are current: runs it if it is not, and remembers that for the pull */
    static _settle(node, walk) {
        node.graph?._compiled?.handOver(node); // src/compile/mixed.js
        this.runStale(node);
        if (this._regime) this._markSettled(node);
        // outside a call scope a node that is not deterministic runs again on every read, as before
        if (this._scope) walk.settle(node, this._edits);
    }

    /** runs a node whose inputs are current, unless it is fresh */
    static runStale(node) {
        if (this.isFresh(node)) return;
        const before = node._exec_memo;
        this._pulling++;
        try {
            node.doExecute(undefined, this._scope ? { action_call: this._scope.id } : {});
        } finally {
            this._pulling--;
        }
        // doExecute remembers a run; a refused run is remembered here, so it is not retried in this scope
        if (node._exec_memo === before) this.remember(node);
    }

    // ---- delivery --------------------------------------------------------------------------------

    /** sends an event from an output to its links (non-legacy models) */
    static triggerSlot(node, slot, param, link_id, options, rules) {
        if (this._pulling > 0) return this.drop(node, "refreshing", { message: `${node.type} ${node.id}: an event fired while its data was pulled is dropped (event emitters cannot be ON_REQUEST)` });
        const decl = this.declarationOf(node);
        // a node that declares branches (Sequence) opens a child scope per output: each branch reads fresh values
        if (decl?.branches) {
            const branch = this.scopeFor(node, `s${slot}`);
            return this.inScope(branch, () => this.deliver(node, slot, param, link_id, { ...options, action_call: branch.id }, rules, decl));
        }
        return this.deliver(node, slot, param, link_id, options, rules, decl);
    }

    static deliver(node, slot, param, link_id, options, rules, decl) {
        const graph = node.graph;
        const output = node.outputs[slot];
        // a node that declares emit: "immediate" (loops, Sequence) delivers now, with a refresh, in every model
        const emitNow = decl?.emit === "immediate";
        graph._last_trigger_time = LiteGraph.getTime();
        for (const id of [...output.links]) {
            if (link_id != null && link_id != id) continue;
            const link = graph.links[id];
            if (!link) continue;
            link._last_time = LiteGraph.getTime();
            const target = graph.getNodeById(link.target_id);
            if (!target) continue;
            if (target.mode === LiteGraph.NEVER) { this.drop(target, "mode", { message: `${target.type} ${target.id}: the node is NEVER; the event is not delivered` }); continue; }
            const input = target.inputs?.[link.target_slot];
            // one call id: the scope id (finding 3); a node run outside any scope keeps a unique id
            const call = { ...options };
            call.action_call ??= this._scope?.id ?? this.newCallId(node, "act");
            if (this.isRefreshInput(input) && target.mode !== LiteGraph.BYPASS) { this.refresh(target); continue; }
            if (target.mode === LiteGraph.BYPASS) {
                // a bypassed node is a wire: the event passes through now, in every model
                if (rules.refresh === "ancestors" || emitNow) this.pullForEvent(target);
                target.actionDo(input?.name, param, call, link.target_slot);
                continue;
            }
            const asTrigger = input?.name === "onTrigger" || (target.mode === LiteGraph.ON_TRIGGER && !target.onAction);
            if (asTrigger) {
                if (!target.onExecute) { this.drop(target, "no-handler", { message: `${target.type} ${target.id}: triggered but has no onExecute` }); continue; }
                if (rules.refresh === "ancestors" || emitNow) this.pullForEvent(target);
                target.doExecute(param, call);
            } else if (target.onAction) {
                const immediateInput = this.declarationOf(target)?.immediate_inputs?.includes(input.name);
                if (rules.delivery === "deferred" && target.onExecute && !emitNow && !immediateInput) {
                    target._waiting_actions ??= [];
                    target._waiting_actions.push([input.name, param, call, link.target_slot]);
                    if (target.graph.status !== target.graph.constructor.STATUS_RUNNING && !target._stopped_queue_reported) {
                        target._stopped_queue_reported = true;
                        this.drop(target, "stopped-queue", { message: `${target.type} ${target.id}: an action waits in the queue until the graph runs (graph.stop({dropQueued: true}) clears it)` });
                    }
                    continue;
                }
                if (rules.refresh === "ancestors" || emitNow) this.pullForEvent(target);
                target.actionDo(input.name, param, call, link.target_slot);
            } else {
                this.drop(target, "no-handler", { message: `${target.type} ${target.id}: input "${input?.name}" receives an event but the node has no onAction` });
            }
        }
    }

    /** guards an action or execution in non-legacy models; false when it must not run */
    static enter(node, kind, options, rules) {
        const graph = node.graph;
        if (kind === "execute") {
            if (graph.nodes_executing[node.id]) return this.drop(node, "reentry", { message: `${node.type} ${node.id}: executed again while it was executing` });
            if (rules.once_per_frame) {
                if (node._strict_frame === graph._frame && node._strict_graph_frame === graph) return this.drop(node, "once-per-frame", { message: `${node.type} ${node.id}: already executed in this frame (the "strict" model runs each node once per frame)` });
                node._strict_frame = graph._frame;
                node._strict_graph_frame = graph;
            }
        }
        // the limit is at least 1: a node's own turn in the step (depth 0) needs no setting lookup
        if (this._depth > 0 && this._depth >= this.maxEventDepth) {
            return this.drop(node, "max-depth", { setting: "LiteGraph.Execution.MaxEventDepth", message: `${node.type} ${node.id}: event chain deeper than ${this.maxEventDepth} (setting LiteGraph.Execution.MaxEventDepth)` });
        }
        return true;
    }

    // ---- subgraph boundaries -------------------------------------------------------------------

    /**
     * Delivers queued inner actions of a subgraph-like node's inner graph now (deferred models),
     * up to `LiteGraph.Execution.MaxEventPasses` passes; reaching the cap is reported.
     */
    static flushInner(owner, inner) {
        const max = this.maxEventPasses;
        for (let pass = 0; pass < max; pass++) {
            const waiting = inner._nodes.filter((n) => n._waiting_actions?.length);
            if (!waiting.length) return true;
            for (const n of waiting) n.executePendingActions();
        }
        if (inner._nodes.some((n) => n._waiting_actions?.length)) {
            this.drop(owner, "max-passes", { setting: "LiteGraph.Execution.MaxEventPasses", message: `${owner.type} ${owner.id}: inner events still queued after ${max} passes (setting LiteGraph.Execution.MaxEventPasses)` });
            return false;
        }
        return true;
    }

    /** an event entering a subgraph: fresh interface data first (inputs pushed, graph/input nodes updated) */
    static enterBoundary(owner) {
        const inner = owner.subgraph;
        if (!inner) return;
        owner._pushInputs?.();
        for (const node of inner._nodes) {
            if (node.type === "graph/input" && node.properties?.type !== LiteGraph.EVENT && node.properties?.type !== "action" && node.mode !== LiteGraph.NEVER) {
                node.onExecute?.();
            }
        }
    }

    // ---- bypass ------------------------------------------------------------------------------------

    /**
     * What a BYPASS node does instead of its own code: every data output takes the value of the
     * input it maps to (bypassSource), or undefined; with `events`, an event that reached the node
     * is forwarded to its connected event outputs.
     * @param {object} node
     * @param {{events?: boolean, param?: any, options?: object}} [run]
     */
    static passThrough(node, { events = false, param, options } = {}) {
        const outputs = node.outputs ?? [];
        for (let index = 0; index < outputs.length; index++) {
            if (this.isEventType(outputs[index].type)) continue;
            const source = this.bypassSource(node, index);
            node.setOutputData(index, source < 0 ? undefined : node.getInputData(source));
        }
        if (!events) return;
        this._wiring++;
        for (let index = 0; index < outputs.length; index++) {
            if (this.isEventType(outputs[index].type) && outputs[index].links?.length) node.triggerSlot(index, param, null, { ...options });
        }
    }

    /**
     * The input a bypassed node passes to a data output: the input at the same index when its type
     * fits, otherwise the first data input whose type fits; -1 when none does.
     */
    static bypassSource(node, outputIndex) {
        const output = node.outputs?.[outputIndex];
        const inputs = node.inputs ?? [];
        if (!output) return -1;
        const fits = (input) => !!input && !this.isEventType(input.type) && LiteGraph.isValidConnection(input.type, output.type);
        if (fits(inputs[outputIndex])) return outputIndex;
        return inputs.findIndex(fits);
    }

    static isEventType(type) {
        return type === LiteGraph.EVENT || type === LiteGraph.ACTION;
    }

    // ---- node declarations (static def.execution) -------------------------------------------------

    /**
     * Normalizes a node type's execution declaration:
     * `{models: {<model>: false | {default_mode, modes}}, modes, default_mode, emit: "immediate", ticks, pure (true | "volatile"), volatile, branches, loop, holds, immediate_inputs}`.
     * @returns {Readonly<object>|null}
     */
    static normalizeDeclaration(raw) {
        if (!raw || typeof raw !== "object") return null;
        const modes = (value) => Array.isArray(value) ? Object.freeze(value.filter((m) => Number.isInteger(m))) : undefined;
        const models = {};
        for (const [name, entry] of Object.entries(raw.models ?? {})) {
            models[name] = entry === false ? false : Object.freeze({ default_mode: entry?.default_mode, modes: modes(entry?.modes) });
        }
        return Object.freeze({
            models: Object.freeze(models),
            modes: modes(raw.modes),
            default_mode: Number.isInteger(raw.default_mode) ? raw.default_mode : undefined,
            emit: raw.emit === "immediate" ? "immediate" : undefined,
            ticks: !!raw.ticks,
            // steps per second it needs, or a function of the node: what an "auto" step rate looks at (StepPacer)
            rate: raw.rate > 0 || typeof raw.rate === "function" ? raw.rate : undefined,
            // pure: "volatile" (or volatile: true) reads time, randomness or outside state: memoized per call scope
            pure: !!raw.pure || !!raw.volatile,
            volatile: raw.pure === "volatile" || !!raw.volatile,
            branches: !!raw.branches,
            loop: !!raw.loop,
            // its actions (all, or the named ones) change what it holds, and its outputs follow when it runs next
            holds: Array.isArray(raw.holds) ? Object.freeze(raw.holds.filter((name) => typeof name === "string")) : raw.holds === true || undefined,
            immediate_inputs: Object.freeze(Array.isArray(raw.immediate_inputs) ? [...raw.immediate_inputs] : []),
            // the host phases the node runs in (A2, LiteGraph.registerPhase): onPhase(name, context)
            phases: Object.freeze(Array.isArray(raw.phases) ? [...new Set(raw.phases.filter((p) => typeof p === "string" && p))] : []),
        });
    }

    /** the execution declaration of a node or type (from its definition), or null */
    static declarationOf(nodeOrType) {
        const type = typeof nodeOrType === "string" ? nodeOrType : nodeOrType?.type;
        if (!type) return null;
        return LiteGraph.getNodeDefinition?.(type)?.execution ?? null;
    }

    static get allowAnyMode() { return !!this.setting("LiteGraph.Execution.AllowAnyMode", false); }

    /** the modes a node (or type) may use under a model; NEVER and BYPASS are always allowed */
    static validModes(nodeOrType, modelName) {
        const all = [LiteGraph.ALWAYS, LiteGraph.ON_EVENT, LiteGraph.NEVER, LiteGraph.ON_TRIGGER, LiteGraph.BYPASS, LiteGraph.ON_REQUEST];
        const decl = this.declarationOf(nodeOrType);
        if (!decl) return all;
        const per = decl.models?.[modelName];
        const modes = per === false ? [] : [...(per?.modes ?? decl.modes ?? all)];
        for (const mode of [LiteGraph.NEVER, LiteGraph.BYPASS]) if (!modes.includes(mode)) modes.push(mode);
        return modes;
    }

    /** true for modes in which the node's own code does not run (NEVER, BYPASS) */
    static isInactiveMode(mode) {
        return mode === LiteGraph.NEVER || mode === LiteGraph.BYPASS;
    }

    /** true when the node may use the mode under its graph's model (or LiteGraph.Execution.AllowAnyMode is on) */
    static isModeValid(node, mode, graph = node?.graph) {
        if (this.allowAnyMode) return true;
        return this.validModes(node, this.modelNameFor(graph)).includes(mode);
    }

    /** the refusal message for an invalid mode; names the setting that lifts it */
    static modeRefusal(node, mode, graph = node?.graph) {
        const model = this.modelNameFor(graph);
        const name = (m) => LiteGraph.NODE_MODES[m] ?? String(m);
        const valid = this.validModes(node, model).map(name).join(", ");
        return `${node?.type ?? "node"}: mode "${name(mode)}" is not valid for this node under the "${model}" execution model (valid: ${valid}); set LiteGraph.Execution.AllowAnyMode to allow any mode`;
    }

    /** the mode a newly added node of a declared type gets under a model, or null to keep its own */
    static declaredDefaultMode(node, rules) {
        if (!rules || rules.legacy) return null;
        const decl = this.declarationOf(node);
        if (!decl) return null;
        const per = decl.models?.[rules.name];
        if (per && per.default_mode != null) return per.default_mode;
        if (decl.pure && rules.refresh === "ancestors") return LiteGraph.ON_REQUEST;
        if (decl.default_mode != null) return decl.default_mode;
        return null;
    }

    /**
     * The mode each node would get under a model (for "Apply the model's node modes"). A volatile node
     * in ALWAYS mode keeps it: a new value every frame is a deliberate choice (new nodes start ON_REQUEST).
     */
    static modelModes(graph, rules = this.rulesFor(graph)) {
        const out = [];
        const visit = (g) => {
            for (const node of g._nodes) {
                const mode = this.declaredDefaultMode(node, rules);
                const keep = node.mode === LiteGraph.ALWAYS && this.declarationOf(node)?.volatile;
                if (mode != null && mode !== node.mode && !this.isInactiveMode(node.mode) && !keep) out.push({ node, mode });
                if (node.subgraph && node.subgraph !== g) visit(node.subgraph);
            }
        };
        visit(graph);
        return out;
    }

    /**
     * Runs the pure nodes of a graph and its subgraphs on request, as far as their results stay
     * the same, and leaves the document as it is: `asSaved(fn)` runs `fn` (a save) with the modes
     * the nodes had. Left alone are nodes in another mode than Always, with connected event outputs
     * or inputs that write a property, nodes on a loop of data links (each round of it is a step),
     * and nodes read in a host phase. Only under a model that pulls ("ancestors").
     * @returns {{nodes: object[], asSaved: <T>(fn: () => T) => T, restore: () => void}}
     */
    static runPureOnRequest(graph) {
        const nodes = [];
        const visit = (g) => {
            const candidates = g._nodes.filter((node) => node.mode === LiteGraph.ALWAYS && this.isDeterministic(node) && !!node.onExecute
                && this.isModeValid(node, LiteGraph.ON_REQUEST) && !this.emitsEvents(node)
                && !(node.inputs ?? []).some((slot) => slot.link != null && (slot.property || slot.param_bind)));
            if (candidates.length) {
                const looped = this._onDataLoops(g);
                const phased = (node) => (node.outputs ?? []).some((slot) => slot.links?.some((id) => this.declarationOf(g.getNodeById(g.links[id]?.target_id))?.phases?.length));
                for (const node of candidates) if (!looped.has(node) && !phased(node)) nodes.push(node);
            }
            for (const node of g._nodes) if (node.subgraph && node.subgraph !== g) visit(node.subgraph);
        };
        if (this.rulesFor(graph).frame_pull) visit(graph);
        const change = (from, to) => {
            const changed = nodes.filter((node) => node.mode === from); // one changed since keeps its mode
            for (const node of changed) node.mode = to;
            return changed;
        };
        const { ALWAYS, ON_REQUEST } = LiteGraph;
        change(ALWAYS, ON_REQUEST);
        this._unsettle();
        return {
            nodes,
            asSaved(fn) {
                const changed = change(ON_REQUEST, ALWAYS);
                try { return fn(); } finally { for (const node of changed) node.mode = ON_REQUEST; }
            },
            restore: () => { change(ON_REQUEST, ALWAYS); nodes.length = 0; this._unsettle(); },
        };
    }

    /** the nodes of one graph on a loop of data links, and those between two loops */
    static _onDataLoops(graph) {
        const left = new Set(graph._nodes);
        // takes away what nothing that is left leads to, from the sources on, then the same from the ends
        for (const [from, to] of [["origin_id", "target_id"], ["target_id", "origin_id"]]) {
            const degree = new Map(), next = new Map();
            for (const key in graph.links) {
                const link = graph.links[key];
                const a = link && graph.getNodeById(link[from]), b = link && graph.getNodeById(link[to]);
                if (!left.has(a) || !left.has(b) || this.isEventType(graph.getNodeById(link.target_id).inputs?.[link.target_slot]?.type)) continue;
                degree.set(b, (degree.get(b) ?? 0) + 1);
                if (next.has(a)) next.get(a).push(b); else next.set(a, [b]);
            }
            const open = [...left].filter((node) => !degree.has(node));
            while (open.length) {
                const node = open.pop();
                left.delete(node);
                for (const other of next.get(node) ?? []) {
                    degree.set(other, degree.get(other) - 1);
                    if (!degree.get(other)) open.push(other);
                }
            }
        }
        return left;
    }

    // ---- diagnostics ---------------------------------------------------------------------------------

    /** the volatile ON_REQUEST node a data link comes from, through ON_REQUEST and BYPASS nodes, or null (FLW-14) */
    static volatileSource(graph, linkId, seen = new Set()) {
        const link = graph.links[linkId];
        const origin = link && graph.getNodeById(link.origin_id);
        if (!origin || seen.has(origin)) return null;
        seen.add(origin);
        if (origin.mode !== LiteGraph.ON_REQUEST && origin.mode !== LiteGraph.BYPASS) return null;
        if (origin.mode === LiteGraph.ON_REQUEST && this.declarationOf(origin)?.volatile) return origin;
        for (const input of origin.inputs ?? []) {
            if (input.link == null || this.isEventType(input.type)) continue;
            const found = this.volatileSource(graph, input.link, seen);
            if (found) return found;
        }
        return null;
    }

    /**
     * Nodes that a loop changes and reads while their outputs keep the old value (`holds` in the
     * declaration): the loop's body sends them an action, and something the loop reaches, or its
     * own condition, reads them. With values at once (`valuesAtOnce`) this is only a type without
     * `publishHeld()`; otherwise only On Request nodes are run again between two rounds.
     * Follows the events and data links of one graph; what happens inside subgraphs is not seen.
     * @returns {Map<object, object>} the node -> the loop
     */
    static staleInLoops(graph) {
        const stale = new Map();
        const active = (node) => !!node && !this.isInactiveMode(node.mode);
        /** adds the nodes the event outputs lead to, and what their events lead to */
        const follow = (node, outputs, reached, visit) => {
            for (const output of outputs ?? []) {
                if (!this.isEventType(output.type)) continue;
                for (const id of output.links ?? []) {
                    const link = graph.links[id], target = link && graph.getNodeById(link.target_id);
                    if (!active(target)) continue;
                    visit?.(target, target.inputs?.[link.target_slot]);
                    if (reached.has(target)) continue;
                    reached.add(target);
                    follow(target, target.outputs, reached, visit);
                }
            }
        };
        for (const loop of graph._nodes) {
            if (!active(loop) || !this.declarationOf(loop)?.loop) continue;
            const reached = new Set([loop]), changed = new Set(), run = new Set();
            follow(loop, loop.outputs?.filter((output) => output.name === "do"), reached, (target, slot) => {
                const holds = this.declarationOf(target)?.holds;
                // an exec slot runs the node, which sets its outputs
                if (LiteGraph.LGraphNode.isExecSlot(slot)) run.add(target);
                else if (holds && target.mode !== LiteGraph.ON_REQUEST && !this.showsHeld(target) && (holds === true || holds.includes(slot.name))) changed.add(target);
            });
            for (const node of run) changed.delete(node);
            if (!changed.size) continue;
            follow(loop, loop.outputs, reached); // also what follows the last round
            const seen = new Set();
            const read = (first) => {
                const inputs = [...first ?? []]; // a list, not calls: rows of On Request nodes can be long
                while (inputs.length) {
                    const input = inputs.pop();
                    if (input.link == null || this.isEventType(input.type)) continue;
                    const origin = graph.getNodeById(graph.links[input.link]?.origin_id);
                    if (!origin || seen.has(origin)) continue;
                    seen.add(origin);
                    if (changed.has(origin)) { if (!stale.has(origin)) stale.set(origin, loop); }
                    else if (origin.mode === LiteGraph.ON_REQUEST || origin.mode === LiteGraph.BYPASS || this.refreshedByEvents(origin)) inputs.push(...origin.inputs ?? []);
                }
            };
            // a loop reads its inputs once, before the first round; only a condition is read in every round
            for (const node of reached) read(node === loop ? loop.inputs?.filter((input) => input.name === "condition") : node.inputs);
        }
        return stale;
    }

    /** the issue of a node of staleInLoops, with a fix where the node can be On Request */
    static staleInLoopIssue(node, loop) {
        const modes = LiteGraph.NODE_MODES, request = modes[LiteGraph.ON_REQUEST];
        const what = `${node.type}: the loop ${loop.type} ${loop.id} changes it and reads it again, but in ${modes[node.mode]} mode its output keeps the old value meanwhile`;
        if (this.emitsEvents(node) || !this.isModeValid(node, LiteGraph.ON_REQUEST)) return { message: `${what}; keep the value in a Data Store in ${request} mode instead` };
        return {
            message: `${what}; ${request} mode gives the new value in every round`,
            fix: { label: `Set to ${request}`, run: () => this.changeModeInOneStep(node, LiteGraph.ON_REQUEST) },
        };
    }

    /** changes a node's mode as one undo step; false when the type or the host refuses it */
    static changeModeInOneStep(node, mode) {
        const root = node.graph?.rootGraph;
        if (!root) return false;
        let changed = false;
        root.transact("changeMode", () => {
            changed = node.changeMode(mode);
            if (!changed) return;
            if (node.graph !== root) node.graph.revision++; // the instance's definition follows when saved
            root.onGraphChanged({ action: "changeMode" });
        });
        return changed;
    }

    /**
     * Checks a graph (and its subgraphs) against the model and the node declarations.
     * @returns {{model: string, issues: Array<{node, path, code, message, fix?}>}}
     */
    static check(graph) {
        const root = graph.rootGraph ?? graph;
        const model = this.modelNameFor(root);
        const issues = [];
        const add = (node, code, message, fix) => issues.push({ node, path: node.getPath?.() ?? null, code, message, ...(fix ? { fix } : {}) });
        const atOnce = this.valuesAtOnce(root);
        const pulls = this.rulesFor(root).refresh === "ancestors"; // the other models run nothing again within a loop
        const hasEventOutput = (node) => (node.outputs ?? []).some((o) => o.type === LiteGraph.EVENT || o.type === LiteGraph.ACTION);
        const visit = (g, parentMode) => {
            if (pulls) for (const [node, loop] of this.staleInLoops(g)) {
                const { message, fix } = this.staleInLoopIssue(node, loop);
                add(node, "stale-in-loop", message, fix);
            }
            for (const node of g._nodes) {
                const decl = this.declarationOf(node);
                if (!this.isInactiveMode(node.mode)) {
                    if (decl?.models?.[model] === false) add(node, "invalid-model", `${node.type}: not valid under the "${model}" execution model`);
                    else if (!this.validModes(node, model).includes(node.mode)) add(node, "invalid-mode", this.modeRefusal(node, node.mode, root));
                    if (decl?.ticks && (node.mode !== LiteGraph.ALWAYS || (parentMode != null && parentMode !== LiteGraph.ALWAYS))) {
                        add(node, "ticks-not-stepped", `${node.type}: needs the step loop (ALWAYS mode${parentMode != null ? ", in an ALWAYS subgraph node" : ""}); it keeps its events until stepped`);
                    }
                    if (node.mode === LiteGraph.ON_REQUEST && hasEventOutput(node) && node.outputs.some((o) => (o.type === LiteGraph.EVENT || o.type === LiteGraph.ACTION) && o.links?.length)) {
                        add(node, "on-request-emitter", `${node.type}: an event emitter in ON_REQUEST mode never fires (events are dropped while data is pulled)`);
                    }
                    if (decl?.loop && !node.outputs?.find((o) => o.name === "do")?.links?.length) {
                        add(node, "loop-without-body", `${node.type}: the loop body ("do" output) is not connected`);
                    }
                    // a volatile node in ALWAYS mode is a deliberate "new value every frame"
                    // with values at once the node is right in ALWAYS mode too; before, an event could read an old value
                    if (!atOnce && decl?.pure && !decl.volatile && model === "ancestors" && node.mode === LiteGraph.ALWAYS) {
                        add(node, "pure-always", `${node.type}: a pure node in ALWAYS mode runs every frame, and an event within the frame can read its old value; ON_REQUEST runs it only when needed`);
                    }
                    for (const phase of decl?.phases ?? []) {
                        if (!LiteGraph.phases?.has(phase)) add(node, "unknown-phase", `${node.type}: declares the phase "${phase}", which is not registered (LiteGraph.registerPhase)`);
                    }
                    if (decl?.loop) {
                        for (const input of node.inputs ?? []) {
                            if (input.link == null || this.isEventType(input.type)) continue;
                            const source = this.volatileSource(g, input.link);
                            if (source) add(node, "volatile-loop-input", `${node.type}: input "${input.name}" comes from the volatile ${source.type} ${source.id} (ON_REQUEST); the loop reads it once, a body that reads it again gets a new value in each iteration`);
                        }
                    }
                }
                if (node.subgraph && node.subgraph !== g) visit(node.subgraph, this.isInactiveMode(node.mode) ? LiteGraph.NEVER : (parentMode != null && parentMode !== LiteGraph.ALWAYS ? parentMode : node.mode));
            }
        };
        visit(root, null);
        return { model, issues };
    }
}

ExecutionEngine.registerModel("ancestors", {
    title: "Ancestors (pull)",
    description: "Events are delivered immediately; pure ON_REQUEST nodes run only when an action, a trigger or an ALWAYS node needs their data: again on new data, or once per call scope when volatile.",
    delivery: "immediate", refresh: "ancestors", frame_pull: true, exec_slots: true,
});
ExecutionEngine.registerModel("step", {
    title: "Step (deferred actions)",
    description: "Actions to nodes that execute wait for the node's turn in the next step.",
    delivery: "deferred",
});
ExecutionEngine.registerModel("strict", {
    title: "Strict (once per frame)",
    description: "Deferred actions; each node executes at most once per frame.",
    delivery: "deferred", once_per_frame: true,
});
ExecutionEngine.registerModel("event", {
    title: "Event (push)",
    description: "Events are delivered immediately, without refreshing data.",
    delivery: "immediate",
});

/**
 * A fixed-step accumulator for hosts (A2): `advance(dt, fn)` adds the frame's time and calls
 * `fn(step_dt, time)` once per whole fixed step, catching up at most `max_steps` per frame; the
 * time beyond that is dropped (`dropped`, in seconds, for the last frame).
 */
export class FixedStepper {
    constructor({ rate = 60, max_steps = 5 } = {}) {
        if (!(rate > 0) || !Number.isFinite(rate)) throw new TypeError("FixedStepper: rate must be a positive number of steps per second");
        if (!Number.isInteger(max_steps) || max_steps < 1) throw new TypeError("FixedStepper: max_steps must be a positive integer");
        this.rate = rate;
        this.step_dt = 1 / rate;
        this.max_steps = max_steps;
        this.accumulator = 0;
        /** the fixed time: whole steps taken, in seconds */
        this.time = 0;
        this.dropped = 0;
    }

    /**
     * @param {number} dt - seconds since the last frame
     * @param {(step_dt: number, time: number) => void} fn
     * @returns {number} the steps taken
     */
    advance(dt, fn) {
        this.accumulator += Number.isFinite(dt) && dt > 0 ? dt : 0;
        const fixed = this.step_dt;
        let steps = 0;
        while (this.accumulator + 1e-10 >= fixed && steps < this.max_steps) {
            this.time += fixed;
            this.accumulator -= fixed;
            steps++;
            fn?.(fixed, this.time);
        }
        this.dropped = 0;
        if (this.accumulator >= fixed) {
            const kept = this.accumulator % fixed;
            this.dropped = this.accumulator - kept;
            this.accumulator = kept;
        }
        return steps;
    }

    /** @returns {number} 0..1: how far the time is into the next fixed step (for interpolation) */
    get alpha() {
        return Math.min(1, Math.max(0, this.accumulator / this.step_dt));
    }

    reset() {
        this.accumulator = 0;
        this.time = 0;
        this.dropped = 0;
    }
}
