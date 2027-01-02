import { LiteGraph } from "./litegraph.js";

/** Values of nodes as short texts, for the trace and the debugger. Reading them changes nothing. */

/** names of properties whose value is never shown or kept */
const SECRET_NAME = /pass(word|phrase)|secret|token|credential|api_?key/i;

/** a value as text, spending at most `state.left` characters; getters are not run */
function previewPart(value, state, depth) {
    const give = (text) => {
        if (text.length > state.left) { text = text.slice(0, Math.max(0, state.left)); state.cut = true; }
        state.left -= text.length;
        state.text += text;
    };
    if (value === null || (typeof value !== "object" && typeof value !== "function")) { give(depth && typeof value === "string" ? `"${value.slice(0, state.left)}"` : String(value)); return; }
    if (typeof value === "function") { give(`function ${value.name || ""}`.trim()); return; }
    if (value instanceof Date) { give(Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString()); return; }
    if (value instanceof Error) { give(`${value.name}: ${value.message}`); return; }
    const list = Array.isArray(value) || (ArrayBuffer.isView(value) && !(value instanceof DataView));
    const type = value.constructor?.name;
    const size = value instanceof Map || value instanceof Set ? `(${value.size})` : list && !Array.isArray(value) ? `(${value.length})` : "";
    if (type && type !== "Object" && type !== "Array") give(`${type}${size} `);
    if (depth >= 3) { give(list ? "[…]" : "{…}"); return; }
    give(list ? "[" : "{");
    let first = true;
    const next = () => { if (!first) give(", "); first = false; };
    if (list) {
        for (let i = 0; i < value.length && !state.cut; i++) { next(); previewPart(value[i], state, depth + 1); }
    } else {
        for (const key in value) {
            if (state.cut) break;
            const own = Object.getOwnPropertyDescriptor(value, key);
            if (!own || typeof own.value === "function") continue;
            next();
            give(`${key}: `);
            if ("value" in own) previewPart(SECRET_NAME.test(key) ? "•••" : own.value, state, depth + 1);
            else give("(getter)");
        }
    }
    give(list ? "]" : "}");
}

/**
 * A value as text of at most `max` characters, taken now: what an object holds later does not change it.
 * @returns {{text: string, value?: *}} `value` too when it is a number, a boolean, null, undefined or a text that was not cut
 */
export function previewValue(value, max = 200) {
    if (value === null || ["undefined", "number", "boolean"].includes(typeof value)) return { text: String(value), value };
    if (typeof value === "string") return value.length <= max ? { text: value, value } : { text: `${value.slice(0, max)}…` };
    const state = { text: "", left: max, cut: false };
    try { previewPart(value, state, 0); } catch { return { text: "(not readable)" }; }
    return { text: state.cut ? `${state.text}…` : state.text };
}

/** The title the canvas shows, such as "A + B" of an operation. */
export function shownTitle(node) {
    return String(node.getTitle?.() || node.title || node.type);
}

/** The index of a slot by its name, or -1. */
export function slotIndexOf(slots, name) {
    return slots ? slots.findIndex((slot) => slot?.name === name) : -1;
}

/** The value an input has now, without refreshing it; an input without a link has its own value. */
export function inputValueOf(node, index) {
    const input = node.inputs[index];
    const link = input.link != null ? node.graph?.links[input.link] : null;
    return link ? link.data : node.getInputData?.(index) ?? node.properties?.[input.name];
}

const isTracedSlot = (slot) => !!slot && !LiteGraph.ExecutionEngine.isEventType(slot.type);

/** What the data inputs of a node hold now: `[{name, text, value?}]`. */
export function nodeInputValues(node, max) {
    const values = [];
    (node.inputs ?? []).forEach((slot, index) => {
        if (isTracedSlot(slot)) values.push({ name: slot.name, ...(SECRET_NAME.test(slot.name) ? { text: "•••" } : previewValue(inputValueOf(node, index), max)) });
    });
    return values;
}

/** What the data outputs of a node hold now: `[{name, text, value?}]`. */
export function nodeOutputValues(node, max) {
    const values = [];
    (node.outputs ?? []).forEach((slot, index) => {
        if (isTracedSlot(slot)) values.push({ name: slot.name, ...(SECRET_NAME.test(slot.name) ? { text: "•••" } : previewValue(node.getOutputData(index), max)) });
    });
    return values;
}

/** The properties of a node, hidden values left out: `[{name, text, value?}]`. */
export function nodePropertyValues(node, max) {
    return Object.entries(node.properties ?? {}).map(([name, value]) => {
        const hidden = SECRET_NAME.test(name) || node.getPropertyInfo?.(name)?.type === "password";
        return { name, ...(hidden ? { text: "•••" } : previewValue(value, max)) };
    });
}
