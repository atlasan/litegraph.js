import { LiteGraph } from "./litegraph.js";
import { NodeSearch } from "./nodesearch.js";
import { CallbackHandler } from "./callbackhandler.js";

/**
 * The node search box (LGraphCanvas.showSearchBox): a DOM dialog over LiteGraph.nodeSearch.
 * Plan: agents/plans/2026-12-04-node-search.md, step 8.
 *
 * Layout: an input with the connection chips (the dragged link's type), the result list
 * (`role=listbox`, rows `role=option`), an optional detail pane, and a footer with the count, the
 * sort mode and key hints. Rows show the icon, the title with the matched letters marked, the
 * category, the slots (the one that will connect is marked), badges and a favourite star.
 *
 * Keys: ↑ / ↓, PageUp / PageDown, Ctrl+Home / Ctrl+End move; Enter adds the node and closes;
 * Shift+Enter adds it and keeps the box open (the next one goes below); Alt+1…9 adds a row
 * directly; Tab completes a prefix value (`c:ma` → `c:math`) or a prefix name; Ctrl+D toggles the
 * favourite; → / ← enter and leave a category when browsing (empty query); Esc closes.
 *
 * Compatibility: the options of showSearchBox (`node_from`, `node_to`, `slot_from`,
 * `type_filter_in/out`, `splice_link`, `do_type_filter`, `show_*`), the hooks `onSearchBox` and
 * `onSearchBoxSelection`, `LGraphCanvas.search_limit`, the classes `litesearchbox`,
 * `lite-search-item`, `selected`, `generic_type`, `not_in_filter`, `searchbox_extra`, and
 * `canvas.search_box` (the dialog element, with `close(restoreFocus)`) are kept. A row's
 * `data-type` is the name passed to onSearchBoxSelection: the node type, a preset's description,
 * or a provider item's key.
 *
 * Settings: `LiteGraph.Search.Limit`, `.Debounce`, `.ShowDetails`, `.ShowSlots`, `.GroupBy`,
 * `.TypeSelects` (the legacy type `<select>`s instead of the chips when type filtering is on).
 */
export class NodeSearchBox {

    static DEFAULTS = Object.freeze({
        slot_from: null,
        node_from: null,
        node_to: null,
        type_filter_in: false,
        type_filter_out: false,
        show_general_if_none_on_typefilter: true,
        show_general_after_typefiltered: true,
        show_all_if_empty: true,
    });

    /** rows of each group shown when browsing with an empty query */
    static BROWSE_RECENT = 8;
    /** slots shown per side in a row */
    static ROW_SLOTS = 3;

    static _uid = 0;

    /**
     * Opens a search box on a canvas (closing the one it has).
     * @param {object} canvas - LGraphCanvas
     * @param {Event} [event] - where it opens and where the node goes
     * @param {object} [options] - see LGraphCanvas.showSearchBox
     * @returns {NodeSearchBox}
     */
    static open(canvas, event, options) {
        return new NodeSearchBox(canvas, event, options);
    }

    static _setting(id, fallback) {
        const settings = LiteGraph.settings;
        if (!settings?.has?.(id)) return fallback;
        const value = settings.get(id);
        return value === undefined || value === null ? fallback : value;
    }

    constructor(canvas, event, options = {}) {
        this.canvas = canvas;
        this.options = {
            ...NodeSearchBox.DEFAULTS,
            do_type_filter: LiteGraph.search_filter_enabled,
            show_all_on_open: LiteGraph.search_show_all_on_open,
            ...(options ?? {}),
        };
        if (typeof event !== "object" || event === null || typeof event.target === "undefined") {
            if (this.options.event !== undefined) event = this.options.event;
        }
        this.event = event && typeof event === "object" && "clientX" in event ? event : null;
        // not instanceof: a page may load the bundle and src/ modules, each with its own NodeSearch class
        this.search = typeof LiteGraph.nodeSearch?.search === "function" ? LiteGraph.nodeSearch : null;
        this.id = `lg-search-${++NodeSearchBox._uid}`;
        /** @type {Array<object>} rendered rows: {kind: "result"|"category"|"custom", name, result?, def?, element} */
        this.rows = [];
        this.selectedIndex = -1;
        this.timer = null;
        this.lastQuery = null;
        this.inserted = []; // nodes added while the box stays open (Shift+Enter)
        this.closed = false;
        this.chips = this._initialChips();
        canvas.search_box?.close?.(false);
        this._build();
        this._position();
        this.input.value = this.options.initialQuery ?? "";
        this._focus();
        if (this.input.value) this.input.setSelectionRange(this.input.value.length, this.input.value.length);
        if (this.input.value || this.options.show_all_on_open) this.refresh();
    }

    // ---- settings ----------------------------------------------------------------------------------

    get limit() {
        const legacy = this.canvas.constructor?.search_limit;
        if (typeof legacy === "number" && legacy !== -1) return legacy;
        const value = Number(NodeSearchBox._setting("LiteGraph.Search.Limit", 100));
        return value > 0 ? value : -1;
    }

    get debounce() {
        const value = Number(NodeSearchBox._setting("LiteGraph.Search.Debounce", 60));
        return Number.isFinite(value) && value >= 0 ? value : 60;
    }

    get showDetails() {
        return NodeSearchBox._setting("LiteGraph.Search.ShowDetails", true) !== false;
    }
    get showSlots() {
        return NodeSearchBox._setting("LiteGraph.Search.ShowSlots", true) !== false;
    }
    /** the legacy `<select>` type filters instead of chips (only with type filtering on) */
    get typeSelects() {
        return !!this.options.do_type_filter && NodeSearchBox._setting("LiteGraph.Search.TypeSelects", false) === true;
    }

    // ---- DOM -----------------------------------------------------------------------------------------

