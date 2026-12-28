import { LiteGraph } from "../litegraph.js";
import { interopFormatExtension } from "./interop_core.js";

/**
 * Unreal Engine graph text, as copied from the Blueprint, Material and PCG editors (UE4 and UE5):
 * nested `Begin Object … End Object` blocks whose `CustomProperties Pin (…)` lines describe every pin.
 * Read only: the text says enough to show any node, so there is no node catalog.
 *
 * Written from the text itself. The MIT-licensed barsdeveloper/ueblueprint was the reference for what
 * the text contains; no code is taken from it.
 */

/** splits `a=1,b=(x,y),c="p,q"` at the top-level commas */
function unrealSplit(text) {
    const parts = [];
    let depth = 0, quoted = false, start = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === "\\") i++;
            else if (c === "\"") quoted = false;
        } else if (c === "\"") quoted = true;
        else if (c === "(") depth++;
        else if (c === ")") depth--;
        else if (c === "," && depth === 0) {
            parts.push(text.slice(start, i));
            start = i + 1;
        }
    }
    parts.push(text.slice(start));
    return parts.map((part) => part.trim()).filter(Boolean);
}

/** `(a=1,b=2)` or `a=1,b=2` as a map of raw values */
function unrealFields(text) {
    const fields = new Map();
    for (const part of unrealSplit(String(text ?? "").replace(/^\((.*)\)$/s, "$1"))) {
        const at = part.indexOf("=");
        if (at > 0) fields.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
    }
    return fields;
}

const UNREAL_ESCAPES = { n: "\n", r: "\r", t: "\t" };

/** a value as text: unquoted, with NSLOCTEXT / LOCTEXT / INVTEXT reduced to what the user reads */
function unrealText(value) {
    if (value === undefined) return "";
    const unquote = (text) => text.replace(/^"(.*)"$/s, "$1").replace(/\\(.)/gs, (_all, c) => UNREAL_ESCAPES[c] ?? c);
    const localized = /^(?:NSLOCTEXT|LOCTEXT|INVTEXT)\((.*)\)$/s.exec(value);
    return unquote(localized ? unrealSplit(localized[1]).at(-1) ?? "" : value);
}

/** the last name in an object path: `/Script/Engine.Actor'"/Game/A.B:C"'` → `C` */
const unrealObjectName = (value) => String(value ?? "").replace(/["']/g, "").split(/[/.:]/).filter(Boolean).at(-1) ?? "";

/** `K2_SetActorLocation` → `Set Actor Location` */
function unrealWords(name) {
    return name.replace(/^K2_/, "").replace(/_/g, " ").replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").trim();
}

/** the nested objects of a text: `{className, name, props: Map, pins: Map[], children, text}` */
function unrealObjects(text, maxDepth) {
    const roots = [];
    const stack = [];
    let unread = 0;
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        if (/^Begin Object\b/.test(line)) {
            if (stack.length >= maxDepth) throw new Error(`objects are nested deeper than ${maxDepth}`);
            const object = { className: unrealObjectName(/\bClass=(\S+)/.exec(line)?.[1]), name: /\bName="?([^"\s]+)"?/.exec(line)?.[1] ?? "", props: new Map(), pins: [], children: [], lines: [raw] };
            (stack.at(-1)?.children ?? roots).push(object);
            for (const open of stack) open.lines.push(raw);
            stack.push(object);
            continue;
        }
        for (const open of stack) open.lines.push(raw);
        const top = stack.at(-1);
        if (/^End Object\b/.test(line)) {
            if (!top) throw new Error("an End Object without its Begin Object");
            stack.pop();
            continue;
        }
        if (!top) {
            unread++;
            continue;
        }
        const pin = /^CustomProperties Pin \((.*)\)$/s.exec(line);
        const prop = pin ? null : /^"?([\w.]+)"?(\(\d+\))?=(.*)$/s.exec(line);
        if (pin) top.pins.push(unrealFields(pin[1]));
        else if (prop) top.props.set(prop[1] + (prop[2] ?? ""), prop[3]);
        else if (!/^CustomProperties UserDefinedPin\b/.test(line)) unread++;
    }
    if (stack.length) throw new Error("the text is cut off: a Begin Object has no End Object");
    return { roots, unread };
}

