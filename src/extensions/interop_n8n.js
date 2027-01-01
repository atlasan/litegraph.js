import { Interop, interopFormatExtension } from "./interop_core.js";

/**
 * n8n workflows: the JSON its editor exports, copies and accepts. Written from exported files and the
 * public documentation; no n8n code is used.
 *
 * - n8n wires nodes by **name**, and expressions name them too (`$('Fetch')`, `$node["Fetch"]`). A
 *   name must be unique. Renaming or copying a node here updates the wires and those expressions.
 * - A file does not say which ports a node has. They come from its wires, from its kind where that is
 *   clear, and are guessed otherwise.
 * - Sticky notes around nodes are groups; the others are notes that show their text.
 * - Everything is kept in `interop.raw`; `parameters` are also in `node.properties`, to edit.
 */

const N8N_SCALE = [1.2, 1.2]; // n8n's nodes are small squares; ours need room for port names
const N8N_NODE = [160, 100];
const N8N_NOTE = [240, 160]; // a sticky note without a size
const N8N_COLUMNS = 5; // nodes without a position
const N8N_COLORS = { 1: "#a92", 2: "#a62", 3: "#a33", 4: "#383", 5: "#279", 6: "#749", 7: "#555" };
const N8N_STICKY = "n8n-nodes-base.stickyNote";
const N8N_STARTS = /(trigger|\.(webhook|start|cron|interval))$/i;
/** what a helper node of an AI agent hands over, by the end of its type */
const N8N_HELPERS = [[/\.lm[A-Z]/, "ai_languageModel"], [/\.memory/, "ai_memory"], [/\.embeddings/, "ai_embedding"], [/\.outputParser/, "ai_outputParser"],
    [/\.document[A-Z]/, "ai_document"], [/\.textSplitter/, "ai_textSplitter"], [/(\.tool[A-Z]|Tool$)/, "ai_tool"]];
const N8N_SECRET_NAME = /^(authorization|proxy-authorization|cookie|x-api-key|x-auth-token)$/i;

const n8nObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const n8nCopy = (value) => JSON.parse(JSON.stringify(value));
const n8nKind = (item) => String(item.type).split(".").at(-1);
const n8nUuid = () => globalThis.crypto?.randomUUID?.() ?? "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
const n8nPort = (type, index) => `${type}:${index}`;
const n8nSplit = (port) => [port.slice(0, port.lastIndexOf(":")), Number(port.slice(port.lastIndexOf(":") + 1))];
/** where an entry of the connections goes: `[node name, port]`; n8n leaves out "main" and 0 in old files */
const n8nEnd = (entry) => (n8nObject(entry) && typeof entry.node === "string" ? [entry.node, n8nPort(entry.type ?? "main", entry.index ?? 0)] : null);
const n8nIsNode = (item) => n8nObject(item) && typeof item.name === "string" && typeof item.type === "string";
const n8nIsWorkflow = (value) => n8nObject(value) && Array.isArray(value.nodes) && value.nodes.length > 0 && value.nodes.every(n8nIsNode) && n8nObject(value.connections)
    && value.nodes.some((item) => "parameters" in item || "typeVersion" in item);
const n8nIsNote = (item) => item.type === N8N_STICKY;
const n8nNoteSize = (item) => ["width", "height"].map((side, axis) => (Number.isFinite(Number(item.parameters?.[side])) && Number(item.parameters?.[side]) > 0 ? Number(item.parameters[side]) : N8N_NOTE[axis]));

/** every output list of a node's connections: `[type, index, entries]` */
function n8nOutputs(connections) {
    return Object.entries(n8nObject(connections) ? connections : {}).flatMap(([type, lists]) => (Array.isArray(lists) ? lists.map((entries, i) => [type, i, Array.isArray(entries) ? entries : []]) : []));
}

/** an expression only points at a value; a text with a literal in front of one does not */
const n8nPointer = (text) => /^=\s*\{\{[^]*\}\}\s*$/.test(text);

