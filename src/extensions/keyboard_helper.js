import { LiteGraph } from "../litegraph.js";

/**
 * Keyboard navigation and editing for the selection, as commands with default key bindings:
 *
 * | keys                  | command                                   |
 * |-----------------------|-------------------------------------------|
 * | arrows                | move the selected nodes one grid step     |
 * | shift+arrowright      | search a node to connect after the first selected one |
 * | ctrl+arrowright       | connection menu from its first output     |
 * | ctrl(+shift)+arrowup/down | select (add) the previous/next sibling sharing its first input |
 * | tab / shift+tab       | select the next/previous connected node   |
 * | f                     | center on the selection (or recenter)     |
 * | ctrl+g                | group the selection; nothing selected: an empty group at the pointer |
 * | hold a key + click    | place a node of the type mapped to that key (`LiteGraph.Canvas.QuickNodes`), if the graph accepts it |
 *
 * Moves are undoable: holding an arrow key is one undo step per key press.
 */

const QUICK = "LiteGraph.Canvas.QuickNodes";
const EMPTY_GROUP = "LiteGraph.Canvas.GroupWithoutSelection";

/** settings of the extension (Options → Settings and settings files) */
const KEYBOARD_HELPER_SETTINGS = [
    { id: EMPTY_GROUP, name: "Group key with nothing selected adds an empty group", type: "boolean", default: true,
        tooltip: "Ctrl+G (Group selected) with nothing selected adds an empty group at the pointer. With a selection it always wraps the selection. Off: Ctrl+G does nothing without a selection." },
    { id: QUICK + ".Enabled", name: "Hold a key and click to place a node", type: "boolean", default: true,
        tooltip: "Hold a key from Quick node keys and click empty canvas or a group's body: a node of the mapped type is placed there and selected, as one undo step. Off: such clicks act as usual." },
    { id: QUICK, name: "Quick node keys (key → node type)", type: "json", editor: "map",
        editorOptions: {
            keyLabel: "Key", valueLabel: "Node type", keyPlaceholder: "key, e.g. 1 or w", valuePlaceholder: "node type, e.g. basic/const",
            choices: "nodeTypes", warnUnknown: true, keyCase: "lower",
            addLabel: "Add key", addTooltip: "Adds a row: a key and the node type it places",
            keyTooltip: "A single character or a key name, compared in lower case. Avoid keys that already run a command, such as f, a or d",
            valueTooltip: "The node type this key places. Pick from the registered types; an unknown type is kept but skipped until it is registered",
        },
        default: () => ({ 1: "basic/const", 2: "basic/string", 3: "basic/boolean", 4: "basic/watch", 5: "basic/console" }),
        tooltip: "Which node each key places, as {\"key\": \"node/type\"}, for example {\"1\": \"basic/const\", \"w\": \"basic/watch\"}. Keys are single characters or key names (lower case); avoid keys that already run a command, such as f, a or d. A key places a node only where the graph accepts its type (the node filter, as in the canvas menu). For graphs with a node filter, add a map under the filter's name, for example {\"shader\": {\"1\": \"shader/const\"}}; it comes before the plain keys. Unknown types are skipped." },
];

/** the node filter a canvas applies: its own, else its graph's; null for ordinary graphs */
const canvasFilter = (canvas) => canvas?.filter || canvas?.graph?.filter || null;

/**
 * The key → node type map for a canvas (setting `LiteGraph.Canvas.QuickNodes`): string entries
 * apply to every graph, an object entry named after a node filter applies to graphs with that
 * filter and comes first. Only types the graph accepts are kept (the canvas menu's rule:
 * `LiteGraph.palette.acceptsInGraph`).
 */
