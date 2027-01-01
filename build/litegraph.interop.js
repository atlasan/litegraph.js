import { LiteGraph, ExecutionTrace, LinkConnector, PanelBuilder, PanelHost, SubgraphDefs } from "./litegraph.js";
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
const interopIssue = (level, code, message, node) => ({
    level,
    code,
    message,
    ...(node !== undefined ? {
        node
    } : {})
});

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
        fields[name] = {
            ...("value" in field ? {
                value: LiteGraph.cloneObject(field.value)
            } : {}),
            ...(text(field.ref) ? {
                ref: field.ref
            } : {}),
            ...(field.required === true ? {
                required: true
            } : {}),
            ...(field.optional === true ? {
                optional: true
            } : {}),
            ...(Array.isArray(field.choices) ? {
                choices: field.choices.filter((choice) => ["string", "number", "boolean"].includes(typeof choice))
            } : {})
        };
    }
    const sample = text(entry.sample);
    if (sample.length > INTEROP_MAX_SAMPLE) throw new RangeError(`palette entry ${entry.type}: the sample is longer than ${INTEROP_MAX_SAMPLE} characters`);
    const slots = (list) => list.filter((port) => interopPlain(port) && ["in", "out"].includes(port.dir) && typeof port.key === "string")
        .map((port) => ({
            key: port.key,
            dir: port.dir,
            name: text(port.name),
            type: typeof port.type === "number" ? port.type : text(port.type),
            ...(text(port.label) ? {
                label: port.label
            } : {}),
            ...(port.multi === true ? {
                multi: true
            } : {}),
            ...(port.required === true ? {
                required: true
            } : {})
        }));
    const ports = {};
    for (const [key, list] of Object.entries(sample && interopPlain(entry.ports) ? entry.ports : {})) {
        if (key === "__proto__" || !Array.isArray(list) || list.length > INTEROP_MAX_PORTS * 2) continue;
        ports[key] = slots(list);
    }
    return {
        id: text(entry.id) || entry.type,
        ...(sample ? {
            sample,
            ports
        } : {}),
        type: entry.type,
        title: text(entry.title) || entry.type,
        category: text(entry.category) || "other",
        description: text(entry.description),
        color: text(entry.color),
        inputs: count("inputs"),
        outputs: count("outputs"),
        config: entry.config === true,
        ...(entry.hidden === true ? {
            hidden: true
        } : {}),
        fields,
        ...(Array.isArray(entry.slots) ? {
            slots: slots(entry.slots.slice(0, INTEROP_MAX_PORTS * 2))
        } : {}),
        credentials: Array.isArray(entry.credentials) ? entry.credentials.filter((name) => typeof name === "string") : []
    };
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
    const problems = entry && node.graph && format.check ? format.check({
            ...node.interop.raw?.data,
            ...node.properties
        }, entry, (key) => node.graph._nodes.some((other) => other.interop?.key === key), interopLookup(format.id),
        (name) => !!node.inputs?.some((input) => input.name === name && input.link != null)) : [];
    return (node._interop_look = {
        version,
        revision: interopRevision,
        color: entry?.color || format.color || "",
        config: !!entry?.config,
        problems,
        summary: format.summary?.(node) ?? ""
    });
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
            const {
                color,
                problems,
                config
            } = interopLook(format, this);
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
            const {
                body
            } = this.interop;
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
            if (!cached || cached.text !== text || cached.width !== width || cached.limit !== limit) this._interop_lines = {
                text,
                width,
                limit,
                lines: interopWrap(ctx, text, width, limit)
            };
            this._interop_lines.lines.forEach((line, i) => ctx.fillText(line, 10, top + (i + 0.75) * INTEROP_BODY_LINE));
            ctx.restore();
        }

        /** a wire dropped on a used port that takes several goes to a free slot of the same port */
        onBeforeConnectInput(slot) {
            const input = this.inputs?.[slot];
            if (!input?.interop_multi || input.link == null) return undefined;
            const free = this.inputs.findIndex((other) => other.interop_port === input.interop_port && other.link == null);
            if (free !== -1) return free;
            const {
                name,
                type,
                label,
                interop_port
            } = input;
            this.addInput(name, type, {
                label,
                interop_port,
                interop_multi: true
            });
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
export function interopLayout(keys, edges, {
    top = 0,
    width,
    height
}) {
    const targets = new Map(keys.map((key) => [key, []]));
    const waits = new Map(keys.map((key) => [key, 0]));
    for (const {
            from,
            to
        }
        of edges) {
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
        const slots = {
            inputs: [],
            outputs: []
        };
        const place = {
            at: nodes.length,
            in: new Map(),
            out: new Map(),
            node
        };
        for (const port of node.ports ?? []) {
            const list = port.dir === "in" ? slots.inputs : slots.outputs;
            const slot = {
                name: String(port.name ?? ""),
                type: port.type ?? 0,
                ...(port.label ? {
                    label: port.label
                } : {}),
                interop_port: port.key
            };
            if (port.dir === "in") {
                if (port.multi) slot.interop_multi = true;
                place.in.set(port.key, [list.length]);
                list.push({
                    ...slot,
                    link: null
                });
            } else {
                place.out.set(port.key, list.length);
                list.push({
                    ...slot,
                    links: null
                });
            }
        }
        const pos = [node.pos[0] * scale[0], node.pos[1] * scale[1]];
        nodes.push({
            id: nodes.length + 1,
            type: INTEROP_TYPE + format.id,
            title: String(node.title || node.type),
            pos,
            ...(node.size ? {
                size: [...node.size]
            } : {}),
            ...(node.color ? {
                color: node.color
            } : {}),
            flags: {},
            order: nodes.length,
            mode: node.bypassed ? LiteGraph.BYPASS : node.disabled ? LiteGraph.NEVER : LiteGraph.ALWAYS,
            inputs: slots.inputs,
            outputs: slots.outputs,
            properties: node.properties ?? {},
            interop: {
                type: node.type,
                key: node.key,
                title: String(node.title || node.type),
                pos: [...node.pos],
                at: pos,
                ...(node.size ? {
                    size: [...node.size]
                } : {}),
                ...(node.body ? {
                    body: node.body
                } : {}),
                ...(node.raw !== undefined ? {
                    raw: node.raw
                } : {})
            },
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
            chain.unshift({
                id: point.key,
                pos: [point.pos[0] * scale[0], point.pos[1] * scale[1]]
            });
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
            const {
                interop_points: _points,
                ...port
            } = inputs[inSlots[0]];
            inputs.push({
                ...port,
                interop_multi: true,
                link: null
            });
            inSlots.push(slot);
        }
        const output = nodes[origin.at].outputs[outSlot];
        interopWidenTypes(output, inputs[slot]);
        const id = links.length + 1;
        if (edge.points?.length) {
            // where each bend was and where it lands: exports measure moves from there
            const points = edge.points.map((pos) => ({
                pos: [...pos],
                at: [pos[0] * scale[0], pos[1] * scale[1]]
            }));
            inputs[slot].interop_points = points;
            points.forEach(({
                at
            }, i) => chain.push({
                id: `bend:${id}:${i}`,
                pos: [...at]
            }));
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
        return {
            title: String(group.title ?? ""),
            bounding,
            ...(group.color ? {
                color: group.color
            } : {}),
            interop: {
                format: format.id,
                key: group.key,
                title: String(group.title ?? ""),
                pos: [...group.bounding],
                at: bounding,
                ...(group.raw !== undefined ? {
                    raw: group.raw
                } : {})
            }
        };
    });
    const document = {
        last_node_id: nodes.length,
        last_link_id: links.length,
        nodes,
        links,
        groups,
        config: {},
        extra: {},
        version: 0.4
    };
    return {
        document,
        wires,
        reroutes: points.size + bends
    };
}

/** how far most items were moved together since they were read, so an export can leave that out */
function interopCommonShift(items) {
    const counts = new Map();
    let best = [0, 0],
        most = 0;
    for (const {
            pos,
            at
        }
        of items) {
        const shift = [Math.round(pos[0] - at[0]), Math.round(pos[1] - at[1])];
        const key = shift.join();
        const count = (counts.get(key) ?? 0) + 1;
        counts.set(key, count);
        if (count > most)[best, most] = [shift, count];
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
    const placed = [...own.map((node) => ({
            pos: node.pos,
            at: node.interop.at
        })), ...ownGroups.map((group) => ({
            pos: group._bounding,
            at: group.extra_fields.interop.at
        }))]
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
            return {
                key: keyOf.get(node.id),
                sourceKey: data.key,
                type: data.type,
                title: node.title,
                retitled: node.title !== data.title,
                pos: position(node.pos, data),
                properties: LiteGraph.cloneObject(node.properties ?? {}),
                disabled: node.mode === LiteGraph.NEVER,
                bypassed: node.mode === LiteGraph.BYPASS,
                ...(data.size && [0, 1].some((axis) => Math.abs(node.size[axis] - data.size[axis]) >= 1) ? {
                    resized: [0, 1].map((axis) => Math.round(node.size[axis] / scale[axis]))
                } : {}),
                raw: data.raw,
                outputs: (node.outputs ?? []).map((output) => output.interop_port),
                original: data.pos
            };
        }),
        edges: [],
        groups: ownGroups.map((group) => {
            const data = LiteGraph.cloneObject(group.extra_fields.interop);
            const size = [2, 3].map((i) => (Math.abs(group._bounding[i] - data.at[i]) < 1 ? data.pos[i] : Math.round(group._bounding[i] / scale[i - 2])));
            return {
                key: unique(data.key),
                sourceKey: data.key,
                title: group.title,
                retitled: group.title !== data.title,
                bounding: [...position(group._bounding, data), ...size],
                raw: data.raw,
                original: data.pos
            };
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
                foreign.edges.push({
                    from: {
                        node: keyOf.get(node.id),
                        port: output.interop_port
                    },
                    to: {
                        node: keyOf.get(target.id),
                        port: input?.interop_port
                    },
                    ...(points.length ? {
                        points
                    } : {})
                });
            }
        });
    }
    return foreign;
}

/** reads a text and adds it to a graph through `place`, which inserts a fragment; one undo step */
function interopInsert(graph, text, {
    canvas = null,
    action,
    options
}, place) {
    const result = typeof text === "string" ? Interop.read(text, options) : text;
    const refuse = (code, message) => ({
        ...result,
        ok: false,
        nodes: [],
        inserted: false,
        issues: [...result.issues, interopIssue("error", code, message)]
    });
    if (!result.ok) return {
        ...result,
        nodes: [],
        inserted: false
    };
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
        ({
            nodes,
            groups,
            skipped
        } = place(result.fragment));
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
    return {
        ...result,
        nodes,
        inserted: true
    };
}

/** creates what a palette entry with a sample holds */
function interopCreateSample(target, canvas, format, entry, {
    pos,
    select
}) {
    const read = Interop.read(entry.sample, {
        format: format.id,
        keepSecrets: false,
        _ports: entry.ports
    });
    const issues = read.issues.filter((issue) => issue.level !== "info"); // the notes were for whoever kept it
    const at = Array.from(pos ?? canvas?.graph_mouse ?? [0, 0], Math.round);
    const done = canvas ? Interop.insert(canvas, {
        ...read,
        issues
    }, {
        pos: at,
        select,
        action: "create"
    }) : Interop.load(target, {
        ...read,
        issues
    }, {
        pos: at,
        action: "create"
    });
    return {
        ok: done.inserted,
        node: done.nodes[0] ?? null,
        nodes: done.nodes,
        issues: done.issues
    };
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
        const entry = {
            title: format.id,
            support: {
                import: 1,
                export: 0
            },
            newKey: (key) => `${key || format.id}_${LiteGraph.uuidv4().slice(0, 8)}`,
            ...format
        };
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
        const entry = {
            format: data.format,
            types: new Map(data.types.map(interopPaletteEntry).map((type) => [type.id, type]))
        };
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
        for (const palette of interopPalettes)
            if (palette.format === id)
                for (const [type, entry] of palette.types) types.set(type, entry);
        return [...types.values()].sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
    },

    /** what the palettes say about one type of a format, or null */
    paletteType(id, type) {
        return interopPalettes.findLast((palette) => palette.format === id && palette.types.has(type))?.types.get(type) ?? null;
    },

    /** calls `listener` when formats or palettes are added or removed; returns a function that stops it */
    onChange(listener) {
        interopListeners.add(listener);
        return () => {
            interopListeners.delete(listener);
        };
    },

    /**
     * Creates a node of another editor from its palette, as one undo step.
     * @param {LGraphCanvas|LGraph} target - with a canvas, the node is selected
     * @param {string} id - the format
     * @param {string} type - the other editor's node type, or the `id` of a kept entry
     * @param {{pos?: number[], select?: boolean}} [options] pos: default the pointer, or [0, 0] without a canvas
     * @returns {{ok: boolean, node: LGraphNode|null, nodes?: LGraphNode[], issues: object[]}} nodes: all of a kept selection
     */
    create(target, id, type, {
        pos,
        select = true
    } = {}) {
        const canvas = target.insertFragment && "graph" in target && target.ds ? target : null;
        const graph = canvas ? canvas.graph : target;
        const issues = [];
        const report = interopReporter(issues);
        const fail = (code, message) => {
            report("error", code, message);
            return {
                ok: false,
                node: null,
                issues
            };
        };
        const format = interopFormats.get(id);
        if (!format) return fail("no-format", `The format ${id} is not registered or is turned off`);
        const entry = Interop.paletteType(id, type);
        if (entry?.sample) return interopCreateSample(target, canvas, format, entry, {
            pos,
            select
        });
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
            return {
                drift,
                pos: [0, 1].map((axis) => Math.round((data?.pos[axis] ?? 0) + (at[axis] - (now?.[axis] ?? 0)) / scale[axis]))
            };
        };
        const {
            near = null, ...node
        } = format.create(entry, {
            key,
            at,
            nodes,
            groups,
            like
        });
        const built = interopBuild(format, {
            nodes: [node],
            edges: [],
            groups: []
        }, report);
        const checked = LiteGraph.validateGraphData(built.document, {
            allowType: (name) => name === INTEROP_TYPE + id
        });
        if (!checked.ok) return fail("refused", `${format.title}: ${checked.report.issues[0]?.message ?? "the node was refused"}`);
        const fragment = {
            litegraph_fragment: 1,
            nodes: checked.data.nodes,
            links: [],
            groups: []
        };
        let made = null;
        graph.transact("interop.create", () => {
            [made = null] = (canvas ? canvas.insertFragment(fragment, at, {
                select
            }) : graph.insertFragment(fragment, at)).nodes;
            // as if it had been read with the items around it, which may have moved since
            if (made) made.interop.at = [0, 1].map((axis) => made.pos[axis] - (near?.drift[axis] ?? 0));
        });
        return made ? {
            ok: true,
            node: made,
            issues
        } : fail("not-inserted", "The node could not be created");
    },

    /**
     * Turns nodes into a palette entry, to create them again here or in another graph (`addPalette`).
     * The entry holds their text without credentials and without wires to other nodes.
     * @param {LGraph} graph
     * @param {LGraphNode[]} nodes - of one format
     * @param {{title?: string, category?: string, groups?: LGraphGroup[]}} [options]
     * @returns {{ok: boolean, format: string, entry: object|null, issues: object[]}}
     */
    keep(graph, nodes, {
        title = "",
        category = "Kept",
        groups = []
    } = {}) {
        const issues = [];
        const id = isInteropNode(nodes[0]) ? nodes[0].type.slice(INTEROP_TYPE.length) : "";
        const fail = (code, message, more = []) => ({
            ok: false,
            format: id,
            entry: null,
            issues: [...more, interopIssue("error", code, message)]
        });
        const format = interopFormats.get(id);
        if (!format || nodes.some((node) => node.type !== nodes[0].type)) return fail("mixed-nodes", "Choose nodes of one other editor");
        let sample;
        if (format.write) {
            // read and written once more: without credentials, and without what the nodes remember of others
            const [first, bare] = [Interop.write(graph, {
                format: id,
                nodes,
                groups
            }), new LiteGraph.LGraph()];
            if (!first.ok) return fail("not-kept", "The nodes could not be written", first.issues);
            const read = Interop.load(bare, first.text, {
                format: id,
                keepSecrets: false
            });
            if (!read.inserted) return fail("not-kept", "The nodes could not be read again", read.issues);
            issues.push(...read.issues.filter((issue) => issue.code === "secrets-removed"));
            for (const {
                    raw
                }
                of [...bare._nodes.map((node) => node.interop), ...bare._groups.map((group) => group.extra_fields?.interop ?? {})]) {
                if (!interopPlain(raw)) continue;
                for (const key of ["outside", "outsideGroup", "kept", "absent"]) delete raw[key];
                format.detach?.(raw);
            }
            const again = Interop.write(bare, {
                format: id
            });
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
            for (const [dir, slots] of [
                    ["in", node.inputs ?? []],
                    ["out", node.outputs ?? []]
                ]) {
                for (const slot of slots) {
                    const key = String(slot.interop_port);
                    if (!list.has(dir + key)) list.set(dir + key, {
                        key,
                        dir,
                        name: slot.name,
                        type: slot.type,
                        ...(slot.label ? {
                            label: slot.label
                        } : {}),
                        ...(slot.interop_multi ? {
                            multi: true
                        } : {})
                    });
                }
            }
            ports[node.interop.key] = [...list.values()];
        }
        const [node] = nodes;
        const known = Interop.paletteType(id, node.interop.type);
        const count = (slots) => new Set((slots ?? []).map((slot) => String(slot.interop_port))).size;
        const entry = {
            id: `kept:${LiteGraph.uuidv4()}`,
            type: node.interop.type,
            title: title.trim() || (nodes.length > 1 ? `${node.title} + ${nodes.length - 1}` : node.title),
            category,
            description: nodes.length > 1 ? `${nodes.length} nodes with their wires` : `A kept ${node.interop.type}`,
            ...(known?.color ? {
                color: known.color
            } : {}),
            ...(nodes.length === 1 ? {
                inputs: count(node.inputs),
                outputs: count(node.outputs)
            } : {}),
            sample,
            ports,
        };
        try {
            interopPaletteEntry(entry, 0);
        } catch (error) {
            return fail("not-kept", error.message);
        }
        return {
            ok: true,
            format: id,
            entry,
            issues
        };
    },

    /** @returns {Array<{id: string, title: string, support: {import: number, export: number}}>} */
    formats() {
        return interopSorted().map(({
            id,
            title,
            support,
            hint,
            extension
        }) => ({
            id,
            title,
            support: {
                ...support
            },
            ...(hint ? {
                hint
            } : {}),
            ...(extension ? {
                extension
            } : {})
        }));
    },

    /**
     * The part of a JSON file that `test` accepts: the file itself, or an entry one level inside it.
     * @returns {{path: string|number|null, graph: object, more: number}|null} more: how many others there are
     */
    _find(json, test) {
        if (test(json)) return {
            path: null,
            graph: json,
            more: 0
        };
        if (!json || typeof json !== "object") return null;
        const paths = Object.keys(json).filter((key) => test(json[key]));
        return paths.length ? {
            path: paths[0],
            graph: json[paths[0]],
            more: paths.length - 1
        } : null;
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
            try {
                score = Number(format.detect(String(text ?? ""), json)) || 0;
            } catch {
                score = 0;
            }
            if (score >= INTEROP_LIKELY) found.push({
                id: format.id,
                title: format.title,
                score
            });
        }
        return found.sort((a, b) => b.score - a.score);
    },

    /**
     * Reads a text without touching any graph.
     * @param {string} text
     * @param {{format?: string, keepSecrets?: boolean}} [options] format: skips detection
     * @returns {{ok: boolean, format: string|null, foreign: object|null, fragment: object|null, issues: object[], counts: object|null}}
     */
    read(text, {
        format: id = null,
        keepSecrets = !!LiteGraph.settings?.get(INTEROP_KEEP_SECRETS),
        _ports = null
    } = {}) {
        const issues = [];
        const report = interopReporter(issues);
        const fail = (code, message, format = id) => {
            report("error", code, message);
            return {
                ok: false,
                format,
                foreign: null,
                fragment: null,
                issues,
                counts: null
            };
        };
        const limit = (name, fallback) => LiteGraph.settings?.get(`LiteGraph.Loader.${name}`) ?? fallback;
        const limits = {
            maxDocumentSize: limit("MaxDocumentSize", 67108864),
            maxNodes: limit("MaxNodes", 10000),
            maxDepth: limit("MaxValueDepth", 64)
        };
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
            foreign = format.parse(text, json, {
                issue: report,
                keepSecrets,
                limits,
                lookup: interopLookup(id)
            });
        } catch (error) {
            return fail("unreadable", `${format.title}: ${error.message}`);
        }
        if (!foreign?.nodes?.length && !foreign?.groups?.length) return fail("no-nodes", `${format.title}: no nodes found`);
        if (foreign.nodes.length > limits.maxNodes) return fail("too-many-nodes", `${foreign.nodes.length} nodes, more than ${limits.maxNodes} (LiteGraph.Loader.MaxNodes)`);
        foreign = {
            edges: [],
            groups: [],
            ...foreign
        };
        if (_ports) foreign.groups = foreign.groups.filter((group) => !group.raw?.doc); // a kept node brings no file with it
        for (const node of _ports ? foreign.nodes : [])
            if (Object.hasOwn(_ports, node.key)) node.ports = _ports[node.key].map((port) => ({
                ...port
            }));
        const built = interopBuild(format, foreign, report);
        const checked = LiteGraph.validateGraphData(built.document, {
            allowType: (type) => type === INTEROP_TYPE + format.id
        });
        if (!checked.ok) {
            const first = checked.report.issues.find((issue) => issue.severity === "error") ?? checked.report.issues[0];
            return fail("refused", `${format.title}: ${first?.message ?? "the graph was refused"}`);
        }
        for (const issue of checked.report.issues) report("warn", issue.code, issue.message);
        const nodes = checked.data.nodes.map((node) => {
            node.inputs?.forEach((input) => {
                input.link = null;
            });
            node.outputs?.forEach((output) => {
                output.links = null;
            });
            return node;
        });
        const fragment = {
            litegraph_fragment: 1,
            nodes,
            links: built.wires,
            groups: checked.data.groups
        };
        return {
            ok: true,
            format: format.id,
            foreign,
            fragment,
            issues,
            counts: {
                nodes: nodes.length,
                wires: built.wires.length,
                groups: fragment.groups.length,
                reroutes: built.reroutes
            }
        };
    },

    /**
     * Reads a text and adds it to the graph a canvas shows, as one undo step.
     * @param {LGraphCanvas} canvas
     * @param {string|object} text - the text, or a result of `read`
     * @param {{format?: string, pos?: number[], select?: boolean, keepSecrets?: boolean, action?: string}} [options]
     *   action: what the user does, for a host policy: "paste" (default), "drop" or "import"
     * @returns {object} the read result with `nodes` and `inserted`; `ok: false` leaves the graph as it was
     */
    insert(canvas, text, {
        pos = canvas.graph_mouse,
        select = true,
        action = "paste",
        ...options
    } = {}) {
        return interopInsert(canvas.graph, text, {
            canvas,
            action,
            options
        }, (fragment) => canvas.insertFragment(fragment, pos, {
            select
        }));
    },

    /**
     * Reads a text and adds it to a graph without a canvas, as `insert` does.
     * @param {LGraph} graph
     * @param {string|object} text - the text, or a result of `read`
     * @param {{format?: string, pos?: number[], keepSecrets?: boolean, action?: string}} [options]
     *   pos: default the places in the text; action: for a host policy, default "import"
     * @returns {object} as `insert`
     */
    load(graph, text, {
        pos = null,
        action = "import",
        ...options
    } = {}) {
        return interopInsert(graph, text, {
            action,
            options
        }, (fragment) => graph.insertFragment(fragment, pos));
    },

    /** the formats with nodes in a graph that can be written, with their node counts */
    writable(graph) {
        return interopSorted().filter((format) => format.write)
            .map((format) => ({
                id: format.id,
                title: format.title,
                count: (graph?._nodes ?? []).filter((node) => node.type === INTEROP_TYPE + format.id).length
            }))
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
    write(graph, {
        format: id,
        nodes = graph._nodes,
        groups = graph._groups,
        complete = false,
        verify = false
    }) {
        const issues = [];
        const report = interopReporter(issues);
        const format = interopFormats.get(id);
        const fail = (code, message) => {
            report("error", code, message);
            return {
                ok: false,
                text: "",
                issues
            };
        };
        if (!format) return fail("no-format", `The format ${id} is not registered or is turned off`);
        if (!format.write) return fail("read-only-format", `${format.title} can be read, but not written yet`);
        const foreign = interopExtract(format, graph, nodes, groups, report);
        if (!foreign.nodes.length) return fail("no-nodes", `There are no ${format.title} nodes to write`);
        let text;
        try {
            text = format.write(foreign, {
                issue: report,
                complete,
                lookup: interopLookup(id)
            });
        } catch (error) {
            return fail("not-written", `${format.title}: ${error.message}`);
        }
        const secrets = [...new Set(Interop._dropSecrets(Interop._json(text), [], (name, value) => Interop.paletteTypes(id).some((entry) => entry.fields[name]?.value === value)))]; // of a copy: the text keeps them
        if (secrets.length) report("warn", "secrets-included", `The text contains credentials (${secrets.join(", ")}): look before you share it`);
        if (verify) {
            const again = Interop.read(text, {
                format: id,
                keepSecrets: true
            });
            // the writer has just numbered copies and dropped what it reported: compare with its own input
            const [had, has] = [foreign, again.foreign ?? {
                nodes: [],
                edges: []
            }].map((side) => ({
                nodes: side.nodes.length,
                wires: new Set(side.edges.map((edge) => JSON.stringify([edge.from, edge.to]))).size
            }));
            if (!again.ok) report("error", "not-verified", `The written text cannot be read again: ${again.issues.at(-1)?.message ?? ""}`);
            else if (had.nodes !== has.nodes || had.wires !== has.wires) report("warn", "not-verified", `Read again, the text has ${interopCount(has.nodes, "node")} and ${interopCount(has.wires, "wire")}, the graph ${had.nodes} and ${had.wires}`);
        }
        return {
            ok: true,
            text,
            issues
        };
    },
};

// ---- the system clipboard ----

