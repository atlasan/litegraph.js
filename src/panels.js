import { LiteGraph } from "./litegraph.js";
import { LGraphCanvas } from "./lgraphcanvas.js";
import { KeybindingRegistry, GESTURE_GROUPS } from "./keybindings.js";
import { CallbackHandler } from "./callbackhandler.js";

/**
 * Side panels: the shell (sections, tabs, toolbar with search / sort / modified-only filter,
 * resizing, docking side), the property editors that fit each value type, and the two built-in
 * panels: graph options (Graph / Canvas / Settings tabs) and node details.
 *
 * `LGraphCanvas.createPanel` returns a panel built here and keeps its former API
 * (addWidget, addHTML, addButton, addSeparator, clear, close, toggleAltContent,
 * toggleFooterVisibility, content / alt_content / footer / title_element).
 *
 * Editors: `LiteGraph.registerPanelEditor(name, {create(ctx) -> {element, set(value), focus?, destroy?}})`.
 * Which editor a value gets is decided by LiteGraph.valueTypes.resolveEditor (see src/valuetypes.js).
 * See the panels and widgets plan (agents/plans/2026-11-22-panels-options-node-details.md).
 */

// ---- small DOM helpers (prefixed: the build concatenates modules into one scope) ----

function panelEl(doc, tag, className, text) {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
}

/** "render_connections_border" -> "Render connections border"; "showInfo" -> "Show info" */
function panelHumanize(name) {
    const text = String(name ?? "")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/[_.-]+/g, " ")
        .trim()
        .toLowerCase();
    return text ? text[0].toUpperCase() + text.slice(1) : "";
}

/** onAddPropertyToPanel's own rule: any truthy result, with a {return_value} counting by its value. */
function panelRowHandled(r) {
    return !!r && (typeof r !== "object" || !("return_value" in r) || !!r.return_value);
}

function panelSetting(id, fallback) {
    const settings = LiteGraph.settings;
    if (!settings?.has?.(id)) return fallback;
    const value = settings.get(id);
    return value === undefined ? fallback : value;
}

function panelSaveSetting(id, value) {
    try { if (LiteGraph.settings?.has?.(id)) LiteGraph.settings.set(id, value); } catch { /* refused value: keep it in the panel only */ }
}

function panelCombos(values, target) {
    if (typeof values === "function") values = values(target, target?.node ?? target);
    if (!values) return { list: [], map: false };
    if (Array.isArray(values)) return { list: values.map((v) => ({ value: v, label: v })), map: false };
    return { list: Object.entries(values).map(([k, v]) => ({ key: k, value: v })), map: true };
}

function panelIsEditing(el) {
    const active = el?.ownerDocument?.activeElement;
    return !!active && el.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName);
}

// ---- editors ----

/** Commits the input's text on Enter (Ctrl+Enter for multi-line) and on blur; Escape reverts. */
function panelBindText(input, ctx, getCurrent, multiline = false) {
    let reverting = false;
    input.addEventListener("keydown", (e) => {
        if (e.isComposing) { e.stopPropagation(); return; }
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            reverting = true;
            input.value = getCurrent();
            input.blur();
            reverting = false;
        } else if (e.key === "Enter" && PanelBuilder.appliesOnEnter(e, input, multiline, ctx.options)) {
            e.preventDefault();
            input.blur();
        }
        e.stopPropagation(); // keep canvas shortcuts (Delete, Ctrl+Z ...) out of text fields
    });
    input.addEventListener("blur", () => {
        if (!reverting && input.value !== getCurrent()) ctx.commit(input.value);
    });
}

/** Drag on a label element to change a number (Shift: fine steps); one preview stream, one commit. */
function panelScrub(handle, ctx, getValue, apply) {
    if (!handle || ctx.readonly) return;
    handle.classList.add("lg-scrub");
    handle.title ||= "Drag to change, Shift for fine steps";
    handle.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.pointerType === "touch") return;
        const start = Number(getValue()) || 0;
        const x0 = e.clientX;
        let moved = false;
        let last = start;
        const step = ctx.options.step || (ctx.options.precision === 0 ? 1 : 0.1);
        const move = (ev) => {
            const dx = ev.clientX - x0;
            if (!moved && Math.abs(dx) < 3) return;
            moved = true;
            last = start + Math.round(dx / 2) * step * (ev.shiftKey ? 0.1 : 1);
            apply(last, false);
        };
        const up = () => {
            handle.ownerDocument.removeEventListener("pointermove", move);
            handle.ownerDocument.removeEventListener("pointerup", up);
            if (moved) apply(last, true);
        };
        handle.ownerDocument.addEventListener("pointermove", move);
        handle.ownerDocument.addEventListener("pointerup", up);
        e.preventDefault();
    });
}

function panelNumberText(value, options) {
    if (typeof value !== "number" || !Number.isFinite(value)) return value == null ? "" : String(value);
    return String(parseFloat(value.toFixed(options.precision ?? 3)));
}

function panelTextEditor(ctx) {
    // An automatic field starts compact. Keep a textarea so pasting line breaks is lossless.
    const options = ctx.options;
    const flexible = !options.singleWord && options.multiline !== false;
    const input = panelEl(ctx.doc, flexible ? "textarea" : "input", "lg-input");
    input.readOnly = !!ctx.readonly;
    input.setAttribute("aria-label", ctx.options.label || ctx.name);
    PanelBuilder.setTextLimits(input, options);
    if (!flexible && options.choices) input.addEventListener("focus", () => PanelBuilder.suggest(input, panelChoices(ctx)));
    const grow = () => {
        if (!flexible) return;
        const multiline = PanelBuilder.useMultiline(input.value, options);
        ctx.row?.classList.toggle("lg-multiline", multiline);
        input.classList.toggle("lg-textarea", multiline);
        input.rows = multiline ? 2 : 1;
        input.style.height = "auto";
        if (multiline && input.scrollHeight) input.style.height = Math.min(input.scrollHeight + 2, 240) + "px";
    };
    if (flexible) {
        input.addEventListener("input", grow);
        input.addEventListener("focus", grow);
        input.addEventListener("keydown", event => {
            if (event.key === "Escape") queueMicrotask(grow);
        });
        queueMicrotask(grow);
    }
    let current;
    const set = value => {
        current = value == null ? "" : String(value);
        if (input.value !== current) { input.value = current; grow(); }
    };
    set(ctx.value);
    panelBindText(input, ctx, () => current, flexible);
    return { element: input, set, focus: () => input.focus() };
}

/** The built-in panel editors (names used by value types and `info.widget` / `info.editor`). */
export function defaultPanelEditors() {
    return {
        readonly: {
            create(ctx) {
                const element = panelEl(ctx.doc, "span", "lg-readonly");
                const set = (value) => {
                    const text = value == null ? String(value) : LiteGraph.valueTypes?.format(ctx.type, value, ctx.options) ?? String(value);
                    if (element.textContent !== text) element.textContent = text;
                    ctx.row?.classList.toggle("lg-multiline", PanelBuilder.useMultiline(text, ctx.options));
                };
                set(ctx.value);
                if (!ctx.valueType && ctx.type && !["object", "array"].includes(ctx.type)) element.title = `No editor is registered for type "${ctx.type}"`;
                return { element, set };
            },
        },
        boolean: {
            create(ctx) {
                const element = panelEl(ctx.doc, "label", "lg-switch");
                const input = panelEl(ctx.doc, "input");
                input.type = "checkbox";
                input.disabled = !!ctx.readonly;
                const text = panelEl(ctx.doc, "span", "lg-switch-text");
                element.append(input, panelEl(ctx.doc, "span", "lg-switch-track"), text);
                const set = (value) => {
                    input.checked = !!value;
                    text.textContent = value ? ctx.options.on ?? "on" : ctx.options.off ?? "off";
                    ctx.row?.classList.toggle("bool-on", !!value);
                };
                set(ctx.value);
                input.addEventListener("change", () => ctx.commit(input.checked));
                element.addEventListener("click", (e) => e.stopPropagation());
                return {
                    element, set, focus: () => input.focus(),
                    // the whole row toggles, as the former panel did
                    onRowClick: () => { if (!ctx.readonly) { input.checked = !input.checked; ctx.commit(input.checked); } },
                };
            },
        },
        number: {
            create(ctx) {
                const element = panelEl(ctx.doc, "span", "lg-number");
                const input = panelEl(ctx.doc, "input", "lg-input");
                input.type = "text";
                input.inputMode = "decimal";
                input.readOnly = !!ctx.readonly;
                input.spellcheck = false;
                element.append(input);
                if (ctx.options.unit) element.append(panelEl(ctx.doc, "span", "lg-unit", ctx.options.unit));
                let current = ctx.value;
                const set = (value) => { current = value; input.value = panelNumberText(value, ctx.options); };
                set(ctx.value);
                panelBindText(input, ctx, () => panelNumberText(current, ctx.options));
                input.addEventListener("keydown", (e) => {
                    if (ctx.readonly || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                    e.preventDefault();
                    const step = (ctx.options.step || (ctx.options.precision === 0 ? 1 : 0.1)) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1);
                    ctx.commit((Number(current) || 0) + (e.key === "ArrowUp" ? step : -step));
                });
                panelScrub(ctx.label, ctx, () => current, (value, final) => {
                    input.value = panelNumberText(value, ctx.options);
                    if (final) ctx.commit(value); else ctx.preview(value);
                });
                return { element, set, focus: () => input.focus() };
            },
        },
        slider: {
            create(ctx) {
                const options = ctx.options;
                const element = panelEl(ctx.doc, "span", "lg-slider");
                const range = panelEl(ctx.doc, "input", "lg-range");
                range.type = "range";
                range.min = options.min ?? 0;
                range.max = options.max ?? 1;
                range.step = options.step || ((range.max - range.min) / 100) || "any";
                range.disabled = !!ctx.readonly;
                const number = panelEl(ctx.doc, "input", "lg-input lg-input-short");
                number.type = "text";
                number.inputMode = "decimal";
                number.readOnly = !!ctx.readonly;
                element.append(range, number);
                let current = ctx.value;
                const set = (value) => { current = value; range.value = value; number.value = panelNumberText(value, options); };
                set(ctx.value);
                range.addEventListener("input", () => { number.value = panelNumberText(Number(range.value), options); ctx.preview(Number(range.value)); });
                range.addEventListener("change", () => ctx.commit(Number(range.value)));
                panelBindText(number, ctx, () => panelNumberText(current, options));
                return { element, set, focus: () => number.focus() };
            },
        },
        string: { create: panelTextEditor },
        text: { create: ctx => panelTextEditor({ ...ctx, options: { multiline: true, ...ctx.options } }) },
        combo: {
            create(ctx) {
                const element = panelEl(ctx.doc, "span", "lg-combo");
                const select = panelEl(ctx.doc, "select", "lg-input");
                select.disabled = !!ctx.readonly;
                let entries = [];
                // property maps are {label: value} and store the value; canvas widget maps are
                // {value: label} and store the key (options.map_stores: "key")
                const storesKey = ctx.options.map_stores === "key";
                const fill = () => {
                    const { list, map } = panelCombos(ctx.options.values, ctx.target);
                    entries = list.map((entry) => (map
                        ? (storesKey ? { value: entry.key, label: entry.value } : { value: entry.value, label: entry.key })
                        : entry));
                    select.replaceChildren(...entries.map((entry, index) => {
                        const option = panelEl(ctx.doc, "option", null, entry.label);
                        option.value = String(index);
                        return option;
                    }));
                };
                fill();
                let filter = null;
                if (entries.length > 12 && !ctx.readonly) {
                    filter = panelEl(ctx.doc, "input", "lg-input lg-combo-filter");
                    filter.type = "search";
                    filter.placeholder = "Filter choices";
                    filter.addEventListener("input", () => {
                        const q = filter.value.toLowerCase();
                        for (const option of select.options) option.hidden = !!q && !option.textContent.toLowerCase().includes(q);
                    });
                    filter.addEventListener("keydown", (e) => e.stopPropagation());
                    element.append(filter);
                }
                element.append(select);
                const set = (value) => {
                    let index = entries.findIndex((entry) => entry.value === value);
                    if (index < 0) index = entries.findIndex((entry) => entry.value == value); // eslint-disable-line eqeqeq
                    if (index < 0 && value != null && value !== "") {
                        // a value outside the list stays visible and selected
                        entries.push({ value, label: String(value), extra: true });
                        const option = panelEl(ctx.doc, "option", null, `${value} (not a choice)`);
                        option.value = String(entries.length - 1);
                        select.append(option);
                        index = entries.length - 1;
                    }
                    select.value = String(index);
                };
                set(ctx.value);
                select.addEventListener("change", () => ctx.commit(entries[Number(select.value)]?.value));
                select.addEventListener("keydown", (e) => e.stopPropagation());
                return { element, set, focus: () => select.focus() };
            },
        },
        color: {
            create(ctx) {
                const element = panelEl(ctx.doc, "span", "lg-color");
                const picker = panelEl(ctx.doc, "input", "lg-color-picker");
                picker.type = "color";
                picker.disabled = !!ctx.readonly;
                const text = panelEl(ctx.doc, "input", "lg-input");
                text.type = "text";
                text.readOnly = !!ctx.readonly;
                text.spellcheck = false;
                element.append(picker, text);
                let current = ctx.value;
                const hex = (value) => /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.exec(String(value ?? ""));
                const set = (value) => {
                    current = value;
                    text.value = value == null ? "" : String(value);
                    const rgb = String(value).replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, "#$1$1$2$2$3$3");
                    picker.value = hex(rgb) ? rgb.slice(0, 7) : "#000000";
                    element.classList.toggle("lg-color-empty", !value);
                };
                set(ctx.value);
                const alpha = () => hex(current)?.[1] ?? "";
                picker.addEventListener("input", () => ctx.preview(picker.value + alpha()));
                picker.addEventListener("change", () => ctx.commit(picker.value + alpha()));
                panelBindText(text, ctx, () => (current == null ? "" : String(current)));
                const presets = ctx.options.presets ?? null;
                if (presets && !ctx.readonly) {
                    const row = panelEl(ctx.doc, "span", "lg-swatches");
                    for (const preset of presets) {
                        const swatch = panelEl(ctx.doc, "button", "lg-swatch");
                        swatch.type = "button";
                        swatch.style.background = preset;
                        swatch.title = preset;
                        swatch.addEventListener("click", () => ctx.commit(preset));
                        row.append(swatch);
                    }
                    element.append(row);
                }
                if (ctx.options.clearable && !ctx.readonly) {
                    const clear = panelEl(ctx.doc, "button", "lg-icon-btn", "✕");
                    clear.type = "button";
                    clear.title = "Clear";
                    clear.addEventListener("click", () => ctx.commit(""));
                    element.append(clear);
                }
                return { element, set, focus: () => text.focus() };
            },
        },
        vector: {
            create(ctx) {
                const size = ctx.options.size ?? (Array.isArray(ctx.value) ? ctx.value.length : 3);
                const element = panelEl(ctx.doc, "span", "lg-vector");
                const axes = ["X", "Y", "Z", "W"];
                let current = Array.isArray(ctx.value) ? ctx.value.slice() : new Array(size).fill(0);
                const inputs = [];
                for (let i = 0; i < size; ++i) {
                    const cell = panelEl(ctx.doc, "span", "lg-vector-cell");
                    const axis = panelEl(ctx.doc, "span", "lg-axis", axes[i] ?? i + 1);
                    const input = panelEl(ctx.doc, "input", "lg-input");
                    input.type = "text";
                    input.inputMode = "decimal";
                    input.readOnly = !!ctx.readonly;
                    const componentCtx = {
                        ...ctx,
                        commit: (value) => { const next = current.slice(); next[i] = value; ctx.commit(next); },
                        preview: (value) => { const next = current.slice(); next[i] = value; ctx.preview(next); },
                    };
                    panelBindText(input, componentCtx, () => panelNumberText(current[i], ctx.options));
                    panelScrub(axis, componentCtx, () => current[i], (value, final) => {
                        input.value = panelNumberText(value, ctx.options);
                        if (final) componentCtx.commit(value); else componentCtx.preview(value);
                    });
                    cell.append(axis, input);
                    element.append(cell);
                    inputs.push(input);
                }
                const set = (value) => {
                    current = Array.isArray(value) ? value.slice() : new Array(size).fill(0);
                    inputs.forEach((input, i) => { input.value = panelNumberText(Number(current[i] ?? 0), ctx.options); });
                };
                set(ctx.value);
                return { element, set, focus: () => inputs[0]?.focus() };
            },
        },
        json: {
            create(ctx) {
                const input = panelEl(ctx.doc, "textarea", "lg-input lg-textarea lg-mono");
                input.readOnly = !!ctx.readonly;
                input.spellcheck = false;
                input.title = "JSON. Ctrl+Enter to apply";
                let current = ctx.value;
                const text = (value) => { try { return JSON.stringify(value, null, 1); } catch { return String(value); } };
                const set = (value) => {
                    current = value;
                    input.value = text(value);
                    input.rows = Math.min(8, Math.max(1, input.value.split("\n").length));
                };
                set(ctx.value);
                panelBindText(input, { ...ctx, options: { multiline: true } }, () => text(current), true);
                return { element: input, set, focus: () => input.focus() };
            },
        },
        map: {
            create(ctx) { return panelStructuredEditor(ctx, "map"); },
        },
        list: {
            create(ctx) { return panelStructuredEditor(ctx, "list"); },
        },
        code: {
            create(ctx) {
                // the node panel's code pad when there is one, else an inline monospace editor
                if (typeof ctx.panel?.inner_showCodePad === "function" && !ctx.options.inline) {
                    const button = panelEl(ctx.doc, "button", "lg-btn lg-code-btn", "Edit code…");
                    button.type = "button";
                    button.disabled = !!ctx.readonly;
                    const preview = panelEl(ctx.doc, "code", "lg-code-preview");
                    const element = panelEl(ctx.doc, "span", "lg-code");
                    element.append(button, preview);
                    const set = (value) => { preview.textContent = String(value ?? "").split("\n")[0].slice(0, 60); };
                    set(ctx.value);
                    button.addEventListener("click", () => ctx.panel.inner_showCodePad(ctx.name));
                    return { element, set, focus: () => button.focus() };
                }
                const editor = defaultPanelEditors().text.create({ ...ctx, options: { ...ctx.options } });
                editor.element.classList.add("lg-mono");
                return editor;
            },
        },
        resource: {
            create(ctx) {
                const element = panelEl(ctx.doc, "span", "lg-resource");
                const inner = defaultPanelEditors().string.create(ctx);
                element.append(inner.element);
                const pick = ctx.options.pick ?? LiteGraph.referenceKinds.get(ctx.info?.reference)?.pick;
                if (typeof pick === "function" && !ctx.readonly) {
                    const button = panelEl(ctx.doc, "button", "lg-icon-btn", "…");
                    button.type = "button";
                    button.title = "Choose";
                    button.addEventListener("click", async () => {
                        const picked = await pick(ctx);
                        if (picked !== undefined && picked !== null) ctx.commit(picked);
                    });
                    element.append(button);
                }
                return { element, set: inner.set, focus: inner.focus };
            },
        },
    };
}

