import { LiteGraph } from "./litegraph.js";
import { CallbackHandler, installHooks } from "./callbackhandler.js";
import { LGraphCanvas } from "./lgraphcanvas.js";
import { LLink } from "./llink.js";
import { Reroute } from "./reroute.js";
import { isRerouteNode } from "./reroutenode.js";
import { LGraphEventTarget } from "./eventtarget.js";
import { SubgraphDefs } from "./subgraphdefs.js";
import { PackRegistry } from "./packs.js";
import { ExecutionState } from "./executionstate.js";
import { ExecutionEngine } from "./execution.js";
import { storeDocument } from "./historyshare.js";
import { StepPacer } from "./steppacer.js";
import { GraphLoader } from "./graphloader.js";
import { GraphDiagnostics } from "./diagnostics.js";
import { InvalidData } from "./invaliddata.js";
import { NamedEvents } from "./namedevents.js";

/**
 * LGraph is the class that contain a full graph. We instantiate one and add nodes to it, and then we can run the execution loop.
 * supported callbacks:
    + onNodeAdded: when a new node is added to the graph
    + onNodeRemoved: when a node inside this graph is removed
    + onNodeConnectionChange: some connection has changed in the graph (connected or disconnected)
 */
export class LGraph {

    // default supported types
    static supported_types = ["number", "string", "boolean"];

    static STATUS_STOPPED = 1;
    static STATUS_RUNNING = 2;

    /** top-level document fields modelled by this runtime; any other loaded field is preserved verbatim on serialize */
    /** returned by a `visitNodes` callback: ends the walk */
    static VISIT_STOP = Symbol("LGraph.VISIT_STOP");

    /** runtime fields a host sets (host context, clock, faults): never read from a document */
    static HOST_RUNTIME_FIELDS = Object.freeze(["host", "_host", "_clock", "_hosted", "_faults", "_paused", "_step_now", "_step_time", "_stop_reason", "_diagnostics",
        // state that says who is acting on the graph: a document cannot claim it (node profiles)
        "status", "_subgraph_node", "_configuring", "_configureReason", "_clearing", "_removingNodes", "_transaction", "_order_held", "_order_stale", "_pacer"]);

    static serialized_fields = ["id", "revision", "state", "last_node_id", "last_link_id", "links", "config", "extra", "version", "litegraph_version", "litegraph_modes"];

    /** Node types whose unmarked documents need an explicit NBC-4/5 import choice. */
    static compatibilityNodeTypes = Object.freeze(["network/websocket", "network/webrtc", "logic/selector", "objects/get_property", "graphics/image"]);

    /** Validate a saved semantic marker. Execution/schema versions do not select this policy. */
    static compatibilityMarker(marker) {
        if (!marker || typeof marker !== "object" || Array.isArray(marker) ||
            Object.keys(marker).some(key => key !== "version" && key !== "profile") ||
            marker.version !== 1 || !["legacy", "current"].includes(marker.profile)) {
            const error = new Error("Unsupported compatibility marker; expected version 1 and legacy/current profile");
            error.code = "compatibility-invalid";
            throw error;
        }
        return { version: 1, profile: marker.profile };
    }

    /** Pure metadata migration; never rewires or changes IDs, ports, positions or the input. */
    static prepareCompatibility(data, options = {}) {
        if (!data || typeof data !== "object") return data;
        let choice = options.compatibilityProfile;
        if (choice !== undefined) choice = LGraph.compatibilityMarker({ version: 1, profile: choice }).profile;
        const ambiguous = [];
        const active = new Set();
        const visit = (doc, inherited, path, write) => {
            if (!doc || typeof doc !== "object") return doc;
            if (active.has(doc)) throw new Error("Cyclic graph compatibility document");
            active.add(doc);
            try {
                const marker = doc.config?.litegraph_compatibility;
                const profile = marker === undefined ? inherited : LGraph.compatibilityMarker(marker).profile;
                const out = write ? { ...doc, config: { ...doc.config, litegraph_compatibility: { version: 1, profile: profile ?? "current" } } } : doc;
                if (Array.isArray(doc.nodes)) {
                    const nodes = doc.nodes.map((node, index) => {
                        if (!node || typeof node !== "object") return node;
                        const affected = LGraph.compatibilityNodeTypes.includes(node.type);
                        const own = node.litegraph_compatibility === undefined ? undefined : LGraph.compatibilityMarker(node.litegraph_compatibility);
                        if (affected && !own && !profile) ambiguous.push(`${path}.nodes[${index}]`);
                        if (!write) { if (node.subgraph) visit(node.subgraph, profile, `${path}.nodes[${index}].subgraph`, false); return node; }
                        const copy = { ...node };
                        if (own) copy.litegraph_compatibility = own;
                        else if (affected) copy.litegraph_compatibility = { version: 1, profile: profile ?? "current" };
                        if (node.subgraph) copy.subgraph = visit(node.subgraph, profile, `${path}.nodes[${index}].subgraph`, true);
                        return copy;
                    });
                    if (write) out.nodes = nodes;
                }
                if (Array.isArray(doc.definitions?.subgraphs)) {
                    const definitions = doc.definitions.subgraphs.map((definition, index) => visit(definition, profile, `${path}.definitions.subgraphs[${index}]`, write));
                    if (write) out.definitions = { ...doc.definitions, subgraphs: definitions };
                }
                return out;
            } finally { active.delete(doc); }
        };
        visit(data, choice, "$", false);
        if (ambiguous.length) {
            const request = { code: "compatibility-required", profiles: ["legacy", "current"], paths: [...ambiguous] };
            choice = options.resolve?.(request);
            if (choice == null) {
                const error = new Error("Choose legacy (pre-node-base) or current (checkpoint) compatibility for this unmarked import");
                Object.assign(error, request);
                throw error;
            }
            choice = LGraph.compatibilityMarker({ version: 1, profile: choice }).profile;
        }
        return visit(data, choice, "$", true);
    }

    /** Effective default for this document; explicit node markers take precedence. */
    getCompatibilityProfile() {
        return this.config?.litegraph_compatibility === undefined ? "current" : LGraph.compatibilityMarker(this.config.litegraph_compatibility).profile;
    }

    /** Release node-owned resources, including disabled descendants, without clearing saved nodes.
     * Stop is a separate operation. Asynchronous owners are tracked by whenIdle even if another throws.
     */
    releaseResources() {
        const visited = new Set();
        const release = graph => {
            if (visited.has(graph)) return;
            visited.add(graph);
            const errors = [];
            for (const node of graph._nodes ?? []) {
                try { graph._trackCleanup(node._releaseResources?.()); }
                catch (error) { errors.push(error); }
                if (node.subgraph) {
                    try { release(node.subgraph); }
                    catch (error) { errors.push(error); }
                    graph._trackCleanup(node.subgraph.whenIdle());
                }
            }
            if (errors.length === 1) throw errors[0];
            if (errors.length) throw new AggregateError(errors, "Graph resource cleanup failed");
        };
        release(this);
        return this.whenIdle();
    }

    /** fresh id counters; last_node_id/last_link_id are accessors over these */
    static createState() {
        return { lastNodeId: 0, lastLinkId: 0, lastGroupId: 0, lastRerouteId: 0 };
    }

    /**
     * Typed graph events: configuring (cancelable), configured, node-added, node-removed,
     * changed, reroute-added, reroute-removed, link-connected, link-removed,
     * node-property-changed, widget-changed, execution-step, node-error. See LGraphEventTarget.
     */
    get events() {
        return this._events ??= new LGraphEventTarget(this, (error, event) =>
            LiteGraph.log_error("lgraph", "event listener failed", event.type, error));
    }

    /**
     * The document's diagnostics store (C4, GraphDiagnostics): one per root graph, created on first
     * read; an inner graph returns its root's. Until then nothing is collected.
     */
    get diagnostics() {
        const root = this.rootGraph;
        return root._diagnostics ??= new GraphDiagnostics(root);
    }

    /** dispatch only when someone listens (no allocation otherwise) */
    _emit(type, detail, options) {
        let recorded = false;
        if (options && "recorded" in options) {
            recorded = !!options.recorded;
            const { recorded: _ignored, ...rest } = options;
            options = Object.keys(rest).length ? rest : undefined;
        }
        const kind = recorded ? null : LGraph.CHANGE_KINDS[type];
        if (kind) {
            (this._pendingChangeKinds ??= new Set()).add(kind);
            // a change no history entry records (e.g. node.connect from code) is reported once, after the current task step
            if (!this._transaction && !this.isConfiguring) this._scheduleChangeFlush();
        }
        return this._events?.has(type) ? this._events.dispatch(type, detail, options) : null;
    }

    /** typed events that say what kind of change the next `graph-changed` reports */
    static CHANGE_KINDS = Object.freeze({
        "node-added": "node-added",
        "node-removed": "node-removed",
        "link-connected": "link",
        "link-removed": "link",
        "node-property-changed": "property",
        "widget-changed": "widget",
        "reroute-added": "reroute",
        "reroute-removed": "reroute",
        "node-replaced": "node-replaced",
        "subgraph-definition-changed": "subgraph",
        "subgraph-forked": "subgraph",
    });

    /** the kind of a change named only by its history action (moves, groups, ...) */
    static _kindOfAction(action) {
        const name = String(action ?? "").toLowerCase();
        if (/group/.test(name)) return "group";
        if (/reroute/.test(name)) return "reroute";
        if (/subgraph|definition|component/.test(name)) return "subgraph";
        if (/move|resize|align|arrange|layout|pos|size|collapse|pin/.test(name)) return "layout";
        if (/link|connect/.test(name)) return "link";
        if (/propert/.test(name)) return "property";
        if (/widget/.test(name)) return "widget";
        if (/add|paste|insert|clone/.test(name)) return "node-added";
        if (/remove|delete/.test(name)) return "node-removed";
        return "other";
    }

    /**
     * Reports one recorded change (one per transaction) as `graph-changed {kind, kinds, action,
     * revision, graph}` on this graph and, from a subgraph, on the root graph too, then updates
     * the modified state.
     */
    /** notes the kind of a change about to be recorded (so the event after it is not reported again) */
    _markChange(kind) {
        (this._pendingChangeKinds ??= new Set()).add(kind);
    }

    _scheduleChangeFlush() {
        if (this._changeFlushQueued) return;
        this._changeFlushQueued = true;
        queueMicrotask(() => {
            this._changeFlushQueued = false;
            if (!this._pendingChangeKinds?.size || this._transaction || this.isConfiguring) return;
            this._reportChange(null, { untracked: true });
        });
    }

    _reportChange(action, { untracked = false } = {}) {
        const kinds = this._pendingChangeKinds?.size ? [...this._pendingChangeKinds] : [LGraph._kindOfAction(action)];
        this._pendingChangeKinds = null;
        if (untracked) (this.rootGraph ?? this)._modifiedExtra = true;
        const detail = { kind: kinds[0], kinds, action: action ?? "", revision: this.revision, graph: this };
        this._emit("graph-changed", detail);
        const root = this.rootGraph;
        if (root && root !== this) {
            root._emit("graph-changed", { ...detail, kind: "subgraph", kinds: ["subgraph", ...kinds.filter((k) => k !== "subgraph")] });
            root._modifiedExtra = true;
            root._updateModified();
        } else {
            this._updateModified();
        }
    }

    /** true when the document changed since it was loaded or last marked saved (markSaved) */
    get isModified() {
        return (this._savedRevision ?? 0) !== this.revision || !!this._modifiedExtra;
    }

    /** Marks the current state as saved: isModified becomes false (emits modified-changed). */
    markSaved() {
        this._savedRevision = this.revision;
        this._modifiedExtra = false;
        this._updateModified();
    }

    /** Marks the document as modified without a recorded change (e.g. a restored draft). */
    markModified() {
        this._modifiedExtra = true;
        this._updateModified();
    }

    _updateModified() {
        const modified = this.isModified;
        if (modified === !!this._lastModified) return;
        this._lastModified = modified;
        this._emit("modified-changed", { modified });
    }

    // ---- execution state (protocol: ExecutionState) ---------------------------------------

    /**
     * Sets a node's execution state and, when someone listens on the root graph, emits it as
     * `execution-state {message, node}`.
     * @param {object} node - a node of this graph
     * @param {string} kind - "status", "progress", "error" or "reset"
     * @param {object} [fields] - status, value, max, message
     */
    reportExecutionState(node, kind, fields = {}) {
        const root = this.rootGraph ?? this;
        const listening = !!root._events?.has("execution-state");
        const message = ExecutionState.create(kind, listening ? (node?.getPath?.() ?? null) : null, fields);
        if (node) ExecutionState.applyToNode(node, message);
        else if (kind === "reset") ExecutionState.clear(root);
        if (listening) root._emit("execution-state", { message, node: node ?? null });
        return message;
    }

    /**
     * Applies an execution-state message received from elsewhere (the runner): the node at its
     * path gets the state, and the root graph emits `execution-state {message, node, remote: true}`.
     * @returns {object|null} the node changed (the root graph for a full reset), or null
     */
    applyExecutionState(message) {
        const target = ExecutionState.apply(this, message);
        if (target) (this.rootGraph ?? this)._emit("execution-state", { message, node: target === (this.rootGraph ?? this) ? null : target, remote: true });
        return target;
    }

    get last_node_id() { return this.state.lastNodeId; }
    set last_node_id(value) { this.state.lastNodeId = value; }
    get last_link_id() { return this.state.lastLinkId; }
    set last_link_id(value) { this.state.lastLinkId = value; }

    /** highest of `current` and every finite numeric id (uuids and other strings are ignored) */
    static _maxNumericId(current, ids) {
        let max = Number.isFinite(current) ? current : 0;
        for (const id of ids) {
            if (typeof id === "number" && Number.isFinite(id) && id > max) max = id;
        }
        return max;
    }

    /**
     * @constructor
     * @param {Object} o data from previous serialization [optional]} o
     */
    constructor(o) {
        LiteGraph.log_debug("Graph created",o);
        this.list_of_graphcanvas = null;

        /** document identity (uuid); kept by serialize/configure */
        this.id = LiteGraph.uuidv4();
        /** number of saved changes to this document */
        this.revision = 0;

        // fields a document brings: V8 keeps an object fast to read only while its fields are not added by
        // computed name, as configure() does
        this.version = undefined;
        this.litegraph_version = undefined;
        this.litegraph_modes = undefined;

        this.clear();

        if (o) {
            this.configure(o);
        }
        
        CallbackHandler.fireHookThenEvent(LiteGraph, "on_lgraph_construct", [this], LiteGraph, "graph-created", { graph: this });
    }

    /**
     * Gets the supported types of the LGraph class, falling back to the default supported types if not defined for the instance.
     * @returns {Array} An array of supported types for the LGraph class.
     */
    getSupportedTypes() {
        return this.supported_types ?? LGraph.supported_types;
    }

    /** Retire replaced nodes and indexes without resetting the owning graph's settings or clock. */
    _retireNodes() {
        const errors = [];
        const wasClearing = this._clearing;
        this._clearing = true;
        try {
            this._nodes?.slice().forEach((node) => {
                try {
                    node.processCallbackHandlers("onRemoved", { def_cb: node.onRemoved, on_result: (value) => this._trackCleanup(value) }, this);
                } catch (error) {
                    errors.push(error);
                } finally {
                    if (node.subgraph) this._trackCleanup(node.subgraph.whenIdle());
                    node.graph = null;
                    node._waiting_actions = [];
                    node.inputs?.forEach((input) => { input.link = null; });
                    node.outputs?.forEach((output) => { output.links = null; });
                }
            });
            this._nodes = [];
            this._nodes_by_id = {};
            this._nodes_in_order = [];
            this._nodes_executable = null;
            this._notifyReadinessChange();
            return errors;
        } finally { this._clearing = wasClearing; }
    }

    /**
     * Removes all nodes from this graph
     * @method clear
     */
    clear() {
        if (this._clearing) return;
        if (LiteGraph.profiles?.active && this._nodes?.length && !LiteGraph.profiles.permits("delete", this)) return;
        this._clearing = true;
        const errors = [];
        try { this.stop(); } catch (error) { errors.push(error); }
        this.status = LGraph.STATUS_STOPPED;

        this.state = LGraph.createState(); // also resets last_node_id / last_link_id
        /** subgraph definitions by id (meaningful on the root graph; see rootGraph) */
        this.subgraphs = new Map();

        // drop document fields kept from a previous configure
        for (const key in this._foreign_fields ?? {}) delete this[key];
        this._foreign_fields = {};

        this._version = -1; // used to detect changes

        errors.push(...this._retireNodes());
        this._groups?.forEach((group) => { group.graph = null; });

        // other scene stuff
        this._groups = [];

        // links
        this.links = {}; // container with all the links
        this.reroutes = new Map(); // id -> Reroute (points links are routed through)
        /** floating links: reroute chains left attached to one end (ComfyUI 0.4 floatingLinks); id -> link */
        this.floating_links = new Map();
        this._floating_links_field = false; // the loaded document had a floatingLinks field

        // iterations
        this.iteration = 0;

        // custom data
        this.config = {};
        this.configApplyDefaults();
        // a new document runs under the default model; a loaded one under its config.execution (absent: legacy)
        this._execution_from_document = false;

        this.vars = {};
        this.extra = {}; // to store custom data

        // timing
        this.globaltime = 0;
        this.runningtime = 0;
        this.fixedtime = 0;
        this.fixedtime_lapse = 0.01;
        this.elapsed_time = 0.01;
        this.last_update_time = 0;
        this.starttime = 0;

        this.catch_errors = true;
        
        // savings
        this.history = {
            actionHistory: [],
            actionHistoryVersions: [],
            actionHistoryPtr: 0,
        };

        this.nodes_executing = [];
        this.nodes_actioning = [];
        this.node_ancestorsCalculated = [];
        this.nodes_executedAction = [];

        // subgraph_data
        this.inputs = {};
        this.outputs = {};

        this.ancestorsCall = false;
        this.initialization_error = null;
        this._clearing = false;
        // A pending property/widget flush belongs to the discarded document.
        this._pendingChangeKinds = null;
        // Notification failures must not prevent the remaining cleanup notifications.
        try { this.change(); } catch (error) { errors.push(error); }
        try { this.sendActionToCanvas("clear"); } catch (error) { errors.push(error); }
        if (errors.length === 1) throw errors[0];
        if (errors.length) throw new AggregateError(errors, "Graph cleanup failed");
    }

    /**
    * Apply config values to LGraph config object
    * @method configApply
     * @param {object} opts options to merge
    */
    configApply(opts) {
        /*
        align_to_grid
        links_ontop
        */
        this.config = Object.assign(this.config,opts);
    }

    /**
    * Apply config values to LGraph config object
    * @method configApply
     * @param {object} opts options to merge
    */
    configApplyDefaults() {
        var opts = LiteGraph.graphDefaultConfig;
        this.configApply(opts);
    }

    /**
     * Attach Canvas to this graph
     * @method attachCanvas
     * @param {GraphCanvas} graph_canvas
     */
    attachCanvas(graphcanvas) {
        // another copy of the library (e.g. the editor page loads both the bundle and src/) still has a canvas
        const isCanvas = (typeof LGraphCanvas !== "undefined" && graphcanvas instanceof LGraphCanvas) || (LiteGraph.LGraphCanvas && graphcanvas instanceof LiteGraph.LGraphCanvas)
            || (typeof graphcanvas?.setGraph === "function" && typeof graphcanvas?.draw === "function" && graphcanvas?.ds);
        if (!isCanvas) {
            throw new Error("attachCanvas expects a LiteGraph.LGraphCanvas instance");
        }
        const previous = graphcanvas.graph ?? null;
        if (previous && previous !== this) {
            LiteGraph.log_debug("lgraph","attachCanvas","detaching previous");
            graphcanvas.graph.detachCanvas(graphcanvas);
        }

        graphcanvas.graph = this;
        this.list_of_graphcanvas ??= [];
        var pos = this.list_of_graphcanvas.indexOf(graphcanvas);
        if (pos == -1) {
            LiteGraph.log_debug("lgraph","attachCanvas","attaching canvas");
            this.list_of_graphcanvas.push(graphcanvas);
        }else{
            LiteGraph.log_debug("lgraph","attachCanvas","canvas was already attached");
        }
        if (previous !== this) graphcanvas._emit?.("canvas-graph-changed", { graph: this, previous });
    }

    /**
     * Detach Canvas from this graph
     * @method detachCanvas
     * @param {GraphCanvas} graph_canvas
     */
    detachCanvas(graphcanvas) {
        if (!this.list_of_graphcanvas) {
            return;
        }
        var pos = this.list_of_graphcanvas.indexOf(graphcanvas);
        if (pos == -1) {
            return;
        }
        // graphcanvas.graph = null; // ?!
        LiteGraph.log_debug("lgraph","detachCanvas",pos,this.list_of_graphcanvas,this);
        this.list_of_graphcanvas.splice(pos, 1);
    }

    getCanvas(){
        if (!this.list_of_graphcanvas) {
            return;
        }
        return this.list_of_graphcanvas[0];
    }

    /** Whether any node or nested graph is loading or failed initialization. */
    hasPendingInitialization() {
        return this._nodes.some((node) => node.initialization_state === "loading" ||
            node.initialization_error || node.subgraph?.hasPendingInitialization());
    }

    _notifyReadinessChange() {
        this._readinessVersion = (this._readinessVersion || 0) + 1;
        this._readinessWaiters?.forEach((resolve) => resolve());
        this._readinessWaiters?.clear();
    }

    /** Wait for the current graph's dependencies; detached nodes keep their own readiness. */
    async whenReady() {
        for (;;) {
            const nodes = this._nodes.slice();
            if (!nodes.length) return this;
            const version = this._readinessVersion;
            let changed;
            const mutation = new Promise((resolve) => {
                changed = resolve;
                (this._readinessWaiters ??= new Set()).add(resolve);
            });
            const ready = Promise.all(nodes.map(async (node) => {
                try {
                    await node.ready;
                    if (node.graph !== this) return;
                    if (node.initialization_error) throw node.initialization_error;
                    if (node.subgraph) await node.subgraph.whenReady();
                } catch (error) {
                    if (node.graph === this) throw error;
                }
            }));
            try { await Promise.race([ready, mutation]); }
            finally { this._readinessWaiters.delete(changed); }
            if (this._readinessVersion === version) return this;
        }
    }

    startAsync(interval = 0, options) {
        if (this.getExecutionBlockReason()) return Promise.resolve(false);
        if (this._pending_start) return this._pending_start.promise;
        const request = {};
        this._pending_start = request;
        request.promise = this.whenIdle().then(() => this.whenReady()).then(async () => {
            while (this._pending_start === request) {
                if (this._cleanupWait || this._pendingCleanup?.size) await this.whenIdle();
                else if (this.hasPendingInitialization()) await this.whenReady();
                else {
                    request.starting = true;
                    this.start(interval, options);
                    return this.status === LGraph.STATUS_RUNNING;
                }
            }
            return false;
        }).catch((error) => {
            if (this._pending_start !== request && !request.starting) return false;
            this.initialization_error = error;
            throw error;
        }).finally(() => {
            if (this._pending_start === request) this._pending_start = null;
        });
        request.promise.catch((error) => LiteGraph.log_error("Graph initialization failed", error));
        return request.promise;
    }