    _el(tag, className, text) {
        const element = this.doc.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined && text !== null) element.textContent = String(text);
        return element;
    }

    _build() {
        const canvasElement = this.canvas.canvas;
        const doc = this.doc = canvasElement.ownerDocument;
        const dialog = this.dialog = this._el("div", "litegraph litesearchbox graphdialog rounded lg-searchbox");
        dialog.setAttribute("role", "dialog");
        dialog.setAttribute("aria-label", "Node search");
        dialog.searchBox = this;

        const head = this._el("div", "lg-sb-head");
        head.append(this._el("span", "name", "Search"));
        const field = this._el("div", "lg-sb-field");
        this.chipBox = this._el("span", "lg-sb-chips");
        const input = this.input = this._el("input", "value rounded");
        input.type = "text";
        input.autofocus = true;
        input.setAttribute("role", "combobox");
        input.setAttribute("aria-autocomplete", "list");
        input.setAttribute("aria-expanded", "false");
        input.setAttribute("aria-controls", `${this.id}-list`);
        input.setAttribute("aria-label", "Search nodes");
        input.setAttribute("spellcheck", "false");
        input.setAttribute("autocomplete", "off");
        field.append(this.chipBox, input);
        head.append(field);
        if (this.typeSelects) head.append(...this._buildTypeSelects());
        const close = this._el("button", "close_searchbox close", "✕");
        close.type = "button";
        close.setAttribute("aria-label", "Close node search");
        close.addEventListener("click", () => this.close());
        head.append(close);

        const body = this._el("div", "lg-sb-body");
        const list = this.list = this._el("div", "helper lg-sb-list");
        list.id = `${this.id}-list`;
        list.setAttribute("role", "listbox");
        list.setAttribute("aria-label", "Node search results");
        list.addEventListener("mouseleave", () => this._renderDetails(this._detailsRow()));
        body.append(list);
        if (this.showDetails) {
            this.details = this._el("aside", "lg-sb-details");
            this.details.setAttribute("aria-live", "polite");
            body.append(this.details);
        }

        const footer = this._el("div", "lg-sb-footer");
        this.count = this._el("span", "lg-sb-count");
        this.count.setAttribute("aria-live", "polite");
        footer.append(this.count);
        if (this.search) {
            const sort = this.sortSelect = this._el("select", "lg-sb-sort");
            sort.setAttribute("aria-label", "Sort results");
            for (const mode of NodeSearch.SORT_MODES) {
                const option = this._el("option", null, mode);
                option.value = mode;
                sort.append(option);
            }
            sort.value = this.search.sortMode;
            sort.addEventListener("change", () => {
                const settings = LiteGraph.settings;
                if (settings?.has?.("LiteGraph.Search.Sort")) {
                    settings.set("LiteGraph.Search.Sort", sort.value);
                    // An explicit choice in the editor replaces a conflicting host override.
                    if (this.search.sortMode !== sort.value) this.search.configure({ sort: null });
                } else {
                    this.search.configure({ sort: sort.value });
                }
                this.refresh();
                this.input.focus();
            });
            footer.append(sort);
        }
        const hints = this._el("span", "lg-sb-hints");
        hints.title = "↑↓ choose · Enter add · Shift+Enter add more · Alt+1…9 add that row · Tab complete · Ctrl+D favourite · Esc close";
        [["↑↓", "choose"], ["Enter", "add"], ["Shift+Enter", "add more"], ["Tab", "complete"], ["Ctrl+D", "favourite"], ["Esc", "close"]].forEach(([keys, action], index) => {
            if (index) hints.append(" · ");
            hints.append(this._el("kbd", null, keys), ` ${action}`);
        });
        footer.append(hints);

        dialog.append(head, body, footer);
        this._renderChips();

        this.parent = doc.fullscreenElement || doc.body;
        this.bodyOverflow = doc.body.style.overflow;
        this.parent.appendChild(dialog);
        if (this.parent === doc.body) doc.body.style.overflow = "hidden";

        this._dismissOutside = (pointer) => {
            const path = pointer.composedPath?.() ?? [];
            if (!path.includes(dialog)) this.close(false);
        };
        doc.addEventListener("pointerdown", this._dismissOutside, true);
        dialog.addEventListener("keydown", (key) => {
            if (key.key !== "Escape" || key.isComposing || key.keyCode === 229) return;
            key.preventDefault();
            key.stopPropagation();
            this.close();
        });
        // a click on the details, the footer or a label keeps the keys (and Esc) in the input
        dialog.addEventListener("mousedown", (pointer) => {
            if (!pointer.target?.closest?.("input, select, button, textarea, option")) pointer.preventDefault();
        });
        input.addEventListener("keydown", (key) => this._onKey(key));
        input.addEventListener("input", () => this._schedule());
        // the canvas closes or replaces the box through these
        dialog.close = (restoreFocus = true) => this.close(restoreFocus);
        this.canvas.search_box = dialog;
    }

    _buildTypeSelects() {
        const make = (className, types, from, value) => {
            const select = this._el("select", className);
            select.setAttribute("aria-label", from === "output" ? "Input type" : "Output type");
            select.append(this._el("option"));
            const wanted = value === LiteGraph.EVENT || value === LiteGraph.ACTION ? "_event_" : value;
            for (const type of types ?? []) {
                const option = this._el("option", null, type);
                option.value = type;
                if (wanted !== false && wanted !== null && wanted !== undefined && String(wanted).toLowerCase() === String(type).toLowerCase()) option.selected = true;
                select.append(option);
            }
            select.addEventListener("change", () => this.refresh());
            return select;
        };
        this.selectIn = make("slot_in_type_filter", LiteGraph.slot_types_in, "output", this.options.type_filter_in);
        this.selectOut = make("slot_out_type_filter", LiteGraph.slot_types_out, "input", this.options.type_filter_out);
        return [this.selectIn, this.selectOut];
    }

    _position() {
        const rect = this.canvas.canvas.getBoundingClientRect();
        const x = this.event?.clientX ?? rect.left + rect.width * 0.5;
        const y = this.event?.clientY ?? rect.top + rect.height * 0.5;
        // where the box wants to be; each clamp starts from here, so a box pushed up by a long
        // list comes back under the pointer when the list gets shorter
        this.anchor = { left: x - 80, top: y - 20 };
        this.dialog.style.left = `${this.anchor.left}px`;
        this.dialog.style.top = `${this.anchor.top}px`;
        this._clamp();
    }

    /** Keeps the viewport-positioned dialog visible as its content changes size. */
    _clamp() {
        const view = this.doc.defaultView;
        const box = this.dialog.getBoundingClientRect();
        if (!view || !box.width || !box.height) return;
        const withinViewport = (start, size, extent) => Math.max(8, Math.min(start, extent - size - 8));
        this.dialog.style.left = `${withinViewport(this.anchor?.left ?? box.left, box.width, view.innerWidth)}px`;
        this.dialog.style.top = `${withinViewport(this.anchor?.top ?? box.top, box.height, view.innerHeight)}px`;
    }

    _focus() {
        this.input.focus();
        // Firefox can drop focus requested in the same frame the dialog is attached (Comfy 6f121fc)
        const later = typeof requestAnimationFrame === "function" ? requestAnimationFrame : setTimeout;
        later(() => {
            if (!this.closed && this.canvas.search_box === this.dialog) this.input.focus();
        });
    }

    /** Closes the box; `restoreFocus` gives the canvas the key focus back. */
    close(restoreFocus = true) {
        if (this.closed || this.canvas.search_box !== this.dialog) return;
        this.closed = true;
        this.canvas.search_box = null;
        this.doc.removeEventListener("pointerdown", this._dismissOutside, true);
        clearTimeout(this.timer);
        this.timer = null;
        this.dialog.remove();
        if (this.parent === this.doc.body) this.doc.body.style.overflow = this.bodyOverflow;
        if (restoreFocus) this.canvas.canvas.focus?.();
    }

    // ---- connection chips ------------------------------------------------------------------------------

    static _hasType(value) {
        return value !== false && value !== null && value !== undefined && value !== "";
    }

    _initialChips() {
        const chips = [];
        const { type_filter_in: typeIn, type_filter_out: typeOut } = this.options;
        if (NodeSearchBox._hasType(typeIn)) chips.push({ from: "output", type: typeIn === "_event_" ? LiteGraph.EVENT : typeIn });
        if (NodeSearchBox._hasType(typeOut)) chips.push({ from: "input", type: typeOut === "_event_" ? LiteGraph.EVENT : typeOut });
        return chips;
    }

    static _typeName(type) {
        if (type === LiteGraph.EVENT || type === LiteGraph.ACTION || type === "_event_") return "event";
        if (type === 0 || type === "" || type === "*") return "any";
        return String(type);
    }

    _renderChips() {
        this.chipBox.textContent = "";
        if (this.typeSelects) return;
        this.chips.forEach((chip, index) => {
            const element = this._el("span", "lg-sb-chip");
            const label = chip.from === "output" ? `takes ${NodeSearchBox._typeName(chip.type)}` : `gives ${NodeSearchBox._typeName(chip.type)}`;
            element.append(this._el("span", "lg-sb-chip-label", label));
            element.title = chip.from === "output"
                ? "Nodes with an input for the dragged link (remove to search everything)"
                : "Nodes with an output for the dragged link (remove to search everything)";
            const color = this._typeColor(chip.type);
            if (color) element.style.borderColor = color;
            const remove = this._el("button", "lg-sb-chip-remove", "×");
            remove.type = "button";
            remove.setAttribute("aria-label", `Remove the filter "${label}"`);
            remove.addEventListener("click", () => {
                this.chips.splice(index, 1);
                this._renderChips();
                this.refresh();
                this.input.focus();
            });
            element.append(remove);
            this.chipBox.append(element);
        });
    }

    /** the connection contexts in force: from the type selects when they show, else the chips */
    contexts() {
        if (this.typeSelects) {
            const contexts = [];
            const read = (select) => (select && select.value ? (select.value === "_event_" ? LiteGraph.EVENT : select.value) : null);
            const typeIn = read(this.selectIn);
            const typeOut = read(this.selectOut);
            if (typeIn !== null) contexts.push({ from: "output", type: typeIn });
            if (typeOut !== null) contexts.push({ from: "input", type: typeOut });
            return contexts;
        }
        return this.chips.map(({ from, type }) => ({ from, type }));
    }

    _typeColor(type) {
        const key = type === LiteGraph.EVENT ? LiteGraph.EVENT : type;
        return this.canvas.default_connection_color_byType?.[key] ?? null;
    }

    // ---- keys -------------------------------------------------------------------------------------------

    _onKey(e) {
        const key = e.key;
        const code = e.keyCode;
        // an IME is composing: Enter commits the text and the arrows pick a candidate
        if (e.isComposing || code === 229) return;
        const done = () => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation?.();
        };
        if (key === "Escape") return; // the dialog handles it
        // movement keys: [key, keyCode, action]
        const ctrl = e.ctrlKey || e.metaKey;
        const moves = [
            ["ArrowUp", 38, () => this.move(-1)],
            ["ArrowDown", 40, () => this.move(1)],
            ["PageUp", 33, () => this.move(-10)],
            ["PageDown", 34, () => this.move(10)],
            ["Home", 36, ctrl ? () => this.selectRow(this._firstSelectable(1)) : null],
            ["End", 35, ctrl ? () => this.selectRow(this._firstSelectable(-1)) : null],
        ];
        const movement = moves.find(([name, keyCode, action]) => action && (key === name || code === keyCode));
        if (movement) {
            movement[2]();
            return done();
        }
        if (key === "Enter" || code === 13) {
            this._flush();
            const index = this.selectedIndex >= 0 ? this.selectedIndex : this._firstSelectable(1);
            if (index >= 0) this.choose(index, { keepOpen: e.shiftKey });
            else this.close();
            return done();
        }
        // by code: Option+1 types "¡" on macOS
        const digit = /^Digit([1-9])$/.exec(e.code ?? "")?.[1] ?? (/^[1-9]$/.test(key ?? "") ? key : null);
        if (e.altKey && !ctrl && digit) {
            this._flush();
            const index = this._selectableIndices()[Number(digit) - 1];
            if (index !== undefined) this.choose(index);
            return done();
        }
        if (ctrl && (key === "d" || key === "D")) {
            // like Enter: the first row until a key moves the selection
            this.toggleFavorite(this.selectedIndex >= 0 ? this.selectedIndex : this._firstSelectable(1));
            return done();
        }
        if (key === "Tab" && !e.shiftKey && !e.altKey && !e.ctrlKey) {
            if (this.complete()) return done();
            return;
        }
        const atEnd = (this.input.selectionStart ?? this.input.value.length) === this.input.value.length;
        if (key === "ArrowRight" && atEnd && this.rows[this.selectedIndex]?.kind === "category") {
            this.enterCategory(this.rows[this.selectedIndex].path);
            return done();
        }
        // only a query that entering a category wrote: ← still moves the caret in a typed c:mat
        if (key === "ArrowLeft" && atEnd && this._enteredCategory() !== null) {
            this.leaveCategory();
            return done();
        }
        if (["Shift", "Control", "Alt", "Meta", "ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
        this._schedule();
    }

    /** runs a pending search now (Enter, Alt+digit act on the rows of the current text) */
    _flush() {
        clearTimeout(this.timer);
        this.timer = null;
        if (this.lastQuery !== this.input.value) this.refresh();
    }

    /** a search after the debounce; it keeps the list (and the selection) when the text did not change (Ctrl+C) */
    _schedule() {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            this.timer = null;
            if (this.input.value !== this.lastQuery) this.refresh();
        }, this.debounce);
    }

    _selectableIndices() {
        const out = [];
        this.rows.forEach((row, index) => {
            if (row.element && row.kind !== "header") out.push(index);
        });
        return out;
    }

    _firstSelectable(direction) {
        const list = this._selectableIndices();
        return (direction > 0 ? list[0] : list[list.length - 1]) ?? -1;
    }

    /** Moves the selection by `step` rows (the first press selects the first or last row). */
    move(step) {
        const list = this._selectableIndices();
        if (!list.length) return;
        const at = list.indexOf(this.selectedIndex);
        const next = at < 0 ? (step > 0 ? 0 : list.length - 1) : Math.max(0, Math.min(list.length - 1, at + step));
        this.selectRow(list[next]);
    }

    selectRow(index) {
        const previous = this.rows[this.selectedIndex];
        if (previous?.element) {
            previous.element.classList.remove("selected");
            previous.element.setAttribute("aria-selected", "false");
        }
        this.selectedIndex = index;
        const row = this.rows[index];
        if (!row?.element) {
            this.selectedIndex = -1;
            this.input.removeAttribute("aria-activedescendant");
            this._markDefault();
            this._renderDetails(null);
            return;
        }
        this.rows[this._firstSelectable(1)]?.element?.classList.remove("lg-sb-default");
        row.element.classList.add("selected");
        row.element.setAttribute("aria-selected", "true");
        this.input.setAttribute("aria-activedescendant", row.element.id);
        row.element.scrollIntoView?.({ block: "nearest" });
        this._renderDetails(row);
    }

    /** Tab: completes a prefix value (`c:ma` → `c:math`), a prefix name (`is` → `is:`) or enters the selected category. */
    complete() {
        const input = this.input;
        const value = input.value;
        const caret = input.selectionStart ?? value.length;
        const before = value.slice(0, caret);
        const replace = (start, text) => {
            input.value = value.slice(0, start) + text + value.slice(caret);
            const at = start + text.length;
            input.setSelectionRange?.(at, at);
            this.refresh();
            return true;
        };
        const prefixes = this.search?.listQueryPrefixes?.() ?? [];
        const withValue = before.match(/(^|\s)(-?)([a-z]+):"?([^\s"]*)$/i);
        if (withValue) {
            const prefix = withValue[3].toLowerCase();
            const spec = prefixes.find((entry) => entry.prefix === prefix);
            const partial = withValue[4].toLowerCase();
            const candidate = (spec?.values ?? []).map(String).find((option) => option.toLowerCase().startsWith(partial) && option.toLowerCase() !== partial);
            if (!candidate) return false;
            const quoted = /\s/.test(candidate) ? `"${candidate}"` : candidate;
            return replace(before.length - withValue[0].length + withValue[1].length, `${withValue[2]}${prefix}:${quoted} `);
        }
        const word = before.match(/(^|\s)(-?)([a-z]+)$/i);
        if (word) {
            const matches = prefixes.filter((entry) => entry.prefix.startsWith(word[3].toLowerCase()) && entry.prefix.length > 1);
            if (matches.length === 1) return replace(before.length - word[0].length + word[1].length, `${word[2]}${matches[0].prefix}:`);
        }
        const row = this.rows[this.selectedIndex];
        if (row?.kind === "category") {
            this.enterCategory(row.path);
            return true;
        }
        return false;
    }

    // ---- categories (browsing) --------------------------------------------------------------------------

    static _categoryQuery(path) {
        return /[\s"]/.test(path) ? `c:"${path.replace(/"/g, "")}" ` : `c:${path} `;
    }

    /** the category the query browses (`c:math/trig` alone), else null */
    _browsedCategory() {
        const query = NodeSearch.parseQuery(this.input.value);
        const tokens = query.tokens ?? [];
        if (tokens.length !== 1 || tokens[0].kind !== "filter" || tokens[0].prefix !== "c" || tokens[0].negate) return null;
        return tokens[0].value;
    }

    /** the browsed category when the text is exactly what enterCategory wrote, else null */
    _enteredCategory() {
        const path = this._browsedCategory();
        if (path === null) return null;
        return this.input.value.toLowerCase() === NodeSearchBox._categoryQuery(path).toLowerCase() ? path : null;
    }

    enterCategory(path) {
        this.input.value = NodeSearchBox._categoryQuery(path);
        this.input.setSelectionRange?.(this.input.value.length, this.input.value.length);
        this.refresh();
    }

    leaveCategory() {
        const path = this._enteredCategory();
        if (path === null) return;
        const at = path.lastIndexOf("/");
        this.input.value = at > 0 ? NodeSearchBox._categoryQuery(path.slice(0, at)) : "";
        this.refresh();
    }

    /** the definitions a browse lists: registered, not hidden, passing the definition filters and the canvas filter */
    _browsable() {
        const filter = this.canvas.filter || this.canvas.graph?.filter;
        const out = [];
        for (const type of Object.keys(LiteGraph.registered_node_types)) {
            const def = LiteGraph.getNodeDefinition(type);
            if (!def || def.hidden) continue;
            if (filter && LiteGraph.registered_node_types[type]?.filter != filter) continue;
            if (this.search && !this.search.passesFilters(def)) continue;
            if (LiteGraph.profiles?.active && !LiteGraph.profiles.offers(type, { canvas: this.canvas })) continue;
            out.push(def);
        }
        return out;
    }

    /** sub-categories one level below `parent` ("" for the top), with their node counts */
    _subcategories(parent) {
        const counts = new Map();
        const prefix = parent ? parent.toLowerCase() + "/" : "";
        for (const def of this._browsable()) {
            const category = String(def.category ?? "").replace(/^\/+|\/+$/g, "");
            if (!category) continue;
            const lower = category.toLowerCase();
            if (prefix && !lower.startsWith(prefix)) continue;
            const rest = category.slice(prefix.length);
            if (!rest) continue;
            const path = category.slice(0, prefix.length + (rest.includes("/") ? rest.indexOf("/") : rest.length));
            counts.set(path, (counts.get(path) ?? 0) + 1);
        }
        return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([path, count]) => ({ path, count }));
    }

    // ---- results ----------------------------------------------------------------------------------------

    /** Runs the search for the current text and redraws the list. */
    refresh() {
        clearTimeout(this.timer);
        this.timer = null;
        if (this.closed) return;
        if (this.sortSelect) this.sortSelect.value = this.search.sortMode;
        const text = this.input.value;
        this.lastQuery = text;
        this.list.textContent = "";
        const rows = [];
        if (!text && !this.options.show_all_if_empty) return this._render(rows, 0);

        if (this.canvas.onSearchBox) {
            // a host's own list: names (node types) it returns, after whatever it put in the list
            const list = this.canvas.onSearchBox(this.list, text, this.canvas);
            for (const name of list ?? []) rows.push({ kind: "custom", name: String(name), def: LiteGraph.getNodeDefinition(String(name)) });
            return this._render(rows, rows.length, { keep: true });
        }
        if (!this.search) return this._render(rows, 0);

        const contexts = this.contexts();
        if (this._browsing(contexts)) return this._renderBrowse();

        const results = this._results(text, contexts);
        const browsed = this._browsedCategory();
        if (browsed !== null) {
            const subs = this._subcategories(browsed);
            if (subs.length) {
                rows.push({ kind: "header", label: "Categories" });
                for (const sub of subs) rows.push({ kind: "category", path: sub.path, count: sub.count });
                rows.push({ kind: "header", label: "Nodes" });
            }
        }
        const limit = this.limit;
        const shown = limit > 0 ? results.slice(0, limit) : results;
        rows.push(...this._grouped(shown));
        this._render(rows, results.length);
    }

    /** an empty query and no link: the Favourites, Recent and Categories lists */
    _browsing(contexts = this.contexts()) {
        return !!this.search && !this.input.value.trim() && !contexts.length && !this.canvas.onSearchBox;
    }

    _results(text, contexts) {
        const options = this.options;
        const filter = this.canvas.filter || this.canvas.graph?.filter;
        const profiles = LiteGraph.profiles?.active ? LiteGraph.profiles : null;
        // is:all lifts what the profile hides, never what is off or what the host hides
        const all = !!profiles && NodeSearch._askedFlags(NodeSearch.parseQuery(text.toLowerCase())).has("all");
        const accept = (def) => (!filter || LiteGraph.registered_node_types[def.type]?.filter == filter)
            && (!profiles || profiles.offers(def.type, { canvas: this.canvas, all }));
        return this.search.search(text.toLowerCase(), {
            context: contexts,
            contextMode: options.do_type_filter ? "filter" : "rank",
            fallback: !!(options.do_type_filter && options.show_general_if_none_on_typefilter),
            generic: !options.do_type_filter || options.show_general_after_typefiltered !== false,
            // learn undeclared slots only from nodes that open no device, audio context or connection
            probe: NodeSearch.probeSetting(),
            // splicing needs a node outside the graph: leave out providers that only insert (subgraphs)
            providers: options.splice_link ? this._detachableProviders() : true,
            graph: this.canvas.graph,
            node: options.node_from ?? options.node_to ?? null,
            accept: filter || profiles ? accept : null,
        });
    }

    /** ids of the providers that can create a node without adding it (create, not only insert) */
    _detachableProviders() {
        const providers = this.search.listSearchProviders?.();
        if (!providers) return true;
        return providers.filter((provider) => provider.detachable).map((provider) => provider.id);
    }

    /** result rows, under group headers when LiteGraph.Search.GroupBy asks */
    _grouped(results) {
        const rows = [];
        for (const { label, items } of this.search.groupResults(results)) {
            if (label) rows.push({ kind: "header", label });
            for (const result of items) rows.push({ kind: "result", name: this._nameOf(result), result, def: result.def });
        }
        return rows;
    }

    /** the name a row passes to select and onSearchBoxSelection (as in 0.18) */
    _nameOf(result) {
        if (result.provider === "presets" && result.item?.extra?.desc) return result.item.extra.desc;
        return result.kind === "node" ? result.type : result.id;
    }

    _renderBrowse() {
        const rows = [];
        const usage = this.search.usage;
        const accepted = new Set(this._browsable().map((def) => def.type));
        const resolve = (key) => {
            if (accepted.has(key)) return { kind: "result", name: key, def: LiteGraph.getNodeDefinition(key), result: { kind: "node", id: key, type: key, def: LiteGraph.getNodeDefinition(key), ranges: [], favorite: usage.isFavorite(key) } };
            const entry = this.search.resolveItem(key, { graph: this.canvas.graph });
            if (!entry || (LiteGraph.profiles?.active && !LiteGraph.profiles.offers(entry.def.type, { canvas: this.canvas }))) return null;
            const result = { kind: entry.provider.kind, id: entry.key, type: entry.def.type, def: entry.def, ranges: [], provider: entry.provider.id, item: entry.item, favorite: usage.isFavorite(key) };
            return { kind: "result", name: this._nameOf(result), def: entry.def, result };
        };
        const favorites = usage.favorites().map(resolve).filter(Boolean);
        if (favorites.length) rows.push({ kind: "header", label: "Favourites" }, ...favorites);
        const seen = new Set(favorites.map((row) => row.result.id));
        const recent = usage.recent().filter((key) => !seen.has(key)).map(resolve).filter(Boolean).slice(0, NodeSearchBox.BROWSE_RECENT);
        if (recent.length) rows.push({ kind: "header", label: "Recent" }, ...recent);
        const categories = this._subcategories("");
        if (categories.length) {
            rows.push({ kind: "header", label: "Categories" });
            for (const category of categories) rows.push({ kind: "category", path: category.path, count: category.count });
        }
        this._render(rows, favorites.length + recent.length + categories.length);
    }

    _render(rows, total, { keep = false } = {}) {
        if (!keep) this.list.textContent = "";
        this.rows = rows;
        this.selectedIndex = -1;
        rows.forEach((row, index) => {
            row.element = row.kind === "header" ? this._headerElement(row) : this._rowElement(row, index);
            this.list.append(row.element);
        });
        const shown = rows.filter((row) => row.kind === "result" || row.kind === "custom").length;
        const categories = rows.filter((row) => row.kind === "category").length;
        const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
        if (shown) this.count.textContent = total > shown ? `${shown} of ${plural(total, "result")}` : plural(shown, "result");
        else if (categories) this.count.textContent = categories === 1 ? "1 category" : `${categories} categories`;
        else this.count.textContent = this.lastQuery ? "No matches" : "";
        this.input.setAttribute("aria-expanded", rows.length ? "true" : "false");
        // the first row is the default for Enter; it is shown selected only after a key moves to it
        this.input.removeAttribute("aria-activedescendant");
        this._markDefault();
        this._renderDetails(this._detailsRow());
        this._clamp();
    }

    /** outlines the row Enter adds while no row is selected (the first one) */
    _markDefault() {
        for (const row of this.rows) row.element?.classList.remove("lg-sb-default");
        if (this.selectedIndex >= 0) return;
        this.rows[this._firstSelectable(1)]?.element?.classList.add("lg-sb-default");
    }

    /** the row the details pane shows when the mouse is not on one: the selection, else the first result */
    _detailsRow() {
        return this.rows[this.selectedIndex] ?? this.rows.find((row) => row.kind === "result" || row.kind === "custom") ?? null;
    }

    _headerElement(row) {
        const element = this._el("div", "lg-sb-group", row.label);
        element.setAttribute("role", "presentation");
        return element;
    }

    _rowElement(row, index) {
        const element = this._el("div", "litegraph lite-search-item");
        element.id = `${this.id}-opt-${index}`;
        element.setAttribute("role", "option");
        element.setAttribute("aria-selected", "false");
        element.addEventListener("click", () => this.choose(index));
        if (row.kind !== "category") element.addEventListener("mouseenter", () => this._renderDetails(row));
        element.addEventListener("mousedown", (event) => event.preventDefault()); // keep the input focused

        if (row.kind === "category") {
            element.classList.add("lg-sb-category");
            element.dataset.category = row.path;
            element.append(this._el("span", "lg-sb-icon", "▸"));
            const main = this._el("span", "lg-sb-main");
            main.append(this._el("span", "lg-sb-title", row.path.split("/").pop()));
            if (row.path.includes("/")) main.append(this._el("span", "lg-sb-path", row.path.split("/").slice(0, -1).join(" / ")));
            element.append(main, this._el("span", "lg-sb-badge lg-sb-count-badge", row.count));
            return element;
        }

        element.dataset.type = escape(row.name);
        const result = row.result;
        const def = row.def;
        element.dataset.kind = result?.kind ?? "node";
        if (result?.group === "generic") element.classList.add("generic_type");
        if (result?.group === "other") element.classList.add(this.options.do_type_filter ? "not_in_filter" : "lg-sb-other");
        if (result?.provider === "presets") element.classList.add("searchbox_extra");
        else if (result && result.kind !== "node") element.classList.add(`search_provider_${result.kind}`);

        const icon = typeof def?.icon === "string" && def.icon.length <= 4 ? def.icon : "";
        element.append(this._el("span", "lg-sb-icon", icon));
        const main = this._el("span", "lg-sb-main");
        main.append(this._titleElement(def?.title ?? row.name, result?.ranges ?? []));
        const category = String(def?.category ?? "").replace(/^\/+|\/+$/g, "");
        if (category) main.append(this._el("span", "lg-sb-path", category.split("/").join(" / ")));
        element.append(main);
        if (this.showSlots && def && this.search) {
            const known = this.search.knownSlots(def, { probe: NodeSearch.probeSetting() });
            // nothing declared and nothing in the slot-type registry: no slot column
            if (known.inputs?.length || known.outputs?.length) element.append(this._slotsElement(def, result, known));
        }
        element.append(this._badgesElement(def, result));
        if (def && this.search) element.append(this._starElement(index));
        return element;
    }

    _titleElement(title, ranges) {
        const element = this._el("span", "lg-sb-title");
        const text = String(title);
        let at = 0;
        for (const [start, end] of ranges) {
            if (start < at || start >= text.length) continue;
            if (start > at) element.append(text.slice(at, start));
            element.append(this._el("mark", null, text.slice(start, Math.min(end, text.length))));
            at = Math.min(end, text.length);
        }
        if (at < text.length) element.append(text.slice(at));
        return element;
    }

    /** the slot of the result that connects to the context `from` ("output": one of its inputs) */
    _offeredSlot(result, from) {
        if (!result?.slots) return null;
        const contexts = this.contexts();
        const index = contexts.findIndex((context) => context.from === from);
        return index >= 0 ? result.slots[index] ?? null : null;
    }

    _slotsElement(def, result, known = this.search.knownSlots(def, { probe: NodeSearch.probeSetting() })) {
        const element = this._el("span", "lg-sb-slots");
        const side = (list, from) => {
            const box = this._el("span", "lg-sb-side");
            const all = list ?? [];
            const offered = this._offeredSlot(result, from);
            const isOffered = (slot, position) => !!offered && (offered.index >= 0
                ? (slot.index >= 0 ? slot.index : position) === offered.index
                : String(slot.type) === String(offered.type));
            // the first slots, and always the one that connects
            let shown = all.slice(0, NodeSearchBox.ROW_SLOTS).map((slot, position) => ({ slot, position }));
            const linkAt = all.findIndex((slot, position) => isOffered(slot, position));
            if (linkAt >= NodeSearchBox.ROW_SLOTS) shown = [...shown.slice(0, -1), { slot: all[linkAt], position: linkAt }];
            // index -1: only the types are known (the slot-type registry), in no order: the one that connects goes first
            if (all.length && all.every((slot) => slot.index < 0)) {
                box.title = "Slot types from the slot-type registry";
                shown.sort((a, b) => isOffered(b.slot, b.position) - isOffered(a.slot, a.position));
            }
            let marked = false;
            for (const { slot, position } of shown) {
                const name = NodeSearchBox._typeName(slot.type);
                // several accepted types ("number,array,object"): the first and how many more
                const parts = name.split(",").filter(Boolean);
                const chip = this._el("span", "lg-sb-slot", parts.length > 1 ? `${parts[0]}+${parts.length - 1}` : name);
                chip.title = slot.name ? `${slot.name}: ${name}` : name;
                const color = this._typeColor(slot.type);
                if (color) chip.style.borderColor = color;
                if (!marked && isOffered(slot, position)) {
                    chip.classList.add("lg-sb-slot-link");
                    chip.title += " (connects)";
                    marked = true;
                }
                box.append(chip);
            }
            if (all.length > shown.length) box.append(this._el("span", "lg-sb-slot lg-sb-more", `+${all.length - shown.length}`));
            return box;
        };
        element.append(side(known.inputs, "output"), this._el("span", "lg-sb-arrow", "→"), side(known.outputs, "input"));
        return element;
    }

    _badgesElement(def, result) {
        const element = this._el("span", "lg-sb-badges");
        const badge = (text, className) => element.append(this._el("span", `lg-sb-badge ${className ?? ""}`.trim(), text));
        if (result && result.kind !== "node") badge(result.kind, `lg-sb-kind-${result.kind}`);
        if (result?.group === "generic") badge("any", "lg-sb-generic");
        if (def?.deprecated) badge("deprecated", "lg-sb-deprecated");
        if (def?.experimental) badge("experimental", "lg-sb-experimental");
        if (def?.pack && !def.pack.builtin && def.pack.id) badge(NodeSearch.packTitle(def.pack), "lg-sb-pack");
        return element;
    }

    _usageKey(row) {
        return row?.result?.id ?? row?.name ?? null;
    }

    _starElement(index) {
        const row = this.rows[index];
        const on = this.search.usage.isFavorite(this._usageKey(row));
        const star = this._el("button", "lg-sb-star", on ? "★" : "☆");
        star.type = "button";
        star.tabIndex = -1;
        star.setAttribute("aria-pressed", String(on));
        star.setAttribute("aria-label", on ? "Remove from favourites" : "Add to favourites");
        star.addEventListener("mousedown", (event) => event.preventDefault());
        star.addEventListener("click", (event) => {
            event.stopPropagation();
            this.toggleFavorite(index);
        });
        return star;
    }

    /** Ctrl+D or the star: adds or removes the row's type (or item) from the favourites. */
    toggleFavorite(index) {
        const row = this.rows[index];
        const key = this._usageKey(row);
        if (!key || !this.search || row.kind === "category") return false;
        const wasSelected = index === this.selectedIndex;
        const on = this.search.usage.toggleFavorite(key);
        if (this._browsing()) {
            this.refresh();
            const at = this.rows.findIndex((other) => other.kind === "result" && this._usageKey(other) === key);
            if (at >= 0 && wasSelected) this.selectRow(at);
            return on;
        }
        const star = row.element?.querySelector(".lg-sb-star");
        if (star) {
            star.textContent = on ? "★" : "☆";
            star.setAttribute("aria-pressed", String(on));
            star.setAttribute("aria-label", on ? "Remove from favourites" : "Add to favourites");
        }
        return on;
    }

    _renderDetails(row) {
        const pane = this.details;
        if (!pane) return;
        pane.textContent = "";
        const def = row?.def;
        if (!def) {
            pane.hidden = true;
            return;
        }
        pane.hidden = false;
        pane.append(this._el("div", "lg-sb-d-title", def.title ?? row.name));
        const kind = row.result?.kind && row.result.kind !== "node" ? `${row.result.kind} · ` : "";
        pane.append(this._el("code", "lg-sb-d-type", kind + def.type));
        if (def.description) pane.append(this._el("p", "lg-sb-d-desc", def.description));
        if (def.usage) pane.append(this._el("p", "lg-sb-d-usage", def.usage));
        if (this.search) {
            const known = this.search.knownSlots(def, { probe: NodeSearch.probeSetting() });
            const list = (label, slots) => {
                if (!slots?.length) return;
                const box = this._el("div", "lg-sb-d-slots");
                box.append(this._el("span", "lg-sb-d-label", label));
                for (const slot of slots) box.append(this._el("div", "lg-sb-d-slot", slot.name ? `${slot.name}: ${NodeSearchBox._typeName(slot.type)}` : NodeSearchBox._typeName(slot.type)));
                pane.append(box);
            };
            list("Inputs", known.inputs);
            list("Outputs", known.outputs);
        }
        const meta = [NodeSearch.packTitle(def.pack), def.source && def.source !== "core" ? def.source : null, ...(def.tags ?? []).map((tag) => `#${tag}`)].filter(Boolean);
        if (meta.length) pane.append(this._el("div", "lg-sb-d-meta", meta.join(" · ")));
    }

    // ---- insertion --------------------------------------------------------------------------------------

    /**
     * Acts on a row: a category is entered; a result is added (Enter). `keepOpen` (Shift+Enter)
     * keeps the box open for another one.
     */
    choose(index, { keepOpen = false } = {}) {
        const row = this.rows[index];
        if (!row || row.kind === "header") return null;
        if (row.kind === "category") {
            this.enterCategory(row.path);
            return null;
        }
        return this.select(row.name, row.result ?? null, { keepOpen });
    }

    /** where the next node goes: the click, then below the nodes added while the box stayed open */
    _insertPos() {
        const last = this.inserted[this.inserted.length - 1];
        if (last) return [last.pos[0], last.pos[1] + (last.size?.[1] ?? 60) + 40];
        if (this.event) return this.canvas.convertEventToCanvasOffset(this.event);
        // CSS pixels: element.width/height are backing-store pixels (twice as many at devicePixelRatio 2)
        const element = this.canvas.canvas;
        const rect = element.getBoundingClientRect();
        return this.canvas.convertCanvasToOffset([(rect.width || element.width || 0) * 0.5, (rect.height || element.height || 0) * 0.5]);
    }

    /**
     * Adds the node for a name (as 0.18's search box: the hook onSearchBoxSelection may handle it),
     * connects it to the dragged link through the slot the search offered, and records the usage.
     * The node, its position and its links are one undo step.
     * @returns {object|null} the node
     */
    select(name, result = null, { keepOpen = false } = {}) {
        if (!name) {
            this.close();
            return null;
        }
        const canvas = this.canvas;
        const options = this.options;
        const handled = canvas.processCallbackHandlers?.("onSearchBoxSelection", { def_cb: canvas.onSearchBoxSelection }, name, this.event, canvas);
        if (CallbackHandler.is(handled, true)) {
            this.close();
            return null;
        }
        const extra = result
            ? (result.provider === "presets" ? result.item?.extra : null)
            : LiteGraph.searchbox_extras?.[name.toLowerCase()];
        const usageKey = result?.id ?? (extra ? "presets:" + name.toLowerCase() : name);
        const type = extra ? extra.type : name;
        const providerItem = result?.provider && !extra
            ? result
            : (!result && !extra ? this.search?.resolveItem?.(name, { graph: canvas.graph }) : null);
        const splice = options.splice_link;
        const graph = canvas.graph;
        const pos = this._insertPos();
        let node = null;
        if (!splice) {
            graph.beforeChange();
            graph.beginTransaction("insertNode");
        }
        // every exit below (failure, early return, exception) closes the change
        try {
            if (providerItem && splice) {
                // splicing needs a node outside the graph: only providers that create one
                node = this.search.insertItem(providerItem, { graph, canvas, pos, detached: true });
            } else if (providerItem) {
                node = this.search.insertItem(providerItem, { graph, canvas, pos, transact: false, record: false });
            } else {
                node = LiteGraph.createNode(type);
            }
            if (!node) {
                LiteGraph.log_warn("searchbox", "select", "failed creating the node", name);
                this.close();
                return null;
            }
            if (!splice && !(providerItem && node.graph)) {
                node.pos = pos;
                if (!graph.add(node, false, { doProcessChange: false })) node = null; // refused: the host was told why
            }
            if (!node) {
                this.close();
                return null;
            }
            if (extra?.data) NodeSearch.applyPresetData(node, extra.data);
            if (splice) {
                if (!canvas._insertNodeOnLink(splice, node)) {
                    canvas.showExecutionNotice?.("Choose a node that can connect to both sides of this link.");
                    return null;
                }
                this.search?.usage?.record(usageKey);
                this.close();
                return node;
            }
            this._connect(node, result);
            graph.onGraphChanged({ action: "insertNode" }); // the add itself skips history
            this.search?.usage?.record(usageKey);
        } finally {
            if (!splice) {
                graph.commitTransaction();
                graph.afterChange();
            }
        }
        if (keepOpen) {
            this.inserted.push(node);
            canvas.setDirty?.(true, true);
            this.input.focus();
        } else {
            this.close();
        }
        return node;
    }

    /** the output index of `node_from` (or input of `node_to`) that the link is dragged from */
    _anchorSlot(node, input) {
        const from = this.options.slot_from;
        const find = (name) => (input ? node.findInputSlot(name) : node.findOutputSlot(name));
        switch (typeof from) {
            case "string": return find(from);
            case "number": return from;
            case "object": {
                if (from === null) return 0;
                let index = from.name || (!input && from.name === "") ? find(from.name) : -1;
                if (index === -1 && from.slot_index !== undefined) index = from.slot_index;
                return index;
            }
            default: return 0;
        }
    }

    /** connects the new node to node_from / node_to: the offered slot when the canvas accepts it, else by type */
    _connect(node, result) {
        const { node_from: nodeFrom, node_to: nodeTo } = this.options;
        if (nodeFrom) {
            const index = this._anchorSlot(nodeFrom, false);
            const output = nodeFrom.outputs?.[index];
            if (output && index > -1) {
                const offered = this._resolveOffered(result, node, "output", output.type);
                const linked = offered && node.inputs?.[offered.index] && LiteGraph.isValidConnection(output.type, node.inputs[offered.index].type)
                    ? nodeFrom.connect(index, node, offered.index) : null;
                if (!linked) nodeFrom.connectByType(index, node, output.type);
            } else {
                LiteGraph.log_warn("searchbox", "connect", "no slot on node_from", this.options.slot_from);
            }
        }
        // an input takes one link: with Shift+Enter only the first node connects to it
        if (nodeTo && !this.inserted.length) {
            const index = this._anchorSlot(nodeTo, true);
            const input = nodeTo.inputs?.[index];
            if (input && index > -1) {
                const offered = this._resolveOffered(result, node, "input", input.type);
                const linked = offered && node.outputs?.[offered.index] && LiteGraph.isValidConnection(node.outputs[offered.index].type, input.type)
                    ? node.connect(offered.index, nodeTo, index) : null;
                if (!linked) nodeTo.connectByTypeOutput(index, node, input.type);
            } else {
                LiteGraph.log_warn("searchbox", "connect", "no slot on node_to", this.options.slot_from);
            }
        }
    }

    /** the slot the search offered on the new node; when it only knew the type, the node's best slot */
    _resolveOffered(result, node, from, type) {
        const offered = this._offeredSlot(result, from);
        if (offered && offered.index >= 0) return offered;
        return this.search?.bestNodeSlot?.(node, { from, type: offered?.type ?? type }) ?? null;
    }
}
