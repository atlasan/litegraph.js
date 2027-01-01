import { Interop, interopFormatExtension } from "./interop_core.js";

/**
 * ComfyUI workflows, versions 0.4 and 1, as nodes that are shown, edited and written back here. Made
 * from exported files, the published workflow documentation and the answer of a server's
 * `/object_info`; no ComfyUI code is used. (`ComfyInterop` in the full bundle is the other way in: it
 * turns a workflow into the graph itself, for hosts that have node classes of the same names.)
 *
 * - A node lists the values of its widgets without their names. The names come from a node list, else
 *   from the node's own inputs, else they are numbered. The order is kept in `interop.raw.names`.
 * - An input that belongs to a widget is shown only when something is wired to it.
 * - Reroutes, floating links and the insides of subgraphs stay in the file and are not shown.
 * - Untouched nodes and links are written back equal and in order.
 */

const CU_VIRTUAL = new Set(["Note", "MarkdownNote", "PrimitiveNode", "Reroute"]); // ComfyUI's editor has them, its server does not
const CU_VALUES = new Set(["INT", "FLOAT", "STRING", "BOOLEAN", "COMBO"]);
const CU_AFTER = ["fixed", "increment", "decrement", "randomize"];
const CU_UPLOADS = ["image_upload", "video_upload", "animated_image_upload", "file_upload"];
const CU_SUMMARY = 12; // values shown in a node
const CU_WIDTH = 270;
const CU_MODES = { ALWAYS: 0, NEVER: 2, BYPASS: 4 };

const cuObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const cuCopy = (value) => JSON.parse(JSON.stringify(value));
const cuList = (value) => (Array.isArray(value) ? value : []);
/** `[x, y]`, or `{0: x, 1: y}` in files that went through typed arrays */
const cuPair = (value) => (value && Number.isFinite(value[0]) && Number.isFinite(value[1]) ? [value[0], value[1]] : null);
const cuType = (type) => (typeof type !== "string" ? (Array.isArray(type) ? "COMBO" : 0) : type === "*" ? 0 : type);
const cuMax = (values) => values.reduce((most, value) => (Number.isFinite(value) && value > most ? value : most), 0);

const cuIsNode = (item) => cuObject(item) && typeof item.type === "string" && (typeof item.id === "number" || typeof item.id === "string") && !("position" in item) && !("data" in item);
const cuIsLink = (link) => (Array.isArray(link) ? link.length >= 5 : cuObject(link) && "origin_id" in link && "target_id" in link);
const cuIsWorkflow = (value) => cuObject(value) && Array.isArray(value.nodes) && value.nodes.length > 0 && value.nodes.every(cuIsNode)
    && Array.isArray(value.links) && value.links.every((link) => link === null || cuIsLink(link));
/** signs of ComfyUI: other programs built on LiteGraph save almost the same file */
const cuIsOwn = (doc) => cuIsWorkflow(doc) && typeof doc.litegraph_version !== "string" && doc.litegraph_modes === undefined
    && (cuObject(doc.state) || cuObject(doc.extra?.ds) || !!doc.extra?.frontendVersion || !!doc.definitions?.subgraphs || Array.isArray(doc.models)
        || doc.nodes.some((node) => node.cnr_id !== undefined || node.properties?.["Node name for S&R"] !== undefined));

const cuReadLink = (link) => (Array.isArray(link) ? { id: link[0], from: link[1], output: link[2], to: link[3], input: link[4] }
    : { id: link.id, from: link.origin_id, output: link.origin_slot, to: link.target_id, input: link.target_slot });
const cuDefinitions = (doc) => cuList(doc?.definitions?.subgraphs).filter(cuObject);

/** the definitions a subgraph node needs: its own, and those used inside */
function cuNeeded(type, known, found = new Map()) {
    const definition = known.get(type);
    if (!definition || found.has(type)) return found;
    found.set(type, definition);
    for (const node of cuList(definition.nodes)) cuNeeded(node?.type, known, found);
    return found;
}

