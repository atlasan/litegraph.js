import { LiteGraph } from "../litegraph.js";

/**
 * Graphs of other node editors: read their text, show it, and write it back.
 *
 * - A **format** (`Interop.registerFormat`) turns text into a *foreign graph* and back. Formats are
 *   pure functions: no canvas, no DOM. They live in their own modules (interop_unreal.js, …).
 * - A **foreign graph** is an in-memory description, never saved:
 *   `{nodes, edges, groups}` with
 *   node `{key, type, title, pos, size?, color?, body?, ports, properties?, raw?, disabled?, reroute?}`
 *   (`body`: the property whose text is shown in the node),
 *   port `{key, dir: "in"|"out", name, type, label?, multi?}`,
 *   edge `{from: {node, port}, to: {node, port}, points?: [[x, y], …]}` (bends, from source to target) and
 *   group `{key, title, bounding, color?, raw?}`. `raw` is the format's own: it comes back to `write`.
 * - In the graph, a foreign node is one registered type per format (`interop/<format>`), whatever the
 *   other editor calls it. Its original data is in `node.interop`, saved with the document. It never
 *   executes. A document opened without this extension keeps these nodes as missing-type placeholders.
 * - A LiteGraph input holds one link. Where the other editor allows several, the node gets one slot
 *   per wire, all with the same `interop_port`.
 *
 * - A **palette** (`Interop.addPalette`) is a host's list of nodes as plain data, made by
 *   tools/palette.mjs. With one, nodes of that host can be created here (`Interop.create`), and a
 *   text that does not state its ports is read with the right ones.
 * - An entry of a palette may be a **sample** (`Interop.keep`): nodes someone kept, as text of their
 *   own editor. Creating it reads that text again, so it works for every format.
 *
 * Text from outside is untrusted: it is bounded, validated by the graph loader with only the
 * format's node type allowed, never evaluated and never rendered as HTML.
 */

const INTEROP_KEEP_SECRETS = "LiteGraph.Interop.KeepSecrets";
const INTEROP_PASTE = "LiteGraph.Interop.PasteDetection";
const INTEROP_COPY = "LiteGraph.Interop.CopyToSystemClipboard";
const INTEROP_COPY_HOST = "LiteGraph.Interop.CopyAsHost";
const INTEROP_LOOK = "LiteGraph.Interop.HostLook";
const INTEROP_DROP = "LiteGraph.Interop.FileDrop";
const INTEROP_PASTE_WAIT = 500; // ms for the browser's paste event before our own clipboard is pasted
const INTEROP_TYPE = "interop/";
const INTEROP_LIKELY = 0.5; // the least detection score that counts as recognised
const INTEROP_MAX_ISSUES = 200;
const INTEROP_MAX_TYPES = 5000; // of one palette
const INTEROP_MAX_PORTS = 100;
const INTEROP_MAX_SAMPLE = 1048576; // characters of a kept node
const INTEROP_ACCENT = 4; // width of the colour strip on a node
const INTEROP_BODY_TEXT = 4000; // characters of a note that are looked at to show it
const INTEROP_BODY_LINE = 16;
const INTEROP_BODY_SCALE = 0.4; // below this zoom a note's text is not drawn
const INTEROP_OFF = "rgba(20, 20, 20, 0.55)"; // laid over a node that is switched off
const INTEROP_BYPASSED = "rgba(150, 60, 200, 0.25)";
const INTEROP_SECRET = /(^token|api[-_]?key|password|passwd|secret|(access|auth|bearer|refresh)[-_]?token|private[-_]?key|credentials?)$/i;

const interopFormats = new Map();
const interopPanels = new WeakMap();
const interopPalettes = []; // {format, types: Map(type -> entry)}, the newest last
const interopListeners = new Set(); // called when formats or palettes change
let interopRevision = 0; // of the formats and palettes, for what nodes remember of them
const interopChanged = () => {
    interopRevision++;
    interopListeners.forEach((listener) => listener());
};

/** by title, so turning a format off and on does not move it */
const interopSorted = () => [...interopFormats.values()].sort((a, b) => a.title.localeCompare(b.title));
const interopPlain = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const interopIssue = (level, code, message, node) => ({ level, code, message, ...(node !== undefined ? { node } : {}) });

/** one entry of a palette, checked and copied; throws with the reason */
function interopPaletteEntry(entry, at) {
    const text = (value) => (typeof value === "string" ? value : "");
    if (!interopPlain(entry) || !text(entry.type)) throw new TypeError(`palette entry ${at} needs a type`);
    const count = (key) => {
        const value = entry[key] ?? 0;
        if (!Number.isInteger(value) || value < 0 || value > INTEROP_MAX_PORTS) throw new TypeError(`palette entry ${entry.type}: ${key} must be a whole number up to ${INTEROP_MAX_PORTS}`);
        return value;
    };
    const fields = {};
    for (const [name, field] of Object.entries(interopPlain(entry.fields) ? entry.fields : {})) {
        if (name === "__proto__" || !interopPlain(field)) continue;
        fields[name] = { ...("value" in field ? { value: LiteGraph.cloneObject(field.value) } : {}), ...(text(field.ref) ? { ref: field.ref } : {}), ...(field.required === true ? { required: true } : {}), ...(field.optional === true ? { optional: true } : {}),
            ...(Array.isArray(field.choices) ? { choices: field.choices.filter((choice) => ["string", "number", "boolean"].includes(typeof choice)) } : {}) };
    }
    const sample = text(entry.sample);
    if (sample.length > INTEROP_MAX_SAMPLE) throw new RangeError(`palette entry ${entry.type}: the sample is longer than ${INTEROP_MAX_SAMPLE} characters`);
    const slots = (list) => list.filter((port) => interopPlain(port) && ["in", "out"].includes(port.dir) && typeof port.key === "string")
        .map((port) => ({ key: port.key, dir: port.dir, name: text(port.name), type: typeof port.type === "number" ? port.type : text(port.type), ...(text(port.label) ? { label: port.label } : {}), ...(port.multi === true ? { multi: true } : {}), ...(port.required === true ? { required: true } : {}) }));
    const ports = {};
    for (const [key, list] of Object.entries(sample && interopPlain(entry.ports) ? entry.ports : {})) {
        if (key === "__proto__" || !Array.isArray(list) || list.length > INTEROP_MAX_PORTS * 2) continue;
        ports[key] = slots(list);
    }
    return { id: text(entry.id) || entry.type, ...(sample ? { sample, ports } : {}), type: entry.type, title: text(entry.title) || entry.type, category: text(entry.category) || "other", description: text(entry.description), color: text(entry.color),
        inputs: count("inputs"), outputs: count("outputs"), config: entry.config === true, ...(entry.hidden === true ? { hidden: true } : {}), fields, ...(Array.isArray(entry.slots) ? { slots: slots(entry.slots.slice(0, INTEROP_MAX_PORTS * 2)) } : {}),
        credentials: Array.isArray(entry.credentials) ? entry.credentials.filter((name) => typeof name === "string") : [] };
}

/** the width of a node whose editor stores none; Node-RED draws at least 100 */
const INTEROP_MIN_WIDTH = 110;

const interopLookup = (id) => (type) => Interop.paletteType(id, type);

/** what is drawn on a node for its own editor: a colour, and what is missing. Remembered until something changes. */
function interopLook(format, node) {
    const version = node.graph?._version;
    const cached = node._interop_look;
    if (cached && cached.version === version && cached.revision === interopRevision) return cached;
    const entry = Interop.paletteType(format.id, node.interop.type);
    const problems = entry && node.graph && format.check ? format.check({ ...node.interop.raw?.data, ...node.properties }, entry, (key) => node.graph._nodes.some((other) => other.interop?.key === key), interopLookup(format.id),
        (name) => !!node.inputs?.some((input) => input.name === name && input.link != null)) : [];
    return (node._interop_look = { version, revision: interopRevision, color: entry?.color || format.color || "", config: !!entry?.config, problems, summary: format.summary?.(node) ?? "" });
}

/** collects report lines; past the limit it only counts */
function interopReporter(issues) {
    return (level, code, message, node) => {
        if (issues.length < INTEROP_MAX_ISSUES) issues.push(interopIssue(level, code, message, node));
        else if (issues.length === INTEROP_MAX_ISSUES) issues.push(interopIssue("info", "more-issues", "More issues are not listed"));
    };
}

/** the lines of a text that fit a box; words longer than a line are cut */
function interopWrap(ctx, text, width, limit) {
    const lines = [];
    for (const paragraph of text.slice(0, INTEROP_BODY_TEXT).split("\n")) {
        let line = "";
        for (let word of paragraph.trimEnd().split(" ")) {
            const next = line ? `${line} ${word}` : word;
            if (ctx.measureText(next).width <= width) {
                line = next;
                continue;
            }
            if (line) lines.push(line);
            if (lines.length >= limit) return lines;
            while (word.length > 1 && ctx.measureText(word).width > width) word = word.slice(0, Math.floor(word.length * 0.8));
            line = word;
        }
        lines.push(line);
        if (lines.length >= limit) break;
    }
    return lines.slice(0, limit);
}

