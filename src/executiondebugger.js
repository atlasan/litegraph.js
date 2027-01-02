import { LiteGraph } from "./litegraph.js";
import { ExecutionTrace } from "./executiontrace.js";
import { inputValueOf, nodeInputValues, nodeOutputValues, nodePropertyValues, previewValue, shownTitle, slotIndexOf } from "./tracevalues.js";
import { LGraphEventTarget } from "./eventtarget.js";

/**
 * Where the engine asks the debuggers: LiteGraph._debug_gate, set only while one is active, so it costs
 * one null check otherwise. It sits on LiteGraph because several bundles in a page share that object.
 */
function makeDebugGate() {
    const debuggers = new Set();
    return {
        debuggers,
        /** true: a debugger took an event that came from outside, and runs it later or not at all */
        holds(node, run) {
            const root = node.graph?.rootGraph;
            for (const debug of debuggers) if (debug._holds(root, node, run)) return true;
            return false;
        },
        /** true while a debugger has paused this document: its host phases wait like its steps */
        stands(root) {
            for (const debug of debuggers) if (debug._paused.has(root)) return true;
            return false;
        },
        /** the outermost step or event has ended */
        settle() {
            if (LiteGraph._host_frames > 0) return; // runHostFrame asks again at its end
            for (const debug of [...debuggers]) {
                try { debug._settle(); } catch (error) { LiteGraph.log_error("ExecutionDebugger", "pausing failed", error); }
            }
        },
    };
}

/** how a condition compares; below and above are for numbers */
const DEBUG_COMPARISONS = Object.freeze({
    equals: (a, b) => Object.is(a, b) || String(a) === String(b),
    differs: (a, b) => !DEBUG_COMPARISONS.equals(a, b),
    above: (a, b) => a !== null && a !== "" && Number(a) > Number(b),
    below: (a, b) => a !== null && a !== "" && Number(a) < Number(b),
});

/** runs before the handlers of others, so it sees what the node was given */
const DEBUG_HOOK_FIRST = { priority: 1e9 };

const debugEventModes = ["hold", "run", "drop"];

/**
 * Breakpoints for a document, inside subgraphs too, with or without a canvas.
 *
 * ```js
 * const debug = new ExecutionDebugger(graph);
 * debug.addBreakpoint("3:7", { every: 10 });          // LGraphNode.getPath
 * debug.events.on("paused", ({ detail }) => console.log(detail.hit.path, detail.hit.inputs));
 * debug.step();                                       // the next waiting event, or one graph step
 * debug.resume();
 * debug.detach();
 * ```
 *
 * A breakpoint keeps the values a node had, lets the event chain or step it ran in finish, and pauses
 * the graph then. Order and results are those of a run without it. `moment.calls` has what ran, with
 * the values of each call.
 *
 * While it is paused, events from outside (clicks, timers, network) wait: `step()` takes the next
 * one and `resume()` runs them all, in order. The option `events` can let them run or drop them.
 *
 * It watches only while it has an enabled breakpoint or a watch; until then nothing is installed.
 *
 * For hosts: `graph.isRunningCopy` (see ExecutionTrace) lets breakpoints stop the copy that runs, and
 * a function `debugStep()` on a graph replaces the plain step, when a step of the host is more.
 * LiteGraph.runHostFrame makes several calls of a host one frame, which a pause does not split.
 */
export class ExecutionDebugger {

    static EVENT_MODES = Object.freeze(debugEventModes);
    static COMPARISONS = Object.freeze(Object.keys(DEBUG_COMPARISONS));
    static DEFAULTS = Object.freeze({ enabled: true, events: "hold", heldEvents: 1000, values: "all", valueLength: 200, calls: 1000, watchValues: 20, copies: true });
    /** hits kept in `hits` and per pause */
    static MAX_HITS = 100;

