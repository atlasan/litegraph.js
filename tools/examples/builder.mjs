// Demo builder: authors an editor example in code with one visual language, then serializes it the
// way the editor saves a workflow. Used by tools/examples/build-examples.mjs.
//
// A demo reads left to right: a header note on top says what it shows and what to click; titled
// sections hold the nodes of one role (controls, logic, results); node colors follow that role.
//
//   const b = new DemoBuilder(LiteGraph, LGraph, { execution: 'ancestors' });
//   b.note('What this shows, then what to click.');
//   const knob = b.node('widget/knob', [0, 0], { title: 'Speed', props: { min: 0, max: 8, value: 2 }, role: 'input' });
//   const watch = b.node('basic/watch', [260, 0], { title: 'Speed now', role: 'output' });
//   b.link(knob, 0, watch, 0);
//   b.section('1 · Controls', [knob], { role: 'input' });
//   const json = b.build();

/** Node and section colors per role (LGraphCanvas.node_colors values, so the color menu recognizes them). */
export const ROLES = {
    input: 'green', // controls a user touches
    source: 'cyan', // values that come from time, randomness, devices, files
    logic: 'pale_blue', // calculation and decisions
    event: 'purple', // event routing: sequences, branches, timers, loops
    state: 'brown', // things that remember: counters, stores, variables
    output: 'yellow', // results to look at
    io: 'red', // the outside world: audio, MIDI, network, DOM
    neutral: 'black',
};

const NOTE_FONT = 16;
const SECTION_FONT = 18;
const CHAR = 0.53; // average glyph width as a fraction of the font size (Arial)

/** Estimated height of `text` wrapped into `width` at `font` px, as the canvas wraps group titles. */
export function wrappedHeight(text, width, font) {
    const perLine = Math.max(8, Math.floor((width - 8) / (font * CHAR)));
    let lines = 0;
    let line = 0;
    for (const word of String(text).trim().split(/\s+/)) {
        if (line && line + 1 + word.length > perLine) {
            lines++; line = word.length;
        } else line += (line ? 1 : 0) + word.length;
    }
    if (line) lines++;
    return Math.max(1, lines) * font;
}

export class DemoBuilder {
    constructor(LiteGraph, LGraph, { execution = 'ancestors', origin = [40, 40], width = null } = {}) {
        this.LiteGraph = LiteGraph;
        this.graph = new LGraph();
        this.execution = execution;
        this.origin = origin;
        this.width = width; // header note width; defaults to the content width
        this.nodes = [];
        this.sections = [];
        this.notes = [];
        this.top = 0; // content starts below the header note
        this.graph.executionModel = execution;
    }

    _color(role) {
        const palette = this.LiteGraph.LGraphCanvas.node_colors;
        return palette[ROLES[role] ?? role] ?? null;
    }

    /**
     * Adds a node at `pos` (content coordinates: the builder moves everything below the header).
     * opts: title, props (set through setProperty), size (grown to computeSize), role (color),
     * mode, collapsed, setup(node) for anything else.
     */
    node(type, pos, opts = {}) {
        const node = this.LiteGraph.createNode(type);
        if (!node) throw new Error(`unknown node type ${type}`);
        if (opts.title) node.title = opts.title;
        this.graph.add(node);
        for (const [key, value] of Object.entries(opts.props ?? {})) {
            if (typeof node.setProperty === 'function') node.setProperty(key, value);
            else node.properties[key] = value;
        }
        opts.setup?.(node);
        const color = opts.role ? this._color(opts.role) : null;
        if (color) {
            node.color = color.color; node.bgcolor = color.bgcolor;
        }
        if (opts.mode != null) node.mode = opts.mode;
        const min = node.computeSize();
        const want = opts.size ?? node.size;
        // wide enough for the title (the canvas cuts a longer title with an ellipsis)
        const titleWidth = Math.ceil(String(node.getTitle?.() ?? node.title ?? '').length * 7.4 + 48);
        node.size = [Math.max(Math.ceil(min[0]), want[0], opts.minWidth ?? 0, titleWidth), Math.max(Math.ceil(min[1]), want[1])];
        if (pos.col != null) {
            node.pos = [0, pos.y]; node._demoCol = pos.col; node._demoDx = pos.dx ?? 0; node._demoSpan = pos.span;
        } else node.pos = [pos[0], pos[1]];
        if (opts.collapsed) node.flags.collapsed = true;
        this.nodes.push(node);
        return node;
    }

