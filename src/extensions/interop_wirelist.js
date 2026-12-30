import { Interop, interopFormatExtension } from "./interop_core.js";

/**
 * Graphs stored as a list of nodes and a list of wires: BaklavaJS (versions 1 and 2) and JSON Canvas,
 * the format of Obsidian's canvas files. One reader and writer; a small dialect says where each keeps
 * its titles, ports and settings.
 *
 * - Every node and wire is kept as it was in `interop.raw`. Untouched ones are written back equal and
 *   in order. The rest of a file is kept in a group around its nodes.
 * - A wire that cannot be shown (to a group, to itself, to a node that is not in the text) stays with
 *   a node it touches and is written back with it.
 */

const WL_COLUMNS = 5; // nodes without a position
const WL_NODE = [200, 120]; // a guess at a node's size, for the group around it
const WL_COLORS = { 1: "#a33", 2: "#a62", 3: "#a92", 4: "#383", 5: "#288", 6: "#749" }; // JSON Canvas: red to purple

const wlObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const wlCopy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const wlEmpty = (value) => value === undefined || value === null;
const wlUuid = () => globalThis.crypto?.randomUUID?.() ?? "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

// ---- BaklavaJS ----

/** version 2 has maps of inputs and outputs; version 1 one list of interfaces and one of options */
const bkOld = (item) => Array.isArray(item.interfaces);
const bkPairs = (list) => (Array.isArray(list) ? list.filter((pair) => Array.isArray(pair) && typeof pair[0] === "string") : []);
/** every interface of a node: `[port, interface, "in" | "out" | null]`; version 1 does not say which way it goes */
const bkInterfaces = (item) => (bkOld(item) ? bkPairs(item.interfaces).map(([name, entry]) => [name, entry, null])
    : ["inputs", "outputs"].flatMap((side) => Object.entries(wlObject(item[side]) ? item[side] : {}).map(([name, entry]) => [name, entry, side === "inputs" ? "in" : "out"])))
    .filter(([, entry]) => wlObject(entry));