/** empties texts that hold a credential, by field name or in `{name, value}` pairs such as headers */
function n8nDropSecrets(value, found = []) {
    if (Array.isArray(value)) value.forEach((entry) => n8nDropSecrets(entry, found));
    else if (n8nObject(value)) {
        const named = typeof value.name === "string" && (Interop._isSecret(value.name) || N8N_SECRET_NAME.test(value.name)) ? value.name : null;
        for (const [key, entry] of Object.entries(value)) {
            if (typeof entry !== "string") n8nDropSecrets(entry, found);
            else if (entry && !n8nPointer(entry) && (Interop._isSecret(key) || (key === "value" && named))) {
                value[key] = "";
                found.push(key === "value" && named ? named : key);
            }
        }
    }
    return found;
}

/** replaces node names in expressions and code: `$('A')`, `$items("A")`, `$node["A"]`, `$node.A` */
function n8nRenameIn(value, names) {
    if (typeof value === "string") {
        if (!value.includes("$")) return value;
        return value.replace(/(\$(?:items)?\(\s*|\$node\[\s*)(["'`])((?:\\.|(?!\2)[^\\])*)\2/g, (all, start, quote, text) => {
            const name = names.get(text.replace(/\\(.)/g, "$1"));
            return name === undefined ? all : `${start}${quote}${name.replace(/\\/g, "\\\\").replaceAll(quote, `\\${quote}`)}${quote}`;
        }).replace(/\$node\.([A-Za-z_$][\w$]*)/g, (all, text) => {
            const name = names.get(text);
            return name === undefined ? all : `$node[${JSON.stringify(name)}]`;
        });
    }
    if (Array.isArray(value)) return value.map((entry) => n8nRenameIn(entry, names));
    if (n8nObject(value)) return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, n8nRenameIn(entry, names)]));
    return value;
}

/** the ports of a node: those its wires use, and those its kind is known or likely to have */
function n8nPorts(item, used) {
    const ports = { in: new Set(used.in), out: new Set(used.out) };
    const kind = n8nKind(item);
    const helper = N8N_HELPERS.find(([test]) => test.test(item.type))?.[1];
    const helps = [...used.out].some((port) => port.startsWith("ai_")) || (helper && !used.in.size && !used.out.size);
    let guessed = false;
    if (n8nIsNote(item)) return { list: [], guessed };
    if (helps) {
        if (!used.out.size) ports.out.add(n8nPort(helper, 0));
    } else {
        const outputs = ["if", "splitInBatches"].includes(kind) ? 2 : 1;
        for (let i = 0; i < outputs; i++) ports.out.add(n8nPort("main", i));
        if (item.onError === "continueErrorOutput" && ![...used.out].some((port) => n8nSplit(port)[1] >= outputs)) ports.out.add(n8nPort("main", outputs));
        if (!N8N_STARTS.test(item.type)) {
            if (!used.in.size) guessed = true;
            ports.in.add("main:0");
            if (kind === "merge") for (let i = 1; i < Math.min(Number(item.parameters?.numberInputs) || 2, 10); i++) ports.in.add(n8nPort("main", i));
            if (kind === "agent") for (const type of ["ai_languageModel", "ai_memory", "ai_tool"]) ports.in.add(n8nPort(type, 0));
        }
    }
    // no gaps: output 2 has an output 1 before it
    for (const dir of ["in", "out"]) {
        const last = Math.max(-1, ...[...ports[dir]].filter((port) => port.startsWith("main:")).map((port) => n8nSplit(port)[1]));
        for (let i = 0; i < Math.min(last, 100); i++) ports[dir].add(n8nPort("main", i));
    }
    const name = (port, dir) => {
        const [type, i] = n8nSplit(port);
        if (type !== "main") return `${type.replace(/^ai_/, "")}${i ? ` ${i + 1}` : ""}`;
        if (dir === "out" && kind === "if" && i < 2) return ["true", "false"][i];
        if (dir === "out" && kind === "splitInBatches" && i < 2 && item.typeVersion >= 3) return ["done", "loop"][i];
        return i || [...ports[dir]].includes("main:1") ? `main ${i + 1}` : "main";
    };
    const rank = (port) => [port.startsWith("main:") ? 0 : 1, n8nSplit(port)];
    const sorted = (dir) => [...ports[dir]].sort((a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1][0].localeCompare(rank(b)[1][0]) || rank(a)[1][1] - rank(b)[1][1]);
    return { guessed, list: ["in", "out"].flatMap((dir) => sorted(dir).map((port) => ({ key: port, dir, name: name(port, dir), type: n8nSplit(port)[0], ...(dir === "in" ? { multi: true } : {}) }))) };
}

