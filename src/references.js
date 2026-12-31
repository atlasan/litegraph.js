import { ExecutionEngine } from "./execution.js";
import { LiteGraph } from "./litegraph.js";

const isEmptyReference = (value) => value === undefined || value === null || value === "";

/** the default remap: one id, or a list of them; what the map does not know stays as it is */
function remapReference(value, map) {
    if (!Array.isArray(value)) return map.has(value) ? map.get(value) : value;
    return value.some((entry) => map.has(entry)) ? value.map((entry) => (map.has(entry) ? map.get(entry) : entry)) : value;
}

/**
 * Reference kinds (host contract C1): what a property points at outside the graph, such as an object
 * of a host's scene. A property opts in with `reference: "<kind>"` in its definition or in
 * `addProperty`; the host registers the kind with `LiteGraph.registerReferenceKind` and says how its
 * values are renamed, checked, looked up and described. The property keeps its type and its editor.
 *
 * A property whose kind is not registered is left alone everywhere.
 */
export class ReferenceKinds {

    constructor() {
        /** @type {Map<string, Readonly<object>>} */
        this._kinds = new Map();
    }

    /** see LiteGraph.registerReferenceKind */
    register(name, spec = {}) {
        if (typeof name !== "string" || !name) throw new TypeError("registerReferenceKind: a name is required");
        for (const key of ["remap", "validate", "resolve", "describe", "pick"]) {
            if (spec[key] !== undefined && typeof spec[key] !== "function") throw new TypeError(`registerReferenceKind ${name}: ${key} must be a function`);
        }
        const { remap = remapReference, validate = null, resolve = null, describe = null, pick = null, description = "" } = spec;
        const entry = Object.freeze({ name, description: String(description), remap, validate, resolve, describe, pick });
        const previous = this._kinds.get(name);
        this._kinds.set(name, entry);
        return () => {
            if (this._kinds.get(name) !== entry) return;
            if (previous) this._kinds.set(name, previous);
            else this._kinds.delete(name);
        };
    }

    get(name) {
        return this._kinds.get(name) ?? null;
    }

    list() {
        return [...this._kinds.values()];
    }

    /** The properties of a node that declare a registered kind: `{name, value, kind}`. */
    of(node) {
        if (!this._kinds.size || !node.properties) return [];
        const found = [];
        for (const name of Object.keys(node.properties)) {
            const kind = this._kinds.get(node.getPropertyInfo(name)?.reference);
            if (kind) found.push({ name, value: node.properties[name], kind });
        }
        return found;
    }

    /** `{kind: map}` as `Map(kind -> Map)`. An unknown kind throws, before anything is changed. */
    maps(references) {
        const maps = new Map();
        for (const [name, map] of Object.entries(references ?? {})) {
            const kind = this._kinds.get(name);
            if (!kind) throw new TypeError(`Unknown reference kind "${name}"; register it with LiteGraph.registerReferenceKind`);
            maps.set(kind, map instanceof Map ? map : new Map(Object.entries(map ?? {})));
        }
        return maps;
    }

    /** Renames the references of one node, not of its inner graph. @returns {number} the properties changed */
    remapNode(node, maps) {
        let changed = 0;
        for (const { name, value, kind } of this.of(node)) {
            if (!maps.has(kind) || isEmptyReference(value)) continue;
            const next = kind.remap(value, maps.get(kind), { node, name });
            if (next === undefined || next === value) continue;
            node.setProperty(name, next);
            if (node.properties[name] !== value) changed++;
        }
        return changed;
    }

    /**
     * Renames the references of a node being inserted and of its inner graphs. A definition whose
     * content changes gets a new id, so other instances of it keep theirs; `ids` (old id → new id)
     * lets the instances inserted together go on sharing one.
     * @returns {number} the properties changed
     */
    remapInserted(node, maps, ids, depth = 0) {
        let inside = 0;
        if (node.subgraph && depth < (LiteGraph.subgraph_max_depth ?? 32)) {
            for (const inner of node.subgraph._nodes) inside += this.remapInserted(inner, maps, ids, depth + 1);
            const id = node.properties?.subgraph_id;
            if (inside && typeof id === "string") {
                if (!ids.has(id)) ids.set(id, LiteGraph.uuidv4());
                node.properties.subgraph_id = node.subgraph.id = ids.get(id);
            }
        }
        return inside + this.remapNode(node, maps);
    }

    /** What the validators of the registered kinds say about a document's references; see LGraph.checkReferences. */
    check(graph) {
        const issues = [];
        if (!this.list().some((kind) => kind.validate)) return issues;
        graph.visitNodes((node) => {
            for (const { name, value, kind } of this.of(node)) {
                if (!kind.validate || isEmptyReference(value)) continue;
                let said;
                try {
                    said = kind.validate(value, node.getHost(), { node, name });
                } catch (error) {
                    said = `the check failed: ${error?.message ?? error}`;
                }
                if (said === undefined || said === null || said === true) continue;
                const { message, severity = "warning", fix } = typeof said === "object" ? said : { message: said === false ? `${this.describe(node, name)} is not there` : String(said) };
                issues.push({ code: "invalid-reference", severity, kind: kind.name, property: name, value, node, path: node.getPath(), message: `${node.title || node.type}, ${name}: ${message}`, ...(fix ? { fix } : {}) });
            }
        }, { descend: "all" });
        return issues;
    }

    /** What a property points at now: what its kind resolves the value to, else the value. */
    resolve(node, name) {
        const value = node.properties?.[name];
        const kind = this._kinds.get(node.getPropertyInfo(name)?.reference);
        return kind?.resolve && !isEmptyReference(value) ? kind.resolve(value, node.getHost(), { node, name }) : value;
    }

    /** A reference as text for people: its kind's description, else the value. */
    describe(node, name) {
        const value = node.properties?.[name];
        const kind = this._kinds.get(node.getPropertyInfo(name)?.reference);
        const text = kind?.describe && !isEmptyReference(value) ? kind.describe(value, node.getHost(), { node, name }) : null;
        return String(text ?? (Array.isArray(value) ? value.join(", ") : value ?? ""));
    }

    /** Renames the references of a graph in place, inner graphs included; see LGraph.remapReferences. */
    remapGraph(graph, maps) {
        const changed = new Set();
        let count = 0;
        graph.visitNodes((node, owner) => {
            const here = this.remapNode(node, maps);
            if (!here) return;
            count += here;
            changed.add(owner);
            ExecutionEngine.touch(node);
        }, { descend: "all" });
        // an edited inner graph is the new content of its definition (registerSubgraphDefinitions)
        for (const inner of changed) if (inner !== graph.rootGraph) inner.revision++;
        return count;
    }
}
