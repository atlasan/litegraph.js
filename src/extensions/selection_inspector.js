import { LiteGraph } from "../litegraph.js";
import { PanelBuilder } from "../panels.js";
import { closeToolPanel, openToolPanel, toolButton, toolElement } from "./tool_panel.js";

/**
 * Details for several selected items at once (idea X-14): nodes, groups and reroutes. A field shows
 * what all items it applies to have in common; where they differ it shows the first one's value and
 * a "mixed" button that gives that value to all. One edit is one undo step.
 *
 * Packs and hosts add fields with registerSelectionField, or a whole section with
 * LiteGraph.registerPanelSection({panel: "selection", ...}) (ctx.items holds the items).
 */

const INSPECTOR_ID = "selection";
const INSPECTOR_FOLLOW = "LiteGraph.Panel.InspectSelection";

/** what an item is: "node", "group" or "reroute"; null for anything else (wires) */
export function selectionItemKind(item) {
    if (LiteGraph.LGraphCanvas.isNodeItem(item)) return "node";
    if (item instanceof LiteGraph.LGraphGroup) return "group";
    return Array.isArray(item?.pos) && typeof item.isPointInside === "function" && item.id !== undefined ? "reroute" : null;
}

/** strict, unlike LGraphCanvas.sameValue: 0, false and "" are different values here */
const inspectorSame = (a, b) => Object.is(a, b) || (!!a && !!b && typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));
const paletteOf = (canvas) => canvas.constructor.node_colors ?? {};
const pinnedNode = (item) => !!item.flags?.pinned;

function moveSelectionItem(item, axis, value) {
    if (LiteGraph.isPositionLocked(item)) return false;
    if (selectionItemKind(item) !== "group") item.pos[axis] = value;
    else {
        // a group takes its contents along, as when it is dragged
        item.recomputeInsideNodes?.();
        const delta = value - item.pos[axis];
        item.move(axis ? 0 : delta, axis ? delta : 0);
    }
    return true;
}

/** the built-in fields, in the order shown */
const SELECTION_FIELDS = [
    {
        id: "mode", label: "Mode", kinds: ["node"],
        info: (nodes) => ({
            type: "enum", tooltip: "When the nodes run",
            values: LiteGraph.NODE_MODES.filter((_, mode) => nodes.every((node) => LiteGraph.getValidNodeModes(node).includes(mode))),
        }),
        get: (node) => LiteGraph.NODE_MODES[node.mode],
        set: (node, value) => node.changeMode(LiteGraph.NODE_MODES.indexOf(value)),
    },
    {
        id: "color", label: "Color", kinds: ["node", "group"],
        info: () => ({ editor: "nodecolor", tooltip: "A colour from the canvas palette, for nodes and groups" }),
        get(item, canvas) {
            const group = selectionItemKind(item) === "group";
            const own = group ? item.color : item.color ?? item.bgcolor;
            if (own === undefined) return "";
            return Object.keys(paletteOf(canvas)).find((name) => paletteOf(canvas)[name][group ? "groupcolor" : "color"] === own) ?? "custom";
        },
        set(item, value, canvas) {
            const color = paletteOf(canvas)[value];
            if (value && !color) return false;
            if (selectionItemKind(item) === "group") {
                if (color) item.color = color.groupcolor;
                else delete item.color;
            } else if (color) {
                item.color = color.color;
                item.bgcolor = color.bgcolor;
            } else {
                delete item.color;
                delete item.bgcolor;
            }
            return true;
        },
    },
    {
        id: "shape", label: "Shape", kinds: ["node"],
        info: () => ({ type: "enum", values: LiteGraph.VALID_SHAPES, tooltip: "The nodes' outline" }),
        get: (node) => PanelBuilder.shapeName(node),
        set: (node, value) => { node.shape = value; },
    },
    {
        id: "collapsed", label: "Collapsed", kinds: ["node"],
        info: () => ({ type: "boolean", tooltip: "Show only the title bar" }),
        get: (node) => !!node.flags?.collapsed,
        set: (node) => { node.collapse(true); },
    },
    {
        id: "pinned", label: "Pinned", kinds: ["node"],
        info: () => ({ type: "boolean", tooltip: "Pinned nodes cannot be moved or resized" }),
        get: pinnedNode,
        set: (node, value) => { node.pin(value); },
    },
    {
        id: "font_size", label: "Font size", kinds: ["group"],
        info: () => ({ type: "number", min: 4, max: 256, step: 1, precision: 0, tooltip: "Group title size in graph units" }),
        get: (group) => group.font_size,
        set: (group, value) => { group.font_size = value; },
    },
    ...["X", "Y"].map((label, axis) => ({
        id: label.toLowerCase(), label, kinds: ["node", "group", "reroute"], section: "Position and size",
        info: () => ({ type: "number", precision: 0, step: 1, tooltip: `${axis ? "Top" : "Left"} edge in graph units; one value lines the items up. Groups take their contents along; pinned nodes stay.` }),
        get: (item) => item.pos[axis],
        set: (item, value) => moveSelectionItem(item, axis, value),
    })),
    ...["Width", "Height"].map((label, axis) => ({
        id: label.toLowerCase(), label, kinds: ["node", "group"], section: "Position and size",
        info: () => ({ type: "number", min: 1, precision: 0, step: 1, tooltip: `${label} in graph units; a node keeps its own smallest size` }),
        get: (item) => item.size[axis],
        set(item, value) {
            if (LiteGraph.isPositionLocked(item) || item.resizable === false) return false;
            const size = [item.size[0], item.size[1]];
            size[axis] = value;
            if (item.setSize) item.setSize(size);
            else item.size = size;
            return true;
        },
    })),
];