    /**
     * @param {object} graph any graph of the document
     * @param {Partial<typeof ExecutionDebugger.DEFAULTS>} [options] see `configure`
     */
    constructor(graph, options = {}) {
        if (!graph?.rootGraph) throw new TypeError("ExecutionDebugger: needs a graph");
        this.graph = graph.rootGraph;
        /** `paused`, `resumed`, `hit`, `changed` (breakpoints and watches), `held` */
        this.events = new LGraphEventTarget(this, (error) => LiteGraph.log_error("ExecutionDebugger", "listener failed", error));
        /** path -> breakpoint */
        this._breakpoints = new Map();
        /** key -> watch */
        this._watches = new Map();
        /** the last hits, also of breakpoints that only log */
        this.hits = [];
        /** what the last pause is about: `{reason: "breakpoint"|"step"|"pause", hit, hits, calls, graph, paused}`, or null while it runs */
        this.moment = null;
        /** grows with every change worth a redraw */
        this.version = 0;
        /** held events: `{graph, node, path, title, run}` */
        this._held = [];
        /** events refused because too many waited, or because their node was gone */
        this.lost = 0;
        /** the documents it paused: this one or a running copy */
        this._paused = new Set();
        /** document -> what is installed in it */
        this._roots = new Map();
        this._hitNow = [];
        this._mark = 0;
        /** pause() was asked for before a graph was there to pause */
        this._pauseNext = false;
        this.options = { ...ExecutionDebugger.DEFAULTS };
        this.trace = new ExecutionTrace(this.graph, { limit: this.options.calls });
        this.trace.order = true;
        this.trace.onFollow = (root) => this._install(root);
        this.configure(options);
    }

    /**
     * - `enabled`: false keeps the breakpoints but stops nowhere
     * - `events`: what happens to events from outside while paused: `hold`, `run` or `drop`
     * - `heldEvents`: the most that wait; later ones are refused and counted in `lost`
     * - `values`: keep the values of `all` calls, or only at `breakpoints`
     * - `valueLength`: characters kept of a text or an object
     * - `calls`: the most calls kept of what ran
     * - `watchValues`: values kept per watch
     * - `copies`: also stop the copies `graph.isRunningCopy` accepts
     */
    configure(options = {}) {
        for (const name of Object.keys(options)) if (!Object.hasOwn(ExecutionDebugger.DEFAULTS, name)) throw new TypeError(`ExecutionDebugger: unknown option "${name}"`);
        const next = { ...this.options, ...options };
        if (!debugEventModes.includes(next.events)) throw new RangeError(`ExecutionDebugger: events must be one of ${debugEventModes.join(", ")}`);
        if (!["all", "breakpoints"].includes(next.values)) throw new RangeError("ExecutionDebugger: values must be all or breakpoints");
        for (const name of ["heldEvents", "valueLength", "calls", "watchValues"]) {
            if (!Number.isInteger(next[name]) || next[name] < 1) throw new RangeError(`ExecutionDebugger: ${name} must be a whole number from 1`);
        }
        const copies = next.copies !== this.options.copies;
        this.options = next;
        if (this.trace.limit !== next.calls) this.trace.limit = next.calls;
        this.trace.values = next.values === "all" ? next.valueLength : 0;
        this.trace.copies = next.copies;
        if (copies && this.active) this._deactivate();
        this._update();
        return this;
    }

    /** true while it watches the document */
    get active() { return !!LiteGraph._debug_gate?.debuggers.has(this); }
    /** true while the document or its running copy stands still because of it */
    get paused() { return this._paused.size > 0; }
    /** the events that wait, the oldest first: `{path, title}` */
    get held() { return this._held.map(({ path, title }) => ({ path, title })); }

    // breakpoints

