import { Interop, interopFormatExtension, interopLayout } from "./interop_core.js";

/**
 * Node-RED flows: the JSON array its editor exports, copies and accepts.
 *
 * Every object is kept: what Node-RED itself manages (id, tab, place, wires, …) in `node.interop.raw`,
 * and the node's own settings in `node.properties`, where they can be edited. Unchanged objects are
 * written back equal and in the same order. Function code and templates are only ever text.
 *
 * - Nodes without a place, as scripts write them, are arranged; they get one in the text once moved.
 * - Tabs and subflow definitions are laid out below each other, each in a group.
 * - A subflow's own inputs, outputs and status are small nodes inside its group.
 * - Configuration nodes have no place in Node-RED; they get a row of their own.
 * - A node created here gets the tab it is put on. A complete flow gives nodes without one a tab.
 */

const NODERED_SCALE = [1.4, 2]; // Node-RED packs nodes tighter than LiteGraph's title and slots allow
const NODERED_CENTER = [60, 15]; // Node-RED positions are node centres
const NODERED_GAP = 120;
const NODERED_STRUCTURE = new Set(["id", "type", "z", "g", "d", "l", "x", "y", "w", "h", "wires", "icon", "info", "inputLabels", "outputLabels"]);
/** core nodes without an input: the flow file does not say how many inputs a node has */
const NODERED_SOURCES = new Set(["inject", "comment", "catch", "status", "complete", "link in", "http in", "mqtt in", "tcp in", "udp in", "websocket in", "watch"]);
const NODERED_ONE_INPUT = new Set(["debug", "function", "switch", "change", "range", "template", "delay", "trigger", "exec", "rbe", "junction",
    "http request", "http response", "mqtt out", "tcp out", "tcp request", "udp out", "websocket out", "csv", "html", "json", "xml", "yaml",
    "split", "join", "sort", "batch", "file", "file in", "link out", "link call"]);

const NODERED_STEP = [260, 80]; // between nodes that are arranged here
const noderedPlaced = (item) => typeof item.x === "number" && typeof item.y === "number";
const noderedObject = (item) => !!item && typeof item === "object" && !Array.isArray(item) && typeof item.id === "string" && typeof item.type === "string";
const noderedCopy = (value) => JSON.parse(JSON.stringify(value));
const noderedList = (value) => (Array.isArray(value) ? value : []);

/** removes credentials from one object; returns the names of what was removed */
function noderedDropSecrets(item, entry) {
    const removed = [];
    if (item.credentials !== undefined) {
        removed.push("credentials");
        delete item.credentials;
    }
    for (const entry of noderedList(item.env)) {
        if (entry?.type === "cred" && entry.value) {
            removed.push(`env ${entry.name}`);
            delete entry.value;
        }
    }
    Interop._dropSecrets(item, removed, (name, value) => entry?.fields[name]?.value === value); // nodes of others may hold a key in a plain field
    return removed;
}

/** the wires as written now: the original order first, then new ones; wires to objects that were never in the text stay */
function noderedWires(original, current, keep, toRef, fromRef) {
    const left = [...current];
    const out = [];
    for (const entry of original) {
        const at = left.findIndex((edge) => fromRef(edge, entry));
        if (at !== -1) out.push(toRef(left.splice(at, 1)[0]));
        else {
            const kept = keep(entry);
            if (kept !== undefined) out.push(kept);
        }
    }
    return [...out, ...left.map(toRef)];
}

/** keeps the outputs of a node and the wires in its data at a new count */
function noderedSetOutputs(node, count) {
    const data = node.interop.raw?.data;
    if (!Array.isArray(data?.wires) || !Number.isInteger(count) || count < 0 || count > 100 || count === (node.outputs?.length ?? 0)) return;
    while ((node.outputs?.length ?? 0) > count) node.removeOutput(node.outputs.length - 1);
    while ((node.outputs?.length ?? 0) < count) node.addOutput("msg", "msg", { interop_port: String(node.outputs?.length ?? 0) });
    node.outputs?.forEach((output, i) => { output.name = count > 1 ? `msg ${i + 1}` : "msg"; });
    data.wires = Array.from({ length: count }, (_wires, i) => data.wires[i] ?? []);
}