export function quickNodeKeys(canvas = null) {
    const setting = LiteGraph.settings?.get(QUICK);
    if (!setting || typeof setting !== "object" || Array.isArray(setting)) return {};
    const filter = canvasFilter(canvas);
    const profiles = canvas && LiteGraph.profiles?.active ? LiteGraph.profiles : null;
    const scoped = filter && setting[filter] && typeof setting[filter] === "object" && !Array.isArray(setting[filter]) ? setting[filter] : {};
    const accepts = (type) => {
        if (typeof type !== "string") return false;
        if (profiles && !profiles.canPerform("create", { canvas, type }).allowed) return false;
        if (LiteGraph.palette?.acceptsInGraph) return LiteGraph.palette.acceptsInGraph(type, { filter });
        const ctor = LiteGraph.registered_node_types?.[type];
        return !!ctor && (ctor.filter ?? null) === filter;
    };
    const map = {};
    for (const [key, type] of [...Object.entries(setting), ...Object.entries(scoped)]) {
        if (accepts(type)) map[key.toLowerCase()] = type;
        else delete map[key.toLowerCase()];
    }
    return map;
}

/** a node of the type mapped to a held key, placed at a graph position; null when none */
function placeQuickNode(canvas, key, pos) {
    const type = quickNodeKeys(canvas)[String(key).toLowerCase()];
    if (typeof type !== "string" || !canvas.graph) return null;
    const node = LiteGraph.LGraphCanvas._insertNode(canvas, "quickNode", () => {
        const added = LiteGraph.createNode(type);
        if (!added) return null;
        added.pos = [pos[0], pos[1] + LiteGraph.NODE_TITLE_HEIGHT]; // the title bar starts at the click
        if (canvas.graph.config?.align_to_grid || canvas.align_to_grid) added.alignToGrid?.();
        return canvas.graph.add(added);
    });
    if (node) canvas.selectNodes([node]);
    canvas.setDirty(true, true);
    return node;
}

/** an empty group at a graph position (Ctrl+G with nothing selected) */
function addGroupAt(canvas, pos, title = "Group") {
    if (!canvas.graph) return null;
    const group = new LiteGraph.LGraphGroup(title);
    group.pos = [pos[0], pos[1]];
    group.size = [300, 200];
    canvas.graph.transact("addGroup", () => canvas.graph.add(group));
    canvas.selectItem?.(group);
    canvas.setDirty(true, true);
    return group;
}

const hasSelection = (ctx) => !!ctx.canvas?.graph && ctx.selectedNodes?.length > 0;
const hasAnySelection = (ctx) => !!ctx.canvas?.graph && (ctx.selectedItems ?? ctx.selectedNodes)?.length > 0;
const first = (ctx) => ctx.selectedNodes[0];

/** moves the whole selection (nodes, groups, reroutes) one grid step; nodes snap to the grid first */
function moveSelection(ctx, dx, dy) {
    const grid = LiteGraph.CANVAS_GRID_SIZE;
    const nodes = ctx.selectedNodes.filter(node => !LiteGraph.isPositionLocked(node));
    for (const node of nodes) node.alignToGrid();
    if (typeof ctx.canvas.moveSelected === "function") {
        ctx.canvas.moveSelected(dx * grid, dy * grid);
        return;
    }
    if (!nodes.length) return;
    for (const node of nodes) {
        node.pos[0] += dx * grid;
        node.pos[1] += dy * grid;
        node.processCallbackHandlers("onMoved", { def_cb: node.onMoved });
    }
    ctx.graph.onGraphChanged({ action: "keyboardMove" });
    ctx.canvas.setDirty(true, true);
}

/** place the key event next to a node, for the search box / connection menu (they read its coordinates) */
function eventBeside(ctx, node) {
    const editorPos = ctx.canvas.convertOffsetToEditorArea(node.pos);
    // a native KeyboardEvent has no coordinates of its own: set them on the event itself
    return Object.assign(ctx.event ?? {}, {
        clientX: editorPos[0] + node.size[0] + 33,
        clientY: editorPos[1],
        canvasX: node.pos[0] + node.size[0] + 33,
        canvasY: node.pos[1],
    });
}