    /**
     * Adds or changes a breakpoint.
     * @param {string|object} target a node or its path
     * @param {{enabled?: boolean, every?: number, log?: boolean, when?: {input: string, is: string, value: *}|null}} [options]
     *   `every`: stop only every Nth time; `log`: keep the values in `hits` and do not stop; `when`:
     *   only if an input `equals`, `differs` from, or is `above` or `below` a value
     * @returns {object} the breakpoint, `{path, enabled, every, log, when, count}`
     */
    addBreakpoint(target, options = {}) {
        const path = this._pathOf(target);
        const before = this._breakpoints.get(path);
        const point = { path, enabled: true, every: 1, log: false, when: null, count: 0, ...before, ...options };
        if (!Number.isInteger(point.every) || point.every < 1) throw new RangeError("ExecutionDebugger: every must be a whole number from 1");
        if (point.when) {
            const { input, is = "equals", value } = point.when;
            if (typeof input !== "string" || !input) throw new TypeError("ExecutionDebugger: a condition needs the name of an input");
            if (!Object.hasOwn(DEBUG_COMPARISONS, is)) throw new RangeError(`ExecutionDebugger: a condition compares with ${ExecutionDebugger.COMPARISONS.join(", ")}`);
            point.when = { input, is, value };
        } else point.when = null;
        this._breakpoints.set(path, { path, enabled: !!point.enabled, every: point.every, log: !!point.log, when: point.when, count: options.every || options.when ? 0 : point.count });
        this._changed();
        return this.getBreakpoint(path);
    }

    removeBreakpoint(target) {
        if (!this._breakpoints.delete(this._pathOf(target))) return false;
        this._changed();
        return true;
    }

    /** @returns {object|null} a copy; change it with addBreakpoint */
    getBreakpoint(target) {
        const point = this._breakpoints.get(this._pathOf(target));
        return point ? { ...point } : null;
    }

    /** the breakpoints, in the order they were set */
    listBreakpoints() { return [...this._breakpoints.values()].map((point) => ({ ...point })); }

    // watches

    /**
     * Keeps the last values of a slot, taken each time its node runs.
     * @param {string|object} target a node or its path
     * @param {"input"|"output"} side
     * @param {string} slot its name
     */
    addWatch(target, side, slot) {
        if (side !== "input" && side !== "output") throw new RangeError("ExecutionDebugger: a watch is for an input or an output");
        const path = this._pathOf(target), key = `${side} ${slot} ${path}`;
        if (!this._watches.has(key)) {
            this._watches.set(key, { path, side, slot: String(slot), values: [] });
            this._changed();
        }
        return key;
    }

    removeWatch(target, side, slot) {
        if (!this._watches.delete(`${side} ${slot} ${this._pathOf(target)}`)) return false;
        this._changed();
        return true;
    }

    /** `{path, side, slot, values: [{text, value?, count}]}`; equal values in a row are one, with their count */
    listWatches() { return [...this._watches.values()].map((watch) => ({ ...watch, values: watch.values.map((kept) => ({ ...kept })) })); }

    /** What to store: `{breakpoints, watches}` without counts and values. */
    toJSON() {
        return {
            breakpoints: this.listBreakpoints().map(({ path, enabled, every, log, when }) => ({ path, enabled, every, log, when })),
            watches: [...this._watches.values()].map(({ path, side, slot }) => ({ path, side, slot })),
        };
    }

    /** Replaces breakpoints and watches by stored ones; an entry that is not valid is left out. */
    load(data) {
        this._breakpoints.clear();
        this._watches.clear();
        this._loading = true;
        const each = (list, add) => {
            for (const item of Array.isArray(list) ? list : []) {
                try { add(item); } catch (error) { LiteGraph.log_warn("ExecutionDebugger", "a stored entry is left out", error.message); }
            }
        };
        each(data?.breakpoints, ({ path, enabled, every, log, when }) => this.addBreakpoint(path, { enabled: enabled !== false, every: every ?? 1, log: !!log, when: when ?? null }));
        each(data?.watches, ({ path, side, slot }) => this.addWatch(path, side, slot));
        this._loading = false;
        this._changed();
        return this;
    }

    /** Removes all breakpoints and watches. */
    clear() { return this.load(null); }

    // going on

