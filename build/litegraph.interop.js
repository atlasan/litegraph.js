import { LiteGraph, LinkConnector, SubgraphDefs } from "./litegraph.js";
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
 * Text from outside is untrusted: it is bounded, validated by the graph loader with only the
 * format's node type allowed, never evaluated and never rendered as HTML.
 */

const INTEROP_KEEP_SECRETS = "LiteGraph.Interop.KeepSecrets";
const INTEROP_PASTE = "LiteGraph.Interop.PasteDetection";
const INTEROP_COPY = "LiteGraph.Interop.CopyToSystemClipboard";
const INTEROP_DROP = "LiteGraph.Interop.FileDrop";
const INTEROP_PASTE_WAIT = 500; // ms for the browser's paste event before our own clipboard is pasted
const INTEROP_TYPE = "interop/";
const INTEROP_LIKELY = 0.5; // the least detection score that counts as recognised
const INTEROP_MAX_ISSUES = 200;
const INTEROP_BODY_TEXT = 4000; // characters of a note that are looked at to show it
const INTEROP_BODY_LINE = 16;
const INTEROP_BODY_SCALE = 0.4; // below this zoom a note's text is not drawn
const INTEROP_SECRET = /(^token|api[-_]?key|password|passwd|secret|(access|auth|bearer|refresh)[-_]?token|private[-_]?key|credentials?)$/i;

