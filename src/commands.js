/**
 * Named, reusable operations shared by keybindings, menus, search and extensions.
 *
 * A command is `{id, run(ctx), label?, category?, when?(ctx), mutatesGraph?}`.
 * - `ctx` is a plain object, usually `{canvas, graph, event}` (see {@link CommandRegistry#contextFor}).
 * - `when(ctx)` decides if the command applies right now; a disabled command is not run.
 * - `mutatesGraph: true` runs the command inside `graph.transact(label, ...)`, so whatever it changes
 *   becomes one undo entry and one revision.
 */
export class CommandRegistry {

    constructor() {
        /** @type {Map<string, object>} */
        this._commands = new Map();
    }

    /**
     * Registers a command. Registering an id again replaces the previous command
     * (the previous one is restored if the replacement is disposed).
     * @param {object} command
     * @returns {() => void} disposer that unregisters this command
     */
    register(command) {
        if (!command || typeof command.id !== "string" || !command.id) {
            throw new TypeError("command.id must be a non-empty string");
        }
        if (typeof command.run !== "function") {
            throw new TypeError(`command ${command.id}: run must be a function`);
        }
        const entry = Object.freeze({ label: command.id, category: "", mutatesGraph: false, ...command });
        const stack = this._commands.get(command.id) ?? [];
        stack.push(entry);
        this._commands.set(command.id, stack);
        return () => {
            const current = this._commands.get(command.id);
            if (!current) return;
            const index = current.indexOf(entry);
            if (index !== -1) current.splice(index, 1);
            if (!current.length) this._commands.delete(command.id);
        };
    }

    /** @returns {object|null} the active command for an id */
    get(id) {
        const stack = this._commands.get(id);
        return stack ? stack[stack.length - 1] : null;
    }

    has(id) {
        return this._commands.has(id);
    }

    /** @returns {object[]} active commands, optionally filtered by category */
    list({ category } = {}) {
        const all = [...this._commands.keys()].map((id) => this.get(id));
        return category === undefined ? all : all.filter((command) => command.category === category);
    }

    /** Builds the usual context for a canvas: the graph shown on it and the selection. */
    contextFor(canvas, extra = {}) {
        const selected = canvas?.selected_nodes ? Object.values(canvas.selected_nodes) : [];
        const items = canvas?.selectedItems ?? selected;
        return { canvas: canvas ?? null, graph: canvas?.graph ?? null, selectedNodes: selected, selectedItems: items, ...extra };
    }

    /** Core canvas commands and their default keys. View/navigation defaults live in keyboard_helper. */
    installCanvasCommands(keys, litegraph) {
        const canvas = (ctx) => !!ctx.canvas?.graph;
        const editable = (ctx) => canvas(ctx) && !ctx.canvas.read_only;
        const selected = (ctx) => !!ctx.selectedItems?.length;
        const canEditHistory = (ctx) => editable(ctx) && litegraph.actionHistory_enabled;
        const add = (id, label, category, when, run, combos = []) => {
            id = `litegraph.${id}`;
            this.register({ id, label, category, when, run });
            for (const combo of combos) keys.add({ combo, commandId: id });
        };
        add("edit.selectAll", "Select all nodes", "selection", canvas, ({ canvas }) => canvas.selectNodes(), ["ctrl+a", "meta+a"]);
        add("edit.copy", "Copy selection", "edit", canvas, ({ canvas }) => canvas.copyToClipboard(), ["ctrl+c", "meta+c"]);
        add("edit.paste", "Paste", "edit", editable, ({ canvas }) => canvas.pasteFromClipboard(false), ["ctrl+v", "meta+v"]);
        add("edit.pasteLinked", "Paste with incoming links", "edit", editable, ({ canvas }) => canvas.pasteFromClipboard(true), ["ctrl+shift+v", "meta+shift+v"]);
        add("edit.delete", "Delete selection", "edit", editable, ({ canvas }) => canvas.deleteSelected(), ["delete"]);
        add("edit.deleteWithLinks", "Delete selection, with the links through selected reroutes", "edit", editable, ({ canvas }) => canvas.deleteSelected({ withLinks: true }), ["shift+delete"]);
        add("edit.backspace", "Delete selection (when Backspace deletion is enabled)", "edit", (ctx) => editable(ctx) && litegraph.backspace_delete, ({ canvas }) => canvas.deleteSelected(), ["backspace"]);
        add("edit.undo", "Undo", "edit", canEditHistory, ({ graph }) => graph.actionHistoryBack(), ["ctrl+z", "meta+z"]);
        add("edit.redo", "Redo", "edit", canEditHistory, ({ graph }) => graph.actionHistoryForward(), ["ctrl+y", "ctrl+shift+z", "meta+shift+z"]);
        add("canvas.menu", "Open context menu (no selection)", "canvas", (ctx) => editable(ctx) && !selected(ctx) && ctx.canvas.allow_interaction,
            ({ canvas }) => canvas.openContextMenuAtPointer());
        add("canvas.details", "Toggle node details (selected or hovered node)", "canvas", (ctx) => canvas(ctx) && !!(ctx.canvas.node_panel || ctx.selectedNodes?.[0] || ctx.canvas.nodeAtKeyboardPointer()),
            ({ canvas, selectedNodes }) => canvas.node_panel ? canvas.node_panel.close() : canvas.openNodePanel(selectedNodes[0] ?? canvas.nodeAtKeyboardPointer()));
        add("canvas.shortcuts", "Open keyboard shortcuts", "canvas", canvas, ({ canvas }) => canvas.showKeyboardShortcuts());
        add("view.fitAll", "Fit the whole graph", "view", canvas, ({ canvas }) => canvas.fitGraph());
        add("view.zoomIn", "Zoom in", "view", canvas, ({ canvas }) => canvas.zoomBy(1.2));
        add("view.zoomOut", "Zoom out", "view", canvas, ({ canvas }) => canvas.zoomBy(1 / 1.2));
        for (const [direction, dx, dy] of [["Left", 1, 0], ["Right", -1, 0], ["Up", 0, 1], ["Down", 0, -1]]) {
            add(`view.pan${direction}`, `Pan ${direction.toLowerCase()} (no selection)`, "view", (ctx) => canvas(ctx) && !selected(ctx),
                ({ canvas }) => canvas.panViewport(dx * 48, dy * 48));
        }
    }

    /** @returns {boolean} true when the command exists and its `when` accepts the context */
    isEnabled(id, ctx = {}) {
        const command = this.get(id);
        if (!command) return false;
        if (typeof command.when !== "function") return true;
        try {
            return !!command.when(ctx);
        } catch (error) {
            console.error?.(`command ${id}: when() failed`, error);
            return false;
        }
    }

    /**
     * Runs a command.
     * @param {string} id
     * @param {object} [ctx]
     * @returns {{executed: boolean, result?: *}} executed is false when the command is unknown or disabled
     * @throws whatever the command throws (a graph-mutating command's transaction is still closed)
     */
    execute(id, ctx = {}) {
        const command = this.get(id);
        if (!command || !this.isEnabled(id, ctx)) return { executed: false };
        const graph = ctx.graph;
        // the history entry is named after the command id (stable, unlike a translated label)
        const result = command.mutatesGraph && typeof graph?.transact === "function"
            ? graph.transact(command.id, () => command.run(ctx))
            : command.run(ctx);
        ctx.canvas?._emit?.("command-executed", { canvas: ctx.canvas, commandId: id, source: ctx.source ?? "api" });
        return { executed: true, result };
    }
}
