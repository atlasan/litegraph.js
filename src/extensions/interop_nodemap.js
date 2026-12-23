import { Interop, interopFormatExtension } from "./interop_core.js";

/**
 * Graphs stored as a map from id to node, where every wire is listed at both of its ends: Rete v1
 * and Drawflow. One reader and writer; what differs is in a small dialect for each.
 *
 * - Every node is kept as it was in `interop.raw`; its `data` is also in `node.properties`, to edit.
 *   Untouched nodes and wires are written back equal and in order.
 * - The rest of a file (name, comments, more modules, …) is kept in a group around its nodes.
 * - Neither editor stores what a node's ports are called or which types they take, and the name of a
 *   node is the key its program looks it up by. So a title changed here is not written.
 * - Drawflow stores HTML in its nodes. It is only ever kept as text.
 */

const NM_COLUMNS = 5; // nodes without a position
const NM_MARGIN = 40;
const NM_GAP = 120; // between modules
const NM_NODE = [220, 60]; // a guess at a node's size, for the group around it

const nmObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const nmCopy = (value) => JSON.parse(JSON.stringify(value));
const nmText = (...values) => values.find((value) => typeof value === "string" && value.trim()) ?? "";
const nmOwn = (object, key) => (nmObject(object) && Object.hasOwn(object, key) ? object[key] : undefined);
const nmNumeric = (key) => /^\d+$/.test(key);
const nmClose = (a, b) => Math.abs(a - b) < 1e-6;
/** the entries listed at a port, or [] */
const nmEntries = (port) => (nmObject(port) && Array.isArray(port.connections) ? port.connections : []);
/** an id as the editor would write it: a number stays a number */
const nmId = (key, like) => (typeof like === "number" && nmNumeric(key) ? Number(key) : key);

/** the part of a JSON file that `test` accepts: the file itself or one of its fields; `more` counts others */
function nmFind(json, test) {
    if (!nmObject(json)) return null;
    if (test(json)) return { path: null, graph: json, more: 0 };
    const paths = Object.keys(json).filter((key) => test(json[key]));
    return paths.length ? { path: paths[0], graph: json[paths[0]], more: paths.length - 1 } : null;
}

// ---- Rete v1 ----

const reteDialect = {
    id: "rete",
    title: "Rete v1",
    far: { out: "input", in: "output" }, // an entry at an output names the input at the other end
    manyIn: false,
    bends: false,
    modules: false,
    isNode: (item) => nmObject(item) && typeof item.name === "string" && Array.isArray(item.position) && nmObject(item.inputs) && nmObject(item.outputs),
    isGraph(value) {
        if (!nmObject(value) || !nmObject(value.nodes)) return false;
        const items = Object.values(value.nodes);
        return items.length > 0 && items.every(reteDialect.isNode);
    },
    /** `name@1.0.0`: Rete refuses a file with another id than its own */
    certainty: (graph) => (/^[\w-]{3,}@\d+\.\d+\.\d+$/.test(graph.id) ? 0.95 : 0.85),
    /** the node maps of a graph: `[module name, map]` */
    maps: (graph) => [["", graph.nodes]],
    mark: (graph) => graph.id ?? null, // written also when only some nodes are
    hasRest: (graph) => Object.keys(graph).some((key) => key !== "id" && key !== "nodes"),
    empty(graph) { graph.nodes = {}; },
    fill(graph, _module, map) { graph.nodes = map; },
    blank: (mark) => ({ ...(mark === null ? {} : { id: mark }), nodes: {} }),
    pos: (item) => item.position,
    place(item, axis, value) { item.position[axis] = value; },
    type: (item) => item.name,
    entry: (dir, item, port) => ({ node: item.id, [reteDialect.far[dir]]: port, data: {} }),
};

// ---- Drawflow ----

