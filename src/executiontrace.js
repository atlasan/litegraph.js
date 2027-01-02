import { LiteGraph } from "./litegraph.js";
import { nodeInputValues, nodeOutputValues, previewValue, shownTitle } from "./tracevalues.js";

/** the hooks a trace records, and what it calls them */
const TRACED_HOOKS = Object.freeze({ onExecute: "execute", onAction: "action" });

/** the traces that record now; one dispatch tap serves them all */
const ACTIVE_TRACES = new Set();
let tapToken = null;

function installTraceTap() {
    const token = tapToken = { previous: null, tap: null };
    token.tap = (record) => {
        const begun = record.begun?.traces ? record.begun : null;
        if (begun && token.previous) {
            const { begun: _ours, ...rest } = record;
            token.previous(begun.previous === undefined ? rest : { ...rest, begun: begun.previous });
        } else token.previous?.(record);
        // a tap set later may still call an old one of ours: only the newest records
        if (token !== tapToken) return;
        const kind = record.phase === "hook" ? TRACED_HOOKS[record.name] : undefined;
        if (kind) for (const trace of ACTIVE_TRACES) trace._record(kind, record, begun?.traces.get(trace));
    };
    token.before = (owner, name, args) => {
        const begun = { previous: token.previous?.before?.(owner, name, args), traces: new Map() };
        if (token === tapToken) for (const trace of ACTIVE_TRACES) if (trace._wantsBegin()) begun.traces.set(trace, trace._begin(TRACED_HOOKS[name], owner, args));
        return begun;
    };
    token.previous = LiteGraph.setDispatchTap(token.tap);
    updateTraceTap();
}

/** looks at calls before they run only when a trace wants that, or a tap below ours */
function updateTraceTap() {
    if (!tapToken) return;
    tapToken.tap.before = tapToken.previous?.before || [...ACTIVE_TRACES].some((trace) => trace._wantsBegin()) ? tapToken.before : undefined;
}

function removeTraceTap() {
    const token = tapToken;
    tapToken = null;
    const current = LiteGraph.setDispatchTap(token.previous);
    // someone chained theirs on top: put it back; ours only passes on from now on
    if (current !== token.tap) LiteGraph.setDispatchTap(current);
}

/**
 * Records which nodes of a document run, in what order, for how long and with what error. It works in
 * every execution model, with or without a canvas, and inside subgraphs.
 *
 * ```js
 * const trace = new ExecutionTrace(graph, { limit: 500 });
 * trace.start();
 * graph.runStep();
 * trace.stop();
 * trace.entries();   // [{seq, kind: "execute", path: "3:7", title, scope, depth, start, ms, selfMs, error}]
 * trace.summary();   // per node: {path, title, type, executions, actions, dropped, errors, ms, selfMs, maxMs, lastMs}
 * ```
 *
 * Entries are in the order the calls ended, so a node that calls others comes after them; `depth` and
 * `start` give the nesting. `ms` includes the nodes it called, `selfMs` does not. Only the last
 * `limit` entries are kept; the summary counts all of them.
 *
 * A host that runs a copy of the document sets `graph.isRunningCopy = (other) => boolean` on it: the
 * copy's nodes are then recorded too, under the same paths.
 *
 * Nothing is recorded or measured until start(). While a trace records, every hook in the process is
 * timed (LiteGraph.setDispatchTap; a tap that was set before keeps working).
 *
 * With `values` each entry also keeps what the node was given and what it gave, as text taken at that
 * moment: `entry.values = {inputs, outputs, param}`.
 */
export class ExecutionTrace {

    static DEFAULT_LIMIT = 1000;

    /**
     * @param {object} graph any graph of the document; the whole document is traced
     * @param {{limit?: number, dropped?: boolean, copies?: boolean}} [options] `dropped` (default true)
     *   also records the events and runs that were refused, with the reason; `copies` (default true) also
     *   records the graphs the document's `isRunningCopy` accepts; `values` (default 0: none) keeps the
     *   values of each call, as texts of at most this many characters
     */
    constructor(graph, { limit = ExecutionTrace.DEFAULT_LIMIT, dropped = true, copies = true, values = 0 } = {}) {
        if (!graph?.rootGraph) throw new TypeError("ExecutionTrace: needs a graph");
        this.graph = graph.rootGraph;
        this.dropped = dropped;
        this.copies = copies;
        this._values = values;
        this._order = false;
        this._begun = 0;
        /** called with each graph it starts to record (the debugger's) */
        this.onFollow = null;
        /** grows with every entry and every clear(): compare it to know whether to redraw */
        this.version = 0;
        this.limit = limit;
        this.clear();
    }

    /** the most entries kept */
    get limit() { return this._limit; }
    set limit(value) {
        if (!Number.isInteger(value) || value < 1) throw new RangeError("ExecutionTrace: limit must be a whole number from 1");
        const kept = this._ring ? this.entries().slice(-value) : [];
        this._limit = value;
        this._ring = kept;
        this._next = kept.length % value;
        this.version++;
    }

    get recording() { return ACTIVE_TRACES.has(this); }

    /** characters kept of a value; 0: values are not recorded */
    get values() { return this._values; }
    set values(length) {
        if (!Number.isInteger(length) || length < 0) throw new RangeError("ExecutionTrace: values must be a whole number from 0");
        this._values = length;
        updateTraceTap();
    }

    /** the order of the call that began last */
    get begun() { return this._begun; }

    /** true: entries also say in what order the calls began, as `order` */
    get order() { return this._order; }
    set order(on) {
        this._order = !!on;
        updateTraceTap();
    }

    _wantsBegin() { return this._values > 0 || this._order; }