/** the last foreign text pasted, our last text on the system clipboard, and a foreign text an unshared copy has outdated */
const interopClipboard = {
    seen: null,
    own: null,
    stale: null
};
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
    try {
        document.execCommand?.("copy");
    } catch {
        /* not allowed: the Clipboard API below */ }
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
    return Interop.write(canvas.graph, {
        format: id,
        nodes,
        groups: interopSelectedGroups(canvas)
    }).text;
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
    try {
        return globalThis.localStorage?.getItem("litegrapheditor_clipboard") === text;
    } catch {
        return false;
    }
}

/** A LiteGraph fragment from another site or program: checked like an opened file. Null when refused. */
function interopCheckFragment(data) {
    const {
        nodes,
        groups = [],
        links = []
    } = data;
    if (!Array.isArray(nodes) || !Array.isArray(groups) || !Array.isArray(links)) return null;
    const document = {
        nodes: nodes.map((node, i) => (interopPlain(node) ? {
            ...node,
            id: i + 1
        } : node)),
        links: [],
        groups,
        version: 0.4
    };
    const checked = LiteGraph.validateGraphData(document, {
        repair: true
    });
    if (!checked.ok || checked.data.nodes.length !== nodes.length) return null;
    const maxLinks = LiteGraph.settings.get("LiteGraph.Loader.MaxLinks") ?? 50000;
    const index = (value, end = Infinity) => Number.isInteger(value) && value >= 0 && value < end;
    const point = (item) => interopPlain(item) && Array.isArray(item.pos) && Number.isFinite(item.pos[0]) && Number.isFinite(item.pos[1]);
    const wires = links.slice(0, maxLinks).filter((link) => Array.isArray(link) && index(link[0], nodes.length) && index(link[1]) && index(link[2], nodes.length) && index(link[3]))
        .map(([from, output, to, input, , chain, look]) => [from, output, to, input, null, Array.isArray(chain) ? chain.filter(point) : [], ...(interopPlain(look) ? [look] : [])]);
    return {
        litegraph_fragment: 1,
        nodes: checked.data.nodes,
        links: wires,
        groups: checked.data.groups ?? []
    };
}

const interopCount = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** why the node profile or host policy refuses to add nodes of a format this way; "" when it does not */
function interopDenied(graph, canvas, action, format) {
    const {
        profiles
    } = LiteGraph;
    if (!profiles?.active) return "";
    const context = {
        graph,
        ...(canvas ? {
            canvas
        } : {})
    };
    const denied = [profiles.canPerform(action, context), profiles.canPerform("create", {
        ...context,
        type: INTEROP_TYPE + format
    })].find((decision) => !decision.allowed);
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
    const result = Interop.insert(canvas, text, {
        pos
    });
    if (!result.inserted) { // refused, or it could be two formats: the dialog says why and lets the user choose
        showInteropImport(canvas, {
            text,
            pos
        });
        return;
    }
    const issues = [...result.issues].sort((a, b) => (a.level === "info") - (b.level === "info"));
    if (!issues.length) return;
    const {
        title
    } = Interop.formats().find((format) => format.id === result.format);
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
    const {
        text,
        name,
        pos
    } = event.detail;
    if (canvas.read_only || !LiteGraph.settings.get(INTEROP_DROP)) return;
    // a file LiteGraph opens itself is left to it, except where a workbench is for foreign graphs
    if (!Interop.detect(text).some(({
            id
        }) => canvas.interop_workbench || !interopFormats.get(id).native)) return;
    if (showInteropImport(canvas, {
            text,
            pos,
            name
        })) event.preventDefault();
}

/** Replaces the nodes and groups of the graph on screen with a read result, as one undo step. */
function interopReplace(canvas, result) {
    const {
        graph
    } = canvas;
    // checked before anything is removed
    if (canvas.read_only || !result.ok || interopDenied(canvas.graph, canvas, "import", result.format)) return Interop.insert(canvas, result, {
        action: "import"
    });
    return graph.transact("interop.replace", () => {
        for (const item of [...graph._nodes, ...graph._groups]) graph.remove(item);
        const done = Interop.insert(canvas, result, {
            pos: [0, 0],
            select: false,
            action: "import"
        });
        canvas.fitGraph();
        return done;
    });
}

// ---- dialogs ----

function interopPanel(canvas, title, id) {
    if (!canvas?.canvas?.parentNode || typeof document === "undefined") return null;
    interopPanels.get(canvas)?.close();
    const panel = canvas.createPanel(title, {
        closable: true,
        width: 520,
        id,
        window: canvas.getCanvasWindow?.()
    });
    panel.id = id;
    panel.classList.add("settings");
    panel.addDisposer(canvas.events?.on("disposed", () => panel.close()));
    panel.addDisposer(() => {
        if (interopPanels.get(canvas) === panel) interopPanels.delete(canvas);
    });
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
    Object.assign(area.style, {
        font: "var(--lg-panel-mono)",
        whiteSpace: "pre",
        flex: "none"
    });
    area.setAttribute("aria-label", readOnly ? "Graph text" : "Paste a graph here");
    panel.content.appendChild(area);
    return area;
}

/** "A, B or C" */
const interopTitles = (last) => Interop.formats().map((format) => format.title).join(", ").replace(/, ([^,]*)$/, `${last}$1`);

const INTEROP_MARKS = {
    error: "✕ ",
    warn: "⚠ ",
    info: "· "
};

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
export function showInteropImport(canvas, {
    text = "",
    pos = [canvas.graph_mouse[0], canvas.graph_mouse[1]],
    name = ""
} = {}) {
    const panel = interopPanel(canvas, name ? `Open ${name}` : "Paste from another editor", "interop-import-panel");
    if (!panel) return null;
    if (!name) panel.addNote(`Paste nodes copied from ${interopTitles(" or ") || "an editor (no format is turned on)"}.`);
    const area = interopTextArea(panel, text, false);
    const box = panel.ownerDocument.createElement("div");
    box.className = "lg-note interop-report";
    box.setAttribute("role", "status");
    Object.assign(box.style, {
        maxHeight: "160px",
        overflow: "auto"
    });
    let choice = null;
    const formats = panel.ownerDocument.createElement("select");
    formats.setAttribute("aria-label", "Format");
    formats.className = "lg-input lg-sort";
    formats.style.marginTop = "6px";
    for (const [value, text] of [
            ["", "Detect the format"], ...Interop.formats().map((format) => [format.id, format.title])
        ]) {
        const option = panel.ownerDocument.createElement("option");
        option.value = value;
        option.textContent = text;
        formats.appendChild(option);
    }
    panel.content.append(formats, box);
    let result = null;
    const check = () => {
        choice = formats.value || null;
        result = area.value.trim() ? Interop.read(area.value, {
            format: choice
        }) : null;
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
    const buttons = [button("Add to graph", (read) => Interop.insert(canvas, read, {
        pos,
        action: name ? "drop" : "paste"
    }))];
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
export function showInteropExport(canvas, id, {
    node = null
} = {}) {
    const graph = canvas.graph;
    const type = INTEROP_TYPE + id;
    const chosen = Object.values(canvas.selected_nodes ?? {});
    const selected = node && !chosen.includes(node) ? [node] : chosen.filter((item) => item.type === type);
    const groups = selected.length ? interopSelectedGroups(canvas) : graph._groups;
    const result = Interop.write(graph, {
        format: id,
        nodes: selected.length ? selected : graph._nodes,
        groups,
        verify: true
    });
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
    const result = Interop.write(canvas.graph, {
        format: id,
        nodes,
        groups: selected.length ? interopSelectedGroups(canvas) : canvas.graph._groups,
        verify: true
    });
    const copied = result.ok && !result.issues.some((issue) => issue.level === "error") && await interopWriteClipboard(canvas, result.text);
    return {
        ...result,
        copied,
        count: nodes.filter((node) => node.type === type).length
    };
}

/** what the other editor stored for a node, with the settings as they are now */
export function interopSourceText(node) {
    const {
        raw
    } = node.interop;
    return typeof raw === "string" ? raw : JSON.stringify(raw?.item ?? {
        ...(raw?.data ?? raw),
        ...node.properties
    }, null, 2);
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
    settings: [{
            id: INTEROP_KEEP_SECRETS,
            name: "Keep credentials in graphs pasted from other editors",
            default: false,
            type: "boolean",
            tooltip: "On: credential fields in pasted text stay in the node, in saved graphs and in copies. Off: they are removed when the text is read, and the report names them."
        },
        {
            id: INTEROP_PASTE,
            name: "Ctrl+V pastes from other editors",
            default: false,
            type: "boolean",
            tooltip: "On: Ctrl+V looks at the system clipboard first and adds a graph it recognises; anything else pastes LiteGraph's own copy. Off: Ctrl+V only pastes LiteGraph's own copy. Works best with the next setting on."
        },
        {
            id: INTEROP_COPY,
            name: "Copy also writes the system clipboard",
            default: false,
            type: "boolean",
            tooltip: "On: copied nodes also go to the system clipboard as text, so Ctrl+V always finds the newest copy, also in another browser or site. Off: they stay in LiteGraph's own clipboard."
        },
        {
            id: INTEROP_COPY_HOST,
            name: "Copy nodes of another editor as its own text",
            default: false,
            type: "boolean",
            tooltip: "On: Ctrl+C on nodes that all come from one other editor puts that editor's text on the system clipboard, ready to paste there. Pasting here still keeps everything. Off: they are copied like LiteGraph nodes."
        },
        {
            id: INTEROP_LOOK,
            name: "Show the other editor's colours and warnings",
            default: true,
            type: "boolean",
            tooltip: "On: a node of another editor has a strip in that editor's colour, and a mark when a setting it needs is missing. Off: it looks like any other node."
        },
        {
            id: INTEROP_DROP,
            name: "Dropped files may be graphs of other editors",
            default: true,
            type: "boolean",
            tooltip: "On: a dropped .json, .txt, .canvas or .gltf file with a graph of another editor opens a dialog to add it or replace the graph. Off: such files are treated like any other."
        },
    ],
    commands: [{
            id: "litegraph.interop.paste",
            label: "Paste from another editor…",
            category: "edit",
            when: (ctx) => !!ctx.canvas?.graph && !ctx.canvas.read_only && interopFormats.size > 0,
            run: (ctx) => !!showInteropImport(ctx.canvas),
        },
        {
            id: "litegraph.interop.source",
            label: "Show original data",
            category: "nodes",
            when: (ctx) => !!ctx.canvas && isInteropNode(ctx.node ?? ctx.selectedNodes?.[0]),
            run: (ctx) => !!showInteropSource(ctx.canvas, ctx.node ?? ctx.selectedNodes[0]),
        },
    ],
    setup(ctx) {
        ctx.menus.register("canvas", (menu) => [
            null,
            {
                command: "litegraph.interop.paste"
            },
            ...Interop.writable(menu.graph).map(({
                id,
                title
            }) => ({
                id: `litegraph.interop.copyAs.${id}`,
                content: `Copy as ${title}…`,
                callback: () => {
                    showInteropExport(menu.canvas, id);
                }
            })),
        ]);
        ctx.menus.register("node", (menu) => {
            if (!isInteropNode(menu.node)) return [];
            const format = interopFormats.get(menu.node.type.slice(INTEROP_TYPE.length));
            return [null, {
                command: "litegraph.interop.source"
            }, ...(format?.write ? [{
                id: `litegraph.interop.copyNodeAs.${format.id}`,
                content: `Copy as ${format.title}…`,
                callback: () => {
                    showInteropExport(menu.canvas, format.id, {
                        node: menu.node
                    });
                }
            }] : [])];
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

/**
 * The parts of an editor for another host's graphs, around a canvas the page already has: a toolbar,
 * the host's node list, and an inspector with the node's settings, its original data and a report.
 * Each part goes into an element the page gives; parts without an element are left out.
 *
 *     const workbench = new InteropWorkbench(canvas, { toolbar, palette, inspector, format: "node-red" });
 *     workbench.dispose();
 *
 * `packs` offers more node lists to switch on: `[{id, title, types?: string[], load(): Promise<palette>}]`.
 * `kept` stores the nodes the user keeps: `{load(): string|null, save(text)}`; without it they last until the page closes.
 *
 * Names, descriptions and data of the other editor are only ever shown as text. Edits are one undo
 * step each. Nothing runs.
 */

const INTEROP_DRAG_MIME = "application/x-litegraph-interop";
const INTEROP_LONG_TEXT = 60;
const INTEROP_TABS = [
    ["node", "Node"],
    ["source", "Original"],
    ["report", "Report"]
];
const INTEROP_LEVELS = ["", "can be viewed", "can be edited and sent back"];

export class InteropWorkbench {

    constructor(canvas, {
        toolbar = null,
        palette = null,
        inspector = null,
        format = null,
        packs = [],
        kept = null,
        lists = null
    } = {}) {
        this.canvas = canvas;
        canvas.interop_workbench = this; // files LiteGraph would open itself are for the workbench here
        this.format = Interop.formats().some((entry) => entry.id === format) ? format : Interop.formats()[0]?.id ?? "";
        this.tab = "node";
        this.query = "";
        this.issues = [];
        this.fileName = "";
        this._parts = {
            toolbar,
            palette,
            inspector
        };
        this._disposers = [];
        this._packs = packs.map((pack) => ({
            ...pack,
            remove: null,
            loading: null
        }));
        this._keptStore = kept;
        this._listStore = lists;
        this._lists = []; // loaded by the user: {name, palette, remove}
        this._kept = new Map(); // format -> {entries, remove}
        this._document = canvas.canvas.ownerDocument;
        this._listenGraph();
        const refresh = () => this._schedule();
        this._listen(canvas.events, "selection-changed", refresh);
        this._listen(canvas.events, "canvas-graph-changed", () => {
            this._listenGraph();
            refresh();
        });
        this._listen(canvas.events, "disposed", () => this.dispose());
        this._disposers.push(Interop.onChange(() => this._formatsChanged()));
        if (palette) this._acceptDrops();
        for (const [part, element] of Object.entries(this._parts)) element?.classList.add("lg-interop", `lg-interop-${part}`);
        try {
            this._loadKept(kept?.load() ?? "");
        } catch (error) {
            this._setIssues([{
                level: "warn",
                code: "kept-nodes",
                message: `Your kept nodes could not be loaded: ${error.message}`
            }]);
        }
        if (lists) this._loadLists();
        this._drawToolbar();
        this._drawPalette();
        this._drawInspector();
    }

    dispose() {
        if (this._disposed) return;
        this._disposed = true;
        if (this.canvas.interop_workbench === this) this.canvas.interop_workbench = null;
        this._stopGraph?.();
        for (const dispose of this._disposers.splice(0)) dispose();
        for (const {
                remove
            }
            of [...this._packs, ...this._kept.values(), ...this._lists.splice(0)]) remove?.();
        for (const [part, element] of Object.entries(this._parts)) {
            element?.classList.remove("lg-interop", `lg-interop-${part}`);
            element?.replaceChildren();
        }
    }

    setFormat(id) {
        if (!Interop.formats().some((entry) => entry.id === id)) throw new RangeError(`unknown format ${id}`);
        this.format = id;
        this.query = "";
        this._drawToolbar();
        this._drawPalette();
        this._drawInspector();
    }

    /** creates a node of the chosen format; without a place, in the middle of what is on screen */
    create(type, pos = null) {
        const {
            ds
        } = this.canvas;
        const middle = [0, 1].map((axis) => (this.canvas.canvas[axis ? "clientHeight" : "clientWidth"] || 0) / 2 / ds.scale - ds.offset[axis]);
        // several clicks in a row do not hide one node behind the other
        while (!pos && this.canvas.graph?._nodes.some((node) => Math.abs(node.pos[0] - middle[0]) < 10 && Math.abs(node.pos[1] - middle[1]) < 10)) middle.forEach((_value, axis) => {
            middle[axis] += 30;
        });
        const result = Interop.create(this.canvas, this.format, type, {
            pos: pos ?? middle
        });
        this._setIssues(result.issues);
        return result.node;
    }

    /** the whole graph as a file the other editor opens, with its report */
    exportFile() {
        const result = Interop.write(this.canvas.graph, {
            format: this.format,
            complete: true,
            verify: true
        });
        this._setIssues(result.issues);
        return result;
    }

    /** copies the selected nodes (or all) as the other editor's text; call it inside a click */
    async copy() {
        const result = await copyInteropText(this.canvas, this.format);
        this._setIssues(result.issues);
        if (result.copied) this.canvas.showExecutionNotice(`${result.count} node${result.count === 1 ? "" : "s"} copied as ${this._title}: paste there`);
        else if (result.ok) showInteropExport(this.canvas, this.format); // the browser refused: copy by hand
        return result;
    }

    /** keeps the selected nodes as one entry of the node list */
    keep(title = "") {
        const nodes = this._selected;
        if (!nodes.length) return null;
        const groups = [...(this.canvas._selected_items ?? [])].filter((item) => item instanceof LiteGraph.LGraphGroup);
        const {
            ok,
            format,
            entry,
            issues
        } = Interop.keep(this.canvas.graph, nodes, {
            title,
            groups
        });
        this._setIssues(issues);
        if (!ok) return null;
        this._setKept(format, [...(this._kept.get(format)?.entries ?? []), entry]);
        this._storeKept();
        return entry;
    }

    /** removes a kept entry; nodes made from it stay */
    forget(id) {
        for (const [format, {
                entries
            }] of [...this._kept]) {
            if (!entries.some((entry) => entry.id === id)) continue;
            this._setKept(format, entries.filter((entry) => entry.id !== id));
            this._storeKept();
        }
    }

    /** switches a node list of `packs` on or off */
    async setPack(id, on) {
        const pack = this._packs.find((entry) => entry.id === id);
        if (!pack) throw new RangeError(`unknown node list ${id}`);
        pack.wanted = on;
        if (!on) {
            pack.remove?.();
            pack.remove = null;
        } else if (!pack.remove) {
            try {
                const data = await (pack.loading ??= Promise.resolve(pack.load()));
                // switched off, or the page left, while it loaded
                if (pack.wanted && !pack.remove && !this._disposed) pack.remove = Interop.addPalette(data);
            } catch (error) {
                pack.wanted = false;
                this._setIssues([{
                    level: "error",
                    code: "palette",
                    message: `${pack.title}: ${error.message}`
                }]);
            } finally {
                pack.loading = null;
            }
        }
        if (!this._disposed) this._drawPalette();
    }

    /** the ids of the node lists that are on */
    get activePacks() {
        return this._packs.filter((pack) => pack.remove).map((pack) => pack.id);
    }

    /** the node lists the user has switched on, also those still loading */
    get wantedPacks() {
        return this._packs.filter((pack) => pack.wanted).map((pack) => pack.id);
    }

    // ---- kept nodes ----

    get _title() {
        return Interop.formats().find((entry) => entry.id === this.format)?.title ?? this.format;
    }

    get _selected() {
        return Object.values(this.canvas.selected_nodes ?? {}).filter(isInteropNode);
    }

    _setKept(format, entries) {
        const remove = entries.length ? Interop.addPalette({
            litegraph_palette: 1,
            format,
            types: entries
        }) : null;
        const before = this._kept.get(format)?.remove;
        this._kept.set(format, {
            entries,
            remove
        });
        before?.();
        this._formatsChanged();
    }

    _loadKept(text) {
        const lists = text ? JSON.parse(text) : [];
        if (!Array.isArray(lists)) throw new TypeError("the stored list is damaged");
        for (const {
                format,
                types
            }
            of lists) this._setKept(format, types);
    }

    _storeKept() {
        const lists = [...this._kept].filter(([, {
            entries
        }]) => entries.length).map(([format, {
            entries
        }]) => ({
            litegraph_palette: 1,
            format,
            types: entries
        }));
        try {
            this._keptStore?.save(JSON.stringify(lists));
        } catch (error) {
            this._setIssues([{
                level: "warn",
                code: "kept-nodes",
                message: `Kept until this page closes, because storing failed: ${error.message}`
            }]);
        }
    }

    // ---- what it follows ----

    _listen(target, type, listener) {
        target.on(type, listener);
        this._disposers.push(() => target.off(type, listener));
    }

    _listenGraph() {
        this._stopGraph?.();
        const {
            graph
        } = this.canvas;
        if (!graph) return;
        const refresh = () => this._schedule();
        graph.events.on("graph-changed", refresh);
        this._stopGraph = () => graph.events.off("graph-changed", refresh);
    }

    /** one redraw for a burst of changes; the field being typed in keeps its focus */
    _schedule() {
        if (this._pending || this._disposed) return;
        this._pending = true;
        queueMicrotask(() => {
            this._pending = false;
            if (!this._disposed) this._drawInspector();
        });
    }

    _formatsChanged() {
        const ids = Interop.formats().map((entry) => entry.id);
        if (!ids.includes(this.format)) this.format = ids[0] ?? "";
        this._drawToolbar();
        this._drawPalette();
        this._drawInspector();
    }

    _setIssues(issues) {
        this.issues = issues;
        if (issues.some((issue) => issue.level !== "info")) this.tab = "report";
        this._drawInspector();
    }

    _acceptDrops() {
        const area = this.canvas.canvas.parentNode ?? this.canvas.canvas;
        const onDrop = (event) => {
            const type = event.dataTransfer?.getData(INTEROP_DRAG_MIME);
            if (!type || event.target !== this.canvas.canvas) return;
            event.preventDefault();
            event.stopPropagation();
            this.canvas.adjustMouseEvent(event);
            this.create(type, [event.canvasX, event.canvasY]);
        };
        area.addEventListener("drop", onDrop, true);
        this._disposers.push(() => area.removeEventListener("drop", onDrop, true));
    }

    // ---- drawing ----

    _element(tag, {
        text,
        className,
        ...attributes
    } = {}, children = []) {
        const element = this._document.createElement(tag);
        if (text !== undefined) element.textContent = text;
        if (className) element.className = className;
        for (const [name, value] of Object.entries(attributes)) {
            if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
            else if (value !== false && value !== null && value !== undefined) element.setAttribute(name, value === true ? "" : value);
        }
        element.append(...children);
        return element;
    }

    _button(text, onclick, attributes = {}) {
        return this._element("button", {
            type: "button",
            text,
            onclick,
            ...attributes
        });
    }

    _drawToolbar() {
        const {
            toolbar
        } = this._parts;
        if (!toolbar) return;
        const formats = Interop.formats();
        const format = formats.find((entry) => entry.id === this.format);
        const select = this._element("select", {
                "aria-label": "Editor to work with",
                onchange: () => this.setFormat(select.value)
            },
            formats.map(({
                id,
                title
            }) => this._element("option", {
                value: id,
                text: title
            })));
        select.value = this.format;
        const file = this._element("input", {
            type: "file",
            accept: ".json,.txt,.canvas,.gltf",
            hidden: true,
            onchange: () => this._openFile(file)
        });
        const known = Interop.paletteTypes(this.format).filter((entry) => !entry.hidden).length;
        const level = !format ? "No format is turned on" :
            `Its graphs ${INTEROP_LEVELS[Math.max(format.support.import, format.support.export)] || "can be read"}${known ? `; ${known} node types can be created here` : ""}`;
        toolbar.replaceChildren(select,
            this._button("Paste…", () => showInteropImport(this.canvas)),
            this._button("Open…", () => file.click()), file,
            this._button("Copy", () => this.copy(), {
                disabled: !format?.support.export,
                title: "Copies the selected nodes, or all, as text of the other editor"
            }),
            this._button("Save file", () => this._saveFile(), {
                disabled: !format?.support.export,
                title: "Saves the whole graph as a file of the other editor"
            }),
            this._element("span", {
                className: "lg-interop-level",
                role: "status",
                text: level
            }));
    }

    async _openFile(input) {
        const [file] = input.files;
        input.value = "";
        if (!file) return;
        this.fileName = file.name;
        showInteropImport(this.canvas, {
            text: await file.text(),
            pos: [0, 0],
            name: file.name
        });
    }

    async _openPalette(input) {
        const [file] = input.files;
        input.value = "";
        if (!file) return;
        try {
            const palette = Interop.readPalette(await file.text());
            this._addList(file.name, palette);
            this._storeLists();
            const {
                problems = [], format
            } = palette;
            if (format !== this.format) this.setFormat(format);
            this._drawPalette();
            this._setIssues(problems.slice(0, 50).map((problem) => ({
                level: "info",
                code: "palette",
                message: `Left out: ${problem}`
            })));
        } catch (error) {
            this._setIssues([{
                level: "error",
                code: "palette",
                message: `${file.name}: ${error.message}`
            }]);
        }
    }

    /** a list of the same name is replaced */
    _addList(name, palette) {
        const remove = Interop.addPalette(palette);
        const old = this._lists.find((list) => list.name === name);
        this._lists = [...this._lists.filter((list) => list !== old), {
            name,
            palette,
            remove
        }];
        old?.remove();
    }

    /** lists the user loaded earlier; the host may keep them in a slow place */
    async _loadLists() {
        try {
            for (const {
                    name,
                    palette
                }
                of(await this._listStore?.load()) ?? [])
                if (!this._disposed && !this._lists.some((list) => list.name === name)) this._addList(name, palette);
        } catch (error) {
            this._setIssues([{
                level: "warn",
                code: "palette",
                message: `Your node lists could not be loaded: ${error.message}`
            }]);
        }
        if (!this._disposed) this._drawPalette();
    }

    async _storeLists() {
        try {
            await this._listStore?.save(this._lists.map(({
                name,
                palette
            }) => ({
                name,
                palette
            })));
        } catch (error) {
            this._setIssues([{
                level: "warn",
                code: "palette",
                message: `The node list works now, but could not be stored: ${error.message}`
            }]);
        }
    }

    /** takes a list away that the user loaded */
    removeList(name) {
        const list = this._lists.find((entry) => entry.name === name);
        if (!list) return;
        this._lists = this._lists.filter((entry) => entry !== list);
        list.remove();
        this._storeLists();
        this._drawPalette();
    }

    _saveFile() {
        const result = this.exportFile();
        if (!result.ok) return;
        this._download(result.text, this.fileName || `${this.format}-graph.${Interop.formats().find((format) => format.id === this.format)?.extension ?? "json"}`);
    }

    _download(text, name) {
        const {
            URL,
            Blob
        } = this._document.defaultView;
        const url = URL.createObjectURL(new Blob([text], {
            type: "application/json"
        }));
        this._element("a", {
            href: url,
            download: name
        }).click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    _drawPalette() {
        const {
            palette
        } = this._parts;
        if (!palette) return;
        const types = Interop.paletteTypes(this.format).filter((entry) => !entry.hidden);
        const list = this._element("div", {
            className: "lg-interop-types"
        });
        const draw = () => {
            const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
            const shown = types.filter((entry) => words.every((word) => `${entry.title} ${entry.type} ${entry.category} ${entry.description}`.toLowerCase().includes(word)));
            const sections = new Map();
            for (const entry of shown) {
                const name = entry.config && !entry.sample ? "configuration" : entry.category;
                sections.set(name, [...(sections.get(name) ?? []), entry]);
            }
            list.replaceChildren(...[...sections].sort(([, [a]], [, [b]]) => !!b.sample - !!a.sample || a.config - b.config).map(([category, entries]) =>
                this._element("details", {
                    open: true
                }, [this._element("summary", {
                    text: category.replaceAll("_", " ")
                }), ...entries.map((entry) => this._typeButton(entry))])));
            if (!shown.length) {
                list.append(this._element("p", {
                    text: types.length ? "No node matches." : "No node list for this editor yet. Paste or open a graph, select nodes and choose “Keep in the node list” to use them again."
                }));
            }
        };
        const search = this._element("input", {
            type: "search",
            placeholder: "Search nodes",
            "aria-label": "Search nodes",
            oninput: () => {
                this.query = search.value;
                draw();
            }
        });
        search.value = this.query;
        palette.replaceChildren(...(types.length ? [search] : []), list, this._drawLists());
        draw();
    }

    /** the switches of the node lists */
    _drawLists() {
        const file = this._element("input", {
            type: "file",
            accept: ".json",
            hidden: true,
            onchange: () => this._openPalette(file)
        });
        const rows = this._packs.filter((pack) => (pack.format ?? "node-red") === this.format).map((pack) => {
            const input = this._element("input", {
                type: "checkbox",
                onchange: () => this.setPack(pack.id, input.checked)
            });
            input.checked = !!pack.remove || !!pack.wanted;
            return this._element("label", {
                title: pack.description
            }, [input, this._element("span", {
                text: pack.title
            })]);
        });
        for (const {
                name
            }
            of this._lists.filter(({
                palette
            }) => palette.format === this.format)) {
            rows.push(this._element("div", {
                className: "lg-interop-kept"
            }, [this._element("span", {
                text: name
            }), this._button("×", () => this.removeList(name), {
                title: `Remove the list ${name}`,
                "aria-label": `Remove the list ${name}`
            })]));
        }
        const {
            hint
        } = Interop.formats().find((format) => format.id === this.format) ?? {};
        if (hint) rows.push(this._element("p", {
            text: hint
        }));
        const kept = this._kept.get(this.format)?.entries.length;
        const lists = this._element("details", {
            className: "lg-interop-lists",
            open: this._listsOpen,
            ontoggle: () => {
                this._listsOpen = lists.open;
            }
        }, [this._element("summary", {
                text: "Node lists"
            }), ...rows,
            this._button("Load a list…", () => file.click()), ...(kept ? [this._button(`Save my ${kept} kept`, () => this._saveKept())] : []), file
        ]);
        return lists;
    }

    _saveKept() {
        this._download(JSON.stringify({
            litegraph_palette: 1,
            format: this.format,
            types: this._kept.get(this.format).entries
        }, null, 1), `${this.format}-kept-nodes.json`);
    }

    _typeButton(entry) {
        const ports = entry.sample ? "kept" : entry.config ? "configuration" : `${entry.inputs} in, ${entry.outputs} out`;
        const button = this._button(entry.title, () => this.create(entry.id), {
            draggable: "true",
            title: `${entry.type} · ${ports}${entry.description ? `\n${entry.description}` : ""}`,
            ondragstart: (event) => {
                event.dataTransfer.setData(INTEROP_DRAG_MIME, entry.id);
                event.dataTransfer.effectAllowed = "copy";
            }
        });
        const swatch = this._element("span", {
            className: "lg-interop-swatch",
            "aria-hidden": "true"
        });
        swatch.style.backgroundColor = entry.color; // the browser drops anything that is not a colour
        button.prepend(swatch);
        if (!this._kept.get(this.format)?.entries.some((kept) => kept.id === entry.id)) return button;
        return this._element("div", {
            className: "lg-interop-kept"
        }, [button, this._button("×", () => this.forget(entry.id), {
            "aria-label": `Remove ${entry.title} from the list`,
            title: "Remove from the list"
        })]);
    }

    /** the one selected node of another editor */
    get node() {
        const nodes = Object.values(this.canvas.selected_nodes ?? {});
        return nodes.length === 1 && isInteropNode(nodes[0]) ? nodes[0] : null;
    }

    _drawInspector() {
        const {
            inspector
        } = this._parts;
        if (!inspector) return;
        const active = this._document.activeElement;
        const focused = inspector.contains(active) ? {
            name: active.dataset.focus,
            start: active.selectionStart,
            end: active.selectionEnd
        } : null;
        const body = this._element("div", {
            className: "lg-interop-body",
            role: "tabpanel"
        });
        const tabs = this._element("div", {
            role: "tablist"
        }, INTEROP_TABS.map(([id, text]) => this._button(text, () => {
            this.tab = id;
            this._drawInspector();
        }, {
            role: "tab",
            "aria-selected": String(this.tab === id),
            "data-focus": `tab:${id}`
        })));
        if (this.tab === "report") this._drawReport(body);
        else if (!this.node) {
            const count = this._selected.length;
            body.append(this._element("p", {
                text: count ? `${count} nodes selected.` : "Select a node to see its settings."
            }), ...(count ? [this._keepButton()] : []));
        } else if (this.tab === "source") body.append(this._element("pre", {
            text: interopSourceText(this.node),
            tabindex: "0",
            "aria-label": "Original data"
        }));
        else this._drawFields(body, this.node);
        inspector.replaceChildren(tabs, body);
        const again = focused?.name && [...inspector.querySelectorAll("[data-focus]")].find((element) => element.dataset.focus === focused.name);
        if (!again) return;
        again.focus();
        try {
            if (typeof focused.start === "number") again.setSelectionRange(focused.start, focused.end);
        } catch {
            /* not a text field */ }
    }

    _keepButton() {
        return this._button("Keep in the node list", () => this.keep(), {
            title: "Adds the selected nodes, with their settings and the wires between them, to the list. Credentials are left out",
            "data-focus": "keep"
        });
    }

    _drawReport(body) {
        const {
            graph
        } = this.canvas;
        const count = Interop.writable(graph).find((entry) => entry.id === this.format)?.count ?? 0;
        const written = count ? Interop.write(graph, {
            format: this.format,
            complete: true,
            verify: true
        }).issues : [];
        const section = (title, issues, none) => [this._element("h3", {
                text: title
            }),
            issues.length ? this._element("ul", {}, issues.map((issue) => this._element("li", {
                text: issue.message,
                "data-level": issue.level
            }))) : this._element("p", {
                text: none
            })
        ];
        body.append(...(this.issues.length ? section("Last action", this.issues, "") : []),
            ...this._missingPacks().flatMap((pack) => [this._element("p", {
                text: `This graph has nodes of ${pack.title}.`
            }), this._button("Turn on its node list", () => this.setPack(pack.id, true), {
                "data-focus": `pack:${pack.id}`
            })]),
            ...section("When written back", written, count ? "Nothing is lost or missing, as far as this can be known here." : "There are no nodes to write yet."));
    }

    /** node lists that are off and know a type this graph has and no list that is on knows */
    _missingPacks() {
        const strange = new Set(this.canvas.graph?._nodes.filter((node) => isInteropNode(node) && node.type === Interop.NODE_TYPE_PREFIX + this.format && !Interop.paletteType(this.format, node.interop.type)).map((node) => node.interop.type));
        return this._packs.filter((pack) => !pack.remove && (pack.format ?? "node-red") === this.format && pack.types?.some((type) => strange.has(type)));
    }

    _drawFields(body, node) {
        const id = node.type.slice(Interop.NODE_TYPE_PREFIX.length);
        const entry = Interop.paletteType(id, node.interop.type);
        body.append(this._element("h3", {
            text: node.interop.type
        }));
        if (entry?.description) body.append(this._element("p", {
            text: entry.description
        }));
        const names = [...new Set([...Object.keys(entry?.fields ?? {}), ...Object.keys(node.properties ?? {})])];
        for (const name of names) body.append(this._field(node, id, name, entry?.fields[name] ?? {}));
        if (Interop.formats().some((format) => format.id === id)) body.append(this._keepButton());
        if (!names.length) body.append(this._element("p", {
            text: "This node has no settings."
        }));
        if (entry?.credentials.length) body.append(this._element("p", {
            text: `Entered in the other editor, never stored here: ${entry.credentials.join(", ")}.`
        }));
    }

    _field(node, format, name, field) {
        const value = node.properties?.[name] ?? field.value;
        const set = (next) => node.graph?.transact("interop.field", () => {
            const previous = node.properties[name];
            node.setProperty(name, next);
            if (node.properties[name] !== previous) node.graph.onGraphChanged({
                action: "propertyChanged",
                doSave: true
            });
        });
        const attributes = {
            "data-focus": `field:${name}`,
            disabled: !!this.canvas.read_only
        };
        let input;
        const needed = field.required || (field.ref && !field.optional && !!Interop.paletteType(format, field.ref));
        if (field.ref && !Array.isArray(value)) {
            const choices = node.graph._nodes.filter((other) => other.type === node.type && other.interop.type === field.ref);
            input = this._element("select", {
                ...attributes,
                onchange: () => set(input.value)
            }, [this._element("option", {
                    value: "",
                    text: "none"
                }),
                ...choices.map((other) => this._element("option", {
                    value: other.interop.key,
                    text: other.title
                }))
            ]);
            if (value && !choices.some((other) => other.interop.key === value)) input.append(this._element("option", {
                value,
                text: `${value} (not in this graph)`
            }));
            input.value = value ?? "";
        } else if (field.choices?.length) {
            input = this._element("select", {
                ...attributes,
                onchange: () => set(choices[input.selectedIndex])
            });
            const choices = field.choices.includes(value) || value === undefined ? field.choices : [value, ...field.choices];
            input.append(...choices.map((choice) => this._element("option", {
                text: choice === value && choices !== field.choices ? `${choice} (not offered)` : String(choice)
            })));
            input.selectedIndex = choices.indexOf(value);
        } else if (typeof value === "boolean") {
            input = this._element("input", {
                ...attributes,
                type: "checkbox",
                onchange: () => set(input.checked)
            });
            input.checked = value;
        } else if (typeof value === "number") {
            input = this._element("input", {
                ...attributes,
                type: "number",
                step: "any",
                onchange: () => {
                    if (Number.isFinite(input.valueAsNumber)) set(input.valueAsNumber);
                }
            });
            input.value = String(value);
        } else if (value === undefined || typeof value === "string") {
            const long = /\n/.test(value ?? "") || (value ?? "").length > INTEROP_LONG_TEXT || ["func", "template", "initialize", "finalize"].includes(name);
            input = this._element(long ? "textarea" : "input", {
                ...attributes,
                spellcheck: "false",
                ...(long ? {
                    rows: "6"
                } : {
                    type: "text"
                }),
                onchange: () => set(input.value)
            });
            input.value = value ?? "";
        } else {
            input = this._element("textarea", {
                ...attributes,
                spellcheck: "false",
                rows: "5",
                onchange: () => {
                    try {
                        const next = JSON.parse(input.value);
                        input.removeAttribute("aria-invalid");
                        input.setCustomValidity("");
                        set(next);
                    } catch (error) {
                        input.setAttribute("aria-invalid", "true");
                        input.setCustomValidity(`Not saved: ${error.message}`);
                        input.reportValidity();
                    }
                }
            });
            input.value = JSON.stringify(value, null, 1);
        }
        // the graph has its own keys: Delete in a field must not delete the node
        input.addEventListener("keydown", (event) => event.stopPropagation());
        return this._element("label", {
            "data-required": needed && (value === "" || (!!field.ref && !value))
        }, [this._element("span", {
            text: needed ? `${name} *` : name
        }), input]);
    }
}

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
    let depth = 0,
        quoted = false,
        start = 0;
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

const UNREAL_ESCAPES = {
    n: "\n",
    r: "\r",
    t: "\t"
};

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
            const object = {
                className: unrealObjectName(/\bClass=(\S+)/.exec(line)?.[1]),
                name: /\bName="?([^"\s]+)"?/.exec(line)?.[1] ?? "",
                props: new Map(),
                pins: [],
                children: [],
                lines: [raw]
            };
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
    return {
        roots,
        unread
    };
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
    K2Node_IfThenElse: "Branch",
    K2Node_ExecutionSequence: "Sequence",
    K2Node_Knot: "Reroute",
    K2Node_Self: "Self",
    K2Node_FunctionEntry: "Function Entry",
    K2Node_FunctionResult: "Return Node",
};

/** what the node is called in Unreal, as far as the text says */
function unrealTitle(object) {
    const {
        className,
        props
    } = object;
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
        return {
            key: pin.get("PinId") ?? name,
            dir,
            name,
            type,
            label: shown,
            multi: dir === "in" && type === LiteGraph.EVENT,
            links,
            hidden: pin.get("bHidden") === "True" && !links.length
        };
    });
}

export const unrealFormat = {
    id: "unreal",
    title: "Unreal Engine",
    color: "#1b6ec2",
    support: {
        import: 1,
        export: 0
    },

    detect(text) {
        if (!/^\s*Begin Object\b/.test(text)) return 0;
        return /CustomProperties Pin \(|\bNodePosX\b|K2Node_|GraphNode|NiagaraClipboardContent/.test(text) ? 1 : 0;
    },

    parse(text, _json, {
        issue,
        limits
    }) {
        const {
            roots,
            unread
        } = unrealObjects(text, limits.maxDepth);
        if (unread) issue("info", "unread-lines", `${unread} line(s) were not understood; they are kept with their node`);
        const foreign = {
            nodes: [],
            edges: [],
            groups: []
        };
        const objects = roots.filter(unrealIsNode);
        if (objects.length < roots.length) issue("warn", "not-a-node", `${roots.length - objects.length} object(s) are not graph nodes and are left out`);
        const wires = new Map(); // "node port>node port" -> edge; each wire is written on both pins
        const names = new Set(objects.map((object) => object.name));
        const outside = new Set();
        for (const object of objects) {
            const pos = [unrealNumber(object.props.get("NodePosX")), unrealNumber(object.props.get("NodePosY"))];
            const raw = object.lines.join("\n");
            if (/Node_Comment$/.test(object.className)) {
                foreign.groups.push({
                    key: object.name,
                    title: unrealText(object.props.get("NodeComment")) || "Comment",
                    raw,
                    bounding: [...pos, unrealNumber(object.props.get("NodeWidth"), 400), unrealNumber(object.props.get("NodeHeight"), 100)],
                    color: unrealColor(object.props.get("CommentColor"))
                });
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
                    const here = {
                            node: object.name,
                            port: port.key
                        },
                        there = {
                            node,
                            port: pin
                        };
                    const [from, to] = port.dir === "out" ? [here, there] : [there, here];
                    wires.set(`${from.node} ${from.port}>${to.node} ${to.port}`, {
                        from,
                        to
                    });
                }
            }
            foreign.nodes.push({
                key: object.name,
                type: object.className || "Object",
                title: unrealTitle(object),
                pos,
                raw,
                ports: ports.filter((port) => !port.hidden).map(({
                    links: _links,
                    hidden: _hidden,
                    ...port
                }) => port),
                disabled: /Disabled/.test(object.props.get("EnabledState") ?? ""),
                reroute: object.className === "K2Node_Knot"
            });
        }
        foreign.edges.push(...wires.values());
        if (outside.size) issue("info", "outside-wires", `${outside.size} wire(s) went to nodes that were not copied`);
        return foreign;
    },
};

export const interopUnrealExtension = interopFormatExtension(unrealFormat);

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
    "split", "join", "sort", "batch", "file", "file in", "link out", "link call"
]);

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
    while ((node.outputs?.length ?? 0) < count) node.addOutput("msg", "msg", {
        interop_port: String(node.outputs?.length ?? 0)
    });
    node.outputs?.forEach((output, i) => {
        output.name = count > 1 ? `msg ${i + 1}` : "msg";
    });
    data.wires = Array.from({
        length: count
    }, (_wires, i) => data.wires[i] ?? []);
}