export const nodeRedFormat = {
    id: "node-red",
    title: "Node-RED",
    support: { import: 2, export: 2 },
    scale: NODERED_SCALE,
    newKey: () => Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join(""),

    detect(_text, json) {
        const items = Array.isArray(json) ? json : [json];
        if (!items.length || !items.every(noderedObject)) return 0;
        const typical = items.some((item) => Array.isArray(item.wires) || item.type === "tab" || item.type === "subflow");
        return typical ? (Array.isArray(json) ? 0.95 : 0.7) : 0;
    },

    color: "#8f0000",

    /** settings a node cannot work without, by the rules of Node-RED's own editor, as far as the palette knows them */
    check(item, entry, has, lookup) {
        const problems = [];
        for (const [key, field] of Object.entries(entry.fields)) {
            const value = item[key];
            if (/^\$(\(\w+\)|\{\w+\})$/.test(value)) continue; // comes from the environment
            const ref = field.ref && lookup(field.ref); // not for lists of nodes ("link in[]") and unknown types
            if (ref && value && !has(value)) problems.push({ code: "missing-config", message: `${key} names a ${field.ref} node that is not included` });
            else if ((field.required && value === "") || (ref && !value && !field.optional)) problems.push({ code: "empty-field", message: `${key} is empty` });
        }
        return problems;
    },

    /** a kept node belongs to no tab or group */
    detach(raw) {
        for (const key of ["z", "g"]) if (raw.data && raw.data.type !== "group") delete raw.data[key];
    },

    create(entry, { key, at, nodes, groups, like }) {
        const properties = Object.fromEntries(Object.entries(entry.fields).filter(([, field]) => "value" in field).map(([name, field]) => [name, noderedCopy(field.value)]));
        const node = { key, type: entry.type, title: properties.name || entry.type, properties };
        // the tab or subflow under the pointer, else the first tab, else where its neighbours are
        const areas = groups.filter((group) => ["tab", "subflow"].includes(group.extra_fields.interop.raw?.data?.type));
        const area = areas.find(({ _bounding: [x, y, w, h] }) => at[0] >= x && at[0] < x + w && at[1] >= y && at[1] < y + h)
            ?? areas.find((group) => group.extra_fields.interop.raw.data.type === "tab");
        // measured from the nearest node there: reading a flow rounds places, so a far one is less exact
        const distance = (other) => Math.hypot(other.pos[0] - at[0], other.pos[1] - at[1]);
        const neighbour = nodes.filter(({ interop: { raw } }) => noderedPlaced(raw?.data ?? {}) && (!area || raw.data.z === area.extra_fields.interop.key))
            .reduce((best, other) => (!best || distance(other) < distance(best) ? other : best), null);
        const near = like(neighbour ?? area);
        const offset = [...((area?.extra_fields ?? neighbour)?.interop.raw.offset ?? [0, 0])];
        if (entry.config) return { ...node, near, pos: near.pos, ports: [], raw: { offset, data: {}, outside: [] } };
        const outputs = Number.isInteger(Number(properties.outputs)) && properties.outputs !== "" && properties.outputs != null ? Number(properties.outputs) : entry.outputs;
        const z = area?.extra_fields.interop.key ?? neighbour?.interop.raw.data.z;
        const data = { ...(z ? { z } : {}), x: near.pos[0] - offset[0] + NODERED_CENTER[0], y: near.pos[1] - offset[1] + NODERED_CENTER[1], wires: Array.from({ length: outputs }, () => []) };
        const ports = data.wires.map((_wires, i) => ({ key: String(i), dir: "out", name: outputs > 1 ? `msg ${i + 1}` : "msg", type: "msg" }));
        if (entry.inputs) ports.unshift({ key: "in", dir: "in", name: "msg", type: "msg", multi: true });
        return { ...node, near, pos: near.pos, ports, raw: { offset, data, outside: [] } };
    },

    /** settings that change more than themselves */
    changed(node, name, value) {
        if (name === "name") node.title = node.interop.title = value || node.interop.type;
        else if (name === "outputs") noderedSetOutputs(node, Number(value));
        else if (name === "rules" && node.interop.type === "switch" && Array.isArray(value)) node.setProperty("outputs", value.length); // one output per rule
    },

    parse(_text, json, { issue, keepSecrets, lookup }) {
        if (json === undefined) throw new Error("the text is not valid JSON");
        const items = noderedCopy(Array.isArray(json) ? json : [json]);
        if (!items.every(noderedObject)) throw new Error("every entry needs an id and a type");
        const ids = new Set(items.map((item) => item.id));
        const foreign = { nodes: [], edges: [], groups: [] };
        const secrets = [];
        if (!keepSecrets) {
            for (const item of items) {
                const removed = noderedDropSecrets(item, lookup?.(item.type));
                if (removed.length) secrets.push(`${item.name || item.label || item.type} (${removed.join(", ")})`);
            }
        }
        const areas = items.filter((item) => item.type === "tab" || item.type === "subflow");
        const subflows = new Map(areas.filter((item) => item.type === "subflow").map((item) => [`subflow:${item.id}`, item]));
        const wired = new Set();
        for (const item of items) {
            if (item.type !== "subflow") for (const port of noderedList(item.wires)) for (const id of noderedList(port)) wired.add(id);
            else for (const port of noderedList(item.in)) for (const wire of noderedList(port?.wires)) wired.add(wire?.id);
        }

        // where each tab and subflow goes: one below the other
        const offsets = new Map();
        const boxes = new Map();
        let nextY = 0;
        const areaOf = (item) => (areas.some((area) => area.id === item.z) ? item.z : "");
        for (const area of [...(items.some((item) => noderedPlaced(item) && !areaOf(item)) ? [""] : []), ...areas.map((item) => item.id)]) {
            const own = areas.find((item) => item.id === area);
            const inside = [...items.filter((item) => noderedPlaced(item) && item.type !== "subflow" && areaOf(item) === area),
                ...(own?.type === "subflow" ? [...noderedList(own.in), ...noderedList(own.out), ...(own.status ? [own.status] : [])].filter(noderedPlaced) : [])];
            const bounds = inside.length ? inside.reduce((box, item) => [Math.min(box[0], item.x), Math.min(box[1], item.y), Math.max(box[2], item.x + (item.w ?? 0)), Math.max(box[3], item.y + (item.h ?? 0))], [Infinity, Infinity, -Infinity, -Infinity]) : [0, 0, 200, 40];
            const offset = [0, Math.round(nextY - bounds[1])];
            offsets.set(area, offset);
            boxes.set(area, [bounds[0] - 100, bounds[1] + offset[1] - 50, bounds[2] - bounds[0] + 240, bounds[3] - bounds[1] + 110]);
            nextY += bounds[3] - bounds[1] + 110 + NODERED_GAP;
        }

        // a node with wires but no place is part of a flow; one with neither is a configuration node
        const loose = items.filter((item) => !noderedPlaced(item) && Array.isArray(item.wires) && !["tab", "subflow", "group"].includes(item.type));
        const places = interopLayout(loose.map((item) => item.id), loose.flatMap((item) => noderedList(item.wires).flatMap(noderedList).map((id) => ({ from: { node: item.id }, to: { node: id } }))),
            { top: nextY, width: NODERED_STEP[0], height: () => NODERED_STEP[1] });
        for (const [, y] of places.values()) nextY = Math.max(nextY, y + NODERED_STEP[1] + NODERED_GAP);

        let guessed = 0, configs = 0;
        items.forEach((item, seq) => {
            const offset = offsets.get(item.type === "tab" || item.type === "subflow" ? item.id : areaOf(item)) ?? [0, 0];
            const place = (at) => [at.x + offset[0] - NODERED_CENTER[0], at.y + offset[1] - NODERED_CENTER[1]];
            if (item.type === "tab" || item.type === "subflow") {
                const name = item.type === "tab" ? item.label : `Subflow: ${item.name}`;
                foreign.groups.push({ key: item.id, title: name || item.type, bounding: boxes.get(item.id), color: item.type === "tab" ? "#888" : "#A95", raw: { seq, offset, data: item } });
                if (item.type === "tab") return;
                noderedList(item.in).forEach((port, i) => {
                    const key = `${item.id}#in${i}`;
                    foreign.nodes.push({ key, type: "subflow-in", title: `Input ${i + 1}`, pos: place({ x: port?.x ?? 0, y: port?.y ?? 0 }), raw: { offset, part: ["in", i], of: item.id },
                        ports: [{ key: "0", dir: "out", name: "msg", type: "msg" }] });
                    for (const wire of noderedList(port?.wires)) foreign.edges.push({ from: { node: key, port: "0" }, to: { node: wire?.id, port: "in" } });
                });
                for (const [part, i, port] of [...noderedList(item.out).map((port, i) => ["out", i, port]), ...(item.status ? [["status", 0, item.status]] : [])]) {
                    const key = `${item.id}#${part}${i}`;
                    foreign.nodes.push({ key, type: `subflow-${part}`, title: part === "out" ? `Output ${i + 1}` : "Status", pos: place({ x: port?.x ?? 0, y: port?.y ?? 0 }), raw: { offset, part: [part, i], of: item.id },
                        ports: [{ key: "in", dir: "in", name: "msg", type: "msg", multi: true }] });
                    for (const wire of noderedList(port?.wires)) foreign.edges.push({ from: { node: wire?.id, port: String(wire?.port ?? 0) }, to: { node: key, port: "in" } });
                }
                return;
            }
            if (item.type === "group") {
                const members = items.filter((other) => other.g === item.id && noderedPlaced(other));
                const at = noderedPlaced(item) ? item : { x: Math.min(...members.map((m) => m.x), 0) - 80, y: Math.min(...members.map((m) => m.y), 0) - 40 };
                foreign.groups.push({ key: item.id, title: item.name || "Group", bounding: [at.x + offset[0] - 10, at.y + offset[1] - 20, (item.w ?? 200) + 20, (item.h ?? 80) + 20], raw: { seq, offset, data: item, outside: noderedList(item.nodes).filter((id) => !ids.has(id)) } });
                return;
            }
            const data = {}, properties = {};
            for (const [key, value] of Object.entries(item)) (NODERED_STRUCTURE.has(key) ? data : properties)[key] = value;
            const definition = subflows.get(item.type);
            const at = places.get(item.id);
            const placed = noderedPlaced(item);
            const ports = [];
            if (placed || at) {
                let inputs = wired.has(item.id) || NODERED_ONE_INPUT.has(item.type) ? 1 : 0;
                const known = definition ? null : lookup?.(item.type);
                if (definition) inputs = noderedList(definition.in).length ? 1 : 0;
                else if (known) inputs ||= known.inputs ? 1 : 0;
                else if (!inputs && !NODERED_SOURCES.has(item.type)) {
                    inputs = 1;
                    guessed++;
                }
                if (inputs) ports.push({ key: "in", dir: "in", name: "msg", type: "msg", label: noderedList(item.inputLabels)[0], multi: true });
                const outputs = noderedList(item.wires);
                outputs.forEach((_wires, i) => ports.push({ key: String(i), dir: "out", name: outputs.length > 1 ? `msg ${i + 1}` : "msg", type: "msg", label: noderedList(item.outputLabels)[i] }));
                outputs.forEach((targets, i) => {
                    for (const id of noderedList(targets)) foreign.edges.push({ from: { node: item.id, port: String(i) }, to: { node: id, port: "in" } });
                });
            }
            foreign.nodes.push({ key: item.id, type: item.type, title: item.name || definition?.name || item.type,
                pos: placed ? place(item) : at ?? [(configs % 5) * 180, nextY + Math.floor(configs++ / 5) * 60], ports, properties, disabled: item.d === true,
                raw: { seq, offset, data, outside: [...new Set(noderedList(item.wires).flat().filter((id) => typeof id === "string" && (!ids.has(id) || id === item.id)))], ...(item.g && !ids.has(item.g) ? { outsideGroup: true } : {}) } });
        });

        const outside = new Set(foreign.edges.filter((edge) => !ids.has(edge.to.node.split?.("#")[0]) || !ids.has(edge.from.node.split?.("#")[0])));
        foreign.edges = foreign.edges.filter((edge) => !outside.has(edge));
        if (outside.size) issue("info", "outside-wires", `${outside.size} wire(s) go to nodes that are not in the text; they are kept for writing back`);
        const strange = Interop.paletteTypes("node-red").some((entry) => !entry.sample) ? [...new Set(items.filter((item) => !["tab", "subflow", "group", "junction"].includes(item.type) && !subflows.has(item.type) && !lookup(item.type)).map((item) => item.type))] : [];
        if (strange.length) issue("info", "unknown-types", `Not in a loaded node list: ${strange.slice(0, 8).join(", ")}${strange.length > 8 ? ` and ${strange.length - 8} more` : ""}. They are kept as they are`);
        if (guessed) issue("info", "guessed-inputs", `${guessed} node(s) have no incoming wire, and Node-RED text does not say if they have an input: shown with one`);
        if (loose.length) issue("info", "no-position", `${loose.length} node(s) have no position and are arranged here`);
        if (configs) issue("info", "config-nodes", `${configs} configuration node(s) are shown below the flows`);
        if (subflows.size) issue("info", "subflows", `${subflows.size} subflow definition(s) are shown as groups, not as LiteGraph subgraphs`);
        if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed from ${secrets.join(", ")} (LiteGraph.Interop.KeepSecrets)`);
        return foreign;
    },

    write(foreign, { issue, complete, lookup }) {
        const byKey = new Map(foreign.nodes.map((node) => [node.key, node]));
        const containers = new Map(); // original id -> written group ids, the original first
        for (const group of foreign.groups) containers.set(group.sourceKey, [...(containers.get(group.sourceKey) ?? []), group.key]);
        const containerFor = (node, id) => {
            const list = containers.get(id);
            return list ? (node.key === node.sourceKey ? list[0] : list.at(-1)) : undefined;
        };
        const moved = (item) => item.pos.some((value, axis) => value !== item.original?.[axis]);
        const center = (node) => ({ x: node.pos[0] - (node.raw?.offset?.[0] ?? 0) + NODERED_CENTER[0], y: node.pos[1] - (node.raw?.offset?.[1] ?? 0) + NODERED_CENTER[1] });
        const from = (key, port) => foreign.edges.filter((edge) => edge.from.node === key && edge.from.port === port);
        const into = (key) => foreign.edges.filter((edge) => edge.to.node === key);
        const sourceKey = (key) => byKey.get(key)?.sourceKey;
        const real = (edge, end) => !byKey.get(edge[end].node)?.raw?.part; // subflow inputs and outputs are not objects of their own
        const noKeep = () => undefined;
        const written = [];

        for (const node of foreign.nodes) {
            const { raw } = node;
            if (raw?.part) continue;
            const data = raw?.data ?? {};
            const item = { ...data, id: node.key, type: node.type, ...node.properties };
            if (node.retitled) item.name = node.title;
            if ((typeof data.x === "number" || Array.isArray(data.wires)) && moved(node)) Object.assign(item, center(node));
            if (node.disabled) item.d = true;
            else if (data.d === true) delete item.d;
            if (data.z) item.z = containerFor(node, data.z) ?? data.z;
            if (data.g && !raw.outsideGroup) {
                const group = containerFor(node, data.g);
                if (group) item.g = group;
                else delete item.g;
            }
            if (Array.isArray(data.wires)) {
                const outside = new Set(raw.outside);
                item.wires = data.wires.map((targets, i) => noderedWires(noderedList(targets), from(node.key, String(i)).filter((edge) => real(edge, "to")),
                    (id) => (!outside.has(id) ? undefined : id === node.sourceKey ? node.key : id), // a wire to itself follows a copy
                    (edge) => edge.to.node, (edge, id) => sourceKey(edge.to.node) === id));
            }
            if (/^subflow:/.test(node.type) && !containers.has(node.type.slice(8))) issue("warn", "no-definition", `${node.title} uses a subflow whose definition is not included`, node.key);
            written.push({ seq: raw?.seq ?? Infinity, item });
        }
        for (const group of foreign.groups) {
            const { data, seq, offset, outside = [] } = group.raw;
            const item = { ...noderedCopy(data), id: group.key };
            if (data.type === "tab") {
                if (group.retitled) item.label = group.title;
            } else if (data.type === "group") {
                if (group.retitled) item.name = group.title;
                if (Array.isArray(data.nodes)) {
                    const members = [...foreign.nodes, ...foreign.groups];
                    const keep = new Set(outside);
                    const own = members.filter((member) => member.raw?.data?.g === group.sourceKey && containerFor(member, group.sourceKey) === group.key);
                    item.nodes = [...data.nodes.flatMap((id) => own.filter((member) => member.sourceKey === id).map((member) => member.key).concat(keep.has(id) ? [id] : [])),
                        ...own.filter((member) => !data.nodes.includes(member.sourceKey)).map((member) => member.key)];
                }
                if (noderedPlaced(data) && group.bounding.some((value, i) => value !== group.original?.[i])) {
                    Object.assign(item, { x: group.bounding[0] - offset[0] + 10, y: group.bounding[1] - offset[1] + 20, w: group.bounding[2] - 20, h: group.bounding[3] - 20 });
                }
            } else {
                if (group.retitled) item.name = group.title.replace(/^Subflow:\s*/, "");
                for (const node of foreign.nodes.filter((other) => other.raw?.part && other.raw.of === group.sourceKey && containerFor(other, other.raw.of) === group.key)) {
                    const [part, i] = node.raw.part;
                    const port = part === "status" ? item.status : item[part]?.[i];
                    if (!port) continue;
                    if (moved(node)) Object.assign(port, center(node));
                    if (part === "in") {
                        port.wires = noderedWires(noderedList(port.wires), from(node.key, "0").filter((edge) => real(edge, "to")), noKeep, (edge) => ({ id: edge.to.node }), (edge, wire) => sourceKey(edge.to.node) === wire?.id);
                    } else {
                        port.wires = noderedWires(noderedList(port.wires), into(node.key).filter((edge) => real(edge, "from")), noKeep, (edge) => ({ id: edge.from.node, port: Number(edge.from.port) }),
                            (edge, wire) => sourceKey(edge.from.node) === wire?.id && Number(edge.from.port) === (wire?.port ?? 0));
                    }
                }
            }
            written.push({ seq, item });
        }
        written.sort((a, b) => (a.seq === b.seq ? 0 : a.seq - b.seq)); // nodes created here come last
        const items = written.map(({ item }) => item);
        const areaIds = new Set(items.filter((item) => item.type === "tab" || item.type === "subflow").map((item) => item.id));
        let loose = complete ? items.filter((item) => noderedPlaced(item) && !areaIds.has(item.z)) : [];
        // a node without a tab goes where the nodes it is wired to are
        for (let moved = true; moved && loose.length;) {
            const byId = new Map(items.map((item) => [item.id, item]));
            const homes = new Map();
            const near = (item, other) => { if (other && !areaIds.has(item.z) && areaIds.has(other.z)) homes.set(item, other.z); };
            for (const item of items) {
                for (const id of noderedList(item.wires).flat()) {
                    near(item, byId.get(id));
                    if (byId.has(id)) near(byId.get(id), item);
                }
            }
            for (const [item, z] of homes) Object.assign(item, { z, x: Math.max(item.x, 100), y: Math.max(item.y, 60) });
            moved = homes.size > 0;
            loose = loose.filter((item) => !areaIds.has(item.z));
        }
        if (loose.length) { // Node-RED runs only what is on a tab
            const tab = { id: nodeRedFormat.newKey(), type: "tab", label: "Flow", disabled: false, info: "" };
            const move = ["x", "y"].map((axis, i) => Math.max(0, [100, 60][i] - Math.min(...loose.map((item) => item[axis]))));
            for (const item of loose) Object.assign(item, { z: tab.id, x: item.x + move[0], y: item.y + move[1] });
            written.unshift({ item: tab });
        }
        const ids = new Set(items.map((item) => item.id));
        for (const item of items) {
            const entry = lookup?.(item.type);
            for (const { code, message } of entry ? nodeRedFormat.check(item, entry, (id) => ids.has(id), lookup) : []) issue("warn", code, `${item.name || item.type}: ${message}`, item.id);
        }
        return JSON.stringify(written.map(({ item }) => item), null, 4);
    },
};

export const interopNodeRedExtension = interopFormatExtension(nodeRedFormat);