    _slot(node, slot, output) {
        if (typeof slot === 'number') return slot;
        let index = output ? node.findOutputSlot(slot) : node.findInputSlot(slot);
        if (index < 0) {
            // an optional slot the node offers (onGetInputs / onGetOutputs) is added on first use
            const offered = (output ? node.onGetOutputs?.() : node.onGetInputs?.()) ?? [];
            const entry = offered.find((e) => e?.[0] === slot);
            if (entry) {
                if (output) node.addOutput(entry[0], entry[1], entry[2]); else node.addInput(entry[0], entry[1], entry[2]);
                index = output ? node.findOutputSlot(slot) : node.findInputSlot(slot);
            }
        }
        if (index < 0) throw new Error(`${node.type} has no ${output ? 'output' : 'input'} "${slot}"`);
        return index;
    }

    /** Links an output to an input, by index or by name; throws when the link is refused. */
    link(from, out, to, inp) {
        const o = this._slot(from, out, true);
        const i = this._slot(to, inp, false);
        const slot = from.outputs[o];
        if (this.LiteGraph.ExecutionEngine.isEventType(slot.type) && slot.links?.length) {
            throw new Error(`${from.type} event output "${slot.name}" is already linked: the editor keeps one link per event output, fan out with a Sequence`);
        }
        const link = from.connect(o, to, i);
        if (!link) throw new Error(`cannot link ${from.type}[${out}] to ${to.type}[${inp}]`);
        return link;
    }

    /**
     * A position in column `col` (0, 1, 2 …) at height `y`: build() sets each column's x from the
     * widest node of the column before it, so wide titles never push nodes into each other.
     * `dx` shifts one node inside its column.
     */
    at(col, y, dx = 0, { span = false } = {}) {
        return { col, y, dx, span };
    }

    /** Links an event output to the target's onTrigger input and sets the target to ON_TRIGGER. */
    trigger(from, out, to) {
        const slot = to.addOnTriggerInput();
        to.mode = this.LiteGraph.ON_TRIGGER;
        return this.link(from, out, to, slot);
    }

    /** Several nodes in a column from `pos`, `gap` apart (top to bottom); returns them. */
    column(pos, gap, items) {
        return items.map(([type, opts], i) => this.node(type, pos.col != null ? this.at(pos.col, pos.y + i * gap, pos.dx) : [pos[0], pos[1] + i * gap], opts));
    }

    /** The header note: a wide text group above the content. */
    note(text, opts = {}) {
        this.notes.push({ text, header: true, ...opts });
        return this;
    }

    /** A small text group inside the content (a tip next to some nodes). */
    tip(text, pos, width, opts = {}) {
        this.notes.push({ text, pos, width, ...opts });
        return this;
    }

    /** A titled box around `nodes` (and optional extra points), colored by role. */
    section(title, nodes, opts = {}) {
        this.sections.push({ title, nodes, ...opts });
        return this;
    }