/**
 * Adds a field to the panel for several selected items.
 * @param {{id: string, label: string, kinds: ("node"|"group"|"reroute")[], section?: string,
 *   when?: (item: object) => boolean, info: (items: object[]) => object,
 *   get: (item: object, canvas: object) => *, set: (item: object, value: *, canvas: object) => (void|false)}} field
 *   `info` is a panel row's info (type, min, max, values, editor, tooltip); `set` returns false when
 *   it changed nothing. It shows when every selected item of its kinds passes `when`.
 * @returns {() => void} removes the field
 */
export function registerSelectionField(field) {
    if (!field?.id || !Array.isArray(field.kinds) || typeof field.get !== "function" || typeof field.set !== "function") {
        throw new TypeError("registerSelectionField: needs id, kinds, get and set");
    }
    if (SELECTION_FIELDS.some((known) => known.id === field.id)) throw new Error(`registerSelectionField: ${field.id} is already a field`);
    SELECTION_FIELDS.push(field);
    return () => {
        const index = SELECTION_FIELDS.indexOf(field);
        if (index >= 0) SELECTION_FIELDS.splice(index, 1);
    };
}

/** the properties every selected node has (with no node: every group), of the same type and not hidden */
function sharedPropertyFields(items) {
    const ofKind = (kind) => items.filter((item) => selectionItemKind(item) === kind);
    const nodes = ofKind("node");
    const owners = nodes.length ? nodes : ofKind("group");
    if (!owners.length) return [];
    const infoOf = (item, name) => {
        const info = item.getPropertyInfo?.(name) ?? {};
        const value = item.properties[name];
        return { ...info, type: info.type ?? (value !== null && typeof value === "object" ? "json" : typeof value) };
    };
    const names = Object.keys(owners[0].properties ?? {}).filter((name) => owners.every((item) => Object.hasOwn(item.properties ?? {}, name)));
    return names.flatMap((name) => {
        const infos = owners.map((item) => infoOf(item, name));
        if (infos.some((info) => info.hidden || info.type !== infos[0].type)) return [];
        const linked = owners.some((item) => item.inputs && PanelBuilder.linkedPropertyInput(item, name));
        const readonly = linked || infos.some((info) => info.readonly);
        return [{
            id: name, label: infos[0].label ?? name, items: owners,
            info: () => ({ ...infos[0], default_value: undefined, readonly, ...(linked ? { editor: "readonly", tooltip: "At least one of the nodes gets this value from a link" } : {}) }),
            get: (item) => item.properties[name],
            set(item, value) {
                const before = item.properties[name];
                item.setProperty(name, value !== null && typeof value === "object" ? structuredClone(value) : value);
                return !Object.is(before, item.properties[name]);
            },
        }];
    });
}

/** the widgets every selected node has, by name and type, that no property stands for */
function sharedWidgetFields(items) {
    const nodes = items.filter((item) => selectionItemKind(item) === "node");
    if (!nodes.length) return [];
    const own = (node) => (node.widgets ?? []).filter((w) => w?.name && w.type !== "button" && node.isSlotWidgetVisible(w)
        && !Object.hasOwn(node.properties ?? {}, w.options?.property ?? w.name));
    const find = (node, like) => own(node).find((w) => w.name === like.name && w.type === like.type);
    return own(nodes[0]).filter((widget) => nodes.every((node) => find(node, widget))).map((widget) => {
        const linked = nodes.some((node) => node.isWidgetLinked?.(find(node, widget)));
        const options = { ...widget.options };
        delete options.property;
        return {
            id: widget.name, label: widget.label || widget.name, items: nodes,
            info: () => ({ ...options, widget: widget.type === "text" && !options.multiline ? "string" : widget.type, type: widget.type, map_stores: "key", readonly: linked || !!widget.disabled, ...(linked ? { editor: "readonly" } : {}) }),
            get: (node) => node.getSlotWidgetValue(find(node, widget)),
            set: (node, value, canvas) => { canvas.applyWidgetValue(node, find(node, widget), value); },
        };
    });
}