export const n8nFormat = {
    id: "n8n",
    title: "n8n",
    color: "#ea4b71",
    support: { import: 2, export: 2 },
    scale: N8N_SCALE,
    /** as n8n names a copy: "Fetch", "Fetch1", "Fetch2" */
    newKey(key, taken) {
        const base = key.replace(/\d+$/, "") || key;
        for (let i = 1; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
    },

    detect: (_text, json) => (Interop._find(json, n8nIsWorkflow) ? 0.95 : 0),

    parse(_text, json, { issue, keepSecrets }) {
        if (json === undefined) throw new Error("the text is not valid JSON");
        const doc = n8nCopy(json);
        const found = Interop._find(doc, n8nIsWorkflow);
        if (!found) throw new Error("there are no nodes and connections in the text");
        const { path, graph, more } = found;
        const { nodes, connections } = graph;
        const foreign = { nodes: [], edges: [], groups: [] };
        const secrets = [];
        const used = new Map(nodes.map((item) => [item.name, { in: new Set(), out: new Set() }]));
        const seen = new Set();
        const rows = Object.keys(connections); // their order is not that of the nodes
        const gone = new Map(); // node -> the missing nodes its wires go to
        let outside = 0;

        for (const [name, lists] of Object.entries(connections)) {
            for (const [type, index, entries] of n8nOutputs(lists)) {
                if (used.has(name)) used.get(name).out.add(n8nPort(type, index));
                for (const end of entries.map(n8nEnd)) {
                    if (!end) continue;
                    if (!used.has(name) || !used.has(end[0])) {
                        outside++;
                        if (used.has(name)) gone.set(name, [...(gone.get(name) ?? []), end[0]]);
                        continue;
                    }
                    used.get(end[0]).in.add(end[1]);
                    const id = JSON.stringify([name, type, index, end]);
                    if (seen.has(id)) continue;
                    seen.add(id);
                    foreign.edges.push({ from: { node: name, port: n8nPort(type, index) }, to: { node: end[0], port: end[1] } });
                }
            }
        }

        const placed = (item) => Array.isArray(item.position) && Number.isFinite(item.position[0]) && Number.isFinite(item.position[1]);
        const spots = nodes.filter(placed);
        const low = spots.length ? spots.reduce((most, item) => Math.max(most, item.position[1]), -Infinity) + 200 : 0;
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        /** a note with the middle of a node on it is a background: here a group */
        const surrounds = (item) => {
            const [x, y] = item.position, [w, h] = n8nNoteSize(item);
            return spots.some((other) => !n8nIsNote(other) && other.position[0] + 48 > x && other.position[0] + 48 < x + w && other.position[1] + 48 > y && other.position[1] + 48 < y + h);
        };
        let guessed = 0, unplaced = 0;
        nodes.forEach((item, seq) => {
            if (!keepSecrets) {
                const names = n8nDropSecrets(item.parameters);
                if (names.length) secrets.push(`${item.name} (${names.join(", ")})`);
            }
            const pos = placed(item) ? [item.position[0], item.position[1]] : [(unplaced % N8N_COLUMNS) * 220, low + Math.floor(unplaced / N8N_COLUMNS) * 160];
            if (!placed(item)) unplaced++;
            const note = n8nIsNote(item);
            const size = note ? n8nNoteSize(item) : N8N_NODE;
            [box[0], box[1], box[2], box[3]] = [Math.min(box[0], pos[0]), Math.min(box[1], pos[1]), Math.max(box[2], pos[0] + size[0]), Math.max(box[3], pos[1] + size[1])];
            const raw = { seq, item, ...(Object.hasOwn(connections, item.name) ? { wires: connections[item.name], row: rows.indexOf(item.name) } : {}), ...(gone.has(item.name) ? { outside: gone.get(item.name) } : {}) };
            const color = note ? N8N_COLORS[item.parameters?.color ?? 1] : undefined;
            const title = note ? Interop._headline(item.parameters?.content) || "Note" : item.name;
            if (note && placed(item) && surrounds(item)) {
                foreign.groups.push({ key: item.name, title, bounding: [...pos, ...size], ...(color ? { color } : {}), raw });
                return;
            }
            const ports = n8nPorts(item, used.get(item.name));
            if (ports.guessed) guessed++;
            foreign.nodes.push({ key: item.name, type: item.type, title, pos, ports: ports.list, properties: n8nObject(item.parameters) ? n8nCopy(item.parameters) : {}, disabled: item.disabled === true, raw,
                ...(note ? { size: size.map((value, axis) => value * N8N_SCALE[axis]), body: "content", ...(color ? { color } : {}) } : {}) });
        });

        const loose = Object.fromEntries(Object.entries(connections).filter(([name]) => !used.has(name)));
        if (path !== null || Object.keys(loose).length || Object.keys(graph).some((key) => key !== "nodes" && key !== "connections")) {
            graph.nodes = null;
            graph.connections = loose;
            if (!keepSecrets) secrets.push(...n8nDropSecrets(doc));
            foreign.groups.unshift({ key: "file:", title: (typeof graph.name === "string" && graph.name) || "n8n workflow", color: "#888",
                bounding: [box[0] - 40, box[1] - 90, box[2] - box[0] + 80, box[3] - box[1] + 130], raw: { path, doc } });
        }
        if (more) issue("warn", "more-graphs", `The text has ${more} more n8n workflow(s): only ${path} is shown, the others are kept`);
        if (outside) issue("info", "outside-wires", `${outside} wire(s) name nodes that are not in the text; they are kept for writing back`);
        if (guessed) issue("info", "guessed-ports", `${guessed} node(s) have no incoming wire, and n8n files do not say which ports a node has: shown with one input`);
        if (unplaced) issue("info", "no-position", `${unplaced} node(s) have no position and are shown below the others`);
        if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed from ${secrets.join(", ")} (LiteGraph.Interop.KeepSecrets)`);
        return foreign;
    },

    write(foreign, { issue }) {
        const files = foreign.groups.filter((group) => group.raw?.doc);
        const members = [...foreign.nodes, ...foreign.groups.filter((group) => group.raw?.item).map((group) => ({ ...group, pos: group.bounding.slice(0, 2), group: true,
            ...([2, 3].some((i) => group.bounding[i] !== group.original?.[i]) ? { resized: group.bounding.slice(2) } : {}) }))];
        const byKey = new Map(members.map((member) => [member.key, member]));
        const isCopy = (member) => member.key !== member.sourceKey;
        const inOrder = [...members].sort((a, b) => isCopy(a) - isCopy(b) || a.raw.seq - b.raw.seq);
        const instances = new Map();
        for (const member of members) instances.set(member.sourceKey, [...(instances.get(member.sourceKey) ?? []), member]);
        const partner = (member, key) => {
            const list = instances.get(key);
            return list?.[Math.min(instances.get(member.sourceKey).indexOf(member), list.length - 1)];
        };

        // names: a title changed here is the new name, as long as no other node has it
        const names = new Map(members.map((member) => [member.key, member.key]));
        const taken = new Set(names.values());
        for (const member of inOrder) {
            if (!member.retitled || n8nIsNote(member.raw.item)) continue;
            const wanted = member.title.trim();
            if (!wanted || wanted === member.key) continue;
            taken.delete(member.key);
            const name = taken.has(wanted) ? n8nFormat.newKey(wanted, taken) : wanted;
            if (name !== wanted) issue("info", "name-changed", `Another node is called ${wanted}, and n8n needs unique names: written as ${name}`, member.key);
            taken.add(name);
            names.set(member.key, name);
        }

        const written = new Map();
        for (const member of members) {
            const item = n8nCopy(member.raw.item);
            const note = n8nIsNote(item);
            item.name = names.get(member.key);
            if (isCopy(member)) for (const key of ["id", "webhookId"]) if (item[key] !== undefined) item[key] = n8nUuid();
            if (!member.group && (n8nObject(item.parameters) || Object.keys(member.properties).length)) item.parameters = member.properties;
            const changed = new Map([...instances.keys()].map((key) => [key, names.get(partner(member, key).key)]).filter(([from, to]) => from !== to));
            if (changed.size && item.parameters) item.parameters = n8nRenameIn(item.parameters, changed);
            if (note && member.retitled) {
                const content = Interop._retitle(item.parameters?.content, member.title);
                if (content === null) issue("info", "title-left-out", `The title ${member.title} is not written: the note has no first line to change`, member.key);
                else item.parameters.content = content;
            }
            if (note && member.resized) item.parameters = { ...item.parameters, width: member.resized[0], height: member.resized[1] };
            if (member.pos.some((value, axis) => value !== member.original?.[axis])) item.position = member.pos;
            if (!member.group) {
                if (member.disabled && item.disabled !== true) item.disabled = true;
                else if (!member.disabled && item.disabled === true) delete item.disabled;
            }
            written.set(member.key, item);
        }

        const connections = new Map();
        const row = (member) => (isCopy(member) ? Infinity : member.raw.row ?? Infinity);
        for (const member of [...inOrder].sort((a, b) => (row(a) === row(b) ? 0 : row(a) - row(b)))) {
            const left = foreign.edges.filter((edge) => edge.from.node === member.key).map((edge) => ({ ...edge, used: false }));
            const before = member.raw.wires;
            const lists = n8nObject(before) ? n8nCopy(before) : {};
            for (const [type, outputs] of Object.entries(lists)) {
                if (!Array.isArray(outputs)) continue;
                lists[type] = outputs.map((entries, index) => (!Array.isArray(entries) ? entries : entries.flatMap((entry) => {
                    const end = n8nEnd(entry);
                    if (!end) return [entry];
                    if (end[0] === member.sourceKey) return [{ ...entry, node: names.get(member.key) }]; // a wire to itself is not shown here
                    const fits = left.filter((edge) => edge.from.port === n8nPort(type, index) && edge.to.port === end[1] && byKey.get(edge.to.node).sourceKey === end[0]);
                    const free = fits.filter((edge) => !edge.used);
                    const edge = free.find((entry) => entry.to.node === end[0]) ?? free[0] ?? fits[0]; // the last: a wire listed twice
                    if (!edge) return member.raw.outside?.includes(end[0]) ? [entry] : [];
                    edge.used = true;
                    return [{ ...entry, node: names.get(edge.to.node) }];
                })));
            }
            for (const edge of left.filter((entry) => !entry.used)) {
                const [type, index] = n8nSplit(edge.from.port);
                const [far, farIndex] = n8nSplit(edge.to.port);
                const outputs = Array.isArray(lists[type]) ? lists[type] : (lists[type] = []);
                while (outputs.length <= index) outputs.push([]);
                (outputs[index] ??= []).push({ node: names.get(edge.to.node), type: far, index: farIndex });
            }
            if (before !== undefined || Object.keys(lists).length) connections.set(names.get(member.key), n8nObject(before) || Object.keys(lists).length ? lists : before);
        }

        const [file] = files;
        if (files.length > 1) issue("warn", "several-files", `${files.length} files are written as one, with the rest of ${file.title}`);
        const { doc, path } = file ? n8nCopy(file.raw) : { doc: { nodes: null, connections: {} }, path: null };
        const graph = path === null ? doc : doc[path];
        graph.nodes = inOrder.map((member) => written.get(member.key));
        graph.connections = Object.fromEntries([...connections, ...Object.entries(graph.connections)]);
        if (n8nObject(graph.pinData)) graph.pinData = Object.fromEntries(Object.entries(graph.pinData).map(([name, data]) => [names.get(name) ?? name, data]));
        return JSON.stringify(doc, null, 2);
    },
};

export const interopN8nExtension = interopFormatExtension(n8nFormat);