// ---- structured editors: a key → value table ("map") and an ordered list ("list") ----

/**
 * Where the choices of a map or list editor come from (`info.choices`: a name from this table, an
 * array of strings or `{value, label}`, or a function returning one of those). Settings name a
 * source as text so that a definition stays plain data.
 */
const PANEL_CHOICE_SOURCES = {
    nodeTypes: () => Object.entries(LiteGraph.registered_node_types ?? {})
        .map(([type, ctor]) => ({ value: type, label: ctor?.title ?? ctor?.def?.title ?? "" }))
        .sort((a, b) => a.value.localeCompare(b.value)),
    linkStyles: () => LiteGraph.linkStyles?.list?.() ?? [],
    slotTypes: () => {
        const types = new Set(Object.keys(LGraphCanvas.link_type_colors ?? {}));
        for (const table of [LiteGraph.slot_types_default_in, LiteGraph.slot_types_default_out]) for (const type of Object.keys(table ?? {})) types.add(type);
        return [...types].filter(Boolean).sort();
    },
};

function panelChoices(ctx) {
    return PanelBuilder.normalizeChoices(ctx.options.choices, ctx);
}

/**
 * The editor of a `map` (an object of text values, as a key and value per row) or a `list` (an
 * array of text items, in order). A value that is not of that shape, and entries that are not text
 * (for example a map under a node filter's name), stay as they are and show as read-only rows; "Edit as
 * JSON" shows the raw editor beside the table. A row that is not valid is flagged and the value is not
 * saved until it is; a text not among the choices is only warned about (it may be registered later).
 *
 * Options (`info`): `keyLabel`, `valueLabel`, `itemLabel`, `keyPlaceholder`, `valuePlaceholder`,
 * `choices`, `warnUnknown` (flag texts not among the choices), `keyCase: "lower"` (keys are
 * compared in lower case), `validateKey(key)` / `validateValue(text)` (return a reason or null),
 * `addLabel`, `addTooltip`.
 */
function panelStructuredEditor(ctx, kind) {
    const { doc, options } = ctx;
    const isMap = kind === "map";
    const lower = options.keyCase === "lower";
    const noun = isMap ? "entry" : "item";
    const root = panelEl(doc, "div", "lg-structured lg-" + kind);
    root.dataset.structured = kind;
    const table = panelEl(doc, "div", "lg-struct-rows");
    const foot = panelEl(doc, "div", "lg-struct-foot");
    const message = panelEl(doc, "div", "lg-struct-message");
    message.setAttribute("role", "status");
    const raw = defaultPanelEditors().json.create({ ...ctx, options: { ...options } });
    raw.element.hidden = true;
    raw.element.classList.add("lg-struct-raw");
    const addButton = panelEl(doc, "button", "lg-btn lg-struct-add", options.addLabel ?? (isMap ? "Add entry" : "Add item"));
    addButton.type = "button";
    addButton.title = options.addTooltip ?? (isMap ? "Adds an empty row: type the key, then pick or type the value" : "Adds an empty row at the end");
    const rawButton = panelEl(doc, "button", "lg-btn lg-struct-raw-toggle", "Edit as JSON");
    rawButton.type = "button";
    rawButton.title = "Shows the value as JSON text, the form a settings file holds. Ctrl+Enter applies it";
    rawButton.setAttribute("aria-pressed", "false");
    addButton.disabled = !!ctx.readonly;
    foot.append(addButton, rawButton);
    root.append(table, foot, message, raw.element);

    let list = null;
    const listId = "lg-choices-" + Math.random().toString(36).slice(2, 9);
    const choices = () => {
        if (!list) {
            list = panelEl(doc, "datalist");
            list.id = listId;
            for (const choice of panelChoices(ctx)) {
                const option = panelEl(doc, "option");
                option.value = choice.value;
                if (choice.label) option.label = choice.label;
                list.append(option);
            }
            root.append(list);
        }
        return new Set([...list.children].map((o) => o.value));
    };

    /** @type {Array<{key: string, value: string, fixed?: *}>} the rows; `fixed` rows keep a value that is not text */
    let rows = [];
    let current = ctx.value;
    let shape = true;
    const fromValue = (value) => {
        if (isMap) {
            shape = !!value && typeof value === "object" && !Array.isArray(value);
            return shape ? Object.entries(value).map(([key, v]) => (typeof v === "string" ? { key, value: v } : { key, value: "", fixed: v })) : [];
        }
        shape = Array.isArray(value);
        return shape ? value.map((v) => (typeof v === "string" ? { key: "", value: v } : { key: "", value: "", fixed: v })) : [];
    };
    const norm = (key) => (lower ? key.toLowerCase() : key);
    /** the value the rows stand for, or the reasons it cannot be saved yet */
    const build = () => {
        const problems = new Map(); // row → reason
        const warnings = new Map();
        const seen = new Map();
        const known = options.warnUnknown ? choices() : null;
        const out = isMap ? {} : [];
        const text = (row) => row.value.trim();
        for (const row of rows) {
            if (row.fixed !== undefined) {
                if (isMap) out[row.key] = row.fixed; else out.push(row.fixed);
                continue;
            }
            const key = row.key.trim();
            const value = text(row);
            if (!key && !value) continue; // a row just added
            if (isMap) {
                if (!key) { problems.set(row, `${options.keyLabel ?? "Key"} is empty`); continue; }
                const reason = options.validateKey?.(key);
                if (reason) { problems.set(row, reason); continue; }
                if (seen.has(norm(key))) {
                    problems.set(row, `Duplicate ${options.keyLabel?.toLowerCase() ?? "key"} “${key}”: only one row can use it`);
                    if (!problems.has(seen.get(norm(key)))) problems.set(seen.get(norm(key)), `Duplicate ${options.keyLabel?.toLowerCase() ?? "key"} “${key}”: only one row can use it`);
                    continue;
                }
                seen.set(norm(key), row);
            } else if (seen.has(value)) {
                problems.set(row, `Duplicate item “${value}”`);
                if (!problems.has(seen.get(value))) problems.set(seen.get(value), `Duplicate item “${value}”`);
                continue;
            } else seen.set(value, row);
            if (!value) { problems.set(row, `${isMap ? options.valueLabel ?? "Value" : options.itemLabel ?? "Item"} is empty`); continue; }
            const reason = options.validateValue?.(value);
            if (reason) { problems.set(row, reason); continue; }
            if (known && !known.has(value)) warnings.set(row, `“${value}” is not registered (yet): it is skipped until it is`);
            if (isMap) out[key] = value; else out.push(value);
        }
        return { value: out, problems, warnings };
    };
    const decorate = (built) => {
        for (const el of table.children) {
            const row = el._row;
            const problem = built.problems.get(row);
            const warning = built.warnings.get(row);
            el.classList.toggle("lg-invalid", !!problem);
            el.classList.toggle("lg-warn", !problem && !!warning);
            const flag = el.querySelector(".lg-struct-flag");
            flag.textContent = problem ? "✖" : warning ? "⚠" : "";
            flag.title = problem ?? warning ?? "";
            el.querySelector(".lg-struct-key, .lg-struct-item")?.setAttribute("aria-invalid", problem ? "true" : "false");
        }
        const first = [...built.problems.values()][0] ?? [...built.warnings.values()][0];
        message.textContent = !shape ? "This value is not " + (isMap ? "a key → value map" : "a list") + ": edit it as JSON."
            : first ? (built.problems.size ? first + " (not saved yet)" : first) : "";
        message.classList.toggle("lg-struct-error", built.problems.size > 0);
    };
    const valueInput = (row, parent, className, placeholder, label) => {
        const el = panelEl(doc, "input", "lg-input " + className);
        el.type = "text";
        el.spellcheck = false;
        el.autocomplete = "off";
        el.placeholder = placeholder ?? "";
        el.readOnly = !!ctx.readonly;
        el.setAttribute("aria-label", label);
        el.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); el.blur(); } e.stopPropagation(); });
        parent.append(el);
        return el;
    };
    const commitRows = () => {
        const built = build();
        decorate(built);
        if (built.problems.size || !shape) return false;
        const same = JSON.stringify(built.value) === JSON.stringify(current);
        if (!same) { current = built.value; if (ctx.commit(built.value) === false) return false; }
        raw.set(built.value);
        return true;
    };
    const render = () => {
        table.replaceChildren();
        rows.forEach((row, index) => {
            const el = panelEl(doc, "div", "lg-struct-row");
            el._row = row;
            if (row.fixed !== undefined) {
                el.classList.add("lg-struct-fixed");
                const shownKey = isMap ? row.key : JSON.stringify(row.fixed);
                const label = panelEl(doc, "span", "lg-struct-fixed-text", isMap ? `${shownKey} → ${JSON.stringify(row.fixed)}` : shownKey);
                label.title = "Not text: kept as it is. Change it with Edit as JSON";
                el.append(label);
            } else {
                if (isMap) {
                    const key = valueInput(row, el, "lg-struct-key", options.keyPlaceholder ?? "key", options.keyLabel ?? "Key");
                    key.value = row.key;
                    key.title = options.keyTooltip ?? "The key: a single character or a key name, in lower case";
                    key.addEventListener("input", () => { row.key = key.value; decorate(build()); });
                    key.addEventListener("change", commitRows);
                }
                const value = valueInput(row, el, "lg-struct-item", options.valuePlaceholder ?? options.itemPlaceholder ?? "", isMap ? options.valueLabel ?? "Value" : options.itemLabel ?? "Item");
                value.value = row.value;
                value.title = options.valueTooltip ?? options.itemTooltip ?? "Type or pick from the suggestions";
                value.setAttribute("list", listId);
                value.addEventListener("focus", () => choices());
                value.addEventListener("input", () => { row.value = value.value; decorate(build()); });
                value.addEventListener("change", commitRows);
                el._input = value;
            }
            el.append(panelEl(doc, "span", "lg-struct-flag"));
            if (!isMap && !ctx.readonly) {
                for (const [text, tip, delta] of [["↑", `Moves this ${noun} up`, -1], ["↓", `Moves this ${noun} down`, 1]]) {
                    const move = panelEl(doc, "button", "lg-icon-btn lg-struct-move", text);
                    move.type = "button";
                    move.title = tip;
                    move.setAttribute("aria-label", tip);
                    move.disabled = index + delta < 0 || index + delta >= rows.length;
                    move.addEventListener("click", () => {
                        rows.splice(index + delta, 0, rows.splice(index, 1)[0]);
                        render();
                        commitRows();
                    });
                    el.append(move);
                }
            }
            if (!ctx.readonly) {
                const remove = panelEl(doc, "button", "lg-icon-btn lg-struct-remove", "✕");
                remove.type = "button";
                remove.title = `Removes this ${noun}`;
                remove.setAttribute("aria-label", `Remove this ${noun}`);
                remove.addEventListener("click", () => {
                    rows.splice(index, 1);
                    render();
                    commitRows();
                });
                el.append(remove);
            }
            table.append(el);
        });
        decorate(build());
    };
    addButton.addEventListener("click", () => {
        rows.push({ key: "", value: "" });
        render();
        const last = [...table.children].pop();
        (last?.querySelector("input"))?.focus();
    });
    rawButton.addEventListener("click", () => {
        const showRaw = raw.element.hidden;
        raw.element.hidden = !showRaw;
        table.hidden = !showRaw ? true : false;
        addButton.hidden = !showRaw;
        rawButton.textContent = showRaw ? "Edit as table" : "Edit as JSON";
        rawButton.setAttribute("aria-pressed", String(showRaw));
        rawButton.title = showRaw ? "Back to the table" : "Shows the value as JSON text, the form a settings file holds. Ctrl+Enter applies it";
        if (showRaw) raw.focus?.(); else raw.element.blur?.();
    });
    rows = fromValue(ctx.value);
    render();
    if (!shape) rawButton.click();
    const set = (value) => {
        // a value the table itself just saved leaves the rows (and the focus) alone
        if (value === current && build().problems.size === 0 && JSON.stringify(build().value) === JSON.stringify(value)) { raw.set(value); return; }
        current = value;
        rows = fromValue(value);
        render();
        raw.set(value);
        if (!shape && raw.element.hidden) rawButton.click();
    };
    return { element: root, set, focus: () => (table.querySelector("input") ?? addButton).focus() };
}

// ---- the panel shell ----

/**
 * Builds panels: a `div.litegraph.dialog.lg-panel` element with the former createPanel methods,
 * plus sections, tabs, a toolbar and typed rows. See the module comment.
 */
export class PanelBuilder {
    static useMultiline(value, options) {
        return !options.singleWord && (options.multiline ?? (typeof value === "string" && (value.length > 80 || /[\r\n]/.test(value))));
    }

    static appliesOnEnter(event, input, flexible, options) {
        return !flexible || event.ctrlKey || event.metaKey || (!event.shiftKey && !PanelBuilder.useMultiline(input.value, options));
    }

    /**
     * The choices of a property or prompt as `[{ value, label }]`, from any shape LiteGraph allows:
     * an array (of texts, or of `{ value, label }`), an object (an enum map: each key is offered, its
     * value is the label), the name of a built-in source (`"nodeTypes"`, `"slotTypes"`, ...) or a
     * function of `ctx` that returns one of those. Anything else gives no choices; it never throws.
     */
    static normalizeChoices(source, ctx = {}) {
        if (typeof source === "string") source = PANEL_CHOICE_SOURCES[source];
        if (typeof source === "function") {
            try {
                source = source(ctx);
            } catch (error) {
                LiteGraph.log_warn?.("panels", "normalizeChoices", "choices function failed", error);
                source = null;
            }
        }
        if (source instanceof Set || source instanceof Map) source = source instanceof Map ? Object.fromEntries(source) : [...source];
        if (source && typeof source === "object" && !Array.isArray(source)) {
            return Object.entries(source).map(([key, label]) => ({ value: key, label: label == null || typeof label === "object" ? "" : String(label) }));
        }
        if (!Array.isArray(source)) return [];
        return source.filter((c) => c != null).map((c) => (typeof c === "object" ? { value: String(c.value ?? ""), label: c.label ?? "" } : { value: String(c), label: "" }));
    }