const baklavaDialect = {
    id: "baklava",
    title: "BaklavaJS",
    wires: "connections",
    indent: 2,
    certainty: 0.95,
    newKey: wlUuid,
    isNode: (item) => wlObject(item) && typeof item.type === "string" && !wlEmpty(item.id) && (bkOld(item) || (wlObject(item.inputs) && wlObject(item.outputs))),
    isWire: (wire) => wlObject(wire) && !wlEmpty(wire.from) && !wlEmpty(wire.to),
    /** wires name interfaces, not nodes */
    index(nodes, wires, doc) {
        const [starts, stops] = [new Set(wires.map((wire) => wire.from)), new Set(wires.map((wire) => wire.to))];
        const interfaces = new Map();
        const guessed = new Set();
        for (const item of nodes) {
            for (const [port, entry, dir] of bkInterfaces(item)) {
                const side = dir ?? (starts.has(entry.id) ? "out" : stops.has(entry.id) ? "in" : null);
                if (side === null) guessed.add(String(item.id));
                interfaces.set(entry.id, { node: String(item.id), port, dir: side ?? "in" });
            }
        }
        // the ports of a subgraph node are named by ids; its definition knows their names
        const names = new Map();
        const collect = (graph) => ["inputs", "outputs"].forEach((side) => {
            if (Array.isArray(graph?.[side])) for (const entry of graph[side]) if (wlObject(entry) && typeof entry.name === "string") names.set(entry.id, entry.name);
        });
        for (const template of Array.isArray(doc.graphTemplates) ? doc.graphTemplates : []) collect(template);
        for (const item of nodes) collect(item.graphState);
        return { interfaces, names, guessed };
    },
    ends(wire, { interfaces }) {
        const [from, to] = [interfaces.get(wire.from), interfaces.get(wire.to)];
        return { source: from?.node, from: from?.port, target: to?.node, to: to?.port, odd: from?.dir === "in" || to?.dir === "out" };
    },
    ports: (item, { interfaces, names }) => bkInterfaces(item).map(([port, entry]) => ({ key: port, dir: interfaces.get(entry.id).dir, name: names.get(port) ?? port, type: 0 })),
    notes({ guessed }, doc, issue) {
        if (guessed.size) issue("info", "guessed-ports", `${guessed.size} node(s) have ports without a wire, and BaklavaJS 1 does not say if those are inputs or outputs: shown as inputs`);
        if (doc.graphTemplates?.length) issue("info", "subgraphs-kept", `${doc.graphTemplates.length} subgraph definition(s) are kept in the file but not shown`);
    },
    type: (item) => item.type,
    name: (item) => String((bkOld(item) ? item.name : item.title) || item.type),
    rename(item, title) { item[bkOld(item) ? "name" : "title"] = title; },
    /** where a node keeps its settings: `[name, holder, key]` */
    _fields(item) {
        const fields = new Map();
        for (const [name, entry, dir] of bkInterfaces(item)) if (dir !== "out" && !wlEmpty(entry.value)) fields.set(name, [entry, "value"]);
        if (bkOld(item)) for (const pair of bkPairs(item.options)) fields.set(pair[0], [pair, 1]); // an option hides an interface of the same name
        return fields;
    },
    settings: (item) => Object.fromEntries([...baklavaDialect._fields(item)].filter(([, [holder, key]]) => holder[key] !== undefined).map(([name, [holder, key]]) => [name, holder[key]])),
    apply(item, properties, unknown) {
        const fields = baklavaDialect._fields(item);
        for (const [name, entry, dir] of bkInterfaces(item)) if (dir !== "out" && !fields.has(name)) fields.set(name, [entry, "value"]); // empty until now
        for (const [name, value] of Object.entries(properties)) {
            const field = fields.get(name);
            if (field) field[0][field[1]] = value;
            else unknown(name);
        }
    },
    dropSecrets(item) {
        const found = [];
        for (const [name, [holder, key]] of baklavaDialect._fields(item)) {
            if (typeof holder[key] === "string" && holder[key] && Interop._isSecret(name)) {
                holder[key] = "";
                found.push(name);
            } else Interop._dropSecrets(holder[key], found);
        }
        return found;
    },
    pos: (item) => [item.position?.x, item.position?.y],
    place(item, axis, value) { item.position = { x: 0, y: 0, ...item.position, [axis ? "y" : "x"]: value }; },
    /** what the editor needs around nodes that are exported without their file */
    blank: (item) => (bkOld(item) ? { path: null, doc: { panning: { x: 0, y: 0 }, scaling: 1, nodes: [], connections: [] } }
        : { path: "graph", doc: { graph: { id: wlUuid(), nodes: [], connections: [], inputs: [], outputs: [] }, graphTemplates: [] } }),
    copied(item) { for (const [, entry] of bkInterfaces(item)) entry.id = wlUuid(); },
    wire({ source, from, target, to }, old) {
        const id = (item, port, dir) => bkInterfaces(item).find(([name, , side]) => name === port && (side === null || side === dir))?.[1].id;
        return { ...old, id: wlUuid(), from: id(source, from, "out"), to: id(target, to, "in") };
    },
};

// ---- JSON Canvas ----

