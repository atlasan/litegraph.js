import { LiteGraph } from "../litegraph.js";
import { askToolName, toolButton, toolElement } from "./tool_panel.js";

/**
 * Presets: named sets of values for a node type (idea X-11). A preset holds the node's properties
 * and the values of widgets that no property stands for. Applying one is one undo step.
 *
 * - The user's presets are the setting `LiteGraph.Node.Presets`, so settings files and profiles carry
 *   them: `{type: {name: {properties?: {...}, widgets?: {...}}}}`.
 * - A node type brings its own with `static presets = {name: {properties: {...}}}`. A user's preset
 *   of the same name comes first.
 */

export const NODE_PRESETS_SETTING = "LiteGraph.Node.Presets";

/** never stored: a preset can end up in a settings file someone shares */
const PRESET_SECRET = /pass(word|phrase)|secret|token|credential|api_?key/i;

const isPresetObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const userPresets = () => {
    const stored = LiteGraph.settings.get(NODE_PRESETS_SETTING);
    return isPresetObject(stored) ? stored : {};
};
const presetWidgets = (node) => (node.widgets ?? []).filter((w) => w?.name && w.type !== "button" && !w.options?.property && !Object.hasOwn(node.properties ?? {}, w.name));
const asPresetData = (value) => {
    try {
        const text = JSON.stringify(value);
        return text === undefined ? undefined : JSON.parse(text);
    } catch {
        return undefined; // a live object is not a value to keep
    }
};

/**
 * The presets of a node type, the user's first.
 * @param {string} type
 * @returns {{name: string, own: boolean, preset: object}[]} `own`: the user's, so it can be removed
 */
export function listNodePresets(type) {
    const own = isPresetObject(userPresets()[type]) ? userPresets()[type] : {};
    const shipped = LiteGraph.registered_node_types[type]?.presets;
    const rows = Object.entries(own).map(([name, preset]) => ({ name, own: true, preset }));
    if (isPresetObject(shipped)) {
        for (const [name, preset] of Object.entries(shipped)) if (!Object.hasOwn(own, name)) rows.push({ name, own: false, preset });
    }
    return rows.filter((row) => isPresetObject(row.preset));
}

/** The values of a node as a preset. Hidden, read-only and secret properties are left out. */
export function captureNodePreset(node) {
    const preset = {};
    const properties = {};
    for (const [name, value] of Object.entries(node.properties ?? {})) {
        const info = node.getPropertyInfo?.(name) ?? {};
        if (info.hidden || info.readonly || info.type === "password" || PRESET_SECRET.test(name)) continue;
        const data = asPresetData(value);
        if (data !== undefined) properties[name] = data;
    }
    const widgets = {};
    for (const widget of presetWidgets(node)) {
        const data = PRESET_SECRET.test(widget.name) ? undefined : asPresetData(widget.value);
        if (data !== undefined) widgets[widget.name] = data;
    }
    if (Object.keys(properties).length) preset.properties = properties;
    if (Object.keys(widgets).length) preset.widgets = widgets;
    return preset;
}

function writeNodePresets(type, change) {
    const all = { ...userPresets() };
    const own = { ...(isPresetObject(all[type]) ? all[type] : {}) };
    change(own);
    if (Object.keys(own).length) all[type] = own;
    else delete all[type];
    LiteGraph.settings.set(NODE_PRESETS_SETTING, all);
}

/** Saves a node's values as the user's preset `name` of its type, replacing one of that name. */
export function saveNodePreset(node, name) {
    const preset = captureNodePreset(node);
    writeNodePresets(node.type, (own) => { own[name] = preset; });
    return preset;
}

/** Removes the user's preset. @returns {boolean} false when there is none */
export function removeNodePreset(type, name) {
    if (!Object.hasOwn(userPresets()[type] ?? {}, name)) return false;
    writeNodePresets(type, (own) => { delete own[name]; });
    return true;
}

/**
 * Applies a preset to nodes of its type, as one undo step. Values the node does not have are skipped.
 * @param {object[]} nodes of one type, in one graph
 * @param {string|object} preset a name, or `{properties?, widgets?}`
 * @param {object} [canvas] writes widget values as an edit on it would
 * @returns {boolean} false when there is no such preset
 */
export function applyNodePreset(nodes, preset, canvas = null) {
    const [first] = nodes;
    const values = typeof preset === "string" ? listNodePresets(first?.type).find((row) => row.name === preset)?.preset : preset;
    if (!first || !isPresetObject(values)) return false;
    const apply = () => {
        for (const node of nodes) {
            for (const [name, value] of Object.entries(values.properties ?? {})) {
                if (Object.hasOwn(node.properties ?? {}, name)) node.setProperty(name, asPresetData(value));
            }
            for (const widget of presetWidgets(node)) {
                if (!Object.hasOwn(values.widgets ?? {}, widget.name)) continue;
                const value = asPresetData(values.widgets[widget.name]);
                if (canvas) canvas.applyWidgetValue(node, widget, value);
                else widget.value = value;
            }
        }
        first.graph?.onGraphChanged({ action: "nodePreset", doSave: true });
    };
    if (first.graph) first.graph.transact("nodePreset", apply);
    else apply();
    canvas?.setDirty(true, true);
    return true;
}