    /**
     * offers `choices` while typing in `input`; other texts stay possible. `choices` takes every
     * shape `normalizeChoices` does; `ctx` is passed to a function source.
     */
    static suggest(input, choices, ctx) {
        choices = PanelBuilder.normalizeChoices(choices, ctx);
        const doc = input.ownerDocument;
        let list = input._suggestions;
        if (!list) {
            list = input._suggestions = panelEl(doc, "datalist");
            list.id = "lg-suggest-" + Math.random().toString(36).slice(2, 9);
            input.setAttribute("list", list.id);
            input.after(list);
        }
        list.replaceChildren(...choices.map((choice) => {
            const option = panelEl(doc, "option");
            option.value = choice.value;
            if (choice.label) option.label = choice.label;
            return option;
        }));
    }

    static setTextLimits(input, options) {
        if (Number.isInteger(options.maxLength) && options.maxLength >= 0) input.maxLength = options.maxLength;
        if (options.placeholder) input.placeholder = options.placeholder;
        if (options.singleWord) {
            input.pattern = "\\S*";
            input.title = "One word without spaces";
        }
    }

    /**
     * @param {string} title
     * @param {object} [options] - {closable, window, width, height, onOpen, onClose, id, canvas}
     * @returns {HTMLElement} the panel element, with its methods
     */
    static create(title, options = {}) {
        const ref_window = options.window || (typeof window !== "undefined" ? window : null);
        const doc = ref_window?.document ?? globalThis.document;
        const root = panelEl(doc, "div", "litegraph dialog lg-panel");
        root.header = panelEl(doc, "div", "dialog-header");
        root.title_element = panelEl(doc, "span", "dialog-title", title ?? "");
        root.actions = panelEl(doc, "span", "lg-panel-actions");
        root.header.append(root.title_element, root.actions);
        root.toolbar = panelEl(doc, "div", "lg-panel-toolbar");
        root.toolbar.hidden = true;
        root.tabbar = panelEl(doc, "div", "lg-panel-tabs");
        root.tabbar.hidden = true;
        root.tabbar.setAttribute("role", "tablist");
        root.content = panelEl(doc, "div", "dialog-content");
        root.alt_content = panelEl(doc, "div", "dialog-alt-content");
        root.alt_content.style.display = "none";
        root.footer = panelEl(doc, "div", "dialog-footer");
        root.empty_element = panelEl(doc, "div", "lg-empty");
        root.empty_element.hidden = true;
        root.append(root.header, root.toolbar, root.tabbar, root.content, root.alt_content, root.footer);
        root.content.append(root.empty_element);
        root.panel_id = options.id ?? "panel";
        root.canvas = options.canvas ?? null;
        root.tabIndex = -1;
        root._doc = doc;
        root._ref_window = ref_window;
        root._target = root.content;
        root._rows = [];
        root._row_counter = 0;
        root._disposers = [];
        root.filter_state = { query: "", modified: false, sort: options.sort ?? "declared" };

        if (options.width) root.style.width = options.width + (options.width.constructor === Number ? "px" : "");
        if (options.height) root.style.height = options.height + (options.height.constructor === Number ? "px" : "");
        if (options.closable) {
            const close = panelEl(doc, "button", "close", "✕");
            close.type = "button";
            close.title = "Close (Esc)";
            close.setAttribute("aria-label", "Close panel");
            close.addEventListener("click", () => root.close());
            root.header.appendChild(close);
        }
        root.onOpen = options.onOpen;
        root.onClose = options.onClose;

        root.close = function() {
            for (const dispose of root._disposers.splice(0)) {
                try { dispose(); } catch (error) { LiteGraph.log_warn("panels", "close", error); }
            }
            if (root.onClose && typeof root.onClose == "function") root.onClose();
            root.parentNode?.removeChild(root);
        };
        /** runs fn when the panel closes (event subscriptions, timers) */
        root.addDisposer = (fn) => { if (typeof fn === "function") root._disposers.push(fn); };
        if (options.closable) root.addDisposer(PanelBuilder.watchDismissal(root, root.close));

        root.toggleAltContent = function(force) {
            const show = force !== undefined ? !!force : root.alt_content.style.display != "block";
            root.alt_content.style.display = show ? "block" : "none";
            root.content.style.display = show ? "none" : "";
        };
        root.toggleFooterVisibility = function(force) {
            const show = force !== undefined ? !!force : root.footer.style.display == "none";
            root.footer.style.display = show ? "" : "none";
        };
        root.clear = function() {
            root.content.replaceChildren(root.empty_element);
            root._rows = [];
            root._target = root.content;
            root._tabs = null;
            root._target_pane = null;
            root._section = null;
            root.tabbar.replaceChildren();
            root.tabbar.hidden = true;
        };

        /** Adds HTML (trusted markup only; use addNote for text) to the current section or the footer. */
        root.addHTML = function(code, classname, on_footer) {
            const elem = panelEl(doc, "div", classname);
            elem.innerHTML = code;
            (on_footer ? root.footer : root._target).appendChild(elem);
            return elem;
        };
        /** Adds a text note (set as text, never as markup). */
        root.addNote = function(text, classname = "lg-note") {
            const elem = panelEl(doc, "div", classname, text);
            root._target.appendChild(elem);
            return elem;
        };
        root.addButton = function(name, callback, options) {
            const elem = panelEl(doc, "button", "btn", name);
            elem.type = "button";
            elem.options = options;
            elem.addEventListener("click", callback);
            root.footer.appendChild(elem);
            return elem;
        };
        root.addSeparator = function() {
            const elem = panelEl(doc, "div", "separator");
            root._target.appendChild(elem);
            return elem;
        };

        /**
         * Adds a collapsible section; later rows go into it until endSection() or the next section.
         * The open/closed state is remembered (setting LiteGraph.Panel.Collapsed) per panel id.
         * @param {string} title
         * @param {{id?: string, collapsed?: boolean, description?: string, className?: string}} [opts]
         * @returns {HTMLDetailsElement} the section; `.body` holds its rows
         */
        root.addSection = function(title, opts = {}) {
            const parent = root._section_parent ?? root._target_pane ?? root.content;
            const id = opts.id ?? String(title).toLowerCase().replace(/\W+/g, "-");
            const section = panelEl(doc, "details", "lg-section" + (opts.className ? " " + opts.className : ""));
            section.dataset.section = id;
            const stored = panelSetting("LiteGraph.Panel.Collapsed", {})?.[root.panel_id]?.[id];
            section.open = stored !== undefined ? !stored : !opts.collapsed;
            const summary = panelEl(doc, "summary", "lg-section-title");
            summary.append(panelEl(doc, "span", "lg-section-name", title));
            section.count_element = panelEl(doc, "span", "lg-section-count");
            summary.append(section.count_element);
            section.append(summary);
            if (opts.description) section.append(panelEl(doc, "div", "lg-section-desc", opts.description));
            section.body = panelEl(doc, "div", "lg-section-body");
            section.append(section.body);
            section.addEventListener("toggle", () => {
                if (root.classList.contains("lg-filtering")) return; // sections a search opened are not remembered
                const all = { ...(panelSetting("LiteGraph.Panel.Collapsed", {}) ?? {}) };
                all[root.panel_id] = { ...(all[root.panel_id] ?? {}), [id]: !section.open };
                panelSaveSetting("LiteGraph.Panel.Collapsed", all);
            });
            parent.insertBefore(section, parent === root.content ? root.empty_element : null);
            root._target = section.body;
            root._section = section;
            return section;
        };
        root.endSection = function() {
            root._target = root._target_pane ?? root.content;
            root._section = null;
        };

        /**
         * Adds tabs; useTab(id) sends later sections and rows to that tab. While a search or the
         * modified-only filter is active, every tab is shown with its title, so results from all tabs appear.
         * @param {{id: string, title: string}[]} tabs
         * @param {string} [active]
         */
        root.addTabs = function(tabs, active) {
            root._tabs = new Map();
            root.tabbar.hidden = false;
            for (const tab of tabs) {
                const button = panelEl(doc, "button", "lg-tab", tab.title);
                button.type = "button";
                button.setAttribute("role", "tab");
                button.dataset.tab = tab.id;
                button.addEventListener("click", () => root.showTab(tab.id));
                root.tabbar.append(button);
                const pane = panelEl(doc, "div", "lg-tab-pane");
                pane.dataset.tab = tab.id;
                pane.append(panelEl(doc, "div", "lg-tab-heading", tab.title));
                root.content.insertBefore(pane, root.empty_element);
                root._tabs.set(tab.id, { button, pane, title: tab.title });
            }
            root.showTab(active ?? tabs[0]?.id);
        };
        root.showTab = function(id) {
            if (!root._tabs?.has(id)) return;
            root.active_tab = id;
            for (const [tabId, tab] of root._tabs) {
                tab.button.classList.toggle("active", tabId === id);
                tab.button.setAttribute("aria-selected", String(tabId === id));
                tab.pane.classList.toggle("active", tabId === id);
            }
            root.onTabChanged?.(id);
        };
        root.useTab = function(id) {
            const tab = root._tabs?.get(id);
            root._target_pane = tab?.pane ?? null;
            root._target = tab?.pane ?? root.content;
            root._section = null;
        };

        /**
         * Adds a typed row: the editor comes from LiteGraph.valueTypes.resolveEditor(info, value).
         * @param {object} spec
         * @param {string} spec.name - key (dataset.property)
         * @param {*} spec.value
         * @param {object} [spec.info] - type, widget, editor, label, tooltip, description, examples,
         *   min, max, step, precision, unit, values, readonly, placeholder, default_value, ...
         * @param {string} [spec.label]
         * @param {(value: *) => (void|false)} [spec.commit] - final value (return false to refuse)
         * @param {(value: *) => void} [spec.preview] - live value while dragging (default: commit)
         * @param {*} [spec.defaultValue] - shows reset and the modified marker when given
         * @param {string[]} [spec.keywords] - more text the search matches
         * @param {object} [spec.target] - passed to combo value functions and editors
         * @returns {HTMLElement} the row (`.value`, `.options`, `.setValue(v)`, `.editor`)
         */
        root.addRow = function(spec) {
            const info = spec.info ?? {};
            const resolved = LiteGraph.valueTypes
                ? LiteGraph.valueTypes.resolveEditor(info, spec.value, LiteGraph.panel_editors ?? {})
                : { editor: "readonly", type: info.type ?? null, options: { ...info }, valueType: null };
            const type = resolved.valueType?.name ?? resolved.type;
            const options = resolved.options;
            const readonly = !!(info.readonly || options.read_only || spec.readonly);
            // a read-only value reads as text, not as a disabled field (switches and colours keep their look)
            if (readonly && !["boolean", "color", "nodecolor", "readonly"].includes(resolved.editor) && !info.editor) resolved.editor = "readonly";
            const editorDef = LiteGraph.panel_editors?.[resolved.editor] ?? defaultPanelEditors()[resolved.editor] ?? defaultPanelEditors().readonly;

            const row = panelEl(doc, "div", "property lg-row");
            row.dataset.property = spec.name;
            row.dataset.type = info.type ?? type ?? "";
            row.dataset.editor = resolved.editor;
            row.dataset.order = String(root._row_counter++);
            if (readonly) row.classList.add("lg-readonly-row");
            const label = spec.label ?? info.label ?? spec.name;
            const nameEl = panelEl(doc, "span", "property_name");
            const labelText = panelEl(doc, "span", "lg-label", label);
            nameEl.append(labelText);
            const tooltip = info.tooltip ?? spec.tooltip ?? null;
            const description = info.description ?? spec.description ?? null;
            const examples = info.examples ?? spec.examples ?? null;
            const titleParts = [tooltip, spec.name !== label ? spec.name : null].filter(Boolean);
            if (titleParts.length) nameEl.title = titleParts.join("\n");
            const valueEl = panelEl(doc, "span", "property_value");
            const tail = panelEl(doc, "span", "lg-row-tail");
            row.append(nameEl, valueEl, tail);
            let help = null;
            if (description || examples?.length || (tooltip && tooltip.length > 60)) {
                const toggle = panelEl(doc, "button", "lg-help-btn", "?");
                toggle.type = "button";
                toggle.title = "Show the description";
                toggle.setAttribute("aria-expanded", "false");
                nameEl.append(toggle);
                help = panelEl(doc, "div", "lg-row-help");
                help.hidden = true;
                if (description || tooltip) help.append(panelEl(doc, "div", "lg-row-desc", description ?? tooltip));
                if (examples?.length) {
                    const ex = panelEl(doc, "div", "lg-row-examples");
                    ex.append(panelEl(doc, "span", "lg-row-examples-title", "Examples: "));
                    examples.forEach((example, i) => {
                        if (i) ex.append(doc.createTextNode(" · "));
                        ex.append(panelEl(doc, "code", null, example));
                    });
                    help.append(ex);
                }
                toggle.addEventListener("click", (e) => {
                    e.stopPropagation();
                    help.hidden = !help.hidden;
                    toggle.setAttribute("aria-expanded", String(!help.hidden));
                });
                row.append(help);
            }
            const errorEl = panelEl(doc, "div", "lg-row-error");
            errorEl.hidden = true;
            row.append(errorEl);

            let current = spec.value;
            const hasDefault = Object.hasOwn(spec, "defaultValue") || Object.hasOwn(info, "default_value");
            const defaultValue = Object.hasOwn(spec, "defaultValue") ? spec.defaultValue : info.default_value;
            let reset = null;
            if (hasDefault && !readonly) {
                reset = panelEl(doc, "button", "lg-reset", "↺");
                reset.type = "button";
                reset.title = "Reset to default: " + panelValueText(type, defaultValue, options);
                reset.addEventListener("click", (e) => { e.stopPropagation(); apply(defaultValue, true); });
                tail.append(reset);
            }
            const updateModified = () => {
                const modified = hasDefault && !LGraphCanvas.sameValue(current, defaultValue);
                row.classList.toggle("lg-modified", modified);
                if (reset) reset.hidden = !modified;
            };
            const showError = (message) => {
                errorEl.textContent = message ?? "";
                errorEl.hidden = !message;
                row.classList.toggle("lg-invalid", !!message);
            };
            let handle = null;
            const apply = (raw, final) => {
                let value = raw;
                if (type && LiteGraph.valueTypes?.has(type)) {
                    try {
                        value = LiteGraph.valueTypes.coerce(type, raw, options);
                    } catch (error) {
                        showError(error.message);
                        if (final) handle?.set(current);
                        return false;
                    }
                    const message = LiteGraph.valueTypes.validate(type, value, options);
                    if (message) {
                        showError(message);
                        if (final) handle?.set(current);
                        return false;
                    }
                }
                showError(null);
                if (!final) {
                    (spec.preview ?? spec.commit)?.(value);
                    return true;
                }
                const result = spec.commit?.(value);
                if (result === false) {
                    handle?.set(current);
                    return false;
                }
                current = value;
                row.value = value;
                handle?.set(value);
                updateModified();
                return true;
            };
            const ctx = {
                doc, name: spec.name, value: spec.value, options, info, type, valueType: resolved.valueType, readonly,
                row, label: labelText, panel: root, target: spec.target ?? null,
                commit: (value) => apply(value, true),
                preview: (value) => apply(value, false),
                describe: (text) => { if (help) help.firstChild.textContent = text; },
            };
            handle = editorDef.create(ctx) ?? defaultPanelEditors().readonly.create(ctx);
            valueEl.append(handle.element);
            if (handle.onRowClick) {
                row.classList.add("boolean");
                row.addEventListener("click", (e) => { if (e.target === row || nameEl.contains(e.target)) handle.onRowClick(); });
            }
            row.editor = handle;
            row.options = info;
            row.value = spec.value;
            row.dataset.search = [label, spec.name, tooltip, description, ...(spec.keywords ?? [])].filter(Boolean).join(" \n").toLowerCase();
            /** pushes an outside change into the row (ignored while the row is being edited) */
            row.setValue = (value) => {
                if (panelIsEditing(row)) return;
                current = value;
                row.value = value;
                handle.set(value);
                updateModified();
            };
            updateModified();
            root._target.appendChild(row);
            root._rows.push(row);
            if (root.filter_state.query || root.filter_state.modified) root.applyFilter();
            return row;
        };

        /** Former API: a row for a value; calls options.callback then callback with (name, value, options). */
        root.addWidget = function(type, name, value, options, callback) {
            options = options || {};
            type = String(type ?? "string").toLowerCase();
            if (type === "undefined") type = "string";
            const info = { ...options, widget: type };
            if (type === "enum" || type === "combo") info.widget = "combo";
            const row = root.addRow({
                name,
                label: options.label || name,
                value,
                info,
                commit: (v) => {
                    LiteGraph.log_debug("panels", "addWidget", "change", name, v);
                    if (options.callback) options.callback(name, v, options);
                    if (callback) callback(name, v, options);
                },
            });
            row.dataset.type = options.type || type;
            row.options = options;
            return row;
        };

        /**
         * Adds the toolbar: search, sort, modified-only filter, expand / collapse all.
         * @param {{placeholder?: string, sorts?: {id: string, label: string}[], sort?: string, modified?: boolean}} [opts]
         */
        root.addToolbar = function(opts = {}) {
            root.toolbar.hidden = false;
            root.toolbar.replaceChildren();
            const search = panelEl(doc, "input", "lg-input lg-search");
            search.type = "search";
            search.placeholder = opts.placeholder ?? "Search";
            search.setAttribute("aria-label", search.placeholder);
            search.addEventListener("input", () => { root.filter_state.query = search.value; root.applyFilter(); });
            search.addEventListener("keydown", (e) => {
                if (e.key === "Escape" && search.value) { search.value = ""; root.filter_state.query = ""; root.applyFilter(); e.stopPropagation(); }
                e.stopPropagation();
            });
            root.search_input = search;
            root.toolbar.append(search);
            const tools = panelEl(doc, "span", "lg-toolbar-tools");
            if (opts.sorts?.length) {
                const sort = panelEl(doc, "select", "lg-input lg-sort");
                sort.title = "Sort";
                for (const option of opts.sorts) {
                    const el = panelEl(doc, "option", null, option.label);
                    el.value = option.id;
                    sort.append(el);
                }
                sort.value = root.filter_state.sort = opts.sort ?? opts.sorts[0].id;
                sort.addEventListener("change", () => { root.filter_state.sort = sort.value; root.applySort(); opts.onSort?.(sort.value); });
                tools.append(sort);
                root.sort_select = sort;
            }
            if (opts.modified !== false) {
                const label = panelEl(doc, "label", "lg-toggle-chip");
                const box = panelEl(doc, "input");
                box.type = "checkbox";
                label.append(box, doc.createTextNode(" Modified"));
                label.title = "Show only values that differ from their default";
                box.addEventListener("change", () => { root.filter_state.modified = box.checked; root.applyFilter(); });
                tools.append(label);
                root.modified_input = box;
            }
            const expand = panelEl(doc, "button", "lg-icon-btn", "⊞");
            expand.type = "button";
            expand.title = "Expand all";
            expand.addEventListener("click", () => root.setAllSections(true));
            const collapse = panelEl(doc, "button", "lg-icon-btn", "⊟");
            collapse.type = "button";
            collapse.title = "Collapse all";
            collapse.addEventListener("click", () => root.setAllSections(false));
            tools.append(expand, collapse);
            root.toolbar.append(tools);
            return search;
        };
        root.setAllSections = function(open) {
            for (const section of root.content.querySelectorAll("details.lg-section")) {
                if (section.open !== open) {
                    section.open = open;
                    section.dispatchEvent(new (root._ref_window?.Event ?? Event)("toggle"));
                }
            }
        };

        /** Shows the rows matching the search and the modified-only filter; updates counts and the empty state. */
        root.applyFilter = function() {
            const query = root.filter_state.query.trim().toLowerCase();
            const modifiedOnly = root.filter_state.modified;
            const filtering = !!query || modifiedOnly;
            root.classList.toggle("lg-filtering", filtering);
            let visible = 0;
            for (const row of root._rows) {
                const match = (!query || query.split(/\s+/).every((term) => row.dataset.search.includes(term)))
                    && (!modifiedOnly || row.classList.contains("lg-modified"));
                row.hidden = !match;
                if (match) visible++;
                PanelBuilder.highlight(row.querySelector(".lg-label"), query);
            }
            for (const section of root.content.querySelectorAll("details.lg-section")) {
                const rows = [...section.body.querySelectorAll(":scope > .lg-row, :scope > .lg-subsection > .lg-row")];
                const shown = rows.filter((row) => !row.hidden).length;
                const counted = rows.filter((row) => !row.dataset.partOf); // rows that belong to another row are not things of their own
                section.count_element.textContent = counted.length ? (filtering ? `${counted.filter((row) => !row.hidden).length}/${counted.length}` : String(counted.length)) : "";
                section.hidden = filtering && shown === 0;
                // a search opens the sections it found something in, and closes them again afterwards
                if (filtering && shown && !section.open) { section.dataset.autoOpened = "1"; section.open = true; }
                if (!filtering && section.dataset.autoOpened) { delete section.dataset.autoOpened; section.open = false; }
            }
            for (const tab of root._tabs?.values() ?? []) {
                const shown = [...tab.pane.querySelectorAll(".lg-row")].some((row) => !row.hidden);
                tab.pane.classList.toggle("lg-has-results", shown);
                tab.button.classList.toggle("lg-tab-dim", filtering && !shown);
            }
            root.empty_element.hidden = !filtering || visible > 0;
            root.empty_element.textContent = query ? `Nothing matches “${root.filter_state.query.trim()}”` : "No value differs from its default";
            return visible;
        };

        /** Orders the rows of each section: declared, az, or modified first. */
        root.applySort = function() {
            const mode = root.filter_state.sort;
            const containers = new Set(root._rows.map((row) => row.parentNode).filter(Boolean));
            for (const container of containers) {
                const rows = [...container.children].filter((child) => child.classList?.contains("lg-row"));
                if (rows.length < 2) continue;
                const anchor = rows[0].previousSibling;
                const order = (row) => Number(row.dataset.order);
                const label = (row) => row.querySelector(".lg-label")?.textContent.toLowerCase() ?? "";
                rows.sort((a, b) => {
                    if (mode === "az") return label(a).localeCompare(label(b));
                    if (mode === "modified") {
                        const d = Number(b.classList.contains("lg-modified")) - Number(a.classList.contains("lg-modified"));
                        if (d) return d;
                    }
                    return order(a) - order(b);
                });
                let at = anchor ? anchor.nextSibling : container.firstChild;
                for (const row of rows) {
                    container.insertBefore(row, at);
                    at = row.nextSibling;
                }
            }
        };

        // Escape closes (fields handle their own Escape first)
        root.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && options.closable) {
                e.stopPropagation();
                root.close();
            }
        });
        // pointer and wheel events stay in the panel (the canvas below must not pan or zoom)
        for (const type of ["pointerdown", "wheel", "dblclick", "contextmenu"]) {
            root.addEventListener(type, (e) => { if (type !== "pointerdown" || e.target !== root) e.stopPropagation(); }, { passive: true });
        }

        if (root.onOpen && typeof root.onOpen == "function") root.onOpen();
        return root;
    }

    /** Applies the shared auto-hide preference until the returned disposer runs. */
    static watchDismissal(root, close) {
        const doc = root.ownerDocument;
        const mode = () => panelSetting("LiteGraph.Panel.AutoHide", "none");
        let timer;
        const cancel = () => clearTimeout(timer);
        const start = () => {
            cancel();
            const delay = panelSetting("LiteGraph.Panel.AutoHideDelay", 1200);
            timer = setTimeout(() => {
                if (root.isConnected && mode() === "focus-loss") close();
            }, Number.isFinite(delay) ? Math.min(60000, Math.max(0, delay)) : 1200);
        };
        const onFocusOut = (event) => {
            const next = event.relatedTarget;
            if (mode() === "focus-loss" && (!next?.nodeType || !root.contains(next))) start();
        };
        const onClick = (event) => {
            if (!root.isConnected) return;
            if (event.composedPath().includes(root)) cancel();
            else if (mode() === "outside-click") close();
            else if (mode() === "focus-loss") start();
        };
        doc.addEventListener("click", onClick, true);
        root.addEventListener("focusout", onFocusOut);
        root.addEventListener("focusin", cancel);
        return () => {
            cancel();
            doc.removeEventListener("click", onClick, true);
            root.removeEventListener("focusout", onFocusOut);
            root.removeEventListener("focusin", cancel);
        };
    }

    /** Wraps the matched terms of an element's text in <mark> (text only, nothing parsed). */
    static highlight(el, query) {
        if (!el) return;
        const text = el.textContent;
        if (!query) {
            if (el.querySelector("mark")) el.textContent = text;
            return;
        }
        const terms = query.split(/\s+/).filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
        const re = new RegExp(`(${terms.join("|")})`, "ig");
        const parts = text.split(re);
        el.replaceChildren(...parts.map((part, i) => (i % 2 ? Object.assign(el.ownerDocument.createElement("mark"), { textContent: part }) : el.ownerDocument.createTextNode(part))));
    }
}