const drawflowDialect = {
    id: "drawflow",
    title: "Drawflow",
    far: { out: "output", in: "input" }, // Drawflow names the far port by the end it is listed at
    manyIn: true,
    bends: true,
    modules: true,
    isNode: (item) => nmObject(item) && (nmObject(item.inputs) || nmObject(item.outputs) || "pos_x" in item),
    isGraph(value) {
        if (!nmObject(value) || !nmObject(value.drawflow)) return false;
        const items = drawflowDialect.maps(value).flatMap(([, map]) => Object.values(map));
        return items.length > 0 && items.every(drawflowDialect.isNode);
    },
    certainty: () => 0.95,
    maps: (graph) => Object.entries(graph.drawflow).filter(([, module]) => nmObject(module?.data)).map(([name, module]) => [name, module.data]),
    mark: () => null,
    hasRest: (graph) => Object.keys(graph).length > 1 || Object.keys(graph.drawflow).length > 1 || Object.keys(Object.values(graph.drawflow)[0]).length > 1,
    empty(graph) { for (const [, map] of this.maps(graph)) for (const key of Object.keys(map)) delete map[key]; },
    fill(graph, module, map) {
        const own = nmOwn(graph.drawflow, module);
        if (own) own.data = map;
        else graph.drawflow = Object.fromEntries([...Object.entries(graph.drawflow), [module, { data: map }]]);
    },
    blank: () => ({ drawflow: {} }),
    pos: (item) => [item.pos_x, item.pos_y],
    place(item, axis, value) { item[axis ? "pos_y" : "pos_x"] = value; },
    type: (item) => nmText(item.name, item.class) || "node",
    entry: (dir, item, port) => ({ node: String(item.id), [drawflowDialect.far[dir]]: port }),
    points: (entry) => (Array.isArray(entry.points) ? entry.points.filter((point) => Number.isFinite(point?.pos_x) && Number.isFinite(point?.pos_y)).map((point) => [point.pos_x, point.pos_y]) : []),
    withPoints(entry, points) {
        const { points: _points, ...rest } = entry;
        return points.length ? { ...rest, points: points.map(([x, y]) => ({ pos_x: x, pos_y: y })) } : rest;
    },
};

// ---- the shared reader and writer ----