    /** Starts or goes on recording. @returns {ExecutionTrace} this */
    start() {
        if (this.recording) return this;
        ACTIVE_TRACES.add(this);
        if (ACTIVE_TRACES.size === 1) installTraceTap();
        else updateTraceTap();
        /** root graph -> whether it is recorded; asked once per graph and recording */
        this._roots = new WeakMap();
        this._offDropped = new Map();
        this._follow(this.graph);
        this.version++;
        return this;
    }

    /** Stops recording; what was recorded stays. @returns {ExecutionTrace} this */
    stop() {
        if (!ACTIVE_TRACES.delete(this)) return this;
        for (const off of this._offDropped.values()) off();
        this._offDropped = this._roots = null;
        this._open.length = 0;
        if (!ACTIVE_TRACES.size) removeTraceTap();
        else updateTraceTap();
        this.version++;
        return this;
    }

    /** Forgets what was recorded; a running trace goes on. */
    clear() {
        this._ring = [];
        this._next = 0;
        /** calls and refusals since the last clear, also those no longer kept */
        this.total = 0;
        this._summary = new Map();
        this._open = [];
        this.version++;
    }

    /** The kept entries, oldest first. They are the trace's own: read them only. */
    entries() {
        return this._ring.length < this._limit ? this._ring.slice() : [...this._ring.slice(this._next), ...this._ring.slice(0, this._next)];
    }

    /**
     * One row per node that ran, the slowest first.
     * @param {"selfMs"|"ms"|"maxMs"|"executions"|"actions"|"errors"|"dropped"} [sort]
     */
    summary(sort = "selfMs") {
        return [...this._summary.values()].map((row) => ({ ...row })).sort((a, b) => b[sort] - a[sort]);
    }

    /** Plain data: `{limit, total, summary, entries}`, the errors as text. */
    toJSON() {
        return {
            limit: this._limit, total: this.total, summary: this.summary(),
            entries: this.entries().map((entry) => ({ ...entry, error: entry.error ? String(entry.error.message ?? entry.error) : null })),
        };
    }

    /** Records a graph from now on, its refused calls too. */
    _follow(root) {
        this._roots.set(root, true);
        if (this.dropped) {
            this._offDropped.set(root, root.events.on("event-dropped", ({ detail }) => {
                if (detail?.node) this._push("dropped", detail.node, { ms: 0, reason: detail.reason, message: detail.message });
            }));
        }
        this.onFollow?.(root);
    }

    /** Lets go of a copy that ended; it is asked about again if it runs again. */
    forget(root) {
        if (!this.recording || root === this.graph) return;
        this._offDropped.get(root)?.();
        this._offDropped.delete(root);
        this._roots.delete(root);
    }

    _covers(root) {
        if (root === this.graph) return true;
        if (!root || !this.copies || typeof this.graph.isRunningCopy !== "function") return false;
        let covered = this._roots.get(root);
        if (covered === undefined) {
            covered = !!this.graph.isRunningCopy(root);
            if (covered) this._follow(root);
            // one that does not run yet may still be on its way to become the copy
            else if (root.status === root.constructor.STATUS_RUNNING) this._roots.set(root, false);
        }
        return covered;
    }

    /** before a hook runs; `kind` is undefined for one that is not recorded */
    _begin(kind, owner, args) {
        const covered = this._covers(owner?.graph?.rootGraph ?? owner?.rootGraph);
        if (!covered || !kind || typeof owner.getPath !== "function") return undefined;
        const begun = { order: ++this._begun };
        if (kind === "action") begun.action = args[0];
        if (this._values) begun.values = { param: previewValue(args[kind === "action" ? 1 : 0], this._values), inputs: nodeInputValues(owner, this._values), outputs: null };
        return begun;
    }

    _record(kind, { owner, ms, error }, begun) {
        if (!this._covers(owner?.graph?.rootGraph) || typeof owner.getPath !== "function") return;
        if (begun?.values) begun.values.outputs = nodeOutputValues(owner, this._values);
        this._push(kind, owner, { ms, error, begun });
    }

    _push(kind, node, { ms, error = null, reason, message, begun }) {
        const engine = LiteGraph.ExecutionEngine;
        const path = String(node.getPath());
        const depth = kind === "dropped" ? engine._depth + 1 : engine._depth;
        const start = LiteGraph.getTime() - ms;
        // calls end before their caller: each waits, by depth, for the caller that began before it
        let inside = 0;
        if (kind !== "dropped") {
            for (const child of this._open[depth + 1] ?? []) if (child.start >= start) inside += child.ms;
            this._open.length = Math.min(this._open.length, depth + 1);
            if (depth > 1) (this._open[depth] ??= []).push({ start, ms });
        }
        const selfMs = Math.max(0, ms - inside);
        const entry = {
            seq: ++this.total, kind, path, title: shownTitle(node), type: node.type,
            scope: engine.scopeId, depth, start, ms, selfMs, error,
        };
        if (begun) Object.assign(entry, begun);
        else if (this._order) entry.order = ++this._begun;
        if (reason) entry.reason = reason;
        if (message) entry.message = message;
        this._ring[this._next] = entry;
        this._next = (this._next + 1) % this._limit;

        let row = this._summary.get(path);
        if (!row) this._summary.set(path, row = { path, executions: 0, actions: 0, dropped: 0, errors: 0, ms: 0, selfMs: 0, maxMs: 0, lastMs: 0 });
        row.title = entry.title;
        row.type = entry.type;
        row[kind === "execute" ? "executions" : kind === "action" ? "actions" : "dropped"]++;
        if (error) row.errors++;
        if (kind !== "dropped") {
            row.ms += ms;
            row.selfMs += selfMs;
            row.maxMs = Math.max(row.maxMs, ms);
            row.lastMs = ms;
        }
        this.version++;
    }
}