/** Shorthand used for reset tooltips. */
function panelValueText(type, value, options) {
    return LiteGraph.valueTypes ? LiteGraph.valueTypes.format(type, value, options) : String(value);
}

/**
 * Places panels on their host element: the docking side and width (settings LiteGraph.Panel.Side
 * and LiteGraph.Panel.Width), the resize handle and the side switch. Floating, movable and stacked
 * panels (idea X-13) are meant to be added here without changing the panels.
 */
export class PanelHost {
    static place(panel, parent, options = {}) {
        const doc = panel.ownerDocument;
        const side = options.side ?? panelSetting("LiteGraph.Panel.Side", "left");
        PanelHost.setSide(panel, side);
        const width = options.width ?? panelSetting("LiteGraph.Panel.Width", null);
        if (width && !panel.style.width) panel.style.width = width + "px";
        if (!panel.querySelector(":scope > .lg-panel-resize")) {
            const handle = panelEl(doc, "div", "lg-panel-resize");
            handle.title = "Drag to resize";
            handle.addEventListener("pointerdown", (e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                const x0 = e.clientX;
                const w0 = panel.getBoundingClientRect().width || panel.offsetWidth || 400;
                const max = Math.max(320, (panel.parentNode?.clientWidth || 1600) - 40);
                const move = (ev) => {
                    const dx = (ev.clientX - x0) * (panel.classList.contains("lg-dock-right") ? -1 : 1);
                    panel.style.width = Math.round(Math.min(max, Math.max(280, w0 + dx))) + "px";
                };
                const up = () => {
                    doc.removeEventListener("pointermove", move);
                    doc.removeEventListener("pointerup", up);
                    panelSaveSetting("LiteGraph.Panel.Width", parseInt(panel.style.width, 10) || null);
                };
                doc.addEventListener("pointermove", move);
                doc.addEventListener("pointerup", up);
            });
            panel.append(handle);
            const dock = panelEl(doc, "button", "lg-icon-btn lg-dock-btn", "⇆");
            dock.type = "button";
            dock.title = "Move to the other side";
            dock.addEventListener("click", () => {
                const next = panel.classList.contains("lg-dock-right") ? "left" : "right";
                PanelHost.setSide(panel, next);
                panelSaveSetting("LiteGraph.Panel.Side", next);
            });
            panel.actions?.prepend(dock);
        }
        parent?.appendChild(panel);
        return panel;
    }

    static setSide(panel, side) {
        panel.classList.toggle("lg-dock-right", side === "right");
        panel.classList.toggle("lg-dock-left", side !== "right");
    }
}

// ---- graph options panel ----

/** The canvas switches and values the Canvas tab shows (keys of LGraphCanvas.optionInfo plus host additions). */
function panelCanvasOptionKeys() {
    const listed = [...(LiteGraph.availableCanvasOptions || [])];
    const order = Object.keys(LGraphCanvas.optionInfo ?? {});
    const extra = Object.entries(LGraphCanvas.optionInfo ?? {}).filter(([, info]) => info.always).map(([key]) => key);
    // in the order of LGraphCanvas.optionInfo; options without metadata keep their listed order, last
    const rank = (key) => (order.includes(key) ? order.indexOf(key) : order.length + listed.indexOf(key));
    return [...new Set([...listed, ...extra])].sort((a, b) => rank(a) - rank(b));
}

function panelCanvasDefaults() {
    return panelSetting("LiteGraph.Canvas.Defaults", {}) ?? {};
}

/**
 * Builds the graph options panel of a canvas: Graph, Canvas and Settings tabs.
 * @param {LGraphCanvas} graphcanvas
 * @returns {HTMLElement} the panel
 */