/** the names of a node's values, in their order; null when the file names them itself */
function cuNames(item, entry) {
    const values = item.widgets_values;
    if (!Array.isArray(values)) return cuObject(values) ? null : Object.keys(entry?.fields ?? {});
    const listed = Object.keys(entry?.fields ?? {});
    if (listed.length === values.length) return listed;
    // newer files list an input for each widget; the choice what a seed does next has none
    const own = cuList(item.inputs).filter((input) => typeof input?.widget?.name === "string").map((input) => input.widget.name);
    const full = own.flatMap((name) => (/^(noise_)?seed$/.test(name) ? [name, cuAfter(name)] : [name]));
    for (const names of [own, full]) if (names.length === values.length && new Set(names).size === names.length) return names;
    if (["Note", "MarkdownNote"].includes(item.type) && values.length === 1) return ["text"];
    return values.map((_value, i) => `value ${i + 1}`);
}
const cuAfter = (name) => `${name}: afterwards`;

function cuSettings(item, names) {
    if (names === null) return cuCopy(item.widgets_values);
    return Object.fromEntries(cuList(item.widgets_values).map((value, i) => [names[i], value === undefined ? null : cuCopy(value)]));
}

const cuPorts = (item, wired = new Set()) => [["in", item.inputs], ["out", item.outputs]].flatMap(([dir, slots]) => cuList(slots).flatMap((slot, i) =>
    (!cuObject(slot) || (dir === "in" && slot.widget && !wired.has(String(i))) ? [] : [{ key: String(i), dir, name: String(slot.label ?? slot.localized_name ?? slot.name ?? ""), type: cuType(slot.type) }])));

// ---- a server's list of nodes ----

const cuIsInfo = (value) => cuObject(value) && Object.values(value).length > 0
    && Object.values(value).every((info) => cuObject(info) && cuObject(info.input) && Array.isArray(info.output) && typeof info.name === "string");

/** one input of `/object_info`: `[type, options]`, where the type of a choice may be the list itself */
function cuInput(name, spec, required) {
    const [type, options] = Array.isArray(spec) ? [spec[0], cuObject(spec[1]) ? spec[1] : {}] : [spec, {}];
    const choices = Array.isArray(type) ? type : type === "COMBO" ? cuList(options.options) : null;
    return { name, required, options, choices: choices?.filter((entry) => ["string", "number", "boolean"].includes(typeof entry)) ?? null,
        type: choices ? "COMBO" : String(type), socket: !!options.forceInput || (!choices && !CU_VALUES.has(type)) };
}