    /**
     * Start when ready. With manual scheduling the host drives frames with runStep().
     * @param {number} [interval] milliseconds between two steps; 0 steps on every animation frame, or as often as timers fire
     * @param {{manual?: boolean, rate?: number|"max"|"auto"}} [options] rate: steps per second instead of an interval (see StepPacer)
     */
    start(interval = 0, { manual = false, rate } = {}) {
        if (this.getExecutionBlockReason()) return;
        if (this.status === LGraph.STATUS_RUNNING) return;
        if (this.hasPendingInitialization() || this._pendingCleanup?.size || this._cleanupWait) return this.startAsync(interval, { manual, rate });
        this.initialization_error = null;
        // a restart clears the faults the isolate policy set (A4)
        if (this._faults?.size) this.clearFaults();
        if (!this._subgraph_node) InvalidData.clearGraph(this);
        // and the runtime diagnostics of the last run (C4)
        this._diagnostics?._started();

        this.status = LGraph.STATUS_RUNNING;
        try {
            this.processCallbackHandlers("onPlayEvent",{
                def_cb: this.onPlayEvent
            });
            // every node that can run gets onStart, not only ALWAYS nodes (B10)
            this.sendEventToAllNodes("onStart", undefined, [LiteGraph.ALWAYS, LiteGraph.ON_EVENT, LiteGraph.ON_TRIGGER, LiteGraph.ON_REQUEST]);
        } catch (error) {
            try { this.stop(); } catch (cleanupError) { LiteGraph.log_error("Graph start cleanup failed", cleanupError); }
            throw error;
        }
        if (this.status !== LGraph.STATUS_RUNNING) return;

        this.starttime = this.now();
        this.last_update_time = this.starttime;
        this._shareTiming();
        if (!this._subgraph_node) this.reportExecutionState(null, "reset");
        if (manual) return;

        if (rate != null) {
            this._pacer = new StepPacer(() => {
                if (this._paused) return;
                this.processCallbackHandlers("onBeforeStep", { def_cb: this.onBeforeStep });
                this.runStep(1, !this.catch_errors);
                this.processCallbackHandlers("onAfterStep", { def_cb: this.onAfterStep });
            }, this._resolveRate(rate));
            this._pacer.start();
            return;
        }

        const onAnimationFrame = () => {
            if (this.execution_timer_id !== -1) {
                return;
            }
            window.requestAnimationFrame(onAnimationFrame);
            if (this._paused) return;
            this.processCallbackHandlers("onBeforeStep",{
                def_cb: this.onBeforeStep
            });
            this.runStep(1, !this.catch_errors);
            this.processCallbackHandlers("onAfterStep",{
                def_cb: this.onAfterStep
            });
        };

        if (interval === 0 && typeof window === "object" && window.requestAnimationFrame) {
            this.execution_timer_id = -1;
            onAnimationFrame();
        } else {
            this.execution_timer_id = setInterval(() => {
                if (this._paused) return;
                this.processCallbackHandlers("onBeforeStep",{
                    def_cb: this.onBeforeStep
                });
                this.runStep(1, !this.catch_errors);
                this.processCallbackHandlers("onAfterStep",{
                    def_cb: this.onAfterStep
                });
            }, interval);
        }
    }

    _resolveRate(rate) {
        const wanted = StepPacer.normalize(rate);
        return wanted === "auto" ? StepPacer.rateFor(this) : wanted;
    }

    /** the steps per second of a graph started with a `rate` ("max": as often as timers fire); null otherwise */
    get step_rate() { return this._pacer?.rate ?? null; }

    /**
     * Changes the rate of a running graph that was started with one; "auto" looks at the nodes again.
     * @param {number|"max"|"auto"} rate
     * @returns {number|"max"|null} the rate it runs at; null, and nothing changes, when it was started without one
     */
    setStepRate(rate) {
        const resolved = this._resolveRate(rate);
        if (this._pacer) this._pacer.rate = resolved;
        return this.step_rate;
    }

    /**
     * Reports a node error: `node-error {error, node, path}` on this graph and an `error` execution
     * state on the failing node. The innermost failing node travels with the error (`error.node`,
     * set by doExecute and actionDo), so outer graphs report it with its path. Used by `runStep`
     * and by event entry points outside a step.
     */
    _reportNodeError(error, { policy, phase } = {}) {
        const failing = this._failingNode(error);
        this._emit("node-error", { error, node: failing, path: failing?.getPath() ?? null, policy: policy ?? (error?.stops_graph ? "stop" : this.getErrorPolicy()), phase: phase ?? null });
        if (failing?.graph && failing.execution_state?.status !== "error") {
            failing.graph.reportExecutionState(failing, "error", { message: error?.message ?? String(error) });
        }
    }

    /** clears queued (deferred) actions here and in inner graphs */
    _dropQueuedActions() {
        for (const node of this._nodes) {
            if (node._waiting_actions?.length) node._waiting_actions = [];
            node._stopped_queue_reported = false;
            if (node.subgraph && node.subgraph !== this) node.subgraph._dropQueuedActions();
        }
    }

    /** gives the inner graphs of subgraph and function nodes this graph's clock origin (B13) */
    _shareTiming() {
        for (const node of this._nodes) {
            const inner = node.subgraph;
            if (!inner || inner === this) continue;
            inner.starttime = this.starttime;
            inner.last_update_time = this.last_update_time;
            inner._shareTiming();
        }
    }

    // ---- host runtime contract (A1 clock, A3 host, A4 error policy, A6 traversal, A2 phases) ----

    /**
     * Sets the clock this graph and its inner graphs read (A1): an object with `now()` returning
     * milliseconds, like `LiteGraph.getTime`. `null` goes back to `LiteGraph.getTime`. Not saved.
     * @param {{now: () => number}|null} clock
     * @returns {this}
     */
    setClock(clock) {
        if (clock != null && typeof clock.now !== "function") throw new TypeError("graph.setClock: the clock needs a now() method returning milliseconds");
        this._clock = clock ?? null;
        return this;
    }

    /** @returns {{now: () => number}|null} the clock set on this graph or the nearest outer graph, or null (LiteGraph.getTime) */
    getClock() {
        for (let graph = this; graph; graph = graph._subgraph_node?.graph) {
            if (graph._clock) return graph._clock;
        }
        return null;
    }

    /** @returns {number} the current time of this graph's clock, in milliseconds (`LiteGraph.getTime()` without one) */
    now() {
        const clock = this.getClock();
        return clock ? clock.now() : LiteGraph.getTime();
    }

    /**
     * Runs one step on host timing (A1), as one frame of the execution loop: `onBeforeStep`,
     * `runStep`, `onAfterStep`. Every inner graph reads the same timing: `elapsed_time` is `dt`,
     * `globaltime` (`getTime()`) is `time` and `fixedtime_lapse` is `fixed_dt`. Nothing global is
     * written. Without `dt`, the time since the previous step on this graph's clock; without
     * `time`, the previous step's time plus `dt`.
     * @param {{dt?: number, time?: number, fixed_dt?: number}} [timing] - seconds
     * @returns {boolean} true when the graph is still running after the step
     */
    step(options) {
        if (this._paused) return true;
        const timing = this._beginStep(options);
        const outer = this._hosted;
        this._hosted = timing;
        try {
            this.processCallbackHandlers("onBeforeStep", { def_cb: this.onBeforeStep });
            this.runStep(1, !this.catch_errors);
            this.processCallbackHandlers("onAfterStep", { def_cb: this.onAfterStep });
        } finally {
            this._hosted = outer;
        }
        return this.status === LGraph.STATUS_RUNNING;
    }

    /** the timing of a host step, set on this graph and its inner graphs (also used by the compile entry) */
    _beginStep({ dt, time, fixed_dt } = {}) {
        const now = this.now();
        if (dt == null) dt = this._step_now != null ? Math.max(0, (now - this._step_now) * 0.001) : 0;
        if (typeof dt !== "number" || !Number.isFinite(dt) || dt < 0) throw new TypeError("graph.step: dt must be a finite number of seconds, 0 or more");
        if (time == null) time = (this._step_time ?? 0) + dt;
        if (typeof time !== "number" || !Number.isFinite(time)) throw new TypeError("graph.step: time must be a finite number of seconds");
        fixed_dt ??= this.fixedtime_lapse;
        const timing = { dt, time, fixed_dt };
        this._step_now = now;
        this._step_time = time;
        this._applyStepTiming(timing, 0);
        return timing;
    }

    /** @returns {object[]} the nodes faulted under the isolate policy, in this document (A4) */
    getFaultedNodes() {
        const faults = this.rootGraph._faults;
        return faults ? [...faults].filter((node) => node.graph && node._fault) : [];
    }

    /** clears every fault the isolate policy set in this document (`start` does it too) */
    clearFaults() {
        const faults = this.rootGraph._faults;
        if (!faults) return 0;
        const nodes = [...faults];
        for (const node of nodes) node.clearFault();
        faults.clear();
        return nodes.length;
    }

    /** gives this graph and its inner graphs a host step's timing (read by event chains outside their step) */
    _applyStepTiming(timing, depth) {
        this.globaltime = timing.time;
        this.elapsed_time = timing.dt;
        this.fixedtime_lapse = timing.fixed_dt;
        this.last_update_time = this._step_now ?? this.last_update_time;
        if (depth >= (LiteGraph.subgraph_max_depth ?? 32)) return;
        for (const node of this._nodes) {
            const inner = node.subgraph;
            if (inner && inner !== this) inner._applyStepTiming(timing, depth + 1);
        }
    }

    /**
     * The host's own context (A3): any value, set on the root graph and read through by its inner
     * graphs (an inner graph may set its own). Runtime only: never saved, refused by `configure` and
     * the loader. Nodes read it with `node.getHost()`.
     */
    get host() {
        for (let graph = this; graph; graph = graph._subgraph_node?.graph) {
            if (graph._host !== undefined) return graph._host;
        }
        return null;
    }

    set host(value) {
        this._host = value ?? undefined;
    }

    /**
     * The document's error policy (A4), from the root graph's `config.on_error`:
     * `"stop"` (default: a node error stops the graph), `"isolate"` (the node is faulted and
     * skipped until `node.clearFault()` or the next start; the rest keeps running) or `"continue"`
     * (the error is reported and the node keeps running).
     * @returns {"stop"|"isolate"|"continue"}
     */
    getErrorPolicy() {
        const policy = this.rootGraph.config?.on_error;
        return policy === "isolate" || policy === "continue" ? policy : "stop";
    }

    /**
     * What the nodes of this document do with data they cannot use, unless they choose themselves
     * (see InvalidData): the root graph's `config.on_invalid_data`, within what the host allows.
     * @returns {"recover"|"fallback"|"stop"}
     */
    getInvalidDataPolicy() {
        return InvalidData.policyOf(this);
    }

    /** @returns {object[]} the nodes of this document that have invalid data now (`node.getInvalidData()`) */
    getInvalidDataNodes() {
        return InvalidData.nodesOf(this);
    }

    /** the node an error names (the innermost failing node), or null */
    _failingNode(error) {
        return typeof error?.node?.getPath === "function" ? error.node : null;
    }

    /**
     * A node error under the `isolate` or `continue` policy: reports `node-error {policy, phase}` on
     * the root graph and, under `isolate`, faults the node. Called where the error leaves the node.
     * @returns {boolean} false under `stop` (the caller rethrows, as before)
     */
    _handleNodeError(error, node, phase) {
        const root = this.rootGraph;
        const policy = root.getErrorPolicy();
        if (policy === "stop" || error?.stops_graph) return false;
        if (error && typeof error === "object" && !error.node) {
            try { error.node = node; } catch { /* a frozen error keeps its fields */ }
        }
        if (policy === "isolate") node._setFault(error, phase);
        try { root._reportNodeError(error, { policy, phase }); }
        catch (reportError) { LiteGraph.log_error("lgraph", "node error report failed", reportError); }
        return true;
    }

    /**
     * Visits the nodes of this graph (A6), and of inner graphs by `descend`:
     * `"none"` (default), `"instances"` (subgraph instances, not `graph/function` bodies, which run
     * only when called) or `"all"`. `fn(node, graph, depth)` returning `false` skips that node's
     * inner graph; returning `LGraph.VISIT_STOP` ends the walk. Nodes whose mode is in `skip_modes`
     * are not visited, nor their inner graphs.
     * @param {(node: object, graph: LGraph, depth: number) => unknown} fn
     * @param {{descend?: "none"|"instances"|"all", skip_modes?: number[]}} [options]
     * @returns {boolean} false when the walk was ended by `LGraph.VISIT_STOP`
     */
    visitNodes(fn, { descend = "none", skip_modes = null } = {}) {
        if (typeof fn !== "function") throw new TypeError("graph.visitNodes: a function is required");
        const all = descend === "all";
        const enter = all || descend === "instances";
        const limit = LiteGraph.subgraph_max_depth ?? 32;
        const visit = (graph, depth) => {
            const nodes = graph._nodes;
            for (let index = 0; index < nodes.length; index++) {
                const node = nodes[index];
                if (skip_modes && skip_modes.includes(node.mode)) continue;
                const result = fn(node, graph, depth);
                if (result === LGraph.VISIT_STOP) return false;
                if (!enter || result === false) continue;
                const inner = node.subgraph;
                if (!inner || inner === graph || depth >= limit) continue;
                if (!all && node.constructor?.runsOnCall) continue;
                if (!visit(inner, depth + 1)) return false;
            }
            return true;
        };
        return visit(this, 0);
    }

    /**
     * Runs a registered phase (A2, `LiteGraph.registerPhase`): every node that declares it in
     * `def.execution.phases` gets `onPhase(name, {dt, time, phase, graph})`. The walk enters subgraph
     * instances (not disabled ones), skips `graph/function` bodies (they run when called) and skips
     * NEVER and BYPASS nodes. Given `dt` or `time`, the graphs take that timing first, as in `step`.
     * Errors follow the error policy (`node-error` with `phase`). Only runs while the graph runs.
     * @param {string} name
     * @param {{dt?: number, time?: number}} [timing] - seconds
     * @returns {number} the nodes that ran the phase
     */
    runPhase(name, { dt, time } = {}) {
        if (!LiteGraph.phases.has(name)) throw new Error(`graph.runPhase: unknown phase "${name}"; register it with LiteGraph.registerPhase`);
        if (this.status !== LGraph.STATUS_RUNNING || this.getExecutionBlockReason()) return 0;
        if (LiteGraph._debug_gate && LiteGraph._debug_gate.stands(this.rootGraph)) return 0;
        if (dt != null || time != null) {
            const timing = { dt: dt ?? this.elapsed_time, time: time ?? this.globaltime, fixed_dt: this.fixedtime_lapse };
            this._applyStepTiming(timing, 0);
        }
        const context = { phase: name, dt: dt ?? this.elapsed_time, time: time ?? this.globaltime, graph: this };
        let count = 0;
        LiteGraph._dispatch_depth = (LiteGraph._dispatch_depth || 0) + 1;
        try {
            this.visitNodes((node) => {
                if (this.status !== LGraph.STATUS_RUNNING) return LGraph.VISIT_STOP;
                if (node.subgraph && (node.enabled === false || node.properties?.enabled === false)) return false;
                if (node._fault || typeof node.onPhase !== "function") return;
                const phases = ExecutionEngine.declarationOf(node)?.phases;
                if (!phases || !phases.includes(name)) return;
                count++;
                try {
                    node.onPhase(name, context);
                } catch (error) {
                    if (error && typeof error === "object" && !error.node) {
                        try { error.node = node; } catch { /* a frozen error keeps its fields */ }
                    }
                    if (node.graph?._handleNodeError(error, node, name)) return;
                    this.errors_in_execution = true;
                    this._reportNodeError(error, { policy: "stop", phase: name });
                    try { this.stop({ reason: "error", error, node }); } catch (cleanupError) { LiteGraph.log_error("Graph error cleanup failed", cleanupError); }
                    if (LiteGraph.throw_errors) throw error;
                    LiteGraph.log_warn("lgraph", `Error in phase ${name}`, error);
                    return LGraph.VISIT_STOP;
                }
            }, { descend: "instances", skip_modes: [LiteGraph.NEVER, LiteGraph.BYPASS] });
        } finally {
            LiteGraph._dispatch_depth--;
            if (LiteGraph._debug_gate && !LiteGraph._dispatch_depth) LiteGraph._debug_gate.settle();
        }
        return count;
    }

    /** true while the document is paused */
    get paused() {
        return !!this.rootGraph._paused;
    }

    /**
     * Holds the steps and the clock of a running document: the loop and `step()` do nothing until
     * `resume()`. Events still work, and a direct `runStep()` takes one step of `fixedtime_lapse`.
     * The nodes get `onPause`; the root graph emits `graph-paused`. `stop()` ends a pause.
     * @returns {boolean} true when it was running and is paused now
     */
    pause() {
        const root = this.rootGraph;
        if (root.status !== LGraph.STATUS_RUNNING || root._paused) return false;
        root._paused = true;
        root.sendEventToAllNodes("onPause", undefined, null);
        root._emit("graph-paused", {});
        return true;
    }

    /**
     * Goes on after `pause()`, with the time where it stood. The nodes get `onUnpause`; the root
     * graph emits `graph-resumed`.
     * @returns {boolean} true when it was paused
     */
    resume() {
        const root = this.rootGraph;
        if (!root._paused) return false;
        root._paused = false;
        const now = root.now();
        root.starttime = now - root.globaltime * 1000;
        root.last_update_time = now;
        if (root._step_now != null) root._step_now = now;
        root._shareTiming();
        root.sendEventToAllNodes("onUnpause", undefined, null);
        root._emit("graph-resumed", {});
        return true;
    }

    /**
     * Calls an event of this graph, or of the graphs around it, by name (see `NamedEvents`).
     * @param {string} name
     * @param {Object<string, any>} [values] - by parameter name
     * @param {any} [param] - what the event carries
     * @returns {number} the nodes that have this name; 0 when it reaches nothing
     */
    callEvent(name, values, param) {
        return NamedEvents.call(this, name, values, param);
    }

    /**
     * Stops the execution loop of the graph
     * @method stop execution
     */
    stop(options = {}) {
        this._pending_start = null;
        if (options?.dropQueued) this._dropQueuedActions();
        if (this.status == LGraph.STATUS_STOPPED) {
            return;
        }
        this.status = LGraph.STATUS_STOPPED;
        this._pacer?.stop();
        this._pacer = null;
        this._paused = false;
        this._stop_reason = { reason: options?.reason ?? "stop", error: options?.error, node: options?.node ?? null };
        if (this.execution_timer_id != null) {
            if (this.execution_timer_id != -1) {
                clearInterval(this.execution_timer_id);
            }
            this.execution_timer_id = null;
        }
        const errors = [];
        try { this.processCallbackHandlers("onStopEvent", { def_cb: this.onStopEvent, on_result: (value) => this._trackCleanup(value) }); }
        catch (error) { errors.push(error); }
        // before any node lets go of what it holds: an event fired here still finds the others at work
        try { this.sendEventToAllNodes("onBeforeStop", this._stop_reason.reason, null); }
        catch (error) { errors.push(error); }
        try { this.sendEventToAllNodes("onStop", undefined, null); }
        catch (error) { errors.push(error); }
        // the single cleanup point for hosts: once per stop, whatever stopped the graph (A4)
        const stopped = this._stop_reason;
        this._stop_reason = null;
        try { this._emit("graph-stopped", stopped); }
        catch (error) { errors.push(error); }
        if (errors.length === 1) throw errors[0];
        if (errors.length) throw new AggregateError(errors, "Graph stop failed");
    }

    /** Record all asynchronous cleanup results without creating unhandled rejections. */
    _trackCleanup(value) {
        if (!value || typeof value.then !== "function") return;
        this._cleanupSources ??= new WeakSet();
        if (this._cleanupSources.has(value)) return;
        this._cleanupSources.add(value);
        this._pendingCleanup ??= new Set();
        const settled = Promise.resolve(value).then(() => null, (error) => {
            this.cleanup_error = error;
            return { error };
        });
        this._pendingCleanup.add(settled);
    }

    /** Wait for all cleanup initiated so far, including work queued during cleanup. */
    whenIdle() {
        const wait = async () => {
            const errors = [];
            while (this._cleanupWait || this._pendingCleanup?.size) {
                if (!this._cleanupWait) {
                    const batch = [...this._pendingCleanup];
                    this._pendingCleanup.clear();
                    this._cleanupWait = Promise.all(batch).finally(() => { this._cleanupWait = null; });
                }
                const results = await this._cleanupWait;
                for (const result of results) if (result) errors.push(result.error);
            }
            if (errors.length === 1) throw errors[0];
            if (errors.length) throw new AggregateError(errors, "Asynchronous graph cleanup failed");
            this.cleanup_error = null;
            return this;
        };
        const pending = wait();
        pending.catch(() => {});
        return pending;
    }

    async _cleanupAsync(operation) {
        const errors = [];
        try { operation(); } catch (error) { errors.push(error); }
        try { await this.whenIdle(); } catch (error) { errors.push(error); }
        if (errors.length === 1) throw errors[0];
        if (errors.length) throw new AggregateError(errors, "Graph cleanup failed");
        return this;
    }

    stopAsync(options) { return this._cleanupAsync(() => this.stop(options)); }
    clearAsync() { return this._cleanupAsync(() => this.clear()); }
    removeAsync(node) { return this._cleanupAsync(() => this.remove(node)); }

    /**
     * Run N steps (cycles) of the graph
     * @method runStep
     * @param {number} num number of steps to run, default is 1
     * @param {Boolean} do_not_catch_errors [optional] if you want to try/catch errors
     * @param {number} limit max number of nodes to execute (used to execute from start to a node)
     */
    runStep(num = 1, do_not_catch_errors, limit) {
        if (this.getExecutionBlockReason()) return;
        // an inner graph keeps its parent's clock origin (B13)
        const parent = this._subgraph_node?.graph;
        // a host step (graph.step) gives the timing; an inner graph takes its parent's (A1)
        const outerHosted = this._hosted;
        // a step taken by hand while paused moves the held clock by one fixed step
        if (this._paused && !outerHosted) this._hosted = { dt: this.fixedtime_lapse, time: this.globaltime + this.fixedtime_lapse, fixed_dt: this.fixedtime_lapse };
        const hosted = parent ? (this._hosted = parent._hosted ?? null) : this._hosted;
        const clock = this.getClock();
        const start = clock ? clock.now() : LiteGraph.getTime();
        if (hosted) {
            this.globaltime = hosted.time;
            this.elapsed_time = hosted.dt;
            this.fixedtime_lapse = hosted.fixed_dt;
        } else {
            if (parent && this.starttime !== parent.starttime) {
                this.starttime = parent.starttime;
                this.last_update_time = Math.max(this.last_update_time, parent.last_update_time);
            }
            this.globaltime = 0.001 * (start - this.starttime);
        }
        const rules = ExecutionEngine.rulesFor(this);
        const wasStepping = this._stepping;
        const outerScope = ExecutionEngine._scope;
        this._stepping = true;
        const resetExecutionState = () => {
            this.nodes_executing = [];
            this.nodes_actioning = [];
            this.node_ancestorsCalculated = [];
            this.nodes_executedAction = [];
        };
        LiteGraph._dispatch_depth = (LiteGraph._dispatch_depth || 0) + 1;
        try {
            for (let step = 0; step < num; step++) {
                this._frame = (this._frame ?? 0) + 1;
                // a root call scope per step, unless the step runs inside a call (a function, an event)
                if (!rules.legacy && !outerScope) ExecutionEngine._scope = { id: `frame_${ExecutionEngine._callCount++}`, parent: null };
                // Changes made during one cycle take effect in the following cycle.
                const nodes = this._step_nodes ?? this._nodes_executable ?? this._nodes; // _step_nodes: src/compile/mixed.js
                const count = limit == null ? nodes.length : Math.max(0, Math.min(nodes.length, limit));
                // nodes faulted under the isolate policy sit out (A4); nothing to check otherwise
                const faulted = !!(parent ? this.rootGraph : this)._faults?.size;
                for (let index = 0; index < count; index++) {
                    const node = nodes[index];
                    if (node.graph !== this) continue;
                    if (faulted && node._fault) continue;
                    if (rules.legacy ? LiteGraph.use_deferred_actions : (rules.delivery === "deferred" || node._waiting_actions?.length)) node.executePendingActions();
                    // a BYPASS node takes the turn too, so the values it passes on stay current
                    if ((node.mode === LiteGraph.ALWAYS || node.mode === LiteGraph.BYPASS) && node.doExecute) {
                        if (rules.frame_pull) ExecutionEngine.pull(node);
                        this._step_node = node; // its own turn: runStep reports it below
                        try { node.doExecute(); } finally { this._step_node = null; }
                        // one message per change, not one per step
                        if (!node.constructor.reportsExecutionStatus && node.execution_state?.status !== "done" && !node._fault) this.reportExecutionState(node, "status", { status: "done" });
                    }
                }
                this.fixedtime += this.fixedtime_lapse;
                this.processCallbackHandlers("onExecuteStep", { def_cb: this.onExecuteStep });
                this.iteration++;
                this._emit("execution-step", { iteration: this.iteration });
                if (step + 1 < num) resetExecutionState();
            }
            this.processCallbackHandlers("onAfterExecute", { def_cb: this.onAfterExecute });
            this.errors_in_execution = false;
        } catch (error) {
            this.errors_in_execution = true;
            this._reportNodeError(error, { phase: "step" });
            try { this.stop({ reason: "error", error, node: this._failingNode(error) }); } catch (cleanupError) { LiteGraph.log_error("Graph error cleanup failed", cleanupError); }
            // an error that must stop the document goes on to the outer graph
            if (do_not_catch_errors || LiteGraph.throw_errors || (parent && error?.stops_graph)) throw error;
            LiteGraph.log_warn("lgraph", "Error during execution", error);
        } finally {
            LiteGraph._dispatch_depth--;
            this._stepping = wasStepping;
            ExecutionEngine._scope = outerScope;
            const now = clock ? clock.now() : LiteGraph.getTime();
            this.execution_time = 0.001 * Math.max(1, now - start);
            this._hosted = outerHosted;
            if (!hosted) {
                this.globaltime += this.execution_time;
                this.elapsed_time = (now - this.last_update_time) * 0.001;
                this.last_update_time = now;
            }
            resetExecutionState();
            if (LiteGraph._debug_gate && !LiteGraph._dispatch_depth) LiteGraph._debug_gate.settle();
        }
    }

    /**
     * Updates the graph execution order according to relevance of the nodes (nodes with only outputs have more relevance than
     * nodes with only inputs.
     * @method updateExecutionOrder
     */
    updateExecutionOrder() {
        const nodes = this.computeExecutionOrder(false);
        this._nodes_in_order = nodes;
        this._nodes_executable = nodes.filter((node) => node.onExecute);
    }

    /**
     * After a change of nodes or links: the order is computed when something reads it next, so
     * building or editing a graph does not compute it once per node and link. A host that replaced
     * updateExecutionOrder or computeExecutionOrder is called at once, as before.
     */
    _orderChanged() {
        this._order_stale = true;
        if (!this._order_held && this._orderReplaced()) this._syncOrder();
    }

    _orderReplaced() {
        const own = LGraph.prototype;
        return this.updateExecutionOrder !== own.updateExecutionOrder || this.computeExecutionOrder !== own.computeExecutionOrder;
    }

    /** computes the execution order if a change made it stale */
    _syncOrder() {
        if (!this._order_stale) return;
        this._order_stale = false; // first: computing reads and writes node.order
        this.updateExecutionOrder();
    }

    /** the nodes in execution order */
    get _nodes_in_order() {
        if (this._order_stale) this._syncOrder();
        return this._ordered_nodes;
    }

    set _nodes_in_order(nodes) {
        this._order_stale = false;
        this._ordered_nodes = nodes;
    }

    /** those with an onExecute, or null before the first order */
    get _nodes_executable() {
        if (this._order_stale) this._syncOrder();
        return this._executable_nodes;
    }

    set _nodes_executable(nodes) {
        this._executable_nodes = nodes;
    }

    /** Runs `fn`, which adds or connects many nodes: a host's own execution order is then computed once after it, too. */
    _holdExecutionOrder(fn) {
        if (this._order_held) return fn();
        this._order_held = true;
        try {
            return fn();
        } finally {
            this._order_held = false;
            if (this._order_stale && this._orderReplaced()) this._syncOrder();
        }
    }

    /**
     * Computes the execution order of nodes in the flow graph based on their connections and levels.
     * @param {boolean} only_onExecute - Indicates whether to consider only nodes with an onExecute method.
     * @param {boolean} set_level - If true, assigns levels to the nodes based on their connections.
     * @returns {Array} An array of nodes in the calculated execution order.
     *
     * @TODO: mrpebble: This whole concept is a mistake. Should call graph back from output nodes
     * ADDENDUM: atlasan: actually ancestor solution will trigger output nodes when needed, it is not a mistake as it's working his way
     *                      so let's investigate, develop, try and document better
     */
    computeExecutionOrder(only_onExecute, set_level) {
        const order = [];
        const remaining = new Map(); // node -> input links not reached yet
        let count = 0, prioritized = false;

        // the nodes without connected inputs start
        for (const node of this._nodes) {
            if (only_onExecute && !node.onExecute) continue;
            count++;
            if (node.constructor.priority || node.priority) prioritized = true;
            let links = 0;
            for (const input of node.inputs ?? []) if (input && input.link != null) links++;
            if (links) remaining.set(node, links);
            else order.push(node);
            if (set_level) node._level = links ? 0 : 1;
        }

        // `order` is also the queue: a node joins when its last input link is reached
        const visited = new Set();
        const placed = new Set(order);
        for (let index = 0; index < order.length; index++) {
            const node = order[index];
            for (const output of node.outputs ?? []) {
                if (!output?.links?.length) continue;
                for (const id of output.links) {
                    const link = this.links[id];
                    if (!link || visited.has(link.id)) continue; // each link counts once
                    visited.add(link.id);
                    const target = this.getNodeById(link.target_id);
                    if (target == null) continue;
                    if (set_level && (!target._level || target._level <= node._level)) target._level = node._level + 1;
                    const left = remaining.get(target) - 1;
                    remaining.set(target, left);
                    if (left === 0) {
                        order.push(target);
                        placed.add(target);
                    }
                }
            }
        }

        // the rest are in loops: by id, numbers first
        if (order.length < count) {
            const rest = {};
            for (const node of this._nodes) if ((!only_onExecute || node.onExecute) && !placed.has(node)) rest[node.id] = node;
            order.push(...Object.values(rest));
        }
        if (order.length != this._nodes.length && LiteGraph.debug) {
            LiteGraph.log_warn("lgraph", "computeExecutionOrder", "something went wrong, nodes missing");
        }

        // lower priority first; the sort is stable, so equal ones keep the order above
        if (prioritized) {
            const priority = (node) => node.constructor.priority || node.priority || 0;
            order.sort((a, b) => priority(a) - priority(b));
        }
        for (let index = 0; index < order.length; index++) order[index].order = index;
        return order;
    }

    /**
     * Returns all the nodes that could affect this one (ancestors) by crawling all the inputs recursively.
     * It doesn't include the node itself
     * @method getAncestors
     * @return {Array} an array with all the LiteGraph.LGraphNodes that affect this node, in order of execution
     */
    getAncestors(node, optsIn = {}) {
        var optsDef = {
            modesSkip: [],
            modesOnly: [],
            typesSkip: [],
            typesOnly: [],
        };
        var opts = Object.assign(optsDef,optsIn);

        var ancestors = [];
        var ancestorsIds = [];
        var pending = [node];
        var visited = {};

        while (pending.length) {
            var current = pending.shift();
            if (!current) {
                continue;
            }
            if (visited[current.id]) {
                continue;
            }
            // mark as visited
            visited[current.id] = true;

            // add to ancestors
            if (current.id != node.id) {

                // mode check
                if (opts.modesSkip && opts.modesSkip.length) {
                    if (opts.modesSkip.indexOf(current.mode) != -1) {
                        // DBG EXCESS (keep) LiteGraph.log_verbose("mode skip "+current.id+":"+current.order+" :: "+current.mode);
                        continue;
                    }
                }
                if (opts.modesOnly && opts.modesOnly.length) {
                    if (opts.modesOnly.indexOf(current.mode) == -1) {
                        // DBG EXCESS (keep) LiteGraph.log_verbose("mode only "+current.id+":"+current.order+" :: "+current.mode);
                        continue;
                    }
                }

                if (ancestorsIds.indexOf(current.id) == -1) {
                    ancestors.push(current);
                    ancestorsIds.push(current.id);
                    // DBG EXCESS (keep) LiteGraph.log_verbose("push current "+current.id+":"+current.order);
                }

            }

            // get its inputs
            if (!current.inputs) {
                continue;
            }

            for (var i = 0; i < current.inputs.length; ++i) {
                var input = current.getInputNode(i);
                if (!input)
                    continue;
                var inputType = current.inputs[i].type;

                // type check
                if (opts.typesSkip && opts.typesSkip.length) {
                    if (opts.typesSkip.indexOf(inputType) != -1) {
                        // DBG EXCESS (keep) LiteGraph.log_verbose("type skip "+input.id+":"+input.order+" :: "+inputType);
                        continue;
                    }
                }
                if (opts.typesOnly && opts.typesOnly.length) {
                    if (opts.typesOnly.indexOf(inputType) == -1) {
                        // DBG EXCESS (keep) LiteGraph.log_verbose("type only "+input.id+":"+input.order+" :: "+inputType);
                        continue;
                    }
                }

                // DBG EXCESS (keep) LiteGraph.log_verbose("input "+i+" "+input.id+":"+input.order);
                // push em in
                if (ancestorsIds.indexOf(input.id) == -1) {
                    if(!visited[input.id]) {
                        pending.push(input);
                        // DBG EXCESS (keep) LiteGraph.log_verbose("push input "+input.id+":"+input.order);
                    }
                }
            }
        }

        ancestors.sort((a, b) => a.order - b.order);
        return ancestors;
    }

    /**
     * Positions every node in a more readable manner
     * @method arrange
     */
    arrange(margin = 100, layout) {
        const nodes = this.computeExecutionOrder(false, true);
        const columns = [];
        for (let i = 0; i < nodes.length; ++i) {
            const node = nodes[i];
            const col = node._level || 1;
            columns[col] ??= [];
            columns[col].push(node);
        }

        let x = margin;

        for (let i = 0; i < columns.length; ++i) {
            const column = columns[i];
            if (!column) {
                continue;
            }
            let max_size = 100;
            let y = margin + LiteGraph.NODE_TITLE_HEIGHT;
            for (let j = 0; j < column.length; ++j) {
                const node = column[j];
                node.pos[0] = (layout == LiteGraph.VERTICAL_LAYOUT) ? y : x;
                node.pos[1] = (layout == LiteGraph.VERTICAL_LAYOUT) ? x : y;
                const max_size_index = (layout == LiteGraph.VERTICAL_LAYOUT) ? 1 : 0;
                if (node.size[max_size_index] > max_size) {
                    max_size = node.size[max_size_index];
                }
                const node_size_index = (layout == LiteGraph.VERTICAL_LAYOUT) ? 0 : 1;
                y += node.size[node_size_index] + margin + LiteGraph.NODE_TITLE_HEIGHT;
            }
            x += max_size + margin;
        }

        this.setDirtyCanvas(true, true);
    }

    /**
     * Returns the amount of time the graph has been running in milliseconds
     * @method getTime
     * @return {number} number of milliseconds the graph has been running
     */
    getTime() {
        return this.globaltime;
    }

    /**
     * Returns the amount of time accumulated using the fixedtime_lapse var. This is used in context where the time increments should be constant
     * @method getFixedTime
     * @return {number} number of milliseconds the graph has been running
     */
    getFixedTime() {
        return this.fixedtime;
    }

    /**
     * Returns the amount of time it took to compute the latest iteration. Take into account that this number could be not correct
     * if the nodes are using graphical actions
     * @method getElapsedTime
     * @return {number} number of milliseconds it took the last cycle
     */
    getElapsedTime() {
        return this.elapsed_time;
    }

    /**
     * Sends an event to all the nodes, useful to trigger stuff
     * TODO :: nice stuff !! check and improve
     * @method sendEventToAllNodes
     * @param {String} eventname the name of the event (function to be called)
     * @param {Array} params parameters in array format
     */
    sendEventToAllNodes(eventname, params, mode = LiteGraph.ALWAYS) {
        const nodes = (this._nodes_in_order || this._nodes || []).slice();
        const args = params === undefined ? [] : Array.isArray(params) ? params : [params];
        const errors = [];
        for (const node of nodes) {
            if (node.graph !== this) continue;
            if (Array.isArray(mode) ? !mode.includes(node.mode) : (mode != null && node.mode !== mode)) continue;
            try {
                if (node instanceof LiteGraph.Subgraph && eventname !== "onExecute") {
                    try { node.sendEventToAllNodes(eventname, params, mode); }
                    finally { if (eventname === "onStop") this._trackCleanup(node.subgraph.whenIdle()); }
                } else {
                    node.processCallbackHandlers(eventname, {
                        def_cb: node[eventname],
                        on_result: eventname === "onStop" ? (value) => this._trackCleanup(value) : undefined,
                    }, ...args);
                }
            } catch (error) {
                // Startup and ordinary events abort on failure; shutdown visits everyone.
                if (eventname !== "onStop" && eventname !== "onBeforeStop") throw error;
                errors.push(error);
            }
        }
        if (errors.length === 1) throw errors[0];
        if (errors.length) throw new AggregateError(errors, "Node stop callbacks failed");
    }

    /**
     * Sends an action with parameters to the connected GraphCanvas instances for processing.
     * @param {string} action - The action to be performed on the GraphCanvas instances.
     * @param {Array} params - An array of parameters to be passed to the action method.
     */
    sendActionToCanvas(action, params) {
        if (!this.list_of_graphcanvas) {
            return;
        }

        // params is an argument list; a single value or nothing is allowed too
        // ("clear" and "checkPanels" are sent without any and used to be dropped)
        const args = params == null ? [] : Array.isArray(params) ? params : [params];
        for (const c of this.list_of_graphcanvas) {
            if (typeof(c[action])=="function") {
                c[action](...args);
            }
        }
    }

    /**
     * Adds a new node instance to this graph
     * @method add
     * @param {LiteGraph.LGraphNode} node the instance of the node
     */
    add(node, skip_compute_order, optsIn = {}) {

        var optsDef = {
            doProcessChange: true,
            doCalcSize: true,
        };
        var opts = Object.assign(optsDef,optsIn);

        if (!node) {
            return;
        }

        if (this._clearing) throw new Error("Cannot add nodes while clearing a graph");
        if (node.graph === this) return node;
        if (node.graph) throw new Error("Remove a node from its current graph before adding it to another");

        const profiles = LiteGraph.profiles?.active ? LiteGraph.profiles : null;
        if (profiles) {
            // a placeholder is inactive, whatever type it stands for
            const type = node.constructor === LiteGraph.LGraphGroup || PackRegistry.isMissingNodePlaceholder(node) ? undefined : node.type;
            if (!profiles.permits("create", this, { type })) return;
        }

        // groups
        if (node.constructor === LiteGraph.LGraphGroup) {
            if (typeof node.id === "number" && Number.isFinite(node.id)) {
                this.state.lastGroupId = Math.max(this.state.lastGroupId, node.id);
                if (this._groups.some((group) => group.id === node.id)) node.id = ++this.state.lastGroupId;
            } else {
                node.id = ++this.state.lastGroupId;
            }
            this._groups.push(node);
            this.setDirtyCanvas(true);
            this.change();
            node.graph = this;
            this.onGraphChanged({action: "groupAdd", doSave: opts.doProcessChange});
            this._emit("group-added", { group: node });
            return;
        }

        // Directly constructed registered nodes need the same setup as createNode.
        node.post_constructor?.();

        // a new node of a declared type gets its execution model's default mode (a loaded node keeps its own)
        if (node._constructed_mode !== undefined) {
            if (!this.isConfiguring && node.mode === node._constructed_mode) {
                const mode = ExecutionEngine.declaredDefaultMode(node, ExecutionEngine.rulesFor(this));
                if (mode != null) node.mode = mode;
            }
            node._constructed_mode = undefined; // not `delete`: V8 would keep the node's properties in a hash table from then on
        }

        // nodes
        if (node.id != -1 && this._nodes_by_id[node.id] != null) {
            LiteGraph.log_debug("lgraph", "add", "there is already a node with this ID, changing it", node);
            if (LiteGraph.use_uuids) {
                node.id = LiteGraph.uuidv4();
            } else {
                node.id = ++this.last_node_id;
            }
        }

        // a guard against code that adds nodes for ever; a document being loaded is never cut short
        // (the validated loader has its own limit, LiteGraph.Loader.MaxNodes)
        if (!this.isConfiguring && LiteGraph.MAX_NUMBER_OF_NODES > 0 && this._nodes.length >= LiteGraph.MAX_NUMBER_OF_NODES) {
            LiteGraph.log_error("lgraph", "add", "max number of nodes in a graph reached", LiteGraph.MAX_NUMBER_OF_NODES);
            return;
            // throw new Error("LiteGraph: max number of nodes in a graph reached");
        }

        // give him an id
        if (LiteGraph.use_uuids) {
            if (node.id == null || node.id == -1)
                node.id = LiteGraph.uuidv4();
        } else {
            if (node.id == null || node.id == -1) {
                node.id = ++this.last_node_id;
            } else if (this.last_node_id < node.id) {
                this.last_node_id = node.id;
            }
        }

        node.graph = this;
        node.exec_version = undefined;

        this._nodes.push(node);
        this._nodes_by_id[node.id] = node;
        this._notifyReadinessChange();
        if (profiles && node.subgraph && !this.isConfiguring) profiles.settleInner(node);

        node.processCallbackHandlers("onAdded",{
            def_cb: node.onAdded
        }, this);

        if (this.config.align_to_grid) {
            node.alignToGrid();
        }

        if (!skip_compute_order) {
            this._orderChanged();
        }

        this.processCallbackHandlers("onNodeAdded",{
            def_cb: this.onNodeAdded
        }, node);

        if (opts.doCalcSize) {
            // a node on the generic default size gets its computed size; a size assigned
            // by the node class or the caller is kept and only grown to fit
            node.autoSize(!node.hasDefaultSize?.());
        }
        // record after the node is in the graph, so the history snapshot contains it
        if (opts.doProcessChange) this._markChange("node-added");
        this.onGraphChanged({action: "nodeAdd", doSave: opts.doProcessChange});
        this._emit("node-added", { node }, { recorded: opts.doProcessChange });
        this.setDirtyCanvas(true);
        this.change();

        return node; // to chain actions
    }

    _forgetMember(kind, id) {
        for (const group of this._groups) {
            const ids = group._memberIds?.[kind];
            if (ids?.includes(id)) group._memberIds[kind] = ids.filter(value => value !== id);
        }
    }

    /**
     * Removes a node from the graph
     * @method remove
     * @param {LiteGraph.LGraphNode} node the instance of the node
     */
    remove(node) {
        if (!node || this._clearing || this._removingNodes?.has(node) || node.graph !== this) return;
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("delete", this)) return;
        if (node.constructor === LiteGraph.LGraphGroup) {
            var index = this._groups.indexOf(node);
            if (index != -1) {
                this._groups.splice(index, 1);
                this._forgetMember("groups", node.id);
            }
            node.graph = null;
            this.onGraphChanged({action: "groupRemove"});
            this._emit("group-removed", { group: node });
            this.setDirtyCanvas(true, true);
            this.change();
            return;
        }

        if (this._nodes_by_id[node.id] !== node) {
            return;
        } // not found

        if (node.ignore_remove) {
            return;
        } // cannot be removed