/** the node class of one format; made on registration, when LGraphNode exists */
function interopNodeClass(format) {
    return class InteropNode extends LiteGraph.LGraphNode {
        static title = format.title;
        static desc = `A node of another editor (${format.title}), kept as it was. It does not run.`;
        static skip_list = true;
        static preserveSlotIndices = true; // slots are the document's, and names repeat

        constructor(title) {
            super(title);
            this.interop = {};
        }

        onConfigure(info) {
            this.interop = interopPlain(info.interop) ? LiteGraph.cloneObject(info.interop) : {};
            if (info.size) return;
            const [width, height] = this.computeSize();
            this.setSize([Math.max(width, INTEROP_MIN_WIDTH), height]); // other editors have no very narrow nodes
        }

        onSerialize(o) {
            o.interop = LiteGraph.cloneObject(this.interop);
        }

        /** an edited setting can change the ports; loading a document (no previous value) does not */
        onPropertyChanged(name, value, ...previous) {
            if (previous.length) format.changed?.(this, name, value);
        }

        /** the other editor's colour as a strip on the left, and a mark when a needed setting is missing */
        _drawLook(ctx) {
            if (!LiteGraph.settings.get(INTEROP_LOOK)) return;
            const { color, problems, config } = interopLook(format, this);
            const title = LiteGraph.NODE_TITLE_HEIGHT;
            const collapsed = this.flags?.collapsed;
            const width = collapsed ? this._collapsed_width ?? LiteGraph.NODE_COLLAPSED_WIDTH : this.size[0];
            ctx.save();
            const veil = this.mode === LiteGraph.BYPASS ? INTEROP_BYPASSED : this.mode === LiteGraph.NEVER ? INTEROP_OFF : null;
            if (veil) {
                ctx.fillStyle = veil;
                ctx.fillRect(0, -title, width, collapsed ? title : this.size[1] + title);
            }
            if (color) {
                ctx.fillStyle = color;
                ctx.fillRect(0, -title + 6, INTEROP_ACCENT, collapsed ? title - 12 : this.size[1] + title - 12);
            }
            if (problems.length) {
                const [x, y] = [width - 12, -title + 5];
                ctx.fillStyle = "#e3b45a";
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x + 5, y + 9);
                ctx.lineTo(x - 5, y + 9);
                ctx.closePath();
                ctx.fill();
            }
            if (config && !collapsed && !this.inputs?.length && !this.outputs?.length) {
                ctx.font = `${LiteGraph.NODE_SUBTEXT_SIZE}px Arial`;
                ctx.textAlign = "left";
                ctx.fillStyle = "#999";
                ctx.fillText("configuration", 12, Math.min(18, this.size[1] - 6));
            }
            ctx.restore();
        }

        /** the look, and the text of a note or card, plain, in the space under the slots */
        onDrawForeground(ctx, canvas) {
            this._drawLook(ctx);
            const { body } = this.interop;
            const text = body ? this.properties?.[body] : format.summary && interopLook(format, this).summary;
            if (typeof text !== "string" || !text || this.flags?.collapsed || canvas.ds.scale < INTEROP_BODY_SCALE) return;
            const top = Math.max(this.inputs?.length ?? 0, this.outputs?.length ?? 0) * LiteGraph.NODE_SLOT_HEIGHT + 6;
            const [width, height] = [this.size[0] - 20, this.size[1] - top - 4];
            const limit = Math.floor(height / INTEROP_BODY_LINE);
            if (limit < 1 || width < 20) return;
            ctx.save();
            ctx.font = `${LiteGraph.NODE_SUBTEXT_SIZE}px Arial`;
            ctx.textAlign = "left";
            ctx.fillStyle = LiteGraph.NODE_TEXT_COLOR;
            const cached = this._interop_lines;
            if (!cached || cached.text !== text || cached.width !== width || cached.limit !== limit) this._interop_lines = { text, width, limit, lines: interopWrap(ctx, text, width, limit) };
            this._interop_lines.lines.forEach((line, i) => ctx.fillText(line, 10, top + (i + 0.75) * INTEROP_BODY_LINE));
            ctx.restore();
        }

        /** a wire dropped on a used port that takes several goes to a free slot of the same port */
        onBeforeConnectInput(slot) {
            const input = this.inputs?.[slot];
            if (!input?.interop_multi || input.link == null) return undefined;
            const free = this.inputs.findIndex((other) => other.interop_port === input.interop_port && other.link == null);
            if (free !== -1) return free;
            const { name, type, label, interop_port } = input;
            this.addInput(name, type, { label, interop_port, interop_multi: true });
            return this.inputs.length - 1;
        }
    };
}

/**
 * Places for nodes whose file has none: a column further than the last node that feeds them, and a
 * node nothing feeds right before the first one it feeds.
 * @param {string[]} keys
 * @param {Array<{from: {node: string}, to: {node: string}}>} edges - those to other nodes are ignored
 * @param {{top?: number, width: number, height: (key: string) => number}} options - of a column, and of a node with its gap
 * @returns {Map<string, [number, number]>}
 */
export function interopLayout(keys, edges, { top = 0, width, height }) {
    const targets = new Map(keys.map((key) => [key, []]));
    const waits = new Map(keys.map((key) => [key, 0]));
    for (const { from, to } of edges) {
        if (!targets.has(from.node) || !targets.has(to.node)) continue;
        targets.get(from.node).push(to.node);
        waits.set(to.node, waits.get(to.node) + 1);
    }
    const column = new Map();
    const done = new Set();
    const ready = keys.filter((key) => waits.get(key) === 0);
    const starts = [...ready];
    for (let next = 0, at = 0; done.size < keys.length; next++) {
        let key = ready[next];
        if (key === undefined) { // only rings are left: open one at its first node
            while (done.has(keys[at])) at++;
            ready.push(key = keys[at]);
        }
        if (done.has(key)) continue;
        done.add(key);
        for (const target of targets.get(key)) {
            if (done.has(target)) continue;
            column.set(target, Math.max(column.get(target) ?? 0, (column.get(key) ?? 0) + 1));
            waits.set(target, waits.get(target) - 1);
            if (waits.get(target) === 0) ready.push(target);
        }
    }
    for (const key of starts) {
        const first = targets.get(key).reduce((least, target) => Math.min(least, column.get(target) ?? 0), Infinity);
        if (first !== Infinity) column.set(key, Math.max(0, first - 1));
    }
    const rows = new Map();
    return new Map(keys.map((key) => {
        const x = column.get(key) ?? 0;
        const y = rows.get(x) ?? 0;
        rows.set(x, y + height(key));
        return [key, [x * width, top + y]];
    }));
}

/** the type both ends of a wire accept: a foreign wire is never refused by our type check */
function interopWidenTypes(output, input) {
    if (LiteGraph.isValidConnection(output.type, input.type)) return;
    const flow = (type) => type === LiteGraph.EVENT;
    if (flow(output.type) || flow(input.type)) input.type = output.type;
    else input.type = `${input.type},${output.type}`;
}

/**
 * Foreign graph -> a LiteGraph document (validated by the caller) and the wires as fragment entries.
 * Wires through `reroute` nodes with one source become links with reroute points.
 */
