import { LiteGraph } from "../litegraph.js";
import { InvalidData } from "../invaliddata.js";
import { NodeDefinitions } from "../nodedefs.js";

/**
 * Shared behaviour of the built-in nodes that turn inputs into one result.
 *
 * ```js
 * defineDataNode("math/negate", {
 *     display_name: "Negate", description: "Change the sign of a number.", usage: "...",
 *     inputs: [dataInput("value", "number", 0, "The number.")],
 *     outputs: [{ name: "result", type: "number", tooltip: "The number with the other sign." }],
 * }, (value) => -value);
 * ```
 *
 * - Every input is read through the invalid-data policy, by its slot type.
 * - A missing value (`null` or `undefined`) means the node waits: its results are cleared. An input
 *   with `nullable: true` passes them on instead, unchecked.
 * - `compute` gets the values in slot order, with the node as `this`. It returns the first output,
 *   or an array of all outputs when the node has more than one. It must not change its arguments.
 * - A definition with `validates: true` may `throw new DataProblem(reason)` for a value of the right
 *   type that cannot be used. The reason is shown to the user, so it never quotes the value.
 */
export class DataProblem extends Error {}

/** An input over a saved property, edited on the node. The property takes the name of the slot. */
export function dataInput(name, type, value, tooltip, options = {}) {
    return { name, type, tooltip, local: { default: value, type, description: tooltip, ...options } };
}

const VALIDITY_OUTPUTS = Object.freeze([
    { name: "valid", type: "boolean", optional: true, tooltip: "False while an input cannot be used." },
    { name: "error", type: "string", optional: true, tooltip: "What is wrong, or an empty text." },
]);

/** a check for "number", or for a union such as "string,array"; null for a slot that takes anything */
function checkOf(type) {
    if (typeof type !== "string" || type === "" || type === "*") return null;
    const checks = type.split(",").map((name) => InvalidData.CHECKS[name]);
    if (checks.some((check) => !check)) return null;
    return checks.length === 1 ? checks[0] : (value) => checks.some((check) => check(value));
}

export function defineDataNode(type, { validates = false, ...def }, compute, methods = {}) {
    const properties = { ...def.properties };
    const inputs = (def.inputs ?? []).map(({ local, ...slot }) => {
        if (!local) return slot;
        properties[slot.name] = local;
        return { ...slot, property: slot.name };
    });
    const reads = inputs.map((slot) => {
        const accept = slot.nullable ? null : checkOf(slot.type);
        return { name: slot.name, nullable: !!slot.nullable, options: accept && { accept, expected: String(slot.type).replaceAll(",", " or ") } };
    });
    const checked = validates || reads.some((read) => read.options);
    const count = def.outputs.length;
    const cleared = (node) => { for (let i = 0; i < count; i++) node.setOutputData(i, undefined); };

    const Defined = LiteGraph.defineNodeType(type, {
        execution: { pure: true },
        ...def,
        inputs,
        outputs: checked ? [...def.outputs, ...VALIDITY_OUTPUTS] : def.outputs,
        properties: checked ? { ...properties, on_invalid: InvalidData.PROPERTY } : properties,
    }, {
        onExecute() {
            const values = new Array(reads.length);
            let waiting = false;
            for (let i = 0; i < reads.length; i++) {
                const { name, nullable, options } = reads[i];
                const value = options ? this.getValidInput(name, options) : this.getInputOrProperty(name);
                if (value == null && !nullable) waiting = true;
                values[i] = value;
            }
            let result;
            if (waiting) {
                if (validates) this.clearInvalidData("");
                return cleared(this);
            }
            if (validates) {
                try {
                    result = compute.apply(this, values);
                } catch (error) {
                    if (!(error instanceof DataProblem)) throw error;
                    cleared(this);
                    this.reportInvalidData({ reason: error.message });
                    return;
                }
                this.clearInvalidData("");
            } else {
                result = compute.apply(this, values);
            }
            if (count === 1) this.setOutputData(0, result);
            else for (let i = 0; i < count; i++) this.setOutputData(i, result[i]);
        },
        ...methods,
    });
    // for the compiled forms (src/compile/forms.js)
    Object.defineProperty(Defined, "compute", { value: compute });
    return Defined;
}

/**
 * Inputs that grow with the wires: there is always one free input at the end, and at least `min`.
 * The free ones are not part of the result (see `wiredValues`).
 */
export function growingInputs({ type = 0, min = 2, name }) {
    return {
        onConnectionsChange(side, _index, connected, _link, slot) {
            if (side !== LiteGraph.INPUT || !this.graph || this.graph.isConfiguring || this.graph._removingNodes?.has(this)) return;
            if (!connected && slot === this._preservedConnectionSlot) return; // the wire is being replaced
            const wanted = Math.max(min, this.inputs.findLastIndex((entry) => entry.link != null) + 2);
            // a new wire only adds: while nodes are pasted, the wires of later inputs are still to come
            if (connected ? this.inputs.length >= wanted : this.inputs.length === wanted) return;
            while (this.inputs.length < wanted) this.addInput(name(this.inputs.length), type);
            while (this.inputs.length > wanted) this.inputs.pop(); // free ones, so no wire is lost
            this.autoSize(true);
            this.setDirtyCanvas(true, true);
        },
        /** the values of the wired inputs, in slot order; a wire without a value gives null */
        wiredValues() {
            const values = [];
            for (let i = 0; i < this.inputs.length; i++) {
                if (this.inputs[i].link != null) values.push(this.getInputData(i) ?? null);
            }
            return values;
        },
    };
}

/**
 * For the constructor of a classic node that gains a control: edits a property (`name` unless given)
 * on the input `name`, adding the input when it does not exist. Pair it with
 * `NodeDefinitions.dropLooseControls` in onConfigure, so nodes saved before keep their layout.
 */
export function addBoundInput(node, name, { type = "number", property = name, ...options } = {}) {
    if (node.findInputSlot(name) < 0) node.addInput(name, type);
    const widget = node.addWidget(type === "string" ? "text" : type, name, node.properties[property], null, { ...options, property, readsInput: true });
    if (widget) node.attachSlotWidget(true, node.findInputSlot(name), { widget });
}

/** "customer.items[0].name" as ["customer", "items", "0", "name"] */
export function parsePath(path) {
    return String(path).split(/[.[\]]+/).filter((part) => part !== "");
}

/** Reads own properties only, so a path never reaches prototypes. An empty path is the value itself. */
export function readPath(value, parts) {
    for (const part of parts) {
        if (value === null || typeof value !== "object" || !Object.hasOwn(value, part)) return undefined;
        value = value[part];
    }
    return value;
}

/** Text of any value: plain objects and lists as JSON, missing values as empty text. */
export function textOf(value) {
    if (value === undefined || value === null) return "";
    if (typeof value !== "object") return String(value);
    try { return JSON.stringify(value) ?? ""; } catch { throw new DataProblem("a value cannot be written as text"); }
}

/** the entries of a slot menu that a node does not have yet */
export function missingInputs(node, entries) {
    return entries.filter(([name]) => node.findInputSlot(name) < 0);
}