/** `/object_info` as a palette. Types that cannot be made correctly from it are left out, with the reason. */
function cuPalette(infos) {
    const made = new Set(Object.values(infos).flatMap((info) => info.output.map((type) => (Array.isArray(type) ? "COMBO" : String(type)))).flatMap((type) => type.split(",")));
    const types = [], problems = [];
    for (const [type, info] of Object.entries(infos)) {
        const inputs = ["required", "optional"].flatMap((group) => {
            const specs = cuObject(info.input[group]) ? info.input[group] : {};
            const order = cuList(info.input_order?.[group]).filter((name) => Object.hasOwn(specs, name));
            return [...order, ...Object.keys(specs).filter((name) => !order.includes(name))].map((name) => cuInput(name, specs[name], group === "required"));
        });
        // a widget of a pack looks like a socket here; a socket nobody can feed is most likely one, and
        // leaving it out would move every value after it
        const strange = inputs.find((input) => input.socket && !CU_VALUES.has(input.type) && input.type !== "*" && !input.type.split(",").some((part) => made.has(part) || CU_VALUES.has(part)));
        const dynamic = inputs.find((input) => /^COMFY_/.test(input.type));
        if (dynamic || strange || inputs.some((input) => /^\d+$/.test(input.name))) {
            problems.push(`${type}: ${dynamic || strange ? `the input ${(dynamic ?? strange).name} (${(dynamic ?? strange).type}) is not a plain socket or value` : "an input is named by a number"}`);
            continue;
        }
        const fields = {};
        for (const { name, options, choices, type: kind } of inputs.filter((input) => !input.socket)) {
            const value = options.default ?? (choices ? choices[0] : { INT: 0, FLOAT: 0, BOOLEAN: false, STRING: "" }[kind]) ?? "";
            fields[name] = { value, ...(choices?.length ? { choices } : {}) };
            const after = options.control_after_generate ?? (kind === "INT" && /^(noise_)?seed$/.test(name));
            if (after) fields[cuAfter(name)] = { value: CU_AFTER.includes(after) ? after : "randomize", choices: CU_AFTER };
            if (after && choices) fields[`${name}: filter`] = { value: "" };
            if (CU_UPLOADS.some((key) => options[key])) fields[`${name}: upload`] = { value: "image" };
        }
        const slots = [...inputs.filter((input) => input.socket).map((input, i) => ({ key: String(i), dir: "in", name: input.name, type: cuType(input.type), ...(input.required ? { required: true } : {}) })),
            ...info.output.map((output, i) => ({ key: String(i), dir: "out", name: String(cuList(info.output_name)[i] || (Array.isArray(output) ? "COMBO" : output)), type: cuType(output) }))];
        types.push({ type, title: info.display_name || type, category: info.category || "other", description: String(info.description ?? "").slice(0, 300), ...(typeof info.python_module === "string" ? { module: info.python_module } : {}),
            inputs: slots.filter((slot) => slot.dir === "in").length, outputs: info.output.length, fields, slots, ...(info.deprecated ? { hidden: true } : {}) });
    }
    return { litegraph_palette: 1, format: "comfyui", sources: [{ name: "ComfyUI /object_info", version: "", license: "see each package" }], types, problems };
}