    /**
     * Goes on for one step and pauses again: the event that waits longest, else one step of the
     * graph, or the host's own (`graph.debugStep`).
     * @returns {boolean} false when it was not paused
     */
    step() {
        const [root] = this._paused;
        if (!root || this._stepping || LiteGraph._dispatch_depth > 0 || LiteGraph._host_frames > 0) return false;
        this._mark = this.trace.total;
        this._stepping = root;
        try {
            const item = this._takeHeld();
            if (item) this._release(item);
            else if (typeof root.debugStep === "function") {
                // the host steps its own way, which needs a graph that is not paused
                root.resume();
                try { root.debugStep(); } finally { if (root.status === root.constructor.STATUS_RUNNING) root.pause(); }
            } else root.runStep(1);
        } finally {
            this._stepping = null;
            if (this._paused.has(root)) this._present(root, "step");
            else this._hitNow = []; // the graph stopped
        }
        return true;
    }

    /**
     * Pauses without a breakpoint: now, or after the next step or event when no graph of the document
     * runs yet that it knows of (a copy is found when it first does something).
     * @returns {boolean} false when it is paused already, detached, or called from inside a step or event
     */
    pause() {
        if (this.paused || this._detached || LiteGraph._dispatch_depth > 0 || LiteGraph._host_frames > 0) return false;
        this._pauseNext = true;
        this._update();
        this._pauseRunning();
        return true;
    }

    /**
     * Goes on: the waiting events run first, in order, until one of them stops again. Forgets the
     * moment of a graph that did not run, and a pause() that still waited.
     * @returns {boolean} false when there was nothing to go on from
     */
    resume() {
        if (this._stepping) return false;
        if (!this.paused) {
            if (!this.moment && !this._pauseNext) return false;
            this.moment = null;
            this._pauseNext = false;
            this._update();
            this.version++;
            this.events.dispatch("resumed", { graph: this.graph });
            return true;
        }
        for (const root of [...this._paused]) if (!root.resume()) this._resumed(root);
        return true;
    }

    /** Ends debugging: nothing stays installed, and a graph it had paused goes on. The breakpoints stay listed. */
    detach() {
        this._detached = true;
        this._deactivate();
    }

    /** Debugs again after detach(). */
    attach() {
        this._detached = false;
        this._update();
        return this;
    }

    // inside

    _pathOf(target) {
        const path = typeof target === "string" || typeof target === "number" ? String(target) : target?.getPath?.();
        if (!path) throw new TypeError("ExecutionDebugger: needs a node or its path");
        return String(path);
    }

    _changed() {
        if (this._loading) return;
        this.version++;
        this._update();
        this.events.dispatch("changed", {});
    }

    /** installs or removes what the breakpoints and watches need now */
    _update() {
        // while it is paused it stays, so that removing the last breakpoint does not let the graph go on
        const wanted = !this._detached && (this.paused || this._pauseNext || (this.options.enabled && [...this._breakpoints.values()].some((point) => point.enabled)) || this._watches.size > 0);
        if (!wanted) { if (this.active) this._deactivate(); return; }
        if (!this.active) {
            (LiteGraph._debug_gate ??= makeDebugGate()).debuggers.add(this);
            this.trace.clear();
            this._mark = 0;
            this.trace.start(); // follows the document, and so installs it
        } else for (const root of this._roots.keys()) this._sync(root);
    }

    _deactivate() {
        if (!this.active || this._closing) return;
        // nothing would ever let them go on again; the waiting events run without stopping
        this._closing = true;
        this._stepping = null;
        this._pauseNext = false;
        try { for (const root of [...this._paused]) if (!root.resume()) this._resumed(root); } finally { this._closing = false; }
        LiteGraph._debug_gate.debuggers.delete(this);
        if (!LiteGraph._debug_gate.debuggers.size) LiteGraph._debug_gate = null;
        for (const root of [...this._roots.keys()]) this._uninstall(root);
        this.trace.stop();
        this._hitNow = [];
    }