PanelBuilder.showGraphOptions = function(graphcanvas) {
    graphcanvas.closePanels();
    const ref_window = graphcanvas.getCanvasWindow();
    const panel = graphcanvas.createPanel("Options", {
        closable: true,
        window: ref_window,
        id: "options",
        onOpen() { graphcanvas.OPTIONPANEL_IS_OPEN = true; },
        onClose() { graphcanvas.OPTIONPANEL_IS_OPEN = false; graphcanvas.options_panel = null; },
    });
    graphcanvas.options_panel = panel;
    panel.id = "option-panel";
    panel.classList.add("settings");
    const root = graphcanvas.graph?.rootGraph ?? graphcanvas.graph;
    let active = "graph";

    const refresh = () => {
        const query = panel.filter_state.query;
        const modified = panel.filter_state.modified;
        const scroll = panel.content.scrollTop;
        panel.clear();
        panel.footer.replaceChildren();
        panel.addTabs([
            { id: "graph", title: "Graph" },
            { id: "canvas", title: "Canvas" },
            { id: "settings", title: "Settings" },
            ...panelContributedTabs("options"),
        ], active);
        panel.onTabChanged = (id) => { active = id; };

        // Graph: the document
        panel.useTab("graph");
        let pendingModes = 0;
        if (root?.setExecutionModel && LiteGraph.listExecutionModels) {
            panel.addSection("Execution", { id: "graph-execution" });
            const models = LiteGraph.listExecutionModels();
            const model = LiteGraph.getExecutionModel(root.executionModel);
            const values = models.map((m) => m.name);
            panel.addRow({
                name: "Execution model",
                value: root.executionModel,
                info: {
                    type: "enum",
                    values,
                    tooltip: "How the graph runs: which nodes run on each step and in which order. Stored in the document (config.execution).",
                    description: models.map((m) => `${m.name}: ${m.description ?? m.title ?? ""}`).join("\n"),
                    examples: ["ancestors: a node runs only after the nodes it reads from", "legacy: every node runs in order on each step"],
                },
                keywords: ["model", "execution", "run", "order", ...values],
                commit: (value) => {
                    try {
                        if (root.setExecutionModel(value)) graphcanvas.setDirty(true, true);
                    } catch (error) {
                        graphcanvas.showExecutionNotice(error.message);
                        return false;
                    }
                    setTimeout(refresh, 0);
                },
            });
            panel.addNote(model?.description ?? model?.title ?? "", "execution-model-info");
            if (root.executionModel !== "legacy") {
                const engine = LiteGraph.ExecutionEngine, labels = { "at-once": "At once", "next-step": "In the next step" };
                panel.addRow({
                    name: "Values in Always mode",
                    value: labels[engine.valuesAtOnce(root) ? "at-once" : "next-step"],
                    info: {
                        type: "enum",
                        values: Object.values(labels),
                        tooltip: "When an event changes a value in the middle of a step, such as a Data Store in a loop: show it at once, or from the next step on. Stored in the document (config.always_values).",
                        description: "At once: a loop can keep a running total in any mode.\nIn the next step: the timing of graphs saved before this choice existed.",
                    },
                    keywords: ["always", "timing", "loop", "data store", "stale"],
                    commit: (label) => {
                        root.setAlwaysValues(label === labels["at-once"] ? "at-once" : "next-step");
                        const setting = LiteGraph.settings?.get("LiteGraph.Execution.AlwaysValues");
                        if (setting && setting !== "document") graphcanvas.showExecutionNotice("The setting LiteGraph.Execution.AlwaysValues overrules the graph's choice.");
                        setTimeout(refresh, 0);
                    },
                });
            }
            pendingModes = LiteGraph.ExecutionEngine?.modelModes?.(root)?.length ?? 0;
            if (pendingModes) panel.addNote(`${pendingModes} node(s) use a mode other than the one this model declares for their type. "Apply the model's node modes" below changes them (one undo step).`, "lg-note lg-warn");
        }
        panel.addSection("Document", { id: "graph-document" });
        if (root?.config) {
            panel.addRow({
                name: "Automatic input widgets",
                value: root.config.autoInputWidgets == null ? "Use editor default" : root.config.autoInputWidgets ? "Show" : "Hide",
                info: { type: "enum", values: ["Use editor default", "Show", "Hide"] },
                commit: (choice) => root.transact("inputWidgetVisibility", () => {
                    if (choice === "Use editor default") delete root.config.autoInputWidgets;
                    else root.config.autoInputWidgets = choice === "Show";
                    root.onGraphChanged({ action: "inputWidgetVisibility" });
                    graphcanvas.setDirty(true, true);
                }),
            });
        }
        const count = (graph, fn) => graph?._nodes?.reduce((n, node) => n + fn(node) + (node.subgraph ? count(node.subgraph, fn) : 0), 0) ?? 0;
        const facts = [
            ["Nodes", root?._nodes?.length ?? 0, "Nodes in this graph (subgraph contents not included)"],
            ["Nodes, all levels", count(root, () => 1), "Nodes in this graph and every subgraph"],
            ["Links", Object.keys(root?.links ?? {}).length, "Links in this graph"],
            ["Groups", root?._groups?.length ?? 0, "Groups in this graph"],
            ["Subgraphs", count(root, (node) => (node.subgraph ? 1 : 0)), "Subgraph instances, all levels"],
            ["Revision", root?.revision ?? 0, "Saved changes since the document was loaded"],
        ];
        for (const [name, value, tooltip] of facts) panel.addRow({ name, value, info: { type: "int", readonly: true, tooltip } });
        if (graphcanvas.graph !== root) {
            panel.addRow({ name: "Open subgraph", value: String(graphcanvas.graph?._subgraph_node?.title ?? ""), info: { type: "string", readonly: true, tooltip: "The canvas shows this subgraph; the values above are the root document's" } });
        }
        panelRenderContributions(panel, "options", { tab: "graph", canvas: graphcanvas, graph: root });

        // Canvas: this view
        panel.useTab("canvas");
        const info = LGraphCanvas.optionInfo ?? {};
        const categories = ["Rendering", "Links", "Interaction", "Advanced", "Other"];
        const byCategory = new Map(categories.map((c) => [c, []]));
        for (const key of panelCanvasOptionKeys()) {
            const meta = info[key] ?? {};
            const category = byCategory.has(meta.category) ? meta.category : "Other";
            byCategory.get(category).push(key);
        }
        for (const [category, keys] of byCategory) {
            if (!keys.length) continue;
            panel.addSection(category, { id: "canvas-" + category.toLowerCase() });
            for (const key of keys) {
                const meta = info[key] ?? {};
                let value = graphcanvas[key];
                const { label: _label, category: _category, store: _store, default: _default, always: _always, ...metaInfo } = meta; // eslint-disable-line no-unused-vars
                const rowInfo = { type: meta.type ?? (typeof value === "number" ? "number" : "boolean"), ...metaInfo };
                let defaultValue = meta.default;
                if (meta.values && meta.store === "index") {
                    // stored as an index into a list of names (links_render_mode)
                    const names = typeof meta.values === "function" ? meta.values() : meta.values;
                    rowInfo.type = "enum";
                    rowInfo.values = names;
                    value = names[value];
                    defaultValue = names[defaultValue];
                }
                panel.addRow({
                    name: key,
                    label: meta.label ?? panelHumanize(key),
                    value,
                    info: rowInfo,
                    ...(defaultValue !== undefined ? { defaultValue } : {}),
                    keywords: [category, key],
                    commit: (v) => {
                        if (meta.values && meta.store === "index") {
                            const names = typeof meta.values === "function" ? meta.values() : meta.values;
                            v = names.indexOf(v);
                        }
                        LiteGraph.log_verbose("panels", "canvas option", key, v);
                        graphcanvas[key] = v;
                        graphcanvas.setDirty(true, true);
                    },
                });
            }
        }
        panelRenderContributions(panel, "options", { tab: "canvas", canvas: graphcanvas, graph: root });

        // Settings: LiteGraph.settings
        panel.useTab("settings");
        const settings = LiteGraph.settings;
        if (settings) {
            const groups = new Map();
            for (const def of settings.list()) {
                if (def.hidden) continue;
                const category = def.category?.length ? def.category.filter((part) => part !== "LiteGraph").join(" / ") || "General" : "General";
                if (!groups.has(category)) groups.set(category, []);
                groups.get(category).push(def);
            }
            const names = [...groups.keys()].sort((a, b) => a.localeCompare(b));
            for (const category of names) {
                panel.addSection(category, { id: "settings-" + category.toLowerCase().replace(/\W+/g, "-") });
                const defs = groups.get(category).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
                for (const def of defs) {
                    const rowInfo = {
                        type: def.type === "text" ? "string" : def.type === "json" ? "object" : def.type,
                        tooltip: def.tooltip,
                        description: def.description,
                        examples: def.examples,
                        min: def.min, max: def.max, step: def.step, unit: def.unit,
                        // a map or list setting gets its table editor (settings.js EDITOR_HINTS, or the definition's own)
                        editor: def.editor, ...def.editorOptions,
                    };
                    if (def.type === "combo" && Array.isArray(def.options)) {
                        rowInfo.type = "enum";
                        const objects = def.options.some((o) => o && typeof o === "object");
                        rowInfo.values = objects ? Object.fromEntries(def.options.map((o) => (o && typeof o === "object" ? [o.text ?? o.label ?? String(o.value), o.value] : [String(o), o]))) : def.options;
                    }
                    if (rowInfo.type === "number" && Number.isInteger(def.default) && def.step === undefined) rowInfo.type = "int";
                    for (const k of Object.keys(rowInfo)) if (rowInfo[k] === undefined) delete rowInfo[k];
                    const defaultValue = typeof def.default === "function" ? def.default() : def.default;
                    panel.addRow({
                        name: def.id,
                        label: def.name && def.name !== def.id ? def.name : panelHumanize(def.id.split(".").pop()),
                        value: settings.get(def.id),
                        info: rowInfo,
                        defaultValue,
                        keywords: [category, def.id, def.experimental ? "experimental" : ""],
                        commit: (v) => {
                            try {
                                settings.set(def.id, v);
                                if (!Object.is(settings.get(def.id), v)) return false;
                                if (def.id === "LiteGraph.Node.AutoInputWidgets" || def.id === "LiteGraph.Node.CustomOutputs") graphcanvas.node_panel?.refresh();
                            } catch (error) {
                                graphcanvas.showExecutionNotice(error.message);
                                return false;
                            }
                            graphcanvas.setDirty(true, true);
                        },
                    }).classList.toggle("lg-experimental", !!def.experimental);
                }
            }
        }
        panelRenderContributions(panel, "options", { tab: "settings", canvas: graphcanvas, graph: root });
        for (const tab of panelContributedTabs("options")) {
            panel.useTab(tab.id);
            panelRenderContributions(panel, "options", { tab: tab.id, canvas: graphcanvas, graph: root });
        }
        panel.useTab(null);

        // footer: optional and never automatic
        if (pendingModes) {
            panel.addButton(`Apply the model's node modes (${pendingModes})`, () => {
                root.applyExecutionModelModes();
                graphcanvas.setDirty(true, true);
                refresh();
            }).title = "Sets the mode each node type declares under this execution model (one undo step)";
        }
        panel.addButton("Keyboard Shortcuts", () => LiteGraph.commands.execute("litegraph.canvas.shortcuts",
            LiteGraph.commands.contextFor(graphcanvas, { source: "panel" })));
        panel.addButton("Save canvas as defaults", () => {
            const values = {};
            for (const key of panelCanvasOptionKeys()) values[key] = graphcanvas[key];
            panelSaveSetting("LiteGraph.Canvas.Defaults", values);
            graphcanvas.showExecutionNotice?.("Canvas options saved as defaults for new canvases", 2500);
        }).title = "New canvases start with these Canvas options (setting LiteGraph.Canvas.Defaults)";
        if (settings) {
            panel.addButton("Export settings…", (e) => {
                const save = (all) => PanelBuilder.exportSettings({ changed: !all });
                if (!LiteGraph.ContextMenu) return save(false);
                new LiteGraph.ContextMenu([
                    { content: "Changed settings only", callback: () => save(false) },
                    { content: "All settings", callback: () => save(true) },
                ], { event: e, title: "Export settings" });
            }).title = "Saves your settings to a .lgsettings.json file: only those you changed, or all of them";
            panel.addButton("Import settings…", () => {
                const input = document.createElement("input");
                input.type = "file";
                input.accept = ".json,application/json";
                input.addEventListener("change", async () => {
                    const file = input.files?.[0];
                    if (!file) return;
                    PanelBuilder.importSettings(graphcanvas, await file.text());
                    refresh();
                });
                input.click();
            }).title = "Loads a .lgsettings.json file; each value is checked, and a summary says what was applied or refused and why";
            panel.addButton("Reset settings…", () => {
                const confirmed = globalThis.confirm ? globalThis.confirm("Reset every setting to its default? Favourites, recent nodes and panel layout are kept.") : true;
                if (!confirmed) return;
                const count = PanelBuilder.resetSettings();
                graphcanvas.showExecutionNotice?.(`${count} setting${count === 1 ? "" : "s"} reset to the default`, 2500);
                graphcanvas.setDirty(true, true);
                refresh();
            }).title = "Every setting back to its default; stored state (favourites, recent nodes, panel layout) is kept";
        }
        if (LiteGraph.nodeSearch?.usage) {
            panel.addButton("Forget node search history", () => {
                LiteGraph.nodeSearch.usage.clear();
                graphcanvas.showExecutionNotice?.("Recent nodes and search frequency cleared (favourites kept)", 2500);
            }).title = "Clears recently inserted nodes and how often each was inserted; favourites stay (NodeSearchUsage.clear)";
        }

        panel.filter_state.query = query;
        panel.filter_state.modified = modified;
        panel.applyFilter();
        panel.applySort();
        panel.content.scrollTop = scroll;
    };

    panel.addToolbar({
        placeholder: "Search options and settings",
        sorts: [{ id: "declared", label: "By category" }, { id: "az", label: "A–Z" }, { id: "modified", label: "Modified first" }],
    });
    refresh();
    panel.refresh = refresh;
    panel.addDisposer(LiteGraph.extensions?.onChange(() => queueMicrotask(() => {
        if (graphcanvas.options_panel === panel) refresh();
    })));
    PanelHost.place(panel, graphcanvas.canvas.parentNode);
    return panel;
};

/**
 * Downloads the settings as a settings file (`LiteGraph.settings.toJSON`).
 * @param {{changed?: boolean, filename?: string}} [options] - `changed` (default true): only the changed values
 * @returns {object} the file's content
 */
PanelBuilder.exportSettings = function({ changed = true, filename = "litegraph.lgsettings.json" } = {}) {
    const data = LiteGraph.settings.toJSON({ changed, about: `LiteGraph settings, ${changed ? "changed values" : "all values"}, ${new Date().toISOString().slice(0, 10)}` });
    PanelBuilder.downloadSettings(data, filename);
    return data;
};

/** Downloads a settings file; without a page it does nothing. */
PanelBuilder.downloadSettings = function(data, filename) {
    const doc = globalThis.document;
    if (!doc || !globalThis.URL?.createObjectURL) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const link = doc.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
};

/**
 * Applies a settings file and shows what happened: applied, unchanged, waiting for an extension,
 * refused (with the reasons). A file that is not a settings file changes nothing.
 * @returns {{applied: string[], unchanged: string[], pending: string[], refused: object[]}|null}
 */
PanelBuilder.importSettings = function(graphcanvas, text) {
    let result;
    try {
        result = LiteGraph.settings.load(text);
    } catch (error) {
        graphcanvas?.showExecutionNotice?.(`Not imported: ${error.message}`, 5000);
        return null;
    }
    const parts = [`${result.applied.length} applied`];
    if (result.unchanged.length) parts.push(`${result.unchanged.length} unchanged`);
    if (result.pending.length) parts.push(`${result.pending.length} kept for extensions not loaded`);
    if (result.refused.length) parts.push(`${result.refused.length} refused`);
    let message = `Settings imported: ${parts.join(", ")}`;
    if (result.refused.length) {
        message += ". " + result.refused.slice(0, 3).map((r) => `${r.id}: ${r.reason}`).join("; ") + (result.refused.length > 3 ? "; …" : "");
    }
    graphcanvas?.showExecutionNotice?.(message, result.refused.length ? 8000 : 3000);
    graphcanvas?.setDirty?.(true, true);
    return result;
};

/** Every visible setting back to its default; hidden state (favourites, panel layout) stays. @returns {number} how many were reset */
PanelBuilder.resetSettings = function() {
    const settings = LiteGraph.settings;
    return settings.list().filter((def) => !def.hidden && settings.reset(def.id)).length;
};

// ---- keyboard shortcuts panel ----