/** sibling sharing the first input's source node, in output order; step -1 = previous */
function siblingOf(node, step) {
    const parent = node.inputs?.length ? node.getInputNode(0) : null;
    if (!parent) return null;
    const siblings = [];
    for (let slot = 0; slot < (parent.outputs?.length ?? 0); slot++) {
        for (const other of parent.getOutputNodes(slot) ?? []) siblings.push(other);
    }
    const index = siblings.findIndex((other) => other.id === node.id);
    return index === -1 ? null : siblings[index + step] ?? null;
}

function selectSibling(ctx, step) {
    const sibling = siblingOf(first(ctx), step);
    if (!sibling) return;
    if (ctx.event?.shiftKey) ctx.canvas.selectNode(sibling, true);
    else ctx.canvas.selectNodes([sibling]);
}

const move = (id, label, dx, dy, combo) => ({
    command: { id, label, category: "selection", when: (ctx) => hasAnySelection(ctx) && !ctx.canvas.read_only &&
        (ctx.selectedItems ?? ctx.selectedNodes).some(item => !LiteGraph.isPositionLocked(item)), mutatesGraph: true, run: (ctx) => moveSelection(ctx, dx, dy) },
    binding: { combo, commandId: id, allowRepeat: true },
});

const moves = [
    move("litegraph.selection.moveLeft", "Move selection left", -1, 0, "arrowleft"),
    move("litegraph.selection.moveRight", "Move selection right", 1, 0, "arrowright"),
    move("litegraph.selection.moveUp", "Move selection up", 0, -1, "arrowup"),
    move("litegraph.selection.moveDown", "Move selection down", 0, 1, "arrowdown"),
];