    /** watches a document: this one, or a copy of it that runs */
    _install(root) {
        if (this._roots.has(root)) return;
        const on = (type, run) => root.events.on(type, run);
        this._roots.set(root, {
            nodes: new Map(),
            offs: [
                on("graph-resumed", () => this._resumed(root)),
                on("graph-stopped", () => this._stopped(root)),
                // undo and edits replace nodes
                on("graph-changed", () => this._sync(root)),
                on("configured", () => this._sync(root)),
            ],
        });
        this._sync(root);
    }

    _uninstall(root) {
        const installed = this._roots.get(root);
        if (!installed) return;
        this._roots.delete(root);
        for (const off of installed.offs) off();
        for (const { offs } of installed.nodes.values()) for (const off of offs) off();
    }

    /** the hooks follow the breakpoints and the nodes that are there now */
    _sync(root) {
        const installed = this._roots.get(root);
        if (!installed) return;
        const wanted = new Set();
        if (this.options.enabled) for (const point of this._breakpoints.values()) if (point.enabled) wanted.add(point.path);
        for (const { path } of this._watches.values()) wanted.add(path);
        for (const [path, { node, offs }] of installed.nodes) {
            if (wanted.has(path) && root.resolvePath(path) === node) continue;
            for (const off of offs) off();
            installed.nodes.delete(path);
        }
        for (const path of wanted) {
            if (installed.nodes.has(path)) continue;
            const node = root.resolvePath(path);
            if (!node) continue; // not there now: an undo may bring it back
            installed.nodes.set(path, { node, offs: [
                node.onHook("onExecute", (info, param) => { this._before(node, path, "execute", null, param); }, DEBUG_HOOK_FIRST),
                node.onHook("onAction", (info, action, param) => { this._before(node, path, "action", action, param); }, DEBUG_HOOK_FIRST),
                node.onHook("onAfterExecuteNode", () => { this._after(node, path, "execute"); }, DEBUG_HOOK_FIRST),
                node.onHook("onAfterActionedNode", () => { this._after(node, path, "action"); }, DEBUG_HOOK_FIRST),
            ] });
        }
    }

    /** a node with a breakpoint or a watch is about to run */
    _before(node, path, kind, action, param) {
        for (const watch of this._watches.values()) if (watch.path === path && watch.side === "input") this._keepWatched(watch, node);
        const point = this.options.enabled && !this._closing ? this._breakpoints.get(path) : null;
        if (!point?.enabled || (point.when && !this._applies(point.when, node))) return;
        if (++point.count % point.every !== 0) return;
        const length = this.options.valueLength;
        const hit = {
            path, title: shownTitle(node), type: node.type, kind, action, count: point.count, log: point.log,
            param: previewValue(param, length), inputs: nodeInputValues(node, length), outputs: null,
            properties: nodePropertyValues(node, length),
            scope: LiteGraph.ExecutionEngine.scopeId, graph: node.graph.rootGraph, order: this.trace.begun,
        };
        this.hits.push(hit);
        if (this.hits.length > ExecutionDebugger.MAX_HITS) this.hits.shift();
        if (!point.log && this._hitNow.length < ExecutionDebugger.MAX_HITS) this._hitNow.push(hit);
        this.version++;
        this.events.dispatch("hit", hit);
    }

    _after(node, path, kind) {
        for (const watch of this._watches.values()) if (watch.path === path && watch.side === "output") this._keepWatched(watch, node);
        for (let i = this.hits.length - 1; i >= 0; i--) {
            const hit = this.hits[i];
            if (hit.path !== path || hit.kind !== kind || hit.outputs || hit.graph !== node.graph?.rootGraph) continue;
            hit.outputs = nodeOutputValues(node, this.options.valueLength);
            break;
        }
    }

    _applies({ input, is, value }, node) {
        const index = slotIndexOf(node.inputs, input);
        return index >= 0 && DEBUG_COMPARISONS[is](inputValueOf(node, index), value);
    }

