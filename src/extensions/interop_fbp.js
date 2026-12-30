import { Interop, interopFormatExtension } from "./interop_core.js";

/**
 * FBP graphs as JSON: the files of NoFlo and other flow-based programming tools. Written from the
 * public schema (flowbased/fbp, schema/graph.json) and published graphs; no code of either is used.
 *
 * - A process is known by its **name**: wires, groups and exported ports refer to it. Renaming or
 *   copying a node here updates them. Where a file also gives a label, the label is the title.
 * - An **initial packet** is a connection with `data` instead of a source. Here it is a property with
 *   the name of its port; a new property is a new packet, and one taken away is a packet less.
 * - A file does not list the ports of a process: they come from its connections and exported ports.
 * - Groups list their members and have no place: here they are drawn around them.
 * - Everything is kept in `interop.raw`: what was not touched is written back equal and in order.
 */

const FBP_SCALE = [1.5, 1.5]; // FBP editors draw small squares; ours need room for port names
const FBP_NODE = [130, 80]; // a guess at a node's size, for the groups around it
const FBP_GROUP = "#3a8a80";
const FBP_STEP = [180, 110]; // between nodes that have no position

const fbpObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const fbpCopy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const fbpIsEnd = (end) => fbpObject(end) && typeof end.process === "string" && typeof end.port === "string";
const fbpIsProcess = (item) => fbpObject(item) && (typeof item.component === "string" || item.component === undefined || item.component === null);
const fbpIsWire = (wire) => fbpObject(wire) && fbpIsEnd(wire.tgt) && (fbpIsEnd(wire.src) || (wire.src === undefined && "data" in wire));
const fbpIsGraph = (value) => fbpObject(value) && fbpObject(value.processes) && Object.values(value.processes).every(fbpIsProcess)
    && Object.values(value.processes).some((item) => typeof item.component === "string")
    && (value.connections === undefined || (Array.isArray(value.connections) && value.connections.every(fbpIsWire)));

/** a port and its index, if it has one, as one text: "in", "in[2]" */
const fbpPort = (end) => (Number.isInteger(end.index) ? `${end.port}[${end.index}]` : end.port);
const fbpEnd = (process, port) => {
    const [, name, index] = /^(.+)\[(\d+)\]$/.exec(port) ?? [null, port];
    return { process, port: name, ...(index === undefined ? {} : { index: Number(index) }) };
};
/** the port a property stands for: the second packet of a port is called "in (2)" */
const fbpUnsafe = ["__proto__", "constructor", "prototype"]; // no graph keeps properties of these names
const fbpPacketPort = (name) => name.replace(/ \(\d+\)$/, "");

const fbpName = (name, item) => (typeof item.metadata?.label === "string" && item.metadata.label) || name;
const fbpPos = (item) => [item.metadata?.x, item.metadata?.y];
const fbpPlaced = (item) => fbpPos(item).every(Number.isFinite);
const fbpInside = (pos, [x, y, w, h]) => {
    const [cx, cy] = [pos[0] + FBP_NODE[0] / 2, pos[1] + FBP_NODE[1] / 2];
    return cx > x && cx < x + w && cy > y && cy < y + h;
};

/** places for processes without one: a column further than the last process that feeds them */
function fbpLayout(names, edges, top) {
    const targets = new Map(names.map((name) => [name, []]));
    const waits = new Map(names.map((name) => [name, 0]));
    for (const { from, to } of edges) {
        if (!targets.has(from.node) || !targets.has(to.node)) continue;
        targets.get(from.node).push(to.node);
        waits.set(to.node, waits.get(to.node) + 1);
    }
    const column = new Map();
    const done = new Set();
    const ready = names.filter((name) => waits.get(name) === 0);
    for (let next = 0, at = 0; done.size < names.length; next++) {
        let name = ready[next];
        if (name === undefined) { // only rings are left: open one at its first process
            while (done.has(names[at])) at++;
            ready.push(name = names[at]);
        }
        if (done.has(name)) continue;
        done.add(name);
        for (const target of targets.get(name)) {
            if (done.has(target)) continue;
            column.set(target, Math.max(column.get(target) ?? 0, (column.get(name) ?? 0) + 1));
            waits.set(target, waits.get(target) - 1);
            if (waits.get(target) === 0) ready.push(target);
        }
    }
    const rows = new Map();
    return new Map(names.map((name) => {
        const x = column.get(name) ?? 0;
        const y = rows.get(x) ?? 0;
        rows.set(x, y + 1);
        return [name, [x * FBP_STEP[0], top + y * FBP_STEP[1]]];
    }));
}

/** empties the credentials of an initial packet; returns the names of what it emptied */
function fbpDropSecrets(wire) {
    if (typeof wire.data !== "string") return Interop._dropSecrets(wire.data);
    if (!wire.data || !fbpIsSecret(wire)) return [];
    wire.data = "";
    return [wire.tgt.port];
}
const fbpIsSecret = (wire) => wire.metadata?.secure === true || Interop._isSecret(wire.tgt.port);

export const fbpFormat = {
    id: "fbp",
    title: "FBP",
    color: "#2a9d8f",
    support: { import: 2, export: 2 },
    scale: FBP_SCALE,
    newKey(key, taken) {
        const base = key.replace(/\d+$/, "") || key;
        for (let i = 2; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
    },

    detect: (_text, json) => (Interop._find(json, fbpIsGraph) ? 0.95 : 0),

    parse(_text, json, { issue, keepSecrets }) {
        if (json === undefined) throw new Error("the text is not valid JSON");
        const doc = fbpCopy(json);
        const found = Interop._find(doc, fbpIsGraph);
        if (!found) throw new Error("there are no processes in the text");
        const { path, graph, more } = found;
        const { processes, connections = [] } = graph;
        const names = Object.keys(processes);
        const foreign = { nodes: [], edges: [], groups: [] };
        const secrets = [];
        const held = new Map(names.map((name) => [name, { in: new Map(), out: new Map(), wires: [], packets: [], kept: [] }]));

        // "IN" and "in" are one port unless the file says otherwise: the first spelling stands for both
        const port = (end, side) => {
            const text = fbpPort(end);
            const ports = held.get(end.process)[side];
            const id = graph.caseSensitive === true ? text : text.toLowerCase();
            if (!ports.has(id)) ports.set(id, text);
            return ports.get(id);
        };
        const loose = [];
        let outside = 0, own = 0;
        connections.forEach((wire, seq) => {
            const { src, tgt } = wire;
            const target = held.get(tgt.process);
            if (src === undefined) {
                if (!keepSecrets) {
                    const dropped = fbpDropSecrets(wire);
                    if (dropped.length) secrets.push(`${tgt.process} (${dropped.join(", ")})`);
                }
                if (!target) return void loose.push({ seq, wire });
                const at = port(tgt, "in");
                const count = target.packets.filter((packet) => packet.port === at).length;
                target.packets.push({ seq, port: at, name: count ? `${at} (${count + 1})` : at, wire });
                return;
            }
            const source = held.get(src.process);
            const from = source && port(src, "out");
            const to = target && port(tgt, "in");
            if (!source && !target) loose.push({ seq, wire });
            else if (!source || !target || source === target) (target ?? source).kept.push({ seq, wire });
            else {
                target.wires.push({ seq, wire, source: src.process, from, to });
                foreign.edges.push({ from: { node: src.process, port: from }, to: { node: tgt.process, port: to } });
                return;
            }
            if (source && target) own++;
            else outside++;
        });
        for (const [side, ports] of [["in", graph.inports], ["out", graph.outports]]) {
            for (const end of Object.values(fbpObject(ports) ? ports : {})) if (fbpIsEnd(end) && held.has(end.process)) port(end, side);
        }

        const placed = names.filter((name) => fbpPlaced(processes[name]));
        const low = placed.length ? placed.reduce((most, name) => Math.max(most, processes[name].metadata.y), -Infinity) + 200 : 0;
        const places = fbpLayout(names.filter((name) => !fbpPlaced(processes[name])), foreign.edges, low);
        for (const name of placed) places.set(name, fbpPos(processes[name]));
        const around = (members, side, top) => {
            const box = [Infinity, Infinity, -Infinity, -Infinity];
            for (const [x, y] of members.map((name) => places.get(name))) {
                [box[0], box[1], box[2], box[3]] = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x + FBP_NODE[0]), Math.max(box[3], y + FBP_NODE[1])];
            }
            return [box[0] - side, box[1] - top, box[2] - box[0] + 2 * side, box[3] - box[1] + top + side];
        };

        let guessed = 0;
        names.forEach((name, seq) => {
            const item = processes[name];
            const { in: inputs, out: outputs, wires, packets, kept } = held.get(name);
            if (!inputs.size || !outputs.size) guessed++;
            if (!inputs.size) inputs.set("in", "in");
            if (!outputs.size) outputs.set("out", "out");
            if (!keepSecrets) {
                const dropped = Interop._dropSecrets(item);
                if (dropped.length) secrets.push(`${name} (${dropped.join(", ")})`);
            }
            foreign.nodes.push({
                key: name, type: item.component ?? "process", title: fbpName(name, item), pos: places.get(name),
                ports: [...[...inputs.values()].map((key) => ({ key, dir: "in", name: key, type: 0, multi: true })), ...[...outputs.values()].map((key) => ({ key, dir: "out", name: key, type: 0 }))],
                properties: Object.fromEntries(packets.filter((packet) => !fbpUnsafe.includes(packet.name)).map((packet) => [packet.name, fbpCopy(packet.wire.data)])),
                raw: { seq, item, ...(wires.length ? { wires } : {}), ...(packets.length ? { packets } : {}), ...(kept.length ? { kept } : {}),
                    ...(graph.caseSensitive === true ? { caseSensitive: true } : {}) },
            });
        });

        const bare = []; // groups that have nothing to be drawn around
        (Array.isArray(graph.groups) ? graph.groups : []).forEach((item, seq) => {
            const listed = Array.isArray(item?.nodes) ? item.nodes : [];
            const members = listed.filter((name) => held.has(name));
            const absent = listed.filter((name) => !held.has(name));
            if (members.length) foreign.groups.push({ key: `group:${seq}`, title: String(item.name ?? ""), color: FBP_GROUP, bounding: around(members, 20, 50), raw: { seq, item, ...(absent.length ? { absent } : {}) } });
            else bare.push({ seq, item });
        });
        if (path !== null || loose.length || bare.length || !graph.connections || Object.keys(graph).some((key) => !["processes", "connections", "groups"].includes(key))) {
            graph.processes = null;
            if (graph.connections) graph.connections = null;
            if (Array.isArray(graph.groups)) graph.groups = null;
            if (!keepSecrets) secrets.push(...Interop._dropSecrets(doc));
            const title = [graph.properties?.name, graph.name].find((text) => typeof text === "string" && text) ?? "FBP graph";
            foreign.groups.unshift({ key: "file:", title, color: "#888", bounding: around(names, 50, 100),
                raw: { path, doc, ...(loose.length ? { loose } : {}), ...(bare.length ? { bare } : {}) } });
        }
        if (more) issue("warn", "more-graphs", `The text has ${more} more FBP graph(s): only ${path} is shown, the others are kept`);
        if (outside + loose.length) issue("info", "outside-wires", `${outside + loose.length} connection(s) name processes that are not in the text; they are kept for writing back`);
        if (own) issue("info", "hidden-wires", `${own} connection(s) go from a process to itself: they are not shown, but kept for writing back`);
        if (guessed) issue("info", "guessed-ports", `${guessed} process(es) have no known input or output, and FBP files do not list ports: shown with "in" or "out"`);
        if (placed.length < names.length) issue("info", "no-position", `${names.length - placed.length} process(es) have no position and are arranged here`);
        if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed from ${secrets.join(", ")} (LiteGraph.Interop.KeepSecrets)`);
        return foreign;
    },

    write(foreign, { issue }) {
        const files = foreign.groups.filter((group) => group.raw?.doc);
        const isCopy = (member) => member.key !== member.sourceKey;
        const order = (member, seq) => seq + (isCopy(member) ? 1e9 : 0);
        const inOrder = (list) => list.sort((a, b) => (a.seq === b.seq ? 0 : a.seq - b.seq));
        const members = inOrder(foreign.nodes.map((node) => ({ ...node, seq: order(node, node.raw.seq) })));
        const byKey = new Map(members.map((member) => [member.key, member]));

        // names: a title changed here is the label of a process that has one, else its new name
        const names = new Map(members.map((member) => [member.key, member.key]));
        const taken = new Set(names.values());
        for (const member of members) {
            const wanted = member.title.trim();
            if (!member.retitled || !wanted || wanted === member.key || fbpName("", member.raw.item)) continue;
            taken.delete(member.key);
            const name = taken.has(wanted) ? fbpFormat.newKey(wanted, taken) : wanted;
            if (name !== wanted) issue("info", "name-changed", `Another process is called ${wanted}, and names must be unique: written as ${name}`, member.key);
            taken.add(name);
            names.set(member.key, name);
        }
        const renamed = (end) => (names.has(end.process) && names.get(end.process) !== end.process ? { ...end, process: names.get(end.process) } : end);

        // places given here are written together, once one of them changed: half a layout helps nobody
        const moved = (member) => member.pos.some((value, axis) => value !== member.original?.[axis]);
        const arranged = members.some((member) => !fbpPlaced(member.raw.item) && moved(member));
        const processes = [];
        const wires = [];
        const secrets = [];
        for (const member of members) {
            const item = fbpCopy(member.raw.item);
            const name = names.get(member.key);
            if (moved(member) || (arranged && !fbpPlaced(item))) item.metadata = { ...item.metadata, x: member.pos[0], y: member.pos[1] };
            if (member.retitled && fbpName("", item)) item.metadata.label = member.title;
            if (member.disabled || member.bypassed) issue("warn", "mode-left-out", `${member.title} is off here; FBP has no such state in its files`, member.key);
            processes.push([name, item]);

            const pool = [...(member.raw.wires ?? [])];
            for (const { from, to } of foreign.edges.filter((edge) => edge.to.node === member.key)) {
                const source = byKey.get(from.node);
                const at = pool.findIndex((entry) => entry.source === source.sourceKey && entry.from === from.port && entry.to === to.port);
                const [entry] = at === -1 ? [] : pool.splice(at, 1);
                const ends = [names.get(from.node), name];
                if (entry) {
                    const { src, tgt } = entry.wire;
                    wires.push({ seq: order(member, entry.seq), wire: { ...entry.wire, src: { ...src, process: ends[0] }, tgt: { ...tgt, process: ends[1] } } });
                } else wires.push({ seq: Infinity, wire: { src: fbpEnd(ends[0], from.port), tgt: fbpEnd(ends[1], to.port) } });
            }
            const packets = new Map((member.raw.packets ?? []).map((packet) => [packet.name, packet]));
            const values = [...Object.entries(member.properties), ...fbpUnsafe.filter((key) => packets.has(key)).map((key) => [key, packets.get(key).wire.data])];
            for (const [key, data] of values) {
                const packet = packets.get(key);
                const wire = { ...packet?.wire, data, tgt: { ...(packet?.wire.tgt ?? fbpEnd(name, fbpPacketPort(key))), process: name } };
                if (typeof data === "string" && data && fbpIsSecret(wire)) secrets.push(`${name} ${key}`);
                wires.push({ seq: packet ? order(member, packet.seq) : Infinity, wire });
            }
            for (const { seq, wire } of member.raw.kept ?? []) {
                const itself = wire.src.process === wire.tgt.process;
                if (itself) wires.push({ seq: order(member, seq), wire: { ...wire, src: { ...wire.src, process: name }, tgt: { ...wire.tgt, process: name } } });
                else if (!isCopy(member)) wires.push({ seq, wire: { ...wire, src: renamed(wire.src), tgt: renamed(wire.tgt) } });
            }
        }
        if (secrets.length) issue("warn", "secrets-included", `The text contains credentials (${secrets.join(", ")}): look before you share it`);

        const [file] = files;
        if (files.length > 1) issue("warn", "several-files", `${files.length} files are written as one, with the rest of ${file.title}`);
        // who is in a group: as the file says, except for nodes dragged into its box or out of it
        const titles = new Set();
        const groups = inOrder(foreign.groups.filter((group) => group.raw?.item).map((group) => ({ seq: order(group, group.raw.seq), group }))).map(({ seq, group }) => {
            const { item, absent = [] } = group.raw;
            const belongs = (member) => {
                const now = fbpInside(member.pos, group.bounding);
                return now === fbpInside(member.original, group.original) ? item.nodes.includes(member.sourceKey) && (now || !isCopy(member)) : now;
            };
            const inside = new Map(members.filter(belongs).map((member) => [member.key, names.get(member.key)]));
            const listed = item.nodes.filter((key) => inside.has(key) || (!isCopy(group) && absent.includes(key)));
            const nodes = [...listed.map((key) => inside.get(key) ?? key), ...[...inside].filter(([key]) => !listed.includes(key)).map(([, name]) => name)];
            const name = isCopy(group) && titles.has(group.title) ? fbpFormat.newKey(group.title, titles) : group.title;
            titles.add(name);
            return { seq, item: { ...item, ...(item.name !== undefined || group.retitled ? { name } : {}), nodes } };
        });

        const { doc, path } = file ? fbpCopy(file.raw) : { path: null, doc: members.some((member) => member.raw.caseSensitive) ? { caseSensitive: true } : {} };
        const graph = path === null ? doc : doc[path];
        graph.processes = Object.fromEntries(processes);
        let gone = 0;
        for (const side of ["inports", "outports"]) {
            if (!fbpObject(graph[side])) continue;
            graph[side] = Object.fromEntries(Object.entries(graph[side]).map(([name, end]) => {
                if (!fbpIsEnd(end)) return [name, end];
                if (!names.has(end.process)) gone++;
                return [name, renamed(end)];
            }));
        }
        if (gone) issue("info", "outside-ports", `${gone} exported port(s) name a process that is not written; they are kept as they were`);
        wires.push(...(file?.raw.loose ?? []));
        if (wires.length || !file || "connections" in graph) graph.connections = inOrder(wires).map(({ wire }) => wire);
        const all = inOrder([...groups, ...(file?.raw.bare ?? [])]).map(({ item }) => item);
        if (all.length || "groups" in graph) graph.groups = all;
        return JSON.stringify(doc, null, 2);
    },
};

export const interopFbpExtension = interopFormatExtension(fbpFormat);