const UNREAL_NUMBERS = new Set(["int", "int64", "byte", "real", "float", "double"]);
const UNREAL_STRINGS = new Set(["string", "name", "text"]);

/** a pin's type as a LiteGraph slot type */
function unrealSlotType(pin) {
    const category = unrealText(pin.get("PinType.PinCategory")).toLowerCase();
    const container = pin.get("PinType.ContainerType");
    if (container && container !== "None") return container.toLowerCase();
    if (category === "exec") return LiteGraph.EVENT;
    if (UNREAL_NUMBERS.has(category)) return "number";
    if (UNREAL_STRINGS.has(category)) return "string";
    if (category === "bool") return "boolean";
    if (category === "struct") return unrealObjectName(pin.get("PinType.PinSubCategoryObject")).toLowerCase() || "struct";
    if (["", "wildcard", "optional", "required"].includes(category)) return 0;
    return category.replace(/[|,]/g, " ");
}

const UNREAL_TITLES = {
    K2Node_IfThenElse: "Branch", K2Node_ExecutionSequence: "Sequence", K2Node_Knot: "Reroute", K2Node_Self: "Self",
    K2Node_FunctionEntry: "Function Entry", K2Node_FunctionResult: "Return Node",
};

/** what the node is called in Unreal, as far as the text says */
function unrealTitle(object) {
    const { className, props } = object;
    const member = (key) => unrealText(unrealFields(props.get(key)).get("MemberName"));
    if (UNREAL_TITLES[className]) return UNREAL_TITLES[className];
    const custom = unrealText(props.get("CustomFunctionName"));
    if (custom) return custom;
    if (props.has("EventReference")) return `Event ${unrealWords(member("EventReference").replace(/^Receive/, ""))}`;
    if (props.has("FunctionReference")) return unrealWords(member("FunctionReference"));
    if (props.has("VariableReference")) return `${className === "K2Node_VariableSet" ? "Set" : "Get"} ${unrealWords(member("VariableReference"))}`;
    if (props.has("DelegateReference")) return `${unrealWords(className.replace(/^K2Node_/, ""))} ${member("DelegateReference")}`;
    if (props.has("MacroGraphReference")) return unrealWords(unrealObjectName(unrealFields(props.get("MacroGraphReference")).get("MacroGraph")));
    if (props.has("TargetType")) return `Cast To ${unrealObjectName(props.get("TargetType")).replace(/_C$/, "")}`;
    if (props.has("InputKey")) return `Input ${unrealText(props.get("InputKey"))}`;
    const expression = object.children.find((child) => child.className.startsWith("MaterialExpression"));
    if (expression) return unrealWords(expression.className.replace(/^MaterialExpression/, ""));
    return unrealWords(className.replace(/^(?:K2Node_|EdGraphNode_)/, "")) || object.name;
}

/** `(R=1.0,G=0.5,B=0.0,A=1.0)` (linear) as a CSS colour */
function unrealColor(value) {
    const fields = unrealFields(value);
    if (!fields.has("R")) return undefined;
    return "#" + ["R", "G", "B"].map((key) => {
        const linear = Math.min(1, Math.max(0, parseFloat(fields.get(key)) || 0));
        return Math.round(255 * linear ** (1 / 2.2)).toString(16).padStart(2, "0");
    }).join("");
}

const unrealNumber = (value, fallback = 0) => (Number.isFinite(parseFloat(value)) ? parseFloat(value) : fallback);
const unrealIsNode = (object) => object.pins.length > 0 || object.props.has("NodePosX") || object.props.has("NodeGuid");