    _keepWatched(watch, node) {
        const list = (watch.side === "input" ? nodeInputValues : nodeOutputValues)(node, this.options.valueLength);
        const { name: _name, ...kept } = list.find((slot) => slot.name === watch.slot) ?? { text: "(no such slot)" };
        const last = watch.values.at(-1);
        if (last && last.text === kept.text) last.count++;
        else {
            watch.values.push({ ...kept, count: 1 });
            if (watch.values.length > this.options.watchValues) watch.values.splice(0, watch.values.length - this.options.watchValues);
        }
        this.version++;
    }

    _pauseRunning() {
        const root = [...this._roots.keys()].find((graph) => graph.status === graph.constructor.STATUS_RUNNING);
        if (!root) return;
        this._pauseNext = false;
        if (!root.paused) root.pause();
        this._paused.add(root);
        this._present(root, "pause");
    }

    /** the outermost step or event has ended: pauses when a breakpoint was hit in it */
    _settle() {
        if (!this._hitNow.length) {
            if (this._pauseNext) this._pauseRunning();
            if (!this._stepping) this._mark = this.trace.total;
            return;
        }
        if (this._stepping) return; // step() presents what it did when all of it has ended
        for (const root of new Set(this._hitNow.map((hit) => hit.graph))) {
            if (root.status === root.constructor.STATUS_RUNNING) {
                if (!root.paused) root.pause();
                this._paused.add(root);
            }
        }
        this._present(this._hitNow[0].graph, "breakpoint");
    }

    /** says where it stands and what has run since it last went on */
    _present(graph, reason) {
        const hits = this._hitNow;
        this._hitNow = [];
        this._pauseNext = false;
        const since = this._mark ?? 0;
        const calls = this.trace.entries().filter((entry) => entry.seq > since).sort((a, b) => (a.order ?? a.seq) - (b.order ?? b.seq));
        this._mark = this.trace.total;
        this.moment = { reason: hits.length ? "breakpoint" : reason, hit: hits[0] ?? null, hits, calls, graph, paused: this._paused.has(graph) };
        this.version++;
        this.events.dispatch("paused", this.moment);
    }

    _resumed(root) {
        if (this._stepping === root || !this._paused.delete(root)) return;
        if (!this.paused) this.moment = null;
        this._mark = this.trace.total;
        this.version++;
        this.events.dispatch("resumed", { graph: root });
        // in order, until one of them stops again
        while (!this._paused.has(root)) {
            const item = this._takeHeld(root);
            if (!item) break;
            this._release(item);
        }
        if (!this.paused && !this._closing) this._update();
    }

    _stopped(root) {
        this._held = this._held.filter((item) => item.graph !== root);
        const was = this._paused.delete(root);
        if (was && !this.paused) this.moment = null;
        if (root !== this.graph) { // a copy that ended is not kept alive; it is found again if it starts again
            this._uninstall(root);
            this.trace.forget(root);
            for (const hit of this.hits) if (hit.graph === root) hit.graph = null;
        }
        this.version++;
        if (was) this.events.dispatch("resumed", { graph: root });
        if (!this.paused && !this._closing) this._update();
    }

    _holds(root, node, run) {
        if (!this._paused.has(root) || this._stepping === root || this.options.events === "run") return false;
        if (this.options.events === "drop" || this._held.length >= this.options.heldEvents) {
            this.lost++;
            this.version++;
            LiteGraph.ExecutionEngine.drop(node, "paused", { message: `${node.type} ${node.id}: an event came while a debugger had paused the graph` });
            return true;
        }
        this._held.push({ graph: root, node, path: node.getPath(), title: shownTitle(node), run });
        this.version++;
        this.events.dispatch("held", { count: this._held.length });
        return true;
    }

    /** the oldest waiting event whose node is still there */
    _takeHeld(root) {
        for (let i = 0; i < this._held.length;) {
            const item = this._held[i];
            if (root && item.graph !== root) { i++; continue; }
            this._held.splice(i, 1);
            this.version++;
            if (item.node.graph?.rootGraph === item.graph) return item;
            this.lost++;
        }
        return null;
    }

    _release({ node, run }) {
        // the scope of this one event is as it would have been: a call of its own
        node._dispatchEvent(run);
    }
}
