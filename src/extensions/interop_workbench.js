import { LiteGraph } from "../litegraph.js";
import { Interop, copyInteropText, interopSourceText, isInteropNode, showInteropExport, showInteropImport } from "./interop_core.js";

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
const INTEROP_TABS = [["node", "Node"], ["source", "Original"], ["report", "Report"]];
const INTEROP_LEVELS = ["", "can be viewed", "can be edited and sent back"];

export class InteropWorkbench {

    constructor(canvas, { toolbar = null, palette = null, inspector = null, format = null, packs = [], kept = null, lists = null } = {}) {
        this.canvas = canvas;
        canvas.interop_workbench = this; // files LiteGraph would open itself are for the workbench here
        this.format = Interop.formats().some((entry) => entry.id === format) ? format : Interop.formats()[0]?.id ?? "";
        this.tab = "node";
        this.query = "";
        this.issues = [];
        this.fileName = "";
        this._parts = { toolbar, palette, inspector };
        this._disposers = [];
        this._packs = packs.map((pack) => ({ ...pack, remove: null, loading: null }));
        this._keptStore = kept;
        this._listStore = lists;
        this._lists = []; // loaded by the user: {name, palette, remove}
        this._kept = new Map(); // format -> {entries, remove}
        this._document = canvas.canvas.ownerDocument;
        this._listenGraph();
        const refresh = () => this._schedule();
        this._listen(canvas.events, "selection-changed", refresh);
        this._listen(canvas.events, "canvas-graph-changed", () => { this._listenGraph(); refresh(); });
        this._listen(canvas.events, "disposed", () => this.dispose());
        this._disposers.push(Interop.onChange(() => this._formatsChanged()));
        if (palette) this._acceptDrops();
        for (const [part, element] of Object.entries(this._parts)) element?.classList.add("lg-interop", `lg-interop-${part}`);
        try {
            this._loadKept(kept?.load() ?? "");
        } catch (error) {
            this._setIssues([{ level: "warn", code: "kept-nodes", message: `Your kept nodes could not be loaded: ${error.message}` }]);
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
        for (const { remove } of [...this._packs, ...this._kept.values(), ...this._lists.splice(0)]) remove?.();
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
        const { ds } = this.canvas;
        const middle = [0, 1].map((axis) => (this.canvas.canvas[axis ? "clientHeight" : "clientWidth"] || 0) / 2 / ds.scale - ds.offset[axis]);
        // several clicks in a row do not hide one node behind the other
        while (!pos && this.canvas.graph?._nodes.some((node) => Math.abs(node.pos[0] - middle[0]) < 10 && Math.abs(node.pos[1] - middle[1]) < 10)) middle.forEach((_value, axis) => { middle[axis] += 30; });
        const result = Interop.create(this.canvas, this.format, type, { pos: pos ?? middle });
        this._setIssues(result.issues);
        return result.node;
    }

    /** the whole graph as a file the other editor opens, with its report */
    exportFile() {
        const result = Interop.write(this.canvas.graph, { format: this.format, complete: true, verify: true });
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
        const { ok, format, entry, issues } = Interop.keep(this.canvas.graph, nodes, { title, groups });
        this._setIssues(issues);
        if (!ok) return null;
        this._setKept(format, [...(this._kept.get(format)?.entries ?? []), entry]);
        this._storeKept();
        return entry;
    }

    /** removes a kept entry; nodes made from it stay */
    forget(id) {
        for (const [format, { entries }] of [...this._kept]) {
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
                this._setIssues([{ level: "error", code: "palette", message: `${pack.title}: ${error.message}` }]);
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
        const remove = entries.length ? Interop.addPalette({ litegraph_palette: 1, format, types: entries }) : null;
        const before = this._kept.get(format)?.remove;
        this._kept.set(format, { entries, remove });
        before?.();
        this._formatsChanged();
    }

    _loadKept(text) {
        const lists = text ? JSON.parse(text) : [];
        if (!Array.isArray(lists)) throw new TypeError("the stored list is damaged");
        for (const { format, types } of lists) this._setKept(format, types);
    }

    _storeKept() {
        const lists = [...this._kept].filter(([, { entries }]) => entries.length).map(([format, { entries }]) => ({ litegraph_palette: 1, format, types: entries }));
        try {
            this._keptStore?.save(JSON.stringify(lists));
        } catch (error) {
            this._setIssues([{ level: "warn", code: "kept-nodes", message: `Kept until this page closes, because storing failed: ${error.message}` }]);
        }
    }

    // ---- what it follows ----

    _listen(target, type, listener) {
        target.on(type, listener);
        this._disposers.push(() => target.off(type, listener));
    }

    _listenGraph() {
        this._stopGraph?.();
        const { graph } = this.canvas;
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

    _element(tag, { text, className, ...attributes } = {}, children = []) {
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
        return this._element("button", { type: "button", text, onclick, ...attributes });
    }

    _drawToolbar() {
        const { toolbar } = this._parts;
        if (!toolbar) return;
        const formats = Interop.formats();
        const format = formats.find((entry) => entry.id === this.format);
        const select = this._element("select", { "aria-label": "Editor to work with", onchange: () => this.setFormat(select.value) },
            formats.map(({ id, title }) => this._element("option", { value: id, text: title })));
        select.value = this.format;
        const file = this._element("input", { type: "file", accept: ".json,.txt,.canvas,.gltf", hidden: true, onchange: () => this._openFile(file) });
        const known = Interop.paletteTypes(this.format).filter((entry) => !entry.hidden).length;
        const level = !format ? "No format is turned on"
            : `Its graphs ${INTEROP_LEVELS[Math.max(format.support.import, format.support.export)] || "can be read"}${known ? `; ${known} node types can be created here` : ""}`;
        toolbar.replaceChildren(select,
            this._button("Paste…", () => showInteropImport(this.canvas)),
            this._button("Open…", () => file.click()), file,
            this._button("Copy", () => this.copy(), { disabled: !format?.support.export, title: "Copies the selected nodes, or all, as text of the other editor" }),
            this._button("Save file", () => this._saveFile(), { disabled: !format?.support.export, title: "Saves the whole graph as a file of the other editor" }),
            this._element("span", { className: "lg-interop-level", role: "status", text: level }));
    }

    async _openFile(input) {
        const [file] = input.files;
        input.value = "";
        if (!file) return;
        this.fileName = file.name;
        showInteropImport(this.canvas, { text: await file.text(), pos: [0, 0], name: file.name });
    }

    async _openPalette(input) {
        const [file] = input.files;
        input.value = "";
        if (!file) return;
        try {
            const palette = Interop.readPalette(await file.text());
            this._addList(file.name, palette);
            this._storeLists();
            const { problems = [], format } = palette;
            if (format !== this.format) this.setFormat(format);
            this._drawPalette();
            this._setIssues(problems.slice(0, 50).map((problem) => ({ level: "info", code: "palette", message: `Left out: ${problem}` })));
        } catch (error) {
            this._setIssues([{ level: "error", code: "palette", message: `${file.name}: ${error.message}` }]);
        }
    }

    /** a list of the same name is replaced */
    _addList(name, palette) {
        const remove = Interop.addPalette(palette);
        const old = this._lists.find((list) => list.name === name);
        this._lists = [...this._lists.filter((list) => list !== old), { name, palette, remove }];
        old?.remove();
    }

    /** lists the user loaded earlier; the host may keep them in a slow place */
    async _loadLists() {
        try {
            for (const { name, palette } of (await this._listStore?.load()) ?? []) if (!this._disposed && !this._lists.some((list) => list.name === name)) this._addList(name, palette);
        } catch (error) {
            this._setIssues([{ level: "warn", code: "palette", message: `Your node lists could not be loaded: ${error.message}` }]);
        }
        if (!this._disposed) this._drawPalette();
    }

    async _storeLists() {
        try {
            await this._listStore?.save(this._lists.map(({ name, palette }) => ({ name, palette })));
        } catch (error) {
            this._setIssues([{ level: "warn", code: "palette", message: `The node list works now, but could not be stored: ${error.message}` }]);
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
        const { URL, Blob } = this._document.defaultView;
        const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
        this._element("a", { href: url, download: name }).click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    _drawPalette() {
        const { palette } = this._parts;
        if (!palette) return;
        const types = Interop.paletteTypes(this.format).filter((entry) => !entry.hidden);
        const list = this._element("div", { className: "lg-interop-types" });
        const draw = () => {
            const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
            const shown = types.filter((entry) => words.every((word) => `${entry.title} ${entry.type} ${entry.category} ${entry.description}`.toLowerCase().includes(word)));
            const sections = new Map();
            for (const entry of shown) {
                const name = entry.config && !entry.sample ? "configuration" : entry.category;
                sections.set(name, [...(sections.get(name) ?? []), entry]);
            }
            list.replaceChildren(...[...sections].sort(([, [a]], [, [b]]) => !!b.sample - !!a.sample || a.config - b.config).map(([category, entries]) =>
                this._element("details", { open: true }, [this._element("summary", { text: category.replaceAll("_", " ") }), ...entries.map((entry) => this._typeButton(entry))])));
            if (!shown.length) {
                list.append(this._element("p", { text: types.length ? "No node matches." : "No node list for this editor yet. Paste or open a graph, select nodes and choose “Keep in the node list” to use them again." }));
            }
        };
        const search = this._element("input", { type: "search", placeholder: "Search nodes", "aria-label": "Search nodes", oninput: () => {
            this.query = search.value;
            draw();
        } });
        search.value = this.query;
        palette.replaceChildren(...(types.length ? [search] : []), list, this._drawLists());
        draw();
    }

    /** the switches of the node lists */
    _drawLists() {
        const file = this._element("input", { type: "file", accept: ".json", hidden: true, onchange: () => this._openPalette(file) });
        const rows = this._packs.filter((pack) => (pack.format ?? "node-red") === this.format).map((pack) => {
            const input = this._element("input", { type: "checkbox", onchange: () => this.setPack(pack.id, input.checked) });
            input.checked = !!pack.remove || !!pack.wanted;
            return this._element("label", { title: pack.description }, [input, this._element("span", { text: pack.title })]);
        });
        for (const { name } of this._lists.filter(({ palette }) => palette.format === this.format)) {
            rows.push(this._element("div", { className: "lg-interop-kept" }, [this._element("span", { text: name }), this._button("×", () => this.removeList(name), { title: `Remove the list ${name}`, "aria-label": `Remove the list ${name}` })]));
        }
        const { hint } = Interop.formats().find((format) => format.id === this.format) ?? {};
        if (hint) rows.push(this._element("p", { text: hint }));
        const kept = this._kept.get(this.format)?.entries.length;
        const lists = this._element("details", { className: "lg-interop-lists", open: this._listsOpen, ontoggle: () => { this._listsOpen = lists.open; } }, [this._element("summary", { text: "Node lists" }), ...rows,
            this._button("Load a list…", () => file.click()), ...(kept ? [this._button(`Save my ${kept} kept`, () => this._saveKept())] : []), file]);
        return lists;
    }

    _saveKept() {
        this._download(JSON.stringify({ litegraph_palette: 1, format: this.format, types: this._kept.get(this.format).entries }, null, 1), `${this.format}-kept-nodes.json`);
    }

    _typeButton(entry) {
        const ports = entry.sample ? "kept" : entry.config ? "configuration" : `${entry.inputs} in, ${entry.outputs} out`;
        const button = this._button(entry.title, () => this.create(entry.id), { draggable: "true", title: `${entry.type} · ${ports}${entry.description ? `\n${entry.description}` : ""}`,
            ondragstart: (event) => {
                event.dataTransfer.setData(INTEROP_DRAG_MIME, entry.id);
                event.dataTransfer.effectAllowed = "copy";
            } });
        const swatch = this._element("span", { className: "lg-interop-swatch", "aria-hidden": "true" });
        swatch.style.backgroundColor = entry.color; // the browser drops anything that is not a colour
        button.prepend(swatch);
        if (!this._kept.get(this.format)?.entries.some((kept) => kept.id === entry.id)) return button;
        return this._element("div", { className: "lg-interop-kept" }, [button, this._button("×", () => this.forget(entry.id), { "aria-label": `Remove ${entry.title} from the list`, title: "Remove from the list" })]);
    }

    /** the one selected node of another editor */
    get node() {
        const nodes = Object.values(this.canvas.selected_nodes ?? {});
        return nodes.length === 1 && isInteropNode(nodes[0]) ? nodes[0] : null;
    }

    _drawInspector() {
        const { inspector } = this._parts;
        if (!inspector) return;
        const active = this._document.activeElement;
        const focused = inspector.contains(active) ? { name: active.dataset.focus, start: active.selectionStart, end: active.selectionEnd } : null;
        const body = this._element("div", { className: "lg-interop-body", role: "tabpanel" });
        const tabs = this._element("div", { role: "tablist" }, INTEROP_TABS.map(([id, text]) => this._button(text, () => {
            this.tab = id;
            this._drawInspector();
        }, { role: "tab", "aria-selected": String(this.tab === id), "data-focus": `tab:${id}` })));
        if (this.tab === "report") this._drawReport(body);
        else if (!this.node) {
            const count = this._selected.length;
            body.append(this._element("p", { text: count ? `${count} nodes selected.` : "Select a node to see its settings." }), ...(count ? [this._keepButton()] : []));
        }
        else if (this.tab === "source") body.append(this._element("pre", { text: interopSourceText(this.node), tabindex: "0", "aria-label": "Original data" }));
        else this._drawFields(body, this.node);
        inspector.replaceChildren(tabs, body);
        const again = focused?.name && [...inspector.querySelectorAll("[data-focus]")].find((element) => element.dataset.focus === focused.name);
        if (!again) return;
        again.focus();
        try { if (typeof focused.start === "number") again.setSelectionRange(focused.start, focused.end); } catch { /* not a text field */ }
    }

    _keepButton() {
        return this._button("Keep in the node list", () => this.keep(), { title: "Adds the selected nodes, with their settings and the wires between them, to the list. Credentials are left out", "data-focus": "keep" });
    }

    _drawReport(body) {
        const { graph } = this.canvas;
        const count = Interop.writable(graph).find((entry) => entry.id === this.format)?.count ?? 0;
        const written = count ? Interop.write(graph, { format: this.format, complete: true, verify: true }).issues : [];
        const section = (title, issues, none) => [this._element("h3", { text: title }),
            issues.length ? this._element("ul", {}, issues.map((issue) => this._element("li", { text: issue.message, "data-level": issue.level }))) : this._element("p", { text: none })];
        body.append(...(this.issues.length ? section("Last action", this.issues, "") : []),
            ...this._missingPacks().flatMap((pack) => [this._element("p", { text: `This graph has nodes of ${pack.title}.` }), this._button("Turn on its node list", () => this.setPack(pack.id, true), { "data-focus": `pack:${pack.id}` })]),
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
        body.append(this._element("h3", { text: node.interop.type }));
        if (entry?.description) body.append(this._element("p", { text: entry.description }));
        const names = [...new Set([...Object.keys(entry?.fields ?? {}), ...Object.keys(node.properties ?? {})])];
        for (const name of names) body.append(this._field(node, id, name, entry?.fields[name] ?? {}));
        if (Interop.formats().some((format) => format.id === id)) body.append(this._keepButton());
        if (!names.length) body.append(this._element("p", { text: "This node has no settings." }));
        if (entry?.credentials.length) body.append(this._element("p", { text: `Entered in the other editor, never stored here: ${entry.credentials.join(", ")}.` }));
    }

    _field(node, format, name, field) {
        const value = node.properties?.[name] ?? field.value;
        const set = (next) => node.graph?.transact("interop.field", () => {
            const previous = node.properties[name];
            node.setProperty(name, next);
            if (node.properties[name] !== previous) node.graph.onGraphChanged({ action: "propertyChanged", doSave: true });
        });
        const attributes = { "data-focus": `field:${name}`, disabled: !!this.canvas.read_only };
        let input;
        const needed = field.required || (field.ref && !field.optional && !!Interop.paletteType(format, field.ref));
        if (field.ref && !Array.isArray(value)) {
            const choices = node.graph._nodes.filter((other) => other.type === node.type && other.interop.type === field.ref);
            input = this._element("select", { ...attributes, onchange: () => set(input.value) }, [this._element("option", { value: "", text: "none" }),
                ...choices.map((other) => this._element("option", { value: other.interop.key, text: other.title }))]);
            if (value && !choices.some((other) => other.interop.key === value)) input.append(this._element("option", { value, text: `${value} (not in this graph)` }));
            input.value = value ?? "";
        } else if (field.choices?.length) {
            input = this._element("select", { ...attributes, onchange: () => set(choices[input.selectedIndex]) });
            const choices = field.choices.includes(value) || value === undefined ? field.choices : [value, ...field.choices];
            input.append(...choices.map((choice) => this._element("option", { text: choice === value && choices !== field.choices ? `${choice} (not offered)` : String(choice) })));
            input.selectedIndex = choices.indexOf(value);
        } else if (typeof value === "boolean") {
            input = this._element("input", { ...attributes, type: "checkbox", onchange: () => set(input.checked) });
            input.checked = value;
        } else if (typeof value === "number") {
            input = this._element("input", { ...attributes, type: "number", step: "any", onchange: () => { if (Number.isFinite(input.valueAsNumber)) set(input.valueAsNumber); } });
            input.value = String(value);
        } else if (value === undefined || typeof value === "string") {
            const long = /\n/.test(value ?? "") || (value ?? "").length > INTEROP_LONG_TEXT || ["func", "template", "initialize", "finalize"].includes(name);
            input = this._element(long ? "textarea" : "input", { ...attributes, spellcheck: "false", ...(long ? { rows: "6" } : { type: "text" }), onchange: () => set(input.value) });
            input.value = value ?? "";
        } else {
            input = this._element("textarea", { ...attributes, spellcheck: "false", rows: "5", onchange: () => {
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
            } });
            input.value = JSON.stringify(value, null, 1);
        }
        // the graph has its own keys: Delete in a field must not delete the node
        input.addEventListener("keydown", (event) => event.stopPropagation());
        return this._element("label", { "data-required": needed && (value === "" || (!!field.ref && !value)) }, [this._element("span", { text: needed ? `${name} *` : name }), input]);
    }
}
