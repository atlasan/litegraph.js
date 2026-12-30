import { LiteGraph } from "./litegraph.js";

/**
 * What a node does with data it cannot use: text that is not JSON, or a word where it needs a number.
 *
 * - `recover` (default): the node publishes nothing (`undefined`), fires no success event, and the
 *   problem is reported once. The next valid value clears it.
 * - `fallback`: the node goes on with a documented replacement, and the substitution is reported.
 *   Without a valid replacement it recovers.
 * - `stop`: the graph stops, whatever `config.on_error` says, and `node-error` names the node.
 *
 * The choice comes from the first of these the host allows: the node (`properties.on_invalid`), the
 * document (`config.on_invalid_data` of the root graph), the host policy's `invalidData.default`,
 * the setting `LiteGraph.Execution.InvalidData`. A node type may add `keep` for its own old documents.
 *
 * A wire that carries `null` or `undefined` is not invalid: the node is waiting, and publishes nothing.
 *
 * ```js
 * onExecute() {
 *     const a = this.getValidInput("A", { expected: "number" });
 *     const b = this.getValidInput("B", { expected: "number" });
 *     this.setOutputData(0, a === undefined || b === undefined ? undefined : a * b);
 * }
 * ```
 *
 * This is about data. An exception in a node's code still follows `config.on_error`.
 */
export class InvalidData {

    static POLICIES = Object.freeze(["recover", "fallback", "stop"]);

    /** values of a node's `on_invalid` property; `inherit` leaves the choice to the document */
    static CHOICES = Object.freeze({
        "Use the graph setting": "inherit",
        "Clear the result": "recover",
        "Use the fallback": "fallback",
        "Stop the graph": "stop",
    });

    /** the `on_invalid` property, for a definition's `properties` */
    static PROPERTY = Object.freeze({
        default: "inherit", type: "enum", values: InvalidData.CHOICES,
        description: "What to do with data this node cannot use.",
    });

    static CHECKS = Object.freeze({
        number: (value) => typeof value === "number",
        string: (value) => typeof value === "string",
        boolean: (value) => typeof value === "boolean",
        array: (value) => Array.isArray(value),
        object: (value) => typeof value === "object" && !Array.isArray(value),
    });

    /** node -> Map(slot -> issue); kept beside the node, so a document cannot carry one */
    static get _issues() { return LiteGraph._invalid_data.issues; }
    /** root graph -> Set of nodes with an issue */
    static get _nodes() { return LiteGraph._invalid_data.nodes; }

    /** @returns {string} the policy in effect, for a node or for a graph */
    static policyOf(target) {
        const graph = target.graph ?? (target._nodes ? target : null);
        const rule = LiteGraph.profiles?.active ? LiteGraph.profiles.invalidDataRule(graph) : null;
        const allows = (policy) => !rule?.allow || rule.allow.includes(policy);
        const own = target._nodes ? undefined : target.properties?.on_invalid;
        if ((own === "keep" || InvalidData.POLICIES.includes(own)) && allows(own)) return own;
        for (const policy of [graph?.rootGraph.config?.on_invalid_data, rule?.default, LiteGraph.settings?.get("LiteGraph.Execution.InvalidData"), "recover"]) {
            if (InvalidData.POLICIES.includes(policy) && allows(policy)) return policy;
        }
        return rule.allow.find((policy) => policy !== "keep") ?? "recover";
    }

    /** a short name for a value's type; never the value itself, which may be private */
    static typeName(value) {
        return value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
    }

    /** the value of an input or its saved property, or undefined when it is missing or not usable */
    static read(node, name, { expected, property = name, accept = InvalidData.CHECKS[expected], fallback, reason } = {}) {
        if (typeof accept !== "function") throw new TypeError(`getValidInput ${name}: "${expected}" needs an accept function`);
        const value = node.getInputOrProperty(name, property);
        if (value === undefined || value === null || accept(value)) {
            InvalidData.clear(node, name);
            InvalidData.publish(node);
            return value ?? undefined;
        }
        // the value saved on the node stands in for a wired one
        const saved = fallback === undefined ? node.getLocalInputValue(name, property) : fallback;
        return InvalidData.report(node, {
            slot: name, expected,
            reason: reason ?? `expected ${expected}, got ${InvalidData.typeName(value)}`,
            fallback: saved !== undefined && saved !== null && accept(saved) ? saved : undefined,
        });
    }