function interopBuild(format, foreign, report) {
    const byKey = new Map();
    for (const node of foreign.nodes) {
        if (byKey.has(node.key)) report("warn", "duplicate-node", `Two nodes are called ${node.key}; the second is left out`, node.key);
        else byKey.set(node.key, node);
    }
    const incoming = new Map();
    const outgoing = new Set();
    const edges = foreign.edges.filter((edge) => byKey.has(edge.from.node) && byKey.has(edge.to.node));
    for (const edge of edges) {
        incoming.set(edge.to.node, [...(incoming.get(edge.to.node) ?? []), edge]);
        outgoing.add(edge.from.node);
    }
    // reroute points: exactly one wire in, at least one out, and not part of a ring
    const points = new Map([...byKey.values()].filter((node) => node.reroute && incoming.get(node.key)?.length === 1 && outgoing.has(node.key))
        .map((node) => [node.key, node]));
    const inRing = (key) => {
        const seen = new Set();
        for (let at = key; points.has(at); at = incoming.get(at)[0].from.node) {
            if (seen.has(at)) return true;
            seen.add(at);
        }
        return false;
    };
    for (const key of [...points.keys()].filter(inRing)) points.delete(key);

    const scale = format.scale ?? [1, 1];
    const nodes = [];
    const index = new Map(); // key -> {at, in: Map(port -> slots), out: Map(port -> slot), used}
    for (const node of byKey.values()) {
        if (points.has(node.key)) continue;
        const slots = { inputs: [], outputs: [] };
        const place = { at: nodes.length, in: new Map(), out: new Map(), node };
        for (const port of node.ports ?? []) {
            const list = port.dir === "in" ? slots.inputs : slots.outputs;
            const slot = { name: String(port.name ?? ""), type: port.type ?? 0, ...(port.label ? { label: port.label } : {}), interop_port: port.key };
            if (port.dir === "in") {
                if (port.multi) slot.interop_multi = true;
                place.in.set(port.key, [list.length]);
                list.push({ ...slot, link: null });
            } else {
                place.out.set(port.key, list.length);
                list.push({ ...slot, links: null });
            }
        }
        const pos = [node.pos[0] * scale[0], node.pos[1] * scale[1]];
        nodes.push({
            id: nodes.length + 1, type: INTEROP_TYPE + format.id, title: String(node.title || node.type), pos,
            ...(node.size ? { size: [...node.size] } : {}), ...(node.color ? { color: node.color } : {}),
            flags: {}, order: nodes.length, mode: node.bypassed ? LiteGraph.BYPASS : node.disabled ? LiteGraph.NEVER : LiteGraph.ALWAYS,
            inputs: slots.inputs, outputs: slots.outputs, properties: node.properties ?? {},
            interop: { type: node.type, key: node.key, title: String(node.title || node.type), pos: [...node.pos], at: pos,
                ...(node.size ? { size: [...node.size] } : {}), ...(node.body ? { body: node.body } : {}),
                ...(node.raw !== undefined ? { raw: node.raw } : {}) },
        });
        index.set(node.key, place);
    }

    const wires = [];
    const links = [];
    let bends = 0;
    for (const edge of edges) {
        if (points.has(edge.to.node)) continue;
        const chain = [];
        let from = edge.from;
        while (points.has(from.node)) {
            const point = points.get(from.node);
            chain.unshift({ id: point.key, pos: [point.pos[0] * scale[0], point.pos[1] * scale[1]] });
            from = incoming.get(from.node)[0].from;
        }
        const origin = index.get(from.node);
        const target = index.get(edge.to.node);
        const outSlot = origin.out.get(from.port);
        const inSlots = target.in.get(edge.to.port);
        if (outSlot === undefined || !inSlots) {
            report("warn", "missing-port", `A wire names a port that is not there (${from.node} → ${edge.to.node})`, edge.to.node);
            continue;
        }
        if (origin === target) { // a LiteGraph node cannot link to itself: kept in the data only
            report("warn", "self-wire", `${origin.node.title} is wired to itself: the wire is kept in the data but not shown`, from.node);
            continue;
        }
        const inputs = nodes[target.at].inputs;
        let slot = inSlots.find((i) => inputs[i].link === null);
        if (slot === undefined) {
            slot = inputs.length;
            const { interop_points: _points, ...port } = inputs[inSlots[0]];
            inputs.push({ ...port, interop_multi: true, link: null });
            inSlots.push(slot);
        }
        const output = nodes[origin.at].outputs[outSlot];
        interopWidenTypes(output, inputs[slot]);
        const id = links.length + 1;
        if (edge.points?.length) {
            // where each bend was and where it lands: exports measure moves from there
            const points = edge.points.map((pos) => ({ pos: [...pos], at: [pos[0] * scale[0], pos[1] * scale[1]] }));
            inputs[slot].interop_points = points;
            points.forEach(({ at }, i) => chain.push({ id: `bend:${id}:${i}`, pos: [...at] }));
            bends += points.length;
        }
        inputs[slot].link = id;
        (output.links ??= []).push(id);
        links.push([id, origin.at + 1, outSlot, target.at + 1, slot, output.type]);
        wires.push([origin.at, outSlot, target.at, slot, null, chain]);
    }
    const groups = foreign.groups.map((group) => {
        const [x, y, w, h] = group.bounding;
        const bounding = [x * scale[0], y * scale[1], w * scale[0], h * scale[1]].map(Math.round);
        return { title: String(group.title ?? ""), bounding, ...(group.color ? { color: group.color } : {}),
            interop: { format: format.id, key: group.key, title: String(group.title ?? ""), pos: [...group.bounding], at: bounding, ...(group.raw !== undefined ? { raw: group.raw } : {}) } };
    });
    const document = { last_node_id: nodes.length, last_link_id: links.length, nodes, links, groups, config: {}, extra: {}, version: 0.4 };
    return { document, wires, reroutes: points.size + bends };
}

/** how far most items were moved together since they were read, so an export can leave that out */
function interopCommonShift(items) {
    const counts = new Map();
    let best = [0, 0], most = 0;
    for (const { pos, at } of items) {
        const shift = [Math.round(pos[0] - at[0]), Math.round(pos[1] - at[1])];
        const key = shift.join();
        const count = (counts.get(key) ?? 0) + 1;
        counts.set(key, count);
        if (count > most) [best, most] = [shift, count];
    }
    return best;
}

/** LiteGraph nodes and groups of one format -> a foreign graph for its writer */
function interopExtract(format, graph, nodes, groups, report) {
    const type = INTEROP_TYPE + format.id;
    const own = nodes.filter((node) => node.type === type);
    if (own.length < nodes.length) {
        report("warn", "other-nodes", `${nodes.length - own.length} node(s) are not ${format.title} nodes and are left out`);
    }
    const ownGroups = groups.filter((group) => group.extra_fields?.interop?.format === format.id);
    const scale = format.scale ?? [1, 1];
    const placed = [...own.map((node) => ({ pos: node.pos, at: node.interop.at })), ...ownGroups.map((group) => ({ pos: group._bounding, at: group.extra_fields.interop.at }))]
        .filter((item) => Array.isArray(item.at));
    const shift = interopCommonShift(placed);
    const position = (pos, data) => {
        if (!Array.isArray(data.at) || !Array.isArray(data.pos)) return [Math.round(pos[0] / scale[0]), Math.round(pos[1] / scale[1])];
        return [0, 1].map((axis) => {
            const moved = Math.round(pos[axis] - data.at[axis]) - shift[axis];
            return Math.abs(moved) < 1 ? data.pos[axis] : Math.round(data.pos[axis] + moved / scale[axis]);
        });
    };
    // a copied node still has its original key: the copy gets a new one
    const used = new Set();
    const taken = new Set([...own.map((node) => node.interop.key), ...ownGroups.map((group) => group.extra_fields.interop.key)]);
    const keyOf = new Map();
    const unique = (key) => {
        if (key && !used.has(key)) {
            used.add(key);
            return key;
        }
        let fresh;
        do fresh = format.newKey(key, taken); while (taken.has(fresh));
        used.add(fresh);
        taken.add(fresh);
        return fresh;
    };
    for (const node of own) keyOf.set(node.id, unique(node.interop.key));
    const foreign = {
        nodes: own.map((node) => {
            const data = LiteGraph.cloneObject(node.interop);
            return { key: keyOf.get(node.id), sourceKey: data.key, type: data.type, title: node.title, retitled: node.title !== data.title,
                pos: position(node.pos, data), properties: LiteGraph.cloneObject(node.properties ?? {}), disabled: node.mode === LiteGraph.NEVER, bypassed: node.mode === LiteGraph.BYPASS,
                ...(data.size && [0, 1].some((axis) => Math.abs(node.size[axis] - data.size[axis]) >= 1) ? { resized: [0, 1].map((axis) => Math.round(node.size[axis] / scale[axis])) } : {}),
                raw: data.raw, outputs: (node.outputs ?? []).map((output) => output.interop_port), original: data.pos };
        }),
        edges: [],
        groups: ownGroups.map((group) => {
            const data = LiteGraph.cloneObject(group.extra_fields.interop);
            const size = [2, 3].map((i) => (Math.abs(group._bounding[i] - data.at[i]) < 1 ? data.pos[i] : Math.round(group._bounding[i] / scale[i - 2])));
            return { key: unique(data.key), sourceKey: data.key, title: group.title, retitled: group.title !== data.title, bounding: [...position(group._bounding, data), ...size], raw: data.raw, original: data.pos };
        }),
    };
    for (const node of own) {
        (node.outputs ?? []).forEach((output) => {
            for (const id of output.links ?? []) {
                const link = graph.links[id];
                const target = link && graph.getNodeById(link.target_id);
                if (!target) continue;
                if (!keyOf.has(target.id)) {
                    report("warn", "wire-left-out", `A wire from ${node.title} to ${target.title} leaves the exported nodes`, keyOf.get(node.id));
                    continue;
                }
                const input = target.inputs[link.target_slot];
                const anchors = input?.interop_points ?? [];
                const points = (graph.getRerouteChain?.(link) ?? []).map((reroute, i) => position(reroute.pos, anchors[Math.min(i, anchors.length - 1)] ?? target.interop));
                foreign.edges.push({ from: { node: keyOf.get(node.id), port: output.interop_port }, to: { node: keyOf.get(target.id), port: input?.interop_port }, ...(points.length ? { points } : {}) });
            }
        });
    }
    return foreign;
}