PanelBuilder.showKeyboardShortcuts = function(canvas) {
    if (canvas.shortcuts_panel) {
        canvas.shortcuts_panel.querySelector("input")?.focus();
        return canvas.shortcuts_panel;
    }
    canvas.closePanels();
    const window = canvas.getCanvasWindow();
    const doc = canvas.canvas.ownerDocument;
    const { commands, keybindings: keys } = LiteGraph;
    const panel = canvas.createPanel("Keyboard Shortcuts", {
        id: "shortcuts", window, closable: true,
        onClose() {
            canvas.shortcuts_panel = null;
            if (panel.contains(doc.activeElement)) canvas.canvas.focus();
        },
    });
    canvas.shortcuts_panel = panel;
    panel.id = "shortcuts-panel";
    panel.classList.add("settings", "lg-shortcuts");
    const header = panelEl(doc, "div", "lg-shortcut-tools");
    const search = panelEl(doc, "input", "lg-shortcut-search");
    search.type = "search";
    search.placeholder = "Find a command, key or gesture";
    search.setAttribute("aria-label", "Find a command, key or gesture");
    const status = panelEl(doc, "div", "lg-shortcut-status");
    status.setAttribute("role", "status");
    const actions = panelEl(doc, "div", "lg-shortcut-actions");
    header.append(search, status, actions);
    panel.content.before(header);
    const labels = { canvas: "Editor", edit: "Editing", selection: "Selection", view: "View" };
    const label = (command) => String(typeof command.label === "function" ? command.label(commands.contextFor(canvas)) : (command.label ?? command.id));
    const format = (combo) => combo.replace(/ $/, "space").replace(/arrow(left|right|up|down)/g, (_, key) => ({ left: "←", right: "→", up: "↑", down: "↓" })[key])
        .replace(/(^|\+)([a-z])/g, (_, prefix, letter) => prefix + letter.toUpperCase());
    const button = (parent, text, tooltip, callback) => {
        const el = panelEl(doc, "button", "btn", text);
        el.type = "button";
        el.title = tooltip;
        el.setAttribute("aria-label", tooltip);
        el.addEventListener("click", callback);
        parent.append(el);
        return el;
    };
    let capture = null;
    const reset = (message = "Select a key to change it, or use + to add one.") => {
        capture = null;
        actions.replaceChildren();
        status.textContent = message;
    };
    const begin = (command, combo, target) => {
        reset(`Press a new shortcut for ${label(command)}. Escape cancels.`);
        capture = { command, combo, target };
        target.focus();
        if (combo) button(actions, "Remove shortcut", `Remove ${format(combo)} from ${label(command)}`, () => {
            keys.unbind(combo, command.id);
            reset(`Removed ${format(combo)} from ${label(command)}.`);
            render();
            search.focus();
        });
    };
    function render() {
        const query = search.value.trim().toLowerCase();
        const groups = new Map();
        const inactive = LiteGraph.extensions?.inactiveCommands() ?? [];
        for (const command of [...commands.list(), ...inactive]) {
            const category = labels[command.category] ?? (command.category || "Other");
            const combos = keys.combosFor(command.id);
            const disabled = !commands.has(command.id);
            if (disabled && !combos.length) continue;
            if (![label(command), category, ...combos, ...combos.map(format)].join(" ").toLowerCase().includes(query)) continue;
            if (!groups.has(category)) groups.set(category, []);
            groups.get(category).push({ command, combos, disabled });
        }
        panel.content.replaceChildren();
        for (const [category, rows] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
            panel.content.append(panelEl(doc, "h3", "lg-shortcut-category", category));
            for (const { command, combos, disabled } of rows.sort((a, b) => label(a.command).localeCompare(label(b.command)))) {
                const row = panelEl(doc, "div", "lg-shortcut-row");
                row.dataset.command = command.id;
                row.append(panelEl(doc, "span", "lg-shortcut-label", label(command)));
                const binding = panelEl(doc, "div", "lg-shortcut-keys");
                for (const combo of combos) button(binding, format(combo), `Change ${format(combo)} for ${label(command)}`,
                    (event) => begin(command, combo, event.currentTarget));
                if (!combos.length) binding.append(panelEl(doc, "span", "lg-shortcut-unbound", "Unbound"));
                if (disabled) {
                    const context = commands.contextFor(canvas);
                    for (const combo of combos) {
                        const effective = keys.resolve(combo).find(entry => commands.isEnabled(entry.commandId, context));
                        const fallback = effective && commands.get(effective.commandId);
                        binding.append(panelEl(doc, "span", "lg-shortcut-unbound",
                            fallback ? `Extension off · ${format(combo)} uses ${label(fallback)}` : `Extension off · ${format(combo)} has no default here`));
                    }
                }
                button(binding, "+", `Add a shortcut for ${label(command)}`, (event) => begin(command, null, event.currentTarget));
                row.append(binding);
                panel.content.append(row);
            }
        }
        // gestures: the pointer and hold gestures, from the table the guide is generated from
        const gestures = keys.gestures?.list() ?? [];
        const plain = (text) => String(text).replace(/\*\*|`/g, "");
        let shownGestures = 0;
        for (const [group, title] of Object.entries(GESTURE_GROUPS)) {
            const rows = gestures.filter((row) => row.group === group).filter((row) => !query
                || [row.where, row.gesture, row.does, title, "gesture", ...(row.settings ?? [])].join(" ").toLowerCase().includes(query));
            if (!rows.length) continue;
            panel.content.append(panelEl(doc, "h3", "lg-shortcut-category lg-gesture-category", "Gestures: " + title));
            for (const row of rows) {
                const off = !!row.ext && LiteGraph.extensions?.isEnabled?.(row.ext) !== true;
                const el = panelEl(doc, "div", "lg-shortcut-row lg-gesture-row");
                el.dataset.gesture = row.id;
                const settingsText = (row.settings ?? []).join(", ");
                el.title = [`${row.where}: ${plain(row.gesture)}`, plain(row.does),
                    settingsText ? `Setting: ${settingsText}` : "Fixed: no setting changes it",
                    off ? `Extension ${row.ext} is off` : (row.ext ? `Provided by the ${row.ext} extension` : "Core")].join("\n");
                el.append(panelEl(doc, "span", "lg-shortcut-label", `${row.where}: ${plain(row.does)}`));
                const binding = panelEl(doc, "div", "lg-shortcut-keys");
                binding.append(panelEl(doc, "kbd", "lg-gesture-keys", plain(row.gesture)));
                if (off) binding.append(panelEl(doc, "span", "lg-shortcut-unbound", `Extension off · ${row.ext}`));
                el.append(binding);
                panel.content.append(el);
                ++shownGestures;
            }
        }
        if (!groups.size && !shownGestures) panel.content.append(panelEl(doc, "p", "lg-shortcut-unbound", "No matching shortcuts."));
    }
    search.addEventListener("input", () => { reset(); render(); });
    panel.addEventListener("keydown", event => {
        if (event.isComposing) return;
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (capture || actions.childElementCount) { reset(); search.focus(); }
            else panel.close();
            return;
        }
        if (!capture || event.target !== capture.target) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat || ["Unidentified", "Dead", "Process"].includes(event.key)) return;
        const combo = KeybindingRegistry.fromEvent(event);
        if (!combo) return;
        if (combo === "space") {
            status.textContent = "Space is reserved for hold-to-pan. Try a different key or add a modifier.";
            return;
        }
        const previous = capture;
        apply(previous.command, previous.combo, combo);
    }, { capture: true });
    function apply(command, previous, combo) {
        combo = KeybindingRegistry.normalize(combo);
        if (keys.combosFor(command.id).includes(combo)) {
            reset(`${format(combo)} is already assigned to ${label(command)}.`);
            search.focus();
            return;
        }
        const saved = keys.exportUserLayer().bindings;
        const existing = Object.hasOwn(saved, combo) ? [saved[combo]] : [];
        const conflicts = [...new Set([...existing, ...keys.resolve(combo).map(entry => entry.commandId)])].filter(id => id && id !== command.id);
        const save = () => {
            if (previous) keys.unbind(previous, command.id);
            keys.setUserBinding(combo, command.id);
            reset(`Assigned ${format(combo)} to ${label(command)}.`);
            render();
            search.focus();
        };
        if (!conflicts.length) { save(); return; }
        reset(`${format(combo)} is assigned to ${conflicts.map(id => commands.get(id) ? label(commands.get(id)) : id).join(", ")}. Replace these bindings?`);
        button(actions, "Replace", `Replace bindings for ${format(combo)}`, save).focus();
        button(actions, "Cancel", "Keep existing shortcuts", () => { reset(); search.focus(); });
    }
    panel.addButton("Restore defaults", () => {
        reset("Restore all default shortcuts and clear custom bindings?");
        button(actions, "Restore", "Restore all default shortcuts", () => {
            keys.resetUserLayer();
            reset("Default shortcuts restored.");
            render();
            search.focus();
        }).focus();
        button(actions, "Cancel", "Keep custom shortcuts", () => { reset(); search.focus(); });
    });
    reset();
    render();
    panel.addDisposer(LiteGraph.extensions?.onChange(() => { reset(); render(); }));
    PanelHost.place(panel, canvas.canvas.parentNode);
    search.focus();
    return panel;
};

// ---- node details panel ----

function panelNodeColorName(node) {
    if (node.color === undefined && node.bgcolor === undefined) return "";
    return Object.keys(LGraphCanvas.node_colors).find((name) => LGraphCanvas.node_colors[name].color == node.color) ?? "custom";
}

function panelShapeName(node) {
    const names = { [LiteGraph.BOX_SHAPE]: "box", [LiteGraph.ROUND_SHAPE]: "round", [LiteGraph.CIRCLE_SHAPE]: "circle", [LiteGraph.CARD_SHAPE]: "card" };
    return names[node._shape ?? node.shape] ?? "default";
}

function panelSlotColor(canvas, type) {
    return canvas?.default_connection_color_byType?.[type] ?? LGraphCanvas.link_type_colors?.[type] ?? "#999";
}

/** A signature of what the node panel's layout depends on (rebuilt when it changes). */
function panelNodeSignature(node) {
    return JSON.stringify([
        node.getAutoInputWidgetsVisible?.(),
        Object.keys(node.properties ?? {}),
        (node.widgets ?? []).map((w) => [w?.name, w?.type]),
        (node.inputs ?? []).map((s) => [s.name, s.type, s.link != null, s.property, s.widget?.name, s.widget?.visibility]),
        (node.outputs ?? []).map((s) => [s.name, s.type, s.links?.length ?? 0, s.property, s.widget?.name, s.widget?.visibility]),
        node.mode,
    ]);
}

/** The details panel after its node was removed: open and empty until a node is selected. */
PanelBuilder.showNoNode = function(graphcanvas) {
    const panel = graphcanvas.createPanel("Details", {
        closable: true,
        window: graphcanvas.getCanvasWindow(),
        id: "node",
        onOpen() { graphcanvas.NODEPANEL_IS_OPEN = true; },
        onClose() { graphcanvas.NODEPANEL_IS_OPEN = false; graphcanvas.node_panel = null; },
    });
    graphcanvas.node_panel = panel;
    panel.id = "node-panel";
    panel.node = null;
    panel.classList.add("settings", "lg-node-panel");
    panel.content.append(panelEl(panel._doc, "div", "lg-note", "The node was removed. Select a node to see its details."));
    PanelHost.place(panel, graphcanvas.canvas.parentNode);
    return panel;
};

/**
 * Builds the node details panel.
 * @param {LGraphCanvas} graphcanvas
 * @param {LGraphNode} node
 * @returns {HTMLElement} the panel
 */
PanelBuilder.showNode = function(graphcanvas, node) {
    graphcanvas.SELECTED_NODE = node;
    graphcanvas.closePanels();
    const ref_window = graphcanvas.getCanvasWindow();
    const panel = graphcanvas.createPanel(node.getEditableTitle(), {
        closable: true,
        window: ref_window,
        id: "node",
        onOpen() { graphcanvas.NODEPANEL_IS_OPEN = true; },
        onClose() { graphcanvas.NODEPANEL_IS_OPEN = false; graphcanvas.node_panel = null; },
    });
    graphcanvas.node_panel = panel;
    panel.id = "node-panel";
    panel.node = node;
    panel.classList.add("settings", "lg-node-panel");
    const doc = panel._doc;
    const graph = node.graph;
    let signature = "";

    // Keep the setter's public return unchanged; the editor records accepted edits only.
    const setProperty = (name, value) => {
        const previous = node.properties[name];
        node.setProperty(name, value);
        return !Object.is(previous, node.properties[name]);
    };

    const { edit, preview: previewEdit, commit: commitEdit, dispose: endEdit } = PanelBuilder.editSession(graphcanvas, () => node.graph, node);
    panel.addDisposer(endEdit);

    // the former update function, still passed to onAddPropertyToPanel(name, panel, value, info, fUpdate)
    const fUpdate = (name, value) => {
        edit(`Edit ${name}`, () => {
            switch (name) {
                case "Title":
                    node.setEditableTitle(value);
                    break;
                case "Mode": {
                    const kV = typeof value === "number" ? value : Object.values(LiteGraph.NODE_MODES).indexOf(value);
                    if (kV >= 0 && LiteGraph.NODE_MODES[kV]) {
                        if (node.changeMode(kV) === false && node.mode_refusal) graphcanvas.showExecutionNotice(node.mode_refusal);
                    } else {
                        LiteGraph.log_warn("lgraphcanvas", "showShowNodePanel", "unexpected mode", value, kV);
                    }
                    break;
                }
                case "Color":
                    if (!value) {
                        delete node.color;
                        delete node.bgcolor;
                    } else if (LGraphCanvas.node_colors[value]) {
                        node.color = LGraphCanvas.node_colors[value].color;
                        node.bgcolor = LGraphCanvas.node_colors[value].bgcolor;
                    } else {
                        LiteGraph.log_warn("lgraphcanvas", "showShowNodePanel", "unexpected color", value);
                    }
                    break;
                default:
                    return setProperty(name, value);
            }
        });
    };
    panel.fUpdate = fUpdate;

    const def = LiteGraph.getNodeDefinition?.(node.type) ?? null;

    const renderHeader = () => {
        const header = panelEl(doc, "div", "lg-node-header");
        const typeLine = panelEl(doc, "div", "lg-node-typeline");
        typeLine.append(panelEl(doc, "code", "node_type", node.type ?? ""));
        typeLine.append(panelEl(doc, "span", "lg-chip lg-chip-id", "#" + node.id));
        header.append(typeLine);
        const chips = panelEl(doc, "div", "lg-chips");
        const chip = (text, cls, title) => { const c = panelEl(doc, "span", "lg-chip " + (cls ?? ""), text); if (title) c.title = title; chips.append(c); };
        if (def?.category) chip(def.category, "lg-chip-cat", "Category");
        if (def?.pack) chip(def.pack.version ? `${def.pack.title ?? def.pack.id} ${def.pack.version}` : def.pack.title ?? def.pack.id, "lg-chip-pack", "Pack");
        if (def?.source) chip(def.source, "lg-chip-src", "Source");
        if (def?.deprecated) chip("deprecated", "lg-chip-warn", "This node type is deprecated");
        if (def?.experimental) chip("experimental", "lg-chip-exp", "This node type is experimental");
        if (node.graph?._subgraph_node) chip("path " + String(node.getPath?.() ?? ""), "lg-chip-path", "Path inside the document");
        if (chips.childNodes.length) header.append(chips);
        const missing = LiteGraph.getMissingCapabilities?.(node.type) ?? [];
        if (missing.length) header.append(panelEl(doc, "div", "lg-note lg-warn", `This runtime lacks: ${missing.join(", ")}. The node may not run here.`));
        const desc = def?.description || node.constructor?.desc || "";
        if (desc) header.append(panelEl(doc, "div", "node_desc", desc));
        const usage = node.constructor?.def?.usage ?? def?.usage;
        if (usage) header.append(panelEl(doc, "div", "lg-node-usage", usage));
        panel.content.insertBefore(header, panel.empty_element);
    };

    const rowFor = (name) => panel._rows.find((row) => row.dataset.property === name && row.closest(".lg-section")?.dataset.section === "properties")
        ?? panel._rows.find((row) => row.dataset.property === name);

    const linkedPropertyInput = (name) => PanelBuilder.linkedPropertyInput(node, name);
    const propertyValue = (name) => {
        const input = linkedPropertyInput(name);
        return input ? node.getInputData(node.inputs.indexOf(input)) : node.properties[name];
    };

    function inner_refresh() {
        const scroll = panel.content.scrollTop;
        const query = panel.filter_state.query;
        const modified = panel.filter_state.modified;
        panel.clear();
        panel.title_element.textContent = node.getEditableTitle();
        renderHeader();
        signature = panelNodeSignature(node);

        // General
        panel.addSection("General", { id: "general" });
        panel.addRow({ name: "Title", value: node.getEditableTitle(), info: { type: "string", multiline: false, tooltip: "The title shown in the node's title bar" }, commit: (v) => { fUpdate("Title", v); panel.title_element.textContent = node.getEditableTitle(); } });
        panel.addRow({
            name: "node-tooltip", label: "Tooltip",
            value: node.tooltip ?? node.properties?.tooltip ?? "",
            info: { type: "text", tooltip: "Custom text shown over the node. Clear it to use the node's built-in explanation." },
            commit: (value) => edit("Edit tooltip", () => { node.tooltip = value.trim(); }),
        });
        const description = graphcanvas.getNodeTooltipText(node);
        if (description) panel.addNote(description, "lg-note");
        const validModes = LiteGraph.getValidNodeModes?.(node) ?? LiteGraph.NODE_MODES.map((_, i) => i);
        const invalid = LiteGraph.NODE_MODES.filter((_, i) => !validModes.includes(i));
        panel.addRow({
            name: "Mode",
            value: LiteGraph.NODE_MODES[node.mode],
            info: {
                type: "enum",
                values: LiteGraph.NODE_MODES.filter((_, i) => validModes.includes(i)),
                tooltip: "When the node runs" + (invalid.length ? `. Not offered for this type under the document's execution model: ${invalid.join(", ")}` : ""),
                description: "Always: on every step it is due. On event: when an action reaches it. Never: it does not run. On trigger / on request: when triggered or when a node pulls its output.",
            },
            commit: (v) => fUpdate("Mode", v),
        });
        panel.addRow({
            name: "Color",
            value: panelNodeColorName(node),
            info: { editor: "nodecolor", tooltip: "Title and body colours from the canvas palette" },
            target: node,
            commit: (v) => fUpdate("Color", v),
        });
        panel.addRow({
            name: "Shape",
            value: panelShapeName(node),
            info: { type: "enum", values: LiteGraph.VALID_SHAPES ?? ["default", "box", "round", "card"], tooltip: "The node's outline" },
            commit: (v) => edit("Edit shape", () => { node.shape = v; }),
        });
        panel.addRow({ name: "Collapsed", value: !!node.flags?.collapsed, info: { type: "boolean", tooltip: "Show only the title bar" }, commit: (v) => edit("Collapse", () => { if (!!node.flags.collapsed !== v) node.collapse(true); }) });
        {
            const choices = LGraphCanvas.COLLAPSED_CHOICES;
            panel.addRow({
                name: "Collapsed shows",
                value: choices.find(([, value]) => value === node.flags?.collapsed_show)?.[0] ?? "Use default",
                info: { type: "enum", values: choices.map(([label]) => label), tooltip: "What the node shows while collapsed. The default is the setting LiteGraph.Node.CollapsedShow" },
                commit: (v) => graphcanvas.setNodesCollapsedShow([node], choices.find(([label]) => label === v)?.[1]),
            });
        }
        if (node.resizable !== false) {
            const limits = { "Use default": undefined, "Any size": "free", "Keep sockets visible": "slots", "Keep all content visible": "content" };
            panel.addRow({
                name: "Smallest size",
                value: Object.keys(limits).find((label) => limits[label] === node.flags?.resize_limit) ?? "Use default",
                info: { type: "enum", values: Object.keys(limits), tooltip: "How far the node can be shrunk by hand. The default is the setting LiteGraph.Node.ResizeLimit" },
                commit: (v) => graphcanvas.setNodesResizeLimit([node], limits[v]),
            });
        }
        panel.addRow({ name: "Pinned", value: !!node.flags?.pinned, info: { type: "boolean", tooltip: "Pinned nodes cannot be moved or resized" }, commit: (v) => edit("Pin", () => node.pin(v)) });
        panel.addRow({ name: "Show in Live mode", value: graphcanvas.isNodeShownLive?.(node) ?? true, info: { type: "boolean", tooltip: "Draw this node in Live mode. Unset, nodes that draw content show." },
            commit: (v) => graphcanvas.setNodesShownLive?.([node], !!v) });

        const bindingButtons = (row, actions) => {
            if (!actions.length) return;
            const controls = panelEl(doc, "span", "lg-slot-actions");
            for (const entry of actions) {
                const button = panelEl(doc, "button", `lg-btn lg-binding-button ${entry.className ?? ""}`);
                button.type = "button";
                button.disabled = !!entry.disabled;
                button.title = entry.tooltip ?? entry.content;
                button.setAttribute("aria-label", button.title);
                button.addEventListener("click", entry.callback);
                controls.appendChild(button);
            }
            (row.querySelector(".lg-row-tail") ?? row).prepend(controls);
        };

        // Properties
        const props = Object.keys(node.properties ?? {});
        if (props.length) {
            panel.addSection("Properties", { id: "properties" });
            const bulk = panelEl(doc, "div", "lg-expose-all", "Expose all");
            bindingButtons(bulk, graphcanvas.getBulkExposureOptions(node));
            panel._target.appendChild(bulk);
            // the node type's own words, where the property carries none
            const described = (pName, info) => {
                const text = info.tooltip || info.description ? "" : def?.properties && Object.hasOwn(def.properties, pName) ? def.properties[pName].description : "";
                return text ? { ...info, tooltip: text } : info;
            };
            const entries = props.map((pName, index) => {
                const info = described(pName, node.getPropertyInfo(pName) ?? {});
                const widget = node.widgets?.find(w => w?.options?.property === pName);
                if (widget && ["string", "text"].includes(info.type)) {
                    const limits = {};
                    for (const key of ["multiline", "singleWord", "maxLength"]) {
                        if (widget.options[key] != null) limits[key] = widget.options[key];
                    }
                    return { pName, index, info: { ...info, ...limits } };
                }
                return { pName, index, info };
            })
                .filter((entry) => !entry.info.hidden);
            const sortMode = panelSetting("LiteGraph.Panel.PropertySort", "declared");
            entries.sort((a, b) => ((a.info.order ?? 0) - (b.info.order ?? 0)) || (sortMode === "az" ? a.pName.localeCompare(b.pName) : a.index - b.index));
            const sections = new Map();
            for (const entry of entries) {
                const key = entry.info.section ?? "";
                if (!sections.has(key)) sections.set(key, []);
                sections.get(key).push(entry);
            }
            const body = panel._target;
            for (const [sectionName, list] of sections) {
                if (sectionName) {
                    const sub = panelEl(doc, "div", "lg-subsection");
                    sub.append(panelEl(doc, "div", "lg-subsection-title", sectionName));
                    body.append(sub);
                    panel._target = sub;
                } else {
                    panel._target = body;
                }
                for (const { pName, info } of list) {
                    const value = propertyValue(pName);
                    // in case the node wants control over its panel row
                    // (registered handlers too; its own rule: any truthy result, a {return_value} counting by its value;
                    // strict with LiteGraph.Hooks.StrictHandled)
                    const r = node.processCallbackHandlers
                        ? node.processCallbackHandlers("onAddPropertyToPanel", { def_cb: node.onAddPropertyToPanel }, pName, panel, value, info, fUpdate)
                        : node.onAddPropertyToPanel?.(pName, panel, value, info, fUpdate);
                    if (CallbackHandler.handledAt("onAddPropertyToPanel", r, panelRowHandled)) continue;
                    const connected = !!linkedPropertyInput(pName);
                    const row = panel.addRow({
                        name: pName,
                        value,
                        info: { ...info, readonly: !!(info.readonly || connected), ...(connected ? { editor: "readonly" } : {}), type: info.type ?? (typeof value === "number" ? "number" : undefined) },
                        target: node,
                        commit: (v) => commitEdit(`Edit ${pName}`, () => setProperty(pName, v)),
                        preview: (v) => previewEdit(`Edit ${pName}`, () => setProperty(pName, v)),
                    });
                    bindingButtons(row, graphcanvas.getValueExposureOptions(node, pName));
                }
            }
            panel._target = body;
        }

        // Widgets that no property backs
        const bound = new Set(props);
        const widgets = (node.widgets ?? []).filter((w) => w && node.isSlotWidgetVisible(w) &&
            !(w.options?.property && bound.has(w.options.property)) && !bound.has(w.name));
        if (widgets.length) {
            panel.addSection("Widgets", { id: "widgets" });
            for (const w of widgets) {
                if (w.type === "button") {
                    const button = panelEl(doc, "button", "lg-btn lg-widget-btn", w.label || w.name || "button");
                    button.type = "button";
                    button.addEventListener("click", () => { w.callback?.(w, graphcanvas, node, null, null); graphcanvas.setDirty(true, true); });
                    const holder = panelEl(doc, "div", "property lg-row lg-button-row");
                    holder.dataset.property = w.name ?? "";
                    holder.dataset.order = String(panel._row_counter++);
                    holder.dataset.search = String(w.label || w.name || "").toLowerCase();
                    holder.append(button);
                    panel._target.append(holder);
                    panel._rows.push(holder);
                    holder.setValue = () => {};
                    continue;
                }
                const linked = node.isWidgetLinked?.(w);
                const opts = { ...(w.options ?? {}) };
                delete opts.property;
                const row = panel.addRow({
                    name: w.name ?? "",
                    label: w.label || w.name,
                    value: node.getSlotWidgetValue(w),
                    info: { ...opts, widget: w.type === "text" && !opts.multiline ? "string" : w.type, type: w.type, map_stores: "key", readonly: !!(w.disabled || linked), ...(linked ? { editor: "readonly" } : {}), tooltip: w.tooltip ?? opts.tooltip ?? (linked ? "Driven by its linked input" : undefined) },
                    target: w,
                    keywords: ["widget"],
                    commit: (v) => commitEdit(`Edit ${w.name}`, () => graphcanvas.applyWidgetValue(node, w, v)),
                    preview: (v) => previewEdit(`Edit ${w.name}`, () => graphcanvas.applyWidgetValue(node, w, v)),
                });
                row.dataset.widget = "1";
                bindingButtons(row, graphcanvas.getValueExposureOptions(node, w.name, w));
            }
        }

        // Inputs and outputs
        const slotRows = (title, id, slots, isInput) => {
            panel.addSection(title, { id, collapsed: false });
            if (isInput ? node.constructor.allowCustomInputs === true : node.canCreateCustomOutputs?.()) {
                const create = panelEl(doc, "button", "lg-btn", isInput ? "Create input" : "Create output");
                create.type = "button";
                create.addEventListener("click", (event) => graphcanvas.showNewSlotMenu(node, isInput, event));
                panel._target.appendChild(create);
            }
            const slotDefs = (isInput ? def?.inputs : def?.outputs) ?? [];
            (slots ?? []).forEach((slot, index) => {
                const row = panelEl(doc, "div", "property lg-row lg-slot");
                row.dataset.property = slot.name ?? String(index);
                row.dataset.order = String(panel._row_counter++);
                const dot = panelEl(doc, "span", "lg-slot-dot");
                dot.style.background = panelSlotColor(graphcanvas, slot.type);
                const name = panelEl(doc, "span", "property_name");
                name.append(dot, panelEl(doc, "span", "lg-label", slot.label || slot.localized_name || slot.name || `#${index}`));
                const slotDef = slotDefs.find((d) => d.name === slot.name) ?? slotDefs[index];
                const tip = slotDef?.tooltip ?? slotDef?.description ?? slot.tooltip;
                if (tip) name.title = tip;
                const value = panelEl(doc, "span", "property_value");
                value.append(panelEl(doc, "code", "lg-slot-type", slot.type === LiteGraph.EVENT ? "event" : String(slot.type ?? "*")));
                const links = isInput ? (slot.link != null ? [slot.link] : []) : (slot.links ?? []);
                for (const linkId of links) {
                    const link = node.graph?.links?.[linkId];
                    if (!link) continue;
                    const other = node.graph.getNodeById(isInput ? link.origin_id : link.target_id);
                    if (!other) continue;
                    const otherSlot = isInput ? other.outputs?.[link.origin_slot] : other.inputs?.[link.target_slot];
                    const go = panelEl(doc, "button", "lg-link-btn", `${isInput ? "←" : "→"} ${other.title}${otherSlot?.name ? "." + otherSlot.name : ""}`);
                    go.type = "button";
                    go.title = "Select and centre this node";
                    go.addEventListener("click", () => {
                        graphcanvas.selectNode(other);
                        graphcanvas.centerOnNode?.(other);
                        graphcanvas.setDirty(true, true);
                    });
                    value.append(go);
                }
                if (!links.length) value.append(panelEl(doc, "span", "lg-muted", slot.optional ? "optional, not connected" : "not connected"));
                const autoWidget = isInput && node.getAutoInputWidget?.(slot);
                if (autoWidget) {
                    const connected = slot.link != null;
                    const editor = panel.addRow({
                        name: slot.name,
                        label: slot.label || slot.name,
                        value: node.getSlotWidgetValue(autoWidget),
                        info: { ...autoWidget.options, type: autoWidget.type, ...(connected ? { readonly: true, editor: "readonly" } : {}) },
                        commit: (next) => commitEdit("Edit input value", () => graphcanvas.applyWidgetValue(node, autoWidget, next)),
                    });
                    editor.dataset.autoInput = String(index);
                    editor.appendChild(value);
                    return;
                }
                row.append(name, value);
                const widgetOptions = graphcanvas.getSlotWidgetMenu(node, isInput, index);
                if (widgetOptions.length) {
                    const hasWidget = !!node.getWidgetFromSlot(slot);
                    const control = panelEl(doc, "button", `lg-btn lg-binding-button lg-bind-widget${hasWidget ? " lg-bind-active" : ""}`);
                    control.type = "button";
                    control.title = hasWidget ? "Slot widget settings" : (widgetOptions[0].tooltip ?? widgetOptions[0].content);
                    control.setAttribute("aria-label", control.title);
                    control.addEventListener("click", (event) => {
                        if (!node.getWidgetFromSlot(slot)) widgetOptions[0].callback();
                        else LiteGraph.ContextMenu(widgetOptions, { event }, graphcanvas.getCanvasWindow());
                    });
                    row.appendChild(control);
                }
                row.dataset.search = [slot.name, slot.label, slot.type].filter(Boolean).join(" ").toLowerCase();
                row.setValue = () => {};
                panel._target.append(row);
                panel._rows.push(row);
            });
        };
        slotRows("Inputs", "inputs", node.inputs, true);
        slotRows("Outputs", "outputs", node.outputs, false);

        // Execution
        panel.addSection("Execution", { id: "execution", collapsed: true });
        const decl = def?.execution;
        if (decl) {
            for (const [key, value] of Object.entries(decl)) {
                if (value === undefined || value === null || typeof value === "function" || (Array.isArray(value) && !value.length)) continue;
                const shown = Array.isArray(value) ? value.map((v) => (typeof v === "number" ? LiteGraph.NODE_MODES[v] ?? v : v)).join(", ") : typeof value === "number" && key.includes("mode") ? LiteGraph.NODE_MODES[value] ?? value : value;
                panel.addRow({ name: "decl." + key, label: panelHumanize(key), value: shown, info: { type: typeof shown === "boolean" ? "boolean" : "string", readonly: true, tooltip: "Declared by the node type (static def.execution)" } });
            }
        }
        const state = node.execution_state;
        panel.addRow({ name: "state.status", label: "Status", value: state?.status ?? "idle", info: { type: "string", readonly: true, tooltip: "The last execution state reported for this node" } });
        if (state?.max) panel.addRow({ name: "state.progress", label: "Progress", value: `${state.value ?? 0} / ${state.max}`, info: { type: "string", readonly: true } });
        if (state?.message) panel.addNote(state.message, "lg-note " + (state.status === "error" ? "lg-error" : ""));
        try {
            const issues = (node.graph?.checkExecution?.().issues ?? []).filter((issue) => issue.node === node);
            for (const issue of issues) panel.addNote(`${issue.code}: ${issue.message}`, "lg-note lg-warn");
            if (!issues.length) panel.addNote("No execution problem found for this node.", "lg-note lg-muted");
        } catch (error) {
            LiteGraph.log_warn("panels", "checkExecution", error);
        }

        // contributed sections (LiteGraph.registerPanelSection)
        panelRenderContributions(panel, "node", { node, canvas: graphcanvas, graph: node.graph });

        // Advanced
        panel.addSection("Advanced", { id: "advanced", collapsed: true });
        panel.addRow({ name: "id", label: "Id", value: String(node.id), info: { type: "string", readonly: true } });
        if (node.graph?._subgraph_node) panel.addRow({ name: "path", label: "Path", value: String(node.getPath?.() ?? ""), info: { type: "string", readonly: true } });
        panel.addRow({
            name: "pos", label: "Position", value: [...node.pos], info: { type: "vec2", precision: 0 },
            commit: (v) => !LiteGraph.isPositionLocked(node) && commitEdit("Move node", () => { node.pos[0] = v[0]; node.pos[1] = v[1]; }),
            preview: (v) => !LiteGraph.isPositionLocked(node) && previewEdit("Move node", () => { node.pos[0] = v[0]; node.pos[1] = v[1]; }),
        });
        panel.addRow({
            name: "size", label: "Size", value: [...node.size], info: { type: "vec2", precision: 0, min: 0 },
            commit: (v) => !LiteGraph.isPositionLocked(node) && commitEdit("Resize node", () => node.setSize(v)),
            preview: (v) => !LiteGraph.isPositionLocked(node) && previewEdit("Resize node", () => node.setSize(v)),
        });
        const swatches = Object.values(LGraphCanvas.node_colors).map((c) => c.bgcolor);
        panel.addRow({ name: "bgcolor", label: "Body colour", value: node.bgcolor ?? "", info: { type: "color", presets: swatches, clearable: true }, commit: (v) => edit("Edit colour", () => { if (v) node.bgcolor = v; else delete node.bgcolor; }) });
        panel.addRow({ name: "color", label: "Title colour", value: node.color ?? "", info: { type: "color", presets: Object.values(LGraphCanvas.node_colors).map((c) => c.color), clearable: true }, commit: (v) => edit("Edit colour", () => { if (v) node.color = v; else delete node.color; }) });
        panel.addRow({ name: "flags", label: "Flags", value: { ...node.flags }, info: { type: "object", readonly: true } });
        const json = panelEl(doc, "pre", "lg-json");
        try { json.textContent = JSON.stringify(node.serialize(), null, 1); } catch (error) { json.textContent = String(error); }
        const copy = panelEl(doc, "button", "lg-btn", "Copy JSON");
        copy.type = "button";
        copy.addEventListener("click", () => {
            if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("export", node.graph, { canvas: graphcanvas })) return;
            const text = json.textContent;
            const clip = ref_window?.navigator?.clipboard;
            if (clip?.writeText) clip.writeText(text).catch(() => {});
        });
        const jsonBox = panelEl(doc, "div", "lg-json-box");
        jsonBox.append(copy, json);
        panel._target.append(jsonBox);
        panel.endSection();

        // the node's own additions, after the sections (former hook)
        if (node.processCallbackHandlers) node.processCallbackHandlers("onShowCustomPanelInfo", { def_cb: node.onShowCustomPanelInfo }, panel);
        else node.onShowCustomPanelInfo?.(panel);

        panel.footer.replaceChildren();
        panel.addButton("Center", () => { graphcanvas.centerOnNode?.(node); graphcanvas.setDirty(true, true); }).title = "Centre the canvas on this node";
        if (!node.block_delete) {
            panel.addButton("Delete", function() {
                if (node.block_delete) return;
                node.graph.remove(node);
                panel.close();
            }).classList.add("delete");
        }

        panel.filter_state.query = query;
        panel.filter_state.modified = modified;
        panel.applyFilter();
        panel.applySort();
        panel.content.scrollTop = scroll;
    }
    panel.inner_refresh = inner_refresh;
    panel.refresh = inner_refresh;

    panel.inner_showCodePad = function(propname) {
        panel.classList.remove("settings");
        panel.classList.add("centered");
        panel.alt_content.replaceChildren();
        const textarea = panelEl(doc, "textarea", "code");
        panel.alt_content.append(textarea);
        const fDoneWith = () => {
            panel.toggleAltContent(false);
            panel.toggleFooterVisibility(true);
            textarea.remove();
            panel.classList.add("settings");
            panel.classList.remove("centered");
            inner_refresh();
        };
        textarea.value = node.properties[propname] ?? "";
        textarea.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key == "Enter" && e.ctrlKey) {
                fUpdate(propname, textarea.value);
                fDoneWith();
            }
        });
        panel.toggleAltContent(true);
        panel.toggleFooterVisibility(false);
        textarea.style.height = "calc(100% - 40px)";
        const assign = panel.addButton("Assign", () => { fUpdate(propname, textarea.value); fDoneWith(); });
        panel.alt_content.appendChild(assign);
        const button = panel.addButton("Close", fDoneWith);
        button.style.float = "right";
        panel.alt_content.appendChild(button);
        textarea.focus();
    };

    // follow selection (pin) and live refresh
    const follow = panelEl(doc, "button", "lg-icon-btn lg-follow-btn", "⌖");
    follow.type = "button";
    const syncFollow = () => {
        const on = !!panelSetting("LiteGraph.Panel.FollowSelection", false);
        follow.classList.toggle("active", on);
        follow.title = on ? "Following the selection (click to keep this node)" : "Showing this node (click to follow the selection)";
        follow.setAttribute("aria-pressed", String(on));
    };
    follow.addEventListener("click", () => { panelSaveSetting("LiteGraph.Panel.FollowSelection", !panelSetting("LiteGraph.Panel.FollowSelection", false)); syncFollow(); });
    syncFollow();
    panel.actions.prepend(follow);

    panel.addToolbar({
        placeholder: "Search this node",
        sorts: [{ id: "declared", label: "Declared order" }, { id: "az", label: "A–Z" }, { id: "modified", label: "Modified first" }],
        sort: panelSetting("LiteGraph.Panel.PropertySort", "declared") === "az" ? "az" : "declared",
        onSort: (mode) => panelSaveSetting("LiteGraph.Panel.PropertySort", mode),
    });
    inner_refresh();

    if (graph?.events?.on) {
        const events = graph.events;
        let timer = null;
        const soon = () => {
            if (timer) return;
            timer = setTimeout(() => {
                timer = null;
                if (!panel.parentNode && !panel.isConnected) return;
                if (panelNodeSignature(node) !== signature) { if (!panelIsEditing(panel)) inner_refresh(); return; }
                rowFor("Title")?.setValue(node.getEditableTitle());
                rowFor("node-tooltip")?.setValue(node.tooltip ?? node.properties?.tooltip ?? "");
                panel.title_element.textContent = node.getEditableTitle();
                rowFor("Mode")?.setValue(LiteGraph.NODE_MODES[node.mode]);
                rowFor("Color")?.setValue(panelNodeColorName(node));
                rowFor("Collapsed")?.setValue(!!node.flags?.collapsed);
                rowFor("Pinned")?.setValue(!!node.flags?.pinned);
                rowFor("Show in Live mode")?.setValue(graphcanvas.isNodeShownLive?.(node) ?? true);
                rowFor("pos")?.setValue([...node.pos]);
                rowFor("size")?.setValue([...node.size]);
                for (const w of node.widgets ?? []) panel._rows.find((r) => r.dataset.widget && r.dataset.property === w?.name)?.setValue(node.getSlotWidgetValue(w));
                for (const row of panel._rows) {
                    if (row.dataset.autoInput === undefined) continue;
                    const widget = node.getAutoInputWidget(node.inputs[Number(row.dataset.autoInput)]);
                    if (widget) row.setValue(node.getSlotWidgetValue(widget));
                }
                for (const name of Object.keys(node.properties ?? {})) rowFor(name)?.setValue(propertyValue(name));
            }, 30);
        };
        panel.addDisposer(events.on("node-property-changed", (e) => { if (e.detail?.node === node) rowFor(e.detail.name)?.setValue(e.detail.value); }));
        panel.addDisposer(events.on("widget-changed", (e) => { if (e.detail?.node === node) panel._rows.find((r) => r.dataset.widget && r.dataset.property === e.detail.widget?.name)?.setValue(e.detail.value); }));
        panel.addDisposer(events.on("node-removed", (e) => {
            if (e.detail?.node !== node) return;
            panel.close();
            if (panelSetting("LiteGraph.Panel.NodeRemoved", "keep") !== "close") PanelBuilder.showNoNode(graphcanvas);
        }));
        panel.addDisposer(events.on("graph-changed", soon));
        panel.addDisposer(events.on("changed", soon));
        panel.addDisposer(events.on("execution-step", () => {
            if (node.inputs?.some((slot) => slot.link != null && (slot.widget || node._inputWidgetProperty(slot) || node.getAutoInputWidget?.(slot)))) soon();
        }));
        panel.addDisposer(() => clearTimeout(timer));
        const root = graph.rootGraph ?? graph;
        if (root !== graph && root.events?.on) panel.addDisposer(root.events.on("execution-state", () => { if (!panelIsEditing(panel)) soon(); }));
        else panel.addDisposer(events.on("execution-state", () => soon()));
    }

    PanelHost.place(panel, graphcanvas.canvas.parentNode);
    return panel;
};

