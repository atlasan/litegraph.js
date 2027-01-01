import { LiteGraph, ExecutionTrace, LinkConnector, PanelBuilder, PanelHost, SubgraphDefs } from "./litegraph.js";
/**
 * What the panels of the bundled extensions share. A canvas shows one tool panel at a time, in the
 * place of Details and Options. Opening a subgraph or another document keeps it open: it draws again
 * for what the canvas shows then.
 */

/**
 * Opens a tool panel, or closes it when it is the open one and `toggle` is set.
 * @param {object} canvas
 * @param {{id: string, title: string, toggle?: boolean, toolbar?: object, every?: number,
 *   version?: () => *, setup?: (panel: object) => void, render: (panel: object) => void}} def
 *   `render` fills the panel; panel.refresh() runs it again, never while a field is being edited.
 *   With `every` (ms) it also runs when `version()` gave another value since the last time.
 * @returns {object|null} the panel; null without a DOM or when it was closed
 */
function openToolPanel(canvas, def) {
    const host = canvas?.canvas?.parentNode;
    if (!host || typeof canvas.createPanel !== "function") return null;
    const same = canvas.tool_panel?.panel_id === def.id ? canvas.tool_panel : null;
    if (same) {
        if (def.toggle) same.close();
        else same.refresh();
        return def.toggle ? null : same;
    }
    canvas.closePanels();
    const panel = canvas.createPanel(def.title, {
        closable: true,
        id: def.id,
        window: canvas.getCanvasWindow?.(),
        onClose() {
            if (canvas.tool_panel === panel) canvas.tool_panel = null;
        },
    });
    canvas.tool_panel = panel;
    panel.id = `${def.id}-panel`;
    panel.classList.add("settings", "lg-tool-panel");
    if (def.toolbar) panel.addToolbar(def.toolbar);
    const doc = panel.ownerDocument;
    const editing = () => panel.contains(doc.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(doc.activeElement.tagName) && doc.activeElement !== panel.search_input;
    let drawn;
    panel.refresh = () => {
        const scroll = panel.content.scrollTop;
        panel.clear();
        panel.footer.replaceChildren();
        // what comes before the first section goes here, above it
        panel._target = toolElement(panel, "div", "lg-tool-head");
        panel.content.insertBefore(panel._target, panel.empty_element);
        def.render(panel);
        panel.applyFilter();
        panel.content.scrollTop = scroll;
        drawn = def.version?.();
    };
    let queued = false;
    /** refresh() once after this turn, and only when nobody is typing in the panel */
    panel.refreshSoon = () => {
        if (queued) return;
        queued = true;
        queueMicrotask(() => {
            queued = false;
            if (canvas.tool_panel === panel && !editing()) panel.refresh();
        });
    };
    def.setup?.(panel);
    panel.refresh();
    if (def.every) {
        // a redraw between press and release would swallow the click
        let pressed = false;
        const press = (event) => {
            pressed = event.type === "pointerdown";
        };
        for (const type of ["pointerdown", "pointerup", "pointercancel"]) doc.addEventListener(type, press, true);
        const timer = setInterval(() => {
            if (!pressed && def.version() !== drawn && !editing()) panel.refresh();
        }, def.every);
        panel.addDisposer(() => {
            clearInterval(timer);
            for (const type of ["pointerdown", "pointerup", "pointercancel"]) doc.removeEventListener(type, press, true);
        });
    }
    panel.addDisposer(canvas.events?.on("canvas-graph-changed", panel.refreshSoon));
    panel.addDisposer(canvas.events?.on("disposed", () => panel.close()));
    PanelHost.place(panel, host);
    return panel;
}

/** Closes a tool panel if it is the open one, e.g. when its extension is switched off. */
function closeToolPanel(canvas, id) {
    if (canvas?.tool_panel?.panel_id === id) canvas.tool_panel.close();
}

/** An element with a class and text. */
function toolElement(panel, tag, className, text) {
    const el = panel.ownerDocument.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

/** A button that runs `run`. */
function toolButton(panel, text, title, run, className = "lg-btn") {
    const button = toolElement(panel, "button", className, text);
    button.type = "button";
    if (title) button.title = title;
    button.addEventListener("click", run);
    return button;
}

/** A row that sets a combo setting and draws the panel again. */
function addToolSetting(panel, id, label) {
    const def = LiteGraph.settings.getDefinition(id);
    return panel.addRow({
        name: id,
        label,
        value: LiteGraph.settings.get(id),
        info: {
            type: "enum",
            tooltip: def.tooltip,
            values: Object.fromEntries(def.options.map(({
                text,
                value
            }) => [text, value]))
        },
        commit(value) {
            LiteGraph.settings.set(id, value);
            setTimeout(() => {
                if (panel.isConnected) panel.refresh();
            }, 0);
        },
    });
}

/** Adds a row of your own elements to the open section; `search` is the text the search field finds. */
function addToolRow(panel, className, search, ...children) {
    const row = toolElement(panel, "div", `property lg-row ${className}`);
    row.dataset.order = String(panel._row_counter++);
    row.dataset.search = String(search).toLowerCase();
    row.setValue = () => {};
    row.append(...children);
    panel._target.append(row);
    panel._rows.push(row);
    return row;
}

/**
 * Shows a node on the canvas wherever it is in the document: leaves or opens subgraphs as needed,
 * selects it and brings it into view.
 * @param {object} canvas
 * @param {object|string} target a node, or its path (LGraphNode.getPath)
 * @returns {boolean} false when the document no longer has it
 */
function goToNode(canvas, target) {
    const root = canvas?.graph?.rootGraph;
    if (!root) return false;
    const path = typeof target === "string" ? target : target?.getPath?.();
    const node = root.resolvePath(path);
    if (!node) return false;
    // the graphs from the root to the node's own
    const steps = String(path).split(":").filter(Boolean);
    const graphs = [root];
    for (let i = 1; i < steps.length; i++) graphs.push(root.resolvePath(steps.slice(0, i).join(":"))?.subgraph);
    if (graphs.some((graph) => !graph)) return false;
    const shown = [...(canvas._graph_stack ?? []), canvas.graph];
    let same = 0;
    while (same < graphs.length && shown[same] === graphs[same]) same++;
    if (same === 0) canvas.setGraph(root); // the canvas was set to an inner graph directly
    else canvas.closeSubgraphTo(same - 1);
    for (const graph of graphs.slice(Math.max(1, same))) canvas.openSubgraph(graph);
    canvas.selectNodes([node]);
    canvas.revealNodes([node]);
    return true;
}

/** The root graph of what a command or canvas shows. */
const documentOf = (ctx) => ctx?.graph?.rootGraph ?? ctx?.graph ?? ctx?.canvas?.graph?.rootGraph ?? null;

/** Copies text to the clipboard when the page may, and says so on the canvas. */
function copyToolText(canvas, text, what) {
    const clipboard = canvas?.getCanvasWindow?.()?.navigator?.clipboard;
    if (!clipboard?.writeText) return false;
    clipboard.writeText(text).then(
        () => canvas.showExecutionNotice(`${what} copied`, 2000),
        () => canvas.showExecutionNotice(`${what} not copied: the browser refused the clipboard`, 4000));
    return true;
}

/** Asks for a name on the canvas; blank input does nothing. */
function askToolName(canvas, title, value, event, use) {
    canvas.prompt(title, value, (text) => {
        const name = String(text ?? "").trim();
        if (name) use(name);
    }, event, {
        type: "string",
        multiline: false,
        singleWord: false
    });
}

/**
 * EXAMPLE EXTENSION TO AUTOCONNECT SELECTED NODES TO ANOTHER (SINGLE) NODE
 * press "a", then click on the target node: every selected node is auto-connected to it
 * (one undo step). Command `litegraph.autoconnect`, key "a". Free inputs only: an existing link
 * is never replaced unless `LiteGraph.AutoConnect.ReplaceLinks` is on.
 */
const armByCanvas = new WeakMap();

export const autoconnectExtension = {
    name: "litegraph.autoconnect",
    label: "Auto Connect",
    description: "Press A with nodes selected, then click a target node: each selected node is connected to it through compatible slots, as one undo step. Off: the A key and the command do nothing.",
    toggleable: true,
    settings: [{
            id: "LiteGraph.AutoConnect.ReplaceLinks",
            name: "Auto connect may replace existing links",
            type: "boolean",
            default: false,
            tooltip: "Off: only inputs that have no link are used, so existing links are never replaced; an output with no free compatible input stays unconnected. On: when no compatible input is free, an occupied one is used and its link replaced (the earlier behaviour)."
        },
        {
            id: "LiteGraph.AutoConnect.FreeOutputsFirst",
            name: "Auto connect: unconnected outputs first",
            type: "boolean",
            default: true,
            tooltip: "Outputs that have no links yet pick their inputs before outputs that are already connected elsewhere, so a node's free outputs are used first. Off: outputs in their order."
        },
        {
            id: "LiteGraph.AutoConnect.ConnectedOutputs",
            name: "Auto connect: also outputs that already have links",
            type: "boolean",
            default: true,
            tooltip: "An output that already feeds other nodes also connects to the target (outputs can have many links). Off: only outputs without links connect."
        },
    ],
    commands: [{
        id: "litegraph.autoconnect",
        label: "Auto-connect selection to the next clicked node",
        category: "edit",
        when: (ctx) => !!ctx.canvas?.graph && !ctx.canvas.read_only && !ctx.canvas.live_mode &&
            ctx.selectedNodes?.length > 0 && armByCanvas.has(ctx.canvas),
        run: (ctx) => armByCanvas.get(ctx.canvas)?.([...ctx.selectedNodes]),
    }],
    keybindings: [{
        combo: "a",
        commandId: "litegraph.autoconnect"
    }],
    setup(ctx) {
        ctx.onCanvas((canvas, scope) => {
            let cancelClick;
            let cancelOnConfigure;
            const cancel = () => {
                cancelClick?.();
                cancelOnConfigure?.();
                cancelClick = cancelOnConfigure = null;
            };
            const arm = (sources) => {
                cancel();
                const graph = canvas.graph;
                cancelClick = scope.on("onMouseDown", (_info, event) => {
                    cancel();
                    if (canvas.graph !== graph || canvas.read_only || canvas.live_mode) return;
                    const target = graph.getNodeOnPos(event.canvasX, event.canvasY, canvas.visible_nodes, 5);
                    if (!target) return;
                    graph.transact("autoconnect", () => {
                        for (const source of sources) {
                            if (graph.getNodeById(source.id) !== source) continue;
                            const setting = (id, fallback) => LiteGraph.settings?.get?.("LiteGraph.AutoConnect." + id) ?? fallback;
                            graph.autoConnectNodes(source, target, {
                                replace: setting("ReplaceLinks", false) === true,
                                freeOutputsFirst: setting("FreeOutputsFirst", true) !== false,
                                keep_alredy_connected: setting("ConnectedOutputs", true) !== false,
                            });
                        }
                    });
                });
                cancelOnConfigure = scope.addDisposer(graph.events.on("configured", cancel));
            };
            armByCanvas.set(canvas, arm);
            scope.onEvent("canvas-graph-changed", cancel);
            scope.on("onKeyDown", (_info, event) => {
                if (event.key === "Escape") cancel();
            });
            return () => {
                cancel();
                if (armByCanvas.get(canvas) === arm) armByCanvas.delete(canvas);
            };
        });
    },
};

/** Registers the extension once (kept for code that called it per canvas). */
export function registerExtension_autoconnect(graphcanvas) {
    if (!LiteGraph.extensions?.has(autoconnectExtension.name)) LiteGraph.registerExtension(autoconnectExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}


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
const KEYBOARD_HELPER_SETTINGS = [{
        id: EMPTY_GROUP,
        name: "Group key with nothing selected adds an empty group",
        type: "boolean",
        default: true,
        tooltip: "Ctrl+G (Group selected) with nothing selected adds an empty group at the pointer. With a selection it always wraps the selection. Off: Ctrl+G does nothing without a selection."
    },
    {
        id: QUICK + ".Enabled",
        name: "Hold a key and click to place a node",
        type: "boolean",
        default: true,
        tooltip: "Hold a key from Quick node keys and click empty canvas or a group's body: a node of the mapped type is placed there and selected, as one undo step. Off: such clicks act as usual."
    },
    {
        id: QUICK,
        name: "Quick node keys (key → node type)",
        type: "json",
        editor: "map",
        editorOptions: {
            keyLabel: "Key",
            valueLabel: "Node type",
            keyPlaceholder: "key, e.g. 1 or w",
            valuePlaceholder: "node type, e.g. basic/const",
            choices: "nodeTypes",
            warnUnknown: true,
            keyCase: "lower",
            addLabel: "Add key",
            addTooltip: "Adds a row: a key and the node type it places",
            keyTooltip: "A single character or a key name, compared in lower case. Avoid keys that already run a command, such as f, a or d",
            valueTooltip: "The node type this key places. Pick from the registered types; an unknown type is kept but skipped until it is registered",
        },
        default: () => ({
            1: "basic/const",
            2: "basic/string",
            3: "basic/boolean",
            4: "basic/watch",
            5: "basic/console"
        }),
        tooltip: "Which node each key places, as {\"key\": \"node/type\"}, for example {\"1\": \"basic/const\", \"w\": \"basic/watch\"}. Keys are single characters or key names (lower case); avoid keys that already run a command, such as f, a or d. A key places a node only where the graph accepts its type (the node filter, as in the canvas menu). For graphs with a node filter, add a map under the filter's name, for example {\"shader\": {\"1\": \"shader/const\"}}; it comes before the plain keys. Unknown types are skipped."
    },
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
        if (profiles && !profiles.canPerform("create", {
                canvas,
                type
            }).allowed) return false;
        if (LiteGraph.palette?.acceptsInGraph) return LiteGraph.palette.acceptsInGraph(type, {
            filter
        });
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
    let node = null;
    canvas.graph.transact("quickNode", () => {
        node = LiteGraph.createNode(type);
        if (!node) return;
        node.pos = [pos[0], pos[1] + LiteGraph.NODE_TITLE_HEIGHT]; // the title bar starts at the click
        if (canvas.graph.config?.align_to_grid || canvas.align_to_grid) node.alignToGrid?.();
        if (!canvas.graph.add(node)) node = null;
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
    for (const node of ctx.selectedNodes) node.alignToGrid();
    if (typeof ctx.canvas.moveSelected === "function") {
        ctx.canvas.moveSelected(dx * grid, dy * grid);
        return;
    }
    for (const node of ctx.selectedNodes) {
        node.pos[0] += dx * grid;
        node.pos[1] += dy * grid;
        node.processCallbackHandlers("onMoved", {
            def_cb: node.onMoved
        });
    }
    ctx.graph.onGraphChanged({
        action: "keyboardMove"
    });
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
    command: {
        id,
        label,
        category: "selection",
        when: (ctx) => hasAnySelection(ctx) && !ctx.canvas.read_only,
        mutatesGraph: true,
        run: (ctx) => moveSelection(ctx, dx, dy)
    },
    binding: {
        combo,
        commandId: id,
        allowRepeat: true
    },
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
                ctx.canvas.showSearchBox(eventBeside(ctx, node), {
                    node_from: node,
                    slot_from: node.outputs[0],
                    type_filter_in: node.outputs[0].type
                });
            },
        },
        {
            id: "litegraph.selection.connectionMenuAfter",
            label: "Connection menu from the selection",
            category: "selection",
            when: (ctx) => hasSelection(ctx) && !!first(ctx).outputs?.[0],
            run(ctx) {
                const node = first(ctx);
                ctx.canvas.showConnectionMenu({
                    nodeFrom: node,
                    slotFrom: node.outputs[0],
                    e: eventBeside(ctx, node),
                    isCustomEvent: true
                });
            },
        },
        {
            id: "litegraph.selection.previousSibling",
            label: "Select previous sibling",
            category: "selection",
            when: hasSelection,
            run: (ctx) => selectSibling(ctx, -1)
        },
        {
            id: "litegraph.selection.nextSibling",
            label: "Select next sibling",
            category: "selection",
            when: hasSelection,
            run: (ctx) => selectSibling(ctx, 1)
        },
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
        {
            combo: "shift+arrowright",
            commandId: "litegraph.selection.searchAfter"
        },
        {
            combo: "ctrl+arrowright",
            commandId: "litegraph.selection.connectionMenuAfter"
        },
        {
            combo: "ctrl+arrowup",
            commandId: "litegraph.selection.previousSibling"
        },
        {
            combo: "ctrl+shift+arrowup",
            commandId: "litegraph.selection.previousSibling"
        },
        {
            combo: "ctrl+arrowdown",
            commandId: "litegraph.selection.nextSibling"
        },
        {
            combo: "ctrl+shift+arrowdown",
            commandId: "litegraph.selection.nextSibling"
        },
        {
            combo: "tab",
            commandId: "litegraph.selection.nextConnected",
            allowRepeat: true
        },
        {
            combo: "shift+tab",
            commandId: "litegraph.selection.previousConnected",
            allowRepeat: true
        },
        {
            combo: "f",
            commandId: "litegraph.view.focus"
        },
        {
            combo: "a",
            commandId: "litegraph.canvas.menu"
        },
        {
            combo: "d",
            commandId: "litegraph.canvas.details"
        },
        {
            combo: "shift+f",
            commandId: "litegraph.view.fitAll"
        },
        {
            combo: "=",
            commandId: "litegraph.view.zoomIn",
            allowRepeat: true
        },
        {
            combo: "-",
            commandId: "litegraph.view.zoomOut",
            allowRepeat: true
        },
        {
            combo: "?",
            commandId: "litegraph.canvas.shortcuts"
        },
        ...["Left", "Right", "Up", "Down"].map((direction) => ({
            combo: `arrow${direction.toLowerCase()}`,
            commandId: `litegraph.view.pan${direction}`,
            allowRepeat: true,
        })),
        {
            combo: "ctrl+g",
            commandId: "litegraph.selection.group"
        },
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
            scope.addDisposer(canvas.addPressHandler("canvas", ({
                pos
            }, e) => {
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


/**
 * F2 renames the selected nodes, or the group under the pointer when nothing is selected.
 * Registered as the "litegraph.renamer" extension: command `litegraph.rename`, key F2.
 * Each rename is one undo step.
 */
export const renamerExtension = {
    name: "litegraph.renamer",
    commands: [{
        id: "litegraph.rename",
        label: "Rename",
        category: "edit",
        when: (ctx) => !!ctx.canvas?.graph,
        run(ctx) {
            const graphcanvas = ctx.canvas;
            const graph = graphcanvas.graph;
            const selected = Object.values(graphcanvas.selected_nodes ?? {});

            // the prompt is placed from the event: use the pointer position inside the editor area
            const mouseCoord = graphcanvas.getMouseCoordinates();
            const gloCoord = graphcanvas.convertOffsetToEditorArea(mouseCoord);
            // a native KeyboardEvent has no coordinates of its own: set them on the event itself
            const promptEvent = Object.assign(ctx.event ?? {}, {
                clientX: gloCoord[0],
                clientY: gloCoord[1]
            });

            if (selected.length) return graphcanvas.renameNodes(selected, promptEvent);
            const group = graph.getGroupOnPos(mouseCoord[0], mouseCoord[1]);
            if (group) {
                graphcanvas.prompt("Title", group.title, (title) => {
                    graph.transact("renameGroup", () => {
                        group.title = title;
                        graph.onGraphChanged({
                            action: "renameGroup"
                        });
                    });
                }, promptEvent);
                return true;
            }
            return false;
        },
    }],
    keybindings: [{
        combo: "f2",
        commandId: "litegraph.rename"
    }],
};

/**
 * Registers the renamer extension once. Kept for code that called it per canvas: every canvas
 * is covered by the extension registry, so the canvas argument is only attached if unknown.
 * @param {object} [graphcanvas]
 */
export function registerExtension_renamer(graphcanvas) {
    if (!LiteGraph.extensions?.has(renamerExtension.name)) LiteGraph.registerExtension(renamerExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}


/**
 * Quick connect: what a link released on empty space offers, and connecting a selection in a chain.
 *
 * - Settings `LiteGraph.LinkRelease.Action` and `LiteGraph.LinkRelease.ShiftAction` (with Shift
 *   held) choose "context-menu", "search-box" or "none". The defaults are the canvas defaults
 *   (menu, Shift: search box). They apply where releasing a link on empty space shows something
 *   at all (`LiteGraph.release_link_on_empty_shows_menu`).
 * - Command `litegraph.link.chainSelection` connects the selected nodes left to right: each node
 *   to the next through the first output that has a compatible free input. One undo step.
 */

const ACTIONS = ["context-menu", "search-box", "none"];
const ACTION_OPTIONS = [{
        text: "The link menu (new node, search…)",
        value: "context-menu"
    },
    {
        text: "The node search box",
        value: "search-box"
    },
    {
        text: "Nothing: the link is dropped",
        value: "none"
    },
];

/**
 * Connects nodes in order: each node's first output with a compatible free input on the next node.
 * @returns {number} links created
 */
export function chainNodes(graph, nodes) {
    let created = 0;
    graph.transact("chainSelection", () => {
        for (let i = 0; i + 1 < nodes.length; i++) {
            const [from, to] = [nodes[i], nodes[i + 1]];
            for (let slot = 0; slot < (from.outputs?.length ?? 0); slot++) {
                const target = to.findSlotByType?.(true, from.outputs[slot].type ?? 0, false, true, true) ?? -1;
                if (target >= 0 && from.connect(slot, to, target)) {
                    created++;
                    break;
                }
            }
        }
    });
    return created;
}

export const quickConnectExtension = {
    name: "litegraph.quickconnect",
    label: "Quick Connect",
    description: "Chooses what a link released on empty space opens (with and without Shift), and adds Connect selected nodes left to right. Off: the canvas defaults apply (menu; Shift: search box).",
    toggleable: true,
    settings: [{
            id: "LiteGraph.LinkRelease.Action",
            name: "Link released on empty space",
            type: "combo",
            options: ACTION_OPTIONS,
            default: "context-menu",
            tooltip: "What opens when you drop a dragged link on empty canvas: the link menu, the node search box (the new node is connected), or nothing."
        },
        {
            id: "LiteGraph.LinkRelease.ShiftAction",
            name: "Link released on empty space with Shift",
            type: "combo",
            options: ACTION_OPTIONS,
            default: "search-box",
            tooltip: "The same, when Shift is held as the link is released, so each gesture can open something different."
        },
    ],
    commands: [{
        id: "litegraph.link.chainSelection",
        label: "Connect selected nodes left to right",
        category: "edit",
        mutatesGraph: true,
        when: (ctx) => !!ctx.canvas?.graph && ctx.selectedNodes?.length > 1,
        run(ctx) {
            const nodes = [...ctx.selectedNodes].sort((a, b) => a.pos[0] - b.pos[0] || a.pos[1] - b.pos[1]);
            return chainNodes(ctx.canvas.graph, nodes) > 0;
        },
    }],
    setup(ctx) {
        ctx.onCanvas((canvas, scope) => {
            scope.onEvent("link-dropped-on-empty", (event) => {
                if (!LiteGraph.release_link_on_empty_shows_menu) return;
                const e = event.detail.event;
                const id = e?.shiftKey ? "LiteGraph.LinkRelease.ShiftAction" : "LiteGraph.LinkRelease.Action";
                const action = ctx.settings.get(id);
                if (!ACTIONS.includes(action)) return; // unknown value: the canvas default applies
                canvas.tryLinkReleaseAction(event, action);
            });
        });
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_quickConnect(graphcanvas) {
    if (!LiteGraph.extensions?.has(quickConnectExtension.name)) LiteGraph.registerExtension(quickConnectExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}


/**
 * Subgraph commands: open and close, convert and unpack, make unique, remove unused definitions,
 * promote and unpromote a widget. The canvas keeps its own buttons and menus; these make the same
 * actions available to key bindings, command palettes and scripts.
 */

const single = (ctx) => (ctx.selectedNodes?.length === 1 ? ctx.selectedNodes[0] : null);
const isInstance = (node) => !!node?.subgraph && typeof node.properties?.subgraph_id === "string";

/** definitions of the root registry that no instance uses, directly or through another definition */
export function unusedDefinitionIds(rootGraph) {
    const used = new Set();
    const use = (id) => {
        if (used.has(id) || !rootGraph.subgraphs.has(id)) return;
        used.add(id);
        for (const next of SubgraphDefs.directDefinitionIds(rootGraph.subgraphs.get(id))) use(next);
    };
    const visit = (graph, depth) => {
        if (depth > (LiteGraph.subgraph_max_depth ?? 32)) return;
        for (const node of graph._nodes) {
            if (typeof node?.properties?.subgraph_id === "string") use(node.properties.subgraph_id);
            if (node?.subgraph) visit(node.subgraph, depth + 1);
        }
    };
    visit(rootGraph, 0);
    return [...rootGraph.subgraphs.keys()].filter((id) => !used.has(id));
}

/** removes the definitions nothing uses (one undo step); returns their ids */
export function removeUnusedDefinitions(graph) {
    const root = graph.rootGraph;
    const unused = unusedDefinitionIds(root);
    if (!unused.length) return [];
    root.transact("removeUnusedDefinitions", () => {
        for (const id of unused) root.subgraphs.delete(id);
        root.onGraphChanged({
            action: "removeUnusedDefinitions"
        });
    });
    return unused;
}

export const subgraphToolsExtension = {
    name: "litegraph.subgraph_tools",
    commands: [{
            id: "litegraph.subgraph.open",
            label: "Open subgraph",
            category: "subgraph",
            when: (ctx) => !!single(ctx)?.subgraph && !!ctx.canvas,
            run(ctx) {
                ctx.canvas.openSubgraph(single(ctx).subgraph);
                return true;
            },
        },
        {
            id: "litegraph.subgraph.close",
            label: "Leave subgraph",
            category: "subgraph",
            when: (ctx) => (ctx.canvas?._graph_stack?.length ?? 0) > 0,
            run(ctx) {
                ctx.canvas.closeSubgraph();
                return true;
            },
        },
        {
            id: "litegraph.subgraph.closeAll",
            label: "Back to the root graph",
            category: "subgraph",
            when: (ctx) => (ctx.canvas?._graph_stack?.length ?? 0) > 0,
            run(ctx) {
                ctx.canvas.closeSubgraphTo(0);
                return true;
            },
        },
        {
            id: "litegraph.subgraph.convert",
            label: "Convert selection to subgraph",
            category: "subgraph",
            when: (ctx) => !!ctx.graph && (ctx.selectedNodes?.length ?? 0) > 0,
            run(ctx) {
                const node = ctx.graph.convertToSubgraph(ctx.selectedNodes);
                if (node) ctx.canvas?.selectNodes?.([node]);
                return !!node;
            },
        },
        {
            id: "litegraph.subgraph.unpack",
            label: "Unpack subgraph",
            category: "subgraph",
            when: (ctx) => !!ctx.graph && single(ctx)?.type === "graph/subgraph",
            run(ctx) {
                const nodes = ctx.graph.unpackSubgraph(single(ctx));
                if (nodes?.length) ctx.canvas?.selectNodes?.(nodes);
                return !!nodes?.length;
            },
        },
        {
            id: "litegraph.subgraph.makeUnique",
            label: "Make subgraph unique",
            category: "subgraph",
            when: (ctx) => {
                const node = single(ctx);
                return isInstance(node) && node.graph.rootGraph.findSubgraphInstances(node.properties.subgraph_id).length > 1;
            },
            run(ctx) {
                return !!single(ctx).makeUnique();
            },
        },
        {
            id: "litegraph.subgraph.updateFromSource",
            label: "Update component from its registered revision",
            category: "subgraph",
            when: (ctx) => !!single(ctx)?.hasSourceUpdate?.(),
            run(ctx) {
                return single(ctx).updateFromSource();
            },
        },
        {
            id: "litegraph.subgraph.removeUnusedDefinitions",
            label: "Remove unused subgraph definitions",
            category: "subgraph",
            when: (ctx) => !!ctx.graph && unusedDefinitionIds(ctx.graph.rootGraph).length > 0,
            run(ctx) {
                return removeUnusedDefinitions(ctx.graph).length > 0;
            },
        },
    ],
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_subgraphTools(graphcanvas) {
    if (!LiteGraph.extensions?.has(subgraphToolsExtension.name)) LiteGraph.registerExtension(subgraphToolsExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}


/**
 * Missing nodes and replacements in the UI: commands, a node menu entry and a report panel.
 * - `litegraph.nodes.showMissing`: the missing-nodes panel for the open document.
 * - `litegraph.nodes.replaceMissing`: replaces every missing node that has a usable replacement
 *   (a registered mapping, or its own type registered since loading), one undo step per graph.
 * - `litegraph.nodes.replace`: replaces the node the menu was opened on (or the one selected node).
 * The Editor opens the panel when a loaded document has missing nodes.
 */

const escapeHtml = (value) => String(value ?? "").replace(/[<>&"']/g, (c) => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "\"": "&quot;",
    "'": "&#39;"
})[c]);

/** the node a command applies to: the menu's node, else the one selected node */
const targetNode = (ctx) => ctx.node ?? (ctx.selectedNodes?.length === 1 ? ctx.selectedNodes[0] : null);

/** the mapping replacing `node` would use when its target type is registered, else null */
function usableReplacement(node) {
    const mapping = node?.graph?._replacementFor?.(node);
    return mapping && LiteGraph.registered_node_types[mapping.new_type] ? mapping : null;
}

const rootOf = (ctx) => ctx.graph?.rootGraph ?? ctx.graph ?? null;
const replaceableCount = (report) => report.filter((entry) => entry.available || entry.replacement?.available).reduce((n, entry) => n + entry.count, 0);
const reportsByCanvas = new WeakMap();

/**
 * Shows the missing-nodes report of `graph` (default: the canvas root graph) in a canvas panel,
 * with a button that replaces the nodes that can be replaced.
 * @returns {HTMLElement|null} the panel, or null when there is no DOM or nothing is missing
 */
export function showMissingNodesPanel(canvas, graph = canvas?.graph?.rootGraph ?? canvas?.graph, report = graph?.getMissingNodes?.() ?? []) {
    if (!canvas?.canvas?.parentNode || typeof document === "undefined" || !report.length) return null;
    reportsByCanvas.get(canvas)?.close();
    canvas.closePanels?.();
    const panel = canvas.createPanel("Missing nodes", {
        closable: true,
        window: canvas.getCanvasWindow?.()
    });
    panel.id = "missing-nodes-panel";
    panel.classList.add("settings");
    const close = () => panel.close();
    panel.addDisposer(canvas.onHook?.("onClear", close));
    panel.addDisposer(canvas.events?.on("canvas-graph-changed", close));
    panel.addDisposer(canvas.events?.on("disposed", close));
    panel.addDisposer(graph?.events?.on("configured", close));
    panel.addDisposer(() => {
        if (reportsByCanvas.get(canvas) === panel) reportsByCanvas.delete(canvas);
        if (canvas.tool_panel === panel) canvas.tool_panel = null;
    });
    canvas.tool_panel = panel; // one at a time with the other tool panels
    const describe = (entry) => {
        const pack = entry.pack ?
            `${escapeHtml(entry.pack.id)}${entry.pack.version ? "@" + escapeHtml(entry.pack.version) : ""} <i>(${escapeHtml(entry.pack.source === "stamp" ? "saved with the node" : entry.pack.source === "index" ? (entry.pack.installed ? "installed, not active" : "known pack, not installed") : "ComfyUI pack")})</i>` :
            "<i>unknown pack</i>";
        const fix = entry.available ?
            "registered now: can be rebuilt" :
            entry.replacement ?
            `replace with <b>${escapeHtml(entry.replacement.type)}</b>${entry.replacement.available ? "" : " (not registered)"}${entry.replacement.reason ? ` · ${escapeHtml(entry.replacement.reason)}` : ""}` :
            "no replacement";
        const where = entry.nodes.map((n) => escapeHtml(n.path)).join(", ");
        return `<div class='property missing-node'><span class='property_name'>${escapeHtml(entry.type)} ×${entry.count}</span>` +
            `<span class='property_value'>${pack}<br>${fix}<br><small>nodes ${where}</small></span></div>`;
    };
    const refresh = (current) => {
        panel.content.innerHTML = "";
        if (!current.length) {
            panel.addHTML("<span class='node_desc'>No missing nodes.</span>");
            return;
        }
        panel.addHTML(`<span class='node_desc'>${current.length} missing type${current.length > 1 ? "s" : ""}. The nodes are kept as they were saved, so nothing is lost when you save.</span><span class='separator'></span>`);
        for (const entry of current) panel.addHTML(describe(entry));
    };
    refresh(report);
    const count = replaceableCount(report);
    if (count) {
        const replace = () => {
            const result = graph.replaceNodes();
            canvas.setDirty?.(true, true);
            refresh(graph.getMissingNodes());
            const dropped = result.replaced.flatMap((r) => r.dropped.map((d) => `${escapeHtml(r.path)} ${d.kind} ${escapeHtml(d.name ?? d.slot)}`));
            panel.addHTML(`<span class='separator'></span><span class='node_desc'>Replaced ${result.replaced.length} node${result.replaced.length === 1 ? "" : "s"} (undo restores them).` +
                (dropped.length ? ` Links the replacement has no slot for were removed: ${dropped.join(", ")}.` : "") + "</span>");
            button.remove?.();
        };
        const button = panel.addButton(`Replace ${count} node${count > 1 ? "s" : ""}`, replace);
        panel.addDisposer(() => button.removeEventListener("click", replace));
    }
    canvas.canvas.parentNode.appendChild(panel);
    reportsByCanvas.set(canvas, panel);
    return panel;
}

export const nodePacksExtension = {
    name: "litegraph.node_packs",
    label: "Node Packs",
    description: "Missing nodes: a report panel, Replace missing nodes, and Replace node in the node menu. Off: missing nodes still load as placeholders and save unchanged; the panel and commands are gone.",
    toggleable: true,
    settings: [{
        id: "LiteGraph.Nodes.ShowMissingOnLoad",
        name: "Show the missing-nodes panel when a document with missing node types loads (Editor)",
        default: true,
        tooltip: "Lists the node types the document uses that are not registered, with a replacement when one is known. Off: the panel opens only from Show missing nodes."
    }, ],
    commands: [{
            id: "litegraph.nodes.showMissing",
            label: "Show missing nodes",
            category: "nodes",
            when: (ctx) => !!ctx.canvas && (rootOf(ctx)?.getMissingNodes().length ?? 0) > 0,
            run(ctx) {
                return !!showMissingNodesPanel(ctx.canvas, rootOf(ctx));
            },
        },
        {
            id: "litegraph.nodes.replaceMissing",
            label: "Replace missing nodes",
            category: "nodes",
            when: (ctx) => replaceableCount(rootOf(ctx)?.getMissingNodes() ?? []) > 0,
            run(ctx) {
                const result = rootOf(ctx).replaceNodes();
                ctx.canvas?.setDirty?.(true, true);
                return result;
            },
        },
        {
            id: "litegraph.nodes.replace",
            label: (ctx) => {
                const mapping = usableReplacement(targetNode(ctx));
                return mapping ? (mapping.new_type === mapping.old_type ? `Rebuild as ${mapping.new_type}` : `Replace with ${mapping.new_type}`) : "Replace node";
            },
            category: "nodes",
            when: (ctx) => !!usableReplacement(targetNode(ctx)),
            run(ctx) {
                const node = targetNode(ctx);
                const result = node.graph.replaceNode(node);
                ctx.canvas?.setDirty?.(true, true);
                return result;
            },
        },
    ],
    setup(ctx) {
        ctx.onCanvas(canvas => () => reportsByCanvas.get(canvas)?.close());
        ctx.menus.register("node", (menuCtx) => usableReplacement(menuCtx.node) ? [null, {
            command: "litegraph.nodes.replace"
        }] : []);
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_nodePacks(graphcanvas) {
    if (!LiteGraph.extensions?.has(nodePacksExtension.name)) LiteGraph.registerExtension(nodePacksExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}


/**
 * View commands: the minimap and the built-in link styles, also in the canvas menu.
 * - `litegraph.layout.auto`: arranges the selection (two or more nodes) or every node with
 *   graph.autoLayout, as one undo step.
 * - `litegraph.canvas.toggleMinimap` (Alt+M): shows or hides the minimap and remembers it in the
 *   setting `LiteGraph.Canvas.Minimap`, so new canvases follow it.
 * - `litegraph.links.spotlight`, `litegraph.links.dimByType`, `litegraph.links.labels`,
 *   `litegraph.links.hidden`: each adds or removes its link style in the setting
 *   `LiteGraph.Canvas.LinkStyles`.
 */

const VIEW_STYLE_COMMANDS = [
    ["spotlight", "litegraph.links.spotlight", "Link spotlight on the selection"],
    ["dim-by-type", "litegraph.links.dimByType", "Dim links of other types while connecting"],
    ["labelled", "litegraph.links.labels", "Link labels"],
    ["hidden", "litegraph.links.hidden", "Hide links of hidden types"],
];

/** true when a link style is active (setting LiteGraph.Canvas.LinkStyles) */
export function isLinkStyleActive(name) {
    const active = LiteGraph.settings?.get("LiteGraph.Canvas.LinkStyles");
    return Array.isArray(active) && active.includes(name);
}

/** adds or removes a link style in the setting; returns whether it is now active */
export function toggleLinkStyle(name, on = !isLinkStyleActive(name)) {
    const active = (LiteGraph.settings.get("LiteGraph.Canvas.LinkStyles") ?? []).filter((entry) => entry !== name);
    if (on) active.push(name);
    LiteGraph.settings.set("LiteGraph.Canvas.LinkStyles", active);
    return on;
}

const viewRedraw = (ctx) => ctx.canvas?.setDirty?.(true, true);
const ownedMinimaps = new WeakMap();

function showOwnedMinimap(canvas) {
    if (canvas.minimap) return true;
    const minimap = canvas.showMinimap?.();
    if (!minimap) return false;
    ownedMinimaps.set(canvas, minimap);
    return true;
}

export const viewToolsExtension = {
    name: "litegraph.view_tools",
    label: "View Tools",
    description: "View commands: auto layout, the minimap (Alt+M), Jump to a group or node (Alt+J) and the link styles (spotlight, dim by type, labels, hidden), also in the canvas menu. Off: those commands and menu entries are gone; saved choices stay.",
    toggleable: true,
    commands: [{
            id: "litegraph.canvas.jump",
            label: "Jump to group or node…",
            category: "view",
            when: ctx => !!ctx.canvas?.graph,
            run: ctx => ctx.canvas.showJumpMenu(),
        },
        {
            id: "litegraph.canvas.toggleMinimap",
            label: (ctx) => (ctx.canvas?.minimap ? "Hide minimap" : "Show minimap"),
            category: "view",
            when: (ctx) => !!ctx.canvas?.canvas,
            run(ctx) {
                const canvas = ctx.canvas;
                let shown;
                if (canvas.minimap) {
                    canvas.hideMinimap();
                    ownedMinimaps.delete(canvas);
                    shown = false;
                } else {
                    shown = showOwnedMinimap(canvas);
                }
                LiteGraph.settings.set("LiteGraph.Canvas.Minimap", shown);
                return shown;
            },
        },
        {
            id: "litegraph.layout.auto",
            label: (ctx) => ((ctx.selectedNodes?.length ?? 0) > 1 ? "Arrange selected nodes" : "Arrange all nodes"),
            category: "view",
            when: (ctx) => !!ctx.graph && ctx.graph._nodes.length > 1 && !ctx.canvas?.read_only,
            /** one undo step; the engine is ctx.engine or the setting LiteGraph.Layout.Engine */
            async run(ctx) {
                const nodes = (ctx.selectedNodes?.length ?? 0) > 1 ? ctx.selectedNodes : undefined;
                try {
                    const result = await ctx.graph.autoLayout({
                        nodes,
                        engine: ctx.engine
                    });
                    viewRedraw(ctx);
                    return result;
                } catch (error) {
                    LiteGraph.log_error?.("layout", error?.message ?? error);
                    console.error?.(error);
                    return {
                        error: error?.message ?? String(error)
                    };
                }
            },
        },
        ...VIEW_STYLE_COMMANDS.map(([style, id, label]) => ({
            id,
            label: () => `${isLinkStyleActive(style) ? "✓ " : ""}${label}`,
            category: "view",
            run(ctx) {
                const on = toggleLinkStyle(style);
                viewRedraw(ctx);
                return on;
            },
        })),
    ],
    keybindings: [{
        combo: "alt+j",
        commandId: "litegraph.canvas.jump"
    }, {
        combo: "alt+m",
        commandId: "litegraph.canvas.toggleMinimap"
    }],
    setup(ctx) {
        ctx.menus.register("canvas", () => [
            null,
            {
                command: "litegraph.canvas.jump"
            },
            {
                command: "litegraph.layout.auto"
            },
            {
                command: "litegraph.canvas.toggleMinimap"
            },
            ...VIEW_STYLE_COMMANDS.map(([, id]) => ({
                command: id
            })),
        ]);
        // canvases follow the remembered minimap choice
        ctx.onCanvas((canvas) => {
            if (LiteGraph.settings.get("LiteGraph.Canvas.Minimap")) showOwnedMinimap(canvas);
            return () => {
                const owned = ownedMinimaps.get(canvas);
                ownedMinimaps.delete(canvas);
                if (owned && canvas.minimap === owned) canvas.hideMinimap();
            };
        });
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_viewTools(graphcanvas) {
    if (!LiteGraph.extensions?.has(viewToolsExtension.name)) LiteGraph.registerExtension(viewToolsExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}


/**
 * The node pin (the title box) as a mode and state indicator, with a quick menu.
 *
 * - Pin style "modes" (setting LiteGraph.Node.PinStyle): one shape and colour per mode, a run-state
 *   ring on top, and a glow that fades after each run (`node.last_run_time`). A node's `boxcolor`
 *   still fills the pin, so nodes that signal through it keep doing so.
 * - Quick menu on the pin (menu location "node-pin"): Mode ▸, Bypass, Mute, Rename, Collapse,
 *   Run now, Info, then "More…" (the full node menu, added by the canvas).
 * - Commands (each one undo step, for the node and the rest of the selection):
 *   `litegraph.node.setMode` (ctx.mode), `litegraph.node.toggleBypass` (Ctrl+B),
 *   `litegraph.node.toggleMute` (Ctrl+M), `litegraph.node.run`, `litegraph.node.info`.
 */

/** how each mode looks: shape, colour, and an optional mark */
export const NODE_PIN_MODE_LOOKS = {
    [LiteGraph.ALWAYS]: {
        shape: "circle",
        color: "#7a7",
        fill: true
    },
    [LiteGraph.ON_EVENT]: {
        shape: "diamond",
        color: "#d93",
        fill: true
    },
    [LiteGraph.ON_TRIGGER]: {
        shape: "triangle",
        color: "#5af",
        fill: true
    },
    [LiteGraph.ON_REQUEST]: {
        shape: "circle",
        color: "#5cc",
        fill: false
    },
    [LiteGraph.NEVER]: {
        shape: "circle",
        color: "#666",
        fill: false,
        mark: "slash"
    },
    [LiteGraph.BYPASS]: {
        shape: "circle",
        color: "#b6e",
        fill: false,
        mark: "bar"
    },
};

/** how each execution state rings the pin */
const NODE_PIN_STATE_RINGS = {
    running: {
        color: "#fc3",
        width: 2.5
    },
    error: {
        color: "#e44",
        width: 2.5
    },
    queued: {
        color: "#999",
        width: 1.5
    },
};

/** how long the glow after a run lasts (ms) */
export const NODE_PIN_RUN_GLOW_MS = 600;

/** The "modes" pin style (LiteGraph.registerNodePinStyle). */
export function modesPinStyle(node, canvas) {
    const look = NODE_PIN_MODE_LOOKS[node.mode] ?? NODE_PIN_MODE_LOOKS[LiteGraph.ALWAYS];
    const spec = {
        shape: look.shape,
        fill: node.boxcolor || (look.fill ? look.color : null),
        stroke: look.color,
        lineWidth: 1.5,
        mark: look.mark ?? null,
        markColor: look.color,
    };
    const status = canvas?.executionOverlaysEnabled?.() !== false ? node.execution_state?.status : null;
    const ring = NODE_PIN_STATE_RINGS[status];
    if (ring) {
        spec.stroke = ring.color;
        spec.lineWidth = ring.width;
        if (status === "error") spec.fill = ring.color;
    }
    const since = LiteGraph.getTime() - (node.last_run_time ?? -Infinity);
    if (since >= 0 && since < NODE_PIN_RUN_GLOW_MS) {
        spec.glow = {
            color: "#fff",
            radius: 4,
            alpha: 0.55 * (1 - since / NODE_PIN_RUN_GLOW_MS)
        };
        spec.redraw = true; // keep drawing until the glow is gone
    }
    return spec;
}

/** the nodes a command acts on: the node and, when it is selected, the rest of the selection */
function nodePinTargets(ctx) {
    const selected = ctx.selectedNodes ?? Object.values(ctx.canvas?.selected_nodes ?? {});
    if (ctx.node) return selected.includes(ctx.node) ? selected : [ctx.node];
    return selected;
}

/** sets the mode of nodes as one undo step; refusals are reported by the canvas */
export function setNodesMode(ctx, nodes, mode) {
    const graph = ctx.graph ?? nodes[0]?.graph;
    if (!graph || !nodes.length) return false;
    const refusals = [];
    const apply = () => {
        for (const node of nodes) {
            if (node.mode === mode) continue;
            if (node.changeMode(mode) === false && node.mode_refusal) refusals.push(node.mode_refusal);
        }
        graph.onGraphChanged?.({
            action: "nodeMode"
        });
    };
    if (graph.transact) graph.transact("nodeMode", apply);
    else apply();
    if (refusals.length) ctx.canvas?.showExecutionNotice?.(refusals[0] + (refusals.length > 1 ? ` (+${refusals.length - 1} more)` : ""));
    ctx.canvas?.setDirty?.(true, true);
    return true;
}

/** toggles nodes between a mode and ALWAYS (all go to the mode unless all already have it) */
function toggleNodesMode(ctx, mode) {
    const nodes = nodePinTargets(ctx);
    const allOn = nodes.length > 0 && nodes.every((node) => node.mode === mode);
    return setNodesMode(ctx, nodes, allOn ? LiteGraph.ALWAYS : mode);
}

const nodePinHasNodes = (ctx) => !!ctx.graph && nodePinTargets(ctx).length > 0 && !ctx.canvas?.read_only;
const nodePinChecked = (on, label) => `${on ? "✓ " : ""}${label}`;

export const nodePinExtension = {
    name: "litegraph.node_pin",
    commands: [{
            id: "litegraph.node.setMode",
            label: "Set mode",
            category: "node",
            when: nodePinHasNodes,
            run: (ctx) => Number.isInteger(ctx.mode) && setNodesMode(ctx, nodePinTargets(ctx), ctx.mode),
        },
        {
            id: "litegraph.node.toggleBypass",
            label: (ctx) => nodePinChecked(ctx.node?.mode === LiteGraph.BYPASS, "Bypass"),
            category: "node",
            when: nodePinHasNodes,
            run: (ctx) => toggleNodesMode(ctx, LiteGraph.BYPASS),
        },
        {
            id: "litegraph.node.toggleMute",
            label: (ctx) => nodePinChecked(ctx.node?.mode === LiteGraph.NEVER, "Mute (Never)"),
            category: "node",
            when: nodePinHasNodes,
            run: (ctx) => toggleNodesMode(ctx, LiteGraph.NEVER),
        },
        {
            id: "litegraph.node.collapse",
            label: (ctx) => (ctx.node?.flags?.collapsed ? "Expand" : "Collapse"),
            category: "node",
            when: nodePinHasNodes,
            run(ctx) {
                for (const node of nodePinTargets(ctx)) node.collapse();
                ctx.canvas?.setDirty?.(true, true);
                return true;
            },
        },
        {
            id: "litegraph.node.run",
            label: "Run now",
            category: "node",
            when: (ctx) => nodePinHasNodes(ctx) && nodePinTargets(ctx).some((node) => node.onExecute),
            /** runs each node's onExecute as one event entry (its ON_REQUEST inputs pulled first under ancestors) */
            run(ctx) {
                const engine = LiteGraph.ExecutionEngine;
                for (const node of nodePinTargets(ctx)) {
                    if (!node.onExecute || !node.graph) continue;
                    node._dispatchEvent(() => {
                        if (engine?.rulesFor(node.graph).refresh === "ancestors") engine.pull(node);
                        node.doExecute(undefined, {
                            action_call: `${node.id}_run_${LiteGraph.uuidv4()}`
                        });
                    });
                }
                ctx.canvas?.setDirty?.(true, true);
                return true;
            },
        },
        {
            id: "litegraph.node.info",
            label: "Info…",
            category: "node",
            when: (ctx) => !!ctx.node && typeof ctx.canvas?.openNodePanel === "function",
            run: (ctx) => {
                ctx.canvas.openNodePanel(ctx.node);
                return true;
            },
        },
    ],
    keybindings: [{
            combo: "ctrl+b",
            commandId: "litegraph.node.toggleBypass"
        },
        {
            combo: "ctrl+m",
            commandId: "litegraph.node.toggleMute"
        },
    ],
    setup(ctx) {
        ctx.addDisposer(LiteGraph.registerNodePinStyle("modes", modesPinStyle));
        ctx.menus.register("node-pin", (menuCtx) => {
            const node = menuCtx.node;
            if (!node) return [];
            const valid = LiteGraph.getValidNodeModes?.(node) ?? LiteGraph.NODE_MODES.map((_, mode) => mode);
            return [{
                    content: `Mode: ${LiteGraph.NODE_MODES[node.mode] ?? node.mode}`,
                    has_submenu: true,
                    callback: (_value, _options, e, menu) => {
                        const items = valid.map((mode) => ({
                            content: nodePinChecked(node.mode === mode, LiteGraph.NODE_MODES[mode]),
                            mode
                        }));
                        LiteGraph.ContextMenu(items, {
                            event: e,
                            parentMenu: menu,
                            callback: (item) => item && setNodesMode(menuCtx, nodePinTargets(menuCtx), item.mode),
                        });
                        return false;
                    },
                },
                {
                    command: "litegraph.node.toggleBypass"
                },
                {
                    command: "litegraph.node.toggleMute"
                },
                null,
                {
                    command: "litegraph.rename"
                },
                {
                    command: "litegraph.node.collapse"
                },
                {
                    command: "litegraph.node.run"
                },
                {
                    command: "litegraph.node.info"
                },
            ];
        });
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_nodePin(graphcanvas) {
    if (!LiteGraph.extensions?.has(nodePinExtension.name)) LiteGraph.registerExtension(nodePinExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}


/**
 * Reroute editing (decision R-F of the reroute plan): the advanced reroute and wire gestures and
 * all their settings. The core keeps reroutes as data (load, save, ComfyUI forms, the
 * LGraph/LinkConnector API, hit testing, drawing) and a basic, safe set of gestures, so with this
 * extension off nothing is lost: a drag moves a reroute, Shift-drag starts a link from it, and the
 * link's centre marker opens its menu or moves the target end.
 *
 * With it on:
 * - reroutes: drag modes, double click (select the chain or remove), Alt+click removal;
 * - drops: a dragged link dropped on a reroute connects through it, with a ring and a hint;
 * - wires: drag or double click to add a reroute in that segment, Alt+click to delete, a right-click
 *   link menu with "Add reroute here", a node dropped on a wire inserted into it;
 * - waypoints while dragging a link (a key, or a click in click-to-connect), "Add reroute here" in
 *   the release menus, and the route a node picked from that menu takes;
 * - commands: "Delete selection, with the links through selected reroutes" (Shift+Delete),
 *   Straighten reroutes (Q), Select chains, Remove the reroutes on links, Insert a reroute (R),
 *   Convert Reroute nodes to native reroutes and back;
 * - drawing: reroutes as rings with a flow arrow and a link handle, curves that pass smoothly
 *   through reroutes, the hovered route highlighted, a hint on unconnected reroutes.
 *
 * Every behaviour is a `LiteGraph.Canvas.Reroute.*` setting. It uses the canvas interaction hooks
 * (addPressHandler, addLinkDropTarget, addLinkDragKeyHandler, addClickConnectHandler,
 * addContextMenuHandler, addReleaseSettler, addNodeDragEndHandler, addRerouteRenderer,
 * addLinkPathDirections, addOverlay) and the menu locations "link" and "link-release". See agents/plans/2026-12-19-reroutes-extension-and-settings-files.md.
 */

const ID = "LiteGraph.Canvas.Reroute.";

/** a setting of this extension, or `fallback` when it is not defined (extension off) */
const rerouteSetting = (name, fallback) => LiteGraph.settings?.get?.(ID + name) ?? fallback;

/** true when a key event matches a configured key name ("r", "Insert"); empty never matches */
const matchesKeySetting = (e, key) => typeof key === "string" && key.trim() !== "" &&
    String(e?.key ?? "").toLowerCase() === key.trim().toLowerCase();

/** the extension's settings, in the order the Settings tab shows them */
export const REROUTE_SETTINGS = [{
        id: ID + "Drag",
        name: "Dragging a reroute",
        type: "combo",
        default: "move",
        options: [{
            text: "Moves it (Shift-drag starts a link)",
            value: "move"
        }, {
            text: "Starts a link from it (Shift-drag moves it)",
            value: "link"
        }, ],
        tooltip: "For a reroute a link runs through. A link started from a reroute leaves the output that feeds it and is routed through it. With this extension off, a drag moves and Shift-drag starts a link."
    },
    {
        id: ID + "FloatingDrag",
        name: "Dragging a reroute that is connected on one side only",
        type: "combo",
        default: "connect",
        options: [{
                text: "Starts a link through its whole chain (Shift-drag moves it)",
                value: "connect"
            },
            {
                text: "Starts a link through the chain up to it",
                value: "connect-here"
            },
            {
                text: "Moves it, as a connected reroute",
                value: "move"
            },
        ],
        tooltip: "A floating chain hangs from an output or an input. Dragging one of its reroutes starts a link from that slot, routed through the chain: to an input when it hangs from an output, from an output when it hangs from an input. Drop it on a slot to finish the connection."
    },
    {
        id: ID + "DoubleClick",
        name: "Double click on a reroute",
        type: "combo",
        default: "select-chain",
        options: [{
            text: "Selects its chain",
            value: "select-chain"
        }, {
            text: "Removes it",
            value: "remove"
        }, {
            text: "Nothing",
            value: "none"
        }, ],
        tooltip: "The chain is every reroute on the links that pass through it. Delete removes selected reroutes; Alt+click removes one; Shift+Delete also removes their links."
    },
    {
        id: ID + "AltClick",
        name: "Alt+click removes",
        type: "boolean",
        default: true,
        tooltip: "Alt+click on a reroute removes it (its links stay, routed through the rest of the chain); on a wire it deletes the link. Off: Alt+click acts as a plain click."
    },
    {
        id: ID + "DropOnReroute",
        name: "Drop a link on a reroute",
        type: "boolean",
        default: true,
        tooltip: "Connects through the reroute: from an input it taps the reroute's source; from an output it rewires every link through it; on a floating chain it makes a link again. A ring and a hint show what a drop does, or why not. Off: a reroute is empty canvas for a dropped link."
    },
    {
        id: ID + "WireDrag",
        name: "Dragging a wire",
        type: "combo",
        default: "off",
        options: [{
                text: "Nothing: pan and select as on empty canvas",
                value: "off"
            },
            {
                text: "Adds a reroute and bends the wire",
                value: "reroute"
            }, {
                text: "Moves the link's target end",
                value: "move-input"
            },
        ],
        tooltip: "The wire body, away from its centre marker. Off by default, so a drag never adds reroutes by accident: double click the wire, or drag its centre marker, to add one. Shift-drag always moves the target end."
    },
    {
        id: ID + "MarkerDrag",
        name: "Dragging a link's centre marker",
        type: "combo",
        default: "reroute",
        options: [{
            text: "Adds a reroute there and moves it",
            value: "reroute"
        }, {
            text: "Moves the link's target end",
            value: "move-input"
        }, ],
        tooltip: "The circle in the middle of a direct link: the one place a drag creates a reroute by default. A click opens the link menu; Shift-drag moves the target end."
    },
    {
        id: ID + "WireDoubleClick",
        name: "Double click on a wire",
        type: "boolean",
        default: true,
        tooltip: "Adds a reroute where you double click, in that segment of the wire, and selects it. Off: the double click acts as on empty canvas."
    },
    {
        id: ID + "WireMenu",
        name: "Right click on a wire",
        type: "boolean",
        default: true,
        tooltip: "Opens the link menu with Add reroute here at that point. Off: the canvas menu opens, as on empty canvas. The link's centre marker always opens its menu."
    },
    {
        id: ID + "NodeOnWire",
        name: "Node dropped on a wire",
        type: "combo",
        default: "off",
        options: [{
            text: "Stays where it is dropped",
            value: "off"
        }, {
            text: "Is inserted into that link",
            value: "insert"
        }, ],
        tooltip: "Insert: a single node with no links of its own, dragged onto a wire, goes into that link where it was dropped, in the move's undo step."
    },
    {
        id: ID + "Waypoints",
        name: "Waypoints while dragging a link",
        type: "boolean",
        default: true,
        tooltip: "Off: no waypoints at all (the key and the click below do nothing). On: the link goes on from each waypoint and connects through them in order; Escape removes them."
    },
    {
        id: ID + "WaypointKey",
        name: "Waypoint key",
        type: "text",
        default: "r",
        tooltip: "The key that drops a waypoint at the pointer while a link is dragged: a single key such as r, or a key name such as Insert. Empty: no key.",
        examples: ["r", "w", "Insert"]
    },
    {
        id: ID + "ClickToConnectClick",
        name: "Click on empty canvas while click-connecting",
        type: "combo",
        default: "waypoint",
        options: [{
            text: "Drops a waypoint (a double click ends the link)",
            value: "waypoint"
        }, {
            text: "Ends the link there",
            value: "end"
        }, ],
        tooltip: "Ending the link on empty canvas opens the release menu. Only used with click to connect (LiteGraph.Canvas.ClickToConnect)."
    },
    {
        id: ID + "ReleaseMenuReroute",
        name: "Add reroute here in the release menu",
        type: "boolean",
        default: true,
        tooltip: "The menu of a link released on empty space offers a reroute at that point, kept as a floating chain on the slot to finish later."
    },
    {
        id: ID + "MenuNodeRoute",
        name: "A node picked from the release menu takes the route",
        type: "boolean",
        default: true,
        tooltip: "Its link runs through the waypoints of the drag, or the reroutes of a moved link. Off: the new link is direct, and the waypoints stay as a floating chain."
    },
    {
        id: ID + "StraightenTo",
        name: "Straighten reroutes (Q) lines them up with",
        type: "combo",
        default: "source",
        options: [{
                text: "The source side: the output, or the reroute before",
                value: "source"
            },
            {
                text: "The target side: the input, or the reroute after",
                value: "target"
            },
        ],
        tooltip: "The command Straighten reroutes (key Q) moves the selected reroutes, or the hovered one, to the height of the point before them on their route, as Unreal's Q does; selected neighbours end up on one line. A floating chain uses the end it has."
    },
    {
        id: ID + "Shape",
        name: "Reroute look",
        type: "combo",
        default: "ring",
        options: [{
            text: "A ring with an arrow showing the flow",
            value: "ring"
        }, {
            text: "A dot (classic)",
            value: "dot"
        }, ],
        tooltip: "The ring points from the output toward the input, so a reroute does not look like a link's centre marker. Zoomed out below half size it is drawn as a plain dot. With this extension off, the classic dot."
    },
    {
        id: ID + "RingSize",
        name: "Reroute ring size",
        type: "number",
        default: 6,
        min: 3,
        max: 20,
        step: 1,
        unit: "px",
        tooltip: "Radius of the ring at zoom 1, in graph units. The reroute can be grabbed at least this far out (and at least LiteGraph.Canvas.Reroute.HitRadius screen pixels)."
    },
    {
        id: ID + "Tangents",
        name: "Curves through reroutes",
        type: "combo",
        default: "smooth",
        options: [{
            text: "Pass smoothly, along the line between the neighbours",
            value: "smooth"
        }, {
            text: "Leave rightwards and arrive leftwards (classic)",
            value: "horizontal"
        }, ],
        tooltip: "Smooth: at each reroute the curve follows the direction from the point before it to the point after it, so a route that turns back does not loop. Only the spline link style uses it; linear and straight links keep their corners."
    },
    {
        id: ID + "ChainHover",
        name: "Highlight the route under the pointer",
        type: "boolean",
        default: true,
        tooltip: "Hovering a reroute highlights every link that runs through it, along their whole path, and rings the reroutes on those links."
    },
    {
        id: ID + "FloatingHint",
        name: "Hint on unconnected reroutes",
        type: "boolean",
        default: true,
        tooltip: "Hovering a reroute that hangs from one slot only shows what can be done with it: drag it to connect, or drop a link on it."
    },
    {
        id: ID + "Nub",
        name: "Link handle on a hovered reroute",
        type: "boolean",
        default: true,
        tooltip: "A small handle on the flow side of a hovered or selected ring: dragging it starts a new link from the reroute's source, routed through it (as Shift-drag does). Needs the ring look."
    },
];

/** the selected reroutes, or the hovered one */
function targetReroutes(canvas) {
    const graph = canvas?.graph;
    if (!graph) return [];
    const selected = (canvas.selectedItems ?? []).filter((item) => graph.reroutes.get(item?.id) === item);
    if (selected.length) return selected;
    const hovered = canvas.over_reroute;
    return hovered && graph.reroutes.get(hovered.id) === hovered ? [hovered] : [];
}

/** the links through the selected reroutes and of the selected nodes, else the hovered link */
function targetLinks(canvas) {
    const graph = canvas?.graph;
    if (!graph) return [];
    const links = new Set((canvas.selectedItems ?? []).filter(item => graph.links[item.id] === item));
    const used = graph.getRerouteLinkIds();
    for (const reroute of targetReroutes(canvas))
        for (const id of used.get(reroute.id) ?? []) links.add(graph.links[id]);
    for (const node of Object.values(canvas.selected_nodes ?? {})) {
        for (const input of node.inputs ?? [])
            if (input.link != null) links.add(graph.links[input.link]);
        for (const output of node.outputs ?? [])
            for (const id of output.links ?? []) links.add(graph.links[id]);
    }
    if (!links.size && canvas.over_link_center && graph.links[canvas.over_link_center.id] === canvas.over_link_center) links.add(canvas.over_link_center);
    return [...links].filter((link) => link && link.parentId !== undefined);
}

/** the wire under the pointer (keyboard commands), or the hovered link's centre */
function wireUnderPointer(canvas) {
    const [x, y] = canvas.graph_mouse ?? [NaN, NaN];
    const hit = Number.isFinite(x) ? canvas.wireAt(x, y) : null;
    if (hit) return {
        link: hit.link,
        segment: hit.segment,
        pos: [hit.pos[0], hit.pos[1]]
    };
    const link = canvas.over_link_center;
    if (link?._pos && !link._markerHidden && canvas.graph?.links[link.id] === link) {
        return {
            link,
            segment: canvas.graph.getRerouteChain(link).length,
            pos: [link._pos[0], link._pos[1]]
        };
    }
    return null;
}

const editable = (ctx) => !!ctx.canvas?.graph && !ctx.canvas.read_only;

/** the reroute commands (category "reroute") */
const REROUTE_COMMANDS = [{
        id: "litegraph.reroute.straighten",
        label: "Straighten reroutes (line up with their source)",
        category: "reroute",
        mutatesGraph: true,
        when: (ctx) => editable(ctx) && targetReroutes(ctx.canvas).length > 0,
        run: ({
            canvas
        }) => canvas.graph.straightenReroutes(targetReroutes(canvas).map((r) => r.id), {
            to: rerouteSetting("StraightenTo", "source")
        }),
    },
    {
        id: "litegraph.reroute.selectChain",
        label: "Select the chains of the selected reroutes",
        category: "reroute",
        when: (ctx) => !!ctx.canvas?.graph && targetReroutes(ctx.canvas).length > 0,
        run: ({
            canvas
        }) => {
            const reroutes = targetReroutes(canvas);
            reroutes.forEach((reroute, i) => canvas.selectRerouteChain(reroute, i > 0));
            return canvas.selectedItems?.length ?? 0;
        },
    },
    {
        id: "litegraph.reroute.removeOnLinks",
        label: "Remove the reroutes on the selected links (links stay)",
        category: "reroute",
        mutatesGraph: true,
        when: (ctx) => editable(ctx) && targetLinks(ctx.canvas).length > 0,
        run: ({
            canvas
        }) => canvas.graph.unrouteLinks(targetLinks(canvas)),
    },
    {
        id: "litegraph.reroute.convertNodes",
        label: "Convert Reroute nodes to native reroutes (the selected ones, or all)",
        category: "reroute",
        mutatesGraph: true,
        when: (ctx) => editable(ctx) && ctx.canvas.graph._nodes.some((node) => node?.type === "Reroute"),
        run: ({
            canvas
        }) => {
            const selected = Object.values(canvas.selected_nodes ?? {}).filter((node) => node?.type === "Reroute");
            return canvas.graph.convertRerouteNodes(selected.length ? selected : undefined);
        },
    },
    {
        id: "litegraph.reroute.convertToNodes",
        label: "Convert the selected reroutes to Reroute nodes",
        category: "reroute",
        mutatesGraph: true,
        when: (ctx) => editable(ctx) && !!LiteGraph.registered_node_types?.Reroute && targetReroutes(ctx.canvas).length > 0,
        run: ({
            canvas
        }) => canvas.graph.convertReroutesToNodes(targetReroutes(canvas)),
    },
    {
        id: "litegraph.reroute.insert",
        label: "Insert a reroute on the wire under the pointer",
        category: "reroute",
        when: (ctx) => editable(ctx) && !ctx.canvas.linkConnector?.isConnecting,
        run: ({
            canvas
        }) => {
            const wire = wireUnderPointer(canvas);
            if (!wire) {
                canvas.showExecutionNotice?.("Point at a wire to insert a reroute", 2000);
                return null;
            }
            return canvas.insertRerouteOnWire(wire.link, wire.segment, wire.pos);
        },
    },
];

/** the ring radius, in graph units */
const ringSize = () => Math.min(20, Math.max(3, Number(rerouteSetting("RingSize", 6)) || 6));

/** where the link handle of a ring is drawn (graph units), or null */
function nubPos(canvas, reroute) {
    const flow = canvas.getRerouteFlow(reroute);
    if (!flow || flow.floating) return null;
    const r = ringSize() + 4;
    return [reroute.pos[0] + flow.dir[0] * r, reroute.pos[1] + flow.dir[1] * r];
}

/** true when a press at (x, y) is on the link handle of a hovered or selected ring */
function onNub(canvas, reroute, x, y) {
    if (!rerouteSetting("Nub", true) || rerouteSetting("Shape", "ring") !== "ring") return false;
    const pos = nubPos(canvas, reroute);
    if (!pos) return false;
    const reach = Math.max(4, 6 / (canvas.ds?.scale || 1));
    return Math.hypot(x - pos[0], y - pos[1]) <= reach && Math.hypot(x - pos[0], y - pos[1]) < Math.hypot(x - reroute.pos[0], y - reroute.pos[1]);
}

/** draws a reroute as a ring with a flow arrow (addRerouteRenderer); false: the core's dot */
function drawRing(ctx, reroute, info, canvas) {
    if (rerouteSetting("Shape", "ring") !== "ring") {
        canvas.reroute_draw_radius = 0;
        return false;
    }
    const r = ringSize();
    const nub = rerouteSetting("Nub", true);
    canvas.reroute_draw_radius = nub ? r + 7 : r + 1;
    const [x, y] = reroute.pos;
    ctx.globalAlpha = info.alpha;
    if ((canvas.ds?.scale ?? 1) < 0.5) { // far out: a plain dot
        ctx.fillStyle = info.color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        return true;
    }
    const dir = canvas.getRerouteFlow(reroute)?.dir ?? [1, 0];
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = "#1c1c1c";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = info.color;
    if (info.floating) ctx.setLineDash?.([3, 2]);
    ctx.stroke();
    ctx.setLineDash?.([]);
    // the arrow: from the output toward the input
    const px = -dir[1],
        py = dir[0];
    ctx.beginPath();
    ctx.moveTo(x + dir[0] * r * 0.6, y + dir[1] * r * 0.6);
    ctx.lineTo(x - dir[0] * r * 0.4 + px * r * 0.5, y - dir[1] * r * 0.4 + py * r * 0.5);
    ctx.lineTo(x - dir[0] * r * 0.4 - px * r * 0.5, y - dir[1] * r * 0.4 - py * r * 0.5);
    ctx.closePath();
    ctx.fillStyle = info.color;
    ctx.fill();
    if (info.active || info.hovered) {
        ctx.beginPath();
        ctx.arc(x, y, r + 2.5, 0, Math.PI * 2);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = info.active ? "#FFF" : "rgba(255,255,255,0.5)";
        ctx.stroke();
    }
    if (nub && !info.floating && (info.hovered || info.active)) {
        const pos = nubPos(canvas, reroute);
        if (pos) {
            ctx.beginPath();
            ctx.arc(pos[0], pos[1], 3, 0, Math.PI * 2);
            ctx.fillStyle = info.color;
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = "rgba(0,0,0,0.7)";
            ctx.stroke();
        }
    }
    return true;
}

/** segment directions through reroutes: tangents along the neighbours (addLinkPathDirections) */
function smoothDirections(points, info) {
    if (rerouteSetting("Tangents", "smooth") !== "smooth" || !info.router?.vectorDirs) return null;
    const tangents = info.canvas.constructor.pathTangents(points);
    const last = points.length - 2;
    return tangents.length + 1 === points.length - 1 ?
        Array.from({
            length: points.length - 1
        }, (_, k) => ({
            start: k === 0 ? info.start_dir : tangents[k - 1],
            end: k === last ? info.end_dir : [-tangents[k][0], -tangents[k][1]],
        })) :
        null;
}

/** the hovered route and the hint on a floating reroute (addOverlay) */
function drawHoverOverlay(ctx, canvas) {
    const graph = canvas.graph;
    const reroute = canvas.over_reroute;
    if (!graph || !reroute || canvas.linkConnector?.isConnecting || graph.reroutes.get(reroute.id) !== reroute) return;
    const ids = new Set(graph.getRerouteLinkIds().get(reroute.id) ?? []);
    if (ids.size && rerouteSetting("ChainHover", true)) {
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineWidth = (canvas.connections_width ?? 3) + 6;
        ctx.strokeStyle = "rgba(255,255,255,0.18)";
        for (const hit of canvas._wireHits ?? []) {
            if (!ids.has(hit.link?.id)) continue;
            ctx.beginPath();
            hit.router.path(ctx, hit.rl, 0);
            ctx.stroke();
        }
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(255,255,255,0.6)";
        const ringed = new Set();
        for (const id of ids) {
            const link = graph.links[id];
            for (const r of link ? graph.getRerouteChain(link) : []) {
                if (r === reroute || ringed.has(r.id)) continue;
                ringed.add(r.id);
                ctx.beginPath();
                ctx.arc(r.pos[0], r.pos[1], ringSize() + 3, 0, Math.PI * 2);
                ctx.stroke();
            }
        }
        ctx.restore();
    }
    if (!ids.size && rerouteSetting("FloatingHint", true) && isFloatingReroute(graph, reroute) && typeof ctx.fillText === "function") {
        const text = floatingHint();
        if (!text) return;
        const scale = canvas.ds?.scale || 1;
        ctx.save();
        ctx.translate(reroute.pos[0], reroute.pos[1] - (ringSize() + 8));
        ctx.scale(1 / scale, 1 / scale);
        ctx.font = "12px Arial";
        ctx.textAlign = "center";
        const width = (ctx.measureText?.(text)?.width ?? text.length * 6) + 12;
        ctx.fillStyle = "rgba(20,20,20,0.9)";
        ctx.fillRect(-width / 2, -18, width, 18);
        ctx.fillStyle = "#DDD";
        ctx.fillText(text, 0, -5);
        ctx.restore();
    }
}

/** the hint on a hovered floating reroute, from the settings that apply */
function floatingHint() {
    const parts = [];
    if (rerouteSetting("FloatingDrag", "connect") !== "move") parts.push("drag to connect");
    if (rerouteSetting("DropOnReroute", true)) parts.push("drop a link here");
    if (!parts.length) parts.push("Shift-drag to connect");
    return "Unconnected route: " + parts.join(", or ");
}

/** per canvas: the waypoint the last click-to-connect click dropped (a double click takes it back) */
const lastWaypointClick = new WeakMap();

/** press on a reroute (hit kind "reroute") */
function reroutePress(canvas, {
    reroute
}, e, {
    isDoubleClick
}) {
    const graph = canvas.graph;
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    if (isDoubleClick) {
        const doubleClick = rerouteSetting("DoubleClick", "select-chain");
        if (doubleClick === "none") return false;
        canvas.pointer.onDoubleClick = doubleClick === "remove" ?
            () => graph.transact("removeReroute", () => graph.removeReroute(reroute.id)) :
            () => canvas.selectRerouteChain(reroute, additive);
        return true;
    }
    if (e.altKey && rerouteSetting("AltClick", true)) {
        canvas.pointer.onClick = () => graph.transact("removeReroute", () => graph.removeReroute(reroute.id));
        return true;
    }
    // the link handle of a hovered or selected ring: a drag starts a link from the reroute's source
    if (!e.shiftKey && onNub(canvas, reroute, e.canvasX, e.canvasY) && canvas._rerouteLinkPress(reroute, e)) return true;
    // a floating chain (connected on one side only): a drag finishes its connection
    const floatingDrag = rerouteSetting("FloatingDrag", "connect");
    if (floatingDrag !== "move" && !e.shiftKey && isFloatingReroute(graph, reroute)) {
        const wholeChain = floatingDrag === "connect";
        if (!LinkConnector.rerouteEnd(reroute, graph)) return false;
        canvas.pointer.onClick = () => canvas.selectItem(reroute, additive);
        canvas.pointer.onDragStart = () => canvas._startLinkDrag(() => canvas.linkConnector.startFromReroute(reroute, graph, {
            wholeChain
        }));
        return true;
    }
    if (rerouteSetting("Drag", "move") !== "link") return false; // the core: drag moves, Shift-drag starts a link
    if (e.shiftKey) canvas._rerouteMovePress(reroute, e);
    else if (!canvas._rerouteLinkPress(reroute, e)) canvas._rerouteMovePress(reroute, e);
    return true;
}

/** true when no link runs through the reroute, only a floating chain (attached to one slot) */
function isFloatingReroute(graph, reroute) {
    if (graph.getRerouteLinkIds().get(reroute.id)?.length) return false;
    return (graph.getFloatingLinksThrough?.(reroute.id) ?? []).length > 0;
}

/** press on a wire or a link's centre marker (hit kinds "wire" and "marker") */
function wirePress(canvas, hit, e, {
    isDoubleClick
}) {
    const graph = canvas.graph;
    const link = hit.link;
    if (!graph || graph.links[link.id] !== link) return false;
    const onMarker = hit.kind === "marker";
    const segment = onMarker ? graph.getRerouteChain(link).length : hit.segment;
    const pos = onMarker ? [link._pos[0], link._pos[1]] : [hit.pos[0], hit.pos[1]];
    if (isDoubleClick) {
        if (!rerouteSetting("WireDoubleClick", true)) return false;
        canvas.pointer.onDoubleClick = () => canvas.insertRerouteOnWire(link, segment, pos);
        return true;
    }
    if (e.altKey && rerouteSetting("AltClick", true)) {
        canvas.pointer.onClick = () => graph.transact("removeLink", () => graph.removeLink(link.id));
        return true;
    }
    const wireDrag = onMarker ? rerouteSetting("MarkerDrag", "reroute") : rerouteSetting("WireDrag", "off");
    if (e.shiftKey || wireDrag === "move-input") {
        if (onMarker) return false; // the core: the marker moves the target end (a click opens the menu)
        canvas.pointer.onDragStart = () => canvas._moveLinkInputGesture(link);
        return true;
    }
    if (wireDrag === "off") return false; // the core: the wire body pans
    if (onMarker) canvas.pointer.onClick = () => canvas.showLinkMenu(link, e);
    canvas.pointer.onDragStart = () => insertRerouteDrag(canvas, link, segment, pos);
    return true;
}

/** drag start on a wire: a new reroute there follows the pointer; insert and move are one undo step */
function insertRerouteDrag(canvas, link, segment, pos) {
    const graph = canvas.graph;
    graph.beginTransaction("rerouteInsert");
    let reroute = null;
    try {
        reroute = graph.addReroute([Math.round(pos[0]), Math.round(pos[1])], link, {
            segment
        });
    } finally {
        if (!reroute && graph.isInTransaction) graph.commitTransaction();
    }
    if (!reroute) return;
    canvas.selectItem(reroute);
    canvas._dragRerouteGesture(reroute); // its onDragStart is past: the transaction above holds the move
    const pointer = canvas.pointer;
    const finish = pointer.finally;
    pointer.finally = (event) => {
        try {
            finish?.(event);
        } finally {
            if (graph.isInTransaction) graph.commitTransaction();
        }
    };
}

/** a dragged link over a reroute: what a drop would do (LinkConnector.planRerouteDrop) */
const rerouteDropTarget = {
    hover(hit, connector, canvas) {
        if (hit.kind !== "reroute" || !rerouteSetting("DropOnReroute", true) || connector.waypoints?.includes(hit.reroute)) return null;
        const previous = canvas._linkDropTarget?.state;
        if (previous?.reroute === hit.reroute) return previous;
        const {
            ok,
            reason,
            count
        } = connector.planRerouteDrop(hit.reroute, canvas.graph);
        return {
            reroute: hit.reroute,
            ok,
            reason,
            count
        };
    },
    drop(hit, connector, e, canvas) {
        if (!rerouteDropTarget.hover(hit, connector, canvas)) return false;
        const result = connector.dropOnReroute(hit.reroute, canvas.graph);
        if (!result && connector.lastRefusal) canvas.showExecutionNotice?.(connector.lastRefusal, 2500);
        return true;
    },
    draw(ctx, drop, canvas) {
        if (canvas.graph?.reroutes.get(drop.reroute.id) !== drop.reroute) return;
        const [x, y] = drop.reroute.pos;
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(11, ringSize() + 5), 0, Math.PI * 2);
        ctx.lineWidth = 2;
        ctx.strokeStyle = drop.ok ? "#FFF" : "#E66";
        ctx.setLineDash?.(drop.ok ? [] : [3, 3]);
        ctx.stroke();
        ctx.setLineDash?.([]);
        if (drop.reason) {
            ctx.font = "12px Arial";
            ctx.textAlign = "center";
            ctx.fillStyle = drop.ok ? "#EEE" : "#E88";
            ctx.fillText(drop.reason, x, y - 17);
        }
        ctx.restore();
    },
};

/** the waypoint key while a link is dragged */
function waypointKey(canvas, e) {
    if (!rerouteSetting("Waypoints", true) || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (!matchesKeySetting(e, rerouteSetting("WaypointKey", "r"))) return false;
    if (!e.repeat) canvas.addLinkWaypoint();
    return true;
}

/** click-to-connect: a click on empty canvas (or a wire, or a group) drops a waypoint */
function waypointClick(canvas, e, hit, connector, {
    isDoubleClick
}) {
    if (isDoubleClick) {
        // the double click's first click dropped a waypoint here: it ends the link instead
        const last = connector.waypoints.at(-1);
        if (last && last === lastWaypointClick.get(canvas)) connector.removeLastWaypoint();
        lastWaypointClick.delete(canvas);
        return false;
    }
    if (!rerouteSetting("Waypoints", true) || rerouteSetting("ClickToConnectClick", "waypoint") !== "waypoint") return false;
    if (hit.kind === "slot" || hit.kind === "node") return false;
    if (hit.kind === "reroute" && !connector.waypoints.includes(hit.reroute)) return false;
    if (hit.kind === "reroute") return true; // on one of its own waypoints: nothing to add
    const reroute = canvas.addLinkWaypoint([e.canvasX, e.canvasY]);
    if (reroute) lastWaypointClick.set(canvas, reroute);
    return !!reroute;
}

/** a right click on a wire: the link menu, with "Add reroute here" */
function wireMenu(canvas, hit, event) {
    if (hit.kind !== "wire" || !rerouteSetting("WireMenu", true)) return false;
    canvas.showLinkMenu(hit.link, event, {
        segment: hit.segment,
        pos: hit.pos
    });
    return true;
}

/** a link released on empty space whose release UI is done: a node connected from it takes the route */
function releaseRoute(canvas, dropped, added) {
    return rerouteSetting("MenuNodeRoute", true) ? added : [];
}

/** NodeOnWire insert: a single unlinked node released over a wire goes into that link */
function nodeOnWire(canvas, node, e) {
    if (rerouteSetting("NodeOnWire", "off") !== "insert" || !node || canvas.read_only || !e) return false;
    if (Object.keys(canvas.selected_nodes ?? {}).length > 1) return false;
    const hit = canvas.wireAt(e.canvasX, e.canvasY);
    if (!hit || hit.link.origin_id === node.id || hit.link.target_id === node.id) return false;
    return canvas._insertNodeOnLink(hit.link, node);
}

/** "Add reroute here" in a release menu: a reroute at the drop point, kept as a floating chain */
function addReleaseReroute(canvas, dropped, e) {
    const graph = canvas.graph;
    if (!graph || canvas.read_only || dropped?.node?.graph !== graph || !Number.isFinite(e?.canvasX)) return null;
    const add = () => LinkConnector.addRerouteToDropped(graph, dropped, [e.canvasX, e.canvasY]);
    // a held move (or held waypoints) is still the open transaction: same undo step
    const reroute = dropped.held && !dropped.held.settled && graph.isInTransaction ? add() : graph.transact("rerouteAdd", add);
    canvas.setDirty(true, true);
    return reroute;
}

export const reroutesExtension = {
    name: "litegraph.reroutes",
    label: "Reroute editing",
    description: "Advanced reroute and wire editing: drag and double-click modes, drops on reroutes, reroutes added along a wire, waypoints while dragging a link, Add reroute here, node on wire, Shift+Delete with links. Off: reroutes still load, save and draw, a drag moves them, Shift-drag starts a link, and the link's centre marker opens its menu.",
    toggleable: true,
    settings: REROUTE_SETTINGS,
    commands: [{
        id: "litegraph.edit.deleteWithLinks",
        label: "Delete selection, with the links through selected reroutes",
        category: "edit",
        when: (ctx) => !!ctx.canvas?.graph && !ctx.canvas.read_only,
        run: ({
            canvas
        }) => canvas.deleteSelected({
            withLinks: true
        }),
    }, ...REROUTE_COMMANDS],
    keybindings: [{
            combo: "shift+delete",
            commandId: "litegraph.edit.deleteWithLinks"
        },
        {
            combo: "q",
            commandId: "litegraph.reroute.straighten"
        },
        {
            combo: "r",
            commandId: "litegraph.reroute.insert"
        },
    ],
    menus: {
        // the link menu opened at a point of the wire
        link: (ctx) => {
            if (ctx.at?.reroute) return []; // reroute entries: the "reroute" location below
            return ctx.at?.pos && ctx.link && rerouteSetting("WireMenu", true) ? [{
                content: "Add reroute here",
                callback: () => ctx.canvas.insertRerouteOnWire(ctx.link, ctx.at.segment, ctx.at.pos),
            }] : [];
        },
        // the menu of a reroute (right click on it), once even when several links share it
        reroute: (ctx) => {
            const graph = ctx.canvas?.graph;
            return graph && ctx.reroute && !ctx.canvas.read_only ? [{
                content: "Straighten reroute (Q)",
                callback: () => graph.transact("litegraph.reroute.straighten", () =>
                    graph.straightenReroutes([ctx.reroute.id], {
                        to: rerouteSetting("StraightenTo", "source")
                    })),
            }, {
                content: "Convert to a Reroute node",
                tooltip: "A legacy pass-through node, as ComfyUI's Reroute node",
                disabled: !LiteGraph.registered_node_types?.Reroute,
                callback: () => graph.transact("litegraph.reroute.convertToNodes", () => graph.convertReroutesToNodes([ctx.reroute])),
            }] : [];
        },
        // the menus of a link released on empty space
        "link-release": (ctx) => (ctx.dropped && rerouteSetting("ReleaseMenuReroute", true) ? [{
            content: "Add reroute here",
            callback: () => addReleaseReroute(ctx.canvas, ctx.dropped, ctx.event),
        }] : []),
    },
    setup(ctx) {
        // the reroute looks by drawing quality level (LiteGraph.Canvas.Quality)
        const removeQuality = LiteGraph.addQualityOptions?.({
            [ID + "Shape"]: {
                low: "dot",
                high: "ring"
            },
            [ID + "Tangents"]: {
                low: "horizontal",
                high: "smooth"
            },
            [ID + "ChainHover"]: {
                low: false,
                high: true
            },
            [ID + "Nub"]: {
                low: false,
                high: true
            },
        });
        ctx.onCanvas((canvas, scope) => {
            scope.addDisposer(canvas.addPressHandler("reroute", (hit, e, info) => reroutePress(canvas, hit, e, info)));
            scope.addDisposer(canvas.addPressHandler("wire", (hit, e, info) => wirePress(canvas, hit, e, info)));
            scope.addDisposer(canvas.addPressHandler("marker", (hit, e, info) => wirePress(canvas, hit, e, info)));
            scope.addDisposer(canvas.addLinkDropTarget(rerouteDropTarget));
            scope.addDisposer(canvas.addLinkDragKeyHandler((e) => waypointKey(canvas, e)));
            scope.addDisposer(canvas.addClickConnectHandler((e, hit, connector, info) => waypointClick(canvas, e, hit, connector, info)));
            scope.addDisposer(canvas.addContextMenuHandler((hit, event) => wireMenu(canvas, hit, event)));
            scope.addDisposer(canvas.addReleaseSettler((dropped, added) => releaseRoute(canvas, dropped, added)));
            scope.addDisposer(canvas.addNodeDragEndHandler((node, e) => nodeOnWire(canvas, node, e)));
            scope.addDisposer(canvas.addRerouteRenderer((c, reroute, info) => drawRing(c, reroute, info, canvas)));
            scope.addDisposer(canvas.addLinkPathDirections(smoothDirections));
            scope.addDisposer(canvas.addOverlay(drawHoverOverlay));
            scope.addDisposer(() => {
                canvas.reroute_draw_radius = 0;
                canvas.setDirty?.(true, true);
            });
        });
        return removeQuality;
    },
};

/** Registers the extension once (the full bundles and both editors load it). */
export function registerExtension_reroutes(graphcanvas) {
    if (!LiteGraph.extensions?.has(reroutesExtension.name)) LiteGraph.registerExtension(reroutesExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}


// Only presentation intent belongs to the graph. Every view owns its reveal switch and hit areas.
const linkToolViews = new WeakMap();

function outputAlias(output) {
    return typeof output?.linkName === "string" ? output.linkName.trim() : "";
}

function wireCaption(graph, link) {
    return link.label ?? outputAlias(graph.getNodeById(link.origin_id)?.outputs?.[link.origin_slot]);
}

/** once per frame: whether any wire is hidden, named or selected, so the link style has work */
function hasStyledLinks(canvas) {
    const graph = canvas.graph;
    if (!graph) return false;
    if (canvas.selectedItems?.some((item) => item instanceof LiteGraph.LLink)) return true;
    for (const id in graph.links) {
        const link = graph.links[id];
        if (link && (link.hidden || link.label != null)) return true;
    }
    for (const node of graph._nodes) {
        for (const output of node.outputs ?? []) {
            if (output?.links?.length && outputAlias(output)) return true;
        }
    }
    return false;
}

function editableLinkView(canvas, view, graph) {
    return view && linkToolViews.get(canvas) === view && canvas.graph === graph && !canvas.read_only && !canvas.live_mode;
}

function namedSources(graph) {
    const sources = [];
    for (const node of graph._nodes) {
        node.outputs?.forEach((output, index) => {
            const name = outputAlias(output);
            if (name) sources.push({
                node,
                output,
                index,
                name
            });
        });
    }
    return sources.sort((a, b) => a.name.localeCompare(b.name));
}

function sourceTitle({
    node,
    output,
    index,
    name
}) {
    return LiteGraph.LGraphCanvas.escapeHTML(name + " · " + (node.title || node.type) + " #" + node.id +
        " · " + (output.label || output.name || "out") + " [" + index + "]");
}

function currentSource(graph, {
    node,
    output,
    index,
    name
}) {
    return graph.getNodeById(node.id) === node && node.outputs?.[index] === output && outputAlias(output) === name;
}

function canBindOutput(source, target, input, count = 1) {
    const {
        node,
        output
    } = source;
    if (!input || node === target || !LiteGraph.isValidConnection(output.type, input.type)) return false;
    return output.type !== LiteGraph.EVENT || LiteGraph.allow_multi_output_for_events ||
        (output.links?.length ?? 0) + count <= 1;
}

// Ordinary typed links remain authoritative. Names never trigger a lookup during execution.
function bindOutput(source, target, index, previous) {
    const link = source.node.connect(source.index, target, index, {
        fixedInput: true
    });
    if (!link) return null;
    if (previous) {
        Object.assign(link, LiteGraph.LLink.presentation(previous));
        if (previous.parentId != null) link.parentId = previous.parentId;
    } else link.hidden = true;
    return link;
}

function inputBindings(canvas, target, index) {
    const graph = canvas.graph,
        view = linkToolViews.get(canvas);
    const input = target?.inputs?.[index];
    if (!input) return [];
    const previous = input.link == null ? null : graph.links[input.link];
    const valid = source => editableLinkView(canvas, view, graph) && currentSource(graph, source) &&
        graph.getNodeById(target.id) === target && target.inputs?.[index] === input &&
        (previous ? graph.links[input.link] === previous : input.link == null) && canBindOutput(source, target, input) &&
        !(previous?.origin_id === source.node.id && previous.origin_slot === source.index);
    const options = namedSources(graph).filter(valid).map(source => ({
        content: sourceTitle(source),
        callback: () => {
            if (!valid(source)) return;
            const bound = graph.transact("bindNamedOutput", () => graph._withoutFloatingLinks(() =>
                bindOutput(source, target, index, previous)));
            if (!bound) canvas.showExecutionNotice("The node refused the connection. The input is unchanged.");
        },
    }));
    return options.length ? [{
        content: previous ? "Rebind to named output…" : "Connect by name…",
        has_submenu: true,
        submenu: {
            options
        }
    }] : [];
}

function outputBindings(canvas, node, index) {
    const graph = canvas.graph,
        view = linkToolViews.get(canvas);
    const output = node.outputs[index];
    const name = outputAlias(output);
    const destination = {
        node,
        output,
        index,
        name
    };
    const valid = () => editableLinkView(canvas, view, graph) && currentSource(graph, destination);
    const items = [{
        content: name ? "Rename output binding…" : "Name output…",
        callback: (_value, _options, event) => {
            if (!valid()) return;
            view.dialog = canvas.prompt("Output name", name, text => {
                const next = text.trim();
                if (!valid() || next === name) return;
                graph.transact("nameOutput", () => {
                    if (next) output.linkName = next;
                    else delete output.linkName;
                    graph.onGraphChanged({
                        action: "nameOutput"
                    });
                    graph.setDirtyCanvas(true, true);
                });
            }, event);
        },
    }];
    if (name) return items; // never overwrite an existing name
    const options = [];
    for (const source of namedSources(graph)) {
        const links = (source.output.links ?? []).map(id => graph.links[id]);
        const consumers = links.map(link => graph.getNodeById(link?.target_id));
        const allowed = () => valid() && currentSource(graph, source) &&
            (source.output.links?.length ?? 0) === links.length &&
            links.every((link, i) => link && graph.links[link.id] === link &&
                source.output.links.includes(link.id) && consumers[i]?.inputs?.[link.target_slot]?.link === link.id &&
                canBindOutput(destination, consumers[i], consumers[i].inputs[link.target_slot], links.length));
        if (!allowed()) continue;
        options.push({
            content: sourceTitle(source) + " · " + links.length + " links",
            callback: () => {
                if (!allowed() || graph.isInTransaction) return;
                const refused = new Error("Output change refused");
                try {
                    graph.transact("moveNamedOutput", () => graph._withoutFloatingLinks(() => {
                        for (const [i, link] of links.entries()) {
                            if (!bindOutput(destination, consumers[i], link.target_slot, link)) throw refused;
                        }
                        delete source.output.linkName;
                        output.linkName = source.name;
                        graph.onGraphChanged({
                            action: "moveNamedOutput"
                        });
                        graph.setDirtyCanvas(true, true);
                    }), {
                        rollback: true
                    });
                } catch (error) {
                    if (error !== refused) throw error;
                    canvas.showExecutionNotice("A node refused the connection. No links moved.");
                }
            },
        });
    }
    if (options.length) items.push({
        content: "Move name and all links here…",
        has_submenu: true,
        submenu: {
            options
        }
    });
    return items;
}

function selectedWires(canvas) {
    return (canvas?.selectedItems ?? []).filter(item => canvas.graph?.links[item.id] === item);
}

function selectWireBox(canvas, rect, event) {
    if (canvas.live_mode || canvas.read_only) return false;
    const [x, y, w, h] = rect;
    if (Math.max(w, h) * canvas.ds.scale <= 4) {
        const hit = canvas.hitTest(x, y);
        if (hit.kind !== "wire" && hit.kind !== "marker") return false;
        if (canvas.isItemSelected(hit.link)) canvas.deselectItem(hit.link);
        else canvas.selectItem(hit.link, true);
        return true;
    }
    if (!event.altKey) return false;
    const links = canvas.linksInRectangle(rect);
    if (!event.shiftKey) canvas.deselectAllNodes();
    for (const link of links) canvas.selectItem(link, true);
    canvas.setDirty(true, true);
    return true;
}

const wireActions = [
    ["hide", "Hide selected links", link => !link.hidden],
    ["show", "Show selected links", link => link.hidden],
    ["delete", "Delete selected links", () => true],
].map(([action, label, test]) => ({
    id: "litegraph.links." + action,
    category: "link",
    label,
    when: ({
        canvas
    }) => linkToolViews.has(canvas) && !canvas.read_only && !canvas.live_mode && selectedWires(canvas).some(test),
    run({
        canvas
    }) {
        const graph = canvas.graph;
        const links = selectedWires(canvas).filter(test);
        graph.transact(action + "Links", () => {
            if (action === "delete") {
                graph._withoutFloatingLinks(() => {
                    for (const link of links)
                        if (graph.links[link.id] === link) graph.removeLink(link.id);
                });
            } else {
                for (const link of links) graph.setLinkPresentation(link, {
                    hidden: action === "hide" ? true : null
                });
            }
        });
        return links.length;
    },
}));

function wireActionMenu(canvas) {
    if (!selectedWires(canvas).length) return [];
    return wireActions.map(({
        id
    }) => ({
        command: id
    }));
}

function linkToolMenu({
    canvas,
    link
}) {
    const view = linkToolViews.get(canvas);
    if (!view || !link || canvas.read_only || canvas.live_mode || canvas.graph?.links[link.id] !== link) return [];
    const graph = canvas.graph;
    const current = () => editableLinkView(canvas, view, graph) && graph.links[link.id] === link;
    return [{
            content: link.label ? "Rename link…" : "Name link…",
            callback: (_value, _options, event) => {
                if (!current()) return;
                view.dialog = canvas.prompt("Link name", link.label ?? "", (text) => {
                    if (current()) graph.setLinkPresentation(link, {
                        label: text.trim() || null
                    });
                }, event);
            }
        },
        ...inputBindings(canvas, graph.getNodeById(link.target_id), link.target_slot),
        {
            content: canvas.isItemSelected(link) ? "Deselect link" : "Select link",
            callback: () => {
                if (!current()) return;
                if (canvas.isItemSelected(link)) canvas.deselectItem(link);
                else canvas.selectItem(link, true);
            }
        },
        ...wireActionMenu(canvas),
        {
            content: link.hidden ? "Show link" : "Hide link",
            callback: () => {
                if (current()) graph.setLinkPresentation(link, {
                    hidden: link.hidden ? null : true
                });
            }
        },
    ];
}

function linkToolChoices(canvas, links) {
    const graph = canvas.graph;
    const endpoint = (id, side, index) => {
        const node = graph.getNodeById(id);
        const slot = node?.[side]?.[index];
        return (node?.title || node?.type || "?") + " #" + id + " · " + (slot?.label || slot?.name || index);
    };
    return links.map(link => {
        const caption = wireCaption(graph, link);
        const from = endpoint(link.origin_id, "outputs", link.origin_slot);
        const to = endpoint(link.target_id, "inputs", link.target_slot);
        return {
            content: LiteGraph.LGraphCanvas.escapeHTML((caption ? caption + " · " : "") + from + " → " + to),
            has_submenu: true,
            // Only build the chosen endpoint menu. Each menu looks up compatible outputs.
            submenu: {
                get options() {
                    return canvas.graph === graph && graph.links[link.id] === link && !canvas.read_only ?
                        canvas.getLinkMenuOptions(link) : [];
                }
            },
        };
    });
}

/** One badge per socket. Fan-out uses a single count and a chooser instead of overlapping labels. */
function drawLinkToolBadges(canvas, ctx, view) {
    view.badges = [];
    if (!canvas.graph || canvas.revealHiddenLinks || canvas.live_mode) return;
    const sockets = new Map();
    const add = (link, input) => {
        const node = canvas.graph.getNodeById(input ? link.target_id : link.origin_id);
        const slot = input ? link.target_slot : link.origin_slot;
        const key = input ? node?.inputs?.[slot] : node?.outputs?.[slot];
        if (!key) return;
        if (!sockets.has(key)) sockets.set(key, {
            node,
            input,
            slot,
            links: []
        });
        sockets.get(key).links.push(link);
    };
    for (const id in canvas.graph.links) {
        const link = canvas.graph.links[id];
        if (!link?.hidden) continue;
        add(link, false);
        add(link, true);
    }
    if (!sockets.size) return;
    ctx.save();
    try {
        ctx.font = "bold 11px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (const {
                node,
                input,
                slot,
                links
            }
            of sockets.values()) {
            const [x, anchorY] = node.getConnectionPos(input, slot);
            const first = links[0];
            const common = wireCaption(canvas.graph, first);
            const name = links.every(l => wireCaption(canvas.graph, l) === common) ? common : null;
            const caption = name ? (name.length > 18 ? name.slice(0, 17) + "…" : name) : "#" + first.id;
            const text = links.length === 1 ? caption : (name ? caption + " · " : "") + links.length + " links";
            const width = Math.min(155, ctx.measureText(text).width + 16);
            const dir = node.getSlotDir(input, slot);
            const vertical = dir === LiteGraph.UP || dir === LiteGraph.DOWN;
            const y = anchorY + (vertical ? (dir === LiteGraph.UP ? -18 : 18) : 0);
            const left = vertical ? x - width / 2 : dir === LiteGraph.LEFT ? x - 10 - width : x + 10;
            ctx.fillStyle = "#183548";
            ctx.strokeStyle = links.some(l => canvas.isItemSelected(l)) ? "#ffd266" : "#77bfd9";
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(left, y - 8, width, 16, 5);
            else ctx.rect(left, y - 8, width, 16);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#e3f7ff";
            ctx.fillText(text, left + width / 2, y, width - 8);
            view.badges.push({
                left,
                y,
                width,
                links
            });
        }
    } finally {
        ctx.restore();
    }
}

export const linkToolsExtension = {
    name: "litegraph.link_tools",
    label: "Link tools",
    description: "Name outputs and connect inputs by name from socket menus. Ctrl-click wires or Ctrl+Alt-drag to select them. Click a badge to inspect hidden wires. Alt+L temporarily reveals them. Switching off preserves connections, names and visibility.",
    toggleable: true,
    commands: [...wireActions, {
        id: "litegraph.links.reveal",
        category: "view",
        label: ({
            canvas
        }) => canvas?.revealHiddenLinks ? "Restore hidden links" : "Reveal hidden links",
        when: ({
            canvas
        }) => !!canvas?.graph && linkToolViews.has(canvas),
        run({
            canvas
        }) {
            const view = linkToolViews.get(canvas);
            canvas.revealHiddenLinks = !canvas.revealHiddenLinks;
            view.badges = [];
            canvas.setDirty(true, true);
            return canvas.revealHiddenLinks;
        },
    }],
    keybindings: [{
        combo: "alt+l",
        commandId: "litegraph.links.reveal"
    }],
    menus: {
        link: linkToolMenu,
        slot: ({
            canvas,
            node,
            slot
        }) => {
            if (!slot || !node || !editableLinkView(canvas, linkToolViews.get(canvas), node.graph)) return [];
            return slot.output ? outputBindings(canvas, node, slot.slot) : inputBindings(canvas, node, slot.slot);
        },
        canvas: ({
            canvas
        }) => {
            if (!canvas?.graph) return [];
            const entries = [{
                command: "litegraph.links.reveal"
            }];
            const selected = selectedWires(canvas);
            if (selected.length && !canvas.read_only) {
                entries.push({
                    content: "Selected links (" + selected.length + ")",
                    has_submenu: true,
                    submenu: {
                        options: linkToolChoices(canvas, selected)
                    }
                }, ...wireActionMenu(canvas));
            }
            const links = Object.values(canvas.graph.links).filter(l => l && (l.hidden || wireCaption(canvas.graph, l)));
            if (links.length && !canvas.read_only) entries.push({
                content: "Named and hidden links…",
                has_submenu: true,
                submenu: {
                    options: linkToolChoices(canvas, links)
                },
            });
            return entries;
        },
    },
    setup(ctx) {
        ctx.onCanvas((canvas, scope) => {
            const view = {
                badges: [],
                dialog: null
            };
            linkToolViews.set(canvas, view);
            let offRemoved, offConfigured;
            const reset = () => {
                offRemoved?.();
                offConfigured?.();
                for (const item of canvas.selectedItems ?? []) {
                    if (item instanceof LiteGraph.LLink) canvas.deselectItem(item);
                }
                view.badges = [];
                canvas.revealHiddenLinks = false;
                if (view.dialog && canvas.prompt_box === view.dialog) view.dialog.close();
                view.dialog = null;
            };
            scope.addDisposer(() => {
                reset();
                linkToolViews.delete(canvas);
                canvas.setDirty(true, true);
            });
            const attach = () => {
                reset();
                offConfigured = canvas.graph?.events?.on("configured", () => {
                    for (const item of canvas.selectedItems) {
                        if (item instanceof LiteGraph.LLink && canvas.graph.links[item.id] !== item) canvas.deselectItem(item);
                    }
                });
                offRemoved = canvas.graph?.events?.on("link-removed", ({
                    detail
                }) => {
                    if (canvas.isItemSelected(detail.link)) canvas.deselectItem(detail.link);
                });
            };
            attach();
            scope.onEvent("canvas-graph-changed", attach);
            scope.addDisposer(canvas.addBoxSelectionHandler((rect, e) => selectWireBox(canvas, rect, e)));
            scope.addDisposer(canvas.addLinkStyle(({
                link
            }) => {
                if (link?.hidden && !canvas.revealHiddenLinks) return {
                    visible: false
                };
                if (!link) return null;
                const label = wireCaption(canvas.graph, link);
                const style = label ? {
                    label
                } : null;
                return canvas.isItemSelected(link) ? {
                    ...style,
                    color: "#ffd266",
                    width: 5
                } : style;
            }, {
                active: () => hasStyledLinks(canvas)
            }));
            scope.addDisposer(canvas.addOverlay(ctx => drawLinkToolBadges(canvas, ctx, view)));
            scope.addDisposer(canvas.addPressHandler("overlay", ({
                pos: [x, y]
            }, event) => {
                const badge = view.badges.find(b => x >= b.left && x <= b.left + b.width && Math.abs(y - b.y) <= 8);
                if (!badge || canvas.read_only || canvas.live_mode) return false;
                canvas.pointer.onClick = () => {
                    if (linkToolViews.get(canvas) !== view) return;
                    const links = badge.links.filter(l => l.hidden && canvas.graph?.links[l.id] === l);
                    if (links.length === 1) canvas.showLinkMenu(links[0], event);
                    else if (links.length) LiteGraph.ContextMenu(linkToolChoices(canvas, links), {
                        event,
                        title: "Hidden links"
                    }, canvas.getCanvasWindow());
                };
                return true;
            }));
        });
    },
};

export function registerExtension_linkTools(graphcanvas) {
    if (!LiteGraph.extensions?.has(linkToolsExtension.name)) LiteGraph.registerExtension(linkToolsExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}


/**
 * The graph's own mode on the canvas: a chip at the top left with the document's execution model
 * (`ancestors`, `step`, ...) and whether the graph runs. Clicking it opens a menu to switch the model
 * (one undo step, graph.setExecutionModel) or to start and stop the graph.
 * Shown when the setting LiteGraph.Canvas.GraphStatus is on (off by default; the Editor turns it on).
 */

export const GRAPH_STATUS_SETTING = "LiteGraph.Canvas.GraphStatus";

const GRAPH_STATUS_PAD = 8;
const GRAPH_STATUS_HEIGHT = 22;

const graphStatusRoot = (canvas) => canvas?.graph?.rootGraph ?? canvas?.graph ?? null;
const graphStatusRunning = (graph) => graph?.status === (graph?.constructor?.STATUS_RUNNING ?? 2);

/** the chip's text: the model title (or name) */
export function graphStatusLabel(graph) {
    if (graph?.getExecutionBlockReason()) return "Execution paused";
    const engine = LiteGraph.ExecutionEngine;
    const name = engine?.modelNameFor(graph) ?? "legacy";
    const model = engine?.getModel(name);
    return (model?.title ?? name) + (graph?.paused ? " (paused)" : "");
}

function graphStatusEnabled() {
    try {
        return !!LiteGraph.settings?.get(GRAPH_STATUS_SETTING);
    } catch {
        return false;
    }
}

/** draws the chip in screen space and remembers where it is (canvas._graph_status_rect) */
export function drawGraphStatus(canvas, ctx) {
    canvas._graph_status_rect = null;
    const graph = graphStatusRoot(canvas);
    if (!graph || !graphStatusEnabled()) return;
    const running = graphStatusRunning(graph),
        color = graph.paused ? "#fc6" : "#5c5";
    const text = graphStatusLabel(graph);
    ctx.save();
    ctx.font = "12px Arial";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const width = (ctx.measureText?.(text)?.width ?? text.length * 6) + GRAPH_STATUS_PAD * 2 + 14;
    // below the subgraph breadcrumb when there is one
    const x = 10;
    const y = canvas._graph_stack?.length ? 56 : 10;
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = "#222";
    ctx.strokeStyle = running ? color : "#555";
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, width, GRAPH_STATUS_HEIGHT, 6);
    else ctx.rect(x, y, width, GRAPH_STATUS_HEIGHT);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = running ? color : "#888";
    ctx.beginPath();
    ctx.arc(x + GRAPH_STATUS_PAD + 4, y + GRAPH_STATUS_HEIGHT * 0.5, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ddd";
    ctx.fillText(text, x + GRAPH_STATUS_PAD + 14, y + GRAPH_STATUS_HEIGHT * 0.5 + 1);
    ctx.restore();
    canvas._graph_status_rect = [x, y, width, GRAPH_STATUS_HEIGHT];
}

/** the menu the chip opens: the models (current one checked), then Start, or Pause and Stop */
export function graphStatusMenu(canvas) {
    const graph = graphStatusRoot(canvas);
    const engine = LiteGraph.ExecutionEngine;
    if (!graph || !engine) return [];
    const blocked = graph.getExecutionBlockReason();
    const current = blocked ? graph.config.execution : engine.modelNameFor(graph);
    const items = engine.listModels().map((model) => ({
        content: `${model.name === current ? "✓ " : ""}${model.title ?? model.name}`,
        callback: () => {
            if (model.name !== current) graph.setExecutionModel(model.name);
            canvas.setDirty(true, true);
        },
    }));
    if (graphStatusRunning(graph)) {
        const {
            paused
        } = graph;
        items.push(null, {
            content: paused ? "Resume" : "Pause",
            callback: () => {
                paused ? graph.resume() : graph.pause();
                canvas.setDirty(true, true);
            }
        });
    } else items.push(null);
    items.push(graphStatusRunning(graph) ?
        {
            content: "Stop",
            callback: () => {
                graph.stop();
                canvas.setDirty(true, true);
            }
        } :
        {
            content: "Start",
            disabled: !!blocked,
            callback: () => {
                graph.start();
                canvas.setDirty(true, true);
            }
        });
    return items;
}

/** true when a canvas-relative CSS position is on the chip */
export function isOverGraphStatus(canvas, x, y) {
    const rect = canvas?._graph_status_rect;
    return !!rect && x >= rect[0] && x <= rect[0] + rect[2] && y >= rect[1] && y <= rect[1] + rect[3];
}

export const graphStatusExtension = {
    name: "litegraph.graph_status",
    label: "Graph Status",
    description: "A chip at the top left of the canvas shows the document's execution model and whether the graph runs; click it to switch the model or start and stop. Off: no chip (setting Canvas / Graph Status hides it too).",
    toggleable: true,
    setup(ctx) {
        // the Editor may have defined it first, with its own default
        if (!ctx.host.settings?.has?.(GRAPH_STATUS_SETTING)) {
            ctx.settings.define({
                id: GRAPH_STATUS_SETTING,
                name: "Show the graph's execution model and run state on the canvas",
                default: false,
                tooltip: "The chip at the top left: the execution model and whether the graph runs; click it to switch the model or to start and stop. Off: hidden (the Editor turns it on by default)."
            });
        }
        ctx.onGraph((graph, scope) => {
            for (const event of ["execution-model-changed", "graph-paused", "graph-resumed"]) scope.onEvent(event, () => {
                for (const canvas of ctx.host.extensions.canvases) {
                    if (graphStatusRoot(canvas) === graph) canvas.setDirty(true, true);
                }
            });
        });
        ctx.onCanvas((canvas, canvasCtx) => {
            let menu;
            const clear = () => {
                menu?.close();
                menu = null;
                canvas._graph_status_rect = null;
            };
            canvasCtx.onEvent("canvas-graph-changed", clear);
            canvasCtx.on("onDrawOverlay", (_info, c2d) => drawGraphStatus(canvas, c2d));
            canvasCtx.on("onMouse", (_info, e) => {
                if (!graphStatusEnabled() || (e?.button !== undefined && e.button !== 0)) return undefined;
                const [x, y] = canvas.last_mouse_position ?? [];
                if (!isOverGraphStatus(canvas, x, y)) return undefined;
                menu?.close();
                menu = LiteGraph.ContextMenu(graphStatusMenu(canvas), {
                    event: e,
                    title: "Execution model"
                });
                return false; // handled: the canvas does not start a gesture
            });
            return clear;
        });
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_graphStatus(graphcanvas) {
    if (!LiteGraph.extensions?.has(graphStatusExtension.name)) LiteGraph.registerExtension(graphStatusExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}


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
    if (pinnedNode(item)) return false;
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
const SELECTION_FIELDS = [{
        id: "mode",
        label: "Mode",
        kinds: ["node"],
        info: (nodes) => ({
            type: "enum",
            tooltip: "When the nodes run",
            values: LiteGraph.NODE_MODES.filter((_, mode) => nodes.every((node) => LiteGraph.getValidNodeModes(node).includes(mode))),
        }),
        get: (node) => LiteGraph.NODE_MODES[node.mode],
        set: (node, value) => node.changeMode(LiteGraph.NODE_MODES.indexOf(value)),
    },
    {
        id: "color",
        label: "Color",
        kinds: ["node", "group"],
        info: () => ({
            editor: "nodecolor",
            tooltip: "A colour from the canvas palette, for nodes and groups"
        }),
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
        id: "shape",
        label: "Shape",
        kinds: ["node"],
        info: () => ({
            type: "enum",
            values: LiteGraph.VALID_SHAPES,
            tooltip: "The nodes' outline"
        }),
        get: (node) => PanelBuilder.shapeName(node),
        set: (node, value) => {
            node.shape = value;
        },
    },
    {
        id: "collapsed",
        label: "Collapsed",
        kinds: ["node"],
        info: () => ({
            type: "boolean",
            tooltip: "Show only the title bar"
        }),
        get: (node) => !!node.flags?.collapsed,
        set: (node) => {
            node.collapse(true);
        },
    },
    {
        id: "pinned",
        label: "Pinned",
        kinds: ["node"],
        info: () => ({
            type: "boolean",
            tooltip: "Pinned nodes cannot be moved or resized"
        }),
        get: pinnedNode,
        set: (node, value) => {
            node.pin(value);
        },
    },
    {
        id: "font_size",
        label: "Font size",
        kinds: ["group"],
        info: () => ({
            type: "number",
            min: 4,
            max: 256,
            step: 1,
            precision: 0,
            tooltip: "Group title size in graph units"
        }),
        get: (group) => group.font_size,
        set: (group, value) => {
            group.font_size = value;
        },
    },
    ...["X", "Y"].map((label, axis) => ({
        id: label.toLowerCase(),
        label,
        kinds: ["node", "group", "reroute"],
        section: "Position and size",
        info: () => ({
            type: "number",
            precision: 0,
            step: 1,
            tooltip: `${axis ? "Top" : "Left"} edge in graph units; one value lines the items up. Groups take their contents along; pinned nodes stay.`
        }),
        get: (item) => item.pos[axis],
        set: (item, value) => moveSelectionItem(item, axis, value),
    })),
    ...["Width", "Height"].map((label, axis) => ({
        id: label.toLowerCase(),
        label,
        kinds: ["node", "group"],
        section: "Position and size",
        info: () => ({
            type: "number",
            min: 1,
            precision: 0,
            step: 1,
            tooltip: `${label} in graph units; a node keeps its own smallest size`
        }),
        get: (item) => item.size[axis],
        set(item, value) {
            if (pinnedNode(item) || item.resizable === false) return false;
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
        return {
            ...info,
            type: info.type ?? (value !== null && typeof value === "object" ? "json" : typeof value)
        };
    };
    const names = Object.keys(owners[0].properties ?? {}).filter((name) => owners.every((item) => Object.hasOwn(item.properties ?? {}, name)));
    return names.flatMap((name) => {
        const infos = owners.map((item) => infoOf(item, name));
        if (infos.some((info) => info.hidden || info.type !== infos[0].type)) return [];
        const linked = owners.some((item) => item.inputs && PanelBuilder.linkedPropertyInput(item, name));
        const readonly = linked || infos.some((info) => info.readonly);
        return [{
            id: name,
            label: infos[0].label ?? name,
            items: owners,
            info: () => ({
                ...infos[0],
                default_value: undefined,
                readonly,
                ...(linked ? {
                    editor: "readonly",
                    tooltip: "At least one of the nodes gets this value from a link"
                } : {})
            }),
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
    const own = (node) => (node.widgets ?? []).filter((w) => w?.name && w.type !== "button" && node.isSlotWidgetVisible(w) &&
        !Object.hasOwn(node.properties ?? {}, w.options?.property ?? w.name));
    const find = (node, like) => own(node).find((w) => w.name === like.name && w.type === like.type);
    return own(nodes[0]).filter((widget) => nodes.every((node) => find(node, widget))).map((widget) => {
        const linked = nodes.some((node) => node.isWidgetLinked?.(find(node, widget)));
        const options = {
            ...widget.options
        };
        delete options.property;
        return {
            id: widget.name,
            label: widget.label || widget.name,
            items: nodes,
            info: () => ({
                ...options,
                widget: widget.type === "text" && !options.multiline ? "string" : widget.type,
                type: widget.type,
                map_stores: "key",
                readonly: linked || !!widget.disabled,
                ...(linked ? {
                    editor: "readonly"
                } : {})
            }),
            get: (node) => node.getSlotWidgetValue(find(node, widget)),
            set: (node, value, canvas) => {
                canvas.applyWidgetValue(node, find(node, widget), value);
            },
        };
    });
}

/** "3 nodes, 1 group" */
function selectionSummary(items) {
    const counts = {
        node: 0,
        group: 0,
        reroute: 0
    };
    for (const item of items) counts[selectionItemKind(item)]++;
    return Object.entries(counts).filter(([, count]) => count).map(([kind, count]) => `${count} ${kind}${count > 1 ? "s" : ""}`).join(", ");
}

/** the selected items the panel shows: not wires, and nothing that has left the graph (undo) */
function inspectedItems(canvas) {
    return canvas.selectedItems.filter((item) => selectionItemKind(item) && (item.graph === undefined || item.graph === canvas.graph));
}

/** Opens the panel for the selected items. @returns {object|null} the panel */
export function showSelectionInspector(canvas, {
    toggle = false
} = {}) {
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
        const commit = (value) => {
            session.commit(label, () => write(value));
            update();
        };
        const row = panel.addRow({
            name: field.id,
            label: field.label,
            value: first[0],
            info: {
                ...info,
                readonly: readonly || info.readonly
            },
            commit,
            preview: (value) => session.preview(label, () => write(value)),
            target: items[0],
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
        panel.addSection(title, {
            id: title.toLowerCase().replace(/\W+/g, "-")
        });
        for (const {
                field,
                items
            }
            of fields) addField(panel, field, items);
    };
    return openToolPanel(canvas, {
        id: INSPECTOR_ID,
        title: "Selection",
        toggle,
        toolbar: {
            placeholder: "Search the shared values",
            modified: false
        },
        setup(panel) {
            session = PanelBuilder.editSession(canvas, () => canvas.graph);
            panel.addDisposer(session.dispose);
            let graph = null,
                timer = null,
                offs = [];
            const soon = () => {
                timer ??= setTimeout(() => {
                    timer = null;
                    const items = inspectedItems(canvas);
                    // undo and load make new nodes: draw for those
                    if (items.length !== panel.items.length || items.some((item, i) => item !== panel.items[i])) panel.refreshSoon();
                    else
                        for (const update of updates) update();
                }, 30);
            };
            const release = () => {
                for (const off of offs) off();
                offs = [];
            };
            panel.followGraph = () => {
                if (graph === canvas.graph) return;
                graph = canvas.graph;
                release();
                if (graph) offs = ["changed", "graph-changed", "node-property-changed", "widget-changed"].map((type) => graph.events.on(type, soon));
            };
            panel.addDisposer(() => {
                release();
                clearTimeout(timer);
            });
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
                sections.get(title).push({
                    field,
                    items: of
                });
            }
            const position = sections.get("Position and size");
            sections.delete("Position and size");
            for (const [title, fields] of sections) addFields(panel, title, fields);
            addFields(panel, "Properties", sharedPropertyFields(items).map((field) => ({
                field,
                items: field.items
            })));
            addFields(panel, "Widgets", sharedWidgetFields(items).map((field) => ({
                field,
                items: field.items
            })));
            if (position) addFields(panel, "Position and size", position);
            PanelBuilder.renderSections(panel, "selection", {
                items,
                canvas,
                graph: canvas.graph
            });
            panel.addSection("Items", {
                id: "items",
                collapsed: true
            });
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
    settings: [{
        id: INSPECTOR_FOLLOW,
        name: "Details shows several selected items together",
        default: true,
        tooltip: "While an open Details panel follows the selection (its ⌖ button), selecting two or more items shows what they have in common, and selecting one node shows that node again. Off: the panel for several items opens only from the menus or Alt+I."
    }, ],
    commands: [{
        id: "litegraph.selection.edit",
        label: "Edit selection…",
        category: "selection",
        when: (ctx) => !!ctx.canvas?.graph && (ctx.selectedItems ?? []).filter(selectionItemKind).length > 1,
        run: (ctx) => !!showSelectionInspector(ctx.canvas, {
            toggle: ctx.source !== "menu"
        }),
    }, ],
    keybindings: [{
        combo: "alt+i",
        commandId: "litegraph.selection.edit"
    }],
    setup(ctx) {
        const offer = ({
            canvas
        }) => ((canvas?.selectedItems ?? []).filter(selectionItemKind).length > 1 ? [{
            command: "litegraph.selection.edit"
        }] : []);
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
                queueMicrotask(() => {
                    if (canvas.canvas) follow();
                });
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
    const rows = Object.entries(own).map(([name, preset]) => ({
        name,
        own: true,
        preset
    }));
    if (isPresetObject(shipped)) {
        for (const [name, preset] of Object.entries(shipped))
            if (!Object.hasOwn(own, name)) rows.push({
                name,
                own: false,
                preset
            });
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
    const all = {
        ...userPresets()
    };
    const own = {
        ...(isPresetObject(all[type]) ? all[type] : {})
    };
    change(own);
    if (Object.keys(own).length) all[type] = own;
    else delete all[type];
    LiteGraph.settings.set(NODE_PRESETS_SETTING, all);
}

/** Saves a node's values as the user's preset `name` of its type, replacing one of that name. */
export function saveNodePreset(node, name) {
    const preset = captureNodePreset(node);
    writeNodePresets(node.type, (own) => {
        own[name] = preset;
    });
    return preset;
}

/** Removes the user's preset. @returns {boolean} false when there is none */
export function removeNodePreset(type, name) {
    if (!Object.hasOwn(userPresets()[type] ?? {}, name)) return false;
    writeNodePresets(type, (own) => {
        delete own[name];
    });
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
        first.graph?.onGraphChanged({
            action: "nodePreset",
            doSave: true
        });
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
    const options = rows.map((row) => ({
        content: row.name,
        title: row.own ? "Your preset" : "Comes with the node type",
        callback: () => applyNodePreset(nodes, row.name, ctx.canvas)
    }));
    if (rows.length) options.push(null);
    options.push({
        content: "Save as preset…",
        callback: (_item, _opts, event) => askNodePreset(ctx.canvas, node, event)
    });
    if (own.length) {
        options.push({
            content: "Remove",
            has_submenu: true,
            submenu: {
                options: own.map((row) => ({
                    content: row.name,
                    callback: () => removeNodePreset(node.type, row.name)
                }))
            }
        });
    }
    return [{
        id: "node.presets",
        content: nodes.length > 1 ? `Presets (${nodes.length} nodes)` : "Presets",
        has_submenu: true,
        submenu: {
            options
        }
    }];
}

export const nodePresetsExtension = {
    name: "litegraph.node_presets",
    label: "Node Presets",
    description: "Presets: save a node's values under a name and apply them to other nodes of its type, from the node menu or Details. They are kept in your settings. Off: the menu and the section are gone; saved presets stay.",
    toggleable: true,
    settings: [{
        id: NODE_PRESETS_SETTING,
        name: "Node presets",
        type: "json",
        default: () => ({}),
        tooltip: "Your presets by node type: {type: {name: {properties, widgets}}}. Save and remove them in the node menu; settings files and profiles carry them. Values that look like passwords or keys are never saved."
    }, ],
    commands: [{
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
            id: "node-presets",
            panel: "node",
            title: "Presets",
            collapsed: true,
            order: -10,
            when: hasPresetValues,
            render(section, {
                node,
                canvas,
                panel
            }) {
                const redraw = () => {
                    if (canvas.node_panel === panel) panel.refresh();
                };
                const rows = listNodePresets(node.type);
                if (!rows.length) panel.addNote("No presets for this node type yet.", "lg-note lg-muted");
                for (const row of rows) {
                    const line = toolElement(panel, "div", "lg-tool-line");
                    line.append(toolElement(panel, "span", "lg-tool-name", row.name));
                    if (!row.own) line.append(toolElement(panel, "span", "lg-chip", "built in"));
                    if (!canvas.read_only) line.append(toolButton(panel, "Apply", "Give this node the preset's values (one undo step)", () => {
                        applyNodePreset([node], row.name, canvas);
                        redraw();
                    }));
                    if (row.own) line.append(toolButton(panel, "✕", `Remove the preset “${row.name}”`, () => {
                        removeNodePreset(node.type, row.name);
                        redraw();
                    }, "lg-icon-btn"));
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


/**
 * Settings profiles (idea X-12): named settings files to switch between. Switching sets every setting
 * to the profile's value or, when the profile does not name it, to its default. What was changed since
 * the last switch is kept as the profile "Before the last switch", so switching never loses settings.
 */

const PROFILES_SETTING = "LiteGraph.Settings.Profiles";
const ACTIVE_PROFILE_SETTING = "LiteGraph.Settings.Profile";
const PROFILES_EXTENSION = "litegraph.settings_profiles";
const EXTENSION_SWITCHES = "LiteGraph.Extensions.";

export class SettingsProfiles {

    /** the profile with no values: every setting at its default */
    static DEFAULTS = "Defaults";
    /** where the settings before a switch go when no profile has them */
    static PREVIOUS = "Before the last switch";

    constructor(settings) {
        this._settings = settings;
        /** @type {Map<string, object>} profiles a host brings */
        this._registered = new Map([
            [SettingsProfiles.DEFAULTS, {
                litegraph_settings: 1,
                about: "Every setting at its default",
                values: {}
            }]
        ]);
    }

    get _stored() {
        const stored = this._settings.get(PROFILES_SETTING);
        return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
    }

    /** the name of the profile switched to last, or "" */
    get active() {
        const name = this._settings.get(ACTIVE_PROFILE_SETTING) ?? "";
        return this.get(name) ? name : "";
    }

    /** whether the settings differ from the active profile (with none: from the defaults) */
    get modified() {
        return !this._matches(this.get(this.active || SettingsProfiles.DEFAULTS), this._capture());
    }

    /** the settings a profile may set: not hidden, not kept from files, not this extension's own switch */
    _switchable(def) {
        return !def.hidden && def.fromFile !== false && def.bind?.key !== "allow_scripts" && def.id !== `${EXTENSION_SWITCHES}${PROFILES_EXTENSION}.Enabled`;
    }

    _capture(about) {
        const file = this._settings.toJSON({
            about
        });
        for (const id of Object.keys(file.values))
            if (!this._switchable(this._settings.getDefinition(id))) delete file.values[id];
        return file;
    }

    _matches(profile, now) {
        const ids = new Set([...Object.keys(profile.values), ...Object.keys(now.values)]);
        return [...ids].every((id) => {
            const def = this._settings.getDefinition(id);
            if (!def || !this._switchable(def)) return true; // of an extension that is not loaded
            const wanted = Object.hasOwn(profile.values, id) ? profile.values[id] : typeof def.default === "function" ? def.default() : def.default;
            return JSON.stringify(wanted) === JSON.stringify(this._settings.get(id));
        });
    }

    static check(file) {
        const data = typeof file === "string" ? JSON.parse(file) : file;
        if (data?.litegraph_settings !== 1 || !data.values || typeof data.values !== "object" || Array.isArray(data.values)) {
            throw new TypeError("settings profile: expected a settings file {litegraph_settings: 1, values: {...}}");
        }
        return structuredClone(data);
    }

    /** @returns {{name: string, about: string, own: boolean, active: boolean}[]} the host's, then the user's */
    list() {
        const {
            active
        } = this;
        const row = (own) => ([name, file]) => ({
            name,
            about: file.about ?? "",
            own,
            active: name === active
        });
        return [...[...this._registered].map(row(false)), ...Object.entries(this._stored).map(row(true))];
    }

    /** the settings file of a profile, or null */
    get(name) {
        if (this._registered.has(name)) return this._registered.get(name);
        return Object.hasOwn(this._stored, name) ? this._stored[name] : null;
    }

    /**
     * Adds a profile a host or pack brings; users can switch to it but not change it.
     * @param {string} name
     * @param {object|string} file a settings file: `{litegraph_settings: 1, about?, values}`
     * @returns {() => void} removes it
     */
    register(name, file) {
        if (!name || this._registered.has(name)) throw new Error(`settings profile: ${name ? `${name} is already registered` : "needs a name"}`);
        const data = SettingsProfiles.check(file);
        this._registered.set(name, data);
        return () => {
            if (this._registered.get(name) === data) this._registered.delete(name);
        };
    }

    _store(name, file) {
        if (!name || typeof name !== "string") throw new TypeError("settings profile: needs a name");
        if (this._registered.has(name)) throw new Error(`settings profile: ${name} is built in; choose another name`);
        this._settings.set(PROFILES_SETTING, {
            ...this._stored,
            [name]: file
        });
    }

    /** Saves the settings that differ from their default as a profile, and makes it the active one. */
    save(name, {
        about
    } = {}) {
        this._store(name, this._capture(about ?? this._stored[name]?.about));
        this._settings.set(ACTIVE_PROFILE_SETTING, name);
        return this.get(name);
    }

    /** Adds a settings file as a profile without switching to it. */
    add(name, file) {
        this._store(name, SettingsProfiles.check(file));
        return this.get(name);
    }

    /** Removes one of the user's profiles; the settings stay as they are. */
    remove(name) {
        if (!Object.hasOwn(this._stored, name)) return false;
        const rest = {
            ...this._stored
        };
        delete rest[name];
        this._settings.set(PROFILES_SETTING, rest);
        return true;
    }

    /**
     * Switches to a profile.
     * @returns {{applied: string[], reset: string[], pending: string[], refused: object[], kept: boolean}}
     *   `kept`: the settings before it are now the profile SettingsProfiles.PREVIOUS
     */
    use(name) {
        const file = this.get(name);
        if (!file) throw new Error(`settings profile: there is no ${name}`);
        const kept = this.modified;
        const before = kept ? this._capture("Your settings before you last switched profiles") : null;
        const result = {
            applied: [],
            reset: [],
            pending: [],
            refused: [],
            kept
        };
        const apply = (ids) => {
            for (const def of this._settings.list()) {
                if (ids(def.id) && this._switchable(def) && !Object.hasOwn(file.values, def.id) && this._settings.reset(def.id)) result.reset.push(def.id);
            }
            const values = Object.fromEntries(Object.entries(file.values).filter(([id]) => ids(id) && id !== `${EXTENSION_SWITCHES}${PROFILES_EXTENSION}.Enabled`));
            const loaded = this._settings.load({
                litegraph_settings: 1,
                values
            });
            for (const key of ["applied", "pending", "refused"]) result[key].push(...loaded[key]);
        };
        // extensions first: switching one on brings its settings
        apply((id) => id.startsWith(EXTENSION_SWITCHES));
        apply((id) => !id.startsWith(EXTENSION_SWITCHES));
        if (before) this._settings.set(PROFILES_SETTING, {
            ...this._stored,
            [SettingsProfiles.PREVIOUS]: before
        });
        this._settings.set(ACTIVE_PROFILE_SETTING, name);
        return result;
    }
}

let sharedProfiles = null;
/** The profiles of LiteGraph.settings. */
export function getSettingsProfiles() {
    return sharedProfiles ??= new SettingsProfiles(LiteGraph.settings);
}

function useSettingsProfile(canvas, name) {
    const result = getSettingsProfiles().use(name);
    const refused = result.refused.length ? ` ${result.refused.length} refused: ${result.refused.slice(0, 3).map((r) => `${r.id} ${r.reason}`).join("; ")}.` : "";
    canvas?.showExecutionNotice(`Settings profile: ${name}.${result.kept ? ` Your changes are kept as “${SettingsProfiles.PREVIOUS}”.` : ""}${refused}`, refused ? 8000 : 3500);
    canvas?.setDirty(true, true);
    return result;
}

function saveSettingsProfile(canvas, event, done) {
    const profiles = getSettingsProfiles();
    const own = profiles.list().some((row) => row.own && row.active && row.name !== SettingsProfiles.PREVIOUS);
    askToolName(canvas, "Profile name", own ? profiles.active : "", event, (name) => {
        try {
            profiles.save(name);
            canvas.showExecutionNotice(`Settings saved as the profile “${name}”`, 2500);
        } catch (error) {
            canvas.showExecutionNotice(error.message);
        }
        done?.();
    });
}

function settingsProfileMenu(canvas) {
    return [
        ...getSettingsProfiles().list().map((row) => ({
            content: `${row.active ? "✓ " : ""}${row.name}`,
            title: row.about,
            callback: () => useSettingsProfile(canvas, row.name)
        })),
        null,
        {
            content: "Save settings as profile…",
            callback: (_item, _opts, event) => saveSettingsProfile(canvas, event)
        },
    ];
}

function renderSettingsProfiles(section, {
    panel,
    canvas
}) {
    const profiles = getSettingsProfiles();
    const redraw = () => {
        if (canvas.options_panel === panel) panel.refresh();
    };
    panel.addNote(`${profiles.active ? `In use: ${profiles.active}` : "No profile in use"}${profiles.modified ? ", with changes since" : ""}. Switching sets every setting to the profile's value or its default; your changes are kept as “${SettingsProfiles.PREVIOUS}”.`, "lg-note");
    for (const row of profiles.list()) {
        const line = toolElement(panel, "div", "lg-tool-line");
        const name = toolElement(panel, "span", "lg-tool-name", `${row.active ? "✓ " : ""}${row.name}`);
        name.title = row.about;
        line.append(name);
        if (!row.own) line.append(toolElement(panel, "span", "lg-chip", "built in"));
        line.append(toolButton(panel, "Use", "Switch to this profile", () => {
            useSettingsProfile(canvas, row.name);
            redraw();
        }));
        line.append(toolButton(panel, "Export", "Save this profile as a settings file", () => PanelBuilder.downloadSettings(profiles.get(row.name), `${row.name.replace(/[^\w.-]+/g, "-")}.lgsettings.json`)));
        if (row.own) line.append(toolButton(panel, "✕", `Remove the profile “${row.name}”; your settings stay as they are`, () => {
            profiles.remove(row.name);
            redraw();
        }, "lg-icon-btn"));
        section.body.append(line);
    }
    const actions = toolElement(panel, "div", "lg-tool-line");
    actions.append(
        toolButton(panel, "Save settings as profile…", "Keep the settings you changed under a name", (event) => saveSettingsProfile(canvas, event, redraw)),
        toolButton(panel, "Add from file…", "Add a .lgsettings.json file as a profile, without switching to it", () => {
            const input = toolElement(panel, "input");
            input.type = "file";
            input.accept = ".json,application/json";
            input.addEventListener("change", async () => {
                const file = input.files?.[0];
                if (!file) return;
                try {
                    profiles.add(file.name.replace(/(\.lgsettings)?\.json$/i, ""), await file.text());
                } catch (error) {
                    canvas.showExecutionNotice(`Not added: ${error.message}`, 5000);
                }
                redraw();
            });
            input.click();
        }),
    );
    section.body.append(actions);
}

export const settingsProfilesExtension = {
    name: PROFILES_EXTENSION,
    label: "Settings Profiles",
    description: "Settings profiles: save your settings under a name, switch between sets, and share them as files (Options, Profiles tab, and the canvas menu once you have one). Off: the tab and menu are gone; saved profiles stay.",
    toggleable: true,
    settings: [{
            id: PROFILES_SETTING,
            name: "Settings profiles",
            type: "json",
            default: () => ({}),
            hidden: true,
            fromFile: false,
            tooltip: "Your settings profiles: a settings file for each name. Kept out of settings files."
        },
        {
            id: ACTIVE_PROFILE_SETTING,
            name: "Settings profile in use",
            type: "text",
            default: "",
            hidden: true,
            fromFile: false,
            tooltip: "The settings profile you switched to last."
        },
    ],
    commands: [{
            id: "litegraph.settings.saveProfile",
            label: "Save settings as profile…",
            category: "settings",
            when: (ctx) => !!ctx.canvas,
            /** ctx.name saves without asking */
            run(ctx) {
                if (ctx.name) return getSettingsProfiles().save(ctx.name);
                saveSettingsProfile(ctx.canvas, ctx.event);
                return true;
            },
        },
        {
            id: "litegraph.settings.useProfile",
            label: "Switch settings profile…",
            category: "settings",
            when: (ctx) => !!ctx.canvas,
            /** ctx.name switches without asking */
            run(ctx) {
                if (ctx.name) return useSettingsProfile(ctx.canvas, ctx.name);
                LiteGraph.ContextMenu(settingsProfileMenu(ctx.canvas), {
                    event: ctx.event,
                    title: "Settings profile"
                }, ctx.canvas.getCanvasWindow());
                return true;
            },
        },
    ],
    setup(ctx) {
        ctx.panels.registerSection({
            id: "settings-profiles",
            panel: "options",
            tab: "profiles",
            tabTitle: "Profiles",
            title: "Settings profiles",
            render: renderSettingsProfiles
        });
        ctx.menus.register("canvas", ({
            canvas
        }) => (canvas && getSettingsProfiles().list().length > 1 ?
            [{
                id: "canvas.settings-profile",
                content: "Settings profile",
                has_submenu: true,
                submenu: {
                    options: settingsProfileMenu(canvas)
                }
            }] : []));
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_settingsProfiles(graphcanvas) {
    if (!LiteGraph.extensions?.has(settingsProfilesExtension.name)) LiteGraph.registerExtension(settingsProfilesExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}


/**
 * The Problems panel: the document's diagnostics store (`graph.diagnostics`) as a live list. A row
 * leads to its node, also inside subgraphs, and offers the fix the entry brings. Whatever reports to
 * the store shows here: the library's own checks, packs and hosts.
 */

const PROBLEMS_ID = "problems";
const PROBLEMS_SHOW = "LiteGraph.Problems.Show";
const PROBLEMS_HIGHLIGHT = "LiteGraph.Problems.Highlight";
const PROBLEM_TITLES = {
    error: "Errors",
    warning: "Warnings",
    info: "Notes"
};
const PROBLEM_COLORS = {
    error: "#e0605a",
    warning: "#e0a030"
};

/** the severities the setting lets through */
function shownSeverities() {
    const all = Object.keys(PROBLEM_TITLES);
    return all.slice(0, all.indexOf(LiteGraph.settings.get(PROBLEMS_SHOW)) + 1);
}

/** Opens the Problems panel of the document a canvas shows. @returns {object|null} the panel */
export function showProblemsPanel(canvas, {
    toggle = false
} = {}) {
    let root = null,
        off = null;
    const highlight = (entries) => {
        for (const [severity, color] of Object.entries(PROBLEM_COLORS)) {
            const nodes = LiteGraph.settings.get(PROBLEMS_HIGHLIGHT) ?
                entries.filter((entry) => entry.severity === severity).flatMap((entry) => (entry.paths ?? [entry.path]).map((path) => path && root.resolvePath(path))) : [];
            canvas.setHighlight(`${PROBLEMS_ID}-${severity}`, nodes.filter((node) => node?.graph === canvas.graph), {
                color
            });
        }
    };
    return openToolPanel(canvas, {
        id: PROBLEMS_ID,
        title: "Problems",
        toggle,
        toolbar: {
            placeholder: "Search the problems",
            modified: false
        },
        setup(panel) {
            panel.addDisposer(() => {
                off?.();
                for (const severity of Object.keys(PROBLEM_COLORS)) canvas.clearHighlight(`${PROBLEMS_ID}-${severity}`);
            });
        },
        render(panel) {
            const current = documentOf({
                canvas
            });
            if (current !== root) {
                off?.();
                root = current;
                off = root?.events.on("diagnostics-changed", panel.refreshSoon);
            }
            if (!root) return;
            addToolSetting(panel, PROBLEMS_SHOW, "Show");
            const store = root.diagnostics;
            const severities = shownSeverities();
            const entries = store.list().filter((entry) => severities.includes(entry.severity));
            const hidden = store.size - entries.length;
            for (const severity of severities) {
                const list = entries.filter((entry) => entry.severity === severity);
                if (!list.length) continue;
                panel.addSection(PROBLEM_TITLES[severity], {
                    id: severity
                });
                for (const entry of list) {
                    const text = toolElement(panel, "span", "lg-tool-text", entry.message);
                    text.title = `${entry.source} · ${entry.code}`;
                    const actions = toolElement(panel, "span", "lg-tool-actions");
                    if (entry.count > 1) actions.append(toolElement(panel, "span", "lg-chip", `×${entry.count}`));
                    const paths = (entry.paths ?? [entry.path]).filter(Boolean);
                    for (const path of paths.slice(0, 8)) {
                        const node = root.resolvePath(path);
                        if (node) actions.append(toolButton(panel, `→ ${node.getEditableTitle?.() || node.type}`, `Show node ${path}`, () => goToNode(canvas, path), "lg-link-btn"));
                    }
                    if (paths.length > 8) actions.append(toolElement(panel, "span", "lg-muted", `and ${paths.length - 8} more`));
                    if (typeof entry.fix?.run === "function" && !canvas.read_only) {
                        actions.append(toolButton(panel, entry.fix.label || "Fix", "Fix this problem", () => {
                            entry.fix.run();
                            canvas.setDirty(true, true);
                            panel.refreshSoon();
                        }));
                    }
                    actions.append(toolButton(panel, "✕", "Take it off the list; it comes back when it is found again", () => {
                        store.remove(entry);
                        panel.refreshSoon();
                    }, "lg-icon-btn"));
                    addToolRow(panel, `lg-problem lg-problem-${severity}`, [entry.message, entry.source, entry.code, ...paths].join(" "), text, actions);
                }
            }
            panel.endSection();
            if (!entries.length) panel.addNote(hidden ? "No problems at this level." : "No problems found.", "lg-note");
            if (hidden) panel.addNote(`${hidden} more at other levels.`, "lg-note lg-muted");
            highlight(entries);
            panel.addButton("Check again", () => {
                store.refresh();
                panel.refreshSoon();
            }).title = "Run the checks again";
            if (entries.length) panel.addButton("Copy", () => copyToolText(canvas, JSON.stringify(store.toJSON(), null, 2), "Problems")).title = "Copy all problems as JSON";
        },
    });
}

export const problemsExtension = {
    name: "litegraph.problems",
    label: "Problems Panel",
    description: "The Problems panel (Alt+P): errors, warnings and notes found in the document, live, with a way to each node and the fixes on offer. Off: the panel is gone; problems are still collected for hosts that read them.",
    toggleable: true,
    settings: [{
            id: PROBLEMS_SHOW,
            name: "Problems shown",
            type: "combo",
            default: "info",
            options: [{
                text: "Errors",
                value: "error"
            }, {
                text: "Errors and warnings",
                value: "warning"
            }, {
                text: "Everything",
                value: "info"
            }],
            tooltip: "Which problems the Problems panel lists. The document keeps all of them."
        },
        {
            id: PROBLEMS_HIGHLIGHT,
            name: "Outline nodes with problems",
            default: true,
            tooltip: "While the Problems panel is open, nodes with an error or a warning get an outline on the canvas. Off: only the list."
        },
    ],
    commands: [{
        id: "litegraph.problems.show",
        label: "Problems",
        category: "view",
        when: (ctx) => !!documentOf(ctx) && !!ctx.canvas,
        run: (ctx) => !!showProblemsPanel(ctx.canvas, {
            toggle: ctx.source !== "menu"
        }),
    }, ],
    keybindings: [{
        combo: "alt+p",
        commandId: "litegraph.problems.show"
    }],
    setup(ctx) {
        ctx.menus.register("canvas", () => [{
            command: "litegraph.problems.show"
        }]);
        ctx.onCanvas((canvas) => () => closeToolPanel(canvas, PROBLEMS_ID));
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_problems(graphcanvas) {
    if (!LiteGraph.extensions?.has(problemsExtension.name)) LiteGraph.registerExtension(problemsExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}


/**
 * The Trace panel: which nodes ran, how often, how long and in what order, recorded by the core's
 * ExecutionTrace. It records only while the panel is open and Record is on.
 */

const TRACE_ID = "trace";
const TRACE_LIMIT = "LiteGraph.Trace.Limit";
const TRACE_ROWS = "LiteGraph.Trace.Rows";
const TRACE_SORT = "LiteGraph.Trace.Sort";
const TRACE_REFUSED = "LiteGraph.Trace.Refused";
const TRACE_COPIES = "LiteGraph.Trace.RunningCopies";
const TRACE_REFRESH = "LiteGraph.Trace.Refresh";
const TRACE_SORTS = [{
        value: "selfMs",
        text: "Time in the node itself"
    }, {
        value: "ms",
        text: "Time with the nodes it calls"
    },
    {
        value: "maxMs",
        text: "Slowest single run"
    }, {
        value: "executions",
        text: "Times executed"
    }, {
        value: "errors",
        text: "Errors"
    },
];

/** one trace per document, kept while the document lives */
const documentTraces = new WeakMap();

/** The trace the panel shows for a document, made on first use. */
export function documentTrace(graph) {
    const root = graph?.rootGraph ?? graph;
    if (!root) return null;
    let trace = documentTraces.get(root);
    if (!trace) documentTraces.set(root, trace = new ExecutionTrace(root, {
        limit: LiteGraph.settings.get(TRACE_LIMIT)
    }));
    return trace;
}

function startTrace(trace) {
    const limit = LiteGraph.settings.get(TRACE_LIMIT);
    if (trace.limit !== limit) trace.limit = limit;
    trace.dropped = LiteGraph.settings.get(TRACE_REFUSED);
    trace.copies = LiteGraph.settings.get(TRACE_COPIES);
    return trace.start();
}

const traceMs = (ms) => `${ms >= 100 ? ms.toFixed(0) : ms >= 1 ? ms.toFixed(1) : ms.toFixed(3)} ms`;

/** Opens the Trace panel of the document a canvas shows. @returns {object|null} the panel */
export function showTracePanel(canvas, {
    toggle = false,
    record = false
} = {}) {
    let trace = null;
    const settings = LiteGraph.settings;
    const link = (panel, path, title) => toolButton(panel, title || path, `Show node ${path}`, () => {
        if (!goToNode(canvas, path)) canvas.showExecutionNotice(`Node ${path} is no longer in the document`, 2500);
    }, "lg-link-btn lg-tool-name");
    const follow = () => {
        const current = documentTrace(documentOf({
            canvas
        }));
        if (current === trace) return;
        const recording = trace?.recording;
        trace?.stop();
        trace = current;
        if (trace && recording) startTrace(trace);
    };
    const panel = openToolPanel(canvas, {
        id: TRACE_ID,
        title: "Trace",
        toggle,
        every: settings.get(TRACE_REFRESH),
        version: () => trace?.version,
        toolbar: {
            placeholder: "Search the nodes",
            modified: false
        },
        setup(opened) {
            opened.trace = () => trace;
            opened.addDisposer(() => trace?.stop());
        },
        render(opened) {
            follow();
            if (!trace) return;
            const rows = trace.summary(settings.get(TRACE_SORT));
            const most = settings.get(TRACE_ROWS);
            opened.addButton(trace.recording ? "Stop" : "Record", () => {
                trace.recording ? trace.stop() : startTrace(trace);
                opened.refresh();
            }).title = trace.recording ? "Stop recording; the results stay" : "Record what runs from now on";
            opened.addButton("Clear", () => {
                trace.clear();
                opened.refresh();
            }).title = "Forget what was recorded";
            if (trace.total) opened.addButton("Copy", () => copyToolText(canvas, JSON.stringify(trace.toJSON(), null, 2), "Trace")).title = "Copy the trace as JSON";
            opened.addNote(trace.recording ? "Recording. Run the graph to see its nodes here." : trace.total ? "Stopped." : "Press Record, then run the graph.", "lg-note");
            if (!trace.total) return;
            addToolSetting(opened, TRACE_SORT, "First");

            opened.addSection("Nodes", {
                id: "nodes"
            });
            const longest = Math.max(...rows.map((row) => row.selfMs)) || 1;
            for (const row of rows.slice(0, most)) {
                const counts = [
                    row.executions && `${row.executions} run${row.executions === 1 ? "" : "s"}`,
                    row.actions && `${row.actions} event${row.actions === 1 ? "" : "s"}`,
                    row.dropped && `${row.dropped} refused`,
                ].filter(Boolean).join(", ");
                const calls = row.executions + row.actions;
                const info = toolElement(opened, "span", "lg-tool-text", `${counts}${calls ? ` · ${traceMs(row.selfMs)}` : ""}`);
                info.title = `In the node: ${traceMs(row.selfMs)}\nWith the nodes it calls: ${traceMs(row.ms)}\nAverage: ${traceMs(calls ? row.ms / calls : 0)}\nSlowest: ${traceMs(row.maxMs)}\nLast: ${traceMs(row.lastMs)}`;
                const line = addToolRow(opened, "lg-trace-node", `${row.title} ${row.type} ${row.path}`, link(opened, row.path, row.title), info);
                line.style.setProperty("--lg-share", `${(100 * row.selfMs) / longest}%`);
                if (row.errors) line.append(toolElement(opened, "span", "lg-chip lg-chip-warn", `${row.errors} error${row.errors === 1 ? "" : "s"}`));
            }
            if (rows.length > most) opened.addNote(`${rows.length - most} more nodes not shown (setting ${TRACE_ROWS}).`, "lg-note lg-muted");

            opened.addSection("Last calls", {
                id: "calls",
                collapsed: true
            });
            for (const entry of trace.entries().slice(-most).reverse()) {
                const text = entry.kind === "dropped" ? `refused: ${entry.reason ?? ""}` : `${entry.kind === "action" ? "event" : "run"} · ${traceMs(entry.ms)}`;
                const info = toolElement(opened, "span", "lg-tool-text", text);
                info.title = [entry.message, entry.scope != null ? `call ${entry.scope}` : "", entry.error ? String(entry.error.message ?? entry.error) : ""].filter(Boolean).join("\n");
                const line = addToolRow(opened, `lg-trace-call${entry.error ? " lg-problem-error" : ""}`, `${entry.title} ${entry.type} ${entry.path} ${text}`,
                    toolElement(opened, "span", "lg-muted", `${entry.seq}`), link(opened, entry.path, entry.title), info);
                line.style.setProperty("--lg-depth", String(Math.min(12, Math.max(0, entry.depth - 1))));
            }
            opened.endSection();
        },
    });
    if (panel && record && !trace.recording) {
        startTrace(trace);
        panel.refresh();
    }
    return panel;
}

export const executionTraceExtension = {
    name: "litegraph.execution_trace",
    label: "Execution Trace",
    description: "The Trace panel (Alt+T): record which nodes run, how often, how long and in what order, also inside subgraphs. It measures only while you record. Off: the panel is gone.",
    toggleable: true,
    settings: [{
            id: TRACE_LIMIT,
            name: "Calls a trace keeps",
            type: "number",
            default: 1000,
            min: 10,
            max: 100000,
            step: 100,
            tooltip: "How many of the last calls the Trace panel keeps. The counts and times per node cover every call. Used from the next Record."
        },
        {
            id: TRACE_ROWS,
            name: "Rows in the Trace panel",
            type: "number",
            default: 100,
            min: 10,
            max: 2000,
            step: 10,
            tooltip: "The most nodes and the most calls the Trace panel lists. More rows make each refresh slower."
        },
        {
            id: TRACE_SORT,
            name: "Trace panel order",
            type: "combo",
            default: "selfMs",
            options: TRACE_SORTS,
            tooltip: "What puts a node first in the Trace panel."
        },
        {
            id: TRACE_REFUSED,
            name: "Trace refused calls",
            default: true,
            tooltip: "Also record events and runs the execution rules refused, with the reason: why a node did not run. Used from the next Record."
        },
        {
            id: TRACE_COPIES,
            name: "Trace the running copy",
            default: true,
            tooltip: "Also record a copy of the document that the application runs, such as a game engine's Play. Used from the next Record."
        },
        {
            id: TRACE_REFRESH,
            name: "Trace panel refresh",
            type: "number",
            default: 500,
            min: 100,
            max: 10000,
            step: 100,
            unit: "ms",
            tooltip: "How often the Trace panel updates while it records. Used the next time it opens."
        },
    ],
    commands: [{
            id: "litegraph.trace.show",
            label: "Execution trace",
            category: "view",
            when: (ctx) => !!documentOf(ctx) && !!ctx.canvas,
            run: (ctx) => !!showTracePanel(ctx.canvas, {
                toggle: ctx.source !== "menu"
            }),
        },
        {
            id: "litegraph.trace.record",
            label: (ctx) => (documentTraces.get(documentOf(ctx))?.recording ? "Stop recording the trace" : "Record an execution trace"),
            category: "view",
            when: (ctx) => !!documentOf(ctx) && !!ctx.canvas,
            run(ctx) {
                const trace = documentTrace(documentOf(ctx));
                if (!trace.recording) return !!showTracePanel(ctx.canvas, {
                    record: true
                });
                trace.stop();
                return true;
            },
        },
    ],
    keybindings: [{
        combo: "alt+t",
        commandId: "litegraph.trace.show"
    }],
    setup(ctx) {
        ctx.menus.register("canvas", () => [{
            command: "litegraph.trace.show"
        }]);
        ctx.onCanvas((canvas) => () => closeToolPanel(canvas, TRACE_ID));
    },
};

/** Registers the extension once (the full bundles and the editor load it). */
export function registerExtension_executionTrace(graphcanvas) {
    if (!LiteGraph.extensions?.has(executionTraceExtension.name)) LiteGraph.registerExtension(executionTraceExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}


/**
 * Optional ComfyUI workflow interoperability.
 *
 * Loads ComfyUI workflow JSON (schema 0.4 and 1) into an LGraph so it can be inspected, edited
 * and saved back without losing data this runtime does not model, and exports LGraphs as
 * ComfyUI-shaped documents. Node types unknown to this runtime become hidden placeholder types
 * that keep every stored field. Importing has no global effect until it is called.
 *
 * Modes 0 to 4 mean the same in both (4 is BYPASS since mode numbering 2). LiteGraph's ON_REQUEST (5)
 * has no ComfyUI equivalent:
 * - export: ON_REQUEST -> Comfy ALWAYS (0) plus a `litegraph_mode: 5` marker that import restores;
 * - import: a `litegraph_mode: 4` marker (written by builds before numbering 2) means ON_REQUEST.
 * Earlier imports turned BYPASS into NEVER and listed the nodes in `extra.comfy_bypassed`;
 * LGraph.migrateModes turns those back into BYPASS, and export still writes 4 for a listed NEVER node.
 *
 * Designed after ComfyUI's documented workflow schema; no ComfyUI code is included.
 */
export const ComfyInterop = {
    COMFY_MODE: {
        ALWAYS: 0,
        ON_EVENT: 1,
        NEVER: 2,
        ON_TRIGGER: 3,
        BYPASS: 4
    },

    /** node fields the core serializer models; placeholders stash everything else */
    CORE_NODE_FIELDS: ["id", "type", "pos", "size", "flags", "order", "mode", "inputs", "outputs",
        "properties", "title", "color", "bgcolor", "boxcolor", "shape"
    ],

    /** heuristic: does this JSON look like a ComfyUI workflow? */
    isComfyWorkflow(json) {
        if (!json || typeof json !== "object" || !Array.isArray(json.nodes)) return false;
        if (typeof json.litegraph_version === "string") return false; // written by this runtime (exportWorkflow drops it)
        if (json.version === 1 && json.state) return true;
        if (json.extra?.ds || json.models || json.definitions?.subgraphs) return true;
        return json.nodes.some((n) => n?.properties?.["Node name for S&R"] !== undefined || n?.cnr_id !== undefined);
    },

    /** registers a hidden placeholder type for a ComfyUI node type unknown to this runtime */
    ensurePlaceholderType(type) {
        if (!type || LiteGraph.registered_node_types[type]) return false;
        const coreFields = ComfyInterop.CORE_NODE_FIELDS;
        class ComfyPlaceholderNode extends LiteGraph.LGraphNode {
            constructor(title) {
                super(title ?? type);
                this.serialize_widgets = false;
                this.comfy_fields = {};
            }
            onConfigure(info) {
                this.comfy_fields = {};
                for (const key of Object.keys(info)) {
                    if (!coreFields.includes(key)) this.comfy_fields[key] = LiteGraph.cloneObject(info[key]);
                }
                this.comfy_absent = ["inputs", "outputs"].filter((key) => !(key in info));
            }
            onSerialize(o) {
                Object.assign(o, LiteGraph.cloneObject(this.comfy_fields));
                for (const key of this.comfy_absent ?? []) {
                    if (Array.isArray(o[key]) && !o[key].length) delete o[key];
                }
            }
            onDrawForeground(ctx) {
                const values = this.comfy_fields?.widgets_values;
                if (!values || this.flags.collapsed) return;
                const list = Array.isArray(values) ? values : Object.entries(values).map(([k, v]) => `${k}: ${v}`);
                const slots = Math.max(this.inputs?.length ?? 0, this.outputs?.length ?? 0);
                ctx.save();
                ctx.font = "11px Arial";
                ctx.fillStyle = "#999";
                ctx.textAlign = "left";
                list.slice(0, 8).forEach((value, i) => {
                    const text = typeof value === "object" ? JSON.stringify(value) : String(value);
                    ctx.fillText(text.length > 40 ? text.slice(0, 39) + "…" : text, 8, (slots + 1) * LiteGraph.NODE_SLOT_HEIGHT + i * 13);
                });
                ctx.restore();
            }
        }
        ComfyPlaceholderNode.title = type;
        ComfyPlaceholderNode.skip_list = true; // never offered in menus or search
        ComfyPlaceholderNode.comfy_placeholder = true;
        LiteGraph.registerNodeType(type, ComfyPlaceholderNode);
        return true;
    },

    /**
     * Loads a ComfyUI workflow into a graph.
     * @param {LGraph} graph
     * @param {object} json - ComfyUI workflow (0.4 or 1)
     * @param {{placeholders?: boolean}} [options] - placeholders: register hidden types for unknown nodes (default true)
     * @returns {{error: boolean, placeholderTypes: string[], bypassed: Array<number|string>}}
     */
    importWorkflow(graph, json, options = {}) {
        const data = LiteGraph.cloneObject(json);
        const placeholderTypes = [];
        const definitions = ComfyInterop._definitionsOf(data);
        const definitionIds = new Set(definitions.map((definition) => definition.id));
        // nodes of the root and of every subgraph definition: placeholders and modes
        const importNodes = (holder) => {
            const bypassedHere = [];
            for (const node of holder.nodes ?? []) {
                if (!node) continue;
                if (options.placeholders !== false && !definitionIds.has(node.type) && ComfyInterop.ensurePlaceholderType(node.type)) {
                    placeholderTypes.push(node.type);
                }
                if (typeof node.litegraph_mode === "number") {
                    // round-tripped LiteGraph mode; 4 was ON_REQUEST before mode numbering 2
                    node.mode = node.litegraph_mode === 4 ? LiteGraph.ON_REQUEST : node.litegraph_mode;
                    delete node.litegraph_mode;
                } else if (node.mode === ComfyInterop.COMFY_MODE.BYPASS) {
                    bypassedHere.push(node.id); // BYPASS is native: the mode is kept as it is
                }
            }
            return bypassedHere;
        };
        const bypassed = importNodes(data);
        for (const definition of definitions) importNodes(definition);
        // version 1 keeps a link's reroute parent on the link; LLink does not model it, so keep it
        // as a 0.4-style link extension that export converts back
        if (data.version === 1 && Array.isArray(data.links)) {
            const extensions = data.links.filter((l) => l && !Array.isArray(l) && l.parentId !== undefined)
                .map((l) => ({
                    id: l.id,
                    parentId: l.parentId
                }));
            if (extensions.length) {
                data.extra = {
                    ...(data.extra ?? {}),
                    linkExtensions: extensions
                };
            }
        }
        // the modes above are in the current numbering (an unmarked document would follow LiteGraph.Compat.UnmarkedMode4)
        data.litegraph_modes = LiteGraph.MODES_VERSION;
        const error = graph.configure(data);
        return {
            error: !!error,
            placeholderTypes,
            bypassed
        };
    },

    /** subgraph definitions of a document, nested blocks included (the objects themselves) */
    _definitionsOf(doc) {
        const out = [];
        const visit = (holder) => {
            for (const definition of holder?.definitions?.subgraphs ?? []) {
                if (!definition || typeof definition !== "object") continue;
                out.push(definition);
                visit(definition);
            }
        };
        visit(doc);
        return out;
    },

    /** LiteGraph mode -> ComfyUI mode */
    toComfyMode(mode) {
        return mode === LiteGraph.ON_REQUEST ? ComfyInterop.COMFY_MODE.ALWAYS : mode;
    },

    /**
     * Serializes a graph as a ComfyUI workflow.
     * @param {LGraph} graph
     * @param {{version?: 0.4|1}} [options]
     * @returns {object} workflow JSON
     */
    exportWorkflow(graph, options = {}) {
        const version = options.version ?? 0.4;
        if (version !== 0.4 && version !== 1) throw new Error(`Unsupported ComfyUI workflow version: ${version}`);
        // subgraphs as ComfyUI definitions: instances reference definitions.subgraphs
        const data = LiteGraph.cloneObject(graph.serialize({
            format: "definitions"
        }));
        delete data.litegraph_version; // marks documents written by this runtime (see isComfyWorkflow)
        delete data.litegraph_modes; // ComfyUI numbers modes 0 to 4 the same way
        const extra = data.extra = {
            ...(data.extra ?? {})
        };
        // modes of the root and of every definition
        const exportNodes = (holder, holderExtra) => {
            const bypassed = new Set(holderExtra?.comfy_bypassed ?? []);
            if (holderExtra) delete holderExtra.comfy_bypassed;
            (holder.nodes ?? []).forEach((node, index) => {
                if (bypassed.has(node.id) && node.mode === LiteGraph.NEVER) {
                    node.mode = ComfyInterop.COMFY_MODE.BYPASS;
                } else if (node.mode === LiteGraph.ON_REQUEST) {
                    node.mode = ComfyInterop.toComfyMode(node.mode);
                    node.litegraph_mode = LiteGraph.ON_REQUEST;
                }
                node.mode ??= 0;
                node.order ??= index;
                node.flags ??= {};
                node.properties ??= {};
            });
        };
        exportNodes(data, extra);
        const definitions = ComfyInterop._definitionsOf(data);
        for (const definition of definitions) {
            if (definition.extra) definition.extra = {
                ...definition.extra
            };
            exportNodes(definition, definition.extra);
            if (definition.extra && !Object.keys(definition.extra).length) delete definition.extra;
        }

        const numeric = (id) => typeof id === "number";
        for (const link of data.links) {
            if (!numeric(link[0])) {
                throw new Error("ComfyUI workflows need numeric link ids; set LiteGraph.use_uuids = false");
            }
        }
        for (const definition of definitions) {
            if ((definition.links ?? []).some((link) => !numeric(Array.isArray(link) ? link[0] : link?.id))) {
                throw new Error("ComfyUI workflows need numeric link ids; set LiteGraph.use_uuids = false");
            }
        }
        const linkIds = new Set(data.links.map((link) => link[0]));
        const linkExtensions = (extra.linkExtensions ?? []).filter((e) => linkIds.has(e.id));
        const reroutes = data.reroutes ?? extra.reroutes;
        const numericMax = (values) => values.reduce((max, v) => (typeof v === "number" && v > max ? v : max), 0);

        if (version === 0.4) {
            data.version = 0.4;
            if (linkExtensions.length) extra.linkExtensions = linkExtensions;
            else delete extra.linkExtensions;
            if (reroutes) extra.reroutes = reroutes;
            delete data.reroutes;
            delete data.state;
            if (typeof data.last_node_id !== "number") data.last_node_id = numericMax(data.nodes.map((n) => n.id));
            return data;
        }

        // version 1
        const parents = new Map(linkExtensions.map((e) => [e.id, e.parentId]));
        data.links = data.links.map(([id, origin_id, origin_slot, target_id, target_slot, type]) => {
            const link = {
                id,
                origin_id,
                origin_slot,
                target_id,
                target_slot,
                type
            };
            if (parents.has(id)) link.parentId = parents.get(id);
            return link;
        });
        let groupId = numericMax((data.groups ?? []).map((g) => g.id));
        for (const group of data.groups ?? []) group.id ??= ++groupId;
        const previous = data.state ?? {};
        data.state = {
            ...previous,
            lastGroupId: Math.max(previous.lastGroupId ?? 0, groupId),
            lastNodeId: Math.max(previous.lastNodeId ?? 0, numericMax([data.last_node_id, ...data.nodes.map((n) => n.id)])),
            lastLinkId: Math.max(previous.lastLinkId ?? 0, numericMax([data.last_link_id, ...linkIds])),
            lastRerouteId: Math.max(previous.lastRerouteId ?? 0, numericMax((reroutes ?? []).map((r) => r.id))),
        };
        if (reroutes) data.reroutes = reroutes;
        delete extra.reroutes;
        delete extra.linkExtensions;
        // definitions take the version 1 form too: top-level reroutes, parentId on each link
        for (const definition of definitions) {
            const defExtra = definition.extra;
            if (!defExtra?.reroutes && !defExtra?.linkExtensions) continue;
            const defParents = new Map((defExtra.linkExtensions ?? []).map((e) => [e.id, e.parentId]));
            definition.links = (definition.links ?? []).map((link) => {
                const id = Array.isArray(link) ? link[0] : link?.id;
                const out = Array.isArray(link) ?
                    {
                        id,
                        origin_id: link[1],
                        origin_slot: link[2],
                        target_id: link[3],
                        target_slot: link[4],
                        type: link[5]
                    } :
                    {
                        ...link
                    };
                if (defParents.has(id)) out.parentId = defParents.get(id);
                return out;
            });
            if (defExtra.reroutes) definition.reroutes = defExtra.reroutes;
            delete defExtra.reroutes;
            delete defExtra.linkExtensions;
            if (!Object.keys(defExtra).length) delete definition.extra;
        }
        // Each definition owns an independent link ID space.
        for (const holder of [data, ...definitions]) {
            const table = holder.extra?.linkPresentation;
            if (!table) continue;
            for (const link of holder.links ?? []) {
                if (!link || Array.isArray(link)) continue;
                Object.assign(link, LiteGraph.LLink.presentation(table[link.id]), LiteGraph.LLink.presentation(link));
            }
            delete holder.extra.linkPresentation;
        }
        delete data.last_node_id;
        delete data.last_link_id;
        data.version = 1;
        return data;
    },
};

/**
 * The bundled editor extensions, in registration order. The `full` bundles and the source modules
 * register every one when loaded. The extensions module (`build/litegraph.extensions.js`) registers
 * none: a host picks them with registerBundledExtensions.
 */
export const BUNDLED_EXTENSIONS = [
    autoconnectExtension,
    keyboardHelperExtension,
    renamerExtension,
    quickConnectExtension,
    subgraphToolsExtension,
    nodePacksExtension,
    viewToolsExtension,
    nodePinExtension,
    reroutesExtension,
    linkToolsExtension,
    graphStatusExtension,
    selectionInspectorExtension,
    nodePresetsExtension,
    settingsProfilesExtension,
    problemsExtension,
    executionTraceExtension,
];

/**
 * Registers bundled extensions that are not registered yet, and attaches any canvas given.
 * `only` keeps just the named extensions; `except` leaves the named ones out. Names are the
 * extensions' `name` (for example "litegraph.reroutes"). Unknown names throw, so a typo does not
 * silently load everything.
 * @param {{only?: string[], except?: string[], canvas?: object}} [options]
 * @returns {string[]} the names registered by this call
 */
export function registerBundledExtensions({
    only = null,
    except = [],
    canvas = null
} = {}) {
    const known = new Set(BUNDLED_EXTENSIONS.map((def) => def.name));
    const unknown = [...(only ?? []), ...except].filter((name) => !known.has(name));
    if (unknown.length) throw new RangeError(`registerBundledExtensions: unknown extension ${unknown.join(", ")}`);
    const registered = [];
    for (const def of BUNDLED_EXTENSIONS) {
        if (only && !only.includes(def.name)) continue;
        if (except.includes(def.name) || LiteGraph.extensions?.has(def.name)) continue;
        LiteGraph.registerExtension(def);
        registered.push(def.name);
    }
    if (canvas) LiteGraph.extensions.attachCanvas(canvas);
    return registered;
}