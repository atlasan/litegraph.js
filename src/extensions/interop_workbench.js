import { Interop, interopSourceText, isInteropNode, showInteropExport, showInteropImport } from "./interop_core.js";

/**
 * The parts of an editor for another host's graphs, around a canvas the page already has: a toolbar,
 * the host's node list, and an inspector with the node's settings, its original data and a report.
 * Each part goes into an element the page gives; parts without an element are left out.
 *
 *     const workbench = new InteropWorkbench(canvas, { toolbar, palette, inspector, format: "node-red" });
 *     workbench.dispose();
 *
 * Names, descriptions and data of the other editor are only ever shown as text. Edits are one undo
 * step each. Nothing runs.
 */

const INTEROP_DRAG_MIME = "application/x-litegraph-interop";
const INTEROP_LONG_TEXT = 60;
const INTEROP_TABS = [["node", "Node"], ["source", "Original"], ["report", "Report"]];
const INTEROP_LEVELS = ["", "can be viewed", "can be edited and sent back"];

export class InteropWorkbench {

    constructor(canvas, { toolbar = null, palette = null, inspector = null, format = null } = {}) {
        this.canvas = canvas;
        this.format = Interop.formats().some((entry) => entry.id === format) ? format : Interop.formats()[0]?.id ?? "";
        this.tab = "node";
        this.query = "";
        this.issues = [];
        this._parts = { toolbar, palette, inspector };
        this._disposers = [];
        this._document = canvas.canvas.ownerDocument;
        this._listenGraph();
        const refresh = () => this._schedule();
        this._listen(canvas.events, "selection-changed", refresh);
        this._listen(canvas.events, "canvas-graph-changed", () => { this._listenGraph(); refresh(); });
        this._listen(canvas.events, "disposed", () => this.dispose());
        this._disposers.push(Interop.onChange(() => this._formatsChanged()));
        if (palette) this._acceptDrops();
        for (const [part, element] of Object.entries(this._parts)) element?.classList.add("lg-interop", `lg-interop-${part}`);
        this._drawToolbar();
        this._drawPalette();
        this._drawInspector();
    }

    dispose() {
        if (this._disposed) return;
        this._disposed = true;
        this._stopGraph?.();
        for (const dispose of this._disposers.splice(0)) dispose();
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
        const result = Interop.write(this.canvas.graph, { format: this.format, complete: true });
        this._setIssues(result.issues);
        return result;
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
        const file = this._element("input", { type: "file", accept: ".json,.txt,.canvas", hidden: true, onchange: () => this._openFile(file) });
        const known = Interop.paletteTypes(this.format).length;
        const level = !format ? "No format is turned on"
            : `Its graphs ${INTEROP_LEVELS[Math.max(format.support.import, format.support.export)] || "can be read"}${known ? `; ${known} node types can be created here` : ""}`;
        toolbar.replaceChildren(select,
            this._button("Paste…", () => showInteropImport(this.canvas)),
            this._button("Open…", () => file.click()), file,
            this._button("Copy as…", () => showInteropExport(this.canvas, this.format), { disabled: !format?.support.export }),
            this._button("Save file", () => this._saveFile(), { disabled: !format?.support.export }),
            this._button("Load node list…", () => list.click()),
            this._element("span", { className: "lg-interop-level", role: "status", text: level }));
        const list = this._element("input", { type: "file", accept: ".json", hidden: true, onchange: () => this._openPalette(list) });
        toolbar.append(list);
    }

    async _openFile(input) {
        const [file] = input.files;
        input.value = "";
        if (file) showInteropImport(this.canvas, { text: await file.text(), pos: [0, 0], name: file.name });
    }

    async _openPalette(input) {
        const [file] = input.files;
        input.value = "";
        if (!file) return;
        try {
            this._disposers.push(Interop.addPalette(await file.text()));
        } catch (error) {
            this._setIssues([{ level: "error", code: "palette", message: `${file.name}: ${error.message}` }]);
        }
    }