/**
 * Builds the group panel: title (multi-line when LiteGraph.Group.MultilineTitle is on), colour,
 * font size and the group's properties (add, edit, remove). One undo step per edit.
 * @param {LGraphCanvas} graphcanvas
 * @param {LGraphGroup} group
 * @returns {HTMLElement} the panel
 */
PanelBuilder.showGroup = function(graphcanvas, group) {
    graphcanvas.closePanels();
    const ref_window = graphcanvas.getCanvasWindow();
    const firstLine = () => String(group.title ?? "").split("\n")[0];
    const panel = graphcanvas.createPanel(firstLine(), {
        closable: true,
        window: ref_window,
        id: "group",
        onClose() { graphcanvas.group_panel = null; },
    });
    graphcanvas.group_panel = panel;
    panel.id = "group-panel";
    panel.group = group;
    panel.classList.add("settings", "lg-group-panel");
    const readonly = !!graphcanvas.read_only;

    const edit = (label, fn) => {
        const g = group.graph;
        let changed;
        const run = () => {
            changed = fn();
            if (changed !== false) g?.onGraphChanged?.({ action: label, doSave: true });
        };
        if (g?.transact) g.transact(label, run); else run();
        group.setDirtyCanvas?.(true, true);
        graphcanvas.setDirty?.(true, true);
        return changed;
    };
    const valueInfo = (value) => {
        if (typeof value === "boolean") return { type: "boolean" };
        if (typeof value === "number") return { type: "number" };
        if (typeof value === "string") return { type: value.includes("\n") ? "text" : "string" };
        return { type: "json" };
    };
    const colorNames = Object.entries(graphcanvas.constructor.node_colors ?? {})
        .filter(([, c]) => c?.groupcolor).map(([name]) => name);
    const colorName = () => colorNames.find((name) => graphcanvas.constructor.node_colors[name].groupcolor === group.color) ?? group.color ?? "";

    const render = () => {
        panel.clear();
        panel.title_element.textContent = firstLine();
        panel.addSection("General", { id: "general" });
        const multiline = graphcanvas.isMultilineTitle?.(group) ?? true;
        panel.addRow({
            name: "Title", value: group.title ?? "", readonly,
            info: { type: multiline ? "text" : "string", tooltip: multiline ? "The group's title. Each line is drawn on its own line (Ctrl+Enter applies)." : "The group's title" },
            commit: (v) => { edit("groupEdit", () => { if (group.title === v) return false; group.title = v; }); panel.title_element.textContent = firstLine(); },
        });
        panel.addRow({
            name: "Color", value: group.color ?? "", readonly,
            info: { type: "color", tooltip: "The group's colour. Palette names: " + colorNames.join(", ") },
            commit: (v) => edit("groupEdit", () => {
                const named = graphcanvas.constructor.node_colors?.[v]?.groupcolor;
                const color = named ?? v;
                if (group.color === color) return false;
                group.color = color;
            }),
        });
        panel.addRow({
            name: "Font size", value: group.font_size, readonly,
            info: { type: "number", min: 4, max: 256, step: 1, precision: 0, tooltip: "Title size in graph units (see the group title settings for the on-screen limits)" },
            commit: (v) => edit("groupEdit", () => { const n = Number(v); if (!(n > 0) || group.font_size === n) return false; group.font_size = n; }),
        });

        panel.addSection("Properties", { id: "properties" });
        const names = Object.keys(group.properties ?? {});
        if (!names.length) panel.addNote("No properties. Add one below.", "lg-note");
        for (const name of names) {
            const row = panel.addRow({
                name, value: group.properties[name], readonly, info: valueInfo(group.properties[name]),
                commit: (v) => edit("groupProperty", () => group.setProperty(name, v)),
            });
            if (!readonly && row) {
                const remove = panelEl(panel._doc, "button", "lg-icon-btn", "✕");
                remove.type = "button";
                remove.title = `Remove the property "${name}"`;
                remove.addEventListener("click", () => { edit("groupProperty", () => group.removeProperty(name)); render(); });
                (row.querySelector(".lg-row-tail") ?? row).append(remove);
            }
        }
        if (!readonly) {
            const add = panelEl(panel._doc, "button", "lg-btn", "Add property…");
            add.type = "button";
            add.addEventListener("click", (e) => {
                graphcanvas.prompt("Property name", "", (name) => {
                    name = String(name ?? "").trim();
                    if (!name || name in (group.properties ?? {})) return;
                    edit("groupProperty", () => group.setProperty(name, ""));
                    render();
                }, e);
            });
            panel._target.appendChild(add);
        }
        panel.addSection("Contents", { id: "contents", collapsed: true });
        group.recomputeInsideNodes?.();
        panel.addRow({ name: "Nodes", value: group._nodes?.length ?? 0, readonly: true, info: { type: "number" } });
        panel.addRow({ name: "Groups", value: group._groups?.length ?? 0, readonly: true, info: { type: "number" } });
    };
    render();
    const events = group.graph?.events;
    if (events?.on) {
        panel.addDisposer(events.on("group-removed", (e) => { if (e.detail?.group === group) panel.close(); }));
    }
    PanelHost.place(panel, graphcanvas.canvas.parentNode);
    return panel;
};