const hasPresetValues = (node) => Object.keys(node?.properties ?? {}).length > 0 || presetWidgets(node ?? {}).length > 0;

/** the clicked node, with the other selected nodes of its type when it is selected too */
function presetTargets(ctx) {
    const node = ctx.node ?? (ctx.selectedNodes?.length ? ctx.selectedNodes[0] : null);
    if (!node) return [];
    const selected = ctx.selectedNodes ?? [];
    return selected.includes(node) ? [node, ...selected.filter((other) => other !== node && other.type === node.type)] : [node];
}

function askNodePreset(canvas, node, event, done) {
    askToolName(canvas, "Preset name", "", event, (name) => {
        saveNodePreset(node, name);
        canvas.showExecutionNotice(`Preset “${name}” saved for ${node.type}`, 2500);
        done?.();
    });
}

function nodePresetMenu(ctx) {
    const nodes = presetTargets(ctx);
    const [node] = nodes;
    if (!node || ctx.canvas?.read_only || !hasPresetValues(node)) return [];
    const rows = listNodePresets(node.type);
    const own = rows.filter((row) => row.own);
    const options = rows.map((row) => ({ content: row.name, title: row.own ? "Your preset" : "Comes with the node type", callback: () => applyNodePreset(nodes, row.name, ctx.canvas) }));
    if (rows.length) options.push(null);
    options.push({ content: "Save as preset…", callback: (_item, _opts, event) => askNodePreset(ctx.canvas, node, event) });
    if (own.length) {
        options.push({ content: "Remove", has_submenu: true, submenu: { options: own.map((row) => ({ content: row.name, callback: () => removeNodePreset(node.type, row.name) })) } });
    }
    return [{ id: "node.presets", content: nodes.length > 1 ? `Presets (${nodes.length} nodes)` : "Presets", has_submenu: true, submenu: { options } }];
}

export const nodePresetsExtension = {
    name: "litegraph.node_presets",
    label: "Node Presets",
    description: "Presets: save a node's values under a name and apply them to other nodes of its type, from the node menu or Details. They are kept in your settings. Off: the menu and the section are gone; saved presets stay.",
    toggleable: true,
    settings: [
        { id: NODE_PRESETS_SETTING, name: "Node presets", type: "json", default: () => ({}),
            tooltip: "Your presets by node type: {type: {name: {properties, widgets}}}. Save and remove them in the node menu; settings files and profiles carry them. Values that look like passwords or keys are never saved." },
    ],
    commands: [
        {
            id: "litegraph.nodes.savePreset",
            label: "Save node values as preset…",
            category: "nodes",
            when: (ctx) => !!ctx.canvas && presetTargets(ctx).length === 1 && hasPresetValues(presetTargets(ctx)[0]),
            /** ctx.name saves without asking */
            run(ctx) {
                const [node] = presetTargets(ctx);
                if (ctx.name) return saveNodePreset(node, ctx.name);
                askNodePreset(ctx.canvas, node, ctx.event);
                return true;
            },
        },
        {
            id: "litegraph.nodes.applyPreset",
            label: "Apply node preset",
            category: "nodes",
            when: (ctx) => !!ctx.name && presetTargets(ctx).length > 0 && !ctx.canvas?.read_only,
            /** ctx.name: the preset */
            run: (ctx) => applyNodePreset(presetTargets(ctx), ctx.name, ctx.canvas),
        },
    ],
    setup(ctx) {
        ctx.menus.register("node", nodePresetMenu);
        ctx.panels.registerSection({
            id: "node-presets", panel: "node", title: "Presets", collapsed: true, order: -10,
            when: hasPresetValues,
            render(section, { node, canvas, panel }) {
                const redraw = () => { if (canvas.node_panel === panel) panel.refresh(); };
                const rows = listNodePresets(node.type);
                if (!rows.length) panel.addNote("No presets for this node type yet.", "lg-note lg-muted");
                for (const row of rows) {
                    const line = toolElement(panel, "div", "lg-tool-line");
                    line.append(toolElement(panel, "span", "lg-tool-name", row.name));
                    if (!row.own) line.append(toolElement(panel, "span", "lg-chip", "built in"));
                    if (!canvas.read_only) line.append(toolButton(panel, "Apply", "Give this node the preset's values (one undo step)", () => { applyNodePreset([node], row.name, canvas); redraw(); }));
                    if (row.own) line.append(toolButton(panel, "✕", `Remove the preset “${row.name}”`, () => { removeNodePreset(node.type, row.name); redraw(); }, "lg-icon-btn"));
                    section.body.append(line);
                }
                const actions = toolElement(panel, "div", "lg-tool-line");
                actions.append(toolButton(panel, "Save as preset…", "Keep this node's values under a name", (event) => askNodePreset(canvas, node, event, redraw)));
                section.body.append(actions);
            },
        });
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_nodePresets(graphcanvas) {
    if (!LiteGraph.extensions?.has(nodePresetsExtension.name)) LiteGraph.registerExtension(nodePresetsExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}

registerExtension_nodePresets();
