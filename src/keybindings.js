/**
 * Key combinations mapped to command ids, in three layers:
 * - defaults: added by core and extensions (`add`), later additions win, removable by disposer;
 * - user bindings (`setUserBinding`), which override defaults;
 * - user unbindings (`unsetDefault`), which hide one default without replacing it.
 *
 * Combos are written like "ctrl+shift+k", "f2", "arrowright", "shift+tab"; "mod" means ctrl
 * (meta on macOS). Keys come from `KeyboardEvent.key`, compared case-insensitively.
 * Key events coming from text inputs, text areas, selects and editable content are ignored.
 */
export class KeybindingRegistry {

    static MODIFIERS = ["ctrl", "alt", "shift", "meta"];

    /**
     * @param {import("./commands.js").CommandRegistry} commands
     */
    constructor(commands) {
        this.commands = commands;
        /** the pointer and hold gestures the Keyboard Shortcuts panel lists beside the bindings */
        this.gestures = new GestureTable();
        /** @type {Array<{combo: string, commandId: string, allowRepeat: boolean}>} */
        this._defaults = [];
        /** @type {Map<string, string|null>} combo -> command id (null = explicitly unbound) */
        this._user = new Map();
        /** @type {Set<string>} "combo|commandId" defaults hidden by the user */
        this._unset = new Set();
        /** called after the user layer changes (e.g. to persist exportUserLayer()) */
        this.onUserLayerChange = null;
    }

    _userLayerChanged() {
        try { this.onUserLayerChange?.(this.exportUserLayer()); } catch (error) { console.error?.("keybindings: onUserLayerChange failed", error); }
    }

    static isMac() {
        return typeof navigator !== "undefined" && /Mac|iP(hone|ad|od)/.test(navigator.platform ?? "");
    }

    /**
     * Normalizes a combo string: lower case, modifiers in a fixed order, "mod" resolved.
     * @param {string} combo
     * @returns {string}
     */
    static normalize(combo) {
        if (combo === "+") return "+";
        if (combo === " ") combo = "space"; // the key of a space KeyboardEvent
        if (typeof combo !== "string" || !combo.trim()) throw new TypeError("combo must be a non-empty string");
        const parts = combo.toLowerCase().split("+").map((part) => part.trim());
        // "ctrl++" means ctrl and the plus key
        if (combo.endsWith("++")) parts.splice(parts.length - 2, 2, "+");
        if (combo.endsWith("+ ")) parts[parts.length - 1] = "space";
        const modifiers = new Set();
        let key = null;
        for (const part of parts) {
            if (!part) continue;
            const name = part === "mod" ? (KeybindingRegistry.isMac() ? "meta" : "ctrl")
                : part === "control" ? "ctrl"
                : part === "cmd" || part === "command" ? "meta"
                : part === "option" ? "alt"
                : part;
            if (KeybindingRegistry.MODIFIERS.includes(name)) modifiers.add(name);
            else if (key === null) key = name === "space" ? " " : name === "esc" ? "escape" : name;
            else throw new Error(`combo "${combo}" has more than one key`);
        }
        if (key === null) throw new Error(`combo "${combo}" has no key`);
        return [...KeybindingRegistry.MODIFIERS.filter((m) => modifiers.has(m) && !(m === "shift" && key === "?")), key].join("+");
    }

    /** @param {KeyboardEvent} event @returns {string|null} normalized combo, null for a bare modifier */
    static fromEvent(event) {
        let key = String(event.key ?? "").toLowerCase();
        if (key === " ") key = "space"; // a bare " " would not survive normalize
        if (!key || ["control", "alt", "shift", "meta"].includes(key)) return null;
        const mods = [];
        if (event.ctrlKey) mods.push("ctrl");
        if (event.altKey) mods.push("alt");
        if (event.shiftKey && key !== "?") mods.push("shift");
        if (event.metaKey) mods.push("meta");
        return [...mods, key].join("+");
    }

    /** True for key events typed into a text field, select or editable element. */
    static isTextEntry(event) {
        const target = event?.target;
        if (!target || typeof target !== "object") return false;
        const tag = String(target.localName ?? target.tagName ?? "").toLowerCase();
        return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable === true;
    }