/** reads a text and adds it to a graph through `place`, which inserts a fragment; one undo step */
function interopInsert(graph, text, { canvas = null, action, options }, place) {
    const result = typeof text === "string" ? Interop.read(text, options) : text;
    const refuse = (code, message) => ({ ...result, ok: false, nodes: [], inserted: false, issues: [...result.issues, interopIssue("error", code, message)] });
    if (!result.ok) return { ...result, nodes: [], inserted: false };
    if (canvas?.read_only || !graph) return refuse("read-only", "The graph is read-only");
    const denied = interopDenied(graph, canvas, action, result.format);
    if (denied) return refuse("not-allowed", denied);
    const most = LiteGraph.MAX_NUMBER_OF_NODES;
    if (most > 0 && graph._nodes.length + result.fragment.nodes.length > most) { // a part of a graph helps nobody
        return refuse("too-many-nodes", `The graph would have ${graph._nodes.length + result.fragment.nodes.length} nodes, more than ${most} (LiteGraph.MAX_NUMBER_OF_NODES)`);
    }
    let nodes, skipped;
    graph.transact("interop.insert", () => {
        let groups;
        ({ nodes, groups, skipped } = place(result.fragment));
        // moves are measured from where things really landed: the graph may snap nodes to its grid
        for (const node of nodes) {
            node.interop.at = [...node.pos];
            if (node.interop.size) node.interop.size = [...node.size];
            for (const input of node.inputs ?? []) {
                if (!input.interop_points) continue;
                graph.getRerouteChain(graph.links[input.link]).forEach((reroute, i) => {
                    if (input.interop_points[i]) input.interop_points[i].at = [...reroute.pos];
                });
            }
        }
        for (const group of groups) group.extra_fields.interop.at = [...group._bounding];
    });
    if (skipped.length) result.issues.push(interopIssue("error", "not-inserted", `${skipped.length} node(s) could not be created`));
    return { ...result, nodes, inserted: true };
}

/** creates what a palette entry with a sample holds */
function interopCreateSample(target, canvas, format, entry, { pos, select }) {
    const read = Interop.read(entry.sample, { format: format.id, keepSecrets: false, _ports: entry.ports });
    const issues = read.issues.filter((issue) => issue.level !== "info"); // the notes were for whoever kept it
    const at = Array.from(pos ?? canvas?.graph_mouse ?? [0, 0], Math.round);
    const done = canvas ? Interop.insert(canvas, { ...read, issues }, { pos: at, select, action: "create" }) : Interop.load(target, { ...read, issues }, { pos: at, action: "create" });
    return { ok: done.inserted, node: done.nodes[0] ?? null, nodes: done.nodes, issues: done.issues };
}