    _saveFile() {
        const result = this.exportFile();
        if (!result.ok) return;
        const { URL, Blob } = this._document.defaultView;
        const url = URL.createObjectURL(new Blob([result.text], { type: "application/json" }));
        this._element("a", { href: url, download: `${this.format}-graph.json` }).click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    _drawPalette() {
        const { palette } = this._parts;
        if (!palette) return;
        const types = Interop.paletteTypes(this.format);
        const list = this._element("div", { className: "lg-interop-types" });
        const draw = () => {
            const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
            const shown = types.filter((entry) => words.every((word) => `${entry.title} ${entry.type} ${entry.category} ${entry.description}`.toLowerCase().includes(word)));
            const sections = new Map();
            for (const entry of shown) {
                const name = entry.config ? "configuration" : entry.category;
                sections.set(name, [...(sections.get(name) ?? []), entry]);
            }
            list.replaceChildren(...[...sections].sort(([a], [b]) => (a === "configuration") - (b === "configuration")).map(([category, entries]) =>
                this._element("details", { open: true }, [this._element("summary", { text: category }), ...entries.map((entry) => this._typeButton(entry))])));
            if (!shown.length) {
                list.append(this._element("p", { text: types.length ? "No node matches." : "No node list for this editor yet. Pasting and opening graphs works without one; “Load node list…” adds one made with lg palette." }));
            }
        };
        const search = this._element("input", { type: "search", placeholder: "Search nodes", "aria-label": "Search nodes", oninput: () => {
            this.query = search.value;
            draw();
        } });
        search.value = this.query;
        palette.replaceChildren(...(types.length ? [search] : []), list);
        draw();
    }

    _typeButton(entry) {
        const ports = entry.config ? "configuration" : `${entry.inputs} in, ${entry.outputs} out`;
        const button = this._button(entry.title, () => this.create(entry.type), { draggable: "true", title: `${entry.type} · ${ports}${entry.description ? `\n${entry.description}` : ""}`,
            ondragstart: (event) => {
                event.dataTransfer.setData(INTEROP_DRAG_MIME, entry.type);
                event.dataTransfer.effectAllowed = "copy";
            } });
        const swatch = this._element("span", { className: "lg-interop-swatch", "aria-hidden": "true" });
        swatch.style.backgroundColor = entry.color; // the browser drops anything that is not a colour
        button.prepend(swatch);
        return button;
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
        else if (!this.node) body.append(this._element("p", { text: "Select one node of another editor." }));
        else if (this.tab === "source") body.append(this._element("pre", { text: interopSourceText(this.node), tabindex: "0", "aria-label": "Original data" }));
        else this._drawFields(body, this.node);
        inspector.replaceChildren(tabs, body);
        const again = focused?.name && [...inspector.querySelectorAll("[data-focus]")].find((element) => element.dataset.focus === focused.name);
        if (!again) return;
        again.focus();
        try { if (typeof focused.start === "number") again.setSelectionRange(focused.start, focused.end); } catch { /* not a text field */ }
    }

    _drawReport(body) {
        const { graph } = this.canvas;
        const count = Interop.writable(graph).find((entry) => entry.id === this.format)?.count ?? 0;
        const written = count ? Interop.write(graph, { format: this.format, complete: true }).issues : [];
        const section = (title, issues, none) => [this._element("h3", { text: title }),
            issues.length ? this._element("ul", {}, issues.map((issue) => this._element("li", { text: issue.message, "data-level": issue.level }))) : this._element("p", { text: none })];
        body.append(...(this.issues.length ? section("Last action", this.issues, "") : []),
            ...section("When written back", written, count ? "Nothing is lost or missing, as far as this can be known here." : "There are no nodes to write yet."));
    }

    _drawFields(body, node) {
        const id = node.type.slice(Interop.NODE_TYPE_PREFIX.length);
        const entry = Interop.paletteType(id, node.interop.type);
        body.append(this._element("h3", { text: node.interop.type }));
        if (entry?.description) body.append(this._element("p", { text: entry.description }));
        const names = [...new Set([...Object.keys(entry?.fields ?? {}), ...Object.keys(node.properties ?? {})])];
        for (const name of names) body.append(this._field(node, id, name, entry?.fields[name] ?? {}));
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
        if (field.ref) {
            const choices = node.graph._nodes.filter((other) => other.type === node.type && other.interop.type === field.ref);
            input = this._element("select", { ...attributes, onchange: () => set(input.value) }, [this._element("option", { value: "", text: "none" }),
                ...choices.map((other) => this._element("option", { value: other.interop.key, text: other.title }))]);
            if (value && !choices.some((other) => other.interop.key === value)) input.append(this._element("option", { value, text: `${value} (not in this graph)` }));
            input.value = value ?? "";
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
        return this._element("label", { "data-required": field.required && (value === "" || value === undefined || value === null) }, [this._element("span", { text: field.required ? `${name} *` : name }), input]);
    }
}