    /**
     * Adds a default binding.
     * @param {{combo: string, commandId: string, allowRepeat?: boolean}} binding
     * @returns {() => void} disposer
     */
    add({ combo, commandId, allowRepeat = false }) {
        if (typeof commandId !== "string" || !commandId) throw new TypeError("commandId must be a non-empty string");
        const entry = { combo: KeybindingRegistry.normalize(combo), commandId, allowRepeat: !!allowRepeat };
        this._defaults.push(entry);
        return () => {
            const index = this._defaults.indexOf(entry);
            if (index !== -1) this._defaults.splice(index, 1);
        };
    }

    /** Binds a combo for the user, overriding defaults; `commandId: null` disables the combo. */
    setUserBinding(combo, commandId) {
        this._user.set(KeybindingRegistry.normalize(combo), commandId ?? null);
        this._userLayerChanged();
    }

    clearUserBinding(combo) {
        if (this._user.delete(KeybindingRegistry.normalize(combo))) this._userLayerChanged();
    }

    /** Hides one default binding (without binding the combo to something else). */
    unsetDefault(combo, commandId) {
        this._unset.add(`${KeybindingRegistry.normalize(combo)}|${commandId}`);
        this._userLayerChanged();
    }

    /** Removes user overrides and restores hidden defaults. */
    resetUserLayer() {
        this._user.clear();
        this._unset.clear();
        this._userLayerChanged();
    }

    /** Removes a binding for the given command without revealing it as a default again. */
    unbind(combo, commandId) {
        const normalized = KeybindingRegistry.normalize(combo);
        if (this._user.get(normalized) === commandId) this._user.delete(normalized);
        this.unsetDefault(normalized, commandId);
    }

    /** User layer as plain data, for persistence. */
    exportUserLayer() {
        return { bindings: Object.fromEntries(this._user), unset: [...this._unset] };
    }

    importUserLayer(data) {
        this._user = new Map(Object.entries(data?.bindings ?? {}));
        this._unset = new Set(Array.isArray(data?.unset) ? data.unset : []);
    }

    /**
     * Candidate bindings for a combo, most specific first: the user binding, then defaults
     * from the latest added to the earliest.
     * @returns {Array<{combo: string, commandId: string, allowRepeat: boolean}>}
     */
    resolve(combo) {
        const normalized = KeybindingRegistry.normalize(combo);
        if (this._user.has(normalized)) {
            const commandId = this._user.get(normalized);
            if (!commandId) return [];
            if (!this.isCommandInactive?.(commandId)) {
                const defaults = this._defaults.filter((entry) => entry.commandId === commandId);
                return [{ combo: normalized, commandId, allowRepeat: !defaults.length || defaults.some((entry) => entry.allowRepeat) }];
            }
        }
        return this._defaults
            .filter((entry) => entry.combo === normalized && !this._unset.has(`${normalized}|${entry.commandId}`))
            .reverse();
    }

    /** @returns {string[]} combos currently bound to a command (for menus and help) */
    combosFor(commandId) {
        const combos = new Set();
        for (const entry of this._defaults) {
            if (entry.commandId === commandId && this.resolve(entry.combo).some(binding => binding.commandId === commandId)) combos.add(entry.combo);
        }
        for (const [combo, id] of this._user) if (id === commandId) combos.add(combo);
        return [...combos];
    }

    /**
     * Runs the command bound to a keydown event, if any applies.
     * The first candidate whose command is enabled for the context runs; others are skipped.
     * @param {KeyboardEvent} event
     * @param {object} ctx command context (see CommandRegistry.contextFor)
     * @returns {boolean} true when a command ran (the caller should stop default handling)
     */
    handleKeyDown(event, ctx = {}) {
        if (!this.commands || event.isComposing || KeybindingRegistry.isTextEntry(event)) return false;
        const combo = KeybindingRegistry.fromEvent(event);
        if (!combo) return false;
        for (const binding of this.resolve(combo)) {
            if (event.repeat && !binding.allowRepeat) continue;
            const commandCtx = { ...ctx, event, source: "keyboard" };
            if (this.commands.execute(binding.commandId, commandCtx).executed) return true;
        }
        return false;
    }
}

