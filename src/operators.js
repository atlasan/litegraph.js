import { LiteGraph } from "./litegraph.js";
import { NodeDefinitions } from "./nodedefs.js";

/**
 * Operator nodes: one node whose `OP` property picks what it does to A and B.
 *
 * ```js
 * const { OperatorFamily, OperatorNode } = LiteGraph;
 * const distances = new OperatorFamily({
 *     straight: { run: (a, b) => Math.hypot(a, b), label: "Straight line", aliases: ["euclidean"] },
 *     blocks: { run: (a, b) => Math.abs(a) + Math.abs(b), label: "City blocks", aliases: ["manhattan"] },
 * });
 * class Distance extends OperatorNode {
 *     static title = "Distance";
 *     static operators = distances;
 *     static operatorLabel = "how"; // the list on the node; leave it out to keep OP in Details
 *     static def = {
 *         display_name: "Distance", description: "Measure how far A and B reach together.",
 *         keywords: distances.words(),
 *         properties: { A: { default: 3, type: "number" }, B: { default: 4, type: "number" }, OP: distances.property("straight", "How to measure.") },
 *         inputs: [{ name: "A", type: "number", property: "A" }, { name: "B", type: "number", property: "B" }],
 *         outputs: [{ name: "distance", type: "number" }],
 *     };
 * }
 * LiteGraph.registerNodeType("acme/distance", Distance);
 * ```
 */

/**
 * The operators of a node, by the id a graph saves. An operator is a function, or
 * `{run, label, aliases, call, hidden}`: `call` writes the title as `max(A,B)`, and a `hidden` one
 * still runs in saved graphs and is not offered.
 */
export class OperatorFamily {
    /**
     * @param {Object<string, Function|object>} operators
     * @param {{unknown?: Function}} [options] - `unknown` runs for an id the family does not have; it gives undefined by default
     */
    constructor(operators, { unknown = () => undefined } = {}) {
        this.operators = {};
        /** the ids on offer, in order */
        this.values = [];
        /** the function of every id, hidden ones too; without a prototype, so any saved id is a safe lookup */
        this.funcs = Object.create(null);
        this.unknown = unknown;
        for (const [id, entry] of Object.entries(operators)) {
            const operator = typeof entry === "function" ? { run: entry } : { ...entry };
            if (typeof operator.run !== "function") throw new TypeError(`OperatorFamily: "${id}" needs a run function`);
            this.operators[id] = Object.freeze(operator);
            this.funcs[id] = operator.run;
            if (!operator.hidden) this.values.push(id);
        }
        if (!this.values.length) throw new TypeError("OperatorFamily: at least one operator is needed");
    }

    has(id) {
        return id in this.funcs;
    }

    /** The function of an id, or the one for unknown ids. */
    find(id) {
        return this.funcs[id] ?? this.unknown;
    }

    /** `A > B`, or `max(A,B)` for a `call` operator. */
    title(id) {
        return this.has(id) && this.operators[id]?.call ? `${id}(A,B)` : `A ${id} B`;
    }

    /** The definition of the `OP` property. */
    property(value, description) {
        if (!this.values.includes(value)) throw new TypeError(`OperatorFamily: the default "${value}" is not one of ${this.values.join(" ")}`);
        return { default: value, type: "enum", values: this.values, description };
    }

    /** The labels and aliases of the operators on offer, for the `keywords` of a definition. */
    words() {
        return this.values.flatMap((id) => [this.operators[id]?.label, ...(this.operators[id]?.aliases ?? [])]).filter(Boolean);
    }

    /**
     * A new family with these operators added or replaced; this one stays as it is. Give it a node
     * type of its own, so a graph that needs it says so when the pack is missing.
     */
    extend(operators, options) {
        return new OperatorFamily({ ...this.operators, ...operators }, { unknown: this.unknown, ...options });
    }
}

/**
 * Base class of operator nodes. A subclass sets `static operators` and `static def`, and overrides
 * what differs; `super` reaches these methods and those of LGraphNode.
 */
export class OperatorNode {
    /** @type {OperatorFamily} */
    static operators = null;
    /** The label of the operator list on the node; null keeps OP in Details only. */
    static operatorLabel = null;
    /** The inputs that edit a property, `{property: input}`. */
    static inputProperties = { A: "A", B: "B" };

    static get "@OP"() {
        return { type: "enum", title: "operation", values: this.operators.values };
    }

    /** Builds what the definition declares, and the operator list. */
    constructor() {
        const { def, operators, operatorLabel } = this.constructor;
        NodeDefinitions.build(LiteGraph, this, def);
        const { values } = operators;
        this.properties_info.find((info) => info.name === "OP").values = values;
        if (operatorLabel) this.addWidget("combo", operatorLabel, this.properties.OP, { property: "OP", values });
    }

    /** A renamed node keeps its own title; the default one shows the operator. */
    getTitle() {
        if (this.title && this.title !== this.constructor.title) return this.title;
        return this.constructor.operators.title(this.properties.OP);
    }

    onPropertyChanged(name, value) {
        if (name !== "OP" || this.constructor.operators.has(this.properties.OP)) return;
        LiteGraph.logDiagnostic("warn", this.constructor.type, "Unknown operator", { operator: value, nodeId: this.id });
    }

    /** Publishes `run(A, B)`; nothing while an operand has no value. */
    onExecute() {
        const A = this.getInputOrProperty("A");
        const B = this.getInputOrProperty("B");
        this.setOutputData(0, A == null || B == null ? undefined : this.constructor.operators.find(this.properties.OP)(A, B));
    }

    /** For onDrawBackground: the operator, large, in the middle of the node. */
    drawOperator(ctx, font = "36px Arial") {
        if (this.flags?.collapsed) return;
        ctx.font = font;
        ctx.fillStyle = "#666";
        ctx.textAlign = "center";
        ctx.fillText(this.properties.OP, this.size[0] * 0.5, (this.size[1] + LiteGraph.NODE_TITLE_HEIGHT) * 0.5);
        ctx.textAlign = "left";
    }
}