/** the pins of a node as ports; hidden pins show only when a wire uses them */
function unrealPorts(object) {
    return object.pins.map((pin) => {
        const dir = pin.get("Direction") === "\"EGPD_Output\"" ? "out" : "in";
        const links = unrealSplit(String(pin.get("LinkedTo") ?? "").replace(/^\((.*)\)$/s, "$1")).map((entry) => entry.split(/\s+/)).filter((entry) => entry.length === 2);
        const type = unrealSlotType(pin);
        const name = unrealText(pin.get("PinName"));
        const friendly = unrealText(pin.get("PinFriendlyName")).trim() || (type === LiteGraph.EVENT && (name === "execute" || name === "then") ? (dir === "in" ? "exec" : "then") : name);
        const value = ["DefaultValue", "DefaultTextValue", "DefaultObject"].map((key) => unrealText(pin.get(key))).find((text) => text && text !== "None");
        const shown = value !== undefined && dir === "in" && !links.length ? `${friendly}: ${value.replace(/\s+/g, " ").slice(0, 40)}${value.length > 40 ? "…" : ""}` : friendly;
        return { key: pin.get("PinId") ?? name, dir, name, type, label: shown, multi: dir === "in" && type === LiteGraph.EVENT, links, hidden: pin.get("bHidden") === "True" && !links.length };
    });
}

export const unrealFormat = {
    id: "unreal",
    title: "Unreal Engine",
    color: "#1b6ec2",
    support: { import: 1, export: 0 },

    detect(text) {
        if (!/^\s*Begin Object\b/.test(text)) return 0;
        return /CustomProperties Pin \(|\bNodePosX\b|K2Node_|GraphNode|NiagaraClipboardContent/.test(text) ? 1 : 0;
    },

    parse(text, _json, { issue, limits }) {
        const { roots, unread } = unrealObjects(text, limits.maxDepth);
        if (unread) issue("info", "unread-lines", `${unread} line(s) were not understood; they are kept with their node`);
        const foreign = { nodes: [], edges: [], groups: [] };
        const objects = roots.filter(unrealIsNode);
        if (objects.length < roots.length) issue("warn", "not-a-node", `${roots.length - objects.length} object(s) are not graph nodes and are left out`);
        const wires = new Map(); // "node port>node port" -> edge; each wire is written on both pins
        const names = new Set(objects.map((object) => object.name));
        const outside = new Set();
        for (const object of objects) {
            const pos = [unrealNumber(object.props.get("NodePosX")), unrealNumber(object.props.get("NodePosY"))];
            const raw = object.lines.join("\n");
            if (/Node_Comment$/.test(object.className)) {
                foreign.groups.push({ key: object.name, title: unrealText(object.props.get("NodeComment")) || "Comment", raw,
                    bounding: [...pos, unrealNumber(object.props.get("NodeWidth"), 400), unrealNumber(object.props.get("NodeHeight"), 100)], color: unrealColor(object.props.get("CommentColor")) });
                continue;
            }
            const ports = unrealPorts(object);
            if (!ports.length) issue("info", "no-pins", `${object.name} has no pin data in the text`, object.name);
            for (const port of ports) {
                for (const [node, pin] of port.links) {
                    if (!names.has(node)) {
                        outside.add(`${object.name} ${port.key} ${node} ${pin}`);
                        continue;
                    }
                    const here = { node: object.name, port: port.key }, there = { node, port: pin };
                    const [from, to] = port.dir === "out" ? [here, there] : [there, here];
                    wires.set(`${from.node} ${from.port}>${to.node} ${to.port}`, { from, to });
                }
            }
            foreign.nodes.push({ key: object.name, type: object.className || "Object", title: unrealTitle(object), pos, raw,
                ports: ports.filter((port) => !port.hidden).map(({ links: _links, hidden: _hidden, ...port }) => port),
                disabled: /Disabled/.test(object.props.get("EnabledState") ?? ""), reroute: object.className === "K2Node_Knot" });
        }
        foreign.edges.push(...wires.values());
        if (outside.size) issue("info", "outside-wires", `${outside.size} wire(s) went to nodes that were not copied`);
        return foreign;
    },
};

export const interopUnrealExtension = interopFormatExtension(unrealFormat);
