import { interopFormatExtension } from "./interop_core.js";

/**
 * Graphs of React Flow (xyflow) and of tools built on it: `{nodes, edges, viewport}`, alone or inside
 * a file of the tool.
 *
 * React Flow stores only boxes and wires. What a node is called, which ports it has and which settings
 * can be edited is up to the tool, so every tool is a **profile** (`reactFlowFormat(profile)`) and
 * becomes a format of its own. Here: React Flow itself, Langflow and Flowise.
 *
 * - Every node, edge and the file around them are kept as they were in `interop.raw`; editable
 *   settings are also in `node.properties`. Untouched parts are written back equal and in order.
 * - A file with more than nodes and edges (name, viewport, …) is kept in a group around its nodes.
 * - Nodes inside a parent have positions relative to it; here all positions are absolute.
 */

const RF_PATHS = ["", "data", "flow", "graph"]; // where a file keeps {nodes, edges}
const RF_SECRET = /(^token|api[-_]?key|password|passwd|secret|(access|auth|bearer|refresh)[-_]?token|private[-_]?key|credentials?)$/i;
const RF_COLUMNS = 5; // nodes without a position

const rfObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const rfList = (value) => (Array.isArray(value) ? value.filter(rfObject) : []);
const rfCopy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const rfSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rfText = (...values) => values.find((value) => typeof value === "string" && value.trim()) ?? "";
const rfKey = (id) => String(id);
const rfParent = (item) => item.parentId ?? item.parentNode;
const rfNumber = (...values) => values.find((value) => typeof value === "number" && Number.isFinite(value));
const rfWidth = (item, fallback) => rfNumber(item.style?.width, item.width, item.measured?.width) ?? fallback;
const rfHeight = (item, fallback) => rfNumber(item.style?.height, item.height, item.measured?.height) ?? fallback;
const rfRandom = (length) => Array.from({ length }, () => "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 56)]).join("");
/** the first line of a note, without Markdown or HTML marks */
const rfHeadline = (text) => String(text ?? "").replace(/<[^>]*>/g, " ").split("\n").map((line) => line.replace(/^[#>*\s-]+/, "").trim()).find(Boolean)?.slice(0, 48) ?? "";

/** where the nodes and edges are in a parsed file: `{path, graph}` or null */
function rfFind(json) {
    if (!rfObject(json)) return null;
    for (const path of RF_PATHS) {
        const graph = path ? json[path] : json;
        if (rfObject(graph) && Array.isArray(graph.nodes) && Array.isArray(graph.edges)) return { path, graph };
    }
    return null;
}

/** empties text fields whose name says they hold a credential, at any depth; adds their names to `found` */
function rfDropSecrets(value, found) {
    if (Array.isArray(value)) value.forEach((entry) => rfDropSecrets(entry, found));
    else if (rfObject(value)) {
        for (const [key, entry] of Object.entries(value)) {
            if (typeof entry === "string" && entry && RF_SECRET.test(key)) {
                value[key] = "";
                found.push(key);
            } else rfDropSecrets(entry, found);
        }
    }
}

/** replaces whole ids inside every text of a value */
function rfReplaceIds(value, ids) {
    if (typeof value === "string") {
        let text = value;
        for (const [from, to] of ids) {
            if (text.includes(from)) text = text.replace(new RegExp(`(?<![\\w-])${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`, "g"), () => to);
        }
        return text;
    }
    if (Array.isArray(value)) return value.map((entry) => rfReplaceIds(entry, ids));
    if (rfObject(value)) return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, rfReplaceIds(entry, ids)]));
    return value;
}

/** React Flow itself: what a profile can replace */
const reactFlowProfile = {
    id: "react-flow",
    title: "React Flow",
    certainty: 0.6, // a profile that knows its nodes is surer
    scale: [1, 1],
    newKey: (key) => `${key || "node"}-${rfRandom(5)}`,
    /** is this node one of the tool's? one is enough to recognise a file */
    knows: (item) => rfObject(item.position) || rfObject(item.data),
    type: (item) => rfText(item.type) || "default",
    _titleKey: (item) => ["label", "title", "name"].find((key) => typeof item.data?.[key] === "string") ?? "label",
    name(item) { return rfText(item.data?.[this._titleKey(item)]) || this.type(item); },
    rename(item, title) { item.data = { ...item.data, [this._titleKey(item)]: title }; },
    /** the ports a node states; `used` are the port keys its wires name */
    ports: (item) => rfList(item.handles).map((handle) => ({ key: handle.id ?? "", dir: handle.type === "target" ? "in" : "out" })),
    /** ports of a node that states none and has no wires: `{in, out, guessed}` */
    fallback(item) {
        const type = item.type ?? "default";
        return { in: type !== "input", out: type !== "output", guessed: !["input", "output", "default"].includes(type) };
    },
    sourcePort: (edge) => edge.sourceHandle ?? "",
    targetPort: (edge) => edge.targetHandle ?? "",
    settings(item) {
        if (!rfObject(item.data)) return {};
        const { [this._titleKey(item)]: _title, ...settings } = item.data;
        return settings;
    },
    apply(item, properties) {
        const title = this._titleKey(item);
        if (rfObject(item.data) || Object.keys(properties).length) item.data = { ...(rfObject(item.data) && title in item.data ? { [title]: item.data[title] } : {}), ...properties };
    },
    /** empties credentials; returns the names of the fields */
    dropSecrets(item) {
        const found = [];
        rfDropSecrets(item.data, found);
        return found;
    },
    /** a copied node: `ids` maps the ids of everything copied with it */
    copied() {},
    /** an old handle for a copied node */
    rehandle: (handle) => handle,
    /** a wire drawn here, or one whose ends got new ids */
    connect(edge, { source, target, from, to }) {
        if (from) edge.sourceHandle = from;
        if (to) edge.targetHandle = to;
        edge.id = `e${source.id}${from ? `:${from}` : ""}-${target.id}${to ? `:${to}` : ""}`;
    },
    /** the wires into a node changed; `sources` are the ids now, `before` the ids then */
    rewired() {},
};

// ---- Langflow ----

const lfParse = (handle) => {
    if (typeof handle !== "string" || !handle.startsWith("{")) return null;
    try { return JSON.parse(handle.replaceAll("œ", '"')); } catch { return null; }
};
/** Langflow's own writing: keys in order, no spaces, œ for quotes */
const lfSorted = (value) => (Array.isArray(value) ? value.map(lfSorted) : rfObject(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, lfSorted(value[key])])) : value);
const lfHandle = (value) => JSON.stringify(lfSorted(value)).replaceAll('"', "œ");
const lfFields = (item) => Object.entries(item.data?.node?.template ?? {}).filter(([, field]) => rfObject(field));
const lfTypes = (types) => Array.isArray(types) && types.length ? types.join(",") : 0;
/** what a loop's returning wire may carry: the item type and the types it names beside it */
const lfLoopTypes = (output) => [...new Set([output?.types?.[0], ...(output?.loop_types ?? [])].filter(Boolean))];
const lfNote = (item) => item.type === "noteNode";

const langflowProfile = {
    ...reactFlowProfile,
    id: "langflow",
    title: "Langflow",
    certainty: 0.95,
    scale: [0.75, 0.6],
    newKey: (key) => `${String(key || "Node").replace(/-[A-Za-z0-9]{5}$/, "")}-${rfRandom(5)}`,
    knows: (item) => rfObject(item.data?.node) && (rfObject(item.data.node.template) || typeof item.data.type === "string"),
    type: (item) => rfText(item.data?.type, item.type) || "default",
    name: (item) => (lfNote(item) ? rfHeadline(item.data?.node?.description) || "Note" : rfText(item.data?.node?.display_name, item.data?.display_name, item.data?.type, item.type) || "Node"),
    rename(item, title) {
        if (lfNote(item)) return false; // the title is the first line of its text
        item.data.node = { ...item.data.node, display_name: title };
        if (typeof item.data.display_name === "string") item.data.display_name = title;
        return true;
    },
    ports(item, used) {
        const node = item.data?.node ?? {};
        const ports = lfFields(item).filter(([key, field]) => used.in.has(key) || (field.input_types?.length && field.show !== false && !field.advanced))
            .map(([key, field]) => ({ key, dir: "in", name: rfText(field.display_name, field.name) || key, type: lfTypes(field.input_types), multi: field.list === true }));
        const outputs = rfList(node.outputs);
        for (const output of outputs) {
            if (output.allows_loop || used.in.has(`loop:${output.name}`)) ports.push({ key: `loop:${output.name}`, dir: "in", name: `${rfText(output.display_name) || output.name} (loop)`, type: lfTypes(lfLoopTypes(output)) });
            if (!output.hidden || used.out.has(output.name)) ports.push({ key: output.name, dir: "out", name: rfText(output.display_name) || output.name, type: lfTypes(output.types) });
        }
        if (!outputs.length && node.base_classes?.length) ports.push({ key: "", dir: "out", name: node.base_classes[0], type: lfTypes(node.base_classes) });
        return ports;
    },
    fallback: () => ({ in: false, out: false, guessed: false }),
    sourcePort(edge, item) {
        const handle = edge.data?.sourceHandle?.name ? edge.data.sourceHandle : lfParse(edge.sourceHandle);
        return handle?.name ?? rfList(item.data?.node?.outputs)[0]?.name ?? "";
    },
    targetPort(edge) {
        const handle = rfObject(edge.data?.targetHandle) ? edge.data.targetHandle : lfParse(edge.targetHandle);
        if (handle) return handle.fieldName ?? (handle.name ? `loop:${handle.name}` : "");
        return String(edge.targetHandle ?? "").split("|")[1] ?? edge.targetHandle ?? ""; // before 1.0: type|field|node
    },
    settings(item) {
        if (lfNote(item)) return { note: item.data?.node?.description ?? "" };
        return Object.fromEntries(lfFields(item).filter(([, field]) => field.value !== undefined && field.type !== "code" && field.show !== false).map(([key, field]) => [key, field.value]));
    },
    apply(item, properties, unknown) {
        for (const [key, value] of Object.entries(properties)) {
            const field = item.data?.node?.template?.[key];
            if (lfNote(item) && key === "note") item.data.node.description = value;
            else if (!rfObject(field)) unknown(key);
            else if (!rfSame(field.value, value)) field.value = value;
        }
    },
    dropSecrets(item) {
        const found = [];
        for (const [key, field] of lfFields(item)) {
            if (field.load_from_db) continue; // the name of a stored variable, not its value
            if ((field.password || RF_SECRET.test(key)) && field.value !== undefined && field.value !== null && field.value !== "") {
                field.value = "";
                found.push(key);
            } else if (typeof field.value === "object") rfDropSecrets(field.value, found);
        }
        return found;
    },
    copied(item, { from, to }) { if (item.data?.id === from) item.data.id = to; },
    rehandle(handle, { from, to }) {
        if (rfObject(handle)) return { ...handle, id: to };
        const parsed = lfParse(handle);
        return parsed ? lfHandle({ ...parsed, id: to }) : typeof handle === "string" ? handle.split("|").map((part) => (part === from ? to : part)).join("|") : handle;
    },
    connect(edge, { source, target, from, to, fresh }) {
        if (fresh) {
            const loop = to.startsWith("loop:") ? to.slice(5) : null;
            const output = (item, name) => rfList(item.data.node.outputs).find((entry) => entry.name === name);
            const field = target.data.node.template?.[to] ?? {};
            const out = output(source, from);
            const sourceHandle = out ? { dataType: source.data.type, id: source.id, name: from, output_types: out.selected ? [out.selected] : out.types ?? [] }
                : { baseClasses: source.data.node.base_classes ?? [], dataType: source.data.type, id: source.id };
            const targetHandle = loop ? { dataType: target.data.type, id: target.id, name: loop, output_types: lfLoopTypes(output(target, loop)) }
                : { fieldName: to, id: target.id, inputTypes: field.input_types ?? null, type: field.type ?? "str", ...(field.proxy ? { proxy: field.proxy } : {}) };
            Object.assign(edge, { sourceHandle: lfHandle(sourceHandle), targetHandle: lfHandle(targetHandle), data: { sourceHandle, targetHandle } });
            // of several outputs Langflow shows one; a name that is no output any more is left alone
            if (out && output(source, source.data.selected_output)) source.data.selected_output = from;
        }
        edge.id = `xy-edge__${source.id}${edge.sourceHandle ?? ""}-${target.id}${edge.targetHandle ?? ""}`;
    },
};

// ---- Flowise ----

const fwRef = (id) => `{{${id}.data.instance}}`;
const fwPort = (id, handle) => (handle === id ? "" : String(handle ?? "").startsWith(`${id}-`) ? handle.slice(id.length + 1) : String(handle ?? ""));
const fwHandle = (id, port) => (port ? `${id}-${port}` : id);
const fwTypes = (type) => (typeof type === "string" && type ? type.split("|").map((part) => part.trim()).join(",") : 0);
const fwInputs = (item) => [...rfList(item.data?.inputAnchors), ...rfList(item.data?.inputParams)];
const fwSequence = (item) => !item.data?.inputAnchors?.length && ["agentFlow", "iteration"].includes(item.type); // one input: the node itself

const flowiseProfile = {
    ...reactFlowProfile,
    id: "flowise",
    title: "Flowise",
    certainty: 0.95,
    scale: [0.75, 0.6],
    newKey: (key) => `${String(key || "node").replace(/_\d+$/, "")}_${1000 + Math.floor(Math.random() * 9000)}`,
    knows: (item) => Array.isArray(item.data?.inputAnchors) && Array.isArray(item.data?.outputAnchors),
    type: (item) => rfText(item.data?.name, item.type) || "default",
    name: (item) => (item.type === "stickyNote" ? rfHeadline(item.data?.inputs?.note) || "Note" : rfText(item.data?.label, item.data?.name) || "Node"),
    rename(item, title) {
        if (item.type === "stickyNote") return false;
        item.data.label = title;
        return true;
    },
    ports(item, used) {
        if (item.type === "stickyNote") return [];
        const key = (port) => fwPort(item.id, port.id);
        const ports = fwInputs(item).filter((port) => used.in.has(key(port)) || item.data.inputAnchors.includes(port))
            .map((port) => ({ key: key(port), dir: "in", name: rfText(port.label, port.name) || "in", type: item.data.inputAnchors.includes(port) ? fwTypes(port.type) : 0, multi: port.list === true }));
        if (fwSequence(item) && !item.data.hideInput) ports.push({ key: "", dir: "in", name: "in", type: "flow", multi: true });
        for (const anchor of item.data.hideOutput ? [] : rfList(item.data.outputAnchors)) {
            const options = rfList(anchor.options);
            const chosen = item.data.outputs?.[anchor.name] ?? anchor.default;
            for (const port of options.length ? options.filter((option) => option.name === chosen || used.out.has(key(option))) : [anchor]) {
                ports.push({ key: key(port), dir: "out", name: String(port.label ?? port.name ?? "out"), type: fwSequence(item) ? "flow" : fwTypes(port.type) });
            }
        }
        return ports;
    },
    fallback: () => ({ in: false, out: false, guessed: false }),
    sourcePort: (edge) => fwPort(edge.source, edge.sourceHandle),
    targetPort: (edge) => fwPort(edge.target, edge.targetHandle),
    settings(item) {
        const wired = new Set(rfList(item.data?.inputAnchors).map((anchor) => anchor.name));
        return Object.fromEntries(Object.entries(item.data?.inputs ?? {}).filter(([key]) => !wired.has(key)));
    },
    apply(item, properties) {
        for (const [key, value] of Object.entries(properties)) {
            if (!rfSame(item.data.inputs?.[key], value)) item.data.inputs = { ...item.data.inputs, [key]: value };
        }
    },
    dropSecrets(item) {
        const found = [];
        const { inputs } = item.data;
        for (const param of rfList(item.data.inputParams)) {
            if (["password", "credential"].includes(param.type) && inputs?.[param.name]) {
                inputs[param.name] = "";
                found.push(param.name);
            }
        }
        if (item.data.credential) {
            item.data.credential = "";
            found.push("credential");
        }
        if (inputs?.FLOWISE_CREDENTIAL_ID) {
            inputs.FLOWISE_CREDENTIAL_ID = "";
            found.push("FLOWISE_CREDENTIAL_ID");
        }
        rfDropSecrets(inputs, found);
        return found;
    },
    copied(item, { ids }) { item.data = rfReplaceIds(item.data, ids); },
    rehandle: (handle, { from, to }) => (typeof handle === "string" ? fwHandle(to, fwPort(from, handle)) : handle),
    connect(edge, { source, target, from, to, fresh }) {
        if (fresh) {
            Object.assign(edge, { sourceHandle: fwHandle(source.id, from), targetHandle: fwHandle(target.id, to), type: fwSequence(target) ? "agentFlow" : "buttonedge" });
            if (fwSequence(target)) edge.data = { sourceColor: source.data.color, targetColor: target.data.color, isHumanInput: false };
        }
        edge.id = `${source.id}-${edge.sourceHandle}-${target.id}-${edge.targetHandle}`;
    },
    /** the value of a wired input names the nodes it comes from */
    rewired(item, port, { sources, before }) {
        const input = fwInputs(item).find((entry) => fwPort(item.id, entry.id) === port);
        if (!input) return;
        const removed = before.filter((id) => !sources.includes(id)).map(fwRef);
        let value = item.data.inputs?.[input.name];
        const list = Array.isArray(value) || (input.list && !value);
        value = list ? (value || []).filter((entry) => !removed.includes(entry)) : removed.reduce((text, ref) => text.replaceAll(ref, ""), String(value ?? ""));
        for (const ref of sources.map(fwRef)) {
            if (list && !value.includes(ref)) value.push(ref);
            else if (!list && !value.includes(ref)) value += ref;
        }
        item.data.inputs = { ...item.data.inputs, [input.name]: list && !value.length ? "" : value };
    },
};

// ---- the shared reader and writer ----

/**
 * A format for one tool built on React Flow.
 * @param {object} [profile] - what differs from React Flow itself (see `reactFlowProfile`): `id`, `title`,
 *   `knows(node)` and any of `ports`, `name`, `settings`, … Without one: React Flow itself.
 */
export function reactFlowFormat(profile = {}) {
    const tool = { ...reactFlowProfile, ...profile };
    return {
        id: tool.id,
        title: tool.title,
        support: { import: 2, export: 2 },
        scale: tool.scale,
        newKey: (key) => tool.newKey(key),

        detect(_text, json) {
            const items = rfFind(json)?.graph.nodes;
            if (!items?.length || !items.every((item) => rfObject(item) && item.id !== undefined)) return 0;
            if (!rfFind(json).graph.edges.every((edge) => rfObject(edge) && edge.source !== undefined && edge.target !== undefined)) return 0;
            return items.some((item) => tool.knows(item)) ? tool.certainty : 0;
        },

        parse(_text, json, { issue, keepSecrets }) {
            if (json === undefined) throw new Error("the text is not valid JSON");
            const found = rfFind(json);
            if (!found) throw new Error("there are no nodes and edges in the text");
            const { path } = found;
            const { nodes, edges } = rfCopy(found.graph);
            if (!nodes.every((item) => rfObject(item) && item.id !== undefined)) throw new Error("every node needs an id");
            const items = new Map(nodes.map((item) => [rfKey(item.id), item]));
            const secrets = [];
            if (!keepSecrets) {
                for (const item of nodes) {
                    const removed = tool.dropSecrets(item) ?? [];
                    if (removed.length) secrets.push(`${tool.name(item)} (${[...new Set(removed)].join(", ")})`);
                }
            }
            const foreign = { nodes: [], edges: [], groups: [] };

            // wires, with the original at the node they end at; those not shown stay with a node too
            const used = new Map([...items.keys()].map((key) => [key, { in: new Set(), out: new Set() }]));
            const wires = new Map([...items.keys()].map((key) => [key, { edges: [], kept: [] }]));
            let outside = 0, lost = 0;
            edges.forEach((edge, seq) => {
                if (!rfObject(edge)) return void lost++;
                const [source, target] = [rfKey(edge.source), rfKey(edge.target)];
                if (!items.has(source) || !items.has(target)) {
                    const at = wires.get(target) ?? wires.get(source);
                    if (at) at.kept.push({ seq, edge });
                    if (at) outside++;
                    else lost++;
                    return;
                }
                const from = String(tool.sourcePort(edge, items.get(source)));
                const to = String(tool.targetPort(edge, items.get(target)));
                used.get(source).out.add(from);
                used.get(target).in.add(to);
                wires.get(target)[source === target ? "kept" : "edges"].push(source === target ? { seq, edge } : { seq, edge, source, from, to });
                foreign.edges.push({ from: { node: source, port: from }, to: { node: target, port: to } });
            });

            // positions: relative to the parent in the file, absolute here
            const parents = new Set();
            const absolute = new Map();
            const place = (key, trail = new Set()) => {
                if (absolute.has(key)) return absolute.get(key);
                const item = items.get(key);
                const own = rfObject(item.position) ? [rfNumber(item.position.x) ?? 0, rfNumber(item.position.y) ?? 0] : null;
                const parent = rfParent(item) === undefined || rfParent(item) === null ? null : rfKey(rfParent(item));
                trail.add(key);
                let at = own;
                if (own && items.has(parent) && !trail.has(parent)) {
                    parents.add(parent);
                    const base = place(parent, trail);
                    if (base) at = [own[0] + base[0], own[1] + base[1]];
                }
                absolute.set(key, at);
                return at;
            };
            for (const key of items.keys()) place(key);
            const placed = [...absolute.values()].filter(Boolean);
            const below = placed.length ? Math.max(...placed.map((at) => at[1])) + 400 : 0;
            const left = placed.length ? Math.min(...placed.map((at) => at[0])) : 0;

            let guessed = 0, unplaced = 0;
            const extent = [Infinity, Infinity, -Infinity, -Infinity];
            nodes.forEach((item, seq) => {
                const key = rfKey(item.id);
                let pos = absolute.get(key);
                const raw = { seq, path, item };
                if (!pos) {
                    pos = [left + (unplaced % RF_COLUMNS) * 400, below + Math.floor(unplaced / RF_COLUMNS) * 300];
                    raw.unplaced = true;
                    unplaced++;
                } else if (rfParent(item) !== undefined && items.has(rfKey(rfParent(item)))) raw.parent = rfKey(rfParent(item));
                const size = [rfWidth(item, 300), rfHeight(item, 200)];
                extent[0] = Math.min(extent[0], pos[0]);
                extent[1] = Math.min(extent[1], pos[1]);
                extent[2] = Math.max(extent[2], pos[0] + size[0]);
                extent[3] = Math.max(extent[3], pos[1] + size[1]);
                const wired = used.get(key);
                const { kept, edges: incoming } = wires.get(key);
                if (kept.length) raw.kept = kept;
                if (item.type === "group" && !wired.in.size && !wired.out.size && !incoming.length) {
                    foreign.groups.push({ key, title: rfText(item.data?.label) || "Group", bounding: [pos[0], pos[1], ...size], raw });
                    return;
                }
                if (incoming.length) raw.edges = incoming;
                const ports = tool.ports(item, wired).map((port) => ({ name: port.name ?? (port.key || port.dir), type: port.type ?? 0, ...port }));
                for (const dir of ["in", "out"]) {
                    const known = new Set(ports.filter((port) => port.dir === dir).map((port) => port.key));
                    for (const name of wired[dir]) if (!known.has(name)) ports.push({ key: name, dir, name: name || dir, type: 0 });
                }
                const missing = tool.fallback(item);
                for (const dir of ["in", "out"]) {
                    if (!missing[dir] || ports.some((port) => port.dir === dir)) continue;
                    ports.push({ key: "", dir, name: dir, type: 0 });
                    if (missing.guessed) raw.guessed = true;
                }
                for (const port of ports) if (port.dir === "in" && port.multi === undefined) port.multi = tool.id === reactFlowProfile.id;
                if (raw.guessed) {
                    delete raw.guessed;
                    guessed++;
                }
                foreign.nodes.push({ key, type: tool.type(item), title: tool.name(item), pos, ports, properties: rfCopy(tool.settings(item)), raw,
                    ...(parents.has(key) ? { size: size.map((value, axis) => value * tool.scale[axis]) } : {}) });
            });

            const inner = path ? json[path] : json;
            const rest = Object.keys(json).some((key) => key !== path && !(path === "" && ["nodes", "edges"].includes(key))) || Object.keys(inner).some((key) => !["nodes", "edges"].includes(key));
            if (rest && nodes.length) {
                const doc = rfCopy({ ...json, ...(path ? { [path]: { ...inner, nodes: null, edges: null } } : { nodes: null, edges: null }) });
                foreign.groups.unshift({ key: `flow:${rfText(json.id, json.name)}`, title: rfText(json.name) || `${tool.title} flow`, color: "#888", raw: { flow: true, path, doc },
                    bounding: [extent[0] - 40, extent[1] - 90, extent[2] - extent[0] + 80, extent[3] - extent[1] + 130] });
            }

            if (outside) issue("info", "outside-wires", `${outside} wire(s) go to nodes that are not in the text; they are kept for writing back`);
            if (lost) issue("warn", "lost-wires", `${lost} wire(s) have no node in the text and are left out`);
            if (guessed) issue("info", "guessed-ports", `${guessed} node(s) do not say which ports they have: shown with one input or output where no wire tells`);
            if (unplaced) issue("info", "unplaced-nodes", `${unplaced} node(s) have no position and are shown in rows`);
            if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed from ${secrets.join(", ")} (LiteGraph.Interop.KeepSecrets)`);
            return foreign;
        },

        write(foreign, { issue }) {
            const flows = foreign.groups.filter((group) => group.raw?.flow);
            const members = [...foreign.nodes, ...foreign.groups.filter((group) => group.raw?.item)
                .map((group) => ({ ...group, pos: group.bounding.slice(0, 2), grouped: true }))];
            const byKey = new Map(members.map((member) => [member.key, member]));
            // the original and its copies, in order: copies made together belong together
            const instances = new Map();
            for (const member of members) instances.set(member.sourceKey, [...(instances.get(member.sourceKey) ?? []), member]);
            const partner = (member, key) => {
                const own = instances.get(member.sourceKey).indexOf(member);
                const list = instances.get(key);
                return list?.[Math.min(own, list.length - 1)] ?? null;
            };
            const isCopy = (member) => member.key !== member.sourceKey;
            /** originals keep their order; copies follow them */
            const order = (member, seq) => seq + (isCopy(member) ? 1e9 : 0);
            const shift = (member) => [0, 1].map((axis) => member.pos[axis] - (member.original?.[axis] ?? member.pos[axis]));

            const written = new Map(); // key -> the node to write
            for (const member of members) {
                const { raw } = member;
                const item = rfCopy(raw.item);
                if (isCopy(member)) {
                    const ids = [...instances.keys()].map((key) => [key, partner(member, key).key]).filter(([from, to]) => from !== to);
                    item.id = member.key;
                    tool.copied(item, { from: member.sourceKey, to: member.key, ids });
                }
                if (!member.grouped) tool.apply(item, member.properties, (key) => issue("warn", "unknown-setting", `${member.title} has no setting ${key} in ${tool.title}: left out`, member.key));
                if (member.retitled && (member.grouped ? reactFlowProfile.rename(item, member.title) : tool.rename(item, member.title)) === false) {
                    issue("info", "title-left-out", `The title ${member.title} is not written: this node has none in ${tool.title}`, member.key);
                }
                if (member.disabled) issue("warn", "mode-left-out", `${member.title} is off here; ${tool.title} has no such state in its files`, member.key);

                let [dx, dy] = shift(member);
                const parent = raw.parent === undefined ? null : partner(member, raw.parent);
                if (raw.parent !== undefined && !parent) {
                    for (const key of ["parentId", "parentNode", "extent", "expandParent"]) delete item[key];
                    item.position = { x: member.pos[0], y: member.pos[1] };
                    issue("info", "parent-left-out", `The node around ${member.title} is not exported: it is written on its own`, member.key);
                } else {
                    if (parent) {
                        const base = shift(parent);
                        [dx, dy] = [dx - base[0], dy - base[1]];
                        for (const key of ["parentId", "parentNode"]) if (item[key] !== undefined) item[key] = parent.key === raw.parent ? item[key] : parent.key;
                    }
                    if (raw.unplaced ? Math.abs(dx) >= 1 || Math.abs(dy) >= 1 : false) item.position = { x: member.pos[0], y: member.pos[1] };
                    else if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) item.position = { ...item.position, x: Math.round(item.position.x + dx), y: Math.round(item.position.y + dy) };
                }
                if (rfObject(item.positionAbsolute) && shift(member).some((value) => Math.abs(value) >= 1)) item.positionAbsolute = { x: member.pos[0], y: member.pos[1] };
                if (member.grouped) {
                    ["width", "height"].forEach((side, i) => {
                        const value = member.bounding[i + 2];
                        if (value === member.original?.[i + 2]) return;
                        for (const holder of [item.style, item.measured, item]) if (typeof holder?.[side] === "number") holder[side] = value;
                        if (![item.style, item.measured, item].some((holder) => typeof holder?.[side] === "number")) item.style = { ...item.style, [side]: value };
                    });
                }
                written.set(member.key, item);
            }

            const edges = [];
            const ids = new Set();
            const add = (seq, edge) => {
                if (edge.id !== undefined) {
                    const base = edge.id;
                    for (let n = 2; ids.has(edge.id); n++) edge.id = `${base}-${n}`;
                    ids.add(edge.id);
                }
                edges.push({ seq, edge });
            };
            /** an original wire between nodes that may have new ids */
            const moved = (edge, source, target) => {
                const out = rfCopy(edge);
                const ends = { source: [out.source, source], target: [out.target, target] };
                if (Object.values(ends).every(([from, to]) => rfKey(from) === to)) return out;
                for (const [end, [from, to]] of Object.entries(ends)) {
                    if (rfKey(from) === to) continue;
                    out[end] = to;
                    const rename = { from: rfKey(from), to };
                    if (out[`${end}Handle`] !== undefined && out[`${end}Handle`] !== null) out[`${end}Handle`] = tool.rehandle(out[`${end}Handle`], rename);
                    if (rfObject(out.data?.[`${end}Handle`])) out.data[`${end}Handle`] = tool.rehandle(out.data[`${end}Handle`], rename);
                }
                const node = (key) => written.get(key) ?? { id: key, data: {} };
                tool.connect(out, { source: node(source), target: node(target), from: out.sourceHandle, to: out.targetHandle, fresh: false });
                return out;
            };
            for (const member of members) {
                const pool = [...(member.raw.edges ?? [])];
                const now = foreign.edges.filter((edge) => edge.to.node === member.key);
                for (const { from, to } of now) {
                    const source = byKey.get(from.node);
                    const at = pool.findIndex((entry) => entry.source === source.sourceKey && entry.from === from.port && entry.to === to.port);
                    if (at !== -1) {
                        const [entry] = pool.splice(at, 1);
                        add(order(member, entry.seq), moved(entry.edge, source.key, member.key));
                        continue;
                    }
                    const edge = { id: "", source: source.key, target: member.key };
                    tool.connect(edge, { source: written.get(source.key), target: written.get(member.key), from: from.port, to: to.port, fresh: true });
                    add(Infinity, edge);
                }
                for (const { seq, edge } of member.raw.kept ?? []) {
                    const end = (key) => (rfKey(key) === member.sourceKey ? member.key : rfKey(key));
                    add(order(member, seq), moved(edge, end(edge.source), end(edge.target)));
                }
                for (const port of new Set([...(member.raw.edges ?? []).map((entry) => entry.to), ...now.map((edge) => edge.to.port)])) {
                    const before = (member.raw.edges ?? []).filter((entry) => entry.to === port).map((entry) => (isCopy(member) ? partner(member, entry.source)?.key ?? entry.source : entry.source));
                    const sources = now.filter((edge) => edge.to.port === port).map((edge) => edge.from.node);
                    if ([...before].sort().join("\n") !== [...sources].sort().join("\n")) tool.rewired(written.get(member.key), port, { sources, before });
                }
            }
            const inOrder = (list) => list.sort((a, b) => (a.seq === b.seq ? 0 : a.seq - b.seq));
            const graph = {
                nodes: inOrder(members.map((member) => ({ seq: order(member, member.raw.seq), item: written.get(member.key) }))).map(({ item }) => item),
                edges: inOrder(edges).map(({ edge }) => edge),
            };
            const [flow] = flows;
            if (!flow) {
                const path = members[0].raw.path;
                return JSON.stringify(path ? { [path]: graph } : graph, null, 2);
            }
            if (flows.length > 1) issue("warn", "several-flows", `${flows.length} flows are written as one, with the name and settings of ${flow.title}`);
            const doc = rfCopy(flow.raw.doc);
            Object.assign(flow.raw.path ? doc[flow.raw.path] : doc, graph);
            if (flow.retitled) doc.name = flow.title;
            return JSON.stringify(doc, null, 2);
        },
    };
}

export const interopReactFlowExtension = interopFormatExtension(reactFlowFormat());
export const interopLangflowExtension = interopFormatExtension(reactFlowFormat(langflowProfile));
export const interopFlowiseExtension = interopFormatExtension(reactFlowFormat(flowiseProfile));