/** The node colour editor: swatches of LGraphCanvas.node_colors, plus none. */
function panelNodeColorEditor() {
    return {
        create(ctx) {
            const element = panelEl(ctx.doc, "span", "lg-swatches lg-node-colors");
            const buttons = new Map();
            const add = (name, color) => {
                const b = panelEl(ctx.doc, "button", "lg-swatch");
                b.type = "button";
                b.title = name ? panelHumanize(name) : "No colour";
                b.disabled = !!ctx.readonly;
                if (color) {
                    b.style.background = color.bgcolor;
                    b.style.borderTopColor = color.color;
                } else {
                    b.classList.add("lg-swatch-none");
                }
                b.addEventListener("click", () => ctx.commit(name));
                buttons.set(name, b);
                element.append(b);
            };
            add("", null);
            for (const [name, color] of Object.entries(LGraphCanvas.node_colors)) add(name, color);
            const set = (value) => { for (const [name, b] of buttons) b.classList.toggle("active", name === value); };
            set(ctx.value);
            return { element, set, focus: () => buttons.values().next().value?.focus() };
        },
    };
}

/** The connected input that drives a property of a node, if any: its field is read-only then. */
PanelBuilder.linkedPropertyInput = function(node, name) {
    return node.inputs?.find((input) => input.link != null &&
        (input.property === name || node.constructor.inputProperties?.[name] === input.name ||
            node.getWidgetFromSlot(input)?.options?.property === name ||
            (LiteGraph.properties_allow_input_binding && input.param_bind && input.name === name)));
};

/**
 * How a panel changes a graph: one undo step per edit, and one for a whole drag (scrub, slider,
 * colour picker), which its first preview opens and its commit closes. beforeChange and afterChange
 * still fire for hosts that listen to them. An edit that returns false changed nothing.
 * @param {LGraphCanvas} graphcanvas
 * @param {() => LGraph|null} getGraph the graph edited now
 * @param {object} [subject] what beforeChange is told
 * @returns {{edit: Function, preview: Function, commit: Function, dispose: Function}} each of the
 *   first three takes (label, fn); dispose ends a drag that was left open
 */
PanelBuilder.editSession = function(graphcanvas, getGraph, subject) {
    let open = null;
    const redraw = () => graphcanvas.setDirty?.(true, true);
    const change = (graph, label, fn) => {
        let changed;
        try { changed = fn(); } finally {
            if (changed !== false) graph.onGraphChanged({ action: label, doSave: true });
        }
    };
    const edit = (label, fn) => {
        const graph = getGraph();
        if (!graph) { fn(); return; }
        const run = () => {
            graph.beforeChange(subject);
            try { change(graph, label, fn); } finally { graph.afterChange(); }
        };
        if (graph.transact) graph.transact(label, run); else run();
        graphcanvas.dirty_canvas = true;
        redraw();
    };
    const end = () => {
        const graph = open;
        open = null;
        graph?.afterChange();
        graph?.commitTransaction();
    };
    return {
        edit,
        preview(label, fn) {
            const graph = getGraph();
            if (!graph?.beginTransaction) { fn(); return; }
            if (!open) {
                if (LiteGraph.profiles?.active && !LiteGraph.profiles.permits("edit", graph, { canvas: graphcanvas })) return;
                graph.beginTransaction(label);
                graph.beforeChange(subject);
                open = graph;
            }
            if (fn() !== false) graph.onGraphChanged({ action: label, doSave: true });
            redraw();
        },
        commit(label, fn) {
            if (!open) { edit(label, fn); return; }
            try { change(open, label, fn); } finally { end(); }
            redraw();
        },
        dispose: end,
    };
};

// ---- contributions ----

function panelContributedTabs(panelName) {
    const tabs = new Map();
    for (const section of LiteGraph.panel_sections?.values() ?? []) {
        if (section.panel === panelName && section.tab && !["graph", "canvas", "settings"].includes(section.tab)) {
            tabs.set(section.tab, { id: section.tab, title: section.tabTitle ?? panelHumanize(section.tab) });
        }
    }
    return [...tabs.values()];
}

/**
 * Renders the sections registered with LiteGraph.registerPanelSection for a panel ("node",
 * "selection" or "options"; options sections go to their tab, "settings" by default).
 */
function panelRenderContributions(panel, panelName, context) {
    const sections = [...(LiteGraph.panel_sections?.values() ?? [])]
        .filter((s) => s.panel === panelName && (panelName !== "options" || (s.tab ?? "settings") === context.tab))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    for (const section of sections) {
        try {
            if (typeof section.when === "function" && !section.when(context.node ?? context.graph, context)) continue;
            const el = panel.addSection(section.title ?? panelHumanize(section.id), { id: "x-" + section.id, collapsed: section.collapsed });
            el.classList.add("lg-contributed");
            section.render(el, { ...context, panel, section: el });
        } catch (error) {
            LiteGraph.log_warn("panels", "section", section.id, error);
        }
    }
    panel.endSection();
}

/** A node's outline by name, as the Shape field shows it. */
PanelBuilder.shapeName = panelShapeName;

/** Renders the sections registered for a panel (LiteGraph.registerPanelSection), for panels an extension draws. */
PanelBuilder.renderSections = panelRenderContributions;

/** The editors defaultPanelEditors() does not include because they belong to the node panel. */
PanelBuilder.extraEditors = function() {
    return { nodecolor: panelNodeColorEditor() };
};