const interopFormats = new Map();
const interopPanels = new WeakMap();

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
            if (!info.size) this.setSize(this.computeSize());
        }

        onSerialize(o) {
            o.interop = LiteGraph.cloneObject(this.interop);
        }

        /** the text of a note or card, plain, in the space under the slots */
        onDrawForeground(ctx, canvas) {
            const {
                body
            } = this.interop;
            const text = body && this.properties?.[body];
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
            mode: node.disabled ? LiteGraph.NEVER : LiteGraph.ALWAYS,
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
        return () => {
            if (interopFormats.get(entry.id) === entry) interopFormats.delete(entry.id);
        };
    },

    /** @returns {Array<{id: string, title: string, support: {import: number, export: number}}>} */
    formats() {
        return interopSorted().map(({
            id,
            title,
            support
        }) => ({
            id,
            title,
            support: {
                ...support
            }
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

    /** empties text fields whose name says they hold a credential, at any depth; adds their names to `found` */
    _dropSecrets(value, found = []) {
        if (Array.isArray(value)) value.forEach((entry) => Interop._dropSecrets(entry, found));
        else if (interopPlain(value)) {
            for (const [key, entry] of Object.entries(value)) {
                if (typeof entry === "string" && entry && INTEROP_SECRET.test(key)) {
                    value[key] = "";
                    found.push(key);
                } else Interop._dropSecrets(entry, found);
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
        keepSecrets = !!LiteGraph.settings?.get(INTEROP_KEEP_SECRETS)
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
                limits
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
     * Writes nodes of a format back to its text.
     * @param {LGraph} graph
     * @param {{format: string, nodes?: LGraphNode[], groups?: LGraphGroup[]}} options - default: the whole graph
     * @returns {{ok: boolean, text: string, issues: object[]}}
     */
    write(graph, {
        format: id,
        nodes = graph._nodes,
        groups = graph._groups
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
        try {
            return {
                ok: true,
                text: format.write(foreign, {
                    issue: report
                }),
                issues
            };
        } catch (error) {
            return fail("not-written", `${format.title}: ${error.message}`);
        }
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

/** LiteGraph's own copy: also on the system clipboard, so the newest copy is what Ctrl+V finds */
function interopCopied(canvas, fragment) {
    if (!fragment.nodes.length && !fragment.groups.length) return;
    const outdated = interopClipboard.seen;
    interopClipboard.stale = outdated; // until the text is known to be on the clipboard
    if (!LiteGraph.settings.get(INTEROP_COPY)) return;
    const text = JSON.stringify(fragment);
    interopWriteClipboard(canvas, text).then((written) => {
        if (!written) return;
        interopClipboard.own = text;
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
    if (canvas.read_only || !LiteGraph.settings.get(INTEROP_DROP) || !Interop.detect(text).length) return;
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
    const groups = selected.length ? [...(canvas._selected_items ?? [])].filter((item) => item instanceof LiteGraph.LGraphGroup) : graph._groups;
    const result = Interop.write(graph, {
        format: id,
        nodes: selected.length ? selected : graph._nodes,
        groups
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

/** Shows what the other editor stored for a node, as text. */
export function showInteropSource(canvas, node) {
    const panel = interopPanel(canvas, "Original data", "interop-source-panel");
    if (!panel) return null;
    panel.addNote(`${node.interop.type} · ${node.interop.key}`);
    const {
        raw
    } = node.interop;
    const area = interopTextArea(panel, typeof raw === "string" ? raw : JSON.stringify(raw?.item ?? {
        ...(raw?.data ?? raw),
        ...node.properties
    }, null, 2), true);
    interopCopyButton(panel, area);
    return panel;
}

const isInteropNode = (node) => typeof node?.type === "string" && node.type.startsWith(INTEROP_TYPE) && interopPlain(node.interop);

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
            id: INTEROP_DROP,
            name: "Dropped files may be graphs of other editors",
            default: true,
            type: "boolean",
            tooltip: "On: a dropped .json, .txt or .canvas file with a graph of another editor opens a dialog to add it or replace the graph. Off: such files are treated like any other."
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
 * - Tabs and subflow definitions are laid out below each other, each in a group.
 * - A subflow's own inputs, outputs and status are small nodes inside its group.
 * - Configuration nodes have no place in Node-RED; they get a row of their own.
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

const noderedPlaced = (item) => typeof item.x === "number" && typeof item.y === "number";
const noderedObject = (item) => !!item && typeof item === "object" && !Array.isArray(item) && typeof item.id === "string" && typeof item.type === "string";
const noderedCopy = (value) => JSON.parse(JSON.stringify(value));
const noderedList = (value) => (Array.isArray(value) ? value : []);

/** removes credentials from one object; returns the names of what was removed */
function noderedDropSecrets(item) {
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
    Interop._dropSecrets(item, removed); // nodes of others may hold a key in a plain field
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

        parse(_text, json, {
            issue,
            keepSecrets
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
                    const removed = noderedDropSecrets(item);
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
                    const placed = noderedPlaced(item);
                    const ports = [];
                    if (placed) {
                        let inputs = wired.has(item.id) || NODERED_ONE_INPUT.has(item.type) ? 1 : 0;
                        if (definition) inputs = noderedList(definition.in).length ? 1 : 0;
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
                        pos: placed ? place(item) : [(configs % 5) * 180, nextY + Math.floor(configs++/ 5) * 60], ports, properties, disabled: item.d === true,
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
                    if (guessed) issue("info", "guessed-inputs", `${guessed} node(s) have no incoming wire, and Node-RED text does not say if they have an input: shown with one`);
                    if (configs) issue("info", "config-nodes", `${configs} configuration node(s) are shown below the flows`);
                    if (subflows.size) issue("info", "subflows", `${subflows.size} subflow definition(s) are shown as groups, not as LiteGraph subgraphs`);
                    if (secrets.length) issue("warn", "secrets-removed", `Credentials were removed from ${secrets.join(", ")} (LiteGraph.Interop.KeepSecrets)`);
                    return foreign;
                },

                write(foreign, {
                    issue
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
                        if (typeof data.x === "number" && moved(node)) Object.assign(item, center(node));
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
                    written.sort((a, b) => a.seq - b.seq);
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

            /** The formats this module brings, in the order dialogs list them. */
            export const INTEROP_EXTENSIONS = [interopUnrealExtension, interopNodeRedExtension, interopReactFlowExtension, interopLangflowExtension, interopFlowiseExtension,
                interopReteExtension, interopDrawflowExtension, interopBaklavaExtension, interopJsonCanvasExtension, interopN8nExtension
            ];

            /**
             * Registers the shared extension and the formats. Nothing is registered by loading the module.
             * @param {{only?: string[], except?: string[], canvas?: object}} [options] format ids ("unreal",
             *   "node-red", "react-flow", "langflow", "flowise", "rete", "drawflow", "baklava", "json-canvas",
             *   "n8n"); unknown ids throw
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