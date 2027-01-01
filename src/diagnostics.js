import { PackRegistry } from "./packs.js";
import { InvalidData } from "./invaliddata.js";

const SEVERITY_ORDER = Object.freeze({ error: 0, warning: 1, info: 2 });

/** event-dropped reasons the store does not keep: a muted (NEVER) target drops its events on purpose */
const QUIET_DROP_REASONS = new Set(["mode"]);

/**
 * The diagnostics store of a document (host runtime contract C4): one list of problems and notes,
 * whatever found them, for a host's diagnostics bar.
 *
 * ```js
 * const store = graph.diagnostics;               // created on first read, on the root graph
 * store.list();                                  // [{id, code, severity, source, path, message, fix?, ...}]
 * graph.events.on("diagnostics-changed", () => bar.render(store.list()));
 * store.report({ source: "host", code: "unbound", path: node.getPath(), message: "Not bound" });
 * store.clear("host");
 * ```
 *
 * Entries come from three places:
 * - **events** the graph emits: `node-error` (source `node-error`), `event-dropped` (`event-dropped`),
 *   `invalid-data` (`invalid-data`; the entry goes when the node gets a usable value),
 *   `load-report` and the links `configured` dropped (`load`);
 * - **providers**, recomputed after the document changes: `missing-nodes`, `execution`
 *   (`getExecutionBlockReason` and `checkExecution`) and `capabilities` (`checkCapabilities`, one
 *   `info` per missing capability, naming every node that needs it) and `references`
 *   (`checkReferences`, what the host's reference kinds refuse). Hosts add their own with
 *   `setProvider(source, fn)`;
 * - **`report()`** for anything else.
 *
 * Fixing a cause clears its entry: a provider's entries are replaced each time it runs; a node-error
 * entry goes when the node's fault is cleared, the node is removed or the graph starts again; load
 * entries go when another document loads.
 *
 * Cost: nothing until `graph.diagnostics` is read. After that, a report is one Map lookup; a repeat
 * report only counts (`count`) and emits nothing; providers run after a change only when someone
 * listens to `diagnostics-changed` (once per microtask) or reads the store, never per step;
 * `diagnostics-changed` is emitted at most once per microtask.
 */
export class GraphDiagnostics {

    /** the severities, most severe first */
    static SEVERITIES = Object.freeze(["error", "warning", "info"]);

    /** sources the store feeds itself */
    static BUILTIN_SOURCES = Object.freeze(["node-error", "event-dropped", "invalid-data", "load", "missing-nodes", "execution", "capabilities", "references"]);

    /**
     * @param {object} graph - the root graph (LGraph); use `graph.diagnostics` rather than this
     */
    constructor(graph) {
        this.graph = graph;
        /** @type {Map<string, object>} entries by identity (source, code, path, key) */
        this._entries = new Map();
        /** @type {Map<string, Function>} */
        this._providers = new Map();
        this._dirty = false;
        this._flushQueued = false;
        this._emitQueued = false;
        this._changedSources = new Set();
        this._nextId = 1;
        this._loadReported = false;
        this._disposers = [];
        this._listen();
        this.setProvider("missing-nodes", GraphDiagnostics.missingNodes);
        this.setProvider("execution", GraphDiagnostics.execution);
        this.setProvider("capabilities", GraphDiagnostics.capabilities);
        this.setProvider("references", GraphDiagnostics.references);
    }

    // ---- reading ----------------------------------------------------------------------------------

    /** number of entries (providers recomputed first when the document changed) */
    get size() {
        this._flushIfDirty();
        return this._entries.size;
    }

    /** entries by severity: `{error, warning, info}` */
    get counts() {
        this._flushIfDirty();
        const counts = { error: 0, warning: 0, info: 0 };
        for (const entry of this._entries.values()) counts[entry.severity]++;
        return counts;
    }

    /**
     * The entries, most severe first (in report order within a severity).
     * @param {{source?: string, severity?: string, path?: string|null, code?: string}} [filter]
     * @returns {object[]} a new array; the entries are the store's, read them only
     */
    list({ source, severity, path, code } = {}) {
        this._flushIfDirty();
        const result = [];
        for (const entry of this._entries.values()) {
            if (source !== undefined && entry.source !== source) continue;
            if (severity !== undefined && entry.severity !== severity) continue;
            if (path !== undefined && entry.path !== path && !entry.paths?.includes(path)) continue;
            if (code !== undefined && entry.code !== code) continue;
            result.push(entry);
        }
        return result.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.id - b.id);
    }

    [Symbol.iterator]() {
        return this.list()[Symbol.iterator]();
    }

    /** the entry with this id, or null */
    get(id) {
        this._flushIfDirty();
        for (const entry of this._entries.values()) if (entry.id === id) return entry;
        return null;
    }

    /** the node an entry points at (its `node`, else its path resolved now), or null */
    nodeOf(entry) {
        if (entry?.node?.graph) return entry.node;
        return entry?.path ? this.graph.resolvePath(entry.path) : null;
    }

    /** plain data (no nodes, no fix functions), e.g. to send to another process */
    toJSON() {
        return this.list().map(({ id, code, severity, source, path, paths, message, fix, count, key }) => ({
            id, code, severity, source, path,
            ...(paths ? { paths: [...paths] } : {}),
            ...(key !== undefined ? { key } : {}),
            message, count,
            ...(fix ? { fix: { label: fix.label } } : {}),
        }));
    }

    // ---- writing ----------------------------------------------------------------------------------

    /**
     * Adds an entry, or updates the one with the same source, code, path and key (its `count` goes
     * up; `diagnostics-changed` is emitted only when its severity, message or fix changed).
     * @param {{code: string, message: string, severity?: "error"|"warning"|"info", source?: string,
     *   path?: string|null, node?: object, nodes?: object[], paths?: string[], key?: string,
     *   fix?: {label: string, run?: Function}, data?: *}} entry - severity defaults to "warning",
     *   source to "host"; path defaults to the node's path, or null for the whole document
     * @returns {object} the stored entry
     */
    report(entry) {
        if (!entry || typeof entry.code !== "string" || !entry.code) throw new TypeError("diagnostics.report: entry.code must be a non-empty string");
        if (typeof entry.message !== "string") throw new TypeError("diagnostics.report: entry.message must be a string");
        const severity = entry.severity ?? "warning";
        if (!(severity in SEVERITY_ORDER)) throw new TypeError(`diagnostics.report: unknown severity "${severity}"; use error, warning or info`);
        const source = entry.source ?? "host";
        const node = entry.node ?? null;
        const path = entry.path !== undefined ? entry.path : (node?.getPath?.() ?? null);
        const identity = GraphDiagnostics._identity(source, entry.code, path, entry.key);
        const existing = this._entries.get(identity);
        if (existing) {
            existing.count++;
            const changed = existing.severity !== severity || existing.message !== entry.message || existing.fix?.label !== entry.fix?.label;
            existing.severity = severity;
            existing.message = entry.message;
            existing.node = node;
            if (entry.nodes) existing.nodes = entry.nodes;
            if (entry.paths) existing.paths = entry.paths;
            if (entry.fix !== undefined) existing.fix = entry.fix;
            if (entry.data !== undefined) existing.data = entry.data;
            if (changed) this._changed(source);
            return existing;
        }
        const stored = {
            id: this._nextId++, code: entry.code, severity, source, path, message: entry.message, node, count: 1,
        };
        if (entry.key !== undefined) stored.key = entry.key;
        if (entry.nodes) stored.nodes = entry.nodes;
        if (entry.paths) stored.paths = entry.paths;
        if (entry.fix) stored.fix = entry.fix;
        if (entry.data !== undefined) stored.data = entry.data;
        this._entries.set(identity, stored);
        this._changed(source);
        return stored;
    }

    /**
     * Removes entries: all of them, those of a source, or those of a source that match a filter.
     * @param {string} [source]
     * @param {{path?: string|null, code?: string, key?: string, node?: object}} [filter]
     * @returns {number} entries removed
     */
    clear(source, filter) {
        let removed = 0;
        for (const [identity, entry] of this._entries) {
            if (source !== undefined && entry.source !== source) continue;
            if (filter) {
                if (filter.path !== undefined && entry.path !== filter.path) continue;
                if (filter.code !== undefined && entry.code !== filter.code) continue;
                if (filter.key !== undefined && entry.key !== filter.key) continue;
                if (filter.node !== undefined && entry.node !== filter.node) continue;
            }
            this._entries.delete(identity);
            this._changed(entry.source);
            removed++;
        }
        return removed;
    }

    /** removes one entry (as `list` returned it) */
    remove(entry) {
        for (const [identity, stored] of this._entries) {
            if (stored === entry || stored.id === entry?.id) {
                this._entries.delete(identity);
                this._changed(stored.source);
                return true;
            }
        }
        return false;
    }

    // ---- providers --------------------------------------------------------------------------------

    /**
     * Sets the function that computes a source's entries, or removes it (`null`; its entries go
     * too). Providers run on `refresh` and after the document changes: within the microtask when
     * someone listens to `diagnostics-changed`, else on the next read (`list`, `size`, `counts`).
     * A provider's result replaces every entry of its source, so an entry it stops returning is
     * cleared. Replace or remove a built-in one the same way.
     * @param {string} source
     * @param {((graph: object) => Iterable<object>)|null} provider - entries as `report` takes them
     */
    setProvider(source, provider) {
        if (typeof source !== "string" || !source) throw new TypeError("diagnostics.setProvider: source must be a non-empty string");
        if (provider == null) {
            this._providers.delete(source);
            this.clear(source);
            return;
        }
        if (typeof provider !== "function") throw new TypeError("diagnostics.setProvider: provider must be a function or null");
        this._providers.set(source, provider);
        this._markDirty();
    }

    /** the sources that have a provider */
    listProviders() {
        return [...this._providers.keys()];
    }

    /**
     * Runs the providers now: all of them, or one source's. For causes outside the document (a host
     * object that went away); changes to the document refresh them by themselves.
     * @param {string} [source]
     */
    refresh(source) {
        if (source !== undefined) {
            const provider = this._providers.get(source);
            if (provider) this._runProvider(source, provider);
            return;
        }
        this._dirty = false;
        this._pruneDetached();
        for (const [name, provider] of this._providers) this._runProvider(name, provider);
    }

    /** stops listening to the graph; the graph makes a new store on the next `graph.diagnostics` */
    dispose() {
        for (const off of this._disposers) off();
        this._disposers = [];
        this._entries.clear();
        this._providers.clear();
        if (this.graph._diagnostics === this) this.graph._diagnostics = null;
    }

    // ---- built-in providers -----------------------------------------------------------------------

    /** one error per missing node type; a fix when its replacement (or the type itself) is registered */
    static missingNodes(graph) {
        return graph.getMissingNodes().map((missing) => {
            const first = missing.nodes[0];
            const target = missing.available ? missing.type : (missing.replacement?.available ? missing.replacement.type : null);
            const entry = {
                code: "missing-node", key: missing.type, severity: "error",
                path: first?.path ?? null, paths: missing.nodes.map((node) => node.path),
                message: missing.blocked
                    ? `Inactive node type ${missing.type}${missing.count > 1 ? ` (${missing.count} nodes)` : ""}. ${missing.blocked.message}`
                    : `Unavailable node type ${missing.type}${missing.count > 1 ? ` (${missing.count} nodes)` : ""}${missing.pack ? ` from pack ${missing.pack.id}` : ""}.`,
                data: missing,
            };
            if (target) {
                entry.fix = {
                    label: missing.available ? `Reload as ${target}` : `Replace with ${target}`,
                    run: () => graph.replaceNodes({ filter: (node) => PackRegistry.isMissingNodePlaceholder(node) && PackRegistry.storedNodeType(node) === missing.type }),
                };
            }
            return entry;
        });
    }

    /** an error when the document's execution model is unavailable; a warning per checkExecution issue */
    static execution(graph) {
        const entries = [];
        const blocked = graph.getExecutionBlockReason();
        if (blocked) entries.push({ code: "execution-blocked", severity: "error", path: null, message: blocked });
        for (const issue of graph.checkExecution().issues) {
            entries.push({ code: issue.code, severity: "warning", path: issue.path ?? null, node: issue.node ?? null, message: issue.message, ...(issue.fix ? { fix: issue.fix } : {}) });
        }
        return entries;
    }

    /** one info per capability this runtime lacks, naming every node that needs it */
    static capabilities(graph) {
        return graph.checkCapabilities().map((issue) => ({
            code: "missing-capability", key: issue.capability, severity: "info",
            path: issue.paths[0] ?? null, node: issue.node, nodes: issue.nodes, paths: issue.paths,
            message: issue.message, data: { capability: issue.capability, description: issue.description },
        }));
    }

    /** one entry per property whose reference its kind refuses; a changed host needs `refresh("references")` */
    static references(graph) {
        return graph.checkReferences().map(({ code, severity, kind, property, value, node, path, message, fix }) => ({
            code, key: property, severity, path, node, message, data: { kind, property, value }, ...(fix ? { fix } : {}),
        }));
    }

    // ---- internals --------------------------------------------------------------------------------

    static _identity(source, code, path, key) {
        return `${source}\u0000${code}\u0000${path ?? ""}\u0000${key ?? ""}`;
    }

    _listen() {
        const events = this.graph.events;
        const on = (type, fn) => this._disposers.push(events.on(type, fn));
        on("node-error", ({ detail }) => this._onNodeError(detail));
        on("event-dropped", ({ detail }) => {
            if (QUIET_DROP_REASONS.has(detail.reason)) return;
            this.report({
                source: "event-dropped", code: "event-dropped", key: detail.reason, severity: "warning",
                path: detail.path ?? null, node: detail.node ?? null, message: detail.message,
                ...(detail.setting ? { data: { setting: detail.setting } } : {}),
            });
        });
        on("invalid-data", ({ detail }) => this._onInvalidData(detail.node, detail));
        on("invalid-data-cleared", ({ detail }) => {
            this.clear("invalid-data", { node: detail.node, key: detail.slot });
        });
        // problems from before anyone read the store
        for (const node of this.graph.getInvalidDataNodes()) for (const issue of node.getInvalidData()) this._onInvalidData(node, issue);
        on("load-report", ({ detail }) => {
            this.clear("load");
            // a refused document leaves the graph unchanged: its entries go with the next load
            this._loadReported = !!detail.ok;
            for (const issue of detail.report?.issues ?? []) {
                this.report({
                    source: "load", code: issue.code ?? "load", key: `${issue.path ?? ""}|${issue.message}`,
                    severity: issue.severity === "error" ? "error" : detail.ok ? "info" : "warning",
                    // issue.path is a JSON path into the document, not a node path
                    path: null, message: detail.ok ? `Repaired when loaded: ${issue.message}` : issue.message, data: issue,
                });
            }
        });
        on("configuring", () => {
            const reason = this.graph._configureReason;
            if (reason === "history" || reason === "rollback" || reason === "profile") return;
            // a new document: what the last one reported at runtime or when it loaded no longer applies
            this.clear("node-error");
            this.clear("event-dropped");
            this.clear("invalid-data");
            if (!this._loadReported) this.clear("load");
            this._loadReported = false;
        });
        on("configured", ({ detail }) => {
            for (const entry of detail.replaced ?? []) {
                for (const link of entry.dropped ?? []) {
                    this.report({
                        source: "load", code: "link-dropped", key: `${entry.id}|${link.kind}|${link.name ?? link.slot}`,
                        severity: "warning", path: String(entry.id),
                        message: `Link dropped when loading: ${entry.from} became ${entry.to}, which has no ${link.kind} named ${link.name || link.slot}.`,
                    });
                }
            }
        });
        const dirty = () => this._markDirty();
        on("graph-changed", dirty);
        // not node-property-changed: nodes may set properties every step; hosts call refresh(source)
        on("execution-model-changed", dirty);
    }

    _onNodeError(detail) {
        const node = detail.node ?? null;
        const error = detail.error;
        const message = error instanceof Error ? error.message : String(error);
        const faulted = !!node?._fault;
        this.report({
            source: "node-error", code: "node-error", severity: "error",
            path: detail.path ?? null, node,
            message: `${node ? `${node.title || node.type}: ` : ""}${message}`,
            data: { error, policy: detail.policy, phase: detail.phase },
            ...(faulted ? { fix: { label: "Clear fault", run: () => node.clearFault() } } : {}),
        });
    }

    _onInvalidData(node, issue) {
        this.report({
            source: "invalid-data", code: "invalid-data", key: issue.slot, severity: issue.policy === "stop" ? "error" : "warning",
            path: node.getPath?.() ?? null, node, message: InvalidData.describe(node, issue),
            data: { slot: issue.slot, expected: issue.expected, reason: issue.reason, policy: issue.policy, substituted: issue.substituted },
        });
    }

    /** called by LGraph.start (a new run) */
    _started() {
        if (this._entries.size) {
            this.clear("node-error");
            this.clear("event-dropped");
        }
    }

    /** called by LGraphNode.clearFault */
    _faultCleared(node) {
        if (this._entries.size) this.clear("node-error", { node });
    }

    /** providers rerun on the next read, or within this microtask when someone listens to diagnostics-changed */
    _markDirty() {
        this._dirty = true;
        if (this._flushQueued || !this.graph._events?.has("diagnostics-changed")) return;
        this._flushQueued = true;
        queueMicrotask(() => {
            this._flushQueued = false;
            this._flushIfDirty();
        });
    }

    _flushIfDirty() {
        if (!this._dirty || this.graph.isConfiguring) return;
        this.refresh();
    }

    /** drops runtime entries of nodes no longer in the document */
    _pruneDetached() {
        for (const [identity, entry] of this._entries) {
            if (entry.node && !entry.node.graph && !this._providers.has(entry.source)) {
                this._entries.delete(identity);
                this._changed(entry.source);
            }
        }
    }

    _runProvider(source, provider) {
        let produced;
        try {
            produced = [...(provider(this.graph) ?? [])];
        } catch (error) {
            produced = [{ code: "provider-failed", severity: "error", path: null, message: `Diagnostics provider ${source} failed: ${error?.message ?? error}` }];
        }
        const keep = new Set();
        for (const item of produced) {
            const stored = this.report({ ...item, source });
            keep.add(stored);
        }
        for (const [identity, entry] of this._entries) {
            if (entry.source === source && !keep.has(entry)) {
                this._entries.delete(identity);
                this._changed(source);
            }
        }
        // a provider's rerun is a fresh result, not a repeat report
        for (const entry of keep) entry.count = 1;
    }

    _changed(source) {
        this._changedSources.add(source);
        if (this._emitQueued) return;
        this._emitQueued = true;
        queueMicrotask(() => {
            this._emitQueued = false;
            const sources = [...this._changedSources];
            this._changedSources.clear();
            if (!sources.length) return;
            const counts = { error: 0, warning: 0, info: 0 };
            for (const entry of this._entries.values()) counts[entry.severity]++;
            this.graph._emit("diagnostics-changed", { sources, counts, size: this._entries.size });
        });
    }
}