export const keyboardHelperExtension = {
    name: "litegraph.keyboard_helper",
    commands: [
        ...moves.map((entry) => entry.command),
        {
            id: "litegraph.selection.searchAfter",
            label: "Add a node after the selection (search)",
            category: "selection",
            when: (ctx) => hasSelection(ctx) && !!first(ctx).outputs?.[0],
            run(ctx) {
                const node = first(ctx);
                ctx.canvas.showSearchBox(eventBeside(ctx, node), { node_from: node, slot_from: node.outputs[0], type_filter_in: node.outputs[0].type });
            },
        },
        {
            id: "litegraph.selection.connectionMenuAfter",
            label: "Connection menu from the selection",
            category: "selection",
            when: (ctx) => hasSelection(ctx) && !!first(ctx).outputs?.[0],
            run(ctx) {
                const node = first(ctx);
                ctx.canvas.showConnectionMenu({ nodeFrom: node, slotFrom: node.outputs[0], e: eventBeside(ctx, node), isCustomEvent: true });
            },
        },
        { id: "litegraph.selection.previousSibling", label: "Select previous sibling", category: "selection", when: hasSelection, run: (ctx) => selectSibling(ctx, -1) },
        { id: "litegraph.selection.nextSibling", label: "Select next sibling", category: "selection", when: hasSelection, run: (ctx) => selectSibling(ctx, 1) },
        {
            id: "litegraph.selection.nextConnected",
            label: "Select the next connected node",
            category: "selection",
            when: hasSelection,
            run(ctx) {
                const next = first(ctx).outputs?.[0]?.links?.length ? first(ctx).getOutputNodes(0)?.[0] : null;
                if (next) ctx.canvas.selectNodes([next]);
            },
        },
        {
            id: "litegraph.selection.previousConnected",
            label: "Select the previous connected node",
            category: "selection",
            when: hasSelection,
            run(ctx) {
                const previous = first(ctx).inputs?.[0]?.link != null ? first(ctx).getInputNode(0) : null;
                if (previous) ctx.canvas.selectNodes([previous]);
            },
        },
        {
            id: "litegraph.selection.group",
            label: "Group selected",
            category: "selection",
            when: (ctx) => !!ctx.canvas?.graph && !ctx.canvas.read_only &&
                (hasAnySelection(ctx) ? typeof ctx.canvas.groupSelected === "function" : LiteGraph.settings?.get(EMPTY_GROUP) !== false),
            mutatesGraph: true,
            run: (ctx) => hasAnySelection(ctx) ? ctx.canvas.groupSelected() : addGroupAt(ctx.canvas, ctx.canvas.graph_mouse),
        },
        {
            id: "litegraph.view.focus",
            label: "Center on selection",
            category: "view",
            when: (ctx) => !!ctx.canvas?.graph,
            run(ctx) {
                if (ctx.selectedNodes?.length) ctx.canvas.centerOnNode(first(ctx));
                else ctx.canvas.recenter();
            },
        },
    ],
    keybindings: [
        ...moves.map((entry) => entry.binding),
        { combo: "shift+arrowright", commandId: "litegraph.selection.searchAfter" },
        { combo: "ctrl+arrowright", commandId: "litegraph.selection.connectionMenuAfter" },
        { combo: "ctrl+arrowup", commandId: "litegraph.selection.previousSibling" },
        { combo: "ctrl+shift+arrowup", commandId: "litegraph.selection.previousSibling" },
        { combo: "ctrl+arrowdown", commandId: "litegraph.selection.nextSibling" },
        { combo: "ctrl+shift+arrowdown", commandId: "litegraph.selection.nextSibling" },
        { combo: "tab", commandId: "litegraph.selection.nextConnected", allowRepeat: true },
        { combo: "shift+tab", commandId: "litegraph.selection.previousConnected", allowRepeat: true },
        { combo: "f", commandId: "litegraph.view.focus" },
        { combo: "a", commandId: "litegraph.canvas.menu" },
        { combo: "d", commandId: "litegraph.canvas.details" },
        { combo: "shift+f", commandId: "litegraph.view.fitAll" },
        { combo: "=", commandId: "litegraph.view.zoomIn", allowRepeat: true },
        { combo: "-", commandId: "litegraph.view.zoomOut", allowRepeat: true },
        { combo: "?", commandId: "litegraph.canvas.shortcuts" },
        ...["Left", "Right", "Up", "Down"].map((direction) => ({
            combo: `arrow${direction.toLowerCase()}`, commandId: `litegraph.view.pan${direction}`, allowRepeat: true,
        })),
        { combo: "ctrl+g", commandId: "litegraph.selection.group" },
    ],
    settings: KEYBOARD_HELPER_SETTINGS,
    setup(ctx) {
        ctx.onCanvas((canvas, scope) => {
            // keys held down on this canvas, for hold-a-key-and-click
            const held = new Set();
            const keyName = (e) => String(e.key ?? "").toLowerCase();
            const down = (e) => {
                if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
                held.add(keyName(e));
            };
            const up = (e) => held.delete(keyName(e));
            const clear = () => held.clear();
            const win = canvas.getCanvasWindow?.() ?? globalThis.window;
            const doc = canvas.canvas?.ownerDocument;
            canvas.canvas?.addEventListener("keydown", down, true);
            doc?.addEventListener("keyup", up, true);
            win?.addEventListener?.("blur", clear);
            scope.addDisposer(() => {
                canvas.canvas?.removeEventListener("keydown", down, true);
                doc?.removeEventListener("keyup", up, true);
                win?.removeEventListener?.("blur", clear);
            });
            scope.addDisposer(canvas.addPressHandler("canvas", ({ pos }, e) => {
                if (e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || canvas.live_mode) return false;
                if (LiteGraph.settings?.get(QUICK + ".Enabled") === false || !held.size) return false;
                const map = quickNodeKeys(canvas);
                const key = [...held].reverse().find((k) => typeof map[k] === "string");
                if (!key) return false;
                canvas.pointer.onClick = () => placeQuickNode(canvas, key, pos);
                return true;
            }));
        });
    },
};

/** Registers the extension once (kept for code that called it per canvas). */
export function registerExtension_keyhelper(graphcanvas) {
    if (!LiteGraph.extensions?.has(keyboardHelperExtension.name)) LiteGraph.registerExtension(keyboardHelperExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}

registerExtension_keyhelper();