export const nodeRedFormat = {
        id: "node-red",
        title: "Node-RED",
        support: {
            import: 2,
            export: 2
        },
        scale: NODERED_SCALE,
        newKey: () => Array.from({
            length: 16
        }, () => Math.floor(Math.random() * 16).toString(16)).join(""),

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
                if (ref && value && !has(value)) problems.push({
                    code: "missing-config",
                    message: `${key} names a ${field.ref} node that is not included`
                });
                else if ((field.required && value === "") || (ref && !value && !field.optional)) problems.push({
                    code: "empty-field",
                    message: `${key} is empty`
                });
            }
            return problems;
        },

        /** a kept node belongs to no tab or group */
        detach(raw) {
            for (const key of ["z", "g"])
                if (raw.data && raw.data.type !== "group") delete raw.data[key];
        },

        create(entry, {
            key,
            at,
            nodes,
            groups,
            like
        }) {
            const properties = Object.fromEntries(Object.entries(entry.fields).filter(([, field]) => "value" in field).map(([name, field]) => [name, noderedCopy(field.value)]));
            const node = {
                key,
                type: entry.type,
                title: properties.name || entry.type,
                properties
            };
            // the tab or subflow under the pointer, else the first tab, else where its neighbours are
            const areas = groups.filter((group) => ["tab", "subflow"].includes(group.extra_fields.interop.raw?.data?.type));
            const area = areas.find(({
                    _bounding: [x, y, w, h]
                }) => at[0] >= x && at[0] < x + w && at[1] >= y && at[1] < y + h) ??
                areas.find((group) => group.extra_fields.interop.raw.data.type === "tab");
            // measured from the nearest node there: reading a flow rounds places, so a far one is less exact
            const distance = (other) => Math.hypot(other.pos[0] - at[0], other.pos[1] - at[1]);
            const neighbour = nodes.filter(({
                    interop: {
                        raw
                    }
                }) => noderedPlaced(raw?.data ?? {}) && (!area || raw.data.z === area.extra_fields.interop.key))
                .reduce((best, other) => (!best || distance(other) < distance(best) ? other : best), null);
            const near = like(neighbour ?? area);
            const offset = [...((area?.extra_fields ?? neighbour)?.interop.raw.offset ?? [0, 0])];
            if (entry.config) return {
                ...node,
                near,
                pos: near.pos,
                ports: [],
                raw: {
                    offset,
                    data: {},
                    outside: []
                }
            };
            const outputs = Number.isInteger(Number(properties.outputs)) && properties.outputs !== "" && properties.outputs != null ? Number(properties.outputs) : entry.outputs;
            const z = area?.extra_fields.interop.key ?? neighbour?.interop.raw.data.z;
            const data = {
                ...(z ? {
                    z
                } : {}),
                x: near.pos[0] - offset[0] + NODERED_CENTER[0],
                y: near.pos[1] - offset[1] + NODERED_CENTER[1],
                wires: Array.from({
                    length: outputs
                }, () => [])
            };
            const ports = data.wires.map((_wires, i) => ({
                key: String(i),
                dir: "out",
                name: outputs > 1 ? `msg ${i + 1}` : "msg",
                type: "msg"
            }));
            if (entry.inputs) ports.unshift({
                key: "in",
                dir: "in",
                name: "msg",
                type: "msg",
                multi: true
            });
            return {
                ...node,
                near,
                pos: near.pos,
                ports,
                raw: {
                    offset,
                    data,
                    outside: []
                }
            };
        },

        /** settings that change more than themselves */
        changed(node, name, value) {
            if (name === "name") node.title = node.interop.title = value || node.interop.type;
            else if (name === "outputs") noderedSetOutputs(node, Number(value));
            else if (name === "rules" && node.interop.type === "switch" && Array.isArray(value)) node.setProperty("outputs", value.length); // one output per rule
        },

        parse(_text, json, {
            issue,
            keepSecrets,
            lookup
        }) {
            if (json === undefined) throw new Error("the text is not valid JSON");
            const items = noderedCopy(Array.isArray(json) ? json : [json]);
            if (!items.every(noderedObject)) throw new Error("every entry needs an id and a type");
            const ids = new Set(items.map((item) => item.id));
            const foreign = {
                nodes: [],
                edges: [],
                groups: []
            };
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
                if (item.type !== "subflow")
                    for (const port of noderedList(item.wires))
                        for (const id of noderedList(port)) wired.add(id);
                else
                    for (const port of noderedList(item.in))
                        for (const wire of noderedList(port?.wires)) wired.add(wire?.id);
            }

            // where each tab and subflow goes: one below the other
            const offsets = new Map();
            const boxes = new Map();
            let nextY = 0;
            const areaOf = (item) => (areas.some((area) => area.id === item.z) ? item.z : "");
            for (const area of [...(items.some((item) => noderedPlaced(item) && !areaOf(item)) ? [""] : []), ...areas.map((item) => item.id)]) {
                const own = areas.find((item) => item.id === area);
                const inside = [...items.filter((item) => noderedPlaced(item) && item.type !== "subflow" && areaOf(item) === area),
                    ...(own?.type === "subflow" ? [...noderedList(own.in), ...noderedList(own.out), ...(own.status ? [own.status] : [])].filter(noderedPlaced) : [])
                ];
                const bounds = inside.length ? inside.reduce((box, item) => [Math.min(box[0], item.x), Math.min(box[1], item.y), Math.max(box[2], item.x + (item.w ?? 0)), Math.max(box[3], item.y + (item.h ?? 0))], [Infinity, Infinity, -Infinity, -Infinity]) : [0, 0, 200, 40];
                const offset = [0, Math.round(nextY - bounds[1])];
                offsets.set(area, offset);
                boxes.set(area, [bounds[0] - 100, bounds[1] + offset[1] - 50, bounds[2] - bounds[0] + 240, bounds[3] - bounds[1] + 110]);
                nextY += bounds[3] - bounds[1] + 110 + NODERED_GAP;
            }

            // a node with wires but no place is part of a flow; one with neither is a configuration node
            const loose = items.filter((item) => !noderedPlaced(item) && Array.isArray(item.wires) && !["tab", "subflow", "group"].includes(item.type));
            const places = interopLayout(loose.map((item) => item.id), loose.flatMap((item) => noderedList(item.wires).flatMap(noderedList).map((id) => ({
                from: {
                    node: item.id
                },
                to: {
                    node: id
                }
            }))), {
                top: nextY,
                width: NODERED_STEP[0],
                height: () => NODERED_STEP[1]
            });
            for (const [, y] of places.values()) nextY = Math.max(nextY, y + NODERED_STEP[1] + NODERED_GAP);

            let guessed = 0,
                configs = 0;
            items.forEach((item, seq) => {
                    const offset = offsets.get(item.type === "tab" || item.type === "subflow" ? item.id : areaOf(item)) ?? [0, 0];
                    const place = (at) => [at.x + offset[0] - NODERED_CENTER[0], at.y + offset[1] - NODERED_CENTER[1]];
                    if (item.type === "tab" || item.type === "subflow") {
                        const name = item.type === "tab" ? item.label : `Subflow: ${item.name}`;
                        foreign.groups.push({
                            key: item.id,
                            title: name || item.type,
                            bounding: boxes.get(item.id),
                            color: item.type === "tab" ? "#888" : "#A95",
                            raw: {
                                seq,
                                offset,
                                data: item
                            }
                        });
                        if (item.type === "tab") return;
                        noderedList(item.in).forEach((port, i) => {
                            const key = `${item.id}#in${i}`;
                            foreign.nodes.push({
                                key,
                                type: "subflow-in",
                                title: `Input ${i + 1}`,
                                pos: place({
                                    x: port?.x ?? 0,
                                    y: port?.y ?? 0
                                }),
                                raw: {
                                    offset,
                                    part: ["in", i],
                                    of: item.id
                                },
                                ports: [{
                                    key: "0",
                                    dir: "out",
                                    name: "msg",
                                    type: "msg"
                                }]
                            });
                            for (const wire of noderedList(port?.wires)) foreign.edges.push({
                                from: {
                                    node: key,
                                    port: "0"
                                },
                                to: {
                                    node: wire?.id,
                                    port: "in"
                                }
                            });
                        });
                        for (const [part, i, port] of [...noderedList(item.out).map((port, i) => ["out", i, port]), ...(item.status ? [
                                ["status", 0, item.status]
                            ] : [])]) {
                            const key = `${item.id}#${part}${i}`;
                            foreign.nodes.push({
                                key,
                                type: `subflow-${part}`,
                                title: part === "out" ? `Output ${i + 1}` : "Status",
                                pos: place({
                                    x: port?.x ?? 0,
                                    y: port?.y ?? 0
                                }),
                                raw: {
                                    offset,
                                    part: [part, i],
                                    of: item.id
                                },
                                ports: [{
                                    key: "in",
                                    dir: "in",
                                    name: "msg",
                                    type: "msg",
                                    multi: true
                                }]
                            });
                            for (const wire of noderedList(port?.wires)) foreign.edges.push({
                                from: {
                                    node: wire?.id,
                                    port: String(wire?.port ?? 0)
                                },
                                to: {
                                    node: key,
                                    port: "in"
                                }
                            });
                        }
                        return;
                    }
                    if (item.type === "group") {
                        const members = items.filter((other) => other.g === item.id && noderedPlaced(other));
                        const at = noderedPlaced(item) ? item : {
                            x: Math.min(...members.map((m) => m.x), 0) - 80,
                            y: Math.min(...members.map((m) => m.y), 0) - 40
                        };
                        foreign.groups.push({
                            key: item.id,
                            title: item.name || "Group",
                            bounding: [at.x + offset[0] - 10, at.y + offset[1] - 20, (item.w ?? 200) + 20, (item.h ?? 80) + 20],
                            raw: {
                                seq,
                                offset,
                                data: item,
                                outside: noderedList(item.nodes).filter((id) => !ids.has(id))
                            }
                        });
                        return;
                    }
                    const data = {},
                        properties = {};
                    for (const [key, value] of Object.entries(item))(NODERED_STRUCTURE.has(key) ? data : properties)[key] = value;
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
                        if (inputs) ports.push({
                            key: "in",
                            dir: "in",
                            name: "msg",
                            type: "msg",
                            label: noderedList(item.inputLabels)[0],
                            multi: true
                        });
                        const outputs = noderedList(item.wires);
                        outputs.forEach((_wires, i) => ports.push({
                            key: String(i),
                            dir: "out",
                            name: outputs.length > 1 ? `msg ${i + 1}` : "msg",
                            type: "msg",
                            label: noderedList(item.outputLabels)[i]
                        }));
                        outputs.forEach((targets, i) => {
                            for (const id of noderedList(targets)) foreign.edges.push({
                                from: {
                                    node: item.id,
                                    port: String(i)
                                },
                                to: {
                                    node: id,
                                    port: "in"
                                }
                            });
                        });
                    }
                    foreign.nodes.push({
                        key: item.id,
                        type: item.type,
                        title: item.name || definition?.name || item.type,
                        pos: placed ? place(item) : at ?? [(configs % 5) * 180, nextY + Math.floor(configs++/ 5) * 60], ports, properties, disabled: item.d === true,
                            raw: {
                                seq,
                                offset,
                                data,
                                outside: [...new Set(noderedList(item.wires).flat().filter((id) => typeof id === "string" && (!ids.has(id) || id === item.id)))],
                                ...(item.g && !ids.has(item.g) ? {
                                    outsideGroup: true
                                } : {})
                            }
                        });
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

                write(foreign, {
                    issue,
                    complete,
                    lookup
                }) {
                    const byKey = new Map(foreign.nodes.map((node) => [node.key, node]));
                    const containers = new Map(); // original id -> written group ids, the original first
                    for (const group of foreign.groups) containers.set(group.sourceKey, [...(containers.get(group.sourceKey) ?? []), group.key]);
                    const containerFor = (node, id) => {
                        const list = containers.get(id);
                        return list ? (node.key === node.sourceKey ? list[0] : list.at(-1)) : undefined;
                    };
                    const moved = (item) => item.pos.some((value, axis) => value !== item.original?.[axis]);
                    const center = (node) => ({
                        x: node.pos[0] - (node.raw?.offset?.[0] ?? 0) + NODERED_CENTER[0],
                        y: node.pos[1] - (node.raw?.offset?.[1] ?? 0) + NODERED_CENTER[1]
                    });
                    const from = (key, port) => foreign.edges.filter((edge) => edge.from.node === key && edge.from.port === port);
                    const into = (key) => foreign.edges.filter((edge) => edge.to.node === key);
                    const sourceKey = (key) => byKey.get(key)?.sourceKey;
                    const real = (edge, end) => !byKey.get(edge[end].node)?.raw?.part; // subflow inputs and outputs are not objects of their own
                    const noKeep = () => undefined;
                    const written = [];

                    for (const node of foreign.nodes) {
                        const {
                            raw
                        } = node;
                        if (raw?.part) continue;
                        const data = raw?.data ?? {};
                        const item = {
                            ...data,
                            id: node.key,
                            type: node.type,
                            ...node.properties
                        };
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
                        written.push({
                            seq: raw?.seq ?? Infinity,
                            item
                        });
                    }
                    for (const group of foreign.groups) {
                        const {
                            data,
                            seq,
                            offset,
                            outside = []
                        } = group.raw;
                        const item = {
                            ...noderedCopy(data),
                            id: group.key
                        };
                        if (data.type === "tab") {
                            if (group.retitled) item.label = group.title;
                        } else if (data.type === "group") {
                            if (group.retitled) item.name = group.title;
                            if (Array.isArray(data.nodes)) {
                                const members = [...foreign.nodes, ...foreign.groups];
                                const keep = new Set(outside);
                                const own = members.filter((member) => member.raw?.data?.g === group.sourceKey && containerFor(member, group.sourceKey) === group.key);
                                item.nodes = [...data.nodes.flatMap((id) => own.filter((member) => member.sourceKey === id).map((member) => member.key).concat(keep.has(id) ? [id] : [])),
                                    ...own.filter((member) => !data.nodes.includes(member.sourceKey)).map((member) => member.key)
                                ];
                            }
                            if (noderedPlaced(data) && group.bounding.some((value, i) => value !== group.original?.[i])) {
                                Object.assign(item, {
                                    x: group.bounding[0] - offset[0] + 10,
                                    y: group.bounding[1] - offset[1] + 20,
                                    w: group.bounding[2] - 20,
                                    h: group.bounding[3] - 20
                                });
                            }
                        } else {
                            if (group.retitled) item.name = group.title.replace(/^Subflow:\s*/, "");
                            for (const node of foreign.nodes.filter((other) => other.raw?.part && other.raw.of === group.sourceKey && containerFor(other, other.raw.of) === group.key)) {
                                const [part, i] = node.raw.part;
                                const port = part === "status" ? item.status : item[part]?.[i];
                                if (!port) continue;
                                if (moved(node)) Object.assign(port, center(node));
                                if (part === "in") {
                                    port.wires = noderedWires(noderedList(port.wires), from(node.key, "0").filter((edge) => real(edge, "to")), noKeep, (edge) => ({
                                        id: edge.to.node
                                    }), (edge, wire) => sourceKey(edge.to.node) === wire?.id);
                                } else {
                                    port.wires = noderedWires(noderedList(port.wires), into(node.key).filter((edge) => real(edge, "from")), noKeep, (edge) => ({
                                            id: edge.from.node,
                                            port: Number(edge.from.port)
                                        }),
                                        (edge, wire) => sourceKey(edge.from.node) === wire?.id && Number(edge.from.port) === (wire?.port ?? 0));
                                }
                            }
                        }
                        written.push({
                            seq,
                            item
                        });
                    }
                    written.sort((a, b) => (a.seq === b.seq ? 0 : a.seq - b.seq)); // nodes created here come last
                    const items = written.map(({
                        item
                    }) => item);
                    const areaIds = new Set(items.filter((item) => item.type === "tab" || item.type === "subflow").map((item) => item.id));
                    let loose = complete ? items.filter((item) => noderedPlaced(item) && !areaIds.has(item.z)) : [];
                    // a node without a tab goes where the nodes it is wired to are
                    for (let moved = true; moved && loose.length;) {
                        const byId = new Map(items.map((item) => [item.id, item]));
                        const homes = new Map();
                        const near = (item, other) => {
                            if (other && !areaIds.has(item.z) && areaIds.has(other.z)) homes.set(item, other.z);
                        };
                        for (const item of items) {
                            for (const id of noderedList(item.wires).flat()) {
                                near(item, byId.get(id));
                                if (byId.has(id)) near(byId.get(id), item);
                            }
                        }
                        for (const [item, z] of homes) Object.assign(item, {
                            z,
                            x: Math.max(item.x, 100),
                            y: Math.max(item.y, 60)
                        });
                        moved = homes.size > 0;
                        loose = loose.filter((item) => !areaIds.has(item.z));
                    }
                    if (loose.length) { // Node-RED runs only what is on a tab
                        const tab = {
                            id: nodeRedFormat.newKey(),
                            type: "tab",
                            label: "Flow",
                            disabled: false,
                            info: ""
                        };
                        const move = ["x", "y"].map((axis, i) => Math.max(0, [100, 60][i] - Math.min(...loose.map((item) => item[axis]))));
                        for (const item of loose) Object.assign(item, {
                            z: tab.id,
                            x: item.x + move[0],
                            y: item.y + move[1]
                        });
                        written.unshift({
                            item: tab
                        });
                    }
                    const ids = new Set(items.map((item) => item.id));
                    for (const item of items) {
                        const entry = lookup?.(item.type);
                        for (const {
                                code,
                                message
                            }
                            of entry ? nodeRedFormat.check(item, entry, (id) => ids.has(id), lookup) : []) issue("warn", code, `${item.name || item.type}: ${message}`, item.id);
                    }
                    return JSON.stringify(written.map(({
                        item
                    }) => item), null, 4);
                },
            };

            export const interopNodeRedExtension = interopFormatExtension(nodeRedFormat);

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
            const rfRandom = (length) => Array.from({
                length
            }, () => "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789" [Math.floor(Math.random() * 56)]).join("");
            /** the first line of a note, without Markdown or HTML marks */
            const rfHeadline = (text) => String(text ?? "").replace(/<[^>]*>/g, " ").split("\n").map((line) => line.replace(/^[#>*\s-]+/, "").trim()).find(Boolean)?.slice(0, 48) ?? "";

            /** where the nodes and edges are in a parsed file: `{path, graph}` or null */
            function rfFind(json) {
                if (!rfObject(json)) return null;
                for (const path of RF_PATHS) {
                    const graph = path ? json[path] : json;
                    if (rfObject(graph) && Array.isArray(graph.nodes) && Array.isArray(graph.edges)) return {
                        path,
                        graph
                    };
                }
                return null;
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
                color: "#ff0072",
                certainty: 0.6, // a profile that knows its nodes is surer
                scale: [1, 1],
                newKey: (key) => `${key || "node"}-${rfRandom(5)}`,
                /** is this node one of the tool's? one is enough to recognise a file */
                knows: (item) => rfObject(item.position) || rfObject(item.data),
                type: (item) => rfText(item.type) || "default",
                _titleKey: (item) => ["label", "title", "name"].find((key) => typeof item.data?.[key] === "string") ?? "label",
                name(item) {
                    return rfText(item.data?.[this._titleKey(item)]) || this.type(item);
                },
                rename(item, title) {
                    item.data = {
                        ...item.data,
                        [this._titleKey(item)]: title
                    };
                },
                /** the ports a node states; `used` are the port keys its wires name */
                ports: (item) => rfList(item.handles).map((handle) => ({
                    key: handle.id ?? "",
                    dir: handle.type === "target" ? "in" : "out"
                })),
                /** ports of a node that states none and has no wires: `{in, out, guessed}` */
                fallback(item) {
                    const type = item.type ?? "default";
                    return {
                        in: type !== "input",
                        out: type !== "output",
                        guessed: !["input", "output", "default"].includes(type)
                    };
                },
                sourcePort: (edge) => edge.sourceHandle ?? "",
                targetPort: (edge) => edge.targetHandle ?? "",
                settings(item) {
                    if (!rfObject(item.data)) return {};
                    const {
                        [this._titleKey(item)]: _title, ...settings
                    } = item.data;
                    return settings;
                },
                apply(item, properties) {
                    const title = this._titleKey(item);
                    if (rfObject(item.data) || Object.keys(properties).length) item.data = {
                        ...(rfObject(item.data) && title in item.data ? {
                            [title]: item.data[title]
                        } : {}),
                        ...properties
                    };
                },
                /** empties credentials; returns the names of the fields */
                dropSecrets(item) {
                    const found = [];
                    Interop._dropSecrets(item.data, found);
                    return found;
                },
                /** a copied node: `ids` maps the ids of everything copied with it */
                copied() {},
                /** an old handle for a copied node */
                rehandle: (handle) => handle,
                /** a wire drawn here, or one whose ends got new ids */
                connect(edge, {
                    source,
                    target,
                    from,
                    to
                }) {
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
                try {
                    return JSON.parse(handle.replaceAll("œ", '"'));
                } catch {
                    return null;
                }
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
                color: "#7c5cff",
                certainty: 0.95,
                scale: [0.75, 0.6],
                newKey: (key) => `${String(key || "Node").replace(/-[A-Za-z0-9]{5}$/, "")}-${rfRandom(5)}`,
                knows: (item) => rfObject(item.data?.node) && (rfObject(item.data.node.template) || typeof item.data.type === "string"),
                type: (item) => rfText(item.data?.type, item.type) || "default",
                name: (item) => (lfNote(item) ? rfHeadline(item.data?.node?.description) || "Note" : rfText(item.data?.node?.display_name, item.data?.display_name, item.data?.type, item.type) || "Node"),
                rename(item, title) {
                    if (lfNote(item)) return false; // the title is the first line of its text
                    item.data.node = {
                        ...item.data.node,
                        display_name: title
                    };
                    if (typeof item.data.display_name === "string") item.data.display_name = title;
                    return true;
                },
                ports(item, used) {
                    const node = item.data?.node ?? {};
                    const ports = lfFields(item).filter(([key, field]) => used.in.has(key) || (field.input_types?.length && field.show !== false && !field.advanced))
                        .map(([key, field]) => ({
                            key,
                            dir: "in",
                            name: rfText(field.display_name, field.name) || key,
                            type: lfTypes(field.input_types),
                            multi: field.list === true
                        }));
                    const outputs = rfList(node.outputs);
                    for (const output of outputs) {
                        if (output.allows_loop || used.in.has(`loop:${output.name}`)) ports.push({
                            key: `loop:${output.name}`,
                            dir: "in",
                            name: `${rfText(output.display_name) || output.name} (loop)`,
                            type: lfTypes(lfLoopTypes(output))
                        });
                        if (!output.hidden || used.out.has(output.name)) ports.push({
                            key: output.name,
                            dir: "out",
                            name: rfText(output.display_name) || output.name,
                            type: lfTypes(output.types)
                        });
                    }
                    if (!outputs.length && node.base_classes?.length) ports.push({
                        key: "",
                        dir: "out",
                        name: node.base_classes[0],
                        type: lfTypes(node.base_classes)
                    });
                    return ports;
                },
                fallback: () => ({
                    in: false,
                    out: false,
                    guessed: false
                }),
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
                    if (lfNote(item)) return {
                        note: item.data?.node?.description ?? ""
                    };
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
                        if ((field.password || Interop._isSecret(key)) && field.value !== undefined && field.value !== null && field.value !== "") {
                            field.value = "";
                            found.push(key);
                        } else if (typeof field.value === "object") Interop._dropSecrets(field.value, found);
                    }
                    return found;
                },
                copied(item, {
                    from,
                    to
                }) {
                    if (item.data?.id === from) item.data.id = to;
                },
                rehandle(handle, {
                    from,
                    to
                }) {
                    if (rfObject(handle)) return {
                        ...handle,
                        id: to
                    };
                    const parsed = lfParse(handle);
                    return parsed ? lfHandle({
                        ...parsed,
                        id: to
                    }) : typeof handle === "string" ? handle.split("|").map((part) => (part === from ? to : part)).join("|") : handle;
                },
                connect(edge, {
                    source,
                    target,
                    from,
                    to,
                    fresh
                }) {
                    if (fresh) {
                        const loop = to.startsWith("loop:") ? to.slice(5) : null;
                        const output = (item, name) => rfList(item.data.node.outputs).find((entry) => entry.name === name);
                        const field = target.data.node.template?.[to] ?? {};
                        const out = output(source, from);
                        const sourceHandle = out ? {
                                dataType: source.data.type,
                                id: source.id,
                                name: from,
                                output_types: out.selected ? [out.selected] : out.types ?? []
                            } :
                            {
                                baseClasses: source.data.node.base_classes ?? [],
                                dataType: source.data.type,
                                id: source.id
                            };
                        const targetHandle = loop ? {
                                dataType: target.data.type,
                                id: target.id,
                                name: loop,
                                output_types: lfLoopTypes(output(target, loop))
                            } :
                            {
                                fieldName: to,
                                id: target.id,
                                inputTypes: field.input_types ?? null,
                                type: field.type ?? "str",
                                ...(field.proxy ? {
                                    proxy: field.proxy
                                } : {})
                            };
                        Object.assign(edge, {
                            sourceHandle: lfHandle(sourceHandle),
                            targetHandle: lfHandle(targetHandle),
                            data: {
                                sourceHandle,
                                targetHandle
                            }
                        });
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
                color: "#4f6bed",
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
                        .map((port) => ({
                            key: key(port),
                            dir: "in",
                            name: rfText(port.label, port.name) || "in",
                            type: item.data.inputAnchors.includes(port) ? fwTypes(port.type) : 0,
                            multi: port.list === true
                        }));
                    if (fwSequence(item) && !item.data.hideInput) ports.push({
                        key: "",
                        dir: "in",
                        name: "in",
                        type: "flow",
                        multi: true
                    });
                    for (const anchor of item.data.hideOutput ? [] : rfList(item.data.outputAnchors)) {
                        const options = rfList(anchor.options);
                        const chosen = item.data.outputs?.[anchor.name] ?? anchor.default;
                        for (const port of options.length ? options.filter((option) => option.name === chosen || used.out.has(key(option))) : [anchor]) {
                            ports.push({
                                key: key(port),
                                dir: "out",
                                name: String(port.label ?? port.name ?? "out"),
                                type: fwSequence(item) ? "flow" : fwTypes(port.type)
                            });
                        }
                    }
                    return ports;
                },
                fallback: () => ({
                    in: false,
                    out: false,
                    guessed: false
                }),
                sourcePort: (edge) => fwPort(edge.source, edge.sourceHandle),
                targetPort: (edge) => fwPort(edge.target, edge.targetHandle),
                settings(item) {
                    const wired = new Set(rfList(item.data?.inputAnchors).map((anchor) => anchor.name));
                    return Object.fromEntries(Object.entries(item.data?.inputs ?? {}).filter(([key]) => !wired.has(key)));
                },
                apply(item, properties) {
                    for (const [key, value] of Object.entries(properties)) {
                        if (!rfSame(item.data.inputs?.[key], value)) item.data.inputs = {
                            ...item.data.inputs,
                            [key]: value
                        };
                    }
                },
                dropSecrets(item) {
                    const found = [];
                    const {
                        inputs
                    } = item.data;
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
                    Interop._dropSecrets(inputs, found);
                    return found;
                },
                copied(item, {
                    ids
                }) {
                    item.data = rfReplaceIds(item.data, ids);
                },
                rehandle: (handle, {
                    from,
                    to
                }) => (typeof handle === "string" ? fwHandle(to, fwPort(from, handle)) : handle),
                connect(edge, {
                    source,
                    target,
                    from,
                    to,
                    fresh
                }) {
                    if (fresh) {
                        Object.assign(edge, {
                            sourceHandle: fwHandle(source.id, from),
                            targetHandle: fwHandle(target.id, to),
                            type: fwSequence(target) ? "agentFlow" : "buttonedge"
                        });
                        if (fwSequence(target)) edge.data = {
                            sourceColor: source.data.color,
                            targetColor: target.data.color,
                            isHumanInput: false
                        };
                    }
                    edge.id = `${source.id}-${edge.sourceHandle}-${target.id}-${edge.targetHandle}`;
                },
                /** the value of a wired input names the nodes it comes from */
                rewired(item, port, {
                    sources,
                    before
                }) {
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
                    item.data.inputs = {
                        ...item.data.inputs,
                        [input.name]: list && !value.length ? "" : value
                    };
                },
            };

            // ---- the shared reader and writer ----

            /**
             * A format for one tool built on React Flow.
             * @param {object} [profile] - what differs from React Flow itself (see `reactFlowProfile`): `id`, `title`,
             *   `knows(node)` and any of `ports`, `name`, `settings`, … Without one: React Flow itself.
             */
            export function reactFlowFormat(profile = {}) {
                const tool = {
                    ...reactFlowProfile,
                    ...profile
                };
                return {
                    id: tool.id,
                    title: tool.title,
                    color: tool.color,
                    support: {
                        import: 2,
                        export: 2
                    },
                    scale: tool.scale,
                    newKey: (key) => tool.newKey(key),

                    detect(_text, json) {
                        const items = rfFind(json)?.graph.nodes;
                        if (!items?.length || !items.every((item) => rfObject(item) && item.id !== undefined)) return 0;
                        if (!rfFind(json).graph.edges.every((edge) => rfObject(edge) && edge.source !== undefined && edge.target !== undefined)) return 0;
                        return items.some((item) => tool.knows(item)) ? tool.certainty : 0;
                    },

                    parse(_text, json, {
                        issue,
                        keepSecrets
                    }) {
                        if (json === undefined) throw new Error("the text is not valid JSON");
                        const found = rfFind(json);
                        if (!found) throw new Error("there are no nodes and edges in the text");
                        const {
                            path
                        } = found;
                        const {
                            nodes,
                            edges
                        } = rfCopy(found.graph);
                        if (!nodes.every((item) => rfObject(item) && item.id !== undefined)) throw new Error("every node needs an id");
                        const items = new Map(nodes.map((item) => [rfKey(item.id), item]));
                        const secrets = [];
                        if (!keepSecrets) {
                            for (const item of nodes) {
                                const removed = tool.dropSecrets(item) ?? [];
                                if (removed.length) secrets.push(`${tool.name(item)} (${[...new Set(removed)].join(", ")})`);
                            }
                        }
                        const foreign = {
                            nodes: [],
                            edges: [],
                            groups: []
                        };

                        // wires, with the original at the node they end at; those not shown stay with a node too
                        const used = new Map([...items.keys()].map((key) => [key, {
                            in: new Set(),
                            out: new Set()
                        }]));
                        const wires = new Map([...items.keys()].map((key) => [key, {
                            edges: [],
                            kept: []
                        }]));
                        let outside = 0,
                            lost = 0;
                        edges.forEach((edge, seq) => {
                            if (!rfObject(edge)) return void lost++;
                            const [source, target] = [rfKey(edge.source), rfKey(edge.target)];
                            if (!items.has(source) || !items.has(target)) {
                                const at = wires.get(target) ?? wires.get(source);
                                if (at) at.kept.push({
                                    seq,
                                    edge
                                });
                                if (at) outside++;
                                else lost++;
                                return;
                            }
                            const from = String(tool.sourcePort(edge, items.get(source)));
                            const to = String(tool.targetPort(edge, items.get(target)));
                            used.get(source).out.add(from);
                            used.get(target).in.add(to);
                            wires.get(target)[source === target ? "kept" : "edges"].push(source === target ? {
                                seq,
                                edge
                            } : {
                                seq,
                                edge,
                                source,
                                from,
                                to
                            });
                            foreign.edges.push({
                                from: {
                                    node: source,
                                    port: from
                                },
                                to: {
                                    node: target,
                                    port: to
                                }
                            });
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

                        let guessed = 0,
                            unplaced = 0;
                        const extent = [Infinity, Infinity, -Infinity, -Infinity];
                        nodes.forEach((item, seq) => {
                            const key = rfKey(item.id);
                            let pos = absolute.get(key);
                            const raw = {
                                seq,
                                path,
                                item
                            };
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
                            const {
                                kept,
                                edges: incoming
                            } = wires.get(key);
                            if (kept.length) raw.kept = kept;
                            if (item.type === "group" && !wired.in.size && !wired.out.size && !incoming.length) {
                                foreign.groups.push({
                                    key,
                                    title: rfText(item.data?.label) || "Group",
                                    bounding: [pos[0], pos[1], ...size],
                                    raw
                                });
                                return;
                            }
                            if (incoming.length) raw.edges = incoming;
                            const ports = tool.ports(item, wired).map((port) => ({
                                name: port.name ?? (port.key || port.dir),
                                type: port.type ?? 0,
                                ...port
                            }));
                            for (const dir of ["in", "out"]) {
                                const known = new Set(ports.filter((port) => port.dir === dir).map((port) => port.key));
                                for (const name of wired[dir])
                                    if (!known.has(name)) ports.push({
                                        key: name,
                                        dir,
                                        name: name || dir,
                                        type: 0
                                    });
                            }
                            const missing = tool.fallback(item);
                            for (const dir of ["in", "out"]) {
                                if (!missing[dir] || ports.some((port) => port.dir === dir)) continue;
                                ports.push({
                                    key: "",
                                    dir,
                                    name: dir,
                                    type: 0
                                });
                                if (missing.guessed) raw.guessed = true;
                            }
                            for (const port of ports)
                                if (port.dir === "in" && port.multi === undefined) port.multi = tool.id === reactFlowProfile.id;
                            if (raw.guessed) {
                                delete raw.guessed;
                                guessed++;
                            }
                            foreign.nodes.push({
                                key,
                                type: tool.type(item),
                                title: tool.name(item),
                                pos,
                                ports,
                                properties: rfCopy(tool.settings(item)),
                                raw,
                                ...(parents.has(key) ? {
                                    size: size.map((value, axis) => value * tool.scale[axis])
                                } : {})
                            });
                        });

                        const inner = path ? json[path] : json;
                        const rest = Object.keys(json).some((key) => key !== path && !(path === "" && ["nodes", "edges"].includes(key))) || Object.keys(inner).some((key) => !["nodes", "edges"].includes(key));
                        if (rest && nodes.length) {
                            const doc = rfCopy({
                                ...json,
                                ...(path ? {
                                    [path]: {
                                        ...inner,
                                        nodes: null,
                                        edges: null
                                    }
                                } : {
                                    nodes: null,
                                    edges: null
                                })
                            });
                            foreign.groups.unshift({
                                key: `flow:${rfText(json.id, json.name)}`,
                                title: rfText(json.name) || `${tool.title} flow`,
                                color: "#888",
                                raw: {
                                    flow: true,
                                    path,
                                    doc
                                },
                                bounding: [extent[0] - 40, extent[1] - 90, extent[2] - extent[0] + 80, extent[3] - extent[1] + 130]
                            });
                        }

                        if (outside) issue("info", "outside-wires", `${outside} wire(s) go to nodes that are not in the text; they are kept for writing back`);
                        if (lost) issue("warn", "lost-wires", `${lost} wire(s) have no node in the text and are left out`);
                        if (guessed) issue("info", "guessed-ports", `${guessed} node(s) do not say which ports they have: shown with one input or output where no wire tells`);
                        if (unplaced) issue("info", "unplaced-nodes", `${unplaced} node(s) have no position and are shown in rows`);
                        if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed from ${secrets.join(", ")} (LiteGraph.Interop.KeepSecrets)`);
                        return foreign;
                    },

                    write(foreign, {
                        issue
                    }) {
                        const flows = foreign.groups.filter((group) => group.raw?.flow);
                        const members = [...foreign.nodes, ...foreign.groups.filter((group) => group.raw?.item)
                            .map((group) => ({
                                ...group,
                                pos: group.bounding.slice(0, 2),
                                grouped: true
                            }))
                        ];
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
                            const {
                                raw
                            } = member;
                            const item = rfCopy(raw.item);
                            if (isCopy(member)) {
                                const ids = [...instances.keys()].map((key) => [key, partner(member, key).key]).filter(([from, to]) => from !== to);
                                item.id = member.key;
                                tool.copied(item, {
                                    from: member.sourceKey,
                                    to: member.key,
                                    ids
                                });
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
                                item.position = {
                                    x: member.pos[0],
                                    y: member.pos[1]
                                };
                                issue("info", "parent-left-out", `The node around ${member.title} is not exported: it is written on its own`, member.key);
                            } else {
                                if (parent) {
                                    const base = shift(parent);
                                    [dx, dy] = [dx - base[0], dy - base[1]];
                                    for (const key of ["parentId", "parentNode"])
                                        if (item[key] !== undefined) item[key] = parent.key === raw.parent ? item[key] : parent.key;
                                }
                                if (raw.unplaced ? Math.abs(dx) >= 1 || Math.abs(dy) >= 1 : false) item.position = {
                                    x: member.pos[0],
                                    y: member.pos[1]
                                };
                                else if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) item.position = {
                                    ...item.position,
                                    x: Math.round(item.position.x + dx),
                                    y: Math.round(item.position.y + dy)
                                };
                            }
                            if (rfObject(item.positionAbsolute) && shift(member).some((value) => Math.abs(value) >= 1)) item.positionAbsolute = {
                                x: member.pos[0],
                                y: member.pos[1]
                            };
                            if (member.grouped) {
                                ["width", "height"].forEach((side, i) => {
                                    const value = member.bounding[i + 2];
                                    if (value === member.original?.[i + 2]) return;
                                    for (const holder of [item.style, item.measured, item])
                                        if (typeof holder?.[side] === "number") holder[side] = value;
                                    if (![item.style, item.measured, item].some((holder) => typeof holder?.[side] === "number")) item.style = {
                                        ...item.style,
                                        [side]: value
                                    };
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
                            edges.push({
                                seq,
                                edge
                            });
                        };
                        /** an original wire between nodes that may have new ids */
                        const moved = (edge, source, target) => {
                            const out = rfCopy(edge);
                            const ends = {
                                source: [out.source, source],
                                target: [out.target, target]
                            };
                            if (Object.values(ends).every(([from, to]) => rfKey(from) === to)) return out;
                            for (const [end, [from, to]] of Object.entries(ends)) {
                                if (rfKey(from) === to) continue;
                                out[end] = to;
                                const rename = {
                                    from: rfKey(from),
                                    to
                                };
                                if (out[`${end}Handle`] !== undefined && out[`${end}Handle`] !== null) out[`${end}Handle`] = tool.rehandle(out[`${end}Handle`], rename);
                                if (rfObject(out.data?.[`${end}Handle`])) out.data[`${end}Handle`] = tool.rehandle(out.data[`${end}Handle`], rename);
                            }
                            const node = (key) => written.get(key) ?? {
                                id: key,
                                data: {}
                            };
                            tool.connect(out, {
                                source: node(source),
                                target: node(target),
                                from: out.sourceHandle,
                                to: out.targetHandle,
                                fresh: false
                            });
                            return out;
                        };
                        for (const member of members) {
                            const pool = [...(member.raw.edges ?? [])];
                            const now = foreign.edges.filter((edge) => edge.to.node === member.key);
                            for (const {
                                    from,
                                    to
                                }
                                of now) {
                                const source = byKey.get(from.node);
                                const at = pool.findIndex((entry) => entry.source === source.sourceKey && entry.from === from.port && entry.to === to.port);
                                if (at !== -1) {
                                    const [entry] = pool.splice(at, 1);
                                    add(order(member, entry.seq), moved(entry.edge, source.key, member.key));
                                    continue;
                                }
                                const edge = {
                                    id: "",
                                    source: source.key,
                                    target: member.key
                                };
                                tool.connect(edge, {
                                    source: written.get(source.key),
                                    target: written.get(member.key),
                                    from: from.port,
                                    to: to.port,
                                    fresh: true
                                });
                                add(Infinity, edge);
                            }
                            for (const {
                                    seq,
                                    edge
                                }
                                of member.raw.kept ?? []) {
                                const end = (key) => (rfKey(key) === member.sourceKey ? member.key : rfKey(key));
                                add(order(member, seq), moved(edge, end(edge.source), end(edge.target)));
                            }
                            for (const port of new Set([...(member.raw.edges ?? []).map((entry) => entry.to), ...now.map((edge) => edge.to.port)])) {
                                const before = (member.raw.edges ?? []).filter((entry) => entry.to === port).map((entry) => (isCopy(member) ? partner(member, entry.source)?.key ?? entry.source : entry.source));
                                const sources = now.filter((edge) => edge.to.port === port).map((edge) => edge.from.node);
                                if ([...before].sort().join("\n") !== [...sources].sort().join("\n")) tool.rewired(written.get(member.key), port, {
                                    sources,
                                    before
                                });
                            }
                        }
                        const inOrder = (list) => list.sort((a, b) => (a.seq === b.seq ? 0 : a.seq - b.seq));
                        const graph = {
                            nodes: inOrder(members.map((member) => ({
                                seq: order(member, member.raw.seq),
                                item: written.get(member.key)
                            }))).map(({
                                item
                            }) => item),
                            edges: inOrder(edges).map(({
                                edge
                            }) => edge),
                        };
                        const [flow] = flows;
                        if (!flow) {
                            const path = members[0].raw.path;
                            return JSON.stringify(path ? {
                                [path]: graph
                            } : graph, null, 2);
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

            // ---- Rete v1 ----

            const reteDialect = {
                id: "rete",
                title: "Rete v1",
                color: "#cc4b4c",
                far: {
                    out: "input",
                    in: "output"
                }, // an entry at an output names the input at the other end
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
                maps: (graph) => [
                    ["", graph.nodes]
                ],
                mark: (graph) => graph.id ?? null, // written also when only some nodes are
                hasRest: (graph) => Object.keys(graph).some((key) => key !== "id" && key !== "nodes"),
                empty(graph) {
                    graph.nodes = {};
                },
                fill(graph, _module, map) {
                    graph.nodes = map;
                },
                blank: (mark) => ({
                    ...(mark === null ? {} : {
                        id: mark
                    }),
                    nodes: {}
                }),
                pos: (item) => item.position,
                place(item, axis, value) {
                    item.position[axis] = value;
                },
                type: (item) => item.name,
                entry: (dir, item, port) => ({
                    node: item.id,
                    [reteDialect.far[dir]]: port,
                    data: {}
                }),
            };

            // ---- Drawflow ----

            const drawflowDialect = {
                id: "drawflow",
                title: "Drawflow",
                color: "#4ea9ff",
                far: {
                    out: "output",
                    in: "input"
                }, // Drawflow names the far port by the end it is listed at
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
                empty(graph) {
                    for (const [, map] of this.maps(graph))
                        for (const key of Object.keys(map)) delete map[key];
                },
                fill(graph, module, map) {
                    const own = nmOwn(graph.drawflow, module);
                    if (own) own.data = map;
                    else graph.drawflow = Object.fromEntries([...Object.entries(graph.drawflow), [module, {
                        data: map
                    }]]);
                },
                blank: () => ({
                    drawflow: {}
                }),
                pos: (item) => [item.pos_x, item.pos_y],
                place(item, axis, value) {
                    item[axis ? "pos_y" : "pos_x"] = value;
                },
                type: (item) => nmText(item.name, item.class) || "node",
                entry: (dir, item, port) => ({
                    node: String(item.id),
                    [drawflowDialect.far[dir]]: port
                }),
                points: (entry) => (Array.isArray(entry.points) ? entry.points.filter((point) => Number.isFinite(point?.pos_x) && Number.isFinite(point?.pos_y)).map((point) => [point.pos_x, point.pos_y]) : []),
                withPoints(entry, points) {
                    const {
                        points: _points,
                        ...rest
                    } = entry;
                    return points.length ? {
                        ...rest,
                        points: points.map(([x, y]) => ({
                            pos_x: x,
                            pos_y: y
                        }))
                    } : rest;
                },
            };

            // ---- the shared reader and writer ----

            function nodeMapFormat(dialect) {
                const other = {
                    in: "out",
                    out: "in"
                };
                const side = {
                    in: "inputs",
                    out: "outputs"
                };
                const wireKey = (from, output, to, input) => JSON.stringify([from, output, to, input]);

                return {
                    id: dialect.id,
                    title: dialect.title,
                    color: dialect.color,
                    support: {
                        import: 2,
                        export: 2
                    },
                    /** both editors count up from 1; Drawflow can also use UUIDs */
                    newKey(key, taken) {
                        if (!nmNumeric(key.slice(key.lastIndexOf("/") + 1))) return globalThis.crypto?.randomUUID?.() ?? `${key}-${Math.random().toString(36).slice(2, 10)}`;
                        let id = taken.size + 1;
                        while (taken.has(String(id))) id++;
                        return String(id);
                    },

                    detect(_text, json) {
                        const found = Interop._find(json, dialect.isGraph);
                        return found ? dialect.certainty(found.graph) : 0;
                    },

                    parse(_text, json, {
                        issue,
                        keepSecrets
                    }) {
                        if (json === undefined) throw new Error("the text is not valid JSON");
                        const doc = nmCopy(json);
                        const found = Interop._find(doc, dialect.isGraph);
                        if (!found) throw new Error("there are no nodes in the text");
                        const {
                            path,
                            graph,
                            more
                        } = found;
                        const foreign = {
                            nodes: [],
                            edges: [],
                            groups: []
                        };
                        const secrets = [];
                        const maps = dialect.maps(graph);
                        const mark = dialect.mark(graph);
                        const framed = path !== null || dialect.hasRest(graph);
                        const names = new Set(); // ids are unique in a module, and nearly always in the file
                        let nextY = 0,
                            outside = 0,
                            oneSided = 0,
                            unplaced = 0,
                            seq = 0;

                        for (const [module, map] of maps) {
                            const items = Object.entries(map);
                            const wires = new Map(); // wire -> the ends that list it
                            const ports = new Map(items.map(([key]) => [key, {
                                in: new Set(),
                                out: new Set()
                            }]));
                            const kept = new Map(items.map(([key]) => [key, {
                                outside: new Set(),
                                absent: []
                            }])); // what the graph here cannot show
                            const name = new Map(items.map(([key]) => [key, names.has(key) ? `${module}/${key}` : key]));
                            for (const key of name.values()) names.add(key);
                            const list = (key, dir, port, entry) => {
                                const far = String(entry.node),
                                    farPort = entry[dialect.far[dir]];
                                if (entry.node === undefined || farPort === undefined) return;
                                if (!ports.has(far)) {
                                    outside++;
                                    kept.get(key).outside.add(far);
                                    return;
                                }
                                ports.get(far)[other[dir]].add(String(farPort));
                                const ends = dir === "out" ? [key, port, far, String(farPort)] : [far, String(farPort), key, port];
                                const id = wireKey(...ends);
                                const wire = wires.get(id) ?? {
                                    ends,
                                    sides: new Set(),
                                    points: []
                                };
                                wire.sides.add(dir);
                                if (dir === "out" && dialect.bends) wire.points = dialect.points(entry);
                                wires.set(id, wire);
                            };
                            for (const [key, item] of items) {
                                for (const dir of ["in", "out"]) {
                                    for (const [port, value] of Object.entries(nmObject(item[side[dir]]) ? item[side[dir]] : {})) {
                                        ports.get(key)[dir].add(port);
                                        for (const entry of nmEntries(value))
                                            if (nmObject(entry)) list(key, dir, port, entry);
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

                            for (const {
                                    ends: [from, output, to, input],
                                    sides,
                                    points
                                }
                                of wires.values()) {
                                if (sides.size < 2) {
                                    if (from !== to) oneSided++;
                                    if (sides.has("out")) kept.get(to).absent.push(["in", input, from, output]);
                                    else kept.get(from).absent.push(["out", output, to, input]);
                                }
                                foreign.edges.push({
                                    from: {
                                        node: name.get(from),
                                        port: output
                                    },
                                    to: {
                                        node: name.get(to),
                                        port: input
                                    },
                                    ...(points.length ? {
                                        points: points.map(moved)
                                    } : {})
                                });
                            }

                            for (const [key, item] of items) {
                                if (!keepSecrets) {
                                    const found = Interop._dropSecrets(item.data);
                                    if (found.length) secrets.push(`${dialect.type(item)} (${found.join(", ")})`);
                                }
                                const slots = (dir) => [...ports.get(key)[dir]].map((port) => ({
                                    key: port,
                                    dir,
                                    name: port,
                                    type: 0,
                                    ...(dir === "in" && dialect.manyIn ? {
                                        multi: true
                                    } : {})
                                }));
                                const {
                                    outside: gone,
                                    absent
                                } = kept.get(key);
                                foreign.nodes.push({
                                    key: name.get(key),
                                    type: dialect.type(item),
                                    title: dialect.type(item),
                                    pos: moved(spots.get(key)),
                                    ports: [...slots("in"), ...slots("out")],
                                    properties: nmObject(item.data) ? nmCopy(item.data) : {},
                                    raw: {
                                        seq: seq++,
                                        id: key,
                                        item,
                                        ...(dialect.modules ? {
                                            module
                                        } : {}),
                                        ...(mark === null ? {} : {
                                            mark
                                        }),
                                        ...(offset[1] ? {
                                            offset
                                        } : {}),
                                        ...(gone.size ? {
                                            outside: [...gone]
                                        } : {}),
                                        ...(absent.length ? {
                                            absent
                                        } : {})
                                    }
                                });
                            }
                            if (framed) {
                                foreign.groups.push({
                                    key: `file:${module}`,
                                    title: (maps.length > 1 ? module : nmText(doc.name, graph.name, module, graph.id)) || dialect.title,
                                    color: "#888",
                                    bounding: [box[0] - NM_MARGIN, box[1] + offset[1] - 2 * NM_MARGIN, box[2] - box[0] + 2 * NM_MARGIN, box[3] - box[1] + 3 * NM_MARGIN],
                                    raw: {}
                                });
                            }
                        }
                        if (framed) {
                            dialect.empty(graph);
                            if (!keepSecrets) secrets.push(...Interop._dropSecrets(doc));
                            foreign.groups[0].raw = {
                                path,
                                doc
                            };
                        }
                        if (more) issue("warn", "more-graphs", `The text has ${more} more ${dialect.title} graph(s): only ${path} is shown, the others are kept`);
                        if (graph.comments?.length) issue("info", "comments-kept", `${graph.comments.length} comment(s) are kept in the file but not shown`);
                        if (outside) issue("info", "outside-wires", `${outside} wire end(s) name nodes that are not in the text; they are kept for writing back`);
                        if (oneSided) issue("info", "one-sided-wires", `${oneSided} wire(s) are listed at one end only`);
                        if (unplaced) issue("info", "no-position", `${unplaced} node(s) have no position and are shown below the others`);
                        if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed from ${secrets.join(", ")} (LiteGraph.Interop.KeepSecrets)`);
                        return foreign;
                    },

                    write(foreign, {
                        issue
                    }) {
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

                        const ends = new Map(foreign.nodes.map((node) => [node.key, {
                            in: [],
                            out: []
                        }]));
                        const seen = new Set();
                        let bends = 0;
                        for (const {
                                from,
                                to,
                                points = []
                            }
                            of foreign.edges) {
                            const [source, target] = [byKey.get(from.node), byKey.get(to.node)];
                            if (moduleOf(source) !== moduleOf(target)) {
                                issue("warn", "other-module", `The wire from ${source.title} to ${target.title} is left out: they are in different modules`, target.key);
                                continue;
                            }
                            const id = wireKey(from.node, from.port, to.node, to.port);
                            if (seen.has(id)) continue; // two links here are one wire there
                            seen.add(id);
                            if (!dialect.bends && points.length) bends++;
                            ends.get(from.node).out.push({
                                port: from.port,
                                node: target,
                                farPort: to.port,
                                points
                            });
                            ends.get(to.node).in.push({
                                port: to.port,
                                node: source,
                                farPort: from.port
                            });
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
                                        if (far === node.raw.id) return [isCopy(node) ? {
                                            ...entry,
                                            node: nmId(node.key, entry.node)
                                        } : entry]; // a wire to itself is not shown here
                                        const wire = wireOf(port, far, String(farPort));
                                        if (!wire) return outside.has(far) ? [entry] : [];
                                        used.add(wire);
                                        const id = idOf(wire.node);
                                        return [setBends(id === far ? entry : {
                                            ...entry,
                                            node: nmId(id, entry.node)
                                        }, wire)];
                                    });
                                    return [port, {
                                        ...value,
                                        connections
                                    }];
                                }));
                                for (const wire of wires) {
                                    if (used.has(wire) || node.raw.absent?.some(([end, port, far, farPort]) => end === dir && port === wire.port && far === wire.node.raw.id && farPort === wire.farPort)) continue;
                                    const value = written.get(wire.port) ?? {
                                        connections: []
                                    };
                                    const entry = setBends(dialect.entry(dir, items.get(wire.node.key), wire.farPort), wire);
                                    written.set(wire.port, {
                                        ...value,
                                        connections: [...nmEntries(value), entry]
                                    });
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
            const WL_COLORS = {
                1: "#a33",
                2: "#a62",
                3: "#a92",
                4: "#383",
                5: "#288",
                6: "#749"
            }; // JSON Canvas: red to purple

            const wlObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
            const wlCopy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
            const wlEmpty = (value) => value === undefined || value === null;
            const wlUuid = () => globalThis.crypto?.randomUUID?.() ?? "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

            // ---- BaklavaJS ----

            /** version 2 has maps of inputs and outputs; version 1 one list of interfaces and one of options */
            const bkOld = (item) => Array.isArray(item.interfaces);
            const bkPairs = (list) => (Array.isArray(list) ? list.filter((pair) => Array.isArray(pair) && typeof pair[0] === "string") : []);
            /** every interface of a node: `[port, interface, "in" | "out" | null]`; version 1 does not say which way it goes */
            const bkInterfaces = (item) => (bkOld(item) ? bkPairs(item.interfaces).map(([name, entry]) => [name, entry, null]) :
                    ["inputs", "outputs"].flatMap((side) => Object.entries(wlObject(item[side]) ? item[side] : {}).map(([name, entry]) => [name, entry, side === "inputs" ? "in" : "out"])))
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
                            interfaces.set(entry.id, {
                                node: String(item.id),
                                port,
                                dir: side ?? "in"
                            });
                        }
                    }
                    // the ports of a subgraph node are named by ids; its definition knows their names
                    const names = new Map();
                    const collect = (graph) => ["inputs", "outputs"].forEach((side) => {
                        if (Array.isArray(graph?.[side]))
                            for (const entry of graph[side])
                                if (wlObject(entry) && typeof entry.name === "string") names.set(entry.id, entry.name);
                    });
                    for (const template of Array.isArray(doc.graphTemplates) ? doc.graphTemplates : []) collect(template);
                    for (const item of nodes) collect(item.graphState);
                    return {
                        interfaces,
                        names,
                        guessed
                    };
                },
                ends(wire, {
                    interfaces
                }) {
                    const [from, to] = [interfaces.get(wire.from), interfaces.get(wire.to)];
                    return {
                        source: from?.node,
                        from: from?.port,
                        target: to?.node,
                        to: to?.port,
                        odd: from?.dir === "in" || to?.dir === "out"
                    };
                },
                ports: (item, {
                    interfaces,
                    names
                }) => bkInterfaces(item).map(([port, entry]) => ({
                    key: port,
                    dir: interfaces.get(entry.id).dir,
                    name: names.get(port) ?? port,
                    type: 0
                })),
                notes({
                    guessed
                }, doc, issue) {
                    if (guessed.size) issue("info", "guessed-ports", `${guessed.size} node(s) have ports without a wire, and BaklavaJS 1 does not say if those are inputs or outputs: shown as inputs`);
                    if (doc.graphTemplates?.length) issue("info", "subgraphs-kept", `${doc.graphTemplates.length} subgraph definition(s) are kept in the file but not shown`);
                },
                type: (item) => item.type,
                name: (item) => String((bkOld(item) ? item.name : item.title) || item.type),
                rename(item, title) {
                    item[bkOld(item) ? "name" : "title"] = title;
                },
                /** where a node keeps its settings: `[name, holder, key]` */
                _fields(item) {
                    const fields = new Map();
                    for (const [name, entry, dir] of bkInterfaces(item))
                        if (dir !== "out" && !wlEmpty(entry.value)) fields.set(name, [entry, "value"]);
                    if (bkOld(item))
                        for (const pair of bkPairs(item.options)) fields.set(pair[0], [pair, 1]); // an option hides an interface of the same name
                    return fields;
                },
                settings: (item) => Object.fromEntries([...baklavaDialect._fields(item)].filter(([, [holder, key]]) => holder[key] !== undefined).map(([name, [holder, key]]) => [name, holder[key]])),
                apply(item, properties, unknown) {
                    const fields = baklavaDialect._fields(item);
                    for (const [name, entry, dir] of bkInterfaces(item))
                        if (dir !== "out" && !fields.has(name)) fields.set(name, [entry, "value"]); // empty until now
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
                place(item, axis, value) {
                    item.position = {
                        x: 0,
                        y: 0,
                        ...item.position,
                        [axis ? "y" : "x"]: value
                    };
                },
                /** what the editor needs around nodes that are exported without their file */
                blank: (item) => (bkOld(item) ? {
                        path: null,
                        doc: {
                            panning: {
                                x: 0,
                                y: 0
                            },
                            scaling: 1,
                            nodes: [],
                            connections: []
                        }
                    } :
                    {
                        path: "graph",
                        doc: {
                            graph: {
                                id: wlUuid(),
                                nodes: [],
                                connections: [],
                                inputs: [],
                                outputs: []
                            },
                            graphTemplates: []
                        }
                    }),
                copied(item) {
                    for (const [, entry] of bkInterfaces(item)) entry.id = wlUuid();
                },
                wire({
                    source,
                    from,
                    target,
                    to
                }, old) {
                    const id = (item, port, dir) => bkInterfaces(item).find(([name, , side]) => name === port && (side === null || side === dir))?.[1].id;
                    return {
                        ...old,
                        id: wlUuid(),
                        from: id(source, from, "out"),
                        to: id(target, to, "in")
                    };
                },
            };

            // ---- JSON Canvas ----

            const JC_TYPES = {
                text: ["text"],
                file: ["file", "subpath"],
                link: ["url"],
                group: []
            };
            const jcNumber = (value) => typeof value === "number" && Number.isFinite(value);
            const jcId = () => Array.from({
                length: 16
            }, () => Math.floor(Math.random() * 16).toString(16)).join("");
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
                ends: (wire, ids) => ({
                    source: ids.has(wire.fromNode) ? wire.fromNode : undefined,
                    from: "out",
                    target: ids.has(wire.toNode) ? wire.toNode : undefined,
                    to: "in"
                }),
                ports: () => [{
                    key: "in",
                    dir: "in",
                    name: "",
                    type: 0,
                    multi: true
                }, {
                    key: "out",
                    dir: "out",
                    name: "",
                    type: 0
                }],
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
                    for (const key of [...JC_TYPES[item.type], "color"])
                        if (!(key in properties)) delete item[key];
                    for (const [key, value] of Object.entries(properties)) {
                        if (key === "color" || JC_TYPES[item.type].includes(key)) item[key] = value;
                        else unknown(key);
                    }
                },
                dropSecrets: () => [], // cards are free text: there are no fields to go by
                look: (item) => ({
                    size: [item.width, item.height],
                    ...(jcColor(item.color) ? {
                        color: jcColor(item.color)
                    } : {}),
                    ...(item.type === "text" ? {
                        body: "text"
                    } : {})
                }),
                pos: (item) => [item.x, item.y],
                place(item, axis, value) {
                    item[axis ? "y" : "x"] = value;
                },
                resize(item, size) {
                    [item.width, item.height] = size;
                },
                copied() {},
                wire: ({
                    source,
                    target
                }, old) => ({
                    id: jcId(),
                    ...(old ? {
                        ...old,
                        id: jcId()
                    } : {}),
                    fromNode: source.id,
                    fromSide: old?.fromSide ?? "right",
                    toNode: target.id,
                    toSide: old?.toSide ?? "left"
                }),
            };

            // ---- the shared reader and writer ----

            function wireListFormat(dialect) {
                const isGraph = (value) => wlObject(value) && Array.isArray(value.nodes) && value.nodes.length > 0 && value.nodes.every(dialect.isNode) &&
                    (value[dialect.wires] === undefined || (Array.isArray(value[dialect.wires]) && value[dialect.wires].every(dialect.isWire)));

                return {
                    id: dialect.id,
                    title: dialect.title,
                    support: {
                        import: 2,
                        export: 2
                    },
                    newKey: () => dialect.newKey(),
                    detect: (_text, json) => (Interop._find(json, isGraph) ? dialect.certainty : 0),

                    parse(_text, json, {
                        issue,
                        keepSecrets
                    }) {
                        if (json === undefined) throw new Error("the text is not valid JSON");
                        const doc = wlCopy(json);
                        const found = Interop._find(doc, isGraph);
                        if (!found) throw new Error("there are no nodes in the text");
                        const {
                            path,
                            graph,
                            more
                        } = found;
                        const {
                            nodes,
                            [dialect.wires]: wires = []
                        } = graph;
                        const index = dialect.index(nodes, wires, doc);
                        const foreign = {
                            nodes: [],
                            edges: [],
                            groups: []
                        };
                        const secrets = [];

                        const items = new Map(nodes.map((item) => [String(item.id), item]));
                        const isGroup = (key) => !!dialect.isGroup?.(items.get(key));
                        const held = new Map([...items.keys()].map((key) => [key, {
                            wires: [],
                            kept: []
                        }]));
                        const loose = [];
                        let outside = 0,
                            hidden = 0;
                        wires.forEach((wire, seq) => {
                            const {
                                source,
                                from,
                                target,
                                to,
                                odd
                            } = dialect.ends(wire, index);
                            if (source === undefined && target === undefined) return void loose.push({
                                seq,
                                wire
                            });
                            const missing = source === undefined || target === undefined;
                            if (missing || odd || source === target || isGroup(source) || isGroup(target)) {
                                held.get(target ?? source).kept.push({
                                    seq,
                                    wire,
                                    source,
                                    from,
                                    target,
                                    to
                                });
                                if (missing) outside++;
                                else hidden++;
                                return;
                            }
                            held.get(target).wires.push({
                                seq,
                                wire,
                                source,
                                from,
                                to
                            });
                            foreign.edges.push({
                                from: {
                                    node: source,
                                    port: from
                                },
                                to: {
                                    node: target,
                                    port: to
                                }
                            });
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
                            const {
                                wires: incoming,
                                kept
                            } = held.get(key);
                            const raw = {
                                seq,
                                item,
                                ...(incoming.length ? {
                                    wires: incoming
                                } : {}),
                                ...(kept.length ? {
                                    kept
                                } : {})
                            };
                            if (isGroup(key)) foreign.groups.push({
                                key,
                                title: dialect.name(item),
                                bounding: [...pos, ...size],
                                ...(look.color ? {
                                    color: look.color
                                } : {}),
                                raw
                            });
                            else foreign.nodes.push({
                                key,
                                type: dialect.type(item),
                                title: dialect.name(item),
                                pos,
                                ...look,
                                ports: dialect.ports(item, index),
                                properties: wlCopy(dialect.settings(item)),
                                raw
                            });
                        });

                        const rest = path !== null || loose.length || dialect.blank || Object.keys(graph).some((key) => key !== "nodes" && key !== dialect.wires);
                        if (rest) {
                            graph.nodes = null;
                            if (graph[dialect.wires]) graph[dialect.wires] = null;
                            if (!keepSecrets) secrets.push(...Interop._dropSecrets(doc));
                            foreign.groups.unshift({
                                key: "file",
                                title: (typeof doc.name === "string" && doc.name) || `${dialect.title} file`,
                                color: "#888",
                                bounding: [box[0] - 40, box[1] - 90, box[2] - box[0] + 80, box[3] - box[1] + 130],
                                raw: {
                                    path,
                                    doc,
                                    ...(loose.length ? {
                                        loose
                                    } : {})
                                }
                            });
                        } else if (graph[dialect.wires] === undefined && foreign.nodes.length) foreign.nodes[0].raw.noWires = true;
                        if (more) issue("warn", "more-graphs", `The text has ${more} more ${dialect.title} graph(s): only ${path} is shown, the others are kept`);
                        if (outside) issue("info", "outside-wires", `${outside} wire(s) go to nodes that are not in the text; they are kept for writing back`);
                        if (hidden) issue("info", "hidden-wires", `${hidden} wire(s) cannot be shown here (to a group, or from a node to itself); they are kept for writing back`);
                        if (unplaced) issue("info", "no-position", `${unplaced} node(s) have no position and are shown below the others`);
                        dialect.notes?.(index, doc, issue);
                        if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed from ${secrets.join(", ")} (LiteGraph.Interop.KeepSecrets)`);
                        return foreign;
                    },

                    write(foreign, {
                        issue
                    }) {
                        const files = foreign.groups.filter((group) => group.raw?.doc);
                        const members = [...foreign.nodes, ...foreign.groups.filter((group) => group.raw?.item).map((group) => ({
                            ...group,
                            pos: group.bounding.slice(0, 2),
                            group: true,
                            ...([2, 3].some((i) => group.bounding[i] !== group.original?.[i]) ? {
                                resized: group.bounding.slice(2)
                            } : {})
                        }))];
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
                            [0, 1].forEach((axis) => {
                                if (member.pos[axis] !== member.original?.[axis]) dialect.place(item, axis, member.pos[axis]);
                            });
                            if (member.resized) dialect.resize?.(item, member.resized);
                            items.set(member.key, item);
                        }

                        const wires = [];
                        const connect = (source, from, target, to, old) => dialect.wire({
                            source: items.get(source.key),
                            from,
                            target: items.get(target.key),
                            to
                        }, old);
                        for (const member of members) {
                            const pool = [...(member.raw.wires ?? [])];
                            for (const {
                                    from,
                                    to
                                }
                                of foreign.edges.filter((edge) => edge.to.node === member.key)) {
                                const source = byKey.get(from.node);
                                const at = pool.findIndex((entry) => entry.source === source.sourceKey && entry.from === from.port && entry.to === to.port);
                                const [entry] = at === -1 ? [] : pool.splice(at, 1);
                                const same = entry && !isCopy(source) && !isCopy(member);
                                wires.push({
                                    seq: entry ? order(member, entry.seq) : Infinity,
                                    wire: same ? entry.wire : connect(source, from.port, member, to.port, entry?.wire)
                                });
                            }
                            for (const {
                                    seq,
                                    wire,
                                    source,
                                    from,
                                    target,
                                    to
                                }
                                of member.raw.kept ?? []) {
                                if (source === undefined || target === undefined) {
                                    if (!isCopy(member)) wires.push({
                                        seq,
                                        wire
                                    });
                                    continue;
                                }
                                const [start, stop] = [partner(member, source), partner(member, target)];
                                if (!start || !stop) continue; // the other end was removed, or is not exported
                                wires.push({
                                    seq: order(member, seq),
                                    wire: isCopy(start) || isCopy(stop) ? connect(start, from, stop, to, wire) : wire
                                });
                            }
                        }

                        const [file] = files;
                        if (files.length > 1) issue("warn", "several-files", `${files.length} files are written as one, with the rest of ${file.title}`);
                        wires.push(...(file?.raw.loose ?? []));
                        const inOrder = (list) => list.sort((a, b) => (a.seq === b.seq ? 0 : a.seq - b.seq));
                        const {
                            doc,
                            path
                        } = file ? wlCopy(file.raw) : dialect.blank?.(members[0].raw.item) ?? {
                            doc: {},
                            path: null
                        };
                        const graph = path === null ? doc : doc[path];
                        graph.nodes = inOrder(members.map((member) => ({
                            seq: order(member, member.raw.seq),
                            item: items.get(member.key)
                        }))).map(({
                            item
                        }) => item);
                        if (wires.length || (file ? dialect.wires in graph : !members.some((member) => member.raw.noWires))) graph[dialect.wires] = inOrder(wires).map(({
                            wire
                        }) => wire);
                        return JSON.stringify(doc, null, dialect.indent);
                    },
                };
            }

            export const baklavaFormat = wireListFormat(baklavaDialect);
            export const jsonCanvasFormat = wireListFormat(jsonCanvasDialect);
            export const interopBaklavaExtension = interopFormatExtension(baklavaFormat);
            export const interopJsonCanvasExtension = interopFormatExtension(jsonCanvasFormat);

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
            const N8N_COLORS = {
                1: "#a92",
                2: "#a62",
                3: "#a33",
                4: "#383",
                5: "#279",
                6: "#749",
                7: "#555"
            };
            const N8N_STICKY = "n8n-nodes-base.stickyNote";
            const N8N_STARTS = /(trigger|\.(webhook|start|cron|interval))$/i;
            /** what a helper node of an AI agent hands over, by the end of its type */
            const N8N_HELPERS = [
                [/\.lm[A-Z]/, "ai_languageModel"],
                [/\.memory/, "ai_memory"],
                [/\.embeddings/, "ai_embedding"],
                [/\.outputParser/, "ai_outputParser"],
                [/\.document[A-Z]/, "ai_document"],
                [/\.textSplitter/, "ai_textSplitter"],
                [/(\.tool[A-Z]|Tool$)/, "ai_tool"]
            ];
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
            const n8nIsWorkflow = (value) => n8nObject(value) && Array.isArray(value.nodes) && value.nodes.length > 0 && value.nodes.every(n8nIsNode) && n8nObject(value.connections) &&
                value.nodes.some((item) => "parameters" in item || "typeVersion" in item);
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
                const ports = {
                    in: new Set(used.in),
                    out: new Set(used.out)
                };
                const kind = n8nKind(item);
                const helper = N8N_HELPERS.find(([test]) => test.test(item.type))?.[1];
                const helps = [...used.out].some((port) => port.startsWith("ai_")) || (helper && !used.in.size && !used.out.size);
                let guessed = false;
                if (n8nIsNote(item)) return {
                    list: [],
                    guessed
                };
                if (helps) {
                    if (!used.out.size) ports.out.add(n8nPort(helper, 0));
                } else {
                    const outputs = ["if", "splitInBatches"].includes(kind) ? 2 : 1;
                    for (let i = 0; i < outputs; i++) ports.out.add(n8nPort("main", i));
                    if (item.onError === "continueErrorOutput" && ![...used.out].some((port) => n8nSplit(port)[1] >= outputs)) ports.out.add(n8nPort("main", outputs));
                    if (!N8N_STARTS.test(item.type)) {
                        if (!used.in.size) guessed = true;
                        ports.in.add("main:0");
                        if (kind === "merge")
                            for (let i = 1; i < Math.min(Number(item.parameters?.numberInputs) || 2, 10); i++) ports.in.add(n8nPort("main", i));
                        if (kind === "agent")
                            for (const type of ["ai_languageModel", "ai_memory", "ai_tool"]) ports.in.add(n8nPort(type, 0));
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
                return {
                    guessed,
                    list: ["in", "out"].flatMap((dir) => sorted(dir).map((port) => ({
                        key: port,
                        dir,
                        name: name(port, dir),
                        type: n8nSplit(port)[0],
                        ...(dir === "in" ? {
                            multi: true
                        } : {})
                    })))
                };
            }

            export const n8nFormat = {
                id: "n8n",
                title: "n8n",
                color: "#ea4b71",
                support: {
                    import: 2,
                    export: 2
                },
                scale: N8N_SCALE,
                /** as n8n names a copy: "Fetch", "Fetch1", "Fetch2" */
                newKey(key, taken) {
                    const base = key.replace(/\d+$/, "") || key;
                    for (let i = 1;; i++)
                        if (!taken.has(`${base}${i}`)) return `${base}${i}`;
                },

                detect: (_text, json) => (Interop._find(json, n8nIsWorkflow) ? 0.95 : 0),

                parse(_text, json, {
                    issue,
                    keepSecrets
                }) {
                    if (json === undefined) throw new Error("the text is not valid JSON");
                    const doc = n8nCopy(json);
                    const found = Interop._find(doc, n8nIsWorkflow);
                    if (!found) throw new Error("there are no nodes and connections in the text");
                    const {
                        path,
                        graph,
                        more
                    } = found;
                    const {
                        nodes,
                        connections
                    } = graph;
                    const foreign = {
                        nodes: [],
                        edges: [],
                        groups: []
                    };
                    const secrets = [];
                    const used = new Map(nodes.map((item) => [item.name, {
                        in: new Set(),
                        out: new Set()
                    }]));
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
                                foreign.edges.push({
                                    from: {
                                        node: name,
                                        port: n8nPort(type, index)
                                    },
                                    to: {
                                        node: end[0],
                                        port: end[1]
                                    }
                                });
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
                    let guessed = 0,
                        unplaced = 0;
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
                        const raw = {
                            seq,
                            item,
                            ...(Object.hasOwn(connections, item.name) ? {
                                wires: connections[item.name],
                                row: rows.indexOf(item.name)
                            } : {}),
                            ...(gone.has(item.name) ? {
                                outside: gone.get(item.name)
                            } : {})
                        };
                        const color = note ? N8N_COLORS[item.parameters?.color ?? 1] : undefined;
                        const title = note ? Interop._headline(item.parameters?.content) || "Note" : item.name;
                        if (note && placed(item) && surrounds(item)) {
                            foreign.groups.push({
                                key: item.name,
                                title,
                                bounding: [...pos, ...size],
                                ...(color ? {
                                    color
                                } : {}),
                                raw
                            });
                            return;
                        }
                        const ports = n8nPorts(item, used.get(item.name));
                        if (ports.guessed) guessed++;
                        foreign.nodes.push({
                            key: item.name,
                            type: item.type,
                            title,
                            pos,
                            ports: ports.list,
                            properties: n8nObject(item.parameters) ? n8nCopy(item.parameters) : {},
                            disabled: item.disabled === true,
                            raw,
                            ...(note ? {
                                size: size.map((value, axis) => value * N8N_SCALE[axis]),
                                body: "content",
                                ...(color ? {
                                    color
                                } : {})
                            } : {})
                        });
                    });

                    const loose = Object.fromEntries(Object.entries(connections).filter(([name]) => !used.has(name)));
                    if (path !== null || Object.keys(loose).length || Object.keys(graph).some((key) => key !== "nodes" && key !== "connections")) {
                        graph.nodes = null;
                        graph.connections = loose;
                        if (!keepSecrets) secrets.push(...n8nDropSecrets(doc));
                        foreign.groups.unshift({
                            key: "file:",
                            title: (typeof graph.name === "string" && graph.name) || "n8n workflow",
                            color: "#888",
                            bounding: [box[0] - 40, box[1] - 90, box[2] - box[0] + 80, box[3] - box[1] + 130],
                            raw: {
                                path,
                                doc
                            }
                        });
                    }
                    if (more) issue("warn", "more-graphs", `The text has ${more} more n8n workflow(s): only ${path} is shown, the others are kept`);
                    if (outside) issue("info", "outside-wires", `${outside} wire(s) name nodes that are not in the text; they are kept for writing back`);
                    if (guessed) issue("info", "guessed-ports", `${guessed} node(s) have no incoming wire, and n8n files do not say which ports a node has: shown with one input`);
                    if (unplaced) issue("info", "no-position", `${unplaced} node(s) have no position and are shown below the others`);
                    if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed from ${secrets.join(", ")} (LiteGraph.Interop.KeepSecrets)`);
                    return foreign;
                },

                write(foreign, {
                    issue
                }) {
                    const files = foreign.groups.filter((group) => group.raw?.doc);
                    const members = [...foreign.nodes, ...foreign.groups.filter((group) => group.raw?.item).map((group) => ({
                        ...group,
                        pos: group.bounding.slice(0, 2),
                        group: true,
                        ...([2, 3].some((i) => group.bounding[i] !== group.original?.[i]) ? {
                            resized: group.bounding.slice(2)
                        } : {})
                    }))];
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
                        if (isCopy(member))
                            for (const key of ["id", "webhookId"])
                                if (item[key] !== undefined) item[key] = n8nUuid();
                        if (!member.group && (n8nObject(item.parameters) || Object.keys(member.properties).length)) item.parameters = member.properties;
                        const changed = new Map([...instances.keys()].map((key) => [key, names.get(partner(member, key).key)]).filter(([from, to]) => from !== to));
                        if (changed.size && item.parameters) item.parameters = n8nRenameIn(item.parameters, changed);
                        if (note && member.retitled) {
                            const content = Interop._retitle(item.parameters?.content, member.title);
                            if (content === null) issue("info", "title-left-out", `The title ${member.title} is not written: the note has no first line to change`, member.key);
                            else item.parameters.content = content;
                        }
                        if (note && member.resized) item.parameters = {
                            ...item.parameters,
                            width: member.resized[0],
                            height: member.resized[1]
                        };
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
                        const left = foreign.edges.filter((edge) => edge.from.node === member.key).map((edge) => ({
                            ...edge,
                            used: false
                        }));
                        const before = member.raw.wires;
                        const lists = n8nObject(before) ? n8nCopy(before) : {};
                        for (const [type, outputs] of Object.entries(lists)) {
                            if (!Array.isArray(outputs)) continue;
                            lists[type] = outputs.map((entries, index) => (!Array.isArray(entries) ? entries : entries.flatMap((entry) => {
                                const end = n8nEnd(entry);
                                if (!end) return [entry];
                                if (end[0] === member.sourceKey) return [{
                                    ...entry,
                                    node: names.get(member.key)
                                }]; // a wire to itself is not shown here
                                const fits = left.filter((edge) => edge.from.port === n8nPort(type, index) && edge.to.port === end[1] && byKey.get(edge.to.node).sourceKey === end[0]);
                                const free = fits.filter((edge) => !edge.used);
                                const edge = free.find((entry) => entry.to.node === end[0]) ?? free[0] ?? fits[0]; // the last: a wire listed twice
                                if (!edge) return member.raw.outside?.includes(end[0]) ? [entry] : [];
                                edge.used = true;
                                return [{
                                    ...entry,
                                    node: names.get(edge.to.node)
                                }];
                            })));
                        }
                        for (const edge of left.filter((entry) => !entry.used)) {
                            const [type, index] = n8nSplit(edge.from.port);
                            const [far, farIndex] = n8nSplit(edge.to.port);
                            const outputs = Array.isArray(lists[type]) ? lists[type] : (lists[type] = []);
                            while (outputs.length <= index) outputs.push([]);
                            (outputs[index] ??= []).push({
                                node: names.get(edge.to.node),
                                type: far,
                                index: farIndex
                            });
                        }
                        if (before !== undefined || Object.keys(lists).length) connections.set(names.get(member.key), n8nObject(before) || Object.keys(lists).length ? lists : before);
                    }

                    const [file] = files;
                    if (files.length > 1) issue("warn", "several-files", `${files.length} files are written as one, with the rest of ${file.title}`);
                    const {
                        doc,
                        path
                    } = file ? n8nCopy(file.raw) : {
                        doc: {
                            nodes: null,
                            connections: {}
                        },
                        path: null
                    };
                    const graph = path === null ? doc : doc[path];
                    graph.nodes = inOrder.map((member) => written.get(member.key));
                    graph.connections = Object.fromEntries([...connections, ...Object.entries(graph.connections)]);
                    if (n8nObject(graph.pinData)) graph.pinData = Object.fromEntries(Object.entries(graph.pinData).map(([name, data]) => [names.get(name) ?? name, data]));
                    return JSON.stringify(doc, null, 2);
                },
            };

            export const interopN8nExtension = interopFormatExtension(n8nFormat);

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
            const fbpIsGraph = (value) => fbpObject(value) && fbpObject(value.processes) && Object.values(value.processes).every(fbpIsProcess) &&
                Object.values(value.processes).some((item) => typeof item.component === "string") &&
                (value.connections === undefined || (Array.isArray(value.connections) && value.connections.every(fbpIsWire)));

            /** a port and its index, if it has one, as one text: "in", "in[2]" */
            const fbpPort = (end) => (Number.isInteger(end.index) ? `${end.port}[${end.index}]` : end.port);
            const fbpEnd = (process, port) => {
                const [, name, index] = /^(.+)\[(\d+)\]$/.exec(port) ?? [null, port];
                return {
                    process,
                    port: name,
                    ...(index === undefined ? {} : {
                        index: Number(index)
                    })
                };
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
                support: {
                    import: 2,
                    export: 2
                },
                scale: FBP_SCALE,
                newKey(key, taken) {
                    const base = key.replace(/\d+$/, "") || key;
                    for (let i = 2;; i++)
                        if (!taken.has(`${base}${i}`)) return `${base}${i}`;
                },

                detect: (_text, json) => (Interop._find(json, fbpIsGraph) ? 0.95 : 0),

                parse(_text, json, {
                    issue,
                    keepSecrets
                }) {
                    if (json === undefined) throw new Error("the text is not valid JSON");
                    const doc = fbpCopy(json);
                    const found = Interop._find(doc, fbpIsGraph);
                    if (!found) throw new Error("there are no processes in the text");
                    const {
                        path,
                        graph,
                        more
                    } = found;
                    const {
                        processes,
                        connections = []
                    } = graph;
                    const names = Object.keys(processes);
                    const foreign = {
                        nodes: [],
                        edges: [],
                        groups: []
                    };
                    const secrets = [];
                    const held = new Map(names.map((name) => [name, {
                        in: new Map(),
                        out: new Map(),
                        wires: [],
                        packets: [],
                        kept: []
                    }]));

                    // "IN" and "in" are one port unless the file says otherwise: the first spelling stands for both
                    const port = (end, side) => {
                        const text = fbpPort(end);
                        const ports = held.get(end.process)[side];
                        const id = graph.caseSensitive === true ? text : text.toLowerCase();
                        if (!ports.has(id)) ports.set(id, text);
                        return ports.get(id);
                    };
                    const loose = [];
                    let outside = 0,
                        own = 0;
                    connections.forEach((wire, seq) => {
                        const {
                            src,
                            tgt
                        } = wire;
                        const target = held.get(tgt.process);
                        if (src === undefined) {
                            if (!keepSecrets) {
                                const dropped = fbpDropSecrets(wire);
                                if (dropped.length) secrets.push(`${tgt.process} (${dropped.join(", ")})`);
                            }
                            if (!target) return void loose.push({
                                seq,
                                wire
                            });
                            const at = port(tgt, "in");
                            const count = target.packets.filter((packet) => packet.port === at).length;
                            target.packets.push({
                                seq,
                                port: at,
                                name: count ? `${at} (${count + 1})` : at,
                                wire
                            });
                            return;
                        }
                        const source = held.get(src.process);
                        const from = source && port(src, "out");
                        const to = target && port(tgt, "in");
                        if (!source && !target) loose.push({
                            seq,
                            wire
                        });
                        else if (!source || !target || source === target)(target ?? source).kept.push({
                            seq,
                            wire
                        });
                        else {
                            target.wires.push({
                                seq,
                                wire,
                                source: src.process,
                                from,
                                to
                            });
                            foreign.edges.push({
                                from: {
                                    node: src.process,
                                    port: from
                                },
                                to: {
                                    node: tgt.process,
                                    port: to
                                }
                            });
                            return;
                        }
                        if (source && target) own++;
                        else outside++;
                    });
                    for (const [side, ports] of [
                            ["in", graph.inports],
                            ["out", graph.outports]
                        ]) {
                        for (const end of Object.values(fbpObject(ports) ? ports : {}))
                            if (fbpIsEnd(end) && held.has(end.process)) port(end, side);
                    }

                    const placed = names.filter((name) => fbpPlaced(processes[name]));
                    const low = placed.length ? placed.reduce((most, name) => Math.max(most, processes[name].metadata.y), -Infinity) + 200 : 0;
                    const places = interopLayout(names.filter((name) => !fbpPlaced(processes[name])), foreign.edges, {
                        top: low,
                        width: FBP_STEP[0],
                        height: () => FBP_STEP[1]
                    });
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
                        const {
                            in: inputs,
                            out: outputs,
                            wires,
                            packets,
                            kept
                        } = held.get(name);
                        if (!inputs.size || !outputs.size) guessed++;
                        if (!inputs.size) inputs.set("in", "in");
                        if (!outputs.size) outputs.set("out", "out");
                        if (!keepSecrets) {
                            const dropped = Interop._dropSecrets(item);
                            if (dropped.length) secrets.push(`${name} (${dropped.join(", ")})`);
                        }
                        foreign.nodes.push({
                            key: name,
                            type: item.component ?? "process",
                            title: fbpName(name, item),
                            pos: places.get(name),
                            ports: [...[...inputs.values()].map((key) => ({
                                key,
                                dir: "in",
                                name: key,
                                type: 0,
                                multi: true
                            })), ...[...outputs.values()].map((key) => ({
                                key,
                                dir: "out",
                                name: key,
                                type: 0
                            }))],
                            properties: Object.fromEntries(packets.filter((packet) => !fbpUnsafe.includes(packet.name)).map((packet) => [packet.name, fbpCopy(packet.wire.data)])),
                            raw: {
                                seq,
                                item,
                                ...(wires.length ? {
                                    wires
                                } : {}),
                                ...(packets.length ? {
                                    packets
                                } : {}),
                                ...(kept.length ? {
                                    kept
                                } : {}),
                                ...(graph.caseSensitive === true ? {
                                    caseSensitive: true
                                } : {})
                            },
                        });
                    });

                    const bare = []; // groups that have nothing to be drawn around
                    (Array.isArray(graph.groups) ? graph.groups : []).forEach((item, seq) => {
                        const listed = Array.isArray(item?.nodes) ? item.nodes : [];
                        const members = listed.filter((name) => held.has(name));
                        const absent = listed.filter((name) => !held.has(name));
                        if (members.length) foreign.groups.push({
                            key: `group:${seq}`,
                            title: String(item.name ?? ""),
                            color: FBP_GROUP,
                            bounding: around(members, 20, 50),
                            raw: {
                                seq,
                                item,
                                ...(absent.length ? {
                                    absent
                                } : {})
                            }
                        });
                        else bare.push({
                            seq,
                            item
                        });
                    });
                    if (path !== null || loose.length || bare.length || !graph.connections || Object.keys(graph).some((key) => !["processes", "connections", "groups"].includes(key))) {
                        graph.processes = null;
                        if (graph.connections) graph.connections = null;
                        if (Array.isArray(graph.groups)) graph.groups = null;
                        if (!keepSecrets) secrets.push(...Interop._dropSecrets(doc));
                        const title = [graph.properties?.name, graph.name].find((text) => typeof text === "string" && text) ?? "FBP graph";
                        foreign.groups.unshift({
                            key: "file:",
                            title,
                            color: "#888",
                            bounding: around(names, 50, 100),
                            raw: {
                                path,
                                doc,
                                ...(loose.length ? {
                                    loose
                                } : {}),
                                ...(bare.length ? {
                                    bare
                                } : {})
                            }
                        });
                    }
                    if (more) issue("warn", "more-graphs", `The text has ${more} more FBP graph(s): only ${path} is shown, the others are kept`);
                    if (outside + loose.length) issue("info", "outside-wires", `${outside + loose.length} connection(s) name processes that are not in the text; they are kept for writing back`);
                    if (own) issue("info", "hidden-wires", `${own} connection(s) go from a process to itself: they are not shown, but kept for writing back`);
                    if (guessed) issue("info", "guessed-ports", `${guessed} process(es) have no known input or output, and FBP files do not list ports: shown with "in" or "out"`);
                    if (placed.length < names.length) issue("info", "no-position", `${names.length - placed.length} process(es) have no position and are arranged here`);
                    if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed from ${secrets.join(", ")} (LiteGraph.Interop.KeepSecrets)`);
                    return foreign;
                },

                write(foreign, {
                    issue
                }) {
                    const files = foreign.groups.filter((group) => group.raw?.doc);
                    const isCopy = (member) => member.key !== member.sourceKey;
                    const order = (member, seq) => seq + (isCopy(member) ? 1e9 : 0);
                    const inOrder = (list) => list.sort((a, b) => (a.seq === b.seq ? 0 : a.seq - b.seq));
                    const members = inOrder(foreign.nodes.map((node) => ({
                        ...node,
                        seq: order(node, node.raw.seq)
                    })));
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
                    const renamed = (end) => (names.has(end.process) && names.get(end.process) !== end.process ? {
                        ...end,
                        process: names.get(end.process)
                    } : end);

                    // places given here are written together, once one of them changed: half a layout helps nobody
                    const moved = (member) => member.pos.some((value, axis) => value !== member.original?.[axis]);
                    const arranged = members.some((member) => !fbpPlaced(member.raw.item) && moved(member));
                    const processes = [];
                    const wires = [];
                    const secrets = [];
                    for (const member of members) {
                        const item = fbpCopy(member.raw.item);
                        const name = names.get(member.key);
                        if (moved(member) || (arranged && !fbpPlaced(item))) item.metadata = {
                            ...item.metadata,
                            x: member.pos[0],
                            y: member.pos[1]
                        };
                        if (member.retitled && fbpName("", item)) item.metadata.label = member.title;
                        if (member.disabled || member.bypassed) issue("warn", "mode-left-out", `${member.title} is off here; FBP has no such state in its files`, member.key);
                        processes.push([name, item]);

                        const pool = [...(member.raw.wires ?? [])];
                        for (const {
                                from,
                                to
                            }
                            of foreign.edges.filter((edge) => edge.to.node === member.key)) {
                            const source = byKey.get(from.node);
                            const at = pool.findIndex((entry) => entry.source === source.sourceKey && entry.from === from.port && entry.to === to.port);
                            const [entry] = at === -1 ? [] : pool.splice(at, 1);
                            const ends = [names.get(from.node), name];
                            if (entry) {
                                const {
                                    src,
                                    tgt
                                } = entry.wire;
                                wires.push({
                                    seq: order(member, entry.seq),
                                    wire: {
                                        ...entry.wire,
                                        src: {
                                            ...src,
                                            process: ends[0]
                                        },
                                        tgt: {
                                            ...tgt,
                                            process: ends[1]
                                        }
                                    }
                                });
                            } else wires.push({
                                seq: Infinity,
                                wire: {
                                    src: fbpEnd(ends[0], from.port),
                                    tgt: fbpEnd(ends[1], to.port)
                                }
                            });
                        }
                        const packets = new Map((member.raw.packets ?? []).map((packet) => [packet.name, packet]));
                        const values = [...Object.entries(member.properties), ...fbpUnsafe.filter((key) => packets.has(key)).map((key) => [key, packets.get(key).wire.data])];
                        for (const [key, data] of values) {
                            const packet = packets.get(key);
                            const wire = {
                                ...packet?.wire,
                                data,
                                tgt: {
                                    ...(packet?.wire.tgt ?? fbpEnd(name, fbpPacketPort(key))),
                                    process: name
                                }
                            };
                            if (typeof data === "string" && data && fbpIsSecret(wire)) secrets.push(`${name} ${key}`);
                            wires.push({
                                seq: packet ? order(member, packet.seq) : Infinity,
                                wire
                            });
                        }
                        for (const {
                                seq,
                                wire
                            }
                            of member.raw.kept ?? []) {
                            const itself = wire.src.process === wire.tgt.process;
                            if (itself) wires.push({
                                seq: order(member, seq),
                                wire: {
                                    ...wire,
                                    src: {
                                        ...wire.src,
                                        process: name
                                    },
                                    tgt: {
                                        ...wire.tgt,
                                        process: name
                                    }
                                }
                            });
                            else if (!isCopy(member)) wires.push({
                                seq,
                                wire: {
                                    ...wire,
                                    src: renamed(wire.src),
                                    tgt: renamed(wire.tgt)
                                }
                            });
                        }
                    }
                    if (secrets.length) issue("warn", "secrets-included", `The text contains credentials (${secrets.join(", ")}): look before you share it`);

                    const [file] = files;
                    if (files.length > 1) issue("warn", "several-files", `${files.length} files are written as one, with the rest of ${file.title}`);
                    // who is in a group: as the file says, except for nodes dragged into its box or out of it
                    const titles = new Set();
                    const groups = inOrder(foreign.groups.filter((group) => group.raw?.item).map((group) => ({
                        seq: order(group, group.raw.seq),
                        group
                    }))).map(({
                        seq,
                        group
                    }) => {
                        const {
                            item,
                            absent = []
                        } = group.raw;
                        const belongs = (member) => {
                            const now = fbpInside(member.pos, group.bounding);
                            return now === fbpInside(member.original, group.original) ? item.nodes.includes(member.sourceKey) && (now || !isCopy(member)) : now;
                        };
                        const inside = new Map(members.filter(belongs).map((member) => [member.key, names.get(member.key)]));
                        const listed = item.nodes.filter((key) => inside.has(key) || (!isCopy(group) && absent.includes(key)));
                        const nodes = [...listed.map((key) => inside.get(key) ?? key), ...[...inside].filter(([key]) => !listed.includes(key)).map(([, name]) => name)];
                        const name = isCopy(group) && titles.has(group.title) ? fbpFormat.newKey(group.title, titles) : group.title;
                        titles.add(name);
                        return {
                            seq,
                            item: {
                                ...item,
                                ...(item.name !== undefined || group.retitled ? {
                                    name
                                } : {}),
                                nodes
                            }
                        };
                    });

                    const {
                        doc,
                        path
                    } = file ? fbpCopy(file.raw) : {
                        path: null,
                        doc: members.some((member) => member.raw.caseSensitive) ? {
                            caseSensitive: true
                        } : {}
                    };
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
                    if (wires.length || !file || "connections" in graph) graph.connections = inOrder(wires).map(({
                        wire
                    }) => wire);
                    const all = inOrder([...groups, ...(file?.raw.bare ?? [])]).map(({
                        item
                    }) => item);
                    if (all.length || "groups" in graph) graph.groups = all;
                    return JSON.stringify(doc, null, 2);
                },
            };

            export const interopFbpExtension = interopFormatExtension(fbpFormat);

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
            const KHR_SIZES = {
                bool: 1,
                int: 1,
                float: 1,
                ref: 1,
                float2: 2,
                float3: 3,
                float4: 4,
                float2x2: 4,
                float3x3: 9,
                float4x4: 16
            };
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
            const KHR_STARTS = {
                duration: 1,
                endTime: 1,
                speed: 1,
                n: 1,
                endIndex: 1,
                inputFlows: 2,
                p2: [1, 1],
                scale: [1, 1, 1],
                rotation: [0, 0, 0, 1],
                order: "yxz",
                pointer: "/nodes/0/translation",
                type: "float3"
            };
            const KHR_COLORS = {
                math: "#4d7fa8",
                type: "#4d7fa8",
                ref: "#4d7fa8",
                flow: "#8a8f98",
                event: "#b0413e",
                variable: "#4e8d57",
                pointer: "#9a6fb0",
                animation: "#c08a3e",
                debug: "#6b7280"
            };

            const khrObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
            const khrList = (value) => (Array.isArray(value) ? value : []);
            const khrCopy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
            const khrSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
            const khrIsGraph = (value) => khrObject(value) && Array.isArray(value.nodes) && value.nodes.length > 0 && Array.isArray(value.declarations) &&
                value.declarations.every((entry) => typeof entry?.op === "string") && value.nodes.every((node) => Number.isInteger(node?.declaration));

            /** the graph a text is about: `{shape, ext, at}`; shape: a glTF file, the extension's object or one graph */
            function khrFind(json) {
                if (khrIsGraph(json)) return {
                    shape: "graph",
                    at: null,
                    more: 0
                };
                const shape = Array.isArray(json?.extensions?.[KHR_NAME]?.graphs) ? "gltf" : "extension";
                const ext = shape === "gltf" ? json.extensions[KHR_NAME] : json;
                if (!Array.isArray(ext?.graphs)) return null;
                const known = ext.graphs.flatMap((graph, i) => (khrIsGraph(graph) ? [i] : []));
                if (!known.length) return null;
                const chosen = ext.graph ?? 0;
                return {
                    shape,
                    at: known.includes(chosen) ? chosen : known[0],
                    more: ext.graphs.length - 1
                };
            }
            const khrGraphs = (doc, shape) => (shape === "gltf" ? doc.extensions[KHR_NAME] : doc).graphs;

            let khrOperationTable = null;
            /** what the specification says about an operation: `{in, out, config}`, or undefined */
            function khrOperation(op) {
                if (!khrOperationTable) {
                    khrOperationTable = new Map();
                    for (const line of KHR_OPERATIONS.trim().split("\n")) {
                        const operation = {
                            in: [],
                            out: [],
                            config: new Map()
                        };
                        const ops = [];
                        let side = operation.in;
                        for (const word of line.split(" ")) {
                            const [name, type] = word.replace(/^[!#]/, "").split(":");
                            if (word === ">") side = operation.out;
                            else if (word[0] === "#") operation.config.set(name, type);
                            else if (word[0] === "!") side.push({
                                kind: "flow",
                                id: name
                            });
                            else if (type) side.push({
                                kind: "value",
                                id: name,
                                type
                            });
                            else ops.push(word);
                        }
                        for (const name of ops) khrOperationTable.set(name, operation);
                    }
                    for (const [n, parts] of Object.entries({
                            2: 2,
                            3: 3,
                            4: 4,
                            "2x2": 4,
                            "3x3": 9,
                            "4x4": 16
                        })) {
                        const letters = [...KHR_LETTERS].slice(0, parts).map((id) => ({
                            kind: "value",
                            id,
                            type: "float"
                        }));
                        const numbers = letters.map((_port, i) => ({
                            kind: "value",
                            id: String(i),
                            type: "float"
                        }));
                        khrOperationTable.set(`math/combine${n}`, {
                            in: letters,
                            out: [{
                                kind: "value",
                                id: "value",
                                type: `float${n}`
                            }],
                            config: new Map()
                        });
                        khrOperationTable.set(`math/extract${n}`, {
                            in: [{
                                kind: "value",
                                id: "a",
                                type: `float${n}`
                            }],
                            out: numbers,
                            config: new Map()
                        });
                    }
                }
                return khrOperationTable.get(op);
            }

            /** the inputs a pointer template asks for: `/nodes/[index]` a number, `/nodes/{node}` a reference */
            const khrPointerPorts = (text) => String(text ?? "").split("/").flatMap((part) => {
                const [, open, name] = /^([[{])([^[\]{}]+)[\]}]$/.exec(part) ?? [];
                return name ? [{
                    kind: "value",
                    id: name.replaceAll("~1", "/").replaceAll("~0", "~"),
                    type: open === "[" ? "int" : "ref"
                }] : [];
            });
            /** the inputs a log message asks for: `{name}`; doubled brackets are text */
            const khrMessagePorts = (text) => [...String(text ?? "").replace(/\{\{|\}\}/g, " ").matchAll(/\{([^{}]+)\}/g)].map(([, id]) => ({
                kind: "value",
                id,
                type: ""
            }));

            /**
             * The sockets of a node as its settings are now. `look(kind, handle)` finds a variable or an event.
             * A type is a signature, `*` or `^` (see KHR_OPERATIONS), or "" for any on its own.
             */
            function khrSockets(op, settings, declared, look) {
                const known = khrOperation(op);
                const found = {
                    in: [...(known?.in ?? declared?.in ?? [])],
                    out: [...(known?.out ?? declared?.out ?? [])]
                };
                const type = (handle) => look("variables", handle)?.type ?? "";
                const whole = khrList(settings.cases);
                const cases = whole.every((value) => value === (value | 0)) ? whole.map(String) : []; // one that is no integer voids them all
                switch (op) {
                    case "math/switch":
                        found.in.push(...cases.map((id) => ({
                            kind: "value",
                            id,
                            type: "*"
                        })));
                        break;
                    case "flow/switch":
                        found.out.unshift(...cases.map((id) => ({
                            kind: "flow",
                            id
                        })));
                        break;
                    case "flow/sequence":
                    case "flow/multiGate":
                        found.out.unshift(...khrList(settings.outputs).map((id) => ({
                            kind: "flow",
                            id: String(id)
                        })));
                        break;
                    case "flow/waitAll":
                        found.in.unshift(...Array.from({
                            length: Math.min(KHR_MAX_FLOWS, Math.max(0, Math.trunc(settings.inputFlows) || 0))
                        }, (_, i) => ({
                            kind: "flow",
                            id: String(i)
                        })));
                        break;
                    case "variable/get":
                        found.out.push({
                            kind: "value",
                            id: "value",
                            type: type(settings.variable)
                        });
                        break;
                    case "variable/interpolate":
                        found.in.splice(1, 0, {
                            kind: "value",
                            id: "value",
                            type: type(settings.variable)
                        });
                        break;
                    case "variable/set":
                        found.in.push(...khrList(settings.variables).map((handle) => ({
                            kind: "value",
                            id: String(handle),
                            type: type(handle)
                        })));
                        break;
                    case "pointer/get":
                        found.in.push(...khrPointerPorts(settings.pointer));
                        found.out.unshift({
                            kind: "value",
                            id: "value",
                            type: settings.type ?? ""
                        });
                        break;
                    case "pointer/set":
                    case "pointer/interpolate":
                        found.in.splice(1, 0, {
                            kind: "value",
                            id: "value",
                            type: settings.type ?? ""
                        }, ...khrPointerPorts(settings.pointer));
                        break;
                    case "event/send":
                        found.in.push(...(look("events", settings.event)?.sockets ?? []));
                        break;
                    case "event/receive":
                        found.out.push(...(look("events", settings.event)?.sockets ?? []));
                        break;
                    case "debug/log":
                        found.in.push(...khrMessagePorts(settings.message));
                        break;
                    default:
                        if (!known && op.startsWith("event/") && !found.out.some((port) => port.kind === "flow")) found.out.unshift({
                            kind: "flow",
                            id: "out"
                        });
                }
                const once = (list) => [...new Map(list.map((port) => [khrKey(port), port])).values()];
                return {
                    in: once(found.in),
                    out: once(found.out)
                };
            }
            const khrKey = ({
                kind,
                id
            }) => `${kind}:${id}`;
            const khrId = (key) => key.slice(key.indexOf(":") + 1);
            const khrSlot = (dir, port) => ({
                key: khrKey(port),
                dir,
                name: port.id,
                type: port.kind === "flow" ? LiteGraph.EVENT : KHR_SIZES[port.type] ? port.type : 0,
                ...(dir === "in" && port.kind === "flow" ? {
                    multi: true
                } : {})
            });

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
                return khrCopy({
                    file,
                    at,
                    ...(handle === undefined ? {} : {
                        handle
                    }),
                    entry,
                    types
                });
            }
            const khrSignature = (held, type) => held.types[type]?.signature ?? "";
            const khrValueSockets = (held, values) => Object.entries(values ?? {}).map(([id, value]) => ({
                kind: "value",
                id,
                type: khrSignature(held, value?.type)
            }));
            /** what `khrSockets` wants to know of a remembered entry */
            const khrDescribe = (held) => held && {
                type: khrSignature(held, held.entry.type),
                sockets: khrValueSockets(held, held.entry.values)
            };
            const khrDeclared = (held) => held && !khrOperation(held.entry.op) ? {
                in: khrValueSockets(held, held.entry.inputValueSockets),
                out: khrValueSockets(held, held.entry.outputValueSockets)
            } : null;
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
                return {
                    2: "float2",
                    3: "float3",
                    4: "float4",
                    9: "float3x3",
                    16: "float4x4"
                } [value?.length] ?? "float";
            }
            const khrMatrix = {
                float2: "float2x2",
                float3: "float3x3",
                float4: "float4x4"
            };

            /** the wires that close a loop */
            function khrLoops(keys, edges) {
                const out = new Map(keys.map((key) => [key, []]));
                for (const edge of edges) out.get(edge.from.node).push(edge);
                const state = new Map(); // 1: on the way, 2: done
                const loops = new Set();
                for (const start of keys) {
                    const way = state.has(start) ? [] : [{
                        key: start,
                        next: 0
                    }];
                    while (way.length) {
                        const step = way.at(-1);
                        state.set(step.key, 1);
                        const edge = out.get(step.key)[step.next++];
                        if (!edge) {
                            state.set(step.key, 2);
                            way.pop();
                        } else if (state.get(edge.to.node) === 1) loops.add(edge);
                        else if (!state.has(edge.to.node)) way.push({
                            key: edge.to.node,
                            next: 0
                        });
                    }
                }
                return loops;
            }

            /** the nodes with every wire leading forward, and otherwise in the order they had */
            function khrSort(members, edges) {
                const at = new Map(members.map((member, i) => [member.key, i]));
                const out = members.map(() => []);
                const waits = members.map(() => 0);
                for (const {
                        from,
                        to
                    }
                    of edges) {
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
                    this.handles = {
                        variables: new Map(),
                        events: new Map()
                    }; // name -> place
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
                    const entry = kind === "events" ? {
                        name
                    } : {
                        name,
                        type: this.type({
                            signature: type
                        }),
                        ...(type === "ref" ? {} : {
                            value: type === "bool" ? [false] : Array(KHR_SIZES[type]).fill(0)
                        })
                    };
                    const at = this._table(kind).push(entry) - 1;
                    this.handles[kind].set(name, at);
                    this.issue("info", kind === "events" ? "event-added" : "variable-added", kind === "events" ? `New event: ${name}` : `New variable: ${name} (${type})`, node);
                    return at;
                }
            }

            /** what a node is made of, for reading, changing and writing */
            function khrNode(op, properties, raw, look = khrLook(raw)) {
                const settings = {
                    ...properties
                };
                return khrSockets(op, settings, khrDeclared(raw.declaration), look);
            }

            export const khrInteractivityFormat = {
                id: "khr-interactivity",
                title: "glTF Interactivity",
                color: "#87c540",
                support: {
                    import: 2,
                    export: 2
                },
                hint: "A .gltf text, or one of its KHR_interactivity graphs",
                extension: "gltf",
                numbered: true,
                newKey(_key, taken) {
                    let next = taken.size;
                    while (taken.has(String(next))) next++;
                    return String(next);
                },

                detect: (_text, json) => (khrFind(json) ? 0.97 : 0),

                parse(_text, json, {
                    issue,
                    keepSecrets
                }) {
                    if (json === undefined) throw new Error("the text is not valid JSON");
                    const found = khrFind(json);
                    if (!found) throw new Error(json?.extensions?.[KHR_NAME] ? "its interactivity graph has no nodes" : `there is no ${KHR_NAME} graph in the text`);
                    const {
                        shape,
                        at,
                        more
                    } = found;
                    const doc = khrCopy(json);
                    const secrets = keepSecrets ? [] : Interop._dropSecrets(doc);
                    const graph = shape === "graph" ? doc : khrGraphs(doc, shape)[at];
                    const {
                        nodes,
                        declarations
                    } = graph;
                    const file = khrFingerprint(graph);
                    const handles = {
                        variables: khrHandles(khrList(graph.variables)),
                        events: khrHandles(khrList(graph.events))
                    };
                    const foreign = {
                        nodes: [],
                        edges: [],
                        groups: []
                    };

                    // sockets that only a wire names
                    const wired = nodes.map(() => ({
                        in: new Set(),
                        out: new Set()
                    }));
                    let broken = 0,
                        backward = 0;
                    const wire = (from, output, to, input) => {
                        if (!nodes[from] || !nodes[to] || from === to) return void broken++;
                        if (from > to) backward++;
                        wired[from].out.add(output);
                        wired[to].in.add(input);
                        foreign.edges.push({
                            from: {
                                node: String(from),
                                port: output
                            },
                            to: {
                                node: String(to),
                                port: input
                            }
                        });
                    };
                    const parts = nodes.map((item, i) => {
                        const declaration = khrEntry(graph, file, "declarations", item.declaration);
                        if (!declaration) throw new Error(`node ${i} has a declaration that is not listed`);
                        const {
                            op
                        } = declaration.entry;
                        const raw = {
                            seq: i,
                            file,
                            item,
                            declaration
                        };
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
                        return {
                            op,
                            raw
                        };
                    });
                    nodes.forEach((item, i) => {
                        const {
                            op,
                            raw
                        } = parts[i];
                        for (const [id, value] of Object.entries(item.values ?? {}))
                            if (value?.node !== undefined) wire(value.node, `value:${value.socket ?? "value"}`, i, `value:${khrInputId(op, raw, id)}`);
                        for (const [id, flow] of Object.entries(item.flows ?? {})) wire(i, `flow:${id}`, flow?.node, `flow:${flow?.socket ?? "in"}`);
                    });

                    const built = nodes.map((item, i) => {
                        const {
                            op,
                            raw
                        } = parts[i];
                        const properties = Object.fromEntries(khrFields(op, raw).map(([name, , , value]) => [name, value]));
                        const sockets = khrNode(op, properties, raw);
                        const extra = (dir, keys) => {
                            const known = new Set(sockets[dir].map(khrKey));
                            return [...keys].filter((key) => !known.has(key)).map((key) => ({
                                kind: key.slice(0, key.indexOf(":")),
                                id: khrId(key),
                                type: ""
                            }));
                        };
                        const values = Object.keys(item.values ?? {}).map((id) => `value:${khrInputId(op, raw, id)}`);
                        const ports = [...[...sockets.in, ...extra("in", [...values, ...wired[i].in].filter((key, n, all) => all.indexOf(key) === n))].map((port) => khrSlot("in", port)),
                            ...[...sockets.out, ...extra("out", wired[i].out)].map((port) => khrSlot("out", port))
                        ];
                        return {
                            key: String(i),
                            type: op,
                            title: typeof khrExtras(item).title === "string" ? khrExtras(item).title : op,
                            ports,
                            properties,
                            raw
                        };
                    });
                    const height = (node) => 90 + 20 * Math.max(...["in", "out"].map((dir) => node.ports.filter((port) => port.dir === dir).length));
                    const loose = built.filter((node) => !khrPlace(node.raw.item));
                    const low = built.reduce((most, node) => Math.max(most, khrPlace(node.raw.item) ? khrPlace(node.raw.item)[1] + height(node) : 0), 0);
                    const places = interopLayout(loose.map((node) => node.key), foreign.edges, {
                        top: low,
                        width: KHR_WIDTH,
                        height: (key) => height(built[key])
                    });
                    const box = [Infinity, Infinity, -Infinity, -Infinity];
                    for (const node of built) {
                        const [x, y] = khrPlace(node.raw.item) ?? places.get(node.key);
                        foreign.nodes.push({
                            ...node,
                            pos: [x, y]
                        });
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
                    const alone = shape === "graph" && !broken && khrSame(khrCompose({
                        nodes: foreign.nodes.map((node) => ({
                            ...node,
                            sourceKey: node.key,
                            original: node.pos
                        })),
                        edges: foreign.edges,
                        groups: []
                    }, () => {}).doc, JSON.parse(text));
                    if (!alone) {
                        for (const name of ["nodes"]) graph[name] = null;
                        const title = [doc.asset?.extras?.title, doc.scenes?.[doc.scene ?? 0]?.name].find((name) => typeof name === "string" && name) ?? "glTF Interactivity";
                        foreign.groups.push({
                            key: "file:",
                            title,
                            color: "#888",
                            bounding: [box[0] - 50, box[1] - 100, box[2] - box[0] + 100, box[3] - box[1] + 150],
                            raw: {
                                shape,
                                at,
                                file,
                                doc
                            }
                        });
                    }
                    return foreign;
                },

                write(foreign, {
                    issue,
                    complete
                }) {
                    const {
                        doc,
                        shape,
                        declared
                    } = khrCompose(foreign, issue);
                    const wrap = (extension) => ({
                        asset: {
                            version: "2.0"
                        },
                        extensionsUsed: [KHR_NAME],
                        extensions: {
                            [KHR_NAME]: extension
                        }
                    });
                    const whole = !complete || shape === "gltf" ? doc : wrap(shape === "extension" ? doc : {
                        graphs: [doc],
                        graph: 0
                    });
                    if (whole.extensions?.[KHR_NAME] && declared.length) { // operations of other extensions are announced
                        const used = khrList(whole.extensionsUsed);
                        const missing = [...new Set(declared)].filter((name) => !used.includes(name));
                        if (missing.length) whole.extensionsUsed = [...used, ...missing];
                    }
                    return JSON.stringify(whole, null, 2);
                },

                /** a node of the list, with a value for every input */
                create(entry, {
                    key,
                    like
                }) {
                    const near = like(null);
                    const properties = khrCopy(Object.fromEntries(Object.entries(entry.fields).map(([name, field]) => [name, field.value ?? null])));
                    const raw = {
                        seq: 0,
                        file: "",
                        fresh: true,
                        item: {},
                        declaration: {
                            file: "",
                            at: entry.type,
                            entry: {
                                op: entry.type
                            },
                            types: {}
                        }
                    };
                    const sockets = khrNode(entry.type, properties, raw);
                    return {
                        key,
                        type: entry.type,
                        title: entry.type,
                        near,
                        pos: near.pos,
                        properties,
                        ports: ["in", "out"].flatMap((dir) => sockets[dir].map((port) => khrSlot(dir, port))),
                        raw
                    };
                },

                /** settings that change the sockets: cases, a pointer, a message, variables, an event */
                changed(node, name) {
                    const {
                        type: op,
                        raw
                    } = node.interop;
                    const setting = khrOperation(op)?.config.get(name);
                    if (!setting && name !== "outputs") return;
                    for (const kind of ["variables", "events"]) khrLearn(node, kind, setting === kind.slice(0, -1) || setting === kind ? [node.properties[name]].flat() : []);
                    const sockets = khrNode(op, node.properties, raw);
                    for (const [dir, list, add, remove] of [
                            ["in", "inputs", "addInput", "removeInput"],
                            ["out", "outputs", "addOutput", "removeOutput"]
                        ]) {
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
                            node[add](port.name, port.type, {
                                interop_port: key,
                                ...(port.multi ? {
                                    interop_multi: true
                                } : {})
                            });
                        }
                    }
                },

                /** the setting that says what a node is about */
                summary({
                    properties
                }) {
                    const about = ["pointer", "message", "variable", "variables", "event"].map((name) => properties?.[name]).find((value) => (typeof value === "string" ? value : value?.length));
                    return about === undefined ? "" : [about].flat().join(", ");
                },

                /** settings a graph cannot do without */
                check(values, entry) {
                    return Object.entries(entry.fields).filter(([name, field]) => field.required && (values[name] === undefined || values[name] === null || values[name] === "" || values[name]?.length === 0))
                        .map(([name]) => ({
                            code: "empty-field",
                            message: `${name} is empty`
                        }));
                },
            };

            /** remembers the variables or events a node now names, as another node or the file has them */
            function khrLearn(node, kind, handles) {
                const {
                    raw
                } = node.interop;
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
                const {
                    doc,
                    shape,
                    at,
                    file
                } = holder ? khrCopy(holder.raw) : {
                    doc: {},
                    shape: "graph",
                    at: null,
                    file: null
                };
                const graph = shape === "graph" ? doc : khrGraphs(doc, shape)[at];
                if (!holder)
                    for (const name of KHR_TABLES) graph[name] = null; // in the order of the specification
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
                for (const {
                        from,
                        to
                    }
                    of loops) issue("warn", "loop", `The wire from ${byKey.get(from.node).title} to ${byKey.get(to.node).title} closes a loop, which glTF does not allow: it is left out. Use flow/while, or send and receive an event`, from.node);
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
                for (const {
                        raw
                    }
                    of members) {
                    for (const kind of ["variables", "events"])
                        for (const held of raw[kind] ?? [])
                            if (!all.has(`${kind} ${held.handle}`)) all.set(`${kind} ${held.handle}`, held);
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
                    const {
                        raw,
                        type: op,
                        key,
                        title
                    } = member;
                    const item = khrCopy(raw.item);
                    const wires = into.get(key);
                    const fields = new Map(khrFields(op, raw).map(([name, kind, id, value]) => [name, {
                        kind,
                        id,
                        value
                    }]));
                    const sockets = khrNode(op, member.properties, raw, known(member));
                    const past = khrNode(op, Object.fromEntries([...fields].map(([name, field]) => [name, field.value])), raw);
                    const config = khrOperation(op)?.config ?? new Map();
                    const wireType = (id) => {
                        const from = wires.get(id);
                        return from ? types.get(`${from.node} ${khrId(from.port)}`) ?? "" : "";
                    };

                    // the type every `*` of this node stands for: a wire says it, else the file, else the value
                    const generic = sockets.in.filter((port) => port.type === "*");
                    const stored = (id) => {
                        const held = Object.entries(item.values ?? {}).find(([slot]) => khrInputId(op, raw, slot) === id)?.[1];
                        return raw.types?.[held?.type]?.signature ?? "";
                    };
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
                        else if (type === "type" && KHR_SIZES[value]) list = [tables.type(khrSame(value, fields.get(name)?.value) ? Object.values(raw.types ?? {}).find((entry) => entry.signature === value) ?? {
                            signature: value
                        } : {
                            signature: value
                        })];
                        configuration[name] = {
                            ...old,
                            value: list
                        };
                    }

                    // inputs
                    const values = {};
                    const wanted = new Map(sockets.in.filter((port) => port.kind === "value").map((port) => [port.id, port]));
                    const gone = new Set(past.in.filter((port) => port.kind === "value" && !wanted.has(port.id)).map((port) => port.id));
                    const stay = Object.keys(item.values ?? {}).map((slot) => [slot, khrInputId(op, raw, slot)]);
                    const ids = new Map(stay.filter(([, id]) => !gone.has(id) || wires.has(id)));
                    for (const id of [...wanted.keys(), ...wires.keys()])
                        if (![...ids.values()].includes(id)) ids.set(`new:${id}`, id);
                    for (const [slot, id] of ids) {
                        const old = slot.startsWith("new:") ? undefined : item.values[slot];
                        const name = places.has(id) ? String(places.get(id)) : id;
                        const from = wires.get(id);
                        const port = wanted.get(id) ?? {
                            kind: "value",
                            id,
                            type: ""
                        };
                        if (from) {
                            const socket = khrId(from.port);
                            const given = wireType(id),
                                needed = port.type === "" ? "" : real(port);
                            if (given && needed && given !== needed && given !== "custom") issue("warn", "type-mismatch", `${title}: ${id} is ${needed}, but its wire brings ${given}`, key);
                            const kept = old?.node !== undefined;
                            const entry = kept ? {
                                ...old,
                                node: place.get(from.node)
                            } : {
                                node: place.get(from.node),
                                socket
                            };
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
                            values[name] = {
                                ...old,
                                ...(raw.types?.[old.type] ? {
                                    type: tables.type(raw.types[old.type])
                                } : {})
                            };
                            continue;
                        }
                        const index = KHR_SIZES[type] ? tables.type({
                            signature: type
                        }) : raw.types?.[old?.type] ? tables.type(raw.types[old.type]) : tables.type({
                            signature: "float"
                        });
                        const fit = value === undefined || value === null ? null : khrFit(value, type);
                        if (value !== undefined && value !== null && !fit) issue("warn", "bad-value", `${title}: ${id} is not a ${type}; its default is written`, key);
                        const asRead = !raw.fresh && khrSame(value, fields.get(field)?.value);
                        if (asRead && (old ? old.node === undefined && !(KHR_SIZES[type] && stored(id) === type) : past.in.some((port) => port.kind === "value" && port.id === id))) repaired.push({
                            key,
                            text: `${title}: ${id} (${type})`
                        });
                        const {
                            node: _node,
                            socket: _socket,
                            value: _value,
                            type: _type,
                            ...rest
                        } = old ?? {};
                        values[name] = {
                            ...rest,
                            type: index,
                            ...(fit ? {
                                value: fit
                            } : {})
                        };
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
                        leads[id] = old ? {
                            ...old,
                            node: place.get(to.node),
                            ...(old.socket !== undefined || socket !== "in" ? {
                                socket
                            } : {})
                        } : {
                            node: place.get(to.node),
                            socket
                        };
                    }

                    for (const port of sockets.out)
                        if (port.kind === "value") types.set(`${key} ${port.id}`, real(port));
                    item.declaration = tables.place("declarations", raw.declaration);
                    for (const [name, table] of [
                            ["configuration", configuration],
                            ["values", values],
                            ["flows", leads]
                        ]) {
                        if (Object.keys(table).length || (khrObject(raw.item[name]) && !Object.keys(raw.item[name]).length)) item[name] = table;
                        else delete item[name];
                    }
                    for (const [name, type] of config) {
                        if (["variable", "variables", "event"].includes(type) && !khrList(configuration[name]?.value).some(Number.isInteger)) issue("warn", "empty-field", `${title}: ${name} names nothing, and glTF refuses a graph with such a node`, key);
                    }
                    const note = {
                        ...(shifted(member) || (arranged && !khrPlace(raw.item)) ? {
                            pos: member.pos
                        } : {}),
                        ...(member.retitled ? {
                            title
                        } : {})
                    };
                    if (Object.keys(note).length) item.extras = {
                        ...item.extras,
                        litegraph: {
                            ...khrExtras(item),
                            ...note
                        }
                    };
                    if (member.disabled || member.bypassed) issue("warn", "mode-left-out", `${title} is off here; glTF has no such state`, key);
                    return item;
                });

                if (repaired.length) issue("info", "repaired", `${repaired.length} input(s) were missing or had another type and are written with the type they need: ${repaired.slice(0, 5).map(({ text }) => text).join(", ")}${repaired.length > 5 ? ", …" : ""}`, repaired[0].key);

                for (const name of KHR_TABLES)
                    if (graph[name] === null || (Array.isArray(graph[name]) && !graph[name].length && !holder)) delete graph[name];
                // `nodes` keeps its place among the keys of the file
                if (holder) graph.nodes = written;
                else Object.assign(graph, {
                    nodes: written
                });
                return {
                    doc,
                    shape,
                    declared: khrList(graph.declarations).slice(before).map((entry) => entry.extension).filter(Boolean)
                };
            }

            /** the type the readers of a variable expect, for a variable that does not exist yet */
            function khrReaderType(key, edges, byKey) {
                for (const {
                        from,
                        to
                    }
                    of edges) {
                    if (from.node !== key || from.port !== "value:value") continue;
                    const {
                        type,
                        properties,
                        raw
                    } = byKey.get(to.node);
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
                const zero = {
                    bool: false,
                    int: 0,
                    float: 0,
                    "*": 0,
                    float2: [0, 0],
                    float3: [0, 0, 0],
                    float4: [0, 0, 0, 0]
                };
                khrOperation("");
                const types = [...khrOperationTable].map(([op, {
                    in: inputs,
                    config
                }]) => {
                    const fields = {};
                    for (const [name, type] of config) {
                        const start = {
                            "int[]": [0, 1],
                            int: 0,
                            bool: false,
                            string: "",
                            variable: "",
                            variables: [],
                            event: ""
                        } [type];
                        fields[name] = {
                            value: KHR_STARTS[name] ?? start,
                            ...(["variable", "variables", "event"].includes(type) || name === "pointer" ? {
                                required: true
                            } : {}),
                            ...(type === "type" ? {
                                choices: Object.keys(KHR_SIZES)
                            } : {}),
                            ...(name === "order" ? {
                                choices: ["xyz", "xzy", "yxz", "yzx", "zxy", "zyx"]
                            } : {})
                        };
                    }
                    if (["flow/sequence", "flow/multiGate"].includes(op)) fields.outputs = {
                        value: ["0", "1"]
                    };
                    for (const port of inputs)
                        if (port.kind === "value") fields[khrValueName(op, port.id)] = {
                            value: KHR_STARTS[port.id] ?? zero[port.type] ?? null
                        };
                    const sockets = khrSockets(op, Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.value])), null, () => null);
                    const category = op.slice(0, op.indexOf("/"));
                    return {
                        type: op,
                        title: op,
                        category,
                        color: KHR_COLORS[category],
                        inputs: sockets.in.length,
                        outputs: sockets.out.length,
                        fields
                    };
                });
                return {
                    litegraph_palette: 1,
                    format: khrInteractivityFormat.id,
                    source: "KHR_interactivity specification: operation names and sockets",
                    types
                };
            }

            export const interopKhrInteractivityExtension = interopFormatExtension(khrInteractivityFormat);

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
            const CU_MODES = {
                ALWAYS: 0,
                NEVER: 2,
                BYPASS: 4
            };

            const cuObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
            const cuCopy = (value) => JSON.parse(JSON.stringify(value));
            const cuList = (value) => (Array.isArray(value) ? value : []);
            /** `[x, y]`, or `{0: x, 1: y}` in files that went through typed arrays */
            const cuPair = (value) => (value && Number.isFinite(value[0]) && Number.isFinite(value[1]) ? [value[0], value[1]] : null);
            const cuType = (type) => (typeof type !== "string" ? (Array.isArray(type) ? "COMBO" : 0) : type === "*" ? 0 : type);
            const cuMax = (values) => values.reduce((most, value) => (Number.isFinite(value) && value > most ? value : most), 0);

            const cuIsNode = (item) => cuObject(item) && typeof item.type === "string" && (typeof item.id === "number" || typeof item.id === "string") && !("position" in item) && !("data" in item);
            const cuIsLink = (link) => (Array.isArray(link) ? link.length >= 5 : cuObject(link) && "origin_id" in link && "target_id" in link);
            const cuIsWorkflow = (value) => cuObject(value) && Array.isArray(value.nodes) && value.nodes.length > 0 && value.nodes.every(cuIsNode) &&
                Array.isArray(value.links) && value.links.every((link) => link === null || cuIsLink(link));
            /** signs of ComfyUI: other programs built on LiteGraph save almost the same file */
            const cuIsOwn = (doc) => cuIsWorkflow(doc) && typeof doc.litegraph_version !== "string" && doc.litegraph_modes === undefined &&
                (cuObject(doc.state) || cuObject(doc.extra?.ds) || !!doc.extra?.frontendVersion || !!doc.definitions?.subgraphs || Array.isArray(doc.models) ||
                    doc.nodes.some((node) => node.cnr_id !== undefined || node.properties?.["Node name for S&R"] !== undefined));

            const cuReadLink = (link) => (Array.isArray(link) ? {
                    id: link[0],
                    from: link[1],
                    output: link[2],
                    to: link[3],
                    input: link[4]
                } :
                {
                    id: link.id,
                    from: link.origin_id,
                    output: link.origin_slot,
                    to: link.target_id,
                    input: link.target_slot
                });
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
                for (const names of [own, full])
                    if (names.length === values.length && new Set(names).size === names.length) return names;
                if (["Note", "MarkdownNote"].includes(item.type) && values.length === 1) return ["text"];
                return values.map((_value, i) => `value ${i + 1}`);
            }
            const cuAfter = (name) => `${name}: afterwards`;

            function cuSettings(item, names) {
                if (names === null) return cuCopy(item.widgets_values);
                return Object.fromEntries(cuList(item.widgets_values).map((value, i) => [names[i], value === undefined ? null : cuCopy(value)]));
            }

            const cuPorts = (item, wired = new Set()) => [
                ["in", item.inputs],
                ["out", item.outputs]
            ].flatMap(([dir, slots]) => cuList(slots).flatMap((slot, i) =>
                (!cuObject(slot) || (dir === "in" && slot.widget && !wired.has(String(i))) ? [] : [{
                    key: String(i),
                    dir,
                    name: String(slot.label ?? slot.localized_name ?? slot.name ?? ""),
                    type: cuType(slot.type)
                }])));

            // ---- a server's list of nodes ----

            const cuIsInfo = (value) => cuObject(value) && Object.values(value).length > 0 &&
                Object.values(value).every((info) => cuObject(info) && cuObject(info.input) && Array.isArray(info.output) && typeof info.name === "string");

            /** one input of `/object_info`: `[type, options]`, where the type of a choice may be the list itself */
            function cuInput(name, spec, required) {
                const [type, options] = Array.isArray(spec) ? [spec[0], cuObject(spec[1]) ? spec[1] : {}] : [spec, {}];
                const choices = Array.isArray(type) ? type : type === "COMBO" ? cuList(options.options) : null;
                return {
                    name,
                    required,
                    options,
                    choices: choices?.filter((entry) => ["string", "number", "boolean"].includes(typeof entry)) ?? null,
                    type: choices ? "COMBO" : String(type),
                    socket: !!options.forceInput || (!choices && !CU_VALUES.has(type))
                };
            }

            /** `/object_info` as a palette. Types that cannot be made correctly from it are left out, with the reason. */
            function cuPalette(infos) {
                const made = new Set(Object.values(infos).flatMap((info) => info.output.map((type) => (Array.isArray(type) ? "COMBO" : String(type)))).flatMap((type) => type.split(",")));
                const types = [],
                    problems = [];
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
                    for (const {
                            name,
                            options,
                            choices,
                            type: kind
                        }
                        of inputs.filter((input) => !input.socket)) {
                        const value = options.default ?? (choices ? choices[0] : {
                            INT: 0,
                            FLOAT: 0,
                            BOOLEAN: false,
                            STRING: ""
                        } [kind]) ?? "";
                        fields[name] = {
                            value,
                            ...(choices?.length ? {
                                choices
                            } : {})
                        };
                        const after = options.control_after_generate ?? (kind === "INT" && /^(noise_)?seed$/.test(name));
                        if (after) fields[cuAfter(name)] = {
                            value: CU_AFTER.includes(after) ? after : "randomize",
                            choices: CU_AFTER
                        };
                        if (after && choices) fields[`${name}: filter`] = {
                            value: ""
                        };
                        if (CU_UPLOADS.some((key) => options[key])) fields[`${name}: upload`] = {
                            value: "image"
                        };
                    }
                    const slots = [...inputs.filter((input) => input.socket).map((input, i) => ({
                            key: String(i),
                            dir: "in",
                            name: input.name,
                            type: cuType(input.type),
                            ...(input.required ? {
                                required: true
                            } : {})
                        })),
                        ...info.output.map((output, i) => ({
                            key: String(i),
                            dir: "out",
                            name: String(cuList(info.output_name)[i] || (Array.isArray(output) ? "COMBO" : output)),
                            type: cuType(output)
                        }))
                    ];
                    types.push({
                        type,
                        title: info.display_name || type,
                        category: info.category || "other",
                        description: String(info.description ?? "").slice(0, 300),
                        ...(typeof info.python_module === "string" ? {
                            module: info.python_module
                        } : {}),
                        inputs: slots.filter((slot) => slot.dir === "in").length,
                        outputs: info.output.length,
                        fields,
                        slots,
                        ...(info.deprecated ? {
                            hidden: true
                        } : {})
                    });
                }
                return {
                    litegraph_palette: 1,
                    format: "comfyui",
                    sources: [{
                        name: "ComfyUI /object_info",
                        version: "",
                        license: "see each package"
                    }],
                    types,
                    problems
                };
            }

            export const comfyUIFormat = {
                id: "comfyui",
                title: "ComfyUI",
                color: "#2f6fdb",
                support: {
                    import: 2,
                    export: 2
                },
                /** LiteGraph opens these files itself: dropped on a normal canvas they are not caught */
                native: true,
                hint: "The nodes of your own ComfyUI: open its address with /object_info at the end, save that page as a file, and load it here.",

                newKey(key, taken) {
                    if (key.startsWith("group:"))
                        for (let i = 1;; i++)
                            if (!taken.has(`group:${i}`)) return `group:${i}`;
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
                    for (const slot of entry.slots ?? [])
                        if (slot.required && slot.dir === "in" && !wired(slot.name)) problems.push({
                            code: "empty-input",
                            message: `nothing is wired to ${slot.name}`
                        });
                    for (const [name, field] of Object.entries(entry.fields)) {
                        if (field.choices && item[name] !== undefined && !field.choices.includes(item[name]) && !wired(name)) problems.push({
                            code: "unknown-choice",
                            message: `${name} is ${JSON.stringify(item[name])}, which this ComfyUI does not offer`
                        });
                    }
                    return problems;
                },

                create(entry, {
                    key,
                    nodes,
                    groups,
                    like
                }) {
                    const names = Object.keys(entry.fields);
                    const properties = Object.fromEntries(names.map((name) => [name, cuCopy(entry.fields[name].value ?? null)]));
                    const slots = (dir) => (entry.slots ?? []).filter((slot) => slot.dir === dir);
                    const near = like(groups[0] ?? nodes[0]);
                    const size = [CU_WIDTH, Math.max(slots("in").length, slots("out").length, 1) * 20 + names.length * 24 + 10];
                    const type = (slot) => slot.type || "*";
                    const item = {
                        id: Number(key),
                        type: entry.type,
                        pos: near.pos,
                        size,
                        flags: {},
                        order: 0,
                        mode: CU_MODES.ALWAYS,
                        inputs: slots("in").map((slot) => ({
                            name: slot.name,
                            type: type(slot),
                            link: null
                        })),
                        outputs: slots("out").map((slot) => ({
                            name: slot.name,
                            type: type(slot),
                            links: []
                        })),
                        properties: CU_VIRTUAL.has(entry.type) ? {} : {
                            "Node name for S&R": entry.type
                        },
                        widgets_values: Object.values(properties)
                    };
                    return {
                        key,
                        type: entry.type,
                        title: entry.title,
                        near,
                        pos: near.pos,
                        size,
                        ports: cuPorts(item),
                        properties,
                        raw: {
                            seq: 1e9 + Number(key),
                            item,
                            names
                        }
                    };
                },

                parse(_text, json, {
                    issue,
                    keepSecrets,
                    lookup
                }) {
                    if (json === undefined) throw new Error("the text is not valid JSON");
                    const doc = cuCopy(json);
                    const found = Interop._find(doc, cuIsWorkflow);
                    if (!found) throw new Error("there are no nodes and links in the text");
                    const {
                        path,
                        graph,
                        more
                    } = found;
                    const {
                        nodes,
                        links
                    } = graph;
                    const foreign = {
                        nodes: [],
                        edges: [],
                        groups: []
                    };
                    const secrets = [],
                        loose = [],
                        unnamed = new Set(),
                        strange = new Set();
                    const definitions = new Map(cuDefinitions(graph).map((definition) => [definition.id, definition]));
                    const items = new Map(nodes.map((item) => [String(item.id), item]));
                    const wires = new Map([...items.keys()].map((key) => [key, []]));

                    links.forEach((link, seq) => {
                        const {
                            from,
                            output,
                            to,
                            input
                        } = link ? cuReadLink(link) : {};
                        const [source, target] = [items.get(String(from)), items.get(String(to))];
                        if (!source?.outputs?.[output] || !target?.inputs?.[input] || source === target) return void loose.push({
                            seq,
                            link
                        });
                        // an input holds one link: the one it names, when a damaged file lists two
                        const held = wires.get(String(to));
                        if (held.some((other) => other.to === String(input))) return void loose.push({
                            seq,
                            link
                        });
                        held.push({
                            seq,
                            link,
                            source: String(from),
                            from: String(output),
                            to: String(input)
                        });
                        foreign.edges.push({
                            from: {
                                node: String(from),
                                port: String(output)
                            },
                            to: {
                                node: String(to),
                                port: String(input)
                            }
                        });
                    });

                    const listed = Interop.paletteTypes("comfyui").some((entry) => !entry.sample && !CU_VIRTUAL.has(entry.type));
                    const box = [Infinity, Infinity, -Infinity, -Infinity];
                    let low = 0,
                        unplaced = 0;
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
                        foreign.nodes.push({
                            key,
                            type: item.type,
                            title: String(item.title || definition?.name || entry?.title || item.type),
                            pos,
                            ...(size ? {
                                size
                            } : {}),
                            ...(typeof item.color === "string" ? {
                                color: item.color
                            } : {}),
                            ports: cuPorts(item, new Set(incoming.map((wire) => wire.to))),
                            properties,
                            disabled: item.mode === CU_MODES.NEVER,
                            bypassed: item.mode === CU_MODES.BYPASS,
                            raw: {
                                seq,
                                item,
                                names,
                                ...(incoming.length ? {
                                    wires: incoming
                                } : {}),
                                ...(needed.length ? {
                                    definitions: cuCopy(needed)
                                } : {})
                            }
                        });
                    });
                    cuList(graph.groups).forEach((group, seq) => {
                        const bounding = cuList(group?.bounding);
                        if (bounding.length !== 4 || !bounding.every(Number.isFinite)) return;
                        foreign.groups.push({
                            key: `group:${seq + 1}`,
                            title: String(group.title ?? ""),
                            bounding: [...bounding],
                            ...(typeof group.color === "string" ? {
                                color: group.color
                            } : {}),
                            raw: {
                                seq,
                                group
                            }
                        });
                    });

                    const bends = cuList(graph.reroutes ?? graph.extra?.reroutes).length;
                    const floating = cuList(graph.floatingLinks ?? graph.extra?.floatingLinks).length;
                    graph.nodes = null;
                    graph.links = null;
                    const groupsRead = foreign.groups.length;
                    if (groupsRead) graph.groups = cuList(graph.groups).map((group, seq) => (foreign.groups.some((entry) => entry.raw.seq === seq) ? null : group));
                    foreign.groups.unshift({
                        key: "file",
                        title: "ComfyUI workflow",
                        color: "#888",
                        bounding: [box[0] - 40, box[1] - 90, box[2] - box[0] + 80, box[3] - box[1] + 130],
                        raw: {
                            path,
                            doc,
                            ...(loose.length ? {
                                loose
                            } : {})
                        }
                    });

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

                write(foreign, {
                    issue,
                    lookup
                }) {
                    const files = foreign.groups.filter((group) => group.raw?.doc);
                    const [file] = files;
                    if (files.length > 1) issue("warn", "several-files", `${files.length} files are written as one, with the rest of ${file.title}`);
                    const {
                        doc,
                        path,
                        loose = []
                    } = file ? cuCopy(file.raw) : {
                        path: null,
                        doc: {
                            last_node_id: 0,
                            last_link_id: 0,
                            nodes: null,
                            links: null,
                            groups: [],
                            config: {},
                            extra: {},
                            version: 0.4
                        }
                    };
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
                    const kept = [],
                        fresh = [];
                    for (const edge of foreign.edges) {
                        const target = byKey.get(edge.to.node);
                        const old = isCopy(target) || isCopy(byKey.get(edge.from.node)) ? null :
                            cuList(target.raw.wires).find((wire) => wire.source === edge.from.node && wire.from === edge.from.port && wire.to === edge.to.port);
                        if (old) kept.push({
                            ...old,
                            edge
                        });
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
                        return {
                            edge,
                            link: first ? {
                                id,
                                origin_id: source.id,
                                origin_slot: output,
                                target_id: target.id,
                                target_slot: input,
                                type
                            } : [id, source.id, output, target.id, input, type]
                        };
                    });
                    const links = [...oldLinks, ...newLinks].map((entry) => entry.link);
                    const numbers = new Set(links.filter(Boolean).map((link) => cuReadLink(link).id));
                    const looseIds = new Set(loose.filter((entry) => entry.link).map((entry) => cuReadLink(entry.link).id));

                    const incoming = new Map(),
                        outgoing = new Map();
                    for (const {
                            edge,
                            link
                        }
                        of [...oldLinks, ...newLinks]) {
                        if (!edge) continue;
                        const {
                            id
                        } = cuReadLink(link);
                        incoming.set(`${edge.to.node} ${edge.to.port}`, id);
                        const from = `${edge.from.node} ${edge.from.port}`;
                        outgoing.set(from, [...(outgoing.get(from) ?? []), id]);
                    }
                    const definitions = new Map(cuDefinitions(graph).map((definition) => [definition.id, definition]));
                    for (const member of members) {
                        const item = written.get(member.key);
                        const {
                            names
                        } = member.raw;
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
                            else if (names.includes(name))(Array.isArray(item.widgets_values) ? item.widgets_values : (item.widgets_values = []))[names.indexOf(name)] = value;
                            else issue("info", "setting-left-out", `${member.title}: ${name} is not a value of this node and is not written`, member.key);
                        }
                        const secret = Object.entries(member.properties).filter(([name, value]) => typeof value === "string" && value && Interop._isSecret(name)).map(([name]) => name);
                        if (secret.length) issue("warn", "secrets-included", `${member.title}: the text contains credentials (${secret.join(", ")}): look before you share it`, member.key);
                        for (const definition of cuList(member.raw.definitions))
                            if (!definitions.has(definition.id)) definitions.set(definition.id, definition);
                        const entry = lookup?.(item.type);
                        const wired = (name) => cuList(item.inputs).some((input) => input?.name === name && input.link != null);
                        for (const {
                                code,
                                message
                            }
                            of entry ? comfyUIFormat.check(member.properties, entry, null, lookup, wired) : []) issue("warn", code, `${member.title}: ${message}`, member.key);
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
                    if (definitions.size > cuDefinitions(graph).length) graph.definitions = {
                        ...graph.definitions,
                        subgraphs: [...definitions.values()]
                    };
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

            /** The formats this module brings, in the order dialogs list them. */
            export const INTEROP_EXTENSIONS = [interopUnrealExtension, interopNodeRedExtension, interopReactFlowExtension, interopLangflowExtension, interopFlowiseExtension,
                interopReteExtension, interopDrawflowExtension, interopBaklavaExtension, interopJsonCanvasExtension, interopN8nExtension, interopFbpExtension, interopKhrInteractivityExtension, interopComfyUIExtension
            ];

            /**
             * Registers the shared extension and the formats. Nothing is registered by loading the module.
             * @param {{only?: string[], except?: string[], canvas?: object}} [options] format ids ("unreal",
             *   "node-red", "react-flow", "langflow", "flowise", "rete", "drawflow", "baklava", "json-canvas",
             *   "n8n", "fbp", "khr-interactivity", "comfyui"); unknown ids throw
             * @returns {string[]} the ids of the formats registered by this call
             */
            export function registerInterop({
                only = null,
                except = [],
                canvas = null
            } = {}) {
                const prefix = `${interopExtension.name}.`;
                const ids = INTEROP_EXTENSIONS.map((def) => def.name.slice(prefix.length));
                const unknown = [...(only ?? []), ...except].filter((id) => !ids.includes(id));
                if (unknown.length) throw new RangeError(`registerInterop: unknown format ${unknown.join(", ")}`);
                if (!LiteGraph.extensions.has(interopExtension.name)) LiteGraph.registerExtension(interopExtension);
                const registered = [];
                INTEROP_EXTENSIONS.forEach((def, i) => {
                    if ((only && !only.includes(ids[i])) || except.includes(ids[i]) || LiteGraph.extensions.has(def.name)) return;
                    LiteGraph.registerExtension(def);
                    registered.push(ids[i]);
                });
                if (canvas) LiteGraph.extensions.attachCanvas(canvas);
                return registered;
            }