/**
 * Pointer and hold gestures, as data: the one table the Keyboard Shortcuts panel (`?`) lists beside
 * the key bindings, and that the guide's gesture tables are generated from
 * (`tools/gesture-reference.mjs`; `npm run docs:gestures`, checked by `check`).
 *
 * A row: `{id, group, where, gesture, does, settings?, from, ext?}`.
 * - `group`: `canvas` (view and selection), `link` (dragging and connecting) or `reroute` (wires and reroutes)
 * - `settings`: ids of the settings that change it
 * - `from`: who provides it, for the guide ("core", "extension", or a mix like "core; the nub: extension")
 * - `ext`: the extension that provides the whole gesture; the panel marks it off when that extension is off
 */
export const DEFAULT_GESTURES = Object.freeze([
    { id: "canvas.pan.space", group: "canvas", where: "Canvas, nodes or groups", gesture: "hold Space and move or drag", does: "pans the view; a hand cursor marks pan mode. Clicking Play or Step returns keyboard focus to the canvas so Space keeps panning during playback", settings: ["LiteGraph.Canvas.PanKey"], from: "core" },
    { id: "canvas.pan.drag", group: "canvas", where: "Empty canvas", gesture: "drag, or middle-button drag", does: "pans the view", from: "core" },
    { id: "canvas.select.add", group: "canvas", where: "Node, group or reroute", gesture: "Ctrl or Shift + click", does: "adds to the selection", from: "core" },
    { id: "canvas.select.box", group: "canvas", where: "Empty canvas or a group's body", gesture: "Ctrl + drag", does: "selects the nodes, groups and reroutes inside the rectangle", from: "core" },
    { id: "canvas.search", group: "canvas", where: "Empty canvas", gesture: "double click", does: "opens node search at the pointer", from: "core" },
    { id: "canvas.quicknode", group: "canvas", where: "Empty canvas or a group's body", gesture: "hold a key and click", does: "places the node mapped to that key (defaults 1 number, 2 string, 3 boolean, 4 watch, 5 console) and selects it, as one undo step, where the graph accepts its type", settings: ["LiteGraph.Canvas.QuickNodes", "LiteGraph.Canvas.QuickNodes.Enabled"], from: "extension", ext: "litegraph.keyboard_helper" },
    { id: "group.drag.body", group: "canvas", where: "Group body", gesture: "drag", does: "pans, like empty canvas (Ctrl+drag box-selects)", from: "core" },
    { id: "group.drag.title", group: "canvas", where: "Group title", gesture: "drag", does: "moves the group with what is inside it", from: "core" },
    { id: "node.clone.alt", group: "canvas", where: "Node", gesture: "Alt + drag (add Shift to keep its input links)", does: "adds a copy of the node and drags the copy, as one undo step", settings: ["LiteGraph.Canvas.AltDragClone", "LiteGraph.Canvas.AltDragCloneKeepInputs"], from: "core" },
    { id: "group.drag.alt", group: "canvas", where: "Group body", gesture: "Alt + drag", does: "moves the group", from: "core" },
    { id: "drag.pan.space", group: "canvas", where: "Dragged nodes, reroutes or a group", gesture: "hold Space", does: "pans the view with the pointer while the dragged items stay under it; release Space to move them again", settings: ["LiteGraph.Canvas.DragPan.SpacePan"], from: "core" },
    { id: "drag.pan.edge", group: "canvas", where: "Dragged nodes, reroutes or a group", gesture: "near or past the canvas edge", does: "pans the view that way while the pointer stays there", settings: ["LiteGraph.Canvas.DragPan.Enabled"], from: "core" },
    { id: "link.connect.click", group: "link", where: "Socket", gesture: "click, then click a compatible socket or node", does: "picks up a wire and connects it; Escape cancels the pending wire", settings: ["LiteGraph.Canvas.ClickToConnect"], from: "core" },
    { id: "link.reconnect", group: "link", where: "Connected socket", gesture: "Shift + click", does: "picks the link up to reconnect it; the original stays until the wire is dropped", from: "core" },
    { id: "link.pan.edge", group: "link", where: "Dragged link", gesture: "hold near the canvas edge", does: "pans the view toward that edge", settings: ["LiteGraph.Canvas.LinkPan.Enabled"], from: "core" },
    { id: "link.pan.space", group: "link", where: "Dragged link", gesture: "hold Space and move", does: "pans the view by hand while the wire stays active", from: "core" },
    { id: "link.select.ctrl", group: "link", where: "Wire or centre marker", gesture: "Ctrl + click", does: "toggles the link in the selection", from: "extension", ext: "litegraph.link_tools" },
    { id: "link.select.box", group: "link", where: "Canvas", gesture: "Ctrl + Alt + drag (add Shift to keep the selection)", does: "selects the wires the rectangle crosses", from: "extension", ext: "litegraph.link_tools" },
    { id: "reroute.drag", group: "reroute", where: "Reroute", gesture: "drag", does: "moves it, with the rest of the selection", settings: ["LiteGraph.Canvas.Reroute.Drag"], from: "core" },
    { id: "reroute.shiftdrag", group: "reroute", where: "Reroute", gesture: "Shift-drag, or drag its nub", does: "starts a link from its source, routed through it", settings: ["LiteGraph.Canvas.Reroute.Drag", "LiteGraph.Canvas.Reroute.Nub"], from: "core; the nub: extension" },
    { id: "reroute.floating", group: "reroute", where: "Floating reroute", gesture: "drag", does: "starts a link through its chain", settings: ["LiteGraph.Canvas.Reroute.FloatingDrag"], from: "extension", ext: "litegraph.reroutes" },
    { id: "reroute.doubleclick", group: "reroute", where: "Reroute", gesture: "double click", does: "selects its chain (core: the reroute)", settings: ["LiteGraph.Canvas.Reroute.DoubleClick"], from: "extension" },
    { id: "reroute.menu", group: "reroute", where: "Reroute", gesture: "right click", does: "its menu: the link's items, **Select chain**, **Remove reroute**, **Straighten reroute (Q)**, **Convert to a Reroute node**", settings: ["LiteGraph.Canvas.Reroute.Menu"], from: "core; Straighten and Convert: extension" },
    { id: "reroute.hover", group: "reroute", where: "Reroute", gesture: "hover", does: "the link card; the links through it light up", settings: ["LiteGraph.Canvas.Reroute.HoverCard", "LiteGraph.Canvas.Reroute.ChainHover"], from: "core; the highlight: extension" },
    { id: "reroute.alt", group: "reroute", where: "Reroute", gesture: "Alt+click", does: "removes it; its links stay", settings: ["LiteGraph.Canvas.Reroute.AltClick"], from: "extension", ext: "litegraph.reroutes" },
    { id: "reroute.delete", group: "reroute", where: "Selected reroutes", gesture: "Delete / Shift+Delete", does: "removes them / also the links through them", from: "core / extension" },
    { id: "reroute.straighten", group: "reroute", where: "Selected or hovered reroutes", gesture: "`Q`", does: "straightens them", settings: ["LiteGraph.Canvas.Reroute.StraightenTo"], from: "extension", ext: "litegraph.reroutes" },
    { id: "wire.doubleclick", group: "reroute", where: "Wire", gesture: "double click", does: "adds a reroute there", settings: ["LiteGraph.Canvas.Reroute.WireDoubleClick"], from: "extension", ext: "litegraph.reroutes" },
    { id: "wire.menu", group: "reroute", where: "Wire", gesture: "right click", does: "the link menu, with **Add reroute here**", settings: ["LiteGraph.Canvas.Reroute.WireMenu"], from: "extension", ext: "litegraph.reroutes" },
    { id: "wire.alt", group: "reroute", where: "Wire", gesture: "Alt+click", does: "deletes the link", settings: ["LiteGraph.Canvas.Reroute.AltClick"], from: "extension", ext: "litegraph.reroutes" },
    { id: "wire.drag", group: "reroute", where: "Wire", gesture: "drag", does: "pans and selects, like empty canvas", settings: ["LiteGraph.Canvas.Reroute.WireDrag"], from: "extension", ext: "litegraph.reroutes" },
    { id: "wire.shiftdrag", group: "reroute", where: "Wire or centre marker", gesture: "Shift-drag", does: "moves the link's target end", from: "extension", ext: "litegraph.reroutes" },
    { id: "wire.key", group: "reroute", where: "Wire under the pointer", gesture: "`R`", does: "inserts a reroute in that segment", from: "extension", ext: "litegraph.reroutes" },
    { id: "marker.click", group: "reroute", where: "Centre marker", gesture: "click or right click", does: "the link menu", settings: ["LiteGraph.Canvas.Reroute.LinkMarkers"], from: "core" },
    { id: "marker.drag", group: "reroute", where: "Centre marker", gesture: "drag", does: "adds a reroute and moves it (core: moves the target end)", settings: ["LiteGraph.Canvas.Reroute.MarkerDrag"], from: "extension" },
    { id: "dragged.waypoint", group: "reroute", where: "Dragged link", gesture: "`R`, or a click while click-connecting", does: "drops a waypoint", settings: ["LiteGraph.Canvas.Reroute.Waypoints", "LiteGraph.Canvas.Reroute.WaypointKey", "LiteGraph.Canvas.Reroute.ClickToConnectClick"], from: "extension", ext: "litegraph.reroutes" },
    { id: "dragged.drop", group: "reroute", where: "Dragged link", gesture: "release on a reroute", does: "connects through it", settings: ["LiteGraph.Canvas.Reroute.DropOnReroute"], from: "extension", ext: "litegraph.reroutes" },
    { id: "dragged.escape", group: "reroute", where: "Dragged link", gesture: "Escape", does: "removes the waypoints of that drag", from: "extension", ext: "litegraph.reroutes" },
    { id: "dragged.release", group: "reroute", where: "Dragged link", gesture: "release on empty space", does: "the menu, with **Add reroute here**", settings: ["LiteGraph.Canvas.Reroute.ReleaseMenuReroute", "LiteGraph.Canvas.Reroute.MenuNodeRoute"], from: "extension", ext: "litegraph.reroutes" },
    { id: "node.drop.wire", group: "reroute", where: "Dragged node", gesture: "drop on a wire", does: "inserts the node into that link", settings: ["LiteGraph.Canvas.Reroute.NodeOnWire"], from: "extension (off by default)", ext: "litegraph.reroutes" },
]);