    _bounds(nodes) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        const titleH = this.LiteGraph.NODE_TITLE_HEIGHT;
        for (const node of nodes) {
            const h = node.flags?.collapsed ? 0 : node.size[1];
            const w = node.flags?.collapsed ? (node._collapsed_width ?? 120) : node.size[0];
            x0 = Math.min(x0, node.pos[0]); y0 = Math.min(y0, node.pos[1] - titleH);
            x1 = Math.max(x1, node.pos[0] + w); y1 = Math.max(y1, node.pos[1] + h);
        }
        return [x0, y0, x1, y1];
    }

    _addGroup(title, bounding, color, font) {
        const group = new this.LiteGraph.LGraphGroup(title);
        group.font_size = font;
        group.color = color;
        group._bounding.set(bounding.map(Math.round));
        this.graph.add(group);
        return group;
    }

    /** Lays out the notes and sections, applies the model's node modes and returns the saved document. */
    build() {
        const pad = 14;
        // slots added after creation (trigger inputs, sequence outputs) can grow a node
        for (const node of this.nodes) {
            const min = node.computeSize();
            node.size = [Math.max(node.size[0], Math.ceil(min[0])), Math.max(node.size[1], Math.ceil(min[1]))];
        }
        // resolve column positions
        const cols = new Map();
        for (const node of this.nodes) if (node._demoCol != null && !node._demoSpan) cols.set(node._demoCol, Math.max(cols.get(node._demoCol) ?? 0, node.size[0] + node._demoDx));
        const colX = new Map();
        let x = 0;
        for (const c of [...cols.keys()].sort((a, b) => a - b)) {
            colX.set(c, x);
            x += cols.get(c) + (this.columnGap?.[c] ?? this.colGap ?? 70);
        }
        for (const node of this.nodes) {
            if (node._demoCol == null) continue;
            node.pos = [colX.get(node._demoCol) + node._demoDx, node.pos[1]];
            delete node._demoCol; delete node._demoDx; delete node._demoSpan;
        }
        // overlapping nodes are an authoring mistake: report them (title bar included)
        const titleH = this.LiteGraph.NODE_TITLE_HEIGHT;
        this.warnings = [];
        for (let i = 0; i < this.nodes.length; i++) {
            for (let j = i + 1; j < this.nodes.length; j++) {
                const a = this.nodes[i], c = this.nodes[j];
                if (a.pos[0] < c.pos[0] + c.size[0] + 10 && c.pos[0] < a.pos[0] + a.size[0] + 10
                    && a.pos[1] - titleH < c.pos[1] + c.size[1] + 10 && c.pos[1] - titleH < a.pos[1] + a.size[1] + 10) {
                    this.warnings.push(`overlap: "${a.title}" ${[...a.pos]}+${[...a.size]} and "${c.title}" ${[...c.pos]}+${[...c.size]}`);
                }
            }
        }
        // section boxes first, around their nodes
        const boxes = this.sections.map((s) => {
            const [x0, y0, x1, y1] = this._bounds(s.nodes);
            // a long title may widen the box a little (into the column gap), otherwise it wraps
            const w = Math.max(x1 - x0 + pad * 2, s.minWidth ?? 0, Math.min(x1 - x0 + pad * 2 + 30, String(s.title).length * (s.font ?? SECTION_FONT) * CHAR + 16));
            const titleH = wrappedHeight(s.title, w, s.font ?? SECTION_FONT) + 12;
            return { s, rect: [x0 - pad, y0 - pad - titleH, w, y1 - y0 + pad * 2 + titleH + (s.extraBottom ?? 0)] };
        });
        for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
                const [ax, ay, aw, ah] = boxes[i].rect, [cx, cy, cw, ch] = boxes[j].rect;
                const nested = (ax <= cx && ay <= cy && ax + aw >= cx + cw && ay + ah >= cy + ch) || (cx <= ax && cy <= ay && cx + cw >= ax + aw && cy + ch >= ay + ah);
                if (!nested && ax < cx + cw && cx < ax + aw && ay < cy + ch && cy < ay + ah) this.warnings.push(`sections overlap: "${boxes[i].s.title}" and "${boxes[j].s.title}"`);
            }
        }
        const all = this._bounds(this.nodes);
        let left = all[0], top = all[1], right = all[2];
        for (const { rect } of boxes) {
            left = Math.min(left, rect[0]); top = Math.min(top, rect[1]); right = Math.max(right, rect[0] + rect[2]);
        }
        for (const n of this.notes) if (n.pos) {
            left = Math.min(left, n.pos[0]); right = Math.max(right, n.pos[0] + n.width); top = Math.min(top, n.pos[1]);
        }
        // the editor opens a demo framed whole; past about 1700 × 1100 the fit drops below the
        // 60 % zoom where nodes are drawn as overview shapes
        const bottom = Math.max(all[3], ...boxes.map(({ rect }) => rect[1] + rect[3]));
        if (right - left > 1700 || bottom - top > 1000) this.warnings.push(`large: ${Math.round(right - left)} × ${Math.round(bottom - top)}`);
        // header note height, then shift everything so the header sits at the origin
        const width = this.width ?? Math.max(520, right - left);
        let headerH = 0;
        const headers = this.notes.filter((n) => n.header);
        for (const n of headers) headerH += wrappedHeight(n.text, width, n.font ?? NOTE_FONT) + (n.font ?? NOTE_FONT) + 18 + 10;
        const dx = this.origin[0] - left;
        const dy = this.origin[1] + headerH + 20 - top;
        for (const node of this.nodes) node.pos = [Math.round(node.pos[0] + dx), Math.round(node.pos[1] + dy)];
        let y = this.origin[1];
        for (const n of headers) {
            const h = wrappedHeight(n.text, width, n.font ?? NOTE_FONT) + (n.font ?? NOTE_FONT) + 18;
            this._addGroup(n.text, [this.origin[0], y, width, h], this._color(n.role ?? 'pale_blue').groupcolor, n.font ?? NOTE_FONT);
            y += h + 10;
        }
        for (const { s, rect } of boxes) {
            this._addGroup(s.title, [rect[0] + dx, rect[1] + dy, rect[2], rect[3]], this._color(s.role ?? 'neutral').groupcolor, s.font ?? SECTION_FONT);
        }
        for (const n of this.notes.filter((t) => !t.header)) {
            const h = wrappedHeight(n.text, n.width, n.font ?? 14) + 14;
            this._addGroup(n.text, [n.pos[0] + dx, n.pos[1] + dy, n.width, h], this._color(n.role ?? 'black').groupcolor, n.font ?? 14);
        }
        this.graph.applyExecutionModelModes();
        const data = this.graph.serialize();
        data.config = { ...(data.config ?? {}), align_to_grid: true, links_ontop: false, execution: this.execution };
        return data;
    }
}