function nodeMapFormat(dialect) {
    const other = { in: "out", out: "in" };
    const side = { in: "inputs", out: "outputs" };
    const wireKey = (from, output, to, input) => JSON.stringify([from, output, to, input]);

    return {
        id: dialect.id,
        title: dialect.title,
        support: { import: 2, export: 2 },
        /** both editors count up from 1; Drawflow can also use UUIDs */
        newKey(key, taken) {
            if (!nmNumeric(key.slice(key.lastIndexOf("/") + 1))) return globalThis.crypto?.randomUUID?.() ?? `${key}-${Math.random().toString(36).slice(2, 10)}`;
            let id = taken.size + 1;
            while (taken.has(String(id))) id++;
            return String(id);
        },

        detect(_text, json) {
            const found = nmFind(json, dialect.isGraph);
            return found ? dialect.certainty(found.graph) : 0;
        },

        parse(_text, json, { issue, keepSecrets }) {
            if (json === undefined) throw new Error("the text is not valid JSON");
            const doc = nmCopy(json);
            const found = nmFind(doc, dialect.isGraph);
            if (!found) throw new Error("there are no nodes in the text");
            const { path, graph, more } = found;
            const foreign = { nodes: [], edges: [], groups: [] };
            const secrets = [];
            const maps = dialect.maps(graph);
            const mark = dialect.mark(graph);
            const framed = path !== null || dialect.hasRest(graph);
            const names = new Set(); // ids are unique in a module, and nearly always in the file
            let nextY = 0, outside = 0, oneSided = 0, unplaced = 0, seq = 0;

            for (const [module, map] of maps) {
                const items = Object.entries(map);
                const wires = new Map(); // wire -> the ends that list it
                const ports = new Map(items.map(([key]) => [key, { in: new Set(), out: new Set() }]));
                const kept = new Map(items.map(([key]) => [key, { outside: new Set(), absent: [] }])); // what the graph here cannot show
                const name = new Map(items.map(([key]) => [key, names.has(key) ? `${module}/${key}` : key]));
                for (const key of name.values()) names.add(key);
                const list = (key, dir, port, entry) => {
                    const far = String(entry.node), farPort = entry[dialect.far[dir]];
                    if (entry.node === undefined || farPort === undefined) return;
                    if (!ports.has(far)) {
                        outside++;
                        kept.get(key).outside.add(far);
                        return;
                    }
                    ports.get(far)[other[dir]].add(String(farPort));
                    const ends = dir === "out" ? [key, port, far, String(farPort)] : [far, String(farPort), key, port];
                    const id = wireKey(...ends);
                    const wire = wires.get(id) ?? { ends, sides: new Set(), points: [] };
                    wire.sides.add(dir);
                    if (dir === "out" && dialect.bends) wire.points = dialect.points(entry);
                    wires.set(id, wire);
                };
                for (const [key, item] of items) {
                    for (const dir of ["in", "out"]) {
                        for (const [port, value] of Object.entries(nmObject(item[side[dir]]) ? item[side[dir]] : {})) {
                            ports.get(key)[dir].add(port);
                            for (const entry of nmEntries(value)) if (nmObject(entry)) list(key, dir, port, entry);
                        }
                    }
                }

                const spots = new Map();
                const loose = [];
                for (const [key, item] of items) {
                    const pos = dialect.pos(item);
                    if ([0, 1].every((axis) => Number.isFinite(pos?.[axis]))) spots.set(key, [pos[0], pos[1]]);
                    else loose.push(key);
                }
                const low = Math.max(0, ...[...spots.values()].map((pos) => pos[1] + 160));
                loose.forEach((key, i) => spots.set(key, [(i % NM_COLUMNS) * (NM_NODE[0] + NM_MARGIN), low + Math.floor(i / NM_COLUMNS) * 160]));
                unplaced += loose.length;
                const height = (key) => NM_NODE[1] + 20 * Math.max(ports.get(key).in.size, ports.get(key).out.size);
                const box = [Infinity, Infinity, -Infinity, -Infinity];
                for (const [key, [x, y]] of spots) {
                    box[0] = Math.min(box[0], x);
                    box[1] = Math.min(box[1], y);
                    box[2] = Math.max(box[2], x + NM_NODE[0]);
                    box[3] = Math.max(box[3], y + height(key));
                }
                for (const [x, y] of [...wires.values()].flatMap((wire) => wire.points)) {
                    [box[0], box[1], box[2], box[3]] = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
                }
                if (!items.length) box.splice(0, 4, 0, 0, ...NM_NODE);
                // each module has its own coordinates: below each other here
                const offset = [0, maps.length > 1 ? Math.round(nextY - box[1]) : 0];
                nextY += box[3] - box[1] + 2 * NM_MARGIN + NM_GAP;
                const moved = ([x, y]) => [x + offset[0], y + offset[1]];

                for (const { ends: [from, output, to, input], sides, points } of wires.values()) {
                    if (sides.size < 2) {
                        if (from !== to) oneSided++;
                        if (sides.has("out")) kept.get(to).absent.push(["in", input, from, output]);
                        else kept.get(from).absent.push(["out", output, to, input]);
                    }
                    foreign.edges.push({ from: { node: name.get(from), port: output }, to: { node: name.get(to), port: input }, ...(points.length ? { points: points.map(moved) } : {}) });
                }

                for (const [key, item] of items) {
                    if (!keepSecrets) {
                        const found = Interop._dropSecrets(item.data);
                        if (found.length) secrets.push(`${dialect.type(item)} (${found.join(", ")})`);
                    }
                    const slots = (dir) => [...ports.get(key)[dir]].map((port) => ({ key: port, dir, name: port, type: 0, ...(dir === "in" && dialect.manyIn ? { multi: true } : {}) }));
                    const { outside: gone, absent } = kept.get(key);
                    foreign.nodes.push({ key: name.get(key), type: dialect.type(item), title: dialect.type(item), pos: moved(spots.get(key)),
                        ports: [...slots("in"), ...slots("out")], properties: nmObject(item.data) ? nmCopy(item.data) : {},
                        raw: { seq: seq++, id: key, item, ...(dialect.modules ? { module } : {}), ...(mark === null ? {} : { mark }), ...(offset[1] ? { offset } : {}),
                            ...(gone.size ? { outside: [...gone] } : {}), ...(absent.length ? { absent } : {}) } });
                }
                if (framed) {
                    foreign.groups.push({ key: `file:${module}`, title: (maps.length > 1 ? module : nmText(doc.name, graph.name, module, graph.id)) || dialect.title, color: "#888",
                        bounding: [box[0] - NM_MARGIN, box[1] + offset[1] - 2 * NM_MARGIN, box[2] - box[0] + 2 * NM_MARGIN, box[3] - box[1] + 3 * NM_MARGIN], raw: {} });
                }
            }
            if (framed) {
                dialect.empty(graph);
                if (!keepSecrets) secrets.push(...Interop._dropSecrets(doc));
                foreign.groups[0].raw = { path, doc };
            }
            if (more) issue("warn", "more-graphs", `The text has ${more} more ${dialect.title} graph(s): only ${path} is shown, the others are kept`);
            if (graph.comments?.length) issue("info", "comments-kept", `${graph.comments.length} comment(s) are kept in the file but not shown`);
            if (outside) issue("info", "outside-wires", `${outside} wire end(s) name nodes that are not in the text; they are kept for writing back`);
            if (oneSided) issue("info", "one-sided-wires", `${oneSided} wire(s) are listed at one end only`);
            if (unplaced) issue("info", "no-position", `${unplaced} node(s) have no position and are shown below the others`);
            if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed from ${secrets.join(", ")} (LiteGraph.Interop.KeepSecrets)`);
            return foreign;
        },

        write(foreign, { issue }) {
            const byKey = new Map(foreign.nodes.map((node) => [node.key, node]));
            const isCopy = (node) => node.key !== node.sourceKey;
            const moduleOf = (node) => node.raw.module ?? "";
            const idOf = (node) => (isCopy(node) ? node.key : node.raw.id);
            const files = foreign.groups.filter((group) => group.raw?.doc);
            const items = new Map();

            for (const node of foreign.nodes) {
                const item = nmCopy(node.raw.item);
                if (isCopy(node)) item.id = nmId(node.key, item.id);
                if (nmObject(item.data) || Object.keys(node.properties).length) item.data = node.properties;
                [0, 1].forEach((axis) => {
                    if (node.pos[axis] !== node.original?.[axis]) dialect.place(item, axis, node.pos[axis] - (node.raw.offset?.[axis] ?? 0));
                });
                if (node.retitled) issue("info", "title-left-out", `The title ${node.title} is not written: ${dialect.title} finds a node by its name, ${node.type}`, node.key);
                if (node.disabled) issue("warn", "mode-left-out", `${node.title} is off here; ${dialect.title} has no such state in its files`, node.key);
                items.set(node.key, item);
            }

            const ends = new Map(foreign.nodes.map((node) => [node.key, { in: [], out: [] }]));
            const seen = new Set();
            let bends = 0;
            for (const { from, to, points = [] } of foreign.edges) {
                const [source, target] = [byKey.get(from.node), byKey.get(to.node)];
                if (moduleOf(source) !== moduleOf(target)) {
                    issue("warn", "other-module", `The wire from ${source.title} to ${target.title} is left out: they are in different modules`, target.key);
                    continue;
                }
                const id = wireKey(from.node, from.port, to.node, to.port);
                if (seen.has(id)) continue; // two links here are one wire there
                seen.add(id);
                if (!dialect.bends && points.length) bends++;
                ends.get(from.node).out.push({ port: from.port, node: target, farPort: to.port, points });
                ends.get(to.node).in.push({ port: to.port, node: source, farPort: from.port });
            }
            if (bends) issue("info", "bends-left-out", `The reroutes on ${bends} wire(s) are left out: ${dialect.title} does not store any`);

            for (const node of foreign.nodes) {
                const item = items.get(node.key);
                const outside = new Set(node.raw.outside);
                for (const dir of ["in", "out"]) {
                    const wires = ends.get(node.key)[dir];
                    const used = new Set();
                    /** the wire an entry stands for now: the same node before a copy of it */
                    const wireOf = (port, far, farPort) => {
                        const fits = wires.filter((wire) => wire.port === port && wire.farPort === farPort && wire.node.raw.id === far);
                        const left = fits.filter((wire) => !used.has(wire));
                        return left.find((wire) => idOf(wire.node) === far) ?? left[0] ?? fits[0]; // the last: a wire listed twice
                    };
                    const setBends = (entry, wire) => {
                        if (dir !== "out" || !dialect.bends) return entry;
                        const offset = node.raw.offset ?? [0, 0];
                        const points = wire.points.map((pos) => pos.map((value, axis) => value - offset[axis]));
                        const before = dialect.points(entry);
                        const same = before.length === points.length && before.every((pos, i) => pos.every((value, axis) => nmClose(value, points[i][axis])));
                        return same ? entry : dialect.withPoints(entry, points);
                    };
                    const present = nmObject(item[side[dir]]) ? item[side[dir]] : {};
                    const written = new Map(Object.entries(present).map(([port, value]) => {
                        if (!Array.isArray(value?.connections)) return [port, value];
                        const connections = value.connections.flatMap((entry) => {
                            const farPort = entry?.[dialect.far[dir]];
                            if (entry?.node === undefined || farPort === undefined) return [entry];
                            const far = String(entry.node);
                            if (far === node.raw.id) return [isCopy(node) ? { ...entry, node: nmId(node.key, entry.node) } : entry]; // a wire to itself is not shown here
                            const wire = wireOf(port, far, String(farPort));
                            if (!wire) return outside.has(far) ? [entry] : [];
                            used.add(wire);
                            const id = idOf(wire.node);
                            return [setBends(id === far ? entry : { ...entry, node: nmId(id, entry.node) }, wire)];
                        });
                        return [port, { ...value, connections }];
                    }));
                    for (const wire of wires) {
                        if (used.has(wire) || node.raw.absent?.some(([end, port, far, farPort]) => end === dir && port === wire.port && far === wire.node.raw.id && farPort === wire.farPort)) continue;
                        const value = written.get(wire.port) ?? { connections: [] };
                        const entry = setBends(dialect.entry(dir, items.get(wire.node.key), wire.farPort), wire);
                        written.set(wire.port, { ...value, connections: [...nmEntries(value), entry] });
                    }
                    if (written.size || item[side[dir]] !== undefined) item[side[dir]] = nmObject(item[side[dir]]) || written.size ? Object.fromEntries(written) : item[side[dir]];
                }
            }

            const [file] = files;
            if (files.length > 1) issue("warn", "several-files", `${files.length} files are written as one, with the rest of ${file.title}`);
            const marks = new Set(foreign.nodes.map((node) => node.raw.mark));
            const mark = foreign.nodes[0].raw.mark ?? null;
            if (marks.size > 1) issue("warn", "several-files", `The nodes come from files with different ids: written as ${mark}`);
            const doc = file ? nmCopy(file.raw.doc) : dialect.blank(mark);
            const graph = file && file.raw.path !== null ? doc[file.raw.path] : doc;
            const modules = new Map();
            const inOrder = [...foreign.nodes].sort((a, b) => isCopy(a) - isCopy(b) || a.raw.seq - b.raw.seq);
            for (const node of inOrder) modules.set(moduleOf(node), [...(modules.get(moduleOf(node)) ?? []), [idOf(node), items.get(node.key)]]);
            for (const [module, entries] of modules) dialect.fill(graph, module, Object.fromEntries(entries));
            return JSON.stringify(doc, null, 4);
        },
    };
}

export const reteFormat = nodeMapFormat(reteDialect);
export const drawflowFormat = nodeMapFormat(drawflowDialect);
export const interopReteExtension = interopFormatExtension(reteFormat);
export const interopDrawflowExtension = interopFormatExtension(drawflowFormat);
