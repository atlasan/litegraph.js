import { LiteGraph } from "../litegraph.js";
import { Interop, interopFormatExtension, interopLayout } from "./interop_core.js";

/**
 * Behaviour graphs of glTF files: the ratified extension KHR_interactivity. Reads a whole `.gltf`
 * text, its extension object or one graph. Written from the public specification; no code of another
 * implementation is used. The nodes are shown and edited here, they do not run.
 *
 * - A file refers to everything by place: nodes, types, variables, events, declarations. Here variables
 *   and events go by name (`handle`), each node remembers the entries it uses, and `write` puts them
 *   back in their tables. What was not touched is written back equal.
 * - Wires only lead forward in the list of nodes, so `write` sorts it, and cuts a wire that closes a loop.
 * - An input holds a wire, a value (a property) or its type's default (a property that is null).
 * - glTF has no place for positions and titles: once something was moved or named here, they go in
 *   `extras.litegraph` of the nodes, which other tools ignore.
 */

const KHR_NAME = "KHR_interactivity";
const KHR_WIDTH = 270;
const KHR_FILE = 1e9; // copies come after the nodes of the file
const KHR_MAX_FLOWS = 64; // of flow/waitAll
const KHR_TABLES = ["types", "variables", "events", "declarations", "nodes"];
/** numbers in a value of each type */
const KHR_SIZES = { bool: 1, int: 1, float: 1, ref: 1, float2: 2, float3: 3, float4: 4, float2x2: 4, float3x3: 9, float4x4: 16 };
const KHR_LETTERS = "abcdefghijklmnop";

/**
 * Operations and sockets: `inputs > outputs`, a flow with `!`, a configuration property with `#`.
 * `*`: the operation takes several types, the same for all its `*`; `^`: the matrix that fits `*`.
 */
const KHR_OPERATIONS = `
math/E math/Pi math/Tau math/Inf math/NaN math/random > value:float
math/abs math/sign math/trunc math/floor math/ceil math/round math/fract math/neg math/saturate a:* > value:*
math/rad math/deg math/sin math/cos math/tan math/asin math/acos math/atan math/sinh math/cosh math/tanh math/asinh math/acosh math/atanh a:* > value:*
math/exp math/log math/log2 math/log10 math/sqrt math/cbrt math/not math/transpose a:* > value:*
math/add math/sub math/mul math/div math/rem math/min math/max math/atan2 math/pow math/and math/or math/xor math/matMul a:* b:* > value:*
math/clamp math/mix math/smoothStep a:* b:* c:* > value:*
math/eq math/lt math/le math/gt math/ge a:* b:* > value:bool
math/isNaN math/isInf a:float > value:bool
math/select condition:bool a:* b:* > value:*
math/switch #cases:int[] selection:int default:* > value:*
math/length math/determinant a:* > value:float
math/normalize math/inverse a:* > value:* isValid:bool
math/dot a:* b:* > value:float
math/cross a:float3 b:float3 > value:float3
math/rotate2D a:float2 angle:float > value:float2
math/rotate3D a:float3 rotation:float4 > value:float3
math/transform a:* b:^ > value:*
math/slerp a:* b:* c:float > value:*
math/matCompose translation:float3 rotation:float4 scale:float3 > value:float4x4
math/matDecompose a:float4x4 > translation:float3 rotation:float4 scale:float3
math/quatConjugate a:float4 > value:float4
math/quatMul a:float4 b:float4 > value:float4
math/quatAngleBetween a:float4 b:float4 > value:float
math/quatFromAxisAngle axis:float3 angle:float > value:float4
math/quatToAxisAngle a:float4 > axis:float3 angle:float
math/quatFromDirections a:float3 b:float3 > value:float4
math/quatFromUpForward up:float3 forward:float3 > value:float4
math/quatFromAngles #order:string x:float y:float z:float > value:float4
math/quatSlerp a:float4 b:float4 c:float > value:float4
math/asr math/lsl a:int b:int > value:int
math/clz math/ctz math/popcnt a:int > value:int
math/rgbToOkLCh r:float g:float b:float > l:float c:float h:float
math/rgbFromOkLCh l:float c:float h:float > r:float g:float b:float
ref/eq a:ref b:ref > value:bool
type/boolToInt a:bool > value:int
type/boolToFloat a:bool > value:float
type/intToBool a:int > value:bool
type/intToFloat a:int > value:float
type/floatToBool a:float > value:bool
type/floatToInt a:float > value:int
flow/sequence !in >
flow/branch !in condition:bool > !true !false
flow/switch #cases:int[] !in selection:int > !default
flow/while !in condition:bool > !loopBody !completed
flow/for #initialIndex:int !in startIndex:int endIndex:int > !loopBody !completed index:int
flow/doN !in !reset n:int > !out currentCount:int
flow/multiGate #isRandom:bool #isLoop:bool !in !reset > lastIndex:int
flow/waitAll #inputFlows:int !reset > !out !completed remainingInputs:int
flow/throttle !in !reset duration:float > !out !err lastRemainingTime:float
flow/setDelay !in !cancel duration:float > !out !err !done lastDelay:ref
flow/cancelDelay !in delay:ref > !out
variable/get #variable:variable >
variable/set #variables:variables !in > !out
variable/interpolate #variable:variable #useSlerp:bool !in duration:float p1:float2 p2:float2 > !out !err !done
pointer/get #pointer:string #type:type > isValid:bool
pointer/set #pointer:string #type:type !in > !out !err
pointer/interpolate #pointer:string #type:type !in duration:float p1:float2 p2:float2 > !out !err !done
animation/start !in animation:ref startTime:float endTime:float speed:float > !out !err !done
animation/stop !in animation:ref > !out !err
animation/stopAt !in animation:ref stopTime:float > !out !err !done
event/onStart > !out event:ref
event/onTick > !out timeSinceStart:float timeSinceLastTick:float event:ref
event/stopPropagation !in stopImmediate:bool event:ref > !out
event/receive #event:event > !out event:ref
event/send #event:event !in > !out
debug/log #severity:int #message:string !in > !out`;

/** what a new node starts with, where zero would do nothing */
const KHR_STARTS = { duration: 1, endTime: 1, speed: 1, n: 1, endIndex: 1, inputFlows: 2, p2: [1, 1], scale: [1, 1, 1], rotation: [0, 0, 0, 1], order: "yxz", pointer: "/nodes/0/translation", type: "float3" };
const KHR_COLORS = { math: "#4d7fa8", type: "#4d7fa8", ref: "#4d7fa8", flow: "#8a8f98", event: "#b0413e", variable: "#4e8d57", pointer: "#9a6fb0", animation: "#c08a3e", debug: "#6b7280" };

const khrObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const khrList = (value) => (Array.isArray(value) ? value : []);
const khrCopy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const khrSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const khrIsGraph = (value) => khrObject(value) && Array.isArray(value.nodes) && value.nodes.length > 0 && Array.isArray(value.declarations)
    && value.declarations.every((entry) => typeof entry?.op === "string") && value.nodes.every((node) => Number.isInteger(node?.declaration));

/** the graph a text is about: `{shape, ext, at}`; shape: a glTF file, the extension's object or one graph */
function khrFind(json) {
    if (khrIsGraph(json)) return { shape: "graph", at: null, more: 0 };
    const shape = Array.isArray(json?.extensions?.[KHR_NAME]?.graphs) ? "gltf" : "extension";
    const ext = shape === "gltf" ? json.extensions[KHR_NAME] : json;
    if (!Array.isArray(ext?.graphs)) return null;
    const known = ext.graphs.flatMap((graph, i) => (khrIsGraph(graph) ? [i] : []));
    if (!known.length) return null;
    const chosen = ext.graph ?? 0;
    return { shape, at: known.includes(chosen) ? chosen : known[0], more: ext.graphs.length - 1 };
}
const khrGraphs = (doc, shape) => (shape === "gltf" ? doc.extensions[KHR_NAME] : doc).graphs;

let khrOperationTable = null;
/** what the specification says about an operation: `{in, out, config}`, or undefined */
function khrOperation(op) {
    if (!khrOperationTable) {
        khrOperationTable = new Map();
        for (const line of KHR_OPERATIONS.trim().split("\n")) {
            const operation = { in: [], out: [], config: new Map() };
            const ops = [];
            let side = operation.in;
            for (const word of line.split(" ")) {
                const [name, type] = word.replace(/^[!#]/, "").split(":");
                if (word === ">") side = operation.out;
                else if (word[0] === "#") operation.config.set(name, type);
                else if (word[0] === "!") side.push({ kind: "flow", id: name });
                else if (type) side.push({ kind: "value", id: name, type });
                else ops.push(word);
            }
            for (const name of ops) khrOperationTable.set(name, operation);
        }
        for (const [n, parts] of Object.entries({ 2: 2, 3: 3, 4: 4, "2x2": 4, "3x3": 9, "4x4": 16 })) {
            const letters = [...KHR_LETTERS].slice(0, parts).map((id) => ({ kind: "value", id, type: "float" }));
            const numbers = letters.map((_port, i) => ({ kind: "value", id: String(i), type: "float" }));
            khrOperationTable.set(`math/combine${n}`, { in: letters, out: [{ kind: "value", id: "value", type: `float${n}` }], config: new Map() });
            khrOperationTable.set(`math/extract${n}`, { in: [{ kind: "value", id: "a", type: `float${n}` }], out: numbers, config: new Map() });
        }
    }
    return khrOperationTable.get(op);
}

/** the inputs a pointer template asks for: `/nodes/[index]` a number, `/nodes/{node}` a reference */
const khrPointerPorts = (text) => String(text ?? "").split("/").flatMap((part) => {
    const [, open, name] = /^([[{])([^[\]{}]+)[\]}]$/.exec(part) ?? [];
    return name ? [{ kind: "value", id: name.replaceAll("~1", "/").replaceAll("~0", "~"), type: open === "[" ? "int" : "ref" }] : [];
});
/** the inputs a log message asks for: `{name}`; doubled brackets are text */
const khrMessagePorts = (text) => [...String(text ?? "").replace(/\{\{|\}\}/g, " ").matchAll(/\{([^{}]+)\}/g)].map(([, id]) => ({ kind: "value", id, type: "" }));

/**
 * The sockets of a node as its settings are now. `look(kind, handle)` finds a variable or an event.
 * A type is a signature, `*` or `^` (see KHR_OPERATIONS), or "" for any on its own.
 */
function khrSockets(op, settings, declared, look) {
    const known = khrOperation(op);
    const found = { in: [...(known?.in ?? declared?.in ?? [])], out: [...(known?.out ?? declared?.out ?? [])] };
    const type = (handle) => look("variables", handle)?.type ?? "";
    const whole = khrList(settings.cases);
    const cases = whole.every((value) => value === (value | 0)) ? whole.map(String) : []; // one that is no integer voids them all
    switch (op) {
        case "math/switch": found.in.push(...cases.map((id) => ({ kind: "value", id, type: "*" }))); break;
        case "flow/switch": found.out.unshift(...cases.map((id) => ({ kind: "flow", id }))); break;
        case "flow/sequence":
        case "flow/multiGate": found.out.unshift(...khrList(settings.outputs).map((id) => ({ kind: "flow", id: String(id) }))); break;
        case "flow/waitAll": found.in.unshift(...Array.from({ length: Math.min(KHR_MAX_FLOWS, Math.max(0, Math.trunc(settings.inputFlows) || 0)) }, (_, i) => ({ kind: "flow", id: String(i) }))); break;
        case "variable/get": found.out.push({ kind: "value", id: "value", type: type(settings.variable) }); break;
        case "variable/interpolate": found.in.splice(1, 0, { kind: "value", id: "value", type: type(settings.variable) }); break;
        case "variable/set": found.in.push(...khrList(settings.variables).map((handle) => ({ kind: "value", id: String(handle), type: type(handle) }))); break;
        case "pointer/get": found.in.push(...khrPointerPorts(settings.pointer)); found.out.unshift({ kind: "value", id: "value", type: settings.type ?? "" }); break;
        case "pointer/set":
        case "pointer/interpolate": found.in.splice(1, 0, { kind: "value", id: "value", type: settings.type ?? "" }, ...khrPointerPorts(settings.pointer)); break;
        case "event/send": found.in.push(...(look("events", settings.event)?.sockets ?? [])); break;
        case "event/receive": found.out.push(...(look("events", settings.event)?.sockets ?? [])); break;
        case "debug/log": found.in.push(...khrMessagePorts(settings.message)); break;
        default: if (!known && op.startsWith("event/") && !found.out.some((port) => port.kind === "flow")) found.out.unshift({ kind: "flow", id: "out" });
    }
    const once = (list) => [...new Map(list.map((port) => [khrKey(port), port])).values()];
    return { in: once(found.in), out: once(found.out) };
}
const khrKey = ({ kind, id }) => `${kind}:${id}`;
const khrId = (key) => key.slice(key.indexOf(":") + 1);
const khrSlot = (dir, port) => ({ key: khrKey(port), dir, name: port.id, type: port.kind === "flow" ? LiteGraph.EVENT : KHR_SIZES[port.type] ? port.type : 0, ...(dir === "in" && port.kind === "flow" ? { multi: true } : {}) });

/** names of the entries of a table: their own where only one has it, else with their place */
function khrHandles(entries) {
    const names = entries.map((entry) => (typeof entry?.name === "string" && entry.name.trim()) || (typeof entry?.id === "string" && entry.id) || "");
    const count = new Map();
    for (const name of names) count.set(name, (count.get(name) ?? 0) + 1);
    return names.map((name, i) => (name && count.get(name) === 1 && !name.includes("#") ? name : `${name}#${i}`));
}

/** a table entry with the types it names, so that it can leave its file */
function khrEntry(graph, file, kind, at, handle) {
    const entry = khrList(graph[kind])[at];
    if (!khrObject(entry)) return null;
    const types = {};
    for (const value of [entry, ...["values", "inputValueSockets", "outputValueSockets"].flatMap((key) => Object.values(entry[key] ?? {}))]) {
        if (khrObject(khrList(graph.types)[value?.type])) types[value.type] = graph.types[value.type];
    }
    return khrCopy({ file, at, ...(handle === undefined ? {} : { handle }), entry, types });
}
const khrSignature = (held, type) => held.types[type]?.signature ?? "";
const khrValueSockets = (held, values) => Object.entries(values ?? {}).map(([id, value]) => ({ kind: "value", id, type: khrSignature(held, value?.type) }));
/** what `khrSockets` wants to know of a remembered entry */
const khrDescribe = (held) => held && { type: khrSignature(held, held.entry.type), sockets: khrValueSockets(held, held.entry.values) };
const khrDeclared = (held) => held && !khrOperation(held.entry.op) ? { in: khrValueSockets(held, held.entry.inputValueSockets), out: khrValueSockets(held, held.entry.outputValueSockets) } : null;
const khrLook = (raw) => (kind, handle) => khrDescribe(raw[kind]?.find((held) => held.handle === handle));

/** a setting that has the name of an input keeps it; the input then says that it is one */
const khrValueName = (op, id) => (khrOperation(op)?.config.has(id) || (["flow/sequence", "flow/multiGate"].includes(op) && id === "outputs") ? `${id} (value)` : id);
const khrUnsafe = (name) => name === "__proto__" || name === "constructor" || name === "prototype"; // no graph keeps properties of these names
const khrBare = (list) => (Array.isArray(list) && list.length === 1 ? list[0] : list);

/** the settings and values of a node as properties: `[name, kind, key, value]` */
function khrFields(op, raw) {
    const fields = [];
    const known = khrOperation(op)?.config;
    const handle = (kind, at) => raw[kind]?.find((held) => held.at === at)?.handle ?? at;
    for (const [key, holder] of Object.entries(raw.item.configuration ?? {})) {
        let value = holder?.value;
        const type = known?.get(key);
        if (type === "variables") value = khrList(value).map((at) => handle("variables", at));
        else if (type !== "int[]") value = khrBare(value);
        if (type === "variable") value = handle("variables", value);
        if (type === "event") value = handle("events", value);
        if (type === "type") value = raw.types?.[value]?.signature ?? value;
        fields.push([key, "config", key, value]);
    }
    if (raw.outputs) fields.push(["outputs", "outputs", "outputs", raw.outputs]);
    for (const [key, holder] of Object.entries(raw.item.values ?? {})) {
        if (holder?.node !== undefined) continue;
        const id = khrInputId(op, raw, key);
        fields.push([khrValueName(op, id), "value", id, holder?.value === undefined ? null : khrBare(holder.value)]);
    }
    return fields.filter(([name]) => !khrUnsafe(name)).map((field) => [...field.slice(0, 3), khrCopy(field[3])]);
}
/** the inputs of variable/set are places in the table of variables: here they have the variable's name */
const khrInputId = (op, raw, key) => (op === "variable/set" ? raw.variables?.find((held) => String(held.at) === key)?.handle ?? key : key);

const khrExtras = (item) => (khrObject(item.extras?.litegraph) ? item.extras.litegraph : {});
const khrPlace = (item) => (khrList(khrExtras(item).pos).length === 2 && khrExtras(item).pos.every(Number.isFinite) ? khrExtras(item).pos : null);

/** a short name for the tables of a file, to tell its entries from those of another */
function khrFingerprint(graph) {
    const text = JSON.stringify(KHR_TABLES.slice(0, 4).map((name) => graph[name] ?? 0));
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    return `${text.length.toString(36)}-${(hash >>> 0).toString(36)}`;
}

/** a property as the list of numbers its type wants, or null when it does not fit */
function khrFit(value, type) {
    const size = KHR_SIZES[type];
    const list = Array.isArray(value) ? value : ArrayBuffer.isView(value) ? Array.from(value) : [value];
    if (!size) return list;
    if (type === "bool" || type === "ref") return list.length === 1 && typeof list[0] === (type === "bool" ? "boolean" : "string") ? list : null;
    if (type === "int") return list.length === 1 && list[0] === (list[0] | 0) ? list : null;
    if (!list.every(Number.isFinite)) return null;
    if (list.length === 1 && [2, 3, 4].includes(size) && !type.includes("x")) return Array(size).fill(list[0]); // one number for all
    return list.length === size ? list : null;
}
/** the type a value looks like, when nothing else says it */
function khrGuess(value) {
    if (typeof value === "boolean") return "bool";
    if (typeof value === "string") return "ref";
    return { 2: "float2", 3: "float3", 4: "float4", 9: "float3x3", 16: "float4x4" }[value?.length] ?? "float";
}
const khrMatrix = { float2: "float2x2", float3: "float3x3", float4: "float4x4" };

/** the wires that close a loop */
function khrLoops(keys, edges) {
    const out = new Map(keys.map((key) => [key, []]));
    for (const edge of edges) out.get(edge.from.node).push(edge);
    const state = new Map(); // 1: on the way, 2: done
    const loops = new Set();
    for (const start of keys) {
        const way = state.has(start) ? [] : [{ key: start, next: 0 }];
        while (way.length) {
            const step = way.at(-1);
            state.set(step.key, 1);
            const edge = out.get(step.key)[step.next++];
            if (!edge) {
                state.set(step.key, 2);
                way.pop();
            } else if (state.get(edge.to.node) === 1) loops.add(edge);
            else if (!state.has(edge.to.node)) way.push({ key: edge.to.node, next: 0 });
        }
    }
    return loops;
}

/** the nodes with every wire leading forward, and otherwise in the order they had */
function khrSort(members, edges) {
    const at = new Map(members.map((member, i) => [member.key, i]));
    const out = members.map(() => []);
    const waits = members.map(() => 0);
    for (const { from, to } of edges) {
        out[at.get(from.node)].push(at.get(to.node));
        waits[at.get(to.node)]++;
    }
    const ready = waits.flatMap((count, i) => (count ? [] : [i])); // kept sorted, smallest last
    ready.reverse();
    const sorted = [];
    while (ready.length) {
        const next = ready.pop();
        sorted.push(members[next]);
        for (const target of out[next]) {
            if (--waits[target]) continue;
            let [low, high] = [0, ready.length];
            while (low < high) {
                const middle = (low + high) >> 1;
                if (ready[middle] > target) low = middle + 1;
                else high = middle;
            }
            ready.splice(low, 0, target);
        }
    }
    return sorted;
}

/** the tables of the graph being written: entries of its file stay where they are, others are added */
class KhrTables {

    constructor(graph, file, issue) {
        this.graph = graph;
        this.file = file;
        this.issue = issue;
        this.placed = new Map(); // "kind file place" -> place now
        this.handles = { variables: new Map(), events: new Map() }; // name -> place
        for (const kind of ["variables", "events"]) khrHandles(khrList(graph[kind])).forEach((handle, at) => this.handles[kind].set(handle, at));
    }

    _table(kind) {
        return Array.isArray(this.graph[kind]) ? this.graph[kind] : (this.graph[kind] = []);
    }

    /** the place of a type; a signature is listed once */
    type(entry) {
        const table = this._table("types");
        const at = table.findIndex((other) => (entry.signature === "custom" ? khrSame(other, entry) : other?.signature === entry.signature));
        return at === -1 ? table.push(khrCopy(entry)) - 1 : at;
    }

    signature(at) {
        return this.graph.types?.[at]?.signature ?? "";
    }

    /** an entry with its types renumbered for this file */
    _moved(held) {
        const entry = khrCopy(held.entry);
        for (const value of [entry, ...["values", "inputValueSockets", "outputValueSockets"].flatMap((key) => Object.values(entry[key] ?? {}))]) {
            if (held.types[value?.type]) value.type = this.type(held.types[value.type]);
        }
        return entry;
    }

    /** the place of a remembered declaration, variable or event */
    place(kind, held) {
        const table = this._table(kind);
        if (held.file === this.file && khrSame(table[held.at], held.entry)) return held.at;
        const key = `${kind} ${held.file} ${held.at}`;
        if (!this.placed.has(key)) this.placed.set(key, this._add(kind, held, table));
        return this.placed.get(key);
    }

    _add(kind, held, table) {
        const entry = this._moved(held);
        if (kind === "declarations") {
            const at = table.findIndex((other) => other.op === entry.op && other.extension === entry.extension && khrSame(other.inputValueSockets, entry.inputValueSockets));
            return at === -1 ? table.push(entry) - 1 : at;
        }
        if (kind === "events" && entry.id !== undefined) { // an id is known outside and listed once
            const at = table.findIndex((other) => other.id === entry.id);
            if (at !== -1 && khrSame(table[at].values, entry.values)) return at;
            if (at !== -1) {
                this.issue("warn", "event-id", `Two events have the id ${entry.id} and other values: the second is written without its id`);
                delete entry.id;
            }
        }
        const at = table.push(entry) - 1;
        if (this.handles[kind].has(held.handle)) this.issue("info", "same-name", `Two files have ${kind === "events" ? "an event" : "a variable"} called ${held.handle}: they stay apart`);
        else this.handles[kind].set(held.handle, at);
        return at;
    }

    /** the place of a variable or event the user named; a name nobody has becomes a new one */
    named(kind, name, type, node) {
        const known = this.handles[kind].get(name);
        if (known !== undefined) return known;
        const entry = kind === "events" ? { name } : { name, type: this.type({ signature: type }), ...(type === "ref" ? {} : { value: type === "bool" ? [false] : Array(KHR_SIZES[type]).fill(0) }) };
        const at = this._table(kind).push(entry) - 1;
        this.handles[kind].set(name, at);
        this.issue("info", kind === "events" ? "event-added" : "variable-added", kind === "events" ? `New event: ${name}` : `New variable: ${name} (${type})`, node);
        return at;
    }
}

/** what a node is made of, for reading, changing and writing */
function khrNode(op, properties, raw, look = khrLook(raw)) {
    const settings = { ...properties };
    return khrSockets(op, settings, khrDeclared(raw.declaration), look);
}

export const khrInteractivityFormat = {
    id: "khr-interactivity",
    title: "glTF Interactivity",
    color: "#87c540",
    support: { import: 2, export: 2 },
    hint: "A .gltf text, or one of its KHR_interactivity graphs",
    extension: "gltf",
    numbered: true,
    newKey(_key, taken) {
        let next = taken.size;
        while (taken.has(String(next))) next++;
        return String(next);
    },

    detect: (_text, json) => (khrFind(json) ? 0.97 : 0),

    parse(_text, json, { issue, keepSecrets }) {
        if (json === undefined) throw new Error("the text is not valid JSON");
        const found = khrFind(json);
        if (!found) throw new Error(json?.extensions?.[KHR_NAME] ? "its interactivity graph has no nodes" : `there is no ${KHR_NAME} graph in the text`);
        const { shape, at, more } = found;
        const doc = khrCopy(json);
        const secrets = keepSecrets ? [] : Interop._dropSecrets(doc);
        const graph = shape === "graph" ? doc : khrGraphs(doc, shape)[at];
        const { nodes, declarations } = graph;
        const file = khrFingerprint(graph);
        const handles = { variables: khrHandles(khrList(graph.variables)), events: khrHandles(khrList(graph.events)) };
        const foreign = { nodes: [], edges: [], groups: [] };

        // sockets that only a wire names
        const wired = nodes.map(() => ({ in: new Set(), out: new Set() }));
        let broken = 0, backward = 0;
        const wire = (from, output, to, input) => {
            if (!nodes[from] || !nodes[to] || from === to) return void broken++;
            if (from > to) backward++;
            wired[from].out.add(output);
            wired[to].in.add(input);
            foreign.edges.push({ from: { node: String(from), port: output }, to: { node: String(to), port: input } });
        };
        const parts = nodes.map((item, i) => {
            const declaration = khrEntry(graph, file, "declarations", item.declaration);
            if (!declaration) throw new Error(`node ${i} has a declaration that is not listed`);
            const { op } = declaration.entry;
            const raw = { seq: i, file, item, declaration };
            const keep = (kind, places) => {
                const held = [...new Set(places)].filter(Number.isInteger).map((place) => khrEntry(graph, file, kind, place, handles[kind][place])).filter(Boolean);
                if (held.length) raw[kind] = held;
            };
            const setting = (name) => khrList(item.configuration?.[name]?.value);
            if (op.startsWith("variable/")) keep("variables", [...setting("variable"), ...setting("variables")]);
            if (op.startsWith("event/")) keep("events", setting("event"));
            const types = [...Object.values(item.values ?? {}).map((value) => value?.type), ...(op.startsWith("pointer/") ? setting("type") : [])].filter((type) => khrObject(graph.types?.[type]));
            if (types.length) raw.types = Object.fromEntries([...new Set(types)].map((type) => [type, khrCopy(graph.types[type])]));
            if (["flow/sequence", "flow/multiGate"].includes(op)) raw.outputs = Object.keys(item.flows ?? {}).sort();
            return { op, raw };
        });
        nodes.forEach((item, i) => {
            const { op, raw } = parts[i];
            for (const [id, value] of Object.entries(item.values ?? {})) if (value?.node !== undefined) wire(value.node, `value:${value.socket ?? "value"}`, i, `value:${khrInputId(op, raw, id)}`);
            for (const [id, flow] of Object.entries(item.flows ?? {})) wire(i, `flow:${id}`, flow?.node, `flow:${flow?.socket ?? "in"}`);
        });

        const built = nodes.map((item, i) => {
            const { op, raw } = parts[i];
            const properties = Object.fromEntries(khrFields(op, raw).map(([name, , , value]) => [name, value]));
            const sockets = khrNode(op, properties, raw);
            const extra = (dir, keys) => {
                const known = new Set(sockets[dir].map(khrKey));
                return [...keys].filter((key) => !known.has(key)).map((key) => ({ kind: key.slice(0, key.indexOf(":")), id: khrId(key), type: "" }));
            };
            const values = Object.keys(item.values ?? {}).map((id) => `value:${khrInputId(op, raw, id)}`);
            const ports = [...[...sockets.in, ...extra("in", [...values, ...wired[i].in].filter((key, n, all) => all.indexOf(key) === n))].map((port) => khrSlot("in", port)),
                ...[...sockets.out, ...extra("out", wired[i].out)].map((port) => khrSlot("out", port))];
            return { key: String(i), type: op, title: typeof khrExtras(item).title === "string" ? khrExtras(item).title : op, ports, properties, raw };
        });
        const height = (node) => 90 + 20 * Math.max(...["in", "out"].map((dir) => node.ports.filter((port) => port.dir === dir).length));
        const loose = built.filter((node) => !khrPlace(node.raw.item));
        const low = built.reduce((most, node) => Math.max(most, khrPlace(node.raw.item) ? khrPlace(node.raw.item)[1] + height(node) : 0), 0);
        const places = interopLayout(loose.map((node) => node.key), foreign.edges, { top: low, width: KHR_WIDTH, height: (key) => height(built[key]) });
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        for (const node of built) {
            const [x, y] = khrPlace(node.raw.item) ?? places.get(node.key);
            foreign.nodes.push({ ...node, pos: [x, y] });
            [box[0], box[1], box[2], box[3]] = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x + 210), Math.max(box[3], y + height(node) - 30)];
        }

        if (more) issue("warn", "more-graphs", `The file has ${more} more interactivity graph(s): only graph ${at} is shown, the others are kept`);
        if (broken) issue("warn", "broken-wires", `${broken} wire(s) lead to a node that is not there, or to their own: they are left out`);
        if (backward) issue("info", "wrong-order", `${backward} wire(s) lead back to an earlier node, which glTF does not allow: the nodes are sorted when written`);
        const strange = [...new Set(declarations.map((entry) => entry.op).filter((op) => !khrOperation(op)))];
        if (strange.length) issue("info", "unknown-types", `Not in the specification itself: ${strange.join(", ")}. Shown with the sockets the file gives`);
        if (loose.length) issue("info", "no-position", `${loose.length} node(s) have no position, as is usual in glTF, and are arranged here`);
        if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed (${[...new Set(secrets)].join(", ")}) (LiteGraph.Interop.KeepSecrets)`);

        // a graph the nodes alone can give back needs nothing else
        const text = JSON.stringify(graph);
        const alone = shape === "graph" && !broken && khrSame(khrCompose({ nodes: foreign.nodes.map((node) => ({ ...node, sourceKey: node.key, original: node.pos })), edges: foreign.edges, groups: [] }, () => {}).doc, JSON.parse(text));
        if (!alone) {
            for (const name of ["nodes"]) graph[name] = null;
            const title = [doc.asset?.extras?.title, doc.scenes?.[doc.scene ?? 0]?.name].find((name) => typeof name === "string" && name) ?? "glTF Interactivity";
            foreign.groups.push({ key: "file:", title, color: "#888", bounding: [box[0] - 50, box[1] - 100, box[2] - box[0] + 100, box[3] - box[1] + 150], raw: { shape, at, file, doc } });
        }
        return foreign;
    },

    write(foreign, { issue, complete }) {
        const { doc, shape, declared } = khrCompose(foreign, issue);
        const wrap = (extension) => ({ asset: { version: "2.0" }, extensionsUsed: [KHR_NAME], extensions: { [KHR_NAME]: extension } });
        const whole = !complete || shape === "gltf" ? doc : wrap(shape === "extension" ? doc : { graphs: [doc], graph: 0 });
        if (whole.extensions?.[KHR_NAME] && declared.length) { // operations of other extensions are announced
            const used = khrList(whole.extensionsUsed);
            const missing = [...new Set(declared)].filter((name) => !used.includes(name));
            if (missing.length) whole.extensionsUsed = [...used, ...missing];
        }
        return JSON.stringify(whole, null, 2);
    },

    /** a node of the list, with a value for every input */
    create(entry, { key, like }) {
        const near = like(null);
        const properties = khrCopy(Object.fromEntries(Object.entries(entry.fields).map(([name, field]) => [name, field.value ?? null])));
        const raw = { seq: 0, file: "", fresh: true, item: {}, declaration: { file: "", at: entry.type, entry: { op: entry.type }, types: {} } };
        const sockets = khrNode(entry.type, properties, raw);
        return { key, type: entry.type, title: entry.type, near, pos: near.pos, properties, ports: ["in", "out"].flatMap((dir) => sockets[dir].map((port) => khrSlot(dir, port))), raw };
    },

    /** settings that change the sockets: cases, a pointer, a message, variables, an event */
    changed(node, name) {
        const { type: op, raw } = node.interop;
        const setting = khrOperation(op)?.config.get(name);
        if (!setting && name !== "outputs") return;
        for (const kind of ["variables", "events"]) khrLearn(node, kind, setting === kind.slice(0, -1) || setting === kind ? [node.properties[name]].flat() : []);
        const sockets = khrNode(op, node.properties, raw);
        for (const [dir, list, add, remove] of [["in", "inputs", "addInput", "removeInput"], ["out", "outputs", "addOutput", "removeOutput"]]) {
            const wanted = new Map(sockets[dir].map((port) => [khrKey(port), khrSlot(dir, port)]));
            for (let i = (node[list]?.length ?? 0) - 1; i >= 0; i--) {
                const slot = node[list][i];
                const now = wanted.get(slot.interop_port);
                const wired = dir === "in" ? slot.link != null : !!slot.links?.length;
                if (now) slot.type = now.type;
                else if (!wired) node[remove](i);
            }
            for (const [key, port] of wanted) {
                if (node[list]?.some((slot) => slot.interop_port === key)) continue;
                node[add](port.name, port.type, { interop_port: key, ...(port.multi ? { interop_multi: true } : {}) });
            }
        }
    },

    /** the setting that says what a node is about */
    summary({ properties }) {
        const about = ["pointer", "message", "variable", "variables", "event"].map((name) => properties?.[name]).find((value) => (typeof value === "string" ? value : value?.length));
        return about === undefined ? "" : [about].flat().join(", ");
    },

    /** settings a graph cannot do without */
    check(values, entry) {
        return Object.entries(entry.fields).filter(([name, field]) => field.required && (values[name] === undefined || values[name] === null || values[name] === "" || values[name]?.length === 0))
            .map(([name]) => ({ code: "empty-field", message: `${name} is empty` }));
    },
};

/** remembers the variables or events a node now names, as another node or the file has them */
function khrLearn(node, kind, handles) {
    const { raw } = node.interop;
    for (const handle of handles) {
        if (raw[kind]?.some((held) => held.handle === handle)) continue;
        const own = (node.graph?._nodes ?? []).filter((other) => other.type === node.type);
        let held = own.flatMap((other) => other.interop.raw?.[kind] ?? []).find((entry) => entry.handle === handle);
        for (const group of held ? [] : node.graph?._groups ?? []) {
            const data = group.extra_fields?.interop?.format === khrInteractivityFormat.id && group.extra_fields.interop.raw;
            if (!data?.doc) continue;
            const graph = data.shape === "graph" ? data.doc : khrGraphs(data.doc, data.shape)[data.at];
            const at = khrHandles(khrList(graph[kind])).indexOf(handle);
            if (at !== -1) held ??= khrEntry(graph, data.file, kind, at, handle);
        }
        if (held) raw[kind] = [...(raw[kind] ?? []), khrCopy(held)];
    }
}

/** the file a foreign graph makes: `{doc, shape, declared}`; declared: extensions that operations were added from */
function khrCompose(foreign, issue) {
    const files = foreign.groups.filter((group) => group.raw?.doc);
    const [holder] = files;
    if (files.length > 1) issue("warn", "several-files", `${files.length} files are written as one, with the rest of ${holder.title}`);
    const { doc, shape, at, file } = holder ? khrCopy(holder.raw) : { doc: {}, shape: "graph", at: null, file: null };
    const graph = shape === "graph" ? doc : khrGraphs(doc, shape)[at];
    if (!holder) for (const name of KHR_TABLES) graph[name] = null; // in the order of the specification
    const tables = new KhrTables(graph, file, issue);
    const before = khrList(graph.declarations).length;

    const byKey = new Map(foreign.nodes.map((member) => [member.key, member]));
    const flows = new Map(); // an output flow leads to one input
    const single = foreign.edges.filter((edge) => {
        const key = `${edge.from.node} ${edge.from.port}`;
        if (!edge.from.port.startsWith("flow:") || !flows.has(key)) return !!flows.set(key, edge);
        issue("warn", "one-flow", `${byKey.get(edge.from.node).title}: ${khrId(edge.from.port)} can lead to one node only. Put a flow/sequence between them`, edge.from.node);
        return false;
    });
    const rank = (member) => member.raw.seq + (member.key !== member.sourceKey || member.raw.fresh ? KHR_FILE : 0);
    const ranked = [...foreign.nodes].sort((a, b) => rank(a) - rank(b));
    const loops = khrLoops(ranked.map((member) => member.key), single);
    for (const { from, to } of loops) issue("warn", "loop", `The wire from ${byKey.get(from.node).title} to ${byKey.get(to.node).title} closes a loop, which glTF does not allow: it is left out. Use flow/while, or send and receive an event`, from.node);
    const edges = single.filter((edge) => !loops.has(edge));
    const members = khrSort(ranked, edges);
    const place = new Map(members.map((member, i) => [member.key, i]));
    const into = new Map(members.map((member) => [member.key, new Map()]));
    const out = new Map(members.map((member) => [member.key, new Map()]));
    for (const edge of edges) {
        if (edge.from.port.startsWith("flow:")) out.get(edge.from.node).set(khrId(edge.from.port), edge.to);
        else into.get(edge.to.node).set(khrId(edge.to.port), edge.from);
    }

    const all = new Map(); // variables and events any node remembers, for names typed by hand
    for (const { raw } of members) {
        for (const kind of ["variables", "events"]) for (const held of raw[kind] ?? []) if (!all.has(`${kind} ${held.handle}`)) all.set(`${kind} ${held.handle}`, held);
    }
    const known = (member) => (kind, handle) => {
        const held = member.raw[kind]?.find((entry) => entry.handle === handle);
        if (held) return khrDescribe(held);
        const place = tables.handles[kind].get(handle);
        if (place !== undefined) return khrDescribe(khrEntry(graph, file, kind, place, handle));
        return khrDescribe(all.get(`${kind} ${handle}`));
    };

    const shifted = (member) => member.raw.fresh || member.pos.some((value, axis) => value !== member.original?.[axis]);
    const arranged = members.some((member) => !khrPlace(member.raw.item) && shifted(member));
    const types = new Map(); // "node output" -> signature
    const repaired = []; // inputs the file left out or gave another type
    const written = members.map((member) => {
        const { raw, type: op, key, title } = member;
        const item = khrCopy(raw.item);
        const wires = into.get(key);
        const fields = new Map(khrFields(op, raw).map(([name, kind, id, value]) => [name, { kind, id, value }]));
        const sockets = khrNode(op, member.properties, raw, known(member));
        const past = khrNode(op, Object.fromEntries([...fields].map(([name, field]) => [name, field.value])), raw);
        const config = khrOperation(op)?.config ?? new Map();
        const wireType = (id) => { const from = wires.get(id); return from ? types.get(`${from.node} ${khrId(from.port)}`) ?? "" : ""; };

        // the type every `*` of this node stands for: a wire says it, else the file, else the value
        const generic = sockets.in.filter((port) => port.type === "*");
        const stored = (id) => { const held = Object.entries(item.values ?? {}).find(([slot]) => khrInputId(op, raw, slot) === id)?.[1]; return raw.types?.[held?.type]?.signature ?? ""; };
        const valueOf = (id) => member.properties[khrValueName(op, id)];
        const first = (find) => generic.map((port) => find(port.id)).find(Boolean) ?? "";
        const star = first(wireType) || first(stored) || first((id) => (valueOf(id) === undefined || valueOf(id) === null ? "" : khrGuess(valueOf(id)))) || "float";
        const real = (port) => (port.type === "*" ? star : port.type === "^" ? khrMatrix[star] ?? "" : port.type);

        // settings
        const configuration = {};
        const reference = (kind, name, type) => {
            const held = raw[kind]?.find((entry) => entry.handle === name) ?? (tables.handles[kind].has(name) ? null : all.get(`${kind} ${name}`));
            if (held) return tables.place(kind, held);
            if (typeof name !== "string") return name; // a place, or what the file has instead of one
            return tables.named(kind, String(name), type, key);
        };
        const inputType = (id, port = sockets.in.find((socket) => socket.id === id && socket.kind === "value")) => (port && real(port)) || wireType(id) || stored(id) || (valueOf(id) === undefined || valueOf(id) === null ? "float" : khrGuess(valueOf(id)));
        const places = new Map(); // variable/set: name -> place
        for (const name of new Set([...Object.keys(item.configuration ?? {}), ...config.keys()])) {
            const old = item.configuration?.[name];
            const value = khrUnsafe(name) ? undefined : member.properties[name];
            const type = config.get(name);
            if (value === undefined && (!old || !khrUnsafe(name))) continue;
            if (value === null && !old) continue;
            const same = khrUnsafe(name) || khrSame(value, fields.get(name)?.value);
            let list = same && old ? old.value : Array.isArray(value) ? value : [value];
            if (type === "variables") {
                list = khrList(value).map((handle) => reference("variables", handle, inputType(String(handle))));
                khrList(value).forEach((handle, n) => places.set(String(handle), list[n]));
            } else if (type === "variable" && value !== "" && value !== null && value?.length !== 0) list = [reference("variables", value, op === "variable/interpolate" ? inputType("value") : khrReaderType(key, edges, byKey))];
            else if (type === "event" && value !== "" && value !== null && value?.length !== 0) list = [reference("events", value, "", key)];
            else if (type === "type" && KHR_SIZES[value]) list = [tables.type(khrSame(value, fields.get(name)?.value) ? Object.values(raw.types ?? {}).find((entry) => entry.signature === value) ?? { signature: value } : { signature: value })];
            configuration[name] = { ...old, value: list };
        }

        // inputs
        const values = {};
        const wanted = new Map(sockets.in.filter((port) => port.kind === "value").map((port) => [port.id, port]));
        const gone = new Set(past.in.filter((port) => port.kind === "value" && !wanted.has(port.id)).map((port) => port.id));
        const stay = Object.keys(item.values ?? {}).map((slot) => [slot, khrInputId(op, raw, slot)]);
        const ids = new Map(stay.filter(([, id]) => !gone.has(id) || wires.has(id)));
        for (const id of [...wanted.keys(), ...wires.keys()]) if (![...ids.values()].includes(id)) ids.set(`new:${id}`, id);
        for (const [slot, id] of ids) {
            const old = slot.startsWith("new:") ? undefined : item.values[slot];
            const name = places.has(id) ? String(places.get(id)) : id;
            const from = wires.get(id);
            const port = wanted.get(id) ?? { kind: "value", id, type: "" };
            if (from) {
                const socket = khrId(from.port);
                const given = wireType(id), needed = port.type === "" ? "" : real(port);
                if (given && needed && given !== needed && given !== "custom") issue("warn", "type-mismatch", `${title}: ${id} is ${needed}, but its wire brings ${given}`, key);
                const kept = old?.node !== undefined;
                const entry = kept ? { ...old, node: place.get(from.node) } : { node: place.get(from.node), socket };
                if (kept && (old.socket !== undefined || socket !== "value")) entry.socket = socket;
                if (kept && old.type !== undefined) { // stated for people: true again after a change
                    if (raw.types?.[old.type] && (raw.types[old.type].signature === given || !KHR_SIZES[given])) entry.type = tables.type(raw.types[old.type]);
                    else delete entry.type;
                }
                values[name] = entry;
                continue;
            }
            const field = khrValueName(op, id);
            const value = khrUnsafe(field) ? undefined : member.properties[field];
            const type = inputType(id, wanted.get(id));
            if (old && old.node === undefined && (khrUnsafe(field) || khrSame(value, fields.get(field)?.value)) && (!wanted.has(id) || !KHR_SIZES[type] || stored(id) === type)) {
                values[name] = { ...old, ...(raw.types?.[old.type] ? { type: tables.type(raw.types[old.type]) } : {}) };
                continue;
            }
            const index = KHR_SIZES[type] ? tables.type({ signature: type }) : raw.types?.[old?.type] ? tables.type(raw.types[old.type]) : tables.type({ signature: "float" });
            const fit = value === undefined || value === null ? null : khrFit(value, type);
            if (value !== undefined && value !== null && !fit) issue("warn", "bad-value", `${title}: ${id} is not a ${type}; its default is written`, key);
            const asRead = !raw.fresh && khrSame(value, fields.get(field)?.value);
            if (asRead && (old ? old.node === undefined && !(KHR_SIZES[type] && stored(id) === type) : past.in.some((port) => port.kind === "value" && port.id === id))) repaired.push({ key, text: `${title}: ${id} (${type})` });
            const { node: _node, socket: _socket, value: _value, type: _type, ...rest } = old ?? {};
            values[name] = { ...rest, type: index, ...(fit ? { value: fit } : {}) };
        }
        for (const [name, value] of Object.entries(member.properties)) {
            if (value === undefined || value === null || config.has(name) || fields.has(name) || (name === "outputs" && raw.outputs) || (name === "outputs" && ["flow/sequence", "flow/multiGate"].includes(op))) continue;
            if (![...ids.values()].some((id) => khrValueName(op, id) === name)) issue("info", "setting-left-out", `${title}: ${name} is not an input or a setting of ${op} and is not written`, key);
        }

        // where its flows lead
        const leads = {};
        const ways = out.get(key);
        for (const id of [...Object.keys(item.flows ?? {}).filter((id) => ways.has(id)), ...[...ways.keys()].filter((id) => !Object.hasOwn(item.flows ?? {}, id))]) {
            const to = ways.get(id);
            const socket = khrId(to.port);
            const old = item.flows?.[id];
            leads[id] = old ? { ...old, node: place.get(to.node), ...(old.socket !== undefined || socket !== "in" ? { socket } : {}) } : { node: place.get(to.node), socket };
        }

        for (const port of sockets.out) if (port.kind === "value") types.set(`${key} ${port.id}`, real(port));
        item.declaration = tables.place("declarations", raw.declaration);
        for (const [name, table] of [["configuration", configuration], ["values", values], ["flows", leads]]) {
            if (Object.keys(table).length || (khrObject(raw.item[name]) && !Object.keys(raw.item[name]).length)) item[name] = table;
            else delete item[name];
        }
        for (const [name, type] of config) {
            if (["variable", "variables", "event"].includes(type) && !khrList(configuration[name]?.value).some(Number.isInteger)) issue("warn", "empty-field", `${title}: ${name} names nothing, and glTF refuses a graph with such a node`, key);
        }
        const note = { ...(shifted(member) || (arranged && !khrPlace(raw.item)) ? { pos: member.pos } : {}), ...(member.retitled ? { title } : {}) };
        if (Object.keys(note).length) item.extras = { ...item.extras, litegraph: { ...khrExtras(item), ...note } };
        if (member.disabled || member.bypassed) issue("warn", "mode-left-out", `${title} is off here; glTF has no such state`, key);
        return item;
    });

    if (repaired.length) issue("info", "repaired", `${repaired.length} input(s) were missing or had another type and are written with the type they need: ${repaired.slice(0, 5).map(({ text }) => text).join(", ")}${repaired.length > 5 ? ", …" : ""}`, repaired[0].key);

    for (const name of KHR_TABLES) if (graph[name] === null || (Array.isArray(graph[name]) && !graph[name].length && !holder)) delete graph[name];
    // `nodes` keeps its place among the keys of the file
    if (holder) graph.nodes = written;
    else Object.assign(graph, { nodes: written });
    return { doc, shape, declared: khrList(graph.declarations).slice(before).map((entry) => entry.extension).filter(Boolean) };
}

/** the type the readers of a variable expect, for a variable that does not exist yet */
function khrReaderType(key, edges, byKey) {
    for (const { from, to } of edges) {
        if (from.node !== key || from.port !== "value:value") continue;
        const { type, properties, raw } = byKey.get(to.node);
        const port = khrNode(type, properties, raw).in.find((socket) => khrKey(socket) === to.port);
        if (KHR_SIZES[port?.type]) return port.type;
    }
    return "float";
}

/**
 * The operations of the specification as a node list for `Interop.addPalette`.
 * @returns {{litegraph_palette: 1, format: string, types: object[]}}
 */
export function khrInteractivityPalette() {
    const zero = { bool: false, int: 0, float: 0, "*": 0, float2: [0, 0], float3: [0, 0, 0], float4: [0, 0, 0, 0] };
    khrOperation("");
    const types = [...khrOperationTable].map(([op, { in: inputs, config }]) => {
        const fields = {};
        for (const [name, type] of config) {
            const start = { "int[]": [0, 1], int: 0, bool: false, string: "", variable: "", variables: [], event: "" }[type];
            fields[name] = { value: KHR_STARTS[name] ?? start, ...(["variable", "variables", "event"].includes(type) || name === "pointer" ? { required: true } : {}),
                ...(type === "type" ? { choices: Object.keys(KHR_SIZES) } : {}), ...(name === "order" ? { choices: ["xyz", "xzy", "yxz", "yzx", "zxy", "zyx"] } : {}) };
        }
        if (["flow/sequence", "flow/multiGate"].includes(op)) fields.outputs = { value: ["0", "1"] };
        for (const port of inputs) if (port.kind === "value") fields[khrValueName(op, port.id)] = { value: KHR_STARTS[port.id] ?? zero[port.type] ?? null };
        const sockets = khrSockets(op, Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.value])), null, () => null);
        const category = op.slice(0, op.indexOf("/"));
        return { type: op, title: op, category, color: KHR_COLORS[category], inputs: sockets.in.length, outputs: sockets.out.length, fields };
    });
    return { litegraph_palette: 1, format: khrInteractivityFormat.id, source: "KHR_interactivity specification: operation names and sockets", types };
}

export const interopKhrInteractivityExtension = interopFormatExtension(khrInteractivityFormat);