    /**
     * Applies the policy to one invalid value. Under `stop` it clears the data outputs, then throws
     * inside a step or an event, and stops the graph itself outside one.
     * @returns {*} the replacement to go on with, or undefined
     */
    static report(node, { slot = "", expected = "", reason = "invalid data", fallback } = {}) {
        const policy = InvalidData.policyOf(node);
        const replacement = policy === "fallback" ? fallback : undefined;
        const issue = Object.freeze({ slot, expected, reason, policy, substituted: replacement !== undefined });
        let issues = InvalidData._issues.get(node);
        if (!issues) InvalidData._issues.set(node, issues = new Map());
        const previous = issues.get(slot);
        issues.set(slot, issue);
        InvalidData.publish(node);
        const root = node.graph?.rootGraph;
        if (root) {
            let nodes = InvalidData._nodes.get(root);
            if (!nodes) InvalidData._nodes.set(root, nodes = new Set());
            nodes.add(node);
        }
        // the same problem on every step is one report
        if (previous?.reason !== reason || previous.policy !== policy || previous.substituted !== issue.substituted) {
            LiteGraph.logDiagnostic("warn", node.type ?? "node", InvalidData.describe(node, issue));
            root?._emit("invalid-data", { node, path: node.getPath?.() ?? null, ...issue });
        }
        if (policy === "stop" && root) InvalidData._stop(node, root, issue);
        return replacement;
    }

    static _stop(node, root, issue) {
        const error = new InvalidDataError(node, issue);
        node.outputs?.forEach((output, index) => {
            if (output.type !== LiteGraph.EVENT && output.type !== LiteGraph.ACTION && !InvalidData._isValidity(output)) node.setOutputData(index, undefined);
        });
        // inside a step or an event the error unwinds it, and the entry point stops the graph
        if (LiteGraph._dispatch_depth > 0) throw error;
        // an asynchronous result has no caller to unwind
        root._reportNodeError(error, { policy: "stop" });
        root.stop({ reason: "error", error, node });
    }

    static clear(node, slot) {
        const issues = InvalidData._issues.get(node);
        if (!issues?.size) return;
        for (const name of slot === undefined ? [...issues.keys()] : [slot]) {
            if (!issues.delete(name)) continue;
            node.graph?.rootGraph._emit("invalid-data-cleared", { node, path: node.getPath?.() ?? null, slot: name });
        }
        if (!issues.size) InvalidData._nodes.get(node.graph?.rootGraph)?.delete(node);
    }

    /** a new run starts without the reports of the last one */
    static clearGraph(root) {
        for (const node of [...(InvalidData._nodes.get(root) ?? [])]) InvalidData.clear(node);
        InvalidData._nodes.delete(root);
    }

    static listOf(node) {
        return [...(InvalidData._issues.get(node)?.values() ?? [])];
    }

    static nodesOf(graph) {
        return [...(InvalidData._nodes.get(graph.rootGraph) ?? [])].filter((node) => node.graph);
    }

    static describe(node, issue) {
        const then = issue.substituted ? "; its fallback is used" : issue.policy === "stop" ? "; the graph stops" : "; its result is cleared";
        return `${node.title || node.type}${issue.slot ? `, ${issue.slot}` : ""}: ${issue.reason}${then}.`;
    }

    static _isValidity(output) {
        return (output.name === "valid" && output.type === "boolean") || (output.name === "error" && output.type === "string");
    }

    /** sets the optional `valid` and `error` outputs, when the node has them */
    static publish(node) {
        if (!(node.outputs?.length > 1)) return;
        const issues = InvalidData.listOf(node);
        node.outputs.forEach((output, index) => {
            if (!InvalidData._isValidity(output)) return;
            if (output.name === "valid") node.setOutputData(index, !issues.length);
            else node.setOutputData(index, issues.map((issue) => issue.reason).join("; "));
        });
    }
}

/** What `stop` raises. It stops the graph under every `config.on_error`. */
export class InvalidDataError extends Error {
    constructor(node, issue) {
        super(`${node.title || node.type}${issue.slot ? `, ${issue.slot}` : ""}: ${issue.reason}`);
        this.name = "InvalidDataError";
        this.node = node;
        this.issue = issue;
        this.stops_graph = true;
    }
}