/** "3 nodes, 1 group" */
function selectionSummary(items) {
    const counts = { node: 0, group: 0, reroute: 0 };
    for (const item of items) counts[selectionItemKind(item)]++;
    return Object.entries(counts).filter(([, count]) => count).map(([kind, count]) => `${count} ${kind}${count > 1 ? "s" : ""}`).join(", ");
}

/** the selected items the panel shows: not wires, and nothing that has left the graph (undo) */
function inspectedItems(canvas) {
    return canvas.selectedItems.filter((item) => selectionItemKind(item) && (item.graph === undefined || item.graph === canvas.graph));
}

/** Opens the panel for the selected items. @returns {object|null} the panel */
export function showSelectionInspector(canvas, { toggle = false } = {}) {
    let updates = [];
    let session = null;
    const addField = (panel, field, items) => {
        const readonly = !!canvas.read_only;
        const info = field.info?.(items) ?? {};
        const values = () => items.map((item) => field.get(item, canvas));
        const write = (value) => {
            let changed = false;
            for (const item of items) {
                if (!inspectorSame(field.get(item, canvas), value) && field.set(item, value, canvas) !== false) changed = true;
            }
            const refusal = items.map((item) => item.mode_refusal).find(Boolean);
            if (refusal && field.id === "mode") canvas.showExecutionNotice(refusal);
            return changed;
        };
        const label = `Edit ${field.label ?? field.id}`;
        const first = values();
        const commit = (value) => { session.commit(label, () => write(value)); update(); };
        const row = panel.addRow({
            name: field.id, label: field.label, value: first[0], info: { ...info, readonly: readonly || info.readonly },
            commit, preview: (value) => session.preview(label, () => write(value)), target: items[0],
        });
        const chip = toolButton(panel, "mixed", "", () => commit(field.get(items[0], canvas)), "lg-btn lg-mixed-chip");
        chip.disabled = readonly || !!info.readonly;
        row.querySelector(".lg-row-tail").prepend(chip);
        const update = () => {
            const now = values();
            const different = now.filter((value, i) => now.findIndex((other) => inspectorSame(other, value)) === i);
            const mixed = different.length > 1;
            row.setValue(now[0]);
            row.classList.toggle("lg-mixed", mixed);
            chip.hidden = !mixed;
            if (mixed) {
                const shown = different.slice(0, 6).map((value) => (typeof value === "object" ? JSON.stringify(value) : String(value)));
                chip.title = `${different.length} different values: ${shown.join(", ")}${different.length > 6 ? ", …" : ""}\nClick to give all of them the value shown`;
            }
        };
        update();
        updates.push(update);
    };
    const addFields = (panel, title, fields) => {
        if (!fields.length) return;
        panel.addSection(title, { id: title.toLowerCase().replace(/\W+/g, "-") });
        for (const { field, items } of fields) addField(panel, field, items);
    };
    return openToolPanel(canvas, {
        id: INSPECTOR_ID, title: "Selection", toggle, toolbar: { placeholder: "Search the shared values", modified: false },
        setup(panel) {
            session = PanelBuilder.editSession(canvas, () => canvas.graph);
            panel.addDisposer(session.dispose);
            let graph = null, timer = null, offs = [];
            const soon = () => {
                timer ??= setTimeout(() => {
                    timer = null;
                    const items = inspectedItems(canvas);
                    // undo and load make new nodes: draw for those
                    if (items.length !== panel.items.length || items.some((item, i) => item !== panel.items[i])) panel.refreshSoon();
                    else for (const update of updates) update();
                }, 30);
            };
            const release = () => { for (const off of offs) off(); offs = []; };
            panel.followGraph = () => {
                if (graph === canvas.graph) return;
                graph = canvas.graph;
                release();
                if (graph) offs = ["changed", "graph-changed", "node-property-changed", "widget-changed"].map((type) => graph.events.on(type, soon));
            };
            panel.addDisposer(() => { release(); clearTimeout(timer); });
        },
        render(panel) {
            panel.followGraph();
            updates = [];
            const items = panel.items = inspectedItems(canvas);
            if (!items.length) {
                panel.addNote("Nothing is selected. Select nodes, groups or reroutes to edit what they have in common.", "lg-note");
                return;
            }
            const types = [...new Set(items.filter((item) => selectionItemKind(item) === "node").map((node) => node.type))];
            panel.addNote(selectionSummary(items), "lg-note lg-selection-summary").title = types.join(", ");
            const sections = new Map();
            for (const field of SELECTION_FIELDS) {
                const of = items.filter((item) => field.kinds.includes(selectionItemKind(item)));
                if (!of.length || (field.when && !of.every((item) => field.when(item)))) continue;
                const title = field.section ?? "General";
                if (!sections.has(title)) sections.set(title, []);
                sections.get(title).push({ field, items: of });
            }
            const position = sections.get("Position and size");
            sections.delete("Position and size");
            for (const [title, fields] of sections) addFields(panel, title, fields);
            addFields(panel, "Properties", sharedPropertyFields(items).map((field) => ({ field, items: field.items })));
            addFields(panel, "Widgets", sharedWidgetFields(items).map((field) => ({ field, items: field.items })));
            if (position) addFields(panel, "Position and size", position);
            PanelBuilder.renderSections(panel, "selection", { items, canvas, graph: canvas.graph });
            panel.addSection("Items", { id: "items", collapsed: true });
            for (const item of items) {
                const kind = selectionItemKind(item);
                const name = kind === "node" ? item.getEditableTitle() : kind === "group" ? item.title : `Reroute ${item.id}`;
                panel._target.append(toolElement(panel, "div", "lg-note", `${name || kind}${kind === "node" ? ` · ${item.type} #${item.id}` : kind === "group" ? " · group" : ""}`));
            }
            panel.endSection();
            panel.addButton("Center", () => canvas.frameItems(items.filter((item) => item.getBounding))).title = "Bring the selected items into view";
            if (!canvas.read_only) panel.addButton("Delete", () => canvas.deleteSelected()).classList.add("delete");
        },
    });
}

export const selectionInspectorExtension = {
    name: "litegraph.selection_inspector",
    label: "Selection Inspector",
    description: "Details for several selected nodes, groups and reroutes at once: what they share, where they differ, and one edit for all of them as one undo step (Alt+I, or Edit selection in the menus). Off: Details shows one node at a time.",
    toggleable: true,
    settings: [
        { id: INSPECTOR_FOLLOW, name: "Details shows several selected items together", default: true,
            tooltip: "While an open Details panel follows the selection (its ⌖ button), selecting two or more items shows what they have in common, and selecting one node shows that node again. Off: the panel for several items opens only from the menus or Alt+I." },
    ],
    commands: [
        {
            id: "litegraph.selection.edit",
            label: "Edit selection…",
            category: "selection",
            when: (ctx) => !!ctx.canvas?.graph && (ctx.selectedItems ?? []).filter(selectionItemKind).length > 1,
            run: (ctx) => !!showSelectionInspector(ctx.canvas, { toggle: ctx.source !== "menu" }),
        },
    ],
    keybindings: [{ combo: "alt+i", commandId: "litegraph.selection.edit" }],
    setup(ctx) {
        const offer = ({ canvas }) => ((canvas?.selectedItems ?? []).filter(selectionItemKind).length > 1 ? [{ command: "litegraph.selection.edit" }] : []);
        ctx.menus.register("node", offer);
        ctx.menus.register("canvas", offer);
        ctx.onCanvas((canvas, scope) => {
            let queued = false;
            const follow = () => {
                queued = false;
                const items = inspectedItems(canvas);
                const open = canvas.tool_panel?.panel_id === INSPECTOR_ID ? canvas.tool_panel : null;
                const following = ctx.settings.get(INSPECTOR_FOLLOW) && ctx.settings.get("LiteGraph.Panel.FollowSelection");
                if (open) {
                    if (following && items.length === 1 && selectionItemKind(items[0]) === "node") canvas.openNodePanel(items[0]);
                    else open.refreshSoon();
                } else if (following && items.length > 1 && canvas.node_panel) showSelectionInspector(canvas);
            };
            scope.onEvent("selection-changed", () => {
                if (queued || (!canvas.node_panel && !canvas.tool_panel)) return;
                queued = true;
                queueMicrotask(() => { if (canvas.canvas) follow(); });
            });
            return () => closeToolPanel(canvas, INSPECTOR_ID);
        });
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_selectionInspector(graphcanvas) {
    if (!LiteGraph.extensions?.has(selectionInspectorExtension.name)) LiteGraph.registerExtension(selectionInspectorExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}

registerExtension_selectionInspector();