export const comfyUIFormat = {
    id: "comfyui",
    title: "ComfyUI",
    color: "#2f6fdb",
    support: { import: 2, export: 2 },
    /** LiteGraph opens these files itself: dropped on a normal canvas they are not caught */
    native: true,
    hint: "The nodes of your own ComfyUI: open its address with /object_info at the end, save that page as a file, and load it here.",

    newKey(key, taken) {
        if (key.startsWith("group:")) for (let i = 1; ; i++) if (!taken.has(`group:${i}`)) return `group:${i}`;
        return String(cuMax([...taken].map(Number)) + 1);
    },

    detect: (_text, json) => (Interop._find(json, cuIsOwn) ? 0.95 : 0),

    palette: (json) => (cuIsInfo(json) ? cuPalette(json) : null),

    /** the values in the node, as its widgets would show them */
    summary: (node) => Object.entries(node.properties ?? {}).slice(0, CU_SUMMARY)
        .map(([name, value]) => `${name}: ${(typeof value === "string" ? value : JSON.stringify(value) ?? "").replace(/\s+/g, " ").slice(0, 80)}`).join("\n"),

    /** what ComfyUI refuses: a needed input without a wire, and a model or option it does not have */
    check(item, entry, _has, _lookup, wired) {
        const problems = [];
        for (const slot of entry.slots ?? []) if (slot.required && slot.dir === "in" && !wired(slot.name)) problems.push({ code: "empty-input", message: `nothing is wired to ${slot.name}` });
        for (const [name, field] of Object.entries(entry.fields)) {
            if (field.choices && item[name] !== undefined && !field.choices.includes(item[name]) && !wired(name)) problems.push({ code: "unknown-choice", message: `${name} is ${JSON.stringify(item[name])}, which this ComfyUI does not offer` });
        }
        return problems;
    },

    create(entry, { key, nodes, groups, like }) {
        const names = Object.keys(entry.fields);
        const properties = Object.fromEntries(names.map((name) => [name, cuCopy(entry.fields[name].value ?? null)]));
        const slots = (dir) => (entry.slots ?? []).filter((slot) => slot.dir === dir);
        const near = like(groups[0] ?? nodes[0]);
        const size = [CU_WIDTH, Math.max(slots("in").length, slots("out").length, 1) * 20 + names.length * 24 + 10];
        const type = (slot) => slot.type || "*";
        const item = { id: Number(key), type: entry.type, pos: near.pos, size, flags: {}, order: 0, mode: CU_MODES.ALWAYS,
            inputs: slots("in").map((slot) => ({ name: slot.name, type: type(slot), link: null })), outputs: slots("out").map((slot) => ({ name: slot.name, type: type(slot), links: [] })),
            properties: CU_VIRTUAL.has(entry.type) ? {} : { "Node name for S&R": entry.type }, widgets_values: Object.values(properties) };
        return { key, type: entry.type, title: entry.title, near, pos: near.pos, size, ports: cuPorts(item), properties, raw: { seq: 1e9 + Number(key), item, names } };
    },

    parse(_text, json, { issue, keepSecrets, lookup }) {
        if (json === undefined) throw new Error("the text is not valid JSON");
        const doc = cuCopy(json);
        const found = Interop._find(doc, cuIsWorkflow);
        if (!found) throw new Error("there are no nodes and links in the text");
        const { path, graph, more } = found;
        const { nodes, links } = graph;
        const foreign = { nodes: [], edges: [], groups: [] };
        const secrets = [], loose = [], unnamed = new Set(), strange = new Set();
        const definitions = new Map(cuDefinitions(graph).map((definition) => [definition.id, definition]));
        const items = new Map(nodes.map((item) => [String(item.id), item]));
        const wires = new Map([...items.keys()].map((key) => [key, []]));

        links.forEach((link, seq) => {
            const { from, output, to, input } = link ? cuReadLink(link) : {};
            const [source, target] = [items.get(String(from)), items.get(String(to))];
            if (!source?.outputs?.[output] || !target?.inputs?.[input] || source === target) return void loose.push({ seq, link });
            // an input holds one link: the one it names, when a damaged file lists two
            const held = wires.get(String(to));
            if (held.some((other) => other.to === String(input))) return void loose.push({ seq, link });
            held.push({ seq, link, source: String(from), from: String(output), to: String(input) });
            foreign.edges.push({ from: { node: String(from), port: String(output) }, to: { node: String(to), port: String(input) } });
        });

        const listed = Interop.paletteTypes("comfyui").some((entry) => !entry.sample && !CU_VIRTUAL.has(entry.type));
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        let low = 0, unplaced = 0;
        for (const item of nodes) low = Math.max(low, (cuPair(item.pos)?.[1] ?? 0) + 300);
        nodes.forEach((item, seq) => {
            const key = String(item.id);
            const definition = definitions.get(item.type);
            const entry = lookup?.(item.type);
            if (listed && !entry && !definition && !CU_VIRTUAL.has(item.type)) strange.add(item.type);
            const names = cuNames(item, entry);
            if (names?.[0] === "value 1") unnamed.add(item.type);
            const properties = cuSettings(item, names);
            if (!keepSecrets) {
                const dropped = Interop._dropSecrets(properties, []);
                if (dropped.length) {
                    secrets.push(`${item.title || item.type} (${dropped.join(", ")})`);
                    item.widgets_values = names === null ? cuCopy(properties) : names.map((name) => cuCopy(properties[name]));
                }
                Interop._dropSecrets(item.properties, []);
            }
            const pos = cuPair(item.pos) ?? [(unplaced % 5) * 320, low + Math.floor(unplaced / 5) * 300];
            if (!cuPair(item.pos)) unplaced++;
            const size = cuPair(item.size);
            [box[0], box[1], box[2], box[3]] = [Math.min(box[0], pos[0]), Math.min(box[1], pos[1]), Math.max(box[2], pos[0] + (size?.[0] ?? 200)), Math.max(box[3], pos[1] + (size?.[1] ?? 100))];
            const needed = definition ? [...cuNeeded(item.type, definitions).values()] : [];
            const incoming = wires.get(key);
            foreign.nodes.push({ key, type: item.type, title: String(item.title || definition?.name || entry?.title || item.type), pos, ...(size ? { size } : {}), ...(typeof item.color === "string" ? { color: item.color } : {}),
                ports: cuPorts(item, new Set(incoming.map((wire) => wire.to))), properties, disabled: item.mode === CU_MODES.NEVER, bypassed: item.mode === CU_MODES.BYPASS,
                raw: { seq, item, names, ...(incoming.length ? { wires: incoming } : {}), ...(needed.length ? { definitions: cuCopy(needed) } : {}) } });
        });
        cuList(graph.groups).forEach((group, seq) => {
            const bounding = cuList(group?.bounding);
            if (bounding.length !== 4 || !bounding.every(Number.isFinite)) return;
            foreign.groups.push({ key: `group:${seq + 1}`, title: String(group.title ?? ""), bounding: [...bounding], ...(typeof group.color === "string" ? { color: group.color } : {}), raw: { seq, group } });
        });

        const bends = cuList(graph.reroutes ?? graph.extra?.reroutes).length;
        const floating = cuList(graph.floatingLinks ?? graph.extra?.floatingLinks).length;
        graph.nodes = null;
        graph.links = null;
        const groupsRead = foreign.groups.length;
        if (groupsRead) graph.groups = cuList(graph.groups).map((group, seq) => (foreign.groups.some((entry) => entry.raw.seq === seq) ? null : group));
        foreign.groups.unshift({ key: "file", title: "ComfyUI workflow", color: "#888", bounding: [box[0] - 40, box[1] - 90, box[2] - box[0] + 80, box[3] - box[1] + 130],
            raw: { path, doc, ...(loose.length ? { loose } : {}) } });

        if (more) issue("warn", "more-graphs", `The text has ${more} more workflow(s): only ${path} is shown, the others are kept`);
        if (loose.length) issue("info", "outside-wires", `${loose.length} link(s) do not fit the nodes in the text; they are kept but not shown`);
        if (bends || floating) issue("info", "reroutes-kept", `${bends} reroute(s) and ${floating} loose link(s) are kept but not shown: moved nodes leave them where they are`);
        if (definitions.size) issue("info", "subgraphs-kept", `${definitions.size} subgraph definition(s) are kept; their insides are not shown`);
        if (unplaced) issue("info", "no-position", `${unplaced} node(s) have no position and are shown below the others`);
        if (unnamed.size) issue("info", "unnamed-values", `Settings of ${[...unnamed].slice(0, 5).join(", ")}${unnamed.size > 5 ? ` and ${unnamed.size - 5} more types` : ""} are numbered: the file does not name them. A node list of this ComfyUI does`);
        if (strange.size) issue("info", "unknown-types", `Not in a loaded node list: ${[...strange].slice(0, 10).join(", ")}${strange.size > 10 ? ` and ${strange.size - 10} more` : ""}. They are kept as they are`);
        if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed from ${secrets.join(", ")} (LiteGraph.Interop.KeepSecrets)`);
        return foreign;
    },

    write(foreign, { issue, lookup }) {
        const files = foreign.groups.filter((group) => group.raw?.doc);
        const [file] = files;
        if (files.length > 1) issue("warn", "several-files", `${files.length} files are written as one, with the rest of ${file.title}`);
        const { doc, path, loose = [] } = file ? cuCopy(file.raw) : { path: null, doc: { last_node_id: 0, last_link_id: 0, nodes: null, links: null, groups: [], config: {}, extra: {}, version: 0.4 } };
        const graph = path === null ? doc : doc[path];
        const first = graph.version === 1;
        const isCopy = (member) => member.key !== member.sourceKey;
        // several files number their nodes alike: only the first keeps its order and its links
        const rank = (member) => member.raw.seq + (isCopy(member) ? 2e9 : 0);
        const members = [...foreign.nodes].sort((a, b) => rank(a) - rank(b));
        const byKey = new Map(members.map((member) => [member.key, member]));
        const written = new Map(members.map((member) => {
            const item = cuCopy(member.raw.item);
            if (isCopy(member)) item.id = Number(member.key);
            return [member.key, item];
        }));

        // links: untouched ones as they were, the others with new numbers
        const kept = [], fresh = [];
        for (const edge of foreign.edges) {
            const target = byKey.get(edge.to.node);
            const old = isCopy(target) || isCopy(byKey.get(edge.from.node)) ? null
                : cuList(target.raw.wires).find((wire) => wire.source === edge.from.node && wire.from === edge.from.port && wire.to === edge.to.port);
            if (old) kept.push({ ...old, edge });
            else fresh.push(edge);
        }
        const used = new Set();
        const oldLinks = [...loose, ...kept].sort((a, b) => a.seq - b.seq).filter((entry) => {
            const id = entry.link && cuReadLink(entry.link).id;
            if (!entry.link || !used.has(id)) {
                used.add(id);
                return true;
            }
            if (entry.edge) fresh.push(entry.edge); // the number is taken by a link of another file
            return false;
        });
        let next = Math.max(graph.last_link_id ?? 0, graph.state?.lastLinkId ?? 0, cuMax([...used]));
        const newLinks = fresh.map((edge) => {
            const [source, target] = [written.get(edge.from.node), written.get(edge.to.node)];
            const type = source.outputs[Number(edge.from.port)]?.type ?? "*";
            const [output, input, id] = [Number(edge.from.port), Number(edge.to.port), ++next];
            return { edge, link: first ? { id, origin_id: source.id, origin_slot: output, target_id: target.id, target_slot: input, type } : [id, source.id, output, target.id, input, type] };
        });
        const links = [...oldLinks, ...newLinks].map((entry) => entry.link);
        const numbers = new Set(links.filter(Boolean).map((link) => cuReadLink(link).id));
        const looseIds = new Set(loose.filter((entry) => entry.link).map((entry) => cuReadLink(entry.link).id));

        const incoming = new Map(), outgoing = new Map();
        for (const { edge, link } of [...oldLinks, ...newLinks]) {
            if (!edge) continue;
            const { id } = cuReadLink(link);
            incoming.set(`${edge.to.node} ${edge.to.port}`, id);
            const from = `${edge.from.node} ${edge.from.port}`;
            outgoing.set(from, [...(outgoing.get(from) ?? []), id]);
        }
        const definitions = new Map(cuDefinitions(graph).map((definition) => [definition.id, definition]));
        for (const member of members) {
            const item = written.get(member.key);
            const { names } = member.raw;
            cuList(item.inputs).forEach((input, i) => {
                const id = incoming.get(`${member.key} ${i}`) ?? (!isCopy(member) && looseIds.has(input?.link) ? input.link : null);
                if (input && (input.link ?? null) !== id) input.link = id;
            });
            cuList(item.outputs).forEach((output, i) => {
                if (!output) return;
                const ids = outgoing.get(`${member.key} ${i}`) ?? [];
                const old = cuList(output.links);
                const now = [...old.filter((id) => ids.includes(id) || (!isCopy(member) && looseIds.has(id))), ...ids.filter((id) => !old.includes(id))];
                if (now.length !== old.length || now.some((id, at) => id !== old[at])) output.links = now;
            });
            if (member.retitled) item.title = member.title;
            if (member.pos.some((value, axis) => value !== member.original?.[axis])) item.pos = member.pos;
            if (member.resized) item.size = member.resized;
            if (member.bypassed) item.mode = CU_MODES.BYPASS;
            else if (member.disabled) item.mode = CU_MODES.NEVER;
            else if ([CU_MODES.NEVER, CU_MODES.BYPASS].includes(item.mode)) item.mode = CU_MODES.ALWAYS;
            const before = cuSettings(item, names);
            for (const [name, value] of Object.entries(member.properties)) {
                if (JSON.stringify(before[name]) === JSON.stringify(value)) continue;
                if (names === null) item.widgets_values[name] = value;
                else if (names.includes(name)) (Array.isArray(item.widgets_values) ? item.widgets_values : (item.widgets_values = []))[names.indexOf(name)] = value;
                else issue("info", "setting-left-out", `${member.title}: ${name} is not a value of this node and is not written`, member.key);
            }
            const secret = Object.entries(member.properties).filter(([name, value]) => typeof value === "string" && value && Interop._isSecret(name)).map(([name]) => name);
            if (secret.length) issue("warn", "secrets-included", `${member.title}: the text contains credentials (${secret.join(", ")}): look before you share it`, member.key);
            for (const definition of cuList(member.raw.definitions)) if (!definitions.has(definition.id)) definitions.set(definition.id, definition);
            const entry = lookup?.(item.type);
            const wired = (name) => cuList(item.inputs).some((input) => input?.name === name && input.link != null);
            for (const { code, message } of entry ? comfyUIFormat.check(member.properties, entry, null, lookup, wired) : []) issue("warn", code, `${member.title}: ${message}`, member.key);
        }

        graph.nodes = members.map((member) => written.get(member.key));
        graph.links = links;
        const groups = foreign.groups.filter((group) => group.raw?.group).sort((a, b) => rank(a) - rank(b));
        const rest = cuList(graph.groups).filter(Boolean);
        if (groups.length || rest.length || graph.groups) {
            graph.groups = [...groups.map((group) => {
                const item = cuCopy(group.raw.group);
                if (group.retitled) item.title = group.title;
                if (group.bounding.some((value, i) => value !== group.original?.[i])) item.bounding = group.bounding;
                return item;
            }), ...rest];
            const ids = new Set();
            for (const group of graph.groups) { // a copied group needs its own number
                if (!Number.isFinite(group.id)) continue;
                if (ids.has(group.id)) group.id = cuMax(graph.groups.map((entry) => entry.id)) + 1;
                ids.add(group.id);
            }
        }
        if (definitions.size > cuDefinitions(graph).length) graph.definitions = { ...graph.definitions, subgraphs: [...definitions.values()] };
        const lastNode = cuMax(graph.nodes.map((item) => item.id));
        if (first && cuObject(graph.state)) {
            graph.state.lastNodeId = Math.max(graph.state.lastNodeId ?? 0, lastNode);
            graph.state.lastLinkId = Math.max(graph.state.lastLinkId ?? 0, next);
            graph.state.lastGroupId = Math.max(graph.state.lastGroupId ?? 0, cuMax(cuList(graph.groups).map((group) => group.id)));
        } else {
            graph.last_node_id = Math.max(graph.last_node_id ?? 0, lastNode);
            graph.last_link_id = Math.max(graph.last_link_id ?? 0, next);
        }
        cuPruneReroutes(graph, numbers);
        return JSON.stringify(doc, null, 2);
    },
};

/** reroutes of links that are gone */
function cuPruneReroutes(graph, numbers) {
    const extensions = graph.extra?.linkExtensions;
    if (Array.isArray(extensions) && extensions.some((entry) => !numbers.has(entry?.id))) graph.extra.linkExtensions = extensions.filter((entry) => numbers.has(entry?.id));
    const holder = Array.isArray(graph.reroutes) ? graph : graph.extra;
    if (!Array.isArray(holder?.reroutes)) return;
    let changed = false;
    for (const reroute of holder.reroutes) {
        if (!Array.isArray(reroute?.linkIds) || reroute.linkIds.every((id) => numbers.has(id))) continue;
        reroute.linkIds = reroute.linkIds.filter((id) => numbers.has(id));
        changed = true;
    }
    while (changed) { // a point without links stays only while another one hangs on it or a loose link ends there
        const parents = new Set(holder.reroutes.map((reroute) => reroute?.parentId));
        const left = holder.reroutes.filter((reroute) => !Array.isArray(reroute?.linkIds) || reroute.linkIds.length || reroute.floating || parents.has(reroute.id));
        changed = left.length < holder.reroutes.length;
        holder.reroutes = left;
    }
}

export const interopComfyUIExtension = interopFormatExtension(comfyUIFormat);