/** The gesture groups, in the order the panel and the guide show them. */
export const GESTURE_GROUPS = Object.freeze({
    canvas: "View, selection and groups",
    link: "Dragging and connecting links",
    reroute: "Wires and reroutes",
});

/**
 * The gestures the panel lists: the defaults plus those hosts and extensions add
 * (`LiteGraph.keybindings.gestures.add(rows)`, which returns a disposer).
 */
export class GestureTable {
    constructor(defaults = DEFAULT_GESTURES) {
        this._rows = [...defaults];
    }

    /** @returns {Array<object>} the rows, optionally of one group */
    list(group) {
        return group ? this._rows.filter((row) => row.group === group) : [...this._rows];
    }

    /**
     * @param {object|object[]} rows - rows as in DEFAULT_GESTURES (`id`, `group`, `where`, `gesture`, `does` are required)
     * @returns {() => void} removes them again
     */
    add(rows) {
        const added = [];
        for (const row of [].concat(rows)) {
            for (const field of ["id", "group", "where", "gesture", "does"]) {
                if (typeof row?.[field] !== "string" || !row[field]) throw new TypeError(`gesture: ${field} must be a non-empty string`);
            }
            if (this._rows.some((existing) => existing.id === row.id)) throw new Error(`gesture ${row.id} is already registered`);
            added.push(Object.freeze({ ...row }));
        }
        this._rows.push(...added);
        return () => { this._rows = this._rows.filter((row) => !added.includes(row)); };
    }
}

/** Markdown for the guide: the rows of some groups as a table (`**x**` stays bold, settings as code). */
export function renderGestureTable(groups, rows = DEFAULT_GESTURES) {
    const cell = (text) => String(text).replace(/\|/g, "\\|");
    const short = (id) => id.replace(/^LiteGraph\.Canvas\.(Reroute\.)?/, "");
    const lines = ["| Where | Gesture | What it does | Setting | From |", "|---|---|---|---|---|"];
    for (const row of rows.filter((r) => groups.includes(r.group))) {
        const settings = (row.settings ?? []).map((id) => "`" + (row.group === "reroute" ? short(id) : id) + "`").join(", ");
        lines.push(`| ${cell(row.where)} | ${cell(row.gesture)} | ${cell(row.does)} |${settings ? " " + settings + " " : " "}| ${cell(row.from)} |`);
    }
    return lines.join("\n");
}