const JC_TYPES = { text: ["text"], file: ["file", "subpath"], link: ["url"], group: [] };
const jcNumber = (value) => typeof value === "number" && Number.isFinite(value);
const jcId = () => Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
const jcColor = (color) => (Object.hasOwn(WL_COLORS, color) ? WL_COLORS[color] : /^#[0-9a-f]{3,8}$/i.test(color) ? color : undefined);

const jsonCanvasDialect = {
    id: "json-canvas",
    title: "JSON Canvas",
    wires: "edges",
    indent: "\t", // as Obsidian writes it
    certainty: 0.95,
    newKey: jcId,
    isNode: (item) => wlObject(item) && typeof item.id === "string" && Object.hasOwn(JC_TYPES, item.type) && ["x", "y", "width", "height"].every((key) => jcNumber(item[key])),
    isWire: (wire) => wlObject(wire) && "fromNode" in wire && "toNode" in wire,
    index: (nodes) => new Set(nodes.map((item) => item.id)),
    ends: (wire, ids) => ({ source: ids.has(wire.fromNode) ? wire.fromNode : undefined, from: "out", target: ids.has(wire.toNode) ? wire.toNode : undefined, to: "in" }),
    ports: () => [{ key: "in", dir: "in", name: "", type: 0, multi: true }, { key: "out", dir: "out", name: "", type: 0 }],
    isGroup: (item) => item.type === "group",
    type: (item) => item.type,
    name(item) {
        if (item.type === "file") return String(item.file).split("/").at(-1) + (item.subpath ?? "");
        if (item.type === "group") return String(item.label ?? "");
        return (item.type === "link" ? String(item.url).slice(0, 60) : Interop._headline(item.text)) || item.type;
    },
    rename(item, title) {
        if (item.type === "group") item.label = title;
        else if (item.type !== "text") return false;
        else {
            const text = Interop._retitle(item.text, title);
            if (text === null) return false;
            item.text = text;
        }
        return true;
    },
    settings: (item) => Object.fromEntries([...JC_TYPES[item.type], "color"].filter((key) => item[key] !== undefined).map((key) => [key, item[key]])),
    apply(item, properties, unknown) {
        for (const key of [...JC_TYPES[item.type], "color"]) if (!(key in properties)) delete item[key];
        for (const [key, value] of Object.entries(properties)) {
            if (key === "color" || JC_TYPES[item.type].includes(key)) item[key] = value;
            else unknown(key);
        }
    },
    dropSecrets: () => [], // cards are free text: there are no fields to go by
    look: (item) => ({ size: [item.width, item.height], ...(jcColor(item.color) ? { color: jcColor(item.color) } : {}), ...(item.type === "text" ? { body: "text" } : {}) }),
    pos: (item) => [item.x, item.y],
    place(item, axis, value) { item[axis ? "y" : "x"] = value; },
    resize(item, size) { [item.width, item.height] = size; },
    copied() {},
    wire: ({ source, target }, old) => ({ id: jcId(), ...(old ? { ...old, id: jcId() } : {}), fromNode: source.id, fromSide: old?.fromSide ?? "right", toNode: target.id, toSide: old?.toSide ?? "left" }),
};

// ---- the shared reader and writer ----

function wireListFormat(dialect) {
    const isGraph = (value) => wlObject(value) && Array.isArray(value.nodes) && value.nodes.length > 0 && value.nodes.every(dialect.isNode)
        && (value[dialect.wires] === undefined || (Array.isArray(value[dialect.wires]) && value[dialect.wires].every(dialect.isWire)));

    return {
        id: dialect.id,
        title: dialect.title,
        support: { import: 2, export: 2 },
        newKey: () => dialect.newKey(),
        detect: (_text, json) => (Interop._find(json, isGraph) ? dialect.certainty : 0),

        parse(_text, json, { issue, keepSecrets }) {
            if (json === undefined) throw new Error("the text is not valid JSON");
            const doc = wlCopy(json);
            const found = Interop._find(doc, isGraph);
            if (!found) throw new Error("there are no nodes in the text");
            const { path, graph, more } = found;
            const { nodes, [dialect.wires]: wires = [] } = graph;
            const index = dialect.index(nodes, wires, doc);
            const foreign = { nodes: [], edges: [], groups: [] };
            const secrets = [];

            const items = new Map(nodes.map((item) => [String(item.id), item]));
            const isGroup = (key) => !!dialect.isGroup?.(items.get(key));
            const held = new Map([...items.keys()].map((key) => [key, { wires: [], kept: [] }]));
            const loose = [];
            let outside = 0, hidden = 0;
            wires.forEach((wire, seq) => {
                const { source, from, target, to, odd } = dialect.ends(wire, index);
                if (source === undefined && target === undefined) return void loose.push({ seq, wire });
                const missing = source === undefined || target === undefined;
                if (missing || odd || source === target || isGroup(source) || isGroup(target)) {
                    held.get(target ?? source).kept.push({ seq, wire, source, from, target, to });
                    if (missing) outside++;
                    else hidden++;
                    return;
                }
                held.get(target).wires.push({ seq, wire, source, from, to });
                foreign.edges.push({ from: { node: source, port: from }, to: { node: target, port: to } });
            });
            outside += loose.length;

            const placed = nodes.map((item) => dialect.pos(item)).filter((pos) => pos.every(Number.isFinite));
            const low = placed.length ? placed.reduce((most, pos) => Math.max(most, pos[1]), -Infinity) + 200 : 0;
            const box = [Infinity, Infinity, -Infinity, -Infinity];
            let unplaced = 0;
            nodes.forEach((item, seq) => {
                const key = String(item.id);
                if (!keepSecrets) {
                    const names = dialect.dropSecrets(item);
                    if (names.length) secrets.push(`${dialect.name(item)} (${names.join(", ")})`);
                }
                let pos = dialect.pos(item);
                if (!pos.every(Number.isFinite)) {
                    pos = [(unplaced % WL_COLUMNS) * (WL_NODE[0] + 40), low + Math.floor(unplaced / WL_COLUMNS) * (WL_NODE[1] + 60)];
                    unplaced++;
                }
                const look = dialect.look?.(item) ?? {};
                const size = look.size ?? WL_NODE;
                [box[0], box[1], box[2], box[3]] = [Math.min(box[0], pos[0]), Math.min(box[1], pos[1]), Math.max(box[2], pos[0] + size[0]), Math.max(box[3], pos[1] + size[1])];
                const { wires: incoming, kept } = held.get(key);
                const raw = { seq, item, ...(incoming.length ? { wires: incoming } : {}), ...(kept.length ? { kept } : {}) };
                if (isGroup(key)) foreign.groups.push({ key, title: dialect.name(item), bounding: [...pos, ...size], ...(look.color ? { color: look.color } : {}), raw });
                else foreign.nodes.push({ key, type: dialect.type(item), title: dialect.name(item), pos, ...look, ports: dialect.ports(item, index), properties: wlCopy(dialect.settings(item)), raw });
            });

            const rest = path !== null || loose.length || dialect.blank || Object.keys(graph).some((key) => key !== "nodes" && key !== dialect.wires);
            if (rest) {
                graph.nodes = null;
                if (graph[dialect.wires]) graph[dialect.wires] = null;
                if (!keepSecrets) secrets.push(...Interop._dropSecrets(doc));
                foreign.groups.unshift({ key: "file", title: (typeof doc.name === "string" && doc.name) || `${dialect.title} file`, color: "#888",
                    bounding: [box[0] - 40, box[1] - 90, box[2] - box[0] + 80, box[3] - box[1] + 130], raw: { path, doc, ...(loose.length ? { loose } : {}) } });
            } else if (graph[dialect.wires] === undefined && foreign.nodes.length) foreign.nodes[0].raw.noWires = true;
            if (more) issue("warn", "more-graphs", `The text has ${more} more ${dialect.title} graph(s): only ${path} is shown, the others are kept`);
            if (outside) issue("info", "outside-wires", `${outside} wire(s) go to nodes that are not in the text; they are kept for writing back`);
            if (hidden) issue("info", "hidden-wires", `${hidden} wire(s) cannot be shown here (to a group, or from a node to itself); they are kept for writing back`);
            if (unplaced) issue("info", "no-position", `${unplaced} node(s) have no position and are shown below the others`);
            dialect.notes?.(index, doc, issue);
            if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed from ${secrets.join(", ")} (LiteGraph.Interop.KeepSecrets)`);
            return foreign;
        },

        write(foreign, { issue }) {
            const files = foreign.groups.filter((group) => group.raw?.doc);
            const members = [...foreign.nodes, ...foreign.groups.filter((group) => group.raw?.item).map((group) => ({ ...group, pos: group.bounding.slice(0, 2), group: true,
                ...([2, 3].some((i) => group.bounding[i] !== group.original?.[i]) ? { resized: group.bounding.slice(2) } : {}) }))];
            const byKey = new Map(members.map((member) => [member.key, member]));
            const isCopy = (member) => member.key !== member.sourceKey;
            const order = (member, seq) => seq + (isCopy(member) ? 1e9 : 0);
            // the original and its copies, in order: copies made together belong together
            const instances = new Map();
            for (const member of members) instances.set(member.sourceKey, [...(instances.get(member.sourceKey) ?? []), member]);
            const partner = (member, key) => {
                const list = instances.get(key);
                return list?.[Math.min(instances.get(member.sourceKey).indexOf(member), list.length - 1)];
            };

            const items = new Map();
            for (const member of members) {
                const item = wlCopy(member.raw.item);
                if (isCopy(member)) {
                    item.id = member.key;
                    dialect.copied(item);
                }
                if (!member.group) dialect.apply(item, member.properties, (key) => issue("warn", "unknown-setting", `${member.title} has no setting ${key} in ${dialect.title}: left out`, member.key));
                if (member.retitled && dialect.rename(item, member.title) === false) issue("info", "title-left-out", `The title ${member.title} is not written: this node has none in ${dialect.title}`, member.key);
                if (member.disabled) issue("warn", "mode-left-out", `${member.title} is off here; ${dialect.title} has no such state in its files`, member.key);
                [0, 1].forEach((axis) => { if (member.pos[axis] !== member.original?.[axis]) dialect.place(item, axis, member.pos[axis]); });
                if (member.resized) dialect.resize?.(item, member.resized);
                items.set(member.key, item);
            }

            const wires = [];
            const connect = (source, from, target, to, old) => dialect.wire({ source: items.get(source.key), from, target: items.get(target.key), to }, old);
            for (const member of members) {
                const pool = [...(member.raw.wires ?? [])];
                for (const { from, to } of foreign.edges.filter((edge) => edge.to.node === member.key)) {
                    const source = byKey.get(from.node);
                    const at = pool.findIndex((entry) => entry.source === source.sourceKey && entry.from === from.port && entry.to === to.port);
                    const [entry] = at === -1 ? [] : pool.splice(at, 1);
                    const same = entry && !isCopy(source) && !isCopy(member);
                    wires.push({ seq: entry ? order(member, entry.seq) : Infinity, wire: same ? entry.wire : connect(source, from.port, member, to.port, entry?.wire) });
                }
                for (const { seq, wire, source, from, target, to } of member.raw.kept ?? []) {
                    if (source === undefined || target === undefined) {
                        if (!isCopy(member)) wires.push({ seq, wire });
                        continue;
                    }
                    const [start, stop] = [partner(member, source), partner(member, target)];
                    if (!start || !stop) continue; // the other end was removed, or is not exported
                    wires.push({ seq: order(member, seq), wire: isCopy(start) || isCopy(stop) ? connect(start, from, stop, to, wire) : wire });
                }
            }

            const [file] = files;
            if (files.length > 1) issue("warn", "several-files", `${files.length} files are written as one, with the rest of ${file.title}`);
            wires.push(...(file?.raw.loose ?? []));
            const inOrder = (list) => list.sort((a, b) => (a.seq === b.seq ? 0 : a.seq - b.seq));
            const { doc, path } = file ? wlCopy(file.raw) : dialect.blank?.(members[0].raw.item) ?? { doc: {}, path: null };
            const graph = path === null ? doc : doc[path];
            graph.nodes = inOrder(members.map((member) => ({ seq: order(member, member.raw.seq), item: items.get(member.key) }))).map(({ item }) => item);
            if (wires.length || (file ? dialect.wires in graph : !members.some((member) => member.raw.noWires))) graph[dialect.wires] = inOrder(wires).map(({ wire }) => wire);
            return JSON.stringify(doc, null, dialect.indent);
        },
    };
}

export const baklavaFormat = wireListFormat(baklavaDialect);
export const jsonCanvasFormat = wireListFormat(jsonCanvasDialect);
export const interopBaklavaExtension = interopFormatExtension(baklavaFormat);
export const interopJsonCanvasExtension = interopFormatExtension(jsonCanvasFormat);