        this._removingNodes ??= new WeakSet();
        this._removingNodes.add(node);
        const errors = [];
        const cleanup = (fn) => { try { fn(); } catch (error) { errors.push(error); } };
        try {
            // this.beforeChange(); // sure? - almost sure is wrong

            // disconnect inputs
            if (node.inputs) {
                for (let i = 0; i < node.inputs.length; i++) {
                    let slot = node.inputs[i];
                    if (slot.link != null) {
                        cleanup(() => node.disconnectInput(i, {doProcessChange: false}));
                    }
                }
            }

            // disconnect outputs
            if (node.outputs) {
                for (let i = 0; i < node.outputs.length; i++) {
                    let slot = node.outputs[i];
                    if (slot.links != null && slot.links.length) {
                        cleanup(() => node.disconnectOutput(i, false, {doProcessChange: false}));
                    }
                }
            }

            // node.id = -1; //why?

            cleanup(() => node.processCallbackHandlers("onRemoved", { def_cb: node.onRemoved, on_result: (value) => this._trackCleanup(value) }, this));
            if (node.subgraph) this._trackCleanup(node.subgraph.whenIdle());
            node.graph = null;
            node._waiting_actions = [];

            // remove from canvas render
            if (this.list_of_graphcanvas) {
                for (let i = 0; i < this.list_of_graphcanvas.length; ++i) {
                    let canvas = this.list_of_graphcanvas[i];
                    if (canvas.selected_nodes[node.id]) {
                        delete canvas.selected_nodes[node.id];
                    }
                    if (canvas.node_dragged == node) {
                        canvas.node_dragged = null;
                    }
                    if (canvas.node_over === node) {
                        // its card must not outlive it
                        canvas.node_over = canvas.over_slot = canvas.over_widget = null;
                        canvas.hideInteractiveTooltip?.(true);
                    }
                }
            }

            // remove from containers
            var pos = this._nodes.indexOf(node);
            if (pos != -1) {
                this._nodes.splice(pos, 1);
                this._forgetMember("nodes", node.id);
            }
            delete this._nodes_by_id[node.id];
            cleanup(() => this._removeFloatingLinksOf(node.id));
            this._notifyReadinessChange();

            this._orderChanged();
            cleanup(() => this.processCallbackHandlers("onNodeRemoved", { def_cb: this.onNodeRemoved }, node));

            this._markChange("node-removed");
            cleanup(() => this.onGraphChanged({action: "nodeRemove"}));
            cleanup(() => this._emit("node-removed", { node }, { recorded: true }));

            // close panels
            cleanup(() => this.sendActionToCanvas("checkPanels"));

            cleanup(() => this.setDirtyCanvas(true, true));
            cleanup(() => this.change());

            if (errors.length === 1) throw errors[0];
            if (errors.length) throw new AggregateError(errors, "Node removal failed");
        } finally {
            this._removingNodes.delete(node);
        }
    }

    /**
     * Returns a node by its id.
     * @method getNodeById
     * @param {Number} id
     */
    getNodeById(id) {
        if (id == null) {
            return null;
        }
        return this._nodes_by_id[id];
    }

    /**
     * Returns a list of nodes that matches a class
     * @method findNodesByClass
     * @param {Class} classObject the class itself (not an string)
     * @return {Array} a list with all the nodes of this type
     */
    findNodesByClass(classObject, result = []) {
        result = this._nodes.filter((node) => node.constructor === classObject);
        return result;
    }

    /**
     * Returns a list of nodes that matches a type
     * @method findNodesByType
     * @param {String} type the name of the node type
     * @return {Array} a list with all the nodes of this type
     */
    findNodesByType(type, result = []) {
        const lowerCaseType = type.toLowerCase();
        result = this._nodes.filter((node) => node.type.toLowerCase() === lowerCaseType);
        return result;
    }

    /**
     * Returns the first node that matches a name in its title
     * @method findNodeByTitle
     * @param {String} name the name of the node to search
     * @return {Node} the node or null
     */
    findNodeByTitle(title) {
        return this._nodes.find((node) => node.title === title) ?? null;
    }

    /**
     * Returns a list of nodes that matches a name
     * @method findNodesByTitle
     * @param {String} name the name of the node to search
     * @return {Array} a list with all the nodes with this name
     */
    findNodesByTitle(title) {
        return this._nodes.filter((node) => node.title === title);
    }

    /**
     * Returns the top-most node in this position of the canvas
     * @method getNodeOnPos
     * @param {number} x the x coordinate in canvas space
     * @param {number} y the y coordinate in canvas space
     * @param {Array} nodes_list a list with all the nodes to search from, by default is all the nodes in the graph
     * @return {LiteGraph.LGraphNode} the node at this position or null
     */
    getNodeOnPos(x, y, nodes_list = this._nodes, margin = 0) {
        // last drawn is top-most; findLast, because reverse() would flip the caller's list
        return nodes_list?.findLast((node) => node.isPointInside(x, y, margin)) ?? null;
    }

    /**
     * Returns the y closest group enclosing a position
     * @method getGroupOnPos
     * @param {number} x the x coordinate in canvas space
     * @param {number} y the y coordinate in canvas space
     * @return {LiteGraph.LGraphGroup} the group or null
     */
    getGroupOnPos(x, y) {
        // let firstGroupMatching = this._groups.find((group) => group.isPointInside(x, y, 2, true)) ?? null;
        let aMatchingGroups = this._groups.filter((group, index) => {
            return group.isPointInside(x, y, 2, true); // ?? null;
        });
        if(!aMatchingGroups.length) return null;
        LiteGraph.log_verbose("lgraph","getGroupOnPos","matching groups by x,y",x,y,aMatchingGroups);
        // numeric comparator: a boolean result leaves the order engine-dependent
        let aSortedByYDistance = aMatchingGroups.sort((a,b) => Math.abs(a._pos[1]-y) - Math.abs(b._pos[1]-y));
        LiteGraph.log_verbose("lgraph","getGroupOnPos","sorted groups y distance",aSortedByYDistance);
        return aSortedByYDistance[0];
    }

    /**
     * Checks that the node type matches the node type registered, used when replacing a nodetype by a newer version during execution
     * this replaces the ones using the old version with the new version
     * @method checkNodeTypes
     */
    checkNodeTypes() {
        for (var i = 0; i < this._nodes.length; i++) {
            var node = this._nodes[i];
            var ctor = LiteGraph.registered_node_types[node.type];
            if (node.constructor == ctor) {
                continue;
            }
            LiteGraph.log_debug("lgraph", "checkNodeTypes", "node being replaced by newer version", node.type);
            var newnode = LiteGraph.createNode(node.type);
            this._nodes[i] = newnode;
            newnode.configure(node.serialize());
            newnode.graph = this;
            this._nodes_by_id[newnode.id] = newnode;
            if (node.inputs) {
                newnode.inputs = node.inputs.concat();
            }
            if (node.outputs) {
                newnode.outputs = node.outputs.concat();
            }
        }
        this.updateExecutionOrder();
    }

    /**
     * Executes an action on the GraphInput nodes based on the provided action name and parameters.
     * @param {string} action - The name of the action to be executed on the GraphInput nodes.
     * @param {any} param - The parameter to pass to the action method.
     * @param {object} options - Additional options for the action.
    */
   onAction(action, param, options) {
       this._input_nodes = this.findNodesByClass(
           LiteGraph.GraphInput,
           this._input_nodes,
        );
        LiteGraph.log_debug("lgraph", "onAction", "will trigger actionDo on input nodes", this._input_nodes, "with name(?!)", ...arguments);
        for (var i = 0; i < this._input_nodes.length; ++i) {
            var node = this._input_nodes[i];
            if (node.properties.name != action) {
                continue;
            }
            // wrap node.onAction(action, param);
            LiteGraph.log_debug("lgraph", "onAction", node, "node actionDo", ...arguments);
            node.actionDo(action, param, options);
            break;
        }
    }

    // TODO check this, investigate, _last_trigger_time ? who calls trigger ? who calls triggerInput ? who calls onTrigger ?
    trigger(action, param, options) {
        LiteGraph.log_debug("lgraph","trigger",action, param);
        // this.onTrigger?.(action, param);
        this.processCallbackHandlers("onTrigger",{
            def_cb: this.onTrigger
        }, action, param, options);
    }

    /**
     * Tell this graph it has a global graph input of this type
     * @method addGlobalInput
     * @param {String} name
     * @param {String} type
     * @param {*} value [optional]
     */
    addInput(name, type, value) {
        var input = this.inputs[name];
        if (input) {
            // already exist
            return;
        }

        this.beforeChange();
        this.inputs[name] = { name, type };
        if (arguments.length >= 3) this.inputs[name].value = value;
        this.onGraphChanged({action: "addInput"});
        this.afterChange();
        this.processCallbackHandlers("onInputAdded",{
            def_cb: this.onInputAdded
        }, name, type);
        this.processCallbackHandlers("onInputsOutputsChange",{
            def_cb: this.onInputsOutputsChange
        });
    }

    /**
     * Assign a data to the global graph input
     * @method setGlobalInputData
     * @param {String} name
     * @param {*} data
     */
    setInputData(name, data) {
        var input = this.inputs[name];
        if (!input) {
            return;
        }
        input.value = data;
    }

    /**
     * Returns the current value of a global graph input
     * @method getInputData
     * @param {String} name
     * @return {*} the data
     */
    getInputData(name) {
        var input = this.inputs[name];
        if (!input) {
            return null;
        }
        return input.value;
    }

    /**
     * Changes the name of a global graph input
     * @method renameInput
     * @param {String} old_name
     * @param {String} new_name
     */
    renameInput(old_name, name) {
        if (name == old_name) {
            return;
        }

        if (!this.inputs[old_name]) {
            return false;
        }

        if (this.inputs[name]) {
            LiteGraph.log_error("lgraph", "renameInut", "there is already one input with that name");
            return false;
        }

        this.inputs[name] = this.inputs[old_name];
        delete this.inputs[old_name];
        this.onGraphChanged({action: "renameInput"});

        this.processCallbackHandlers("onInputRenamed",{
            def_cb: this.onInputRenamed
        }, old_name, name);
        this.processCallbackHandlers("onInputsOutputsChange",{
            def_cb: this.onInputsOutputsChange
        });
    }

    /**
     * Changes the type of a global graph input
     * @method changeInputType
     * @param {String} name
     * @param {String} type
     */
    changeInputType(name, type) {
        if (!this.inputs[name]) {
            return false;
        }

        if (
            this.inputs[name].type &&
            String(this.inputs[name].type).toLowerCase() ==
                String(type).toLowerCase()
        ) {
            return;
        }

        this.inputs[name].type = type;
        this.onGraphChanged({action: "changeInputType"});
        this.processCallbackHandlers("onInputTypeChanged",{
            def_cb: this.onInputTypeChanged
        }, name, type);
        this.processCallbackHandlers("onInputsOutputsChange",{
            def_cb: this.onInputsOutputsChange
        });
    }

    /**
     * Removes a global graph input
     * @method removeInput
     * @param {String} name
     * @param {String} type
     */
    removeInput(name) {
        if (!this.inputs[name]) {
            return false;
        }

        delete this.inputs[name];
        this.onGraphChanged({action: "graphRemoveInput"});

        this.processCallbackHandlers("onInputRemoved",{
            def_cb: this.onInputRemoved
        }, name);
        this.processCallbackHandlers("onInputsOutputsChange",{
            def_cb: this.onInputsOutputsChange
        });
        return true;
    }

    /**
     * Creates a global graph output
     * @method addOutput
     * @param {String} name
     * @param {String} type
     * @param {*} value
     */
    addOutput(name, type, value) {
        this.outputs[name] = { name: name, type: type, value: value };
        this.onGraphChanged({action: "addOutput"});

        this.processCallbackHandlers("onOutputAdded",{
            def_cb: this.onOutputAdded
        }, name, type);
        this.processCallbackHandlers("onInputsOutputsChange",{
            def_cb: this.onInputsOutputsChange
        });
    }

    /**
     * Assign a data to the global output
     * @method setOutputData
     * @param {String} name
     * @param {String} value
     */
    setOutputData(name, value) {
        var output = this.outputs[name];
        if (!output) {
            return;
        }
        output.value = value;
    }

    /**
     * Returns the current value of a global graph output
     * @method getOutputData
     * @param {String} name
     * @return {*} the data
     */
    getOutputData(name) {
        var output = this.outputs[name];
        if (!output) {
            return null;
        }
        return output.value;
    }

    /**
     * Renames a global graph output
     * @method renameOutput
     * @param {String} old_name
     * @param {String} new_name
     */
    renameOutput(old_name, name) {
        if (!this.outputs[old_name]) {
            return false;
        }

        if (this.outputs[name]) {
            LiteGraph.log_error("lgraph", "renameOutput", "there is already one output with that name");
            return false;
        }

        this.outputs[name] = this.outputs[old_name];
        delete this.outputs[old_name];
        this._version++;

        this.processCallbackHandlers("onOutputRenamed",{
            def_cb: this.onOutputRenamed
        }, old_name, name);
        this.processCallbackHandlers("onInputsOutputsChange",{
            def_cb: this.onInputsOutputsChange
        });
    }

    /**
     * Changes the type of a global graph output
     * @method changeOutputType
     * @param {String} name
     * @param {String} type
     */
    changeOutputType(name, type) {
        if (!this.outputs[name]) {
            return false;
        }

        if (
            this.outputs[name].type &&
            String(this.outputs[name].type).toLowerCase() ==
                String(type).toLowerCase()
        ) {
            return;
        }

        this.outputs[name].type = type;
        this.onGraphChanged({action: "changeOutputType"});
        this.processCallbackHandlers("onOutputTypeChanged",{
            def_cb: this.onOutputTypeChanged
        }, name, type);
        this.processCallbackHandlers("onInputsOutputsChange",{
            def_cb: this.onInputsOutputsChange
        });
    }

    /**
     * Removes a global graph output
     * @method removeOutput
     * @param {String} name
     */
    removeOutput(name) {
        if (!this.outputs[name]) {
            return false;
        }
        delete this.outputs[name];
        this.onGraphChanged({action: "removeOutput"});

        this.processCallbackHandlers("onOutputRemoved",{
            def_cb: this.onOutputRemoved
        }, name);
        this.processCallbackHandlers("onInputsOutputsChange",{
            def_cb: this.onInputsOutputsChange
        });
        return true;
    }

    /**
     * Fires a trigger on the nodes with this title, as an event reaching their `onTrigger` input would:
     * each runs through the execution engine (`doExecute(value)`: model rules, execution state, a
     * `node-error` on failure). A NEVER node is skipped with an `event-dropped` (`mode`). A node that
     * defines its own `onTrigger(value)` method gets that call instead, inside the same event entry.
     * @param {string} name - The title of the nodes to trigger.
     * @param {any} value - The value passed to the nodes (`param` of `onExecute`).
     */
    triggerInput(name, value) {
        for (const node of this.findNodesByTitle(name)) {
            if (node.mode === LiteGraph.NEVER) {
                ExecutionEngine.drop(node, "mode", { message: `${node.type} ${node.id}: the node is NEVER; the trigger is not delivered` });
                continue;
            }
            if (typeof node.onTrigger === "function") node._dispatchEvent(() => node.onTrigger(value));
            else if (node.onExecute) node.doExecute(value, { action_call: ExecutionEngine.newCallId(node, "trigg") });
        }
    }

    /**
     * Sets a callback function on nodes with a specific title by invoking their 'setTrigger' method.
     * // TODO check this, investigate, who calls setCallback, setTrigger, onTrigger ?
     * @param {string} name - The title of the nodes to set the callback function on.
     * @param {Function} func - The callback function to be set on the nodes.
     */
    setCallback(name, func) {
        var nodes = this.findNodesByTitle(name);
        for (var i = 0; i < nodes.length; ++i) {
            nodes[i].setTrigger(func);
        }
    }

    /**
     * Executes actions before a change with the provided information detail.
     * Calls the 'onBeforeChange' function on the class instance and sends the action to connected GraphCanvas instances.
     * @param {object} info - The information detail about the change.
     */
    beforeChange(info) {
        this.processCallbackHandlers("onBeforeChange",{
            def_cb: this.onBeforeChange
        }, this, info);
        this.sendActionToCanvas("onBeforeChange", this);
    }

    /**
     * Starts (or nests) a transaction: every saved change until the matching commit is
     * recorded as one history entry and one revision.
     * @param {string} [label] - history action name of the outermost transaction
     * @returns {number} nesting depth
     */
    beginTransaction(label = "transaction") {
        if (!this._transaction) {
            this._transaction = { depth: 0, label, changed: false };
        }
        return ++this._transaction.depth;
    }

    /**
     * Ends the innermost transaction; the outermost one records its changes once.
     * @returns {boolean} true when the outermost transaction ended with changes
     */
    commitTransaction() {
        const transaction = this._transaction;
        if (!transaction) {
            LiteGraph.log_warn("lgraph", "commitTransaction", "no transaction in progress");
            return false;
        }
        if (--transaction.depth > 0) return false;
        this._transaction = null;
        if (!transaction.changed && this._pendingChangeKinds?.size) this._scheduleChangeFlush();
        if (transaction.changed) {
            this.onGraphChanged({ action: transaction.label, doSave: true });
        }
        return transaction.changed;
    }

    /** true while a transaction is open */
    get isInTransaction() {
        return !!this._transaction;
    }

    /**
     * Runs fn as one transaction (one undo entry). The transaction always ends, even if fn throws.
     * @param {string} label - history action name
     * @param {Function} fn - the changes
     * @param {{rollback?: boolean}} [options] - rollback: on error restore the graph as it was before
     *   (reconfigures the whole graph, so node resources are recreated)
     * @returns {*} fn's result
     */
    transact(label, fn, options = {}) {
        // every undoable user edit comes through here; the host policy may keep the graph as it is
        if (LiteGraph.profiles?.active && !this._transaction && !LiteGraph.profiles.permits("edit", this)) return undefined;
        const snapshot = options.rollback && !this._transaction ? this._historySnapshot() : null;
        this.beginTransaction(label);
        try {
            return fn();
        } catch (error) {
            if (snapshot) {
                this._transaction = null;
                const history = this.history;
                this._configureReason = "rollback";
                try {
                    this._configureHistorySnapshot(snapshot);
                } finally {
                    this._configureReason = null;
                }
                this.history = history;
            }
            throw error;
        } finally {
            if (this._transaction) this.commitTransaction();
        }
    }

    /**
     * Executes actions after a change with the provided information detail.
     * Calls the 'onAfterChange' function on the class instance and sends the action to connected GraphCanvas instances.
     * @param {object} info - The information detail about the change.
     */
    afterChange(info) {
        this.processCallbackHandlers("onAfterChange",{
            def_cb: this.onAfterChange
        }, this, info);
        this.sendActionToCanvas("onAfterChange", this);
    }

    /**
     * Handles changes in node connections and triggers related actions.
     * Updates the execution order, calls the 'onConnectionChange' function on the class instance and connected GraphCanvas instances, and increments the version.
     * @param {object} node - The node where the connection change occurred.
     * @param {object} link_info - Information about the changed connection.
     */
    connectionChange(node) {
        this._orderChanged();
        this.processCallbackHandlers("onConnectionChange",{
            def_cb: this.onConnectionChange
        }, node);
        this.onGraphChanged({action: "connectionChange", doSave: false});
        this.sendActionToCanvas("onConnectionChange");
    }

    /**
     * returns if the graph is in live mode
     * @method isLive
     */
    isLive() {
        if (!this.list_of_graphcanvas) {
            return false;
        }

        for (var i = 0; i < this.list_of_graphcanvas.length; ++i) {
            var c = this.list_of_graphcanvas[i];
            if (c.live_mode) {
                return true;
            }
        }
        return false;
    }

    /**
     * clears the triggered slot animation in all links (stop visual animation)
     * @method clearTriggeredSlots
     */
    clearTriggeredSlots() {
        for (var i in this.links) {
            var link_info = this.links[i];
            if (!link_info) {
                continue;
            }
            link_info._last_time &&= 0;
        }
    }

    /**
     * Indicates a visual change in the graph (not the structure) and triggers related actions.
     * Logs a message if in debug mode, sends a 'setDirty' action with parameters to connected GraphCanvas instances, and calls the 'on_change' function on the class instance.
     * @method change
     */
    change() {
        LiteGraph.log_verbose("lgraph", "change", "Graph visually changed");
        this.sendActionToCanvas("setDirty", [true, true]);
        this.processCallbackHandlers("on_change",{ // name refactor ? is this being used ?
            def_cb: this.on_change
        }, this);
    }

    setDirtyCanvas(fg, bg) {
        this.sendActionToCanvas("setDirty", [fg, bg]);
    }

    /**
     * Destroys a link
     * @method removeLink
     * @param {Number} link_id
     */
    removeLink(link_id) {
        var link = this.links[link_id];
        if (!link) {
            return;
        }
        var node = this.getNodeById(link.target_id);
        if(node) {
            this.beforeChange();
            node.disconnectInput(link.target_slot); /* , optsIn */
            this.afterChange();
        }
    }

    /**
     * Arranges nodes with a layout engine (LiteGraph.layout), as one undo step. With `nodes` only
     * those move (a selection), anchored at their current top-left corner; otherwise every node
     * moves, anchored at the graph's current top-left. Pinned nodes stay. Reroutes on the links
     * between moved nodes follow them, and groups whose nodes all moved are fitted around them.
     * @param {{engine?: string, nodes?: object[], direction?: "LR"|"RL"|"TB"|"BT",
     *   spacing?: {node?: number, rank?: number}}} [options]
     *   engine: default the setting `LiteGraph.Layout.Engine` ("dagre")
     * @returns {Promise<{engine: string, moved: number}>}
     */
    async autoLayout({ engine, nodes, direction = "LR", spacing = {} } = {}) {
        const settings = LiteGraph.settings;
        const name = engine ?? (settings?.has?.("LiteGraph.Layout.Engine") ? settings.get("LiteGraph.Layout.Engine") : null) ?? "dagre";
        const impl = LiteGraph.layout?.get(name);
        if (!impl) throw new Error(`autoLayout: unknown layout engine ${name} (registered: ${LiteGraph.layout?.list().join(", ")})`);
        const targets = (nodes ?? this._nodes).filter((node) => node?.graph === this && !LiteGraph.isPositionLocked(node));
        if (!targets.length) return { engine: name, moved: 0 };
        let lib = null;
        if (impl.library) {
            try {
                lib = await LiteGraph.LibraryManager.waitForLib(impl.library);
            } catch (error) {
                throw new Error(`autoLayout: the ${impl.library} library could not be loaded (${error?.message ?? error}); install it (npm install @dagrejs/dagre) or use the engine "layered", which needs nothing`, { cause: error });
            }
        }
        const model = LiteGraph.layout.constructor.buildModel(this, targets);
        const options = { direction, spacing: { node: spacing.node ?? 40, rank: spacing.rank ?? 80 } };
        const { positions } = await impl.layout(model, options, lib);
        // keep the arranged block where it was: align its top-left corner with the old one
        let oldX = Infinity, oldY = Infinity, newX = Infinity, newY = Infinity;
        for (const box of model.nodes) {
            const p = positions?.[box.id];
            if (!p) continue;
            oldX = Math.min(oldX, box.x); oldY = Math.min(oldY, box.y);
            newX = Math.min(newX, p[0]); newY = Math.min(newY, p[1]);
        }
        if (!Number.isFinite(newX) || targets.some(node => node.graph !== this || LiteGraph.isPositionLocked(node))) {
            return { engine: name, moved: 0 };
        }
        const dx = oldX - newX;
        const dy = oldY - newY;
        const title = LiteGraph.NODE_TITLE_HEIGHT;
        // groups wholly made of moved nodes are fitted afterwards
        const moving = new Set(targets.filter((node) => positions[node.id]));
        if (![...moving].some(node => {
            const p = positions[node.id];
            return Math.round(p[0] + dx) !== node.pos[0] || Math.round(p[1] + dy + title) !== node.pos[1];
        })) return { engine: name, moved: 0 };
        const groups = this._groups.filter((group) => {
            if (LiteGraph.isPositionLocked(group)) return false;
            group.recomputeInsideNodes?.();
            const inside = group._nodes ?? [];
            return inside.length && inside.every((node) => moving.has(node));
        });
        let moved = 0;
        this.transact("autoLayout", () => {
            const shift = new Map();
            for (const node of moving) {
                const p = positions[node.id];
                const x = Math.round(p[0] + dx);
                const y = Math.round(p[1] + dy + title);
                shift.set(node.id, [x - node.pos[0], y - node.pos[1]]);
                node.pos[0] = x;
                node.pos[1] = y;
                moved++;
            }
            const rerouted = new Set();
            for (const link of Object.values(this.links ?? {})) {
                if (!link || link.parentId === undefined || !shift.has(link.origin_id) || !shift.has(link.target_id)) continue;
                const a = shift.get(link.origin_id), b = shift.get(link.target_id);
                for (const reroute of this.getRerouteChain?.(link) ?? []) {
                    if (rerouted.has(reroute.id)) continue;
                    rerouted.add(reroute.id);
                    reroute.pos[0] = Math.round(reroute.pos[0] + (a[0] + b[0]) / 2);
                    reroute.pos[1] = Math.round(reroute.pos[1] + (a[1] + b[1]) / 2);
                }
            }
            for (const group of groups) group.fitToContents?.();
            this._markChange("layout");
            this.onGraphChanged({ action: "autoLayout" });
        });
        this.setDirtyCanvas(true, true);
        return { engine: name, moved };
    }

    /**
     * Missing node types in this graph (and, with `deep`, in its subgraphs): one entry per type,
     * with where the type comes from (the node's stored pack stamp, the pack index, or ComfyUI's
     * `cnr_id` / `aux_id`) and a registered replacement.
     * @param {{deep?: boolean}} [options] - deep (default true): include subgraphs
     * @returns {Array<{type: string, count: number, available: boolean, nodes: Array<{id: *, path: string}>,
     *   pack: {id: string, version: string|null, source: "stamp"|"index"|"comfy", installed?: boolean}|null,
     *   replacement: {type: string, auto: boolean, available: boolean, reason?: string}|null}>}
     */
    getMissingNodes({ deep = true } = {}) {
        const byType = new Map();
        const visit = (graph) => {
            for (const node of graph._nodes) {
                if (PackRegistry.isMissingNodePlaceholder(node)) {
                    const stored = node.last_serialization;
                    let entry = byType.get(stored.type);
                    if (!entry) {
                        const mapping = LiteGraph.getNodeReplacement?.(stored.type);
                        const blocked = LiteGraph.profiles?.typeBlock(this, stored.type) ?? null;
                        entry = {
                            type: stored.type,
                            count: 0,
                            available: !!LiteGraph.registered_node_types[stored.type] && !blocked,
                            // registered, and off under this graph's node profile or the host policy
                            ...(blocked ? { blocked } : {}),
                            nodes: [],
                            pack: LGraph._packHint(stored),
                            replacement: mapping ? {
                                type: mapping.new_type,
                                auto: mapping.auto,
                                available: !!LiteGraph.registered_node_types[mapping.new_type] && !LiteGraph.profiles?.typeBlock(this, mapping.new_type),
                                ...(mapping.reason ? { reason: mapping.reason } : {}),
                            } : null,
                        };
                        byType.set(stored.type, entry);
                    }
                    entry.count++;
                    entry.nodes.push({ id: node.id, path: node.getPath?.() ?? String(node.id) });
                }
                if (deep && node.subgraph) visit(node.subgraph);
            }
        };
        visit(this);
        return [...byType.values()];
    }

    /** where a stored node says its type comes from */
    static _packHint(stored) {
        const properties = stored?.properties ?? {};
        if (typeof properties.pack === "string" && properties.pack) {
            return { id: properties.pack, version: properties.pack_ver ?? null, source: "stamp" };
        }
        const known = LiteGraph.packs?.findPackForType(stored?.type);
        if (known) return { id: known.id, version: known.version, source: "index", installed: known.installed };
        const comfy = properties.cnr_id || properties.aux_id;
        if (typeof comfy === "string" && comfy) return { id: comfy, version: properties.ver ?? null, source: "comfy" };
        return null;
    }

    /** The mapping replaceNode would use for a node, or null. */
    _replacementFor(node) {
        const type = PackRegistry.storedNodeType(node);
        const mapping = LiteGraph.getNodeReplacement?.(type);
        if (mapping) return mapping;
        // a placeholder whose type has been registered since loading is rebuilt as that type
        if (PackRegistry.isMissingNodePlaceholder(node) && LiteGraph.registered_node_types[type]) return { old_type: type, new_type: type };
        return null;
    }

    /**
     * Replaces a node by a node of another type, as one undo step: id, position, title, colours,
     * mode and the mapped links, properties and widget values are kept. Links on slots the
     * mapping cannot place are removed and listed in `dropped`.
     * @param {object} node - a node of this graph (a missing-type placeholder or a live node)
     * @param {object|string} [mapping] - a mapping (see LiteGraph.registerNodeReplacement), a type
     *   name, or nothing for the registered mapping of the node's type
     * @returns {{node: object, dropped: Array<{kind: string, slot: number, name: string, link: *}>}}
     */
    replaceNode(node, mapping) {
        if (!node || node.graph !== this) throw new Error("replaceNode: the node is not in this graph");
        const type = PackRegistry.storedNodeType(node);
        const resolved = typeof mapping === "string" ? { old_type: type, new_type: mapping } : (mapping ?? this._replacementFor(node));
        if (!resolved) throw new Error(`replaceNode: no replacement is registered for ${type}`);
        if (!LiteGraph.registered_node_types[resolved.new_type]) throw new Error(`replaceNode: node type ${resolved.new_type} is not registered`);
        const profiles = LiteGraph.profiles?.active ? LiteGraph.profiles : null;
        const denied = profiles?.canPerform("edit", { graph: this, type: resolved.new_type });
        if (denied && !denied.allowed) throw new Error(`replaceNode: ${denied.reason}`);
        return this.transact(`Replace ${type}`, () => {
            const replace = () => PackRegistry.replaceNodeInGraph(this, node, resolved);
            const result = profiles ? profiles.asHost(replace) : replace();
            this._emit("node-replaced", { node: result.node, from: type, to: resolved.new_type, dropped: result.dropped });
            return result;
        }, { rollback: true });
    }

    /**
     * Replaces every node that has a usable replacement, as one undo step per graph: by default
     * the missing-type placeholders whose replacement type (or own type) is registered.
     * @param {{filter?: (node: object) => boolean, deep?: boolean}} [options]
     *   filter: which nodes to replace (default: missing-type placeholders);
     *   deep (default true): also inside subgraphs (each inner graph records its own step)
     * @returns {{replaced: Array<{id: *, path: string, from: string, to: string, dropped: object[]}>,
     *   skipped: Array<{id: *, path: string, type: string, reason: string}>}}
     */
    replaceNodes({ filter = PackRegistry.isMissingNodePlaceholder, deep = true } = {}) {
        const replaced = [];
        const skipped = [];
        const profiles = LiteGraph.profiles?.active ? LiteGraph.profiles : null;
        const candidates = this._nodes.filter((node) => filter(node));
        const plans = [];
        for (const node of candidates) {
            const type = PackRegistry.storedNodeType(node);
            const mapping = this._replacementFor(node);
            const path = node.getPath?.() ?? String(node.id);
            if (!mapping) skipped.push({ id: node.id, path, type, reason: "no replacement registered" });
            else if (!LiteGraph.registered_node_types[mapping.new_type]) skipped.push({ id: node.id, path, type, reason: `${mapping.new_type} is not registered` });
            else {
                const denied = profiles?.canPerform("edit", { graph: this, type: mapping.new_type });
                if (denied && !denied.allowed) skipped.push({ id: node.id, path, type, reason: denied.reason });
                else plans.push({ node, type, mapping, path });
            }
        }
        if (plans.length) {
            this.transact("Replace nodes", () => {
                for (const plan of plans) {
                    const replace = () => PackRegistry.replaceNodeInGraph(this, plan.node, plan.mapping);
                    const result = profiles ? profiles.asHost(replace) : replace();
                    replaced.push({ id: result.node.id, path: plan.path, from: plan.type, to: plan.mapping.new_type, dropped: result.dropped });
                }
            }, { rollback: true });
        }
        if (deep) {
            for (const node of this._nodes) {
                if (!node.subgraph) continue;
                const inner = node.subgraph.replaceNodes({ filter, deep });
                replaced.push(...inner.replaced);
                skipped.push(...inner.skipped);
            }
        }
        return { replaced, skipped };
    }

    /**
     * Upgrades the nodes of this document could take: behaviour that changed since they were saved,
     * and that they keep until someone asks (a class's `static upgrades`). Changes nothing.
     * @param {{filter?: (node: object, upgrade: object) => boolean, deep?: boolean}} [options]
     * @returns {Array<{node: object, path: string, type: string, id: string, description: string}>}
     */
    getNodeUpgrades({ filter, deep = true } = {}) {
        const found = [];
        this.visitNodes((node) => {
            for (const upgrade of node.constructor.upgrades ?? []) {
                if (!upgrade.applies(node) || (filter && !filter(node, upgrade))) continue;
                found.push({ node, path: node.getPath(), type: node.type, id: upgrade.id, description: upgrade.description });
            }
        }, { descend: deep ? "all" : "none" });
        return found;
    }

    /**
     * Applies upgrades, as one undo step per graph. Applying them again finds nothing to do.
     * @param {{filter?: (node: object, upgrade: object) => boolean, deep?: boolean}} [options] - as getNodeUpgrades
     * @returns {Array<{path: string, type: string, id: string}>} what was applied
     */
    upgradeNodes(options) {
        const applied = [];
        const graphs = new Map();
        for (const item of this.getNodeUpgrades(options)) {
            if (!graphs.has(item.node.graph)) graphs.set(item.node.graph, []);
            graphs.get(item.node.graph).push(item);
        }
        for (const [graph, items] of graphs) {
            graph.transact("Upgrade nodes", () => {
                for (const { node, path, type, id } of items) {
                    const upgrade = node.constructor.upgrades.find((entry) => entry.id === id);
                    upgrade.apply(node);
                    if (!upgrade.applies(node)) applied.push({ path, type, id });
                }
                graph.onGraphChanged({ action: "Upgrade nodes", doSave: true });
            }, { rollback: true });
        }
        return applied;
    }

    /** Applies `auto` replacement mappings while configuring (no undo step, no revision change). */
    _applyAutoReplacements() {
        const replaced = [];
        const settings = LiteGraph.settings;
        if (settings?.has?.("LiteGraph.Packs.AutoReplace") && !settings.get("LiteGraph.Packs.AutoReplace")) return replaced;
        const plans = [];
        for (const node of this._nodes) {
            const type = PackRegistry.storedNodeType(node);
            const mapping = LiteGraph.getNodeReplacement?.(type);
            if (mapping?.auto && LiteGraph.registered_node_types[mapping.new_type] && !LiteGraph.profiles?.typeBlock(this, mapping.new_type)) plans.push({ node, type, mapping });
        }
        if (!plans.length) return replaced;
        const outer = this._transaction;
        if (!outer) this._transaction = { depth: 1, label: "configure", changed: false };
        try {
            for (const { node, type, mapping } of plans) {
                try {
                    const result = PackRegistry.replaceNodeInGraph(this, node, mapping);
                    replaced.push({ id: result.node.id, from: type, to: mapping.new_type, dropped: result.dropped });
                } catch (error) {
                    LiteGraph.log_warn("lgraph", "configure", "automatic replacement failed", type, error);
                }
            }
        } finally {
            if (!outer) this._transaction = null;
        }
        return replaced;
    }

    /**
     * Turns nodes of this graph into a subgraph node, as one undo step (see Subgraph.buildFromNodes).
     * @param {Array<object>} nodes
     * @returns {object|null} the new subgraph node
     */
    convertToSubgraph(nodes) {
        const selected = (nodes ?? []).filter((node) => node?.graph === this);
        if (!selected.length || !this._mayRegroup(selected)) return null;
        return this._regroup(() => this.transact("convertToSubgraph", () => {
            const subgraphNode = LiteGraph.createNode("graph/subgraph");
            this.add(subgraphNode);
            return subgraphNode.buildFromNodes(selected);
        }, { rollback: true }));
    }

    /** whether nodes may move in or out of a subgraph: they are built again, which a type that is off cannot be */
    _mayRegroup(nodes) {
        const profiles = LiteGraph.profiles;
        if (!profiles?.active) return true;
        const types = new Set(nodes.map((node) => PackRegistry.storedNodeType(node)));
        return profiles.permits("edit", this) && [...types].every((type) => profiles.permits("edit", this, { type }));
    }

    /** a permitted regroup is one action: the steps it is made of are not checked again */
    _regroup(fn) {
        const run = () => this._withoutFloatingLinks(fn);
        return LiteGraph.profiles?.active ? LiteGraph.profiles.asHost(run) : run();
    }

    /** runs fn with floating links off: operations that rebuild links leave no floating chains */
    _withoutFloatingLinks(fn) {
        const was = this._suspend_floating_links;
        this._suspend_floating_links = true;
        try { return fn(); } finally { this._suspend_floating_links = was; }
    }

    /**
     * Replaces a subgraph node by its contents, as one undo step (see Subgraph.unpack).
     * @returns {Array<object>} the unpacked nodes
     */
    unpackSubgraph(subgraphNode) {
        if (subgraphNode?.graph !== this || typeof subgraphNode.unpack !== "function" || !this._mayRegroup(subgraphNode.subgraph._nodes)) return [];
        return this._regroup(() => this.transact("unpackSubgraph", () => subgraphNode.unpack(), { rollback: true }));
    }

    /**
     * Checks that the link table and the slot references agree, and optionally repairs them.
     * The link table (`graph.links`) is the record of a connection; a slot reference is valid
     * only when the link it names connects that exact node and slot. Checks:
     * - a link whose origin/target node or slot does not exist (removed)
     * - a link the target input does not point back to (removed: the input belongs to another link)
     * - a valid link missing from its origin output's `links` (added back)
     * - an input `link` / output `links` entry naming a missing or mismatched link (cleared)
     * - a link `parentId` naming a missing reroute (cleared)
     * Applies only to this graph (not to nested subgraphs). Repairs bypass history and callbacks.
     * @param {object} [options]
     * @param {boolean} [options.repair=false] fix the problems found
     * @returns {{ok: boolean, repaired: boolean, issues: Array<{kind: string, link_id?: (number|string), node_id?: (number|string), slot?: number}>}}
     */
    validateLinks({ repair = false } = {}) {
        const issues = [];
        const nodeOf = (id) => this.getNodeById(id);
        const remove = new Set();
        for (const key of Object.keys(this.links)) {
            const link = this.links[key];
            if (!link) {
                issues.push({ kind: "empty-link-entry", link_id: key });
                remove.add(key);
                continue;
            }
            const origin = nodeOf(link.origin_id);
            const target = nodeOf(link.target_id);
            const output = origin?.outputs?.[link.origin_slot];
            const input = target?.inputs?.[link.target_slot];
            if (!origin || !target || !output || !input) {
                issues.push({ kind: "dangling-link", link_id: link.id, node_id: !origin ? link.origin_id : link.target_id });
                remove.add(key);
                continue;
            }
            if (input.link != link.id) {
                issues.push({ kind: "link-not-referenced-by-input", link_id: link.id, node_id: target.id, slot: link.target_slot });
                remove.add(key);
                continue;
            }
            if (!output.links?.some((id) => id == link.id)) {
                issues.push({ kind: "link-missing-from-output", link_id: link.id, node_id: origin.id, slot: link.origin_slot });
                if (repair) (output.links ??= []).push(link.id);
            }
            if (link.parentId !== undefined && this.reroutes && !this.reroutes.has(link.parentId)) {
                issues.push({ kind: "missing-reroute", link_id: link.id });
                if (repair) delete link.parentId;
            }
        }
        if (repair) {
            for (const key of remove) delete this.links[key];
        }
        // links are keyed by id; anything scheduled for removal no longer counts as valid
        const valid = (id) => {
            const link = this.links[id];
            return link && link.id == id && !remove.has(String(id)) ? link : null;
        };
        for (const node of this._nodes ?? []) {
            node.inputs?.forEach((input, slot) => {
                if (input.link == null) return;
                const link = valid(input.link);
                if (!link || link.target_id != node.id || link.target_slot != slot) {
                    issues.push({ kind: "input-references-bad-link", link_id: input.link, node_id: node.id, slot });
                    if (repair) input.link = null;
                }
            });
            node.outputs?.forEach((output, slot) => {
                if (!output.links) return;
                const kept = output.links.filter((id) => {
                    const link = valid(id);
                    const ok = !!link && link.origin_id == node.id && link.origin_slot == slot;
                    if (!ok) issues.push({ kind: "output-references-bad-link", link_id: id, node_id: node.id, slot });
                    return ok;
                });
                if (repair && kept.length !== output.links.length) output.links = kept.length ? kept : null;
            });
        }
        if (repair && issues.length) {
            this.setDirtyCanvas?.(true, true);
        }
        return { ok: issues.length === 0, repaired: repair && issues.length > 0, issues };
    }

    /**
     * Adds a reroute to a link: by default as the point nearest the link's target, or in a given
     * segment of its path.
     * @param {number[]} pos - graph-space position
     * @param {LLink} [link] - link to route through it
     * @param {{segment?: number}} [options] - segment: which piece of the link's path the reroute
     *   goes in, counted from the origin (0: origin to the first reroute; the number of reroutes:
     *   the last one to the target, the default). A reroute shared with other links puts the new
     *   one on their path too when it goes before it.
     * @returns {Reroute}
     */
    addReroute(pos, link, { segment } = {}) {
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("connect", this)) return null;
        const chain = link ? this.getRerouteChain(link) : [];
        const at = segment === undefined || segment === null ? chain.length : Math.max(0, Math.min(chain.length, Math.trunc(segment) || 0));
        const parentId = at === chain.length ? link?.parentId : at > 0 ? chain[at - 1].id : undefined;
        const reroute = new Reroute(++this.state.lastRerouteId, pos, parentId, this);
        this.reroutes.set(reroute.id, reroute);
        if (link && at === chain.length) link.parentId = reroute.id;
        else if (link) chain[at].parentId = reroute.id;
        this._markChange("reroute");
        this.onGraphChanged({action: "rerouteAdd"});
        this._emit("reroute-added", { reroute, link: link ?? null }, { recorded: true });
        this.setDirtyCanvas(true, true);
        return reroute;
    }

    /**
     * Removes a reroute; links and reroutes routed through it reconnect to its parent.
     * @param {number} id
     * @returns {boolean} false if there was no such reroute
     */
    removeReroute(id) {
        const reroute = this.reroutes.get(id);
        if (!reroute || (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("connect", this))) return false;
        for (const link of Object.values(this.links)) {
            if (link && link.parentId === id) {
                if (reroute.parentId === undefined) delete link.parentId; else link.parentId = reroute.parentId;
            }
        }
        for (const other of this.reroutes.values()) {
            if (other.parentId === id) {
                if (reroute.parentId === undefined) delete other.parentId; else other.parentId = reroute.parentId;
            }
        }
        for (const [floatingId, floating] of this.floating_links) {
            if (floating.parentId !== id) continue;
            if (reroute.parentId === undefined) this.floating_links.delete(floatingId); // nothing left to keep
            else floating.parentId = reroute.parentId;
        }
        this.reroutes.delete(id);
        this._forgetMember("reroutes", id);
        this._markChange("reroute");
        this.onGraphChanged({action: "rerouteRemove"});
        this._emit("reroute-removed", { reroute }, { recorded: true });
        this.setDirtyCanvas(true, true);
        return true;
    }

    /**
     * Lines reroutes up on their route (the "straighten" of Unreal's Q): each one takes the height
     * of the point before it, from the source (`to: "source"`), or of the point after it, from the
     * target (`to: "target"`). Along a chain the height carries on, so selected neighbours end up
     * on one line. A floating chain uses the end it has. Shared reroutes follow their first link.
     * @param {Iterable<number>} ids - reroute ids
     * @param {{to?: "source"|"target"}} [options]
     * @returns {number[]} the ids of the reroutes that moved
     */
    straightenReroutes(ids, { to = "source" } = {}) {
        const wanted = new Set(ids);
        const done = new Set();
        const moved = [];
        const slotPos = (nodeId, slot, isInput) => this.getNodeById(nodeId)?.getConnectionPos?.(isInput, slot) ?? null;
        const routes = [];
        for (const link of Object.values(this.links)) {
            if (!link || link.parentId === undefined) continue;
            routes.push({ chain: this.getRerouteChain(link), start: slotPos(link.origin_id, link.origin_slot, false), end: slotPos(link.target_id, link.target_slot, true) });
        }
        for (const floating of this.floating_links.values()) {
            const slot = this.getFloatingLinkEnd(floating);
            const pos = slot ? slot.node.getConnectionPos(!slot.isOutput, slot.slot) : null;
            routes.push({ chain: this.getRerouteChain(floating), start: slot?.isOutput ? pos : null, end: slot && !slot.isOutput ? pos : null });
        }
        for (const { chain, start, end } of routes) {
            if (!chain.some((reroute) => wanted.has(reroute.id) && !done.has(reroute.id))) continue;
            let fromSource = to !== "target";
            if (fromSource ? !start : !end) fromSource = !fromSource; // use the end the route has
            const anchor = fromSource ? start : end;
            if (!anchor) continue;
            let y = anchor[1];
            for (const reroute of fromSource ? chain : [...chain].reverse()) {
                if (wanted.has(reroute.id) && !done.has(reroute.id)) {
                    done.add(reroute.id);
                    if (reroute.pos[1] !== Math.round(y)) {
                        reroute.pos[1] = Math.round(y);
                        moved.push(reroute.id);
                    }
                }
                y = reroute.pos[1];
            }
        }
        if (moved.length) {
            this._markChange("reroute");
            this.onGraphChanged({ action: "rerouteMove" });
            this.setDirtyCanvas(true, true);
        }
        return moved;
    }

    /**
     * Turns legacy `Reroute` nodes into native reroutes, keeping every route: the node's input
     * link and its output links become direct links from the source through a reroute where the
     * node was (and through the reroutes they already had). A node with only an input, or only
     * output links, leaves a floating chain. Chains of Reroute nodes convert in any order.
     * Run inside `transact` for one undo step (the command does).
     * @param {Iterable<LGraphNode>} [nodes] - default: every Reroute node of the graph
     * @returns {number[]} the ids of the reroutes made
     */
    convertRerouteNodes(nodes = this._nodes.filter(isRerouteNode)) {
        const made = [];
        for (const node of [...nodes]) {
            if (!isRerouteNode(node) || this.getNodeById(node.id) !== node) continue;
            const inLink = this.links[node.inputs?.[0]?.link] ?? null;
            const outLinks = (node.outputs?.[0]?.links ?? []).map((id) => this.links[id]).filter(Boolean);
            if (!inLink && !outLinks.length) {
                this.remove(node);
                continue;
            }
            const pos = [Math.round(node.pos[0] + node.size[0] / 2), Math.round(node.pos[1] + node.size[1] / 2)];
            const reroute = new Reroute(++this.state.lastRerouteId, pos, inLink?.parentId, this);
            this.reroutes.set(reroute.id, reroute);
            made.push(reroute.id);
            const origin = inLink ? this.getNodeById(inLink.origin_id) : null;
            const originSlot = inLink?.origin_slot;
            // each output link: its own reroutes now hang from the new one
            const routes = outLinks.map((link) => {
                const chain = this.getRerouteChain(link);
                if (chain.length) chain[0].parentId = reroute.id;
                return { target: this.getNodeById(link.target_id), slot: link.target_slot, parentId: link.parentId ?? reroute.id };
            });
            this._withoutFloatingLinks(() => {
                this.remove(node);
                for (const { target, slot, parentId } of routes) {
                    if (!target) continue;
                    if (origin) {
                        const link = origin.connect(originSlot, target, slot);
                        if (link) this.routeLink(link, parentId);
                    }
                }
            });
            if (!origin) {
                for (const { target, slot, parentId } of routes) if (target) this.addFloatingLink({ node: target, slot, isOutput: false }, parentId);
            } else if (!routes.length) {
                this.addFloatingLink({ node: origin, slot: originSlot, isOutput: true }, reroute.id);
            }
            this._emit("reroute-added", { reroute, link: null }, { recorded: true });
        }
        if (made.length) {
            this._markChange("reroute");
            this.onGraphChanged({ action: "rerouteNodesConvert" });
            this.setDirtyCanvas(true, true);
        }
        return made;
    }

    /**
     * Turns native reroutes into legacy `Reroute` nodes (the opposite of convertRerouteNodes): the
     * links through a reroute go from their source into a Reroute node where it was, and from the
     * node on to their targets, keeping the reroutes before and after it. Reroutes that carry
     * only a floating chain, or links from more than one source, are left as they are.
     * Run inside `transact` for one undo step.
     * @param {Iterable<Reroute|number>} reroutes - reroutes or their ids
     * @returns {LGraphNode[]} the nodes made
     */
    convertReroutesToNodes(reroutes) {
        const made = [];
        for (const item of [...reroutes]) {
            const reroute = this.reroutes.get(typeof item === "number" ? item : item?.id);
            if (!reroute) continue;
            const links = (this.getRerouteLinkIds().get(reroute.id) ?? []).map((id) => this.links[id]).filter(Boolean);
            if (!links.length) continue;
            const origins = new Set(links.map((link) => `${link.origin_id}:${link.origin_slot}`));
            if (origins.size !== 1) continue;
            const origin = this.getNodeById(links[0].origin_id);
            const node = LiteGraph.createNode("Reroute");
            if (!origin || !node) continue;
            node.pos = [Math.round(reroute.pos[0] - node.size[0] / 2), Math.round(reroute.pos[1] - node.size[1] / 2)];
            this.add(node);
            const routes = links.map((link) => {
                const chain = this.getRerouteChain(link);
                const after = chain[chain.findIndex((r) => r.id === reroute.id) + 1];
                return { target: this.getNodeById(link.target_id), slot: link.target_slot, after, parentId: link.parentId === reroute.id ? undefined : link.parentId };
            });
            this._withoutFloatingLinks(() => {
                const inLink = origin.connect(links[0].origin_slot, node, 0);
                if (inLink) this.routeLink(inLink, reroute.parentId);
                for (const { target, slot, after, parentId } of routes) {
                    if (after) delete after.parentId; // the route after the node starts at the node
                    const link = target ? node.connect(0, target, slot) : null;
                    if (link) this.routeLink(link, parentId);
                }
            });
            this.removeReroute(reroute.id);
            node.updateRerouteType?.();
            made.push(node);
        }
        if (made.length) this.setDirtyCanvas(true, true);
        return made;
    }

    /**
     * Makes links direct again: they no longer run through reroutes. Reroutes that no other link
     * or floating chain uses are removed; shared ones stay for the links that still use them.
     * @param {Iterable<LLink>} links
     * @returns {number[]} the ids of the removed reroutes
     */
    unrouteLinks(links) {
        const candidates = new Set();
        let changed = false;
        for (const link of links) {
            if (!link || link.parentId === undefined) continue;
            for (const reroute of this.getRerouteChain(link)) candidates.add(reroute.id);
            delete link.parentId;
            changed = true;
        }
        if (!changed) return [];
        const used = this.getRerouteLinkIds();
        const floating = new Set();
        for (const fl of this.floating_links.values()) for (const reroute of this.getRerouteChain(fl)) floating.add(reroute.id);
        const removed = [];
        for (const id of candidates) {
            if (used.has(id) || floating.has(id)) continue;
            if (this.removeReroute(id)) removed.push(id);
        }
        this._markChange("reroute");
        this.onGraphChanged({ action: "rerouteRemove" });
        this.setDirtyCanvas(true, true);
        return removed;
    }

    /**
     * Routes a link through a reroute chain (`parentId`, the reroute nearest the target). Floating
     * links whose reroutes the link now uses are dropped: the chain is attached again.
     * @param {LLink} link
     * @param {number|undefined} parentId
     */
    routeLink(link, parentId) {
        if (!link) return;
        if (parentId === undefined || parentId === null || !this.reroutes.has(parentId)) delete link.parentId;
        else link.parentId = parentId;
        if (link.parentId === undefined || !this.floating_links.size) return;
        const chain = new Set(this.getRerouteChain(link).map((reroute) => reroute.id));
        for (const [id, floating] of this.floating_links) {
            if (chain.has(floating.parentId)) this.floating_links.delete(id);
        }
    }

    /**
     * Keeps the reroutes of a removed link as a floating link attached to the end that remains
     * (LiteGraph.keep_floating_reroutes). Nothing is kept when another link still uses the reroutes.
     * @param {LLink} link - already removed from graph.links
     * @param {"origin"|"target"} keep - the end that stays
     * @returns {object|null} the floating link
     */
    _keepFloatingLink(link, keep) {
        if (!LiteGraph.keep_floating_reroutes || this._suspend_floating_links || link?.parentId === undefined || !this.reroutes.has(link.parentId)) return null;
        if (this.getRerouteLinkIds().has(link.parentId)) return null; // still routed by another link
        const node = this.getNodeById(keep === "origin" ? link.origin_id : link.target_id);
        if (!node) return null;
        const id = Math.max(0, ...this.floating_links.keys()) + 1;
        const floating = keep === "origin"
            ? { id, origin_id: link.origin_id, origin_slot: link.origin_slot, target_id: -1, target_slot: -1, type: link.type, parentId: link.parentId }
            : { id, origin_id: -1, origin_slot: -1, target_id: link.target_id, target_slot: link.target_slot, type: link.type, parentId: link.parentId };
        this.floating_links.set(id, floating);
        return floating;
    }

    /**
     * Attaches a reroute chain to one slot as a floating link (a route to finish later). Floating
     * links whose chain is part of this one are replaced.
     * @param {{node: LGraphNode, slot: number, isOutput: boolean}} end
     * @param {number} parentId - the reroute nearest the open end
     * @returns {object|null} the floating link
     */
    addFloatingLink({ node, slot, isOutput }, parentId) {
        if (!node || this.getNodeById(node.id) !== node || !this.reroutes.has(parentId)) return null;
        const chain = new Set(this.getRerouteChain({ parentId }).map((reroute) => reroute.id));
        for (const [floatingId, floating] of this.floating_links) {
            if (chain.has(floating.parentId)) this.floating_links.delete(floatingId);
        }
        const id = Math.max(0, ...this.floating_links.keys()) + 1;
        const type = (isOutput ? node.outputs : node.inputs)?.[slot]?.type;
        const floating = isOutput
            ? { id, origin_id: node.id, origin_slot: slot, target_id: -1, target_slot: -1, type, parentId }
            : { id, origin_id: -1, origin_slot: -1, target_id: node.id, target_slot: slot, type, parentId };
        this.floating_links.set(id, floating);
        this._markChange("reroute");
        this.onGraphChanged({ action: "floatingLink" });
        return floating;
    }

    /** drops the floating links attached to a node */
    _removeFloatingLinksOf(nodeId) {
        for (const [id, floating] of this.floating_links) {
            if (floating.origin_id === nodeId || floating.target_id === nodeId) this.floating_links.delete(id);
        }
    }

    /**
     * The end a floating link is attached to.
     * @returns {{node: LGraphNode, slot: number, isOutput: boolean}|null}
     */
    getFloatingLinkEnd(floating) {
        const isOutput = floating.origin_id !== -1;
        const node = this.getNodeById(isOutput ? floating.origin_id : floating.target_id);
        return node ? { node, slot: isOutput ? floating.origin_slot : floating.target_slot, isOutput } : null;
    }

    /** floating links whose reroute chain passes through a reroute */
    getFloatingLinksThrough(rerouteId) {
        return [...this.floating_links.values()].filter((floating) =>
            this.getRerouteChain(floating).some((reroute) => reroute.id === rerouteId));
    }

    /** reroute id -> slot type ("output"/"input") for reroutes only floating links use */
    _floatingRerouteSlots(used = this.getRerouteLinkIds()) {
        const slots = new Map();
        for (const floating of this.floating_links.values()) {
            for (const reroute of this.getRerouteChain(floating)) {
                if (!used.has(reroute.id) && !slots.has(reroute.id)) slots.set(reroute.id, floating.origin_id !== -1 ? "output" : "input");
            }
        }
        return slots;
    }

    /** the reroute at a graph-space position, if any */
    getRerouteOnPos(x, y, radius, excluded) {
        for (const reroute of this.reroutes.values()) {
            if (reroute.isPointInside(x, y, radius) && !excluded?.has(reroute)) return reroute;
        }
        return null;
    }

    /**
     * Reroutes a link passes through, ordered from origin to target.
     * @param {LLink} link
     * @returns {Reroute[]}
     */
    getRerouteChain(link) {
        const chain = [];
        const seen = new Set();
        let id = link?.parentId;
        while (id !== undefined && id !== null && !seen.has(id)) {
            const reroute = this.reroutes.get(id);
            if (!reroute) break;
            seen.add(id);
            chain.push(reroute);
            id = reroute.parentId;
        }
        return chain.reverse();
    }

    /** reroute id -> ids of the links routed through it (only reroutes in use) */
    getRerouteLinkIds() {
        const used = new Map();
        for (const link of Object.values(this.links)) {
            if (!link) continue;
            for (const reroute of this.getRerouteChain(link)) {
                if (!used.has(reroute.id)) used.set(reroute.id, []);
                used.get(reroute.id).push(link.id);
            }
        }
        return used;
    }

    /** Edit a live wire without disconnecting it. Null clears an override. */
    setLinkPresentation(link, patch) {
        if (!link || this.links[link.id] !== link) return false;
        const changes = [];
        for (const [key, type] of [["hidden", "boolean"], ["label", "string"]]) {
            if (!Object.hasOwn(patch, key)) continue;
            const value = patch[key];
            if (value !== null && typeof value !== type) throw new TypeError("Invalid link " + key);
            if ((value ?? undefined) !== link[key]) changes.push([key, value]);
        }
        if (!changes.length) return false;
        return this.transact("linkPresentation", () => {
            for (const [key, value] of changes) {
                if (value === null) delete link[key];
                else link[key] = value;
            }
            this.onGraphChanged({ action: "linkPresentation" });
            this.setDirtyCanvas(true, true);
            return true;
        });
    }

    /** loads reroutes from 0.4 (extra.reroutes + extra.linkExtensions) or version 1 (top-level) documents */
    _configureReroutes(data) {
        this.reroutes = new Map();
        this.floating_links = new Map();
        const extra = data.extra && typeof data.extra === "object" ? data.extra : {};
        const list = Array.isArray(data.reroutes) ? data.reroutes : Array.isArray(extra.reroutes) ? extra.reroutes : [];
        for (const item of list) {
            if (!item || typeof item.id !== "number") continue;
            this.reroutes.set(item.id, new Reroute(item.id, item.pos ?? [0, 0], item.parentId, this));
        }
        // floating links: kept when their reroute and the node they are attached to exist
        this._floating_links_field = Array.isArray(data.floatingLinks);
        for (const item of this._floating_links_field ? data.floatingLinks : []) {
            if (!item || typeof item.id !== "number" || !this.reroutes.has(item.parentId)) continue;
            const floating = {
                id: item.id, origin_id: item.origin_id ?? -1, origin_slot: item.origin_slot ?? -1,
                target_id: item.target_id ?? -1, target_slot: item.target_slot ?? -1, type: item.type, parentId: item.parentId,
            };
            if (this.getFloatingLinkEnd(floating)) this.floating_links.set(floating.id, floating);
        }
        for (const ext of Array.isArray(extra.linkExtensions) ? extra.linkExtensions : []) {
            const link = ext && this.links[ext.id];
            if (link && ext.parentId !== undefined) link.parentId = ext.parentId;
        }
        // documents may only list linkIds on reroutes: the link's parent is the listed reroute
        // that no other listing reroute points to (the one nearest the target)
        const listing = new Map();
        for (const item of list) {
            if (!this.reroutes.has(item?.id)) continue;
            for (const linkId of Array.isArray(item.linkIds) ? item.linkIds : []) {
                if (!listing.has(linkId)) listing.set(linkId, []);
                listing.get(linkId).push(item.id);
            }
        }
        for (const [linkId, ids] of listing) {
            const link = this.links[linkId];
            if (!link || link.parentId !== undefined) continue;
            const nearest = ids.filter((id) => !ids.some((other) => this.reroutes.get(other).parentId === id));
            if (nearest.length === 1) link.parentId = nearest[0];
        }
        if (this.reroutes.size || extra.reroutes || extra.linkExtensions || extra.linkPresentation) {
            // regenerated by serialize from the model
            this.extra = { ...extra };
            delete this.extra.reroutes;
            delete this.extra.linkExtensions;
            delete this.extra.linkPresentation;
        }
        this.state.lastRerouteId = LGraph._maxNumericId(this.state.lastRerouteId, [...this.reroutes.keys()]);
    }

    /**
     * Creates a Object containing all the info about this graph, it can be serialized
     * @method serialize
     * @return {Object} value of the node
     */
    /**
     * @param {{format?: "inline"|"definitions"}} [options] - subgraph format of a root graph
     *   (default LiteGraph.subgraph_format). Both write the definition registry to
     *   definitions.subgraphs; "inline" also keeps each instance's inner graph, "definitions"
     *   replaces instances by references (ComfyUI form). Nested graphs always serialize inline.
     */
    serialize(options = {}) {
        // Reconcile linked instances before capturing their slots, widgets and root links.
        if (!this._subgraph_node && options.syncSubgraphs !== false) {
            this.registerSubgraphDefinitions({ sync: true });
        }
        const nodesInfo = this._nodes.map((node) => node.serialize());
        // TODO ensure and remove
        // var nodesInfo = [];
        // for (var i = 0, l = this._nodes.length; i < l; ++i) {
        //     nodesInfo.push(this._nodes[i].serialize());
        // }

        // pack link info into a non-verbose format
        var links = [];
        for (var i in this.links) {
            // links is an OBJECT
            var link = this.links[i];
            if (!link.serialize) {
                // weird bug I havent solved yet
                LiteGraph.log_warn("lgraph", "serialize", "weird LLink bug, link info is not a LLink but a regular object");
                var link2 = new LLink();
                for (var j in link) {
                    link2[j] = link[j];
                }
                this.links[i] = link2;
                link = link2;
            }

            links.push(link.serialize());
        }

        const groupsInfo = this._groups.map((group) => group.serialize());
        // TODO ensure and remove
        // var groupsInfo = [];
        // for (var i = 0; i < this._groups.length; ++i) {
        //     groupsInfo.push(this._groups[i].serialize());
        // }

        // fields loaded from a document that this runtime does not model are written back untouched
        var data = LiteGraph.cloneObject(this._foreign_fields ?? {});
        Object.assign(data, {
            id: this.id,
            revision: this.revision,
            last_node_id: this.last_node_id,
            last_link_id: this.last_link_id,
            nodes: nodesInfo,
            links: links,
            groups: groupsInfo,
            config: this._serializeConfig(),
            extra: this._serializeExtra(),
            version: LiteGraph.SERIALIZATION_VERSION, // numeric schema version
            litegraph_version: LiteGraph.VERSION, // library that wrote the document
            litegraph_modes: LiteGraph.MODES_VERSION, // mode numbering (2: BYPASS = 4, ON_REQUEST = 5)
            state: { ...this.state }, // all id counters (nodes, links, groups, reroutes)
        });
        if (this.floating_links?.size || this._floating_links_field) {
            data.floatingLinks = [...this.floating_links.values()].map((floating) => ({ ...floating }));
        }
        if (!this._subgraph_node) data = this._serializeDefinitions(data, options.format ?? LiteGraph.subgraph_format);
        data = LGraph.prepareCompatibility(data, { compatibilityProfile: this.getCompatibilityProfile() });
        this.processCallbackHandlers("onSerialize",{
            def_cb: this.onSerialize
        }, data);
        
        LiteGraph.log_verbose("lgraph","serialize",data);

        return data;
    }

    /** config as saved: a new root document records the model it runs under */
    _serializeConfig() {
        // a copy: history snapshots must not share the live config object
        const config = { ...this.config, litegraph_compatibility: { version: 1, profile: this.getCompatibilityProfile() } };
        if (this._subgraph_node || this._execution_from_document) return config;
        config.execution ||= ExecutionEngine.resolveDefaultModel();
        if (config.execution !== "legacy") config.always_values ??= ExecutionEngine.valuesAtOnce(this) ? "at-once" : "next-step";
        return config;
    }

    // ---- execution model (Wave 6) -----------------------------------------------------------

    /** the name of the execution model this graph runs under (resolved from the root's config) */
    get executionModel() {
        return ExecutionEngine.modelNameFor(this);
    }

    /** the same as `setExecutionModel(name)`: one undo step; an unknown name throws */
    set executionModel(name) {
        this.setExecutionModel(name);
    }

    /** the rules of this graph's execution model */
    getExecutionRules() {
        return ExecutionEngine.rulesFor(this);
    }

    /** A saved model unavailable on this host keeps the graph inspectable and paused. */
    getExecutionBlockReason() {
        if (LiteGraph.profiles?.active) {
            const blocked = LiteGraph.profiles.runBlock(this);
            if (blocked) return blocked;
        }
        const requested = this.rootGraph.config?.execution;
        if (typeof requested !== "string" || !requested || ExecutionEngine.getModel(requested)) return null;
        return `Execution paused: model ${JSON.stringify(requested)} is unavailable.`;
    }

    /**
     * Sets the document's execution model (on the root graph's `config.execution`) as one undo step.
     * @param {string} name - a registered model ("ancestors", "step", "strict", "event", "legacy", ...)
     * @returns {boolean} true when it changed
     */
    setExecutionModel(name) {
        const root = this.rootGraph;
        if (!ExecutionEngine.getModel(name)) throw new Error(`unknown execution model "${name}"; known: ${ExecutionEngine.listModels().map((m) => m.name).join(", ")}`);
        if (root.config.execution === name) return false;
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("edit", this)) return false;
        root.transact("executionModel", () => {
            root.config = { ...root.config, execution: name };
            root.onGraphChanged({ action: "executionModel" });
        });
        root._emit("execution-model-changed", { model: name });
        return true;
    }

    /**
     * Chooses when ALWAYS nodes show a value that changes within a step, for this document (the root
     * graph's `config.always_values`), as one undo step: "at-once" for new graphs, "next-step" for
     * graphs saved before 0.18.3-rc.7. The setting LiteGraph.Execution.AlwaysValues can overrule it.
     * @param {"at-once"|"next-step"} choice
     * @returns {boolean} true when it changed
     */
    setAlwaysValues(choice) {
        if (choice !== "at-once" && choice !== "next-step") throw new Error(`unknown choice "${choice}"; known: at-once, next-step`);
        const root = this.rootGraph;
        const current = root.config.always_values ?? (root._execution_from_document ? "next-step" : "at-once");
        if (current === choice) return false;
        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("edit", this)) return false;
        root.transact("alwaysValues", () => {
            root.config = { ...root.config, always_values: choice };
            root.onGraphChanged({ action: "alwaysValues" });
            ExecutionEngine._unsettle();
        });
        return true;
    }

    /**
     * Checks the document against its execution model and the node declarations: invalid model or
     * mode, a `ticks` node that is not stepped, an ON_REQUEST event emitter, a loop without a body, a held
     * value that a loop changes and reads too early. Some issues have a `fix`, one undo step.
     * @returns {{model: string, issues: Array<{node: object, path: string|null, code: string, message: string, fix?: {label: string, run: Function}}>}}
     */
    checkExecution() {
        const report = ExecutionEngine.check(this);
        const root = this.rootGraph;
        // badges read the last report (LiteGraph.Node.ExecutionBadge)
        root._execution_issues = new Map(report.issues.map((issue) => [issue.node, issue]));
        return report;
    }

    /**
     * Checks the document's nodes against the runtime capabilities (B2, `LiteGraph.registerCapability`):
     * one `info` issue per missing capability, naming every node (subgraphs included) that needs it.
     * @param {{runtime?: Set<string>}} [options] - the capabilities to check against (default: probed now)
     * @returns {Array<{code: "missing-capability", severity: "info", capability: string, description: string, node: object, nodes: object[], paths: string[], message: string}>}
     */
    checkCapabilities({ runtime = LiteGraph.getRuntimeCapabilities() } = {}) {
        const users = new Map();
        this.rootGraph.visitNodes((node) => {
            for (const capability of LiteGraph.getMissingCapabilities(node.type, runtime)) {
                if (!users.has(capability)) users.set(capability, []);
                users.get(capability).push(node);
            }
        }, { descend: "all" });
        return [...users].map(([capability, nodes]) => {
            const description = LiteGraph.capabilities.get(capability)?.description ?? "";
            const titles = [...new Set(nodes.map((node) => node.title || node.type))];
            return {
                code: "missing-capability", severity: "info", capability, description,
                node: nodes[0], nodes, paths: nodes.map((node) => node.getPath()),
                message: `${nodes.length} node${nodes.length === 1 ? "" : "s"} need${nodes.length === 1 ? "s" : ""} ${capability}${description ? ` (${description})` : ""}, which this runtime lacks: ${titles.slice(0, 4).join(", ")}${titles.length > 4 ? ` and ${titles.length - 4} more` : ""}`,
            };
        });
    }

    /**
     * Checks the document's references with the registered reference kinds (C1,
     * `LiteGraph.registerReferenceKind`), inner graphs included. Unregistered kinds are not checked.
     * @returns {Array<{code: "invalid-reference", severity: string, kind: string, property: string, value: *, node: object, path: string, message: string, fix?: object}>}
     */
    checkReferences() {
        return LiteGraph.referenceKinds.check(this.rootGraph);
    }

    /**
     * Renames references in this graph and its inner graphs after the host gave its objects new ids
     * (one undo step). Definitions follow their instances; one without an instance is not touched.
     * @param {string} kind - a registered reference kind
     * @param {Map|object} map - old value → new value; other values stay
     * @returns {number} the properties changed
     */
    remapReferences(kind, map) {
        const kinds = LiteGraph.referenceKinds;
        const maps = kinds.maps({ [kind]: map });
        return this.transact("remapReferences", () => {
            const count = kinds.remapGraph(this, maps);
            if (count) this.onGraphChanged({ action: "remapReferences" });
            return count;
        }) ?? 0;
    }

    /**
     * Applies the model's default modes to the nodes of declared types (one undo step).
     * @returns {number} the nodes changed
     */
    applyExecutionModelModes() {
        const root = this.rootGraph;
        const changes = ExecutionEngine.modelModes(root);
        if (!changes.length) return 0;
        root.transact("executionModelModes", () => {
            for (const { node, mode } of changes) node.mode = mode;
            ExecutionEngine._unsettle();
            // a changed node inside a subgraph instance edits that instance: its definition is
            // synced from it when the document is saved (registerSubgraphDefinitions)
            for (const inner of new Set(changes.map(({ node }) => node.graph).filter((g) => g && g !== root))) inner.revision++;
            root.onGraphChanged({ action: "executionModelModes" });
        });
        return changes.length;
    }

    /** the outermost graph: subgraph instances' inner graphs lead up through their nodes */
    get rootGraph() {
        let graph = this;
        while (graph._subgraph_node?.graph) graph = graph._subgraph_node.graph;
        return graph;
    }

    /**
     * Adds the definitions of subgraph instances (at any depth) that the root registry does not
     * know yet, taken from their current inner graphs.
     */
    registerSubgraphDefinitions({ sync = false } = {}) {
        const root = this.rootGraph;
        if (root._syncingSubgraphDefinitions) return;
        const editedDefinitions = new Map();
        const visit = (graph, depth) => {
            if (depth > (LiteGraph.subgraph_max_depth ?? 32)) return;
            for (const node of graph._nodes) {
                if (!node?.subgraph) continue;
                const id = node.properties?.subgraph_id;
                if (typeof id === "string" && id) {
                    const known = root.subgraphs.has(id);
                    const edited = known && sync && node._definition_revision !== undefined && node.subgraph.revision !== node._definition_revision;
                    if (edited) {
                        editedDefinitions.set(id, { node, depth });
                    } else if (!known) {
                        const found = new Map();
                        const definition = SubgraphDefs.definitionOf(node.serialize(), found);
                        root.subgraphs.set(id, definition);
                        for (const [key, nested] of found) if (!root.subgraphs.has(key)) root.subgraphs.set(key, nested);
                    }
                    if (!known || node._definition_revision === undefined) node._definition_revision = node.subgraph.revision;
                }
                visit(node.subgraph, depth + 1);
            }
        };
        visit(this, 0);
        if (!editedDefinitions.size) return;
        root._syncingSubgraphDefinitions = true;
        try {
            // Refresh inner definitions first, before an enclosing instance can replace its children.
            const deepestFirst = [...editedDefinitions.values()].sort((a, b) => b.depth - a.depth);
            for (const { node } of deepestFirst) {
                const id = node.properties.subgraph_id;
                const found = new Map();
                const definition = SubgraphDefs.definitionOf(node.serialize(), found);
                definition.revision = (root.subgraphs.get(id)?.revision ?? 0) + 1;
                root.subgraphs.set(id, definition);
                for (const [key, nested] of found) if (!root.subgraphs.has(key)) root.subgraphs.set(key, nested);
                node._definition_revision = node.subgraph.revision;
                node._syncPromotedWidgets?.();
                for (const instance of root.findSubgraphInstances(id)) {
                    if (instance !== node && instance.graph) instance.refreshFromDefinition?.();
                }
            }
        } finally {
            root._syncingSubgraphDefinitions = false;
        }
    }

    /**
     * The node at a path from the root graph (see LGraphNode.getPath), or null.
     * @param {string} path - node ids joined by ":", e.g. "3:7:2"
     */
    resolvePath(path) {
        const parts = String(path ?? "").split(":").filter((part) => part !== "");
        let graph = this.rootGraph, node = null;
        for (const [index, part] of parts.entries()) {
            if (!graph) return null;
            const id = /^-?\d+$/.test(part) ? Number(part) : part;
            node = graph.getNodeById(id) ?? null;
            if (!node) return null;
            graph = index < parts.length - 1 ? node.subgraph : null;
        }
        return node;
    }

    /**
     * Inserts a subgraph node for a definition (a blueprint), as one undo step.
     * @param {object|string} definition - a definition, or the id of one in the root registry
     * @param {{pos?: number[], linked?: boolean, definitions?: object[], references?: object}} [options]
     *   linked: use that registry entry (instances share it); default: a copy with a new id.
     *   definitions: nested definitions the definition uses (a copy keeps identical ones shared and
     *   gives new ids to ones that differ from what this document has)
     *   references: `{kind: map}` renames references inside (C1); a linked definition is then copied
     * @returns {object} the subgraph node
     */
    insertDefinition(definition, { pos = [0, 0], linked = false, definitions = [], references = null } = {}) {
        const maps = references && LiteGraph.referenceKinds.maps(references);
        const root = this.rootGraph;
        const byId = typeof definition === "string";
        let node = null;
        this.transact("insertSubgraph", () => {
            let id;
            if (linked) {
                id = byId ? definition : definition?.id;
                if (!root.subgraphs.has(id)) {
                    if (byId) throw new Error(`insertDefinition: no definition ${id} in this document`);
                    const found = SubgraphDefs.collectDefinitions({ definitions: { subgraphs: [definition, ...definitions] } });
                    for (const [key, value] of found) if (!root.subgraphs.has(key)) root.subgraphs.set(key, value);
                }
            } else {
                const all = byId ? root.subgraphs : SubgraphDefs.collectDefinitions({ definitions: { subgraphs: [definition, ...definitions] } });
                const sourceId = byId ? definition : definition?.id;
                if (!all.has(sourceId)) throw new Error(`insertDefinition: unknown definition ${sourceId}`);
                id = this._addDefinitionCopy(root, sourceId, all);
            }
            node = LiteGraph.createNode("graph/subgraph");
            node.properties.subgraph_id = id;
            node.subgraph.id = id;
            node.pos = [pos[0], pos[1]];
            this.add(node);
            node.refreshFromDefinition();
            if (maps && LiteGraph.referenceKinds.remapInserted(node, maps, new Map([[id, linked ? LiteGraph.uuidv4() : id]]))) {
                if (!linked) root.subgraphs.delete(id); // registered again, as it is now
                this.registerSubgraphDefinitions();
            }
            node.title = root.subgraphs.get(id)?.name ?? node.title;
        });
        return node;
    }

    /** copies a definition and the nested ones it uses into the registry; returns the copy's id */
    _addDefinitionCopy(root, sourceId, all) {
        const used = [];
        const walk = (id) => {
            if (used.includes(id) || !all.has(id)) return;
            used.push(id);
            for (const next of SubgraphDefs.directDefinitionIds(all.get(id))) walk(next);
        };
        walk(sourceId);
        const remap = new Map();
        for (const id of used) {
            const known = root.subgraphs.get(id);
            const same = known && SubgraphDefs.canonical(known) === SubgraphDefs.canonical(all.get(id));
            remap.set(id, id === sourceId || (known && !same) ? LiteGraph.uuidv4() : id);
        }
        for (const id of used) {
            const target = remap.get(id);
            if (root.subgraphs.has(target)) continue; // an identical one is shared
            const copy = LiteGraph.cloneObject(all.get(id));
            copy.id = target;
            delete copy.definitions;
            for (const node of copy.nodes ?? []) {
                if (remap.has(node?.type)) node.type = remap.get(node.type);
                if (node?.properties && remap.has(node.properties.subgraph_id)) node.properties.subgraph_id = remap.get(node.properties.subgraph_id);
            }
            root.subgraphs.set(target, copy);
        }
        return remap.get(sourceId);
    }

    /**
     * Inserts a blueprint: a definition, or a document with definitions.subgraphs (the definition
     * its first instance uses, else the first one). Always a copy.
     * @param {object} json
     * @param {{pos?: number[]}} [options]
     */
    insertBlueprint(json, options = {}) {
        if (json && (Array.isArray(json.inputs) || json.inputNode) && Array.isArray(json.nodes)) {
            return this.insertDefinition(json, { ...options, linked: false, definitions: json.definitions?.subgraphs ?? [] });
        }
        const list = json?.definitions?.subgraphs ?? [];
        const ids = new Set(list.map((d) => d?.id));
        const instance = (json?.nodes ?? []).find((n) => ids.has(n?.type) || ids.has(n?.properties?.subgraph_id));
        const mainId = instance ? (ids.has(instance.type) ? instance.type : instance.properties.subgraph_id) : list[0]?.id;
        const main = list.find((d) => d?.id === mainId);
        if (!main) throw new Error("insertBlueprint: no subgraph definition in this document");
        return this.insertDefinition(main, { ...options, linked: false, definitions: list.filter((d) => d !== main) });
    }

    /** subgraph and function nodes (at any depth) that use a definition */
    findSubgraphInstances(id) {
        const found = [];
        const visit = (graph, depth) => {
            if (depth > (LiteGraph.subgraph_max_depth ?? 32)) return;
            for (const node of graph._nodes) {
                if (!node?.subgraph) continue;
                if (node.properties?.subgraph_id === id) found.push(node);
                visit(node.subgraph, depth + 1);
            }
        };
        visit(this.rootGraph, 0);
        return found;
    }

    /** root serialize: the definition registry, and in "definitions" format references for instances */
    _serializeDefinitions(data, format) {
        if (format === "definitions") return SubgraphDefs.toDefinitions(data, { definitions: this.subgraphs });
        if (this.subgraphs.size) {
            data.definitions = { ...(data.definitions ?? {}), subgraphs: [...this.subgraphs.values()].map((definition) => LiteGraph.cloneObject(definition)) };
        }
        return data;
    }

    /**
     * extra plus reroutes in the ComfyUI-compatible 0.4 form: reroutes that links use, and floating
     * ones (only floating links use them) with `floating: {slotType}`
     */
    _serializeExtra() {
        const used = this.getRerouteLinkIds();
        const floating = this._floatingRerouteSlots(used);
        const extra = { ...this.extra };
        const table = Object.create(null);
        for (const link of Object.values(this.links)) {
            const style = LLink.presentation(link);
            if (style) table[link.id] = style;
        }
        if (Object.keys(table).length) extra.linkPresentation = table;
        else delete extra.linkPresentation;
        if (!used.size && !floating.size) return extra;
        extra.reroutes = [
            ...[...used.keys()].map((id) => this.reroutes.get(id).serialize(used.get(id))),
            ...[...floating].map(([id, slotType]) => ({ ...this.reroutes.get(id).serialize([]), floating: { slotType } })),
        ].sort((a, b) => a.id - b.id);
        extra.linkExtensions = Object.values(this.links)
            .filter((link) => link && link.parentId !== undefined && used.has(link.parentId))
            .map((link) => ({ id: link.id, parentId: link.parentId }));
        return extra;
    }

    /**
     * Configure a graph from a serialized document.
     * @method configure
     * @param {Object} data serialized graph
     * @param {Boolean} keep_old retain graph-level settings, identity, clock and scheduling state;
     *   replace and retire the old contents, never append. Await whenIdle for asynchronous cleanup.
     * @returns {Boolean|null|undefined} whether node loading reported an error (null when canceled)
     */
    configure(data, keep_old, options = {}) {
        const retainedConfig = keep_old && data && !Object.hasOwn(data, "config") ? this.config : null;
        data = LGraph.prepareCompatibility(data, {
            compatibilityProfile: options.compatibilityProfile ?? this.unmarkedCompatibilityProfile,
            resolve: this.compatibilityResolver?.bind(this),
        });
        if (retainedConfig) data.config = { ...retainedConfig, ...data.config };
        this._configuring = (this._configuring ?? 0) + 1;
        let result;
        try {
            result = this._configure(data, keep_old);
        } finally {
            this._configuring--;
        }
        // legacy Reroute nodes become native reroutes on load (opt-in: LiteGraph.Compat.RerouteNodesOnLoad)
        if (!this._configuring && result !== null && result !== undefined && LiteGraph.settings?.get?.("LiteGraph.Compat.RerouteNodesOnLoad") === "convert" &&
            this._nodes.some(isRerouteNode)) {
            this.convertRerouteNodes();
        }
        return result;
    }

    /**
     * Brings a document's node modes to the current numbering (BYPASS = 4, ON_REQUEST = 5), in place:
     * the root, nested subgraphs and subgraph definitions. Which numbering a document uses:
     * - `litegraph_modes` 2 or more: current, nothing to do;
     * - `litegraph_version` without `litegraph_modes`: written by this library before the change,
     *   where 4 was ON_REQUEST: 4 becomes 5;
     * - neither (ComfyUI, upstream litegraph, other editors): 4 is BYPASS, as written, unless the
     *   setting `LiteGraph.Compat.UnmarkedMode4` (or `options.unmarked`) is "on_request".
     * In an old document, nodes listed in `extra.comfy_bypassed` (ComfyUI imports kept BYPASS as
     * NEVER) become BYPASS and the list is removed. The document is then marked with the current
     * `litegraph_modes`.
     * @param {object} data - a graph document
     * @param {{unmarked?: "bypass"|"on_request"}} [options]
     * @returns {{numbering: "current"|"old"|"unmarked", changed: number}}
     */
    static migrateModes(data, options = {}) {
        if (!data || typeof data !== "object") return { numbering: "current", changed: 0 };
        let numbering = "current";
        if (!(Number(data.litegraph_modes) >= 2)) numbering = data.litegraph_version ? "old" : "unmarked";
        let unmarked = options.unmarked;
        if (numbering === "unmarked" && !unmarked) {
            try { unmarked = LiteGraph.settings?.get("LiteGraph.Compat.UnmarkedMode4"); } catch { unmarked = undefined; }
        }
        const renumber = numbering === "old" || (numbering === "unmarked" && unmarked === "on_request");
        let changed = 0;
        if (renumber) {
            const seen = new Set();
            const visit = (graph) => {
                if (!graph || typeof graph !== "object" || seen.has(graph)) return;
                seen.add(graph);
                const bypassed = new Set(Array.isArray(graph.extra?.comfy_bypassed) ? graph.extra.comfy_bypassed : []);
                if (bypassed.size) delete graph.extra.comfy_bypassed;
                for (const node of Array.isArray(graph.nodes) ? graph.nodes : []) {
                    if (!node || typeof node !== "object") continue;
                    if (node.mode === 4) { node.mode = 5; changed++; }
                    else if (node.mode === 2 && bypassed.has(node.id)) { node.mode = 4; changed++; }
                    visit(node.subgraph);
                }
                for (const definition of graph.definitions?.subgraphs ?? []) visit(definition);
            };
            visit(data);
            if (changed) LiteGraph.log_info?.("lgraph", "migrateModes", `${changed} node(s) in mode 4 (On Request in the old numbering) now use mode 5`);
        }
        data.litegraph_modes = LiteGraph.MODES_VERSION;
        return { numbering, changed };
    }

    /** true while this graph, or a graph containing it, is being configured (loading) */
    get isConfiguring() {
        for (let graph = this; graph; graph = graph._subgraph_node?.graph) {
            if (graph._configuring) return true;
        }
        return false;
    }

    _configure(data, keep_old) {
        if (!data) {
            return;
        }
        // listeners may inspect or migrate data, or cancel loading (returns null, graph unchanged)
        if (this._emit("configuring", { data, keep_old: !!keep_old }, { cancelable: true })?.defaultPrevented) {
            return null;
        }

        if (!keep_old) {
            this.clear();
        } else {
            // keep_old retains graph-level state, not the contents being replaced.
            // Retire owners before IDs can be reused; do not replay Stop/Start or reset the clock.
            this._pending_start = null;
            const errors = this._retireNodes();
            this._groups?.forEach((group) => { group.graph = null; });
            this._groups = [];
            this.links = {};
            this.reroutes = new Map();
            this.floating_links = new Map();
            this._floating_links_field = false;
            try { this.sendActionToCanvas("clear"); } catch (error) { errors.push(error); }
            if (errors.length === 1) throw errors[0];
            if (errors.length) throw new AggregateError(errors, "Kept graph cleanup failed");
        }

        // mode numbering: documents from before numbering 2 (ON_REQUEST was 4) are renumbered once, here
        if (!this._subgraph_node) LGraph.migrateModes(data);

        // subgraph definitions: instances that reference one get their inner graph; the root keeps the registry
        let subgraphErrors = [];
        if (Array.isArray(data.definitions?.subgraphs)) {
            const inline = SubgraphDefs.toInline(data);
            data = inline.doc;
            subgraphErrors = inline.errors;
            for (const issue of [...inline.errors, ...inline.warnings]) LiteGraph.log_warn("lgraph", "configure", "subgraph definition", issue);
            if (!this._subgraph_node) {
                for (const [id, definition] of inline.definitions) this.subgraphs.set(id, definition);
            }
        }

        var nodes = data.nodes;

        // decode links info (they are very verbose)
        if (data.links && data.links.constructor === Array) {
            var links = [];
            for (var i = 0; i < data.links.length; ++i) {
                var link_data = data.links[i];
                if(!link_data) { // @BUG: "weird bug" originally
                    LiteGraph.log_warn("lgraph", "configure", "serialized graph link data contains errors, skipping.",link_data,i,data.links);
                    continue;
                }
                var link = new LLink();
                link.configure(link_data);
                const stored = data.extra?.linkPresentation?.[link.id];
                if (stored) Object.assign(link, LLink.presentation(stored), LLink.presentation(link_data));
                links[link.id] = link;
            }
            data.links = links;
        }

        // document identity and counters
        if (!keep_old) {
            this.id = typeof data.id === "string" && data.id ? data.id : LiteGraph.uuidv4();
        }
        const loadedState = { ...LGraph.createState(), ...(data.state && typeof data.state === "object" ? data.state : {}) };

        // copy all stored fields
        this._foreign_fields = {};
        for (let i in data) {
            if (["nodes", "groups", "id", "revision", "state", "reroutes", "floatingLinks", "subgraphs", "rootGraph", "compatibilityResolver", "unmarkedCompatibilityProfile"].includes(i)) continue; // handled explicitly
            if (LGraph.HOST_RUNTIME_FIELDS.includes(i)) continue; // the host's runtime attachments are never loaded (A3)
            if (!LGraph.serialized_fields.includes(i) && !i.startsWith("_") && !(i in this)) {
                // not part of this runtime's model (e.g. another editor's document state): keep it for serialize
                this._foreign_fields[i] = LiteGraph.cloneObject(data[i]);
            }
            if (i === "definitions") this.definitions = data[i]; // by name: see the constructor
            else this[i] = data[i]; // TODO should probably use LiteGraph.cloneObject
        }
        if (!keep_old) this._execution_from_document = true; // a document without config.execution runs as "legacy"

        var error = false;

        // create nodes
        this._nodes = [];
        const profiles = LiteGraph.profiles?.active ? LiteGraph.profiles : null;
        if (nodes) {
            for (let i = 0, l = nodes.length; i < l; ++i) {
                var n_info = nodes[i]; // stored info
                // a renamed type (an automatic replacement) loads as a placeholder and is replaced below, quietly
                const blocked = profiles?.typeBlock(this, n_info.type) ?? null; // off under the node profile or the host policy
                const renamed = !LiteGraph.registered_node_types[n_info.type] && LiteGraph.getNodeReplacement?.(n_info.type)?.auto && LiteGraph.settings?.get("LiteGraph.Packs.AutoReplace") !== false;
                var node = LiteGraph.registered_node_types[n_info.type] && !blocked ? LiteGraph.createNode(n_info.type, n_info.title) : null;
                if (!node) {
                    if (renamed) LiteGraph.log_debug("lgraph", "configure", "renamed node type", n_info.type, "->", renamed && LiteGraph.getNodeReplacement(n_info.type).new_type);
                    else if (blocked) LiteGraph.logDiagnostic("warn", "graph/load", `Node ${n_info.id} (${n_info.type}) is inactive: ${blocked.message}`);
                    else LiteGraph.logDiagnostic("warn", "graph/load", `Missing or invalid node type ${n_info.type} (node ${n_info.id})`);

                    // in case of error we create a replacement node to avoid losing info
                    node = new LiteGraph.LGraphNode();
                    node.last_serialization = n_info;
                    node.has_errors = true;
                    error = true;
                    // continue;
                }

                node.id = n_info.id; // id it or it will create a new id
                this.add(node, true, {doProcessChange: false}); // add before configure, otherwise configure cannot create links
            }

            // configure nodes afterwards so they can reach each other
            nodes.forEach((n_info) => {
                const node = this.getNodeById(n_info.id);
                node?.configure(n_info);
                // a placeholder shows its missing type (serialize keeps the stored title)
                if (node?.has_errors && node.last_serialization === n_info && !n_info.title) node.title = n_info.type;
            });
        }

        // replacement mappings marked auto (renamed types): applied while loading, without an undo step
        const replaced = this._applyAutoReplacements();
        // a slot the mapping cannot place loses its link: say so even when no listener reads `configured`
        const dropped = replaced.filter((entry) => entry.dropped.length);
        if (dropped.length) {
            const where = dropped.map((entry) => `${entry.from} → ${entry.to} (node ${this._subgraph_node ? this._subgraph_node.getPath() + ":" : ""}${entry.id}: ${entry.dropped.map((link) => `${link.kind} ${link.name || link.slot}`).join(", ")})`);
            LiteGraph.logDiagnostic("warn", "graph/load", `Automatic node replacement dropped links: ${where.join("; ")}. Map the renamed slots in the replacement's inputs or outputs.`, dropped);
        }
        // a replaced placeholder is no longer an error
        if (replaced.length) error = this._nodes.some((node) => PackRegistry.isMissingNodePlaceholder(node));

        // id counters: documents without (or with stale) last_*_id must not reuse ids
        this.state = {
            ...loadedState,
            lastNodeId: LGraph._maxNumericId(Math.max(loadedState.lastNodeId, Number(this.last_node_id) || 0), this._nodes.map((n) => n.id)),
            lastLinkId: LGraph._maxNumericId(Math.max(loadedState.lastLinkId, Number(this.last_link_id) || 0), Object.values(this.links ?? {}).map((l) => l?.id)),
        };

        // groups
        this._groups.length = 0;
        if (data.groups) {
            data.groups.forEach((groupData) => {
                const group = new LiteGraph.LGraphGroup();
                group.configure(groupData);
                this.add(group, true, {doProcessChange: false});
            });
        }

        this._orderChanged();
        if (!this._subgraph_node) this.registerSubgraphDefinitions();
        if (subgraphErrors.length) error = true;

        this.extra = data.extra ?? {};
        this._configureReroutes(data);
        // Drop dangling, duplicate and cyclic assignments after all three ID spaces exist.
        if (this._groups.some(group => group._memberIds)) {
            const resolved = LiteGraph.LGraphGroup.resolveMembership(this);
            for (const group of this._groups) {
                if (group._memberIds) group._memberIds = LiteGraph.LGraphGroup._ids(resolved.direct(group));
            }
        }
        if (!keep_old || Number.isFinite(data.revision)) {
            this.revision = Number.isFinite(data.revision) ? data.revision : 0;
        }

        this.processCallbackHandlers("onConfigure",{
            def_cb: this.onConfigure
        }, data);

        // TODO implement: when loading (configuring) a whole graph, skip calling graphChanged on every single configure
        if (!data._version) {
            this.onGraphChanged({action: "graphConfigure", doSave: false}); // this._version++;
        } else {
            LiteGraph.log_debug("lgraph", "configure", "skip onGraphChanged when configure passing version too!"); // atlasan DEBUG REMOVE
        }
        this.setDirtyCanvas(true, true);
        this._emit("configured", { data, error, replaced });
        this._pendingChangeKinds = null;
        if (!this._subgraph_node) {
            // a loaded document is saved as it is; undo and rollbacks compare with the saved revision
            if (!this._configureReason) this._savedRevision = this.revision;
            this._modifiedExtra = false;
            this._emit("graph-changed", { kind: "configure", kinds: ["configure"], action: "configure", revision: this.revision, graph: this, reason: this._configureReason ?? "load" });
            this._updateModified();
        }
        if (!this._subgraph_node && this._events?.has("missing-nodes")) {
            const report = this.getMissingNodes();
            if (report.length) this._emit("missing-nodes", { report, reason: this._configureReason ?? "load" });
        }
        // execution diagnostics of the loaded document (only when someone listens)
        if (!this._subgraph_node && this._events?.has("execution-check")) {
            const report = this.checkExecution();
            this._emit("execution-check", { report, reason: this._configureReason ?? "load" });
        }
        return error;
    }

    /** the refused result when the host policy does not allow opening documents, else null */
    _importBlock() {
        if (!LiteGraph.profiles?.active || LiteGraph.profiles.permits("import", this)) return null;
        return { ok: false, error: true, report: GraphLoader.failure("not-allowed", LiteGraph.profiles.canPerform("import", { graph: this }).reason) };
    }

    /**
     * Inserts a fragment (LGraphCanvas.serializeSelection, a saved snippet) with fresh ids, as one
     * undo step. Needs no canvas; LGraphCanvas.insertFragment also selects what was inserted.
     * @param {object} fragment
     * @param {number[]|null} [pos] - where its top-left corner goes; default: the places it was saved with
     * @param {{connectUnselected?: boolean, canvas?: LGraphCanvas, references?: object}} [options] - connectUnselected keeps links
     *   that came from nodes outside the copied selection; canvas: the one acting, for a host policy;
     *   references: `{kind: map}` renames references in what is inserted, inner graphs included (C1).
     *   Listeners of `fragment-inserting` can change these and the fragment, or cancel
     * @returns {{nodes: object[], groups: object[], skipped: string[]}} skipped: types that are not
     *   registered, one entry per node left out
     */
    insertFragment(fragment, pos = null, { connectUnselected = false, canvas = null, references = null } = {}) {
        const result = { nodes: [], groups: [], skipped: [] };
        if (!fragment || !Array.isArray(fragment.nodes)) return result;
        if (fragment.nodes.length && LiteGraph.profiles?.active && !LiteGraph.profiles.permits("create", this, canvas ? { canvas } : {})) return result;
        const root = this.rootGraph;
        if (root._events?.has("fragment-inserting")) {
            // a listener gets its own copy: the clipboard may be pasted again
            const detail = { graph: this, fragment: LiteGraph.cloneObject(fragment), references: { ...references } };
            if (root._emit("fragment-inserting", detail, { cancelable: true })?.defaultPrevented) return result;
            ({ fragment, references } = detail);
        }
        const maps = references && Object.keys(references).length ? LiteGraph.referenceKinds.maps(references) : null;
        const definitionIds = new Map(); // definitions whose references changed: old id -> new id
        const nodesData = fragment.nodes;
        const groupsData = Array.isArray(fragment.groups) ? fragment.groups : [];
        // top-left of everything inserted
        let minX = Infinity, minY = Infinity;
        for (const data of nodesData) { minX = Math.min(minX, data.pos[0]); minY = Math.min(minY, data.pos[1]); }
        for (const data of groupsData) { minX = Math.min(minX, data.bounding[0]); minY = Math.min(minY, data.bounding[1]); }
        if (!Number.isFinite(minX)) return result;
        const dx = pos ? pos[0] - minX : 0, dy = pos ? pos[1] - minY : 0;

        const insert = () => {
            const created = nodesData.map((data) => {
                const node = LiteGraph.createNode(data.type);
                if (!node) {
                    result.skipped.push(data.type);
                    return null;
                }
                node.configure(LiteGraph.cloneObject(data));
                if (maps) LiteGraph.referenceKinds.remapInserted(node, maps, definitionIds);
                node.id = -1; // a fresh id
                node.pos[0] += dx;
                node.pos[1] += dy;
                if (!this.add(node)) return null; // refused: the type is off here
                result.nodes.push(node);
                return node;
            });
            const groupMap = new Map(), pending = new Map();
            for (const data of groupsData) {
                const group = new LiteGraph.LGraphGroup();
                const copy = LiteGraph.cloneObject(data);
                delete copy.id;
                group.configure(copy);
                if (group._memberIds) pending.set(group, group._memberIds);
                group._memberIds = null; // source ids must never claim objects in the destination
                group._bounding[0] += dx;
                group._bounding[1] += dy;
                this.add(group);
                if (group.graph !== this) continue;
                groupMap.set(data.id, group);
                result.groups.push(group);
            }
            const rerouteMap = new Map(); // reroute id in the fragment -> new reroute
            for (const entry of fragment.links ?? []) {
                const [originIndex, originSlot, targetIndex, targetSlot, originId, chain] = entry;
                let origin = originIndex != null ? created[originIndex] : null;
                if (!origin && originIndex == null && connectUnselected && originId != null) origin = this.getNodeById(originId);
                const target = created[targetIndex];
                if (!origin || !target) {
                    if (originIndex != null) LiteGraph.log_warn("Warning, nodes missing on pasting");
                    continue;
                }
                const link = origin.connect(originSlot, target, targetSlot);
                if (link) Object.assign(link, LiteGraph.LLink.presentation(entry[6]));
                if (!link || !Array.isArray(chain)) continue;
                for (const old of chain) { // origin -> target order
                    if (rerouteMap.has(old.id)) {
                        link.parentId = rerouteMap.get(old.id).id; // shared with an earlier link
                    } else {
                        rerouteMap.set(old.id, this.addReroute([old.pos[0] + dx, old.pos[1] + dy], link));
                    }
                }
            }
            const nodeMap = new Map(nodesData.map((data, i) => [fragment.nodeIds?.[i] ?? data.id, created[i]]));
            for (const group of result.groups) {
                const ids = pending.get(group);
                const remap = (entries, map) => entries.map(id => map.get(id)?.id).filter(id => id != null);
                if (ids) group._memberIds = {
                    nodes: remap(ids.nodes, nodeMap), groups: remap(ids.groups, groupMap), reroutes: remap(ids.reroutes, rerouteMap),
                };
                const modes = group.extra_fields?.litegraphNodeModes;
                if (Array.isArray(modes)) group.extra_fields.litegraphNodeModes = modes
                    .filter(row => nodeMap.get(row.id)).map(row => ({ ...row, id: nodeMap.get(row.id).id }));
            }
            this.onGraphChanged({ action: "paste", doSave: true });
        };
        this.transact("insertFragment", () => this._holdExecutionOrder(insert));
        root._emit("fragment-inserted", { graph: this, ...result });
        if (result.skipped.length) {
            LiteGraph.logDiagnostic("warn", "graph/paste", `Left out ${result.skipped.length} node(s) of unregistered types: ${[...new Set(result.skipped)].join(", ")}`);
        }
        return result;
    }

    /**
     * Configures the graph from untrusted data (a file, a drop, a pushed document): validates it
     * first with LiteGraph.validateGraphData and loads the cleaned copy. A refused document leaves
     * the graph unchanged. A report with issues is emitted as `load-report {report, ok, source}`.
     * Trusted in-memory data can still use configure() directly.
     * @param {*} data serialized graph; never changed
     * @param {{repair?: boolean, limits?: object, allowType?: Function, source?: string, keep_old?: boolean}} [options]
     *   repair defaults to true; source names where the data came from (default "data")
     * @returns {{ok: boolean, error: boolean, report: object}} error: configure() reported missing or broken nodes
     */
    configureValidated(data, options = {}) {
        const { source = "data", repair = true, keep_old = false, compatibilityProfile, ...validation } = options;
        const denied = this._importBlock();
        if (denied) return denied;
        const result = LiteGraph.validateGraphData(data, { ...validation, repair });
        const { report } = result;
        if (!result.ok || report.issues.length) {
            const summary = GraphLoader.formatReport(report);
            if (result.ok) LiteGraph.logDiagnostic("warn", "graph/load", `Loaded ${source} with fixes: ${summary}`, report);
            else LiteGraph.logDiagnostic("error", "graph/load", `Refused ${source}: ${summary}`, report);
            this._emit("load-report", { report, ok: result.ok, source });
        }
        if (!result.ok) return { ok: false, error: true, report };
        try {
            const error = this.configure(result.data, keep_old, { compatibilityProfile });
            return { ok: true, error: !!error, report };
        } catch (error) {
            if (!error.code?.startsWith("compatibility-")) throw error;
            const refused = GraphLoader.failure(error.code, error.message);
            this._emit("load-report", { report: refused, ok: false, source });
            return { ok: false, error: true, report: refused };
        }
    }

    /** data opened from a file, URL or drop: checked as the setting LiteGraph.Loader.OnOpen says */
    _configureOpened(text, source) {
        const denied = this._importBlock();
        if (denied) return denied;
        let data;
        try {
            data = typeof text === "string" ? JSON.parse(text) : text;
        } catch (error) {
            const report = GraphLoader.failure("bad-json", `not a JSON document: ${error.message}`);
            LiteGraph.logDiagnostic("error", "graph/load", `Refused ${source}: ${report.issues[0].message}`, report);
            this._emit("load-report", { report, ok: false, source });
            return { ok: false, error: true, report };
        }
        let mode = "repair";
        try { mode = LiteGraph.settings?.get("LiteGraph.Loader.OnOpen") ?? "repair"; } catch { mode = "repair"; }
        if (mode === "off") {
            try { return { ok: true, error: !!this.configure(data), report: null }; }
            catch (error) {
                if (!error.code?.startsWith("compatibility-")) throw error;
                return { ok: false, error: true, report: GraphLoader.failure(error.code, error.message) };
            }
        }
        return this.configureValidated(data, { repair: mode !== "strict", source });
    }

    /**
     * Loads graph data from a given URL or file and configures the graph accordingly. The data is
     * untrusted: it is validated as the setting `LiteGraph.Loader.OnOpen` says ("repair" by default,
     * "strict", or "off" for configure() as before); see configureValidated.
     * @param {string | File | Blob} url - The URL or file to load the graph data from.
     * @param {Function} callback - called when loading completes with `{ok, error, report}`
     *   (report is null when validation is off and the document was read).
     */
    // @TODO implement Node.JS loading? check string for being a graph
    load(url, callback) {
        const isBlob = typeof Blob !== "undefined" && url instanceof Blob;
        const source = isBlob ? (url.name || "file") : url;
        const complete = (text) => {
            const result = this._configureOpened(text, source);
            callback?.(result);
        };
        const fail = (message) => {
            const report = GraphLoader.failure("read-failed", message);
            LiteGraph.log_warn("lgraph", "load", `refused ${source}: ${message}`);
            this._emit("load-report", { report, ok: false, source });
            callback?.({ ok: false, error: true, report });
        };

        // from file
        if (isBlob) {
            const reader = new FileReader();
            reader.addEventListener("load", (event) => complete(event.target.result));
            reader.addEventListener("error", () => fail("could not read the workflow file"));
            reader.addEventListener("abort", () => fail("workflow file read was cancelled"));
            reader.readAsText(url);
            return;
        }

        const request = new XMLHttpRequest();
        request.onload = () => {
            if (request.status >= 200 && request.status < 300) complete(request.response);
            else fail(`workflow request returned HTTP ${request.status}`);
        };
        request.onerror = () => fail("could not reach the workflow URL");
        request.onabort = () => fail("workflow request was cancelled");
        request.ontimeout = () => fail("workflow request timed out");
        request.open("GET", url, true);
        request.send(null);
    }

    /**
    * Meant to serve the history-saving mechanism
    * @method onGraphSaved
    * @param {object} optsIn options
    */
    onGraphSaved(optsIn = {}) {
        var optsDef = {};
        var opts = Object.assign(optsDef,optsIn);

        LiteGraph.log_debug("onGraphSaved",opts);

        this.savedVersion = this._version;
    }

    /**
    * Meant to serve the history-saving mechanism
    * @method onGraphSaved
    * @param {object} optsIn options
    */
    onGraphLoaded(optsIn = {}) {
        var optsDef = {};
        var opts = Object.assign(optsDef,optsIn);

        LiteGraph.log_debug("onGraphLoaded",opts);

        this.savedVersion = this._version;
    }

    /** Undo and rollback preserve in-progress instance edits without committing the definition. */
    _historySnapshot() {
        const definitionRevisions = Object.create(null);
        const visit = (graph, depth) => {
            if (depth > (LiteGraph.subgraph_max_depth ?? 32)) return;
            for (const node of graph._nodes) {
                if (!node.subgraph) continue;
                if (node._definition_revision !== undefined && node.subgraph.revision !== node._definition_revision) {
                    definitionRevisions[node.getPath()] = node._definition_revision;
                }
                visit(node.subgraph, depth + 1);
            }
        };
        visit(this, 0);
        return {
            graphSave: this.serialize({ format: "inline", syncSubgraphs: false }),
            definitionRevisions,
            subgraphInterface: this._subgraph_node?._historyInterface?.(),
        };
    }

    _configureHistorySnapshot({ graphSave, definitionRevisions = {}, subgraphInterface }) {
        const host = this._subgraph_node;
        let result; // of configure: null when a listener cancelled the load
        if (subgraphInterface && host?._restoreHistoryInterface) {
            host._restoreHistoryInterface(subgraphInterface, () => { result = this.configure(graphSave); });
        } else {
            result = this.configure(graphSave);
        }
        for (const [path, revision] of Object.entries(definitionRevisions)) {
            const node = this.resolvePath(path);
            if (node?.subgraph) node._definition_revision = revision;
        }
        return result;
    }

    /**
    * Ment to be track down every change annotating the action, the history and prevent-exit mechanism, call to change _version
    * @method onGraphChanged
    * @param {object} optsIn options
    */
    onGraphChanged(optsIn = {}) {
        var optsDef = {
            action: "",
            doSave: true, // log action in graph.history
            doSaveGraph: true, // save
        };
        var opts = Object.assign(optsDef,optsIn);

        this._version++;
        if (opts.doSave && this._transaction) {
            // recorded once when the outermost transaction commits
            this._transaction.changed = true;
            return;
        }
        if (opts.doSave) {
            this.revision++; // a saved (user-level) change to the document
            this._emit("changed", { action: opts.action, revision: this.revision });
            this._reportChange(opts.action);
        }

        if(opts.action) {
            LiteGraph.log_debug("Graph change",opts.action);
        } else {
            LiteGraph.log_debug("Graph change, no action",opts);
        }

        // TAG: EXTENSION, COULD extract and MOVE history to feature ?
        if(opts.doSave && LiteGraph.actionHistory_enabled) {

            LiteGraph.log_debug("LG_history","onGraphChanged couldSAVE :: "+opts.action); // debug history
            
            var oHistory = { actionName: opts.action };
            if(opts.doSaveGraph) {
                // this seems a heavy method, but the alternative is way more complex: every action has to have its contrary
                oHistory = Object.assign(oHistory, this._historySnapshot());
                const before = this.history.actionHistory[this.history.actionHistoryVersions[this.history.actionHistoryPtr]];
                oHistory.graphSave = storeDocument(oHistory.graphSave, before?.graphSave);
                LiteGraph.log_debug("LG_history","onGraphChanged SAVED",oHistory); // debug history
            }

            let obH = this.history;

            // check if pointer has gone back: remove newest
            while(obH.actionHistoryPtr < obH.actionHistoryVersions.length-1) {
                LiteGraph.log_debug("LG_history","popping: gone back? "+(obH.actionHistoryPtr+" < "+(obH.actionHistoryVersions.length-1))); // debug history
                obH.actionHistoryVersions.pop();
            }
            // check if maximum saves
            if(obH.actionHistoryVersions.length>=LiteGraph.actionHistoryMaxSave) {
                var olderSave = obH.actionHistoryVersions.shift();
                LiteGraph.log_debug("LG_history","maximum saves reached: "+obH.actionHistoryVersions.length+", remove older: "+olderSave); // debug history
                obH.actionHistory[olderSave] = false; // unset
            }

            // update pointer
            obH.actionHistoryPtr = obH.actionHistoryVersions.length;
            obH.actionHistoryVersions.push(obH.actionHistoryPtr);

            // save to pointer
            obH.actionHistory[obH.actionHistoryPtr] = oHistory;

            this.onGraphSaved({ iVersion: obH.actionHistoryPtr });

            LiteGraph.log_debug("LG_history","saved: "+obH.actionHistoryPtr,oHistory.actionName,obH.actionHistoryPtr); // debug history
        }
    }

    /**
    * Go back in action history
    * @method actionHistoryBack
    * @param {object} optsIn options
    */
    actionHistoryBack(optsIn = {}) {
        var optsDef = { steps: 1 };
        var opts = Object.assign(optsDef,optsIn);

        var obH = this.history;

        if (obH.actionHistoryPtr != undefined && obH.actionHistoryPtr >= 0) {
            obH.actionHistoryPtr -= opts.steps;
            LiteGraph.log_debug("LG_history","step back: "+obH.actionHistoryPtr); // debug history
            if (!this.actionHistoryLoad({iVersion: obH.actionHistoryPtr})) {
                LiteGraph.log_warn("LG_history","Load failed, restore pointer? "+obH.actionHistoryPtr); // debug history
                // history not found?
                obH.actionHistoryPtr += opts.steps;
                return false;
            }else{
                LiteGraph.log_debug("LG_history","loaded back: "+obH.actionHistoryPtr); // debug history
                LiteGraph.log_debug(this.history);
                return true;
            }
        }else{
            LiteGraph.log_debug("LG_history","is already at older state");
            return false;
        }
    }

    /**
    * Go forward in action history
    * @method actionHistoryForward
    * @param {object} optsIn options
    */
    actionHistoryForward(optsIn = {}) {
        var optsDef = { steps: 1 };
        var opts = Object.assign(optsDef,optsIn);

        var obH = this.history;

        if (obH.actionHistoryPtr<obH.actionHistoryVersions.length) {
            obH.actionHistoryPtr += opts.steps;
            LiteGraph.log_debug("LG_history","step forward: "+obH.actionHistoryPtr); // debug history
            if (!this.actionHistoryLoad({iVersion: obH.actionHistoryPtr})) {
                LiteGraph.log_warn("LG_history","Load failed, restore pointer? "+obH.actionHistoryPtr); // debug history
                // history not found?
                obH.actionHistoryPtr -= opts.steps;
                return false;
            }else{
                LiteGraph.log_debug("LG_history","loaded forward: "+obH.actionHistoryPtr); // debug history
                return true;
            }
        }else{
            LiteGraph.log_debug("LG_history","is already at newer state");
            return false;
        }
    }

    /**
    * Load from action history
    * @method actionHistoryLoad
    * @param {object} optsIn options
    */
    actionHistoryLoad(optsIn = {}) {
        var optsDef = {
            iVersion: false,
            backStep: false,
        };
        var opts = Object.assign(optsDef,optsIn);

        var obH = this.history;

        if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("edit", this)) return false;
        if(obH.actionHistory[opts.iVersion] && obH.actionHistory[opts.iVersion].graphSave) {
            this._configureReason = "history";
            // changes that loading itself makes are not part of this history
            this.history = { actionHistory: [], actionHistoryVersions: [], actionHistoryPtr: 0 };
            try {
                // a copy: loading may keep or change what it is given, and entries share their parts
                this._configureHistorySnapshot(LiteGraph.cloneObject(obH.actionHistory[opts.iVersion]));
            } finally {
                this._configureReason = null;
                this.history = obH;
            }
            LiteGraph.log_debug("history loaded: "+opts.iVersion,obH.actionHistory[opts.iVersion].actionName); // debug history
            this.onGraphLoaded({ iVersion: opts.iVersion });
            return true;
        }else{
            return false;
        }
    }
    
    /**
     * Connects two nodes by matching types: each output of `node_from` to a compatible input of
     * `node_to`, free inputs first.
     * @method autoConnectNodes
     * @param {object} [optsIn] - `keep_alredy_connected` (default true): outputs that already have
     *   links connect too; `replace` (default true): when no compatible input is free, an occupied
     *   one is used and its link replaced (false: never); `freeOutputsFirst` (default false):
     *   outputs without links pick inputs first
     * @returns {LLink[]|false} the links made
     **/
    autoConnectNodes(node_from, node_to, optsIn = {}) {
        var optsDef = {
            keep_alredy_connected: true,
            replace: true,
            freeOutputsFirst: false,
        };
        var opts = Object.assign(optsDef,optsIn);

        if(!node_from || !node_to || !node_from.outputs || !node_from.outputs.length || !node_to.inputs || !node_to.inputs.length){
            return false;
        }
        const order = node_from.outputs.map((_output, index) => index);
        const linked = (index) => (node_from.outputs[index].links?.length ?? 0) > 0;
        if (opts.freeOutputsFirst) order.sort((a, b) => Number(linked(a)) - Number(linked(b)));
        const made = [];
        for (const iO of order) {
            const output = node_from.outputs[iO];
            if (!opts.keep_alredy_connected && linked(iO)) continue;
            const link = node_from.connectByType(iO, node_to, output.type, {
                preferFreeSlot: true,
                doNotUseOccupied: opts.replace === false,
            });
            if (link) made.push(link);
        }
        return made;
    }

    updateNodeLinks(node, is_input, slots_from, slots_to){
        LiteGraph.log_debug("lgraph","updateNodeLinks","looking for links", node.id, is_input, slots_from, slots_to)
        
        // cycle links
        for (var i in this.links) {
            var link_info = this.links[i];
            if (link_info===null || !link_info) {
                continue;
            }
            if(is_input){
                if(link_info.target_id == node.id){
                    // found link with target the node
                    if(link_info.target_slot == slots_from){
                        // found link with target the slot
                        LiteGraph.log_debug("lgraph","updateNodeLinks","updating link input", this.links[i], node, is_input, slots_from, slots_to)
                        this.links[i].target_slot = slots_to;
                    }
                }
            }else{
                if(link_info.origin_id == node.id){
                    // found link with origin the node
                    if(link_info.origin_slot == slots_from){
                        // found link with origin the slot
                        LiteGraph.log_debug("lgraph","updateNodeLinks","updating link output", this.links[i], node, is_input, slots_from, slots_to)
                        this.links[i].origin_slot = slots_to;
                    }
                }
            }
        }

    }
}

// the hook API (registerCallbackHandler, processCallbackHandlers, onHook, ...)
installHooks(LGraph);