export const Interop = {
    /** node types of foreign nodes start with this; the format id follows */
    NODE_TYPE_PREFIX: INTEROP_TYPE,

    /**
     * Adds a format; its node type `interop/<id>` is registered with it.
     * @param {object} format - {id, title, support: {import, export}, detect(text, json), parse(text, json, ctx),
     *   write?(foreign, ctx), newKey?(key, taken), scale?: [x, y]}
     * @returns {() => void} removes the format; nodes already in a graph stay
     */
    registerFormat(format) {
        if (!/^[a-z][a-z0-9-]*$/.test(format?.id ?? "")) throw new TypeError("a format needs an id of lower-case letters, digits and dashes");
        if (typeof format.detect !== "function" || typeof format.parse !== "function") throw new TypeError(`format ${format.id}: detect and parse must be functions`);
        if (interopFormats.has(format.id)) throw new Error(`format ${format.id} is already registered`);
        const entry = { title: format.id, support: { import: 1, export: 0 }, newKey: (key) => `${key || format.id}_${LiteGraph.uuidv4().slice(0, 8)}`, ...format };
        interopFormats.set(entry.id, entry);
        if (!LiteGraph.registered_node_types[INTEROP_TYPE + entry.id]) LiteGraph.registerNodeType(INTEROP_TYPE + entry.id, interopNodeClass(entry));
        interopChanged();
        return () => {
            if (interopFormats.get(entry.id) !== entry) return;
            interopFormats.delete(entry.id);
            interopChanged();
        };
    },

    /**
     * A palette from its text, or from a list in the other editor's own form where the format knows one,
     * such as the answer of a ComfyUI server to `/object_info`. Anything else comes back as it is.
     */
    readPalette(palette) {
        const data = typeof palette === "string" ? Interop._json(palette) : palette;
        if (!interopPlain(data) || data.litegraph_palette !== undefined) return data;
        for (const format of interopFormats.values()) {
            const read = format.palette?.(data);
            if (read) return read;
        }
        return data;
    },

    /**
     * Adds a host's list of nodes (a palette file of tools/palette.mjs). It is plain data: nothing in it runs.
     * A type that an earlier palette also has is taken from this one.
     * @param {object|string} palette - `{litegraph_palette: 1, format, types: [{type, title, category, inputs, outputs, fields, …}]}`, or its text
     * @returns {() => void} removes the palette; nodes already in a graph stay
     */
    addPalette(palette) {
        const data = Interop.readPalette(palette);
        if (!interopPlain(data) || data.litegraph_palette !== 1) throw new TypeError("this is not a palette file (litegraph_palette: 1)");
        if (typeof data.format !== "string" || !Array.isArray(data.types)) throw new TypeError("a palette needs a format and a list of types");
        if (data.types.length > INTEROP_MAX_TYPES) throw new RangeError(`the palette has ${data.types.length} types, more than ${INTEROP_MAX_TYPES}`);
        const entry = { format: data.format, types: new Map(data.types.map(interopPaletteEntry).map((type) => [type.id, type])) };
        interopPalettes.push(entry);
        interopChanged();
        return () => {
            const at = interopPalettes.indexOf(entry);
            if (at === -1) return;
            interopPalettes.splice(at, 1);
            interopChanged();
        };
    },

    /** the node types known for a format, by category and title */
    paletteTypes(id) {
        const types = new Map();
        for (const palette of interopPalettes) if (palette.format === id) for (const [type, entry] of palette.types) types.set(type, entry);
        return [...types.values()].sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
    },

    /** what the palettes say about one type of a format, or null */
    paletteType(id, type) {
        return interopPalettes.findLast((palette) => palette.format === id && palette.types.has(type))?.types.get(type) ?? null;
    },

    /** calls `listener` when formats or palettes are added or removed; returns a function that stops it */
    onChange(listener) {
        interopListeners.add(listener);
        return () => { interopListeners.delete(listener); };
    },

    /**
     * Creates a node of another editor from its palette, as one undo step.
     * @param {LGraphCanvas|LGraph} target - with a canvas, the node is selected
     * @param {string} id - the format
     * @param {string} type - the other editor's node type, or the `id` of a kept entry
     * @param {{pos?: number[], select?: boolean}} [options] pos: default the pointer, or [0, 0] without a canvas
     * @returns {{ok: boolean, node: LGraphNode|null, nodes?: LGraphNode[], issues: object[]}} nodes: all of a kept selection
     */
    create(target, id, type, { pos, select = true } = {}) {
        const canvas = target.insertFragment && "graph" in target && target.ds ? target : null;
        const graph = canvas ? canvas.graph : target;
        const issues = [];
        const report = interopReporter(issues);
        const fail = (code, message) => {
            report("error", code, message);
            return { ok: false, node: null, issues };
        };
        const format = interopFormats.get(id);
        if (!format) return fail("no-format", `The format ${id} is not registered or is turned off`);
        const entry = Interop.paletteType(id, type);
        if (entry?.sample) return interopCreateSample(target, canvas, format, entry, { pos, select });
        if (!format.create) return fail("cannot-create", `${format.title} nodes can be pasted, but created here only from kept ones`);
        if (!entry) return fail("unknown-type", `No ${format.title} palette has the type ${type}`);
        if (!graph || canvas?.read_only) return fail("read-only", "The graph is read-only");
        const denied = interopDenied(graph, canvas, "create", id);
        if (denied) return fail("not-allowed", denied);
        const at = Array.from(pos ?? canvas?.graph_mouse ?? [0, 0], Math.round);
        const scale = format.scale ?? [1, 1];
        const nodes = graph._nodes.filter((node) => node.type === INTEROP_TYPE + id);
        const groups = graph._groups.filter((group) => group.extra_fields?.interop?.format === id);
        const taken = new Set([...nodes, ...groups.map((group) => group.extra_fields)].map((item) => item.interop.key));
        let key;
        do key = format.newKey("", taken); while (taken.has(key));
        // `like`: the place `at` in the other editor's units, measured from an item that came from there
        const like = (item) => {
            const data = item?.interop ?? item?.extra_fields.interop;
            const now = item?._bounding && item.extra_fields ? item._bounding : item?.pos;
            const drift = data ? [0, 1].map((axis) => now[axis] - data.at[axis]) : [0, 0];
            return { drift, pos: [0, 1].map((axis) => Math.round((data?.pos[axis] ?? 0) + (at[axis] - (now?.[axis] ?? 0)) / scale[axis])) };
        };
        const { near = null, ...node } = format.create(entry, { key, at, nodes, groups, like });
        const built = interopBuild(format, { nodes: [node], edges: [], groups: [] }, report);
        const checked = LiteGraph.validateGraphData(built.document, { allowType: (name) => name === INTEROP_TYPE + id });
        if (!checked.ok) return fail("refused", `${format.title}: ${checked.report.issues[0]?.message ?? "the node was refused"}`);
        const fragment = { litegraph_fragment: 1, nodes: checked.data.nodes, links: [], groups: [] };
        let made = null;
        graph.transact("interop.create", () => {
            [made = null] = (canvas ? canvas.insertFragment(fragment, at, { select }) : graph.insertFragment(fragment, at)).nodes;
            // as if it had been read with the items around it, which may have moved since
            if (made) made.interop.at = [0, 1].map((axis) => made.pos[axis] - (near?.drift[axis] ?? 0));
        });
        return made ? { ok: true, node: made, issues } : fail("not-inserted", "The node could not be created");
    },

    /**
     * Turns nodes into a palette entry, to create them again here or in another graph (`addPalette`).
     * The entry holds their text without credentials and without wires to other nodes.
     * @param {LGraph} graph
     * @param {LGraphNode[]} nodes - of one format
     * @param {{title?: string, category?: string, groups?: LGraphGroup[]}} [options]
     * @returns {{ok: boolean, format: string, entry: object|null, issues: object[]}}
     */
    keep(graph, nodes, { title = "", category = "Kept", groups = [] } = {}) {
        const issues = [];
        const id = isInteropNode(nodes[0]) ? nodes[0].type.slice(INTEROP_TYPE.length) : "";
        const fail = (code, message, more = []) => ({ ok: false, format: id, entry: null, issues: [...more, interopIssue("error", code, message)] });
        const format = interopFormats.get(id);
        if (!format || nodes.some((node) => node.type !== nodes[0].type)) return fail("mixed-nodes", "Choose nodes of one other editor");
        let sample;
        if (format.write) {
            // read and written once more: without credentials, and without what the nodes remember of others
            const [first, bare] = [Interop.write(graph, { format: id, nodes, groups }), new LiteGraph.LGraph()];
            if (!first.ok) return fail("not-kept", "The nodes could not be written", first.issues);
            const read = Interop.load(bare, first.text, { format: id, keepSecrets: false });
            if (!read.inserted) return fail("not-kept", "The nodes could not be read again", read.issues);
            issues.push(...read.issues.filter((issue) => issue.code === "secrets-removed"));
            for (const { raw } of [...bare._nodes.map((node) => node.interop), ...bare._groups.map((group) => group.extra_fields?.interop ?? {})]) {
                if (!interopPlain(raw)) continue;
                for (const key of ["outside", "outsideGroup", "kept", "absent"]) delete raw[key];
                format.detach?.(raw);
            }
            const again = Interop.write(bare, { format: id });
            if (!again.ok) return fail("not-kept", "The nodes could not be written", again.issues);
            sample = again.text;
        } else {
            if (nodes.some((node) => typeof node.interop.raw !== "string")) return fail("not-kept", `${format.title} nodes cannot be kept`);
            sample = nodes.map((node) => node.interop.raw).join("\n");
        }
        // texts of some editors state no ports: the ones known now are kept beside it
        const ports = {};
        for (const node of format.numbered ? [] : nodes) { // a node known by its place in the file has another key in the text
            const list = new Map();
            for (const [dir, slots] of [["in", node.inputs ?? []], ["out", node.outputs ?? []]]) {
                for (const slot of slots) {
                    const key = String(slot.interop_port);
                    if (!list.has(dir + key)) list.set(dir + key, { key, dir, name: slot.name, type: slot.type, ...(slot.label ? { label: slot.label } : {}), ...(slot.interop_multi ? { multi: true } : {}) });
                }
            }
            ports[node.interop.key] = [...list.values()];
        }
        const [node] = nodes;
        const known = Interop.paletteType(id, node.interop.type);
        const count = (slots) => new Set((slots ?? []).map((slot) => String(slot.interop_port))).size;
        const entry = {
            id: `kept:${LiteGraph.uuidv4()}`, type: node.interop.type, title: title.trim() || (nodes.length > 1 ? `${node.title} + ${nodes.length - 1}` : node.title), category,
            description: nodes.length > 1 ? `${nodes.length} nodes with their wires` : `A kept ${node.interop.type}`, ...(known?.color ? { color: known.color } : {}),
            ...(nodes.length === 1 ? { inputs: count(node.inputs), outputs: count(node.outputs) } : {}), sample, ports,
        };
        try {
            interopPaletteEntry(entry, 0);
        } catch (error) {
            return fail("not-kept", error.message);
        }
        return { ok: true, format: id, entry, issues };
    },

    /** @returns {Array<{id: string, title: string, support: {import: number, export: number}}>} */
    formats() {
        return interopSorted().map(({ id, title, support, hint, extension }) => ({ id, title, support: { ...support }, ...(hint ? { hint } : {}), ...(extension ? { extension } : {}) }));
    },

    /**
     * The part of a JSON file that `test` accepts: the file itself, or an entry one level inside it.
     * @returns {{path: string|number|null, graph: object, more: number}|null} more: how many others there are
     */
    _find(json, test) {
        if (test(json)) return { path: null, graph: json, more: 0 };
        if (!json || typeof json !== "object") return null;
        const paths = Object.keys(json).filter((key) => test(json[key]));
        return paths.length ? { path: paths[0], graph: json[paths[0]], more: paths.length - 1 } : null;
    },

    /** the first line of a note, without Markdown or HTML marks */
    _headline: (text) => String(text ?? "").replace(/<[^>]*>/g, " ").split("\n").map((line) => line.replace(/^[#>*\s-]+/, "").replace(/[*_`\s]+$/, "").trim()).find(Boolean)?.slice(0, 60) ?? "",

    /** a note whose first line now reads `title`; null when the line cannot be found */
    _retitle(text, title) {
        const old = Interop._headline(text);
        const at = old ? String(text).indexOf(old) : -1;
        return at === -1 ? null : `${text.slice(0, at)}${title}${text.slice(at + old.length)}`;
    },

    /** does a field name say that it holds a credential? */
    _isSecret: (name) => INTEROP_SECRET.test(name),

    /** empties text fields whose name says they hold a credential, at any depth, except those `harmless(name, text)`; adds their names to `found` */
    _dropSecrets(value, found = [], harmless = () => false) {
        if (Array.isArray(value)) value.forEach((entry) => Interop._dropSecrets(entry, found, harmless));
        else if (interopPlain(value)) {
            for (const [key, entry] of Object.entries(value)) {
                if (typeof entry === "string" && entry && INTEROP_SECRET.test(key) && !harmless(key, entry)) {
                    value[key] = "";
                    found.push(key);
                } else Interop._dropSecrets(entry, found, harmless);
            }
        }
        return found;
    },

    /** the parsed JSON of a text, or undefined when it is not JSON */
    _json(text) {
        if (!/^\s*[[{]/.test(text)) return undefined;
        try {
            return JSON.parse(text);
        } catch {
            return undefined;
        }
    },

    /** the formats that recognise a text, best first: `{id, title, score}` with score 0 to 1 */
    detect(text, json = Interop._json(String(text ?? ""))) {
        const found = [];
        for (const format of interopFormats.values()) {
            let score = 0;
            try { score = Number(format.detect(String(text ?? ""), json)) || 0; } catch { score = 0; }
            if (score >= INTEROP_LIKELY) found.push({ id: format.id, title: format.title, score });
        }
        return found.sort((a, b) => b.score - a.score);
    },

    /**
     * Reads a text without touching any graph.
     * @param {string} text
     * @param {{format?: string, keepSecrets?: boolean}} [options] format: skips detection
     * @returns {{ok: boolean, format: string|null, foreign: object|null, fragment: object|null, issues: object[], counts: object|null}}
     */
    read(text, { format: id = null, keepSecrets = !!LiteGraph.settings?.get(INTEROP_KEEP_SECRETS), _ports = null } = {}) {
        const issues = [];
        const report = interopReporter(issues);
        const fail = (code, message, format = id) => {
            report("error", code, message);
            return { ok: false, format, foreign: null, fragment: null, issues, counts: null };
        };
        const limit = (name, fallback) => LiteGraph.settings?.get(`LiteGraph.Loader.${name}`) ?? fallback;
        const limits = { maxDocumentSize: limit("MaxDocumentSize", 67108864), maxNodes: limit("MaxNodes", 10000), maxDepth: limit("MaxValueDepth", 64) };
        if (typeof text !== "string" || !text.trim()) return fail("empty", "There is no text to read");
        if (text.length > limits.maxDocumentSize) return fail("too-large", `The text has ${text.length} characters, more than ${limits.maxDocumentSize} (LiteGraph.Loader.MaxDocumentSize)`);
        const json = Interop._json(text);
        if (id === null) {
            const found = Interop.detect(text, json);
            if (!found.length) return fail("unknown-format", `This text is not a graph of ${interopSorted().map((f) => f.title).join(", ") || "any registered format"}`);
            if (found[1] && found[0].score - found[1].score < 0.1) return fail("ambiguous-format", `This could be ${found[0].title} or ${found[1].title}: choose one`);
            id = found[0].id;
        }
        const format = interopFormats.get(id);
        if (!format) return fail("no-format", `The format ${id} is not registered or is turned off`);
        let foreign;
        try {
            foreign = format.parse(text, json, { issue: report, keepSecrets, limits, lookup: interopLookup(id) });
        } catch (error) {
            return fail("unreadable", `${format.title}: ${error.message}`);
        }
        if (!foreign?.nodes?.length && !foreign?.groups?.length) return fail("no-nodes", `${format.title}: no nodes found`);
        if (foreign.nodes.length > limits.maxNodes) return fail("too-many-nodes", `${foreign.nodes.length} nodes, more than ${limits.maxNodes} (LiteGraph.Loader.MaxNodes)`);
        foreign = { edges: [], groups: [], ...foreign };
        if (_ports) foreign.groups = foreign.groups.filter((group) => !group.raw?.doc); // a kept node brings no file with it
        for (const node of _ports ? foreign.nodes : []) if (Object.hasOwn(_ports, node.key)) node.ports = _ports[node.key].map((port) => ({ ...port }));
        const built = interopBuild(format, foreign, report);
        const checked = LiteGraph.validateGraphData(built.document, { allowType: (type) => type === INTEROP_TYPE + format.id });
        if (!checked.ok) {
            const first = checked.report.issues.find((issue) => issue.severity === "error") ?? checked.report.issues[0];
            return fail("refused", `${format.title}: ${first?.message ?? "the graph was refused"}`);
        }
        for (const issue of checked.report.issues) report("warn", issue.code, issue.message);
        const nodes = checked.data.nodes.map((node) => {
            node.inputs?.forEach((input) => { input.link = null; });
            node.outputs?.forEach((output) => { output.links = null; });
            return node;
        });
        const fragment = { litegraph_fragment: 1, nodes, links: built.wires, groups: checked.data.groups };
        return { ok: true, format: format.id, foreign, fragment, issues,
            counts: { nodes: nodes.length, wires: built.wires.length, groups: fragment.groups.length, reroutes: built.reroutes } };
    },

    /**
     * Reads a text and adds it to the graph a canvas shows, as one undo step.
     * @param {LGraphCanvas} canvas
     * @param {string|object} text - the text, or a result of `read`
     * @param {{format?: string, pos?: number[], select?: boolean, keepSecrets?: boolean, action?: string}} [options]
     *   action: what the user does, for a host policy: "paste" (default), "drop" or "import"
     * @returns {object} the read result with `nodes` and `inserted`; `ok: false` leaves the graph as it was
     */
    insert(canvas, text, { pos = canvas.graph_mouse, select = true, action = "paste", ...options } = {}) {
        return interopInsert(canvas.graph, text, { canvas, action, options }, (fragment) => canvas.insertFragment(fragment, pos, { select }));
    },

    /**
     * Reads a text and adds it to a graph without a canvas, as `insert` does.
     * @param {LGraph} graph
     * @param {string|object} text - the text, or a result of `read`
     * @param {{format?: string, pos?: number[], keepSecrets?: boolean, action?: string}} [options]
     *   pos: default the places in the text; action: for a host policy, default "import"
     * @returns {object} as `insert`
     */
    load(graph, text, { pos = null, action = "import", ...options } = {}) {
        return interopInsert(graph, text, { action, options }, (fragment) => graph.insertFragment(fragment, pos));
    },

    /** the formats with nodes in a graph that can be written, with their node counts */
    writable(graph) {
        return interopSorted().filter((format) => format.write)
            .map((format) => ({ id: format.id, title: format.title, count: (graph?._nodes ?? []).filter((node) => node.type === INTEROP_TYPE + format.id).length }))
            .filter((entry) => entry.count);
    },

    /**
     * Writes nodes of a format back to its text. Credentials in the text are reported, not removed.
     * @param {LGraph} graph
     * @param {{format: string, nodes?: LGraphNode[], groups?: LGraphGroup[], complete?: boolean}} options - default: the whole graph
     *   complete: for a file the other editor opens or runs, instead of nodes to paste into one
     *   verify: reads the text again and reports when nodes or wires are missing in it
     * @returns {{ok: boolean, text: string, issues: object[]}}
     */
    write(graph, { format: id, nodes = graph._nodes, groups = graph._groups, complete = false, verify = false }) {
        const issues = [];
        const report = interopReporter(issues);
        const format = interopFormats.get(id);
        const fail = (code, message) => {
            report("error", code, message);
            return { ok: false, text: "", issues };
        };
        if (!format) return fail("no-format", `The format ${id} is not registered or is turned off`);
        if (!format.write) return fail("read-only-format", `${format.title} can be read, but not written yet`);
        const foreign = interopExtract(format, graph, nodes, groups, report);
        if (!foreign.nodes.length) return fail("no-nodes", `There are no ${format.title} nodes to write`);
        let text;
        try {
            text = format.write(foreign, { issue: report, complete, lookup: interopLookup(id) });
        } catch (error) {
            return fail("not-written", `${format.title}: ${error.message}`);
        }
        const secrets = [...new Set(Interop._dropSecrets(Interop._json(text), [], (name, value) => Interop.paletteTypes(id).some((entry) => entry.fields[name]?.value === value)))]; // of a copy: the text keeps them
        if (secrets.length) report("warn", "secrets-included", `The text contains credentials (${secrets.join(", ")}): look before you share it`);
        if (verify) {
            const again = Interop.read(text, { format: id, keepSecrets: true });
            // the writer has just numbered copies and dropped what it reported: compare with its own input
            const [had, has] = [foreign, again.foreign ?? { nodes: [], edges: [] }].map((side) => ({ nodes: side.nodes.length, wires: new Set(side.edges.map((edge) => JSON.stringify([edge.from, edge.to]))).size }));
            if (!again.ok) report("error", "not-verified", `The written text cannot be read again: ${again.issues.at(-1)?.message ?? ""}`);
            else if (had.nodes !== has.nodes || had.wires !== has.wires) report("warn", "not-verified", `Read again, the text has ${interopCount(has.nodes, "node")} and ${interopCount(has.wires, "wire")}, the graph ${had.nodes} and ${had.wires}`);
        }
        return { ok: true, text, issues };
    },
};

// ---- the system clipboard ----

/** the last foreign text pasted, our last text on the system clipboard, and a foreign text an unshared copy has outdated */
const interopClipboard = { seen: null, own: null, stale: null };
const interopPending = new WeakMap(); // canvas -> cancels the paste it waits for

/**
 * Puts a text on the system clipboard inside a key press or click. The copy event is synchronous, so
 * a paste right after it finds the text; it also works on pages without the Clipboard API (http).
 */
function interopWriteClipboard(canvas, text) {
    const document = canvas.canvas.ownerDocument;
    let done = false;
    const onCopy = (event) => {
        if (!event.clipboardData) return;
        event.clipboardData.setData("text/plain", text);
        event.preventDefault();
        event.stopImmediatePropagation();
        done = true;
    };
    document.addEventListener("copy", onCopy, true);
    try { document.execCommand?.("copy"); } catch { /* not allowed: the Clipboard API below */ }
    document.removeEventListener("copy", onCopy, true);
    if (done) return Promise.resolve(true);
    const clipboard = document.defaultView?.navigator?.clipboard;
    if (!clipboard?.writeText) return Promise.resolve(false);
    return clipboard.writeText(text).then(() => true, () => false);
}

/** a selection that is all of one writable editor, as that editor's text; else "" */
function interopHostText(canvas) {
    const nodes = Object.values(canvas.selected_nodes ?? {});
    const id = isInteropNode(nodes[0]) ? nodes[0].type.slice(INTEROP_TYPE.length) : "";
    if (!interopFormats.get(id)?.write || nodes.some((node) => node.type !== nodes[0].type)) return "";
    return Interop.write(canvas.graph, { format: id, nodes, groups: interopSelectedGroups(canvas) }).text;
}

const interopSelectedGroups = (canvas) => [...(canvas._selected_items ?? [])].filter((item) => item instanceof LiteGraph.LGraphGroup);

/** LiteGraph's own copy: also on the system clipboard, so the newest copy is what Ctrl+V finds */
function interopCopied(canvas, fragment) {
    if (!fragment.nodes.length && !fragment.groups.length) return;
    const outdated = interopClipboard.seen;
    interopClipboard.stale = outdated; // until the text is known to be on the clipboard
    const host = LiteGraph.settings.get(INTEROP_COPY_HOST) ? interopHostText(canvas) : "";
    if (!host && !LiteGraph.settings.get(INTEROP_COPY)) return;
    const text = host || JSON.stringify(fragment);
    interopWriteClipboard(canvas, text).then((written) => {
        if (!written) return;
        interopClipboard.own = text.trim(); // pasted here, it is LiteGraph's own copy, which keeps everything
        if (interopClipboard.stale === outdated) interopClipboard.stale = null;
    });
}

/** the text is what LiteGraph's own clipboard holds, in this tab or another one of the same site */
function interopIsOwnCopy(text) {
    if (text === interopClipboard.own) return true;
    try { return globalThis.localStorage?.getItem("litegrapheditor_clipboard") === text; } catch { return false; }
}

/** A LiteGraph fragment from another site or program: checked like an opened file. Null when refused. */
function interopCheckFragment(data) {
    const { nodes, groups = [], links = [] } = data;
    if (!Array.isArray(nodes) || !Array.isArray(groups) || !Array.isArray(links)) return null;
    const document = { nodes: nodes.map((node, i) => (interopPlain(node) ? { ...node, id: i + 1 } : node)), links: [], groups, version: 0.4 };
    const checked = LiteGraph.validateGraphData(document, { repair: true });
    if (!checked.ok || checked.data.nodes.length !== nodes.length) return null;
    const maxLinks = LiteGraph.settings.get("LiteGraph.Loader.MaxLinks") ?? 50000;
    const index = (value, end = Infinity) => Number.isInteger(value) && value >= 0 && value < end;
    const point = (item) => interopPlain(item) && Array.isArray(item.pos) && Number.isFinite(item.pos[0]) && Number.isFinite(item.pos[1]);
    const wires = links.slice(0, maxLinks).filter((link) => Array.isArray(link) && index(link[0], nodes.length) && index(link[1]) && index(link[2], nodes.length) && index(link[3]))
        .map(([from, output, to, input, , chain, look]) => [from, output, to, input, null, Array.isArray(chain) ? chain.filter(point) : [], ...(interopPlain(look) ? [look] : [])]);
    return { litegraph_fragment: 1, nodes: checked.data.nodes, links: wires, groups: checked.data.groups ?? [] };
}

const interopCount = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** why the node profile or host policy refuses to add nodes of a format this way; "" when it does not */
function interopDenied(graph, canvas, action, format) {
    const { profiles } = LiteGraph;
    if (!profiles?.active) return "";
    const context = { graph, ...(canvas ? { canvas } : {}) };
    const denied = [profiles.canPerform(action, context), profiles.canPerform("create", { ...context, type: INTEROP_TYPE + format })].find((decision) => !decision.allowed);
    return denied?.reason ?? "";
}

/** Pastes what the system clipboard holds: a known foreign text, a LiteGraph fragment, else our own clipboard. */
function interopPasteText(canvas, text, pos) {
    if (!canvas.graph || canvas.read_only) return;
    text = text.trim();
    if (!text || text === interopClipboard.stale || interopIsOwnCopy(text)) {
        canvas.pasteFromClipboard(false);
        return;
    }
    const limit = LiteGraph.settings.get("LiteGraph.Loader.MaxDocumentSize") ?? 67108864;
    if (text.length > limit) {
        canvas.showExecutionNotice(`Not pasted: the clipboard has ${text.length} characters, more than ${limit} (LiteGraph.Loader.MaxDocumentSize)`);
        return;
    }
    const json = Interop._json(text);
    if (interopPlain(json) && json.litegraph_fragment === 1) {
        const fragment = interopCheckFragment(json);
        if (fragment) canvas.insertFragment(fragment, pos);
        else canvas.showExecutionNotice("Not pasted: the copied nodes did not pass the check for opened files");
        return;
    }
    if (!Interop.detect(text, json).length) {
        canvas.pasteFromClipboard(false);
        return;
    }
    interopClipboard.seen = text;
    const result = Interop.insert(canvas, text, { pos });
    if (!result.inserted) { // refused, or it could be two formats: the dialog says why and lets the user choose
        showInteropImport(canvas, { text, pos });
        return;
    }
    const issues = [...result.issues].sort((a, b) => (a.level === "info") - (b.level === "info"));
    if (!issues.length) return;
    const { title } = Interop.formats().find((format) => format.id === result.format);
    canvas.showExecutionNotice(`${title}: ${interopCount(result.nodes.length, "node")} added. ${issues[0].message}${issues.length > 1 ? ` (+${issues.length - 1} more)` : ""}`, 8000);
}

/** The paste key: waits for the browser's paste event, the one way to the clipboard that asks no permission. */
function interopPasteKey(canvas, event) {
    if (!LiteGraph.settings.get(INTEROP_PASTE)) return false;
    const mac = LiteGraph.keybindings.constructor.isMac();
    if (event.key?.toLowerCase() !== "v" || event.shiftKey || event.altKey || !(mac ? event.metaKey : event.ctrlKey)) return false; // no browser paste follows
    interopPending.get(canvas)?.();
    const document = canvas.canvas.ownerDocument;
    const pos = [canvas.graph_mouse[0], canvas.graph_mouse[1]];
    const onPaste = (paste) => {
        cancel();
        paste.preventDefault();
        paste.stopImmediatePropagation();
        interopPasteText(canvas, paste.clipboardData?.getData("text/plain") ?? "", pos);
    };
    const timer = setTimeout(() => {
        cancel();
        if (canvas.graph && !canvas.read_only) canvas.pasteFromClipboard(false);
    }, INTEROP_PASTE_WAIT);
    const cancel = () => {
        clearTimeout(timer);
        document.removeEventListener("paste", onPaste, true);
        interopPending.delete(canvas);
    };
    interopPending.set(canvas, cancel);
    document.addEventListener("paste", onPaste, true);
    return true;
}

/** A dropped file with a graph of another editor opens the dialog; other files go their usual way. */
function interopDropped(canvas, event) {
    const { text, name, pos } = event.detail;
    if (canvas.read_only || !LiteGraph.settings.get(INTEROP_DROP)) return;
    // a file LiteGraph opens itself is left to it, except where a workbench is for foreign graphs
    if (!Interop.detect(text).some(({ id }) => canvas.interop_workbench || !interopFormats.get(id).native)) return;
    if (showInteropImport(canvas, { text, pos, name })) event.preventDefault();
}

/** Replaces the nodes and groups of the graph on screen with a read result, as one undo step. */
function interopReplace(canvas, result) {
    const { graph } = canvas;
    // checked before anything is removed
    if (canvas.read_only || !result.ok || interopDenied(canvas.graph, canvas, "import", result.format)) return Interop.insert(canvas, result, { action: "import" });
    return graph.transact("interop.replace", () => {
        for (const item of [...graph._nodes, ...graph._groups]) graph.remove(item);
        const done = Interop.insert(canvas, result, { pos: [0, 0], select: false, action: "import" });
        canvas.fitGraph();
        return done;
    });
}

// ---- dialogs ----

function interopPanel(canvas, title, id) {
    if (!canvas?.canvas?.parentNode || typeof document === "undefined") return null;
    interopPanels.get(canvas)?.close();
    const panel = canvas.createPanel(title, { closable: true, width: 520, id, window: canvas.getCanvasWindow?.() });
    panel.id = id;
    panel.classList.add("settings");
    panel.addDisposer(canvas.events?.on("disposed", () => panel.close()));
    panel.addDisposer(() => { if (interopPanels.get(canvas) === panel) interopPanels.delete(canvas); });
    canvas.canvas.parentNode.appendChild(panel);
    interopPanels.set(canvas, panel);
    return panel;
}

function interopTextArea(panel, value, readOnly) {
    const area = panel.ownerDocument.createElement("textarea");
    area.value = value;
    area.readOnly = readOnly;
    area.spellcheck = false;
    area.rows = 12;
    area.className = "lg-input lg-textarea";
    Object.assign(area.style, { font: "var(--lg-panel-mono)", whiteSpace: "pre", flex: "none" });
    area.setAttribute("aria-label", readOnly ? "Graph text" : "Paste a graph here");
    panel.content.appendChild(area);
    return area;
}

/** "A, B or C" */
const interopTitles = (last) => Interop.formats().map((format) => format.title).join(", ").replace(/, ([^,]*)$/, `${last}$1`);

const INTEROP_MARKS = { error: "✕ ", warn: "⚠ ", info: "· " };

/** a list of report lines, as text */
function interopShowIssues(panel, box, summary, issues) {
    const line = (text) => {
        const el = panel.ownerDocument.createElement("div");
        el.textContent = text;
        return el;
    };
    box.replaceChildren(...(summary ? [line(summary)] : []), ...issues.map((issue) => line((INTEROP_MARKS[issue.level] ?? "") + issue.message)));
}

function interopCopyButton(panel, area) {
    const button = panel.addButton("Copy", async () => {
        area.select();
        const clipboard = panel._ref_window?.navigator?.clipboard;
        try {
            if (clipboard?.writeText) await clipboard.writeText(area.value);
            else if (!panel.ownerDocument.execCommand?.("copy")) throw new Error("not allowed");
            button.textContent = "Copied";
        } catch {
            button.textContent = "Press Ctrl+C to copy";
        }
    });
}

/**
 * The "Paste from another editor" dialog. Returns the panel, or null without a DOM.
 * @param {LGraphCanvas} canvas
 * @param {{text?: string, pos?: number[], name?: string}} [options] - a text to start with, where to
 *   add it, and the file it came from (offers to replace the graph too)
 */
export function showInteropImport(canvas, { text = "", pos = [canvas.graph_mouse[0], canvas.graph_mouse[1]], name = "" } = {}) {
    const panel = interopPanel(canvas, name ? `Open ${name}` : "Paste from another editor", "interop-import-panel");
    if (!panel) return null;
    if (!name) panel.addNote(`Paste nodes copied from ${interopTitles(" or ") || "an editor (no format is turned on)"}.`);
    const area = interopTextArea(panel, text, false);
    const box = panel.ownerDocument.createElement("div");
    box.className = "lg-note interop-report";
    box.setAttribute("role", "status");
    Object.assign(box.style, { maxHeight: "160px", overflow: "auto" });
    let choice = null;
    const formats = panel.ownerDocument.createElement("select");
    formats.setAttribute("aria-label", "Format");
    formats.className = "lg-input lg-sort";
    formats.style.marginTop = "6px";
    for (const [value, text] of [["", "Detect the format"], ...Interop.formats().map((format) => [format.id, format.title])]) {
        const option = panel.ownerDocument.createElement("option");
        option.value = value;
        option.textContent = text;
        formats.appendChild(option);
    }
    panel.content.append(formats, box);
    let result = null;
    const check = () => {
        choice = formats.value || null;
        result = area.value.trim() ? Interop.read(area.value, { format: choice }) : null;
        const title = result && Interop.formats().find((format) => format.id === result.format)?.title;
        interopShowIssues(panel, box, result?.ok ? `${title}: ${interopCount(result.counts.nodes, "node")}, ${interopCount(result.counts.wires, "wire")}` : "", result?.issues ?? []);
        for (const button of buttons) button.disabled = !result?.ok;
    };
    const button = (label, insert) => panel.addButton(label, () => {
        const done = result && insert(result);
        if (!done?.inserted) {
            interopShowIssues(panel, box, "", done?.issues ?? []);
            return;
        }
        panel.close();
        canvas.canvas.focus?.();
    });
    const buttons = [button("Add to graph", (read) => Interop.insert(canvas, read, { pos, action: name ? "drop" : "paste" }))];
    if (name) buttons.push(button("Replace graph", (read) => interopReplace(canvas, read)));
    check();
    let timer = null;
    area.addEventListener("input", () => {
        clearTimeout(timer);
        timer = setTimeout(check, 150);
    });
    formats.addEventListener("change", check);
    panel.addDisposer(() => clearTimeout(timer));
    area.focus();
    return panel;
}

/** Shows the text of the selected nodes of a format (or of all of them), ready to copy. A `node` outside the selection is written alone. */
export function showInteropExport(canvas, id, { node = null } = {}) {
    const graph = canvas.graph;
    const type = INTEROP_TYPE + id;
    const chosen = Object.values(canvas.selected_nodes ?? {});
    const selected = node && !chosen.includes(node) ? [node] : chosen.filter((item) => item.type === type);
    const groups = selected.length ? interopSelectedGroups(canvas) : graph._groups;
    const result = Interop.write(graph, { format: id, nodes: selected.length ? selected : graph._nodes, groups, verify: true });
    const title = Interop.formats().find((format) => format.id === id)?.title ?? id;
    const panel = interopPanel(canvas, `Copy as ${title}`, "interop-export-panel");
    if (!panel) return null;
    const box = panel.ownerDocument.createElement("div");
    box.className = "lg-note interop-report";
    interopShowIssues(panel, box, result.ok ? (selected.length ? `${interopCount(selected.length, "selected node")}` : "The whole graph") : "", result.issues);
    panel.content.appendChild(box);
    if (result.ok) {
        const area = interopTextArea(panel, result.text, true);
        interopCopyButton(panel, area);
        area.focus();
        area.select();
    }
    return panel;
}

/**
 * Copies the selected nodes of a format (or all of them) to the system clipboard as that editor's text.
 * Call it inside a click or key press.
 * @returns {Promise<{ok: boolean, copied: boolean, count: number, text: string, issues: object[]}>}
 */
export async function copyInteropText(canvas, id) {
    const type = INTEROP_TYPE + id;
    const selected = Object.values(canvas.selected_nodes ?? {}).filter((node) => node.type === type);
    const nodes = selected.length ? selected : canvas.graph._nodes;
    const result = Interop.write(canvas.graph, { format: id, nodes, groups: selected.length ? interopSelectedGroups(canvas) : canvas.graph._groups, verify: true });
    const copied = result.ok && !result.issues.some((issue) => issue.level === "error") && await interopWriteClipboard(canvas, result.text);
    return { ...result, copied, count: nodes.filter((node) => node.type === type).length };
}

/** what the other editor stored for a node, with the settings as they are now */
export function interopSourceText(node) {
    const { raw } = node.interop;
    return typeof raw === "string" ? raw : JSON.stringify(raw?.item ?? { ...(raw?.data ?? raw), ...node.properties }, null, 2);
}

/** Shows what the other editor stored for a node, as text. */
export function showInteropSource(canvas, node) {
    const panel = interopPanel(canvas, "Original data", "interop-source-panel");
    if (!panel) return null;
    panel.addNote(`${node.interop.type} · ${node.interop.key}`);
    const area = interopTextArea(panel, interopSourceText(node), true);
    interopCopyButton(panel, area);
    return panel;
}

export const isInteropNode = (node) => typeof node?.type === "string" && node.type.startsWith(INTEROP_TYPE) && interopPlain(node.interop);

/** The shared part; every format extension requires it. */
export const interopExtension = {
    name: "litegraph.interop",
    label: "Other editors",
    description: "Paste graphs of other node editors into the graph and copy them back. Each format has its own switch and needs this one.",
    toggleable: true,
    settings: [
        { id: INTEROP_KEEP_SECRETS, name: "Keep credentials in graphs pasted from other editors", default: false, type: "boolean",
            tooltip: "On: credential fields in pasted text stay in the node, in saved graphs and in copies. Off: they are removed when the text is read, and the report names them." },
        { id: INTEROP_PASTE, name: "Ctrl+V pastes from other editors", default: false, type: "boolean",
            tooltip: "On: Ctrl+V looks at the system clipboard first and adds a graph it recognises; anything else pastes LiteGraph's own copy. Off: Ctrl+V only pastes LiteGraph's own copy. Works best with the next setting on." },
        { id: INTEROP_COPY, name: "Copy also writes the system clipboard", default: false, type: "boolean",
            tooltip: "On: copied nodes also go to the system clipboard as text, so Ctrl+V always finds the newest copy, also in another browser or site. Off: they stay in LiteGraph's own clipboard." },
        { id: INTEROP_COPY_HOST, name: "Copy nodes of another editor as its own text", default: false, type: "boolean",
            tooltip: "On: Ctrl+C on nodes that all come from one other editor puts that editor's text on the system clipboard, ready to paste there. Pasting here still keeps everything. Off: they are copied like LiteGraph nodes." },
        { id: INTEROP_LOOK, name: "Show the other editor's colours and warnings", default: true, type: "boolean",
            tooltip: "On: a node of another editor has a strip in that editor's colour, and a mark when a setting it needs is missing. Off: it looks like any other node." },
        { id: INTEROP_DROP, name: "Dropped files may be graphs of other editors", default: true, type: "boolean",
            tooltip: "On: a dropped .json, .txt, .canvas or .gltf file with a graph of another editor opens a dialog to add it or replace the graph. Off: such files are treated like any other." },
    ],
    commands: [
        {
            id: "litegraph.interop.paste", label: "Paste from another editor…", category: "edit",
            when: (ctx) => !!ctx.canvas?.graph && !ctx.canvas.read_only && interopFormats.size > 0,
            run: (ctx) => !!showInteropImport(ctx.canvas),
        },
        {
            id: "litegraph.interop.source", label: "Show original data", category: "nodes",
            when: (ctx) => !!ctx.canvas && isInteropNode(ctx.node ?? ctx.selectedNodes?.[0]),
            run: (ctx) => !!showInteropSource(ctx.canvas, ctx.node ?? ctx.selectedNodes[0]),
        },
    ],
    setup(ctx) {
        ctx.menus.register("canvas", (menu) => [
            null,
            { command: "litegraph.interop.paste" },
            ...Interop.writable(menu.graph).map(({ id, title }) => ({ id: `litegraph.interop.copyAs.${id}`, content: `Copy as ${title}…`, callback: () => { showInteropExport(menu.canvas, id); } })),
        ]);
        ctx.menus.register("node", (menu) => {
            if (!isInteropNode(menu.node)) return [];
            const format = interopFormats.get(menu.node.type.slice(INTEROP_TYPE.length));
            return [null, { command: "litegraph.interop.source" }, ...(format?.write ? [{ id: `litegraph.interop.copyNodeAs.${format.id}`,
                content: `Copy as ${format.title}…`, callback: () => { showInteropExport(menu.canvas, format.id, { node: menu.node }); } }] : [])];
        });
        ctx.onCanvas((canvas, scope) => {
            scope.addDisposer(canvas.addPasteKeyHandler((event) => interopPasteKey(canvas, event)));
            scope.onEvent("selection-copied", (event) => interopCopied(canvas, event.detail.fragment));
            scope.onEvent("graph-text-dropped", (event) => interopDropped(canvas, event));
            return () => {
                interopPending.get(canvas)?.();
                interopPanels.get(canvas)?.close();
            };
        });
    },
};

/** an extension that turns one format on and off */
export function interopFormatExtension(format) {
    return {
        name: `litegraph.interop.${format.id}`,
        label: `Other editors: ${format.title}`,
        description: `Reads ${format.title}${format.write ? " and writes it back" : ""}. Off: nodes already in the graph stay as they are.`,
        toggleable: true,
        requires: ["litegraph.interop"],
        setup: () => Interop.registerFormat(format),
    };
}
