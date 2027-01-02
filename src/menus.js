/**
 * Context-menu contributions: extensions add items to the canvas and node menus without
 * patching `getCanvasMenuOptions` / `getNodeMenuOptions`.
 *
 * ```js
 * LiteGraph.menus.register("node", (ctx) => [
 *     null,                                        // separator
 *     { command: "litegraph.rename" },             // runs a command (label from the command)
 *     { content: "Log", callback: () => console.log(ctx.node) }, // plain ContextMenu item
 * ]);
 * ```
 *
 * Locations: "canvas" (ctx: {canvas, graph, selectedNodes}), "node" (ctx adds `node`) and
 * "group" for a frame (ctx.group), "alignment" for the Align submenu (optional ctx.anchor),
 * "node-pin", the quick menu of a node's title box (same ctx; shown only when something is contributed),
 * "slot", the standard socket menu (ctx adds node and slot),
 * "link", the link menu (ctx adds `link` and `at`: `{segment, pos}` when opened on a point of the wire;
 * items go after "Add reroute"), and "link-release", the menus of a link released on empty space
 * (ctx adds `dropped`, from LinkConnector.dropOnEmpty, and `event`; items go after the first entry),
 * and "reroute", the menu of a reroute (ctx adds `reroute` and `links`, the links through it; items
 * go after "Remove reroute", once even when the reroute is shared).
 * Contributions are appended after the built-in items, in registration order. A failing provider
 * is skipped (and logged) so one extension cannot break the menu.
 *
 * Item ids (D2 of the host runtime contract): built-in canvas and node items carry a stable `id`
 * ("canvas.add-node", "node.rename"…, listed in the guide), a `{command}` item takes the command
 * id unless it gives one. `hide(ids, {canvas})` removes items by id from the canvas and node menus
 * (top level and fixed submenus), on one canvas or on all of them.
 */
export class MenuRegistry {

    static LOCATIONS = ["canvas", "node", "node-pin", "group", "alignment", "link", "link-release", "reroute", "slot"];

    /** @param {import("./commands.js").CommandRegistry} commands */
    constructor(commands) {
        this.commands = commands;
        /** @type {Map<string, Array<(ctx: object) => Array<object|null>>>} */
        this._providers = new Map();
        /** hidden item ids for every canvas: id → count of hide() calls holding it */
        this._hidden = new Map();
        /** @type {WeakMap<object, Map<string, number>>} hidden item ids per canvas */
        this._hiddenByCanvas = new WeakMap();
    }

    /**
     * Hides menu items by id, on one canvas (`{canvas}`) or on every canvas.
     * @param {string|string[]} ids
     * @param {{canvas?: object}} [options]
     * @returns {() => void} disposer: shows them again (each hide() is undone on its own)
     */
    hide(ids, { canvas = null } = {}) {
        const list = (Array.isArray(ids) ? ids : [ids]).filter((id) => typeof id === "string" && id);
        let map = this._hidden;
        if (canvas) {
            map = this._hiddenByCanvas.get(canvas);
            if (!map) this._hiddenByCanvas.set(canvas, (map = new Map()));
        }
        for (const id of list) map.set(id, (map.get(id) ?? 0) + 1);
        let done = false;
        return () => {
            if (done) return;
            done = true;
            for (const id of list) {
                const count = (map.get(id) ?? 0) - 1;
                if (count > 0) map.set(id, count);
                else map.delete(id);
            }
        };
    }

    /** true when the item id is hidden on that canvas (or on every canvas) */
    isHidden(id, canvas = null) {
        if (this._hidden.has(id)) return true;
        return !!canvas && !!this._hiddenByCanvas.get(canvas)?.has(id);
    }

    /**
     * Removes hidden items from a menu list in place, also from fixed submenus (`submenu.options`),
     * and drops the separators that leaves doubled or at either end.
     * @returns {Array<object|null>} the same array
     */
    filterHidden(options, canvas = null) {
        if (!Array.isArray(options)) return options;
        const local = canvas ? this._hiddenByCanvas.get(canvas) : null;
        if (!this._hidden.size && !local?.size) return options;
        const strip = (list) => {
            let removed = false;
            for (let i = list.length - 1; i >= 0; i--) {
                const item = list[i];
                if (item && typeof item === "object") {
                    if (typeof item.id === "string" && (this._hidden.has(item.id) || local?.has(item.id))) {
                        list.splice(i, 1);
                        removed = true;
                        continue;
                    }
                    if (Array.isArray(item.submenu?.options)) strip(item.submenu.options);
                }
            }
            if (!removed) return;
            for (let i = list.length - 1; i >= 0; i--) {
                if (list[i] === null && (i === 0 || i === list.length - 1 || list[i - 1] === null)) list.splice(i, 1);
            }
        };
        strip(options);
        return options;
    }

    /**
     * @param {"canvas"|"node"|"node-pin"|"group"|"alignment"|"link"|"link-release"|"reroute"|"slot"} location
     * @param {(ctx: object) => Array<object|null>|null|undefined} provider
     * @returns {() => void} disposer
     */
    register(location, provider) {
        if (!MenuRegistry.LOCATIONS.includes(location)) throw new Error(`unknown menu location ${location}`);
        if (typeof provider !== "function") throw new TypeError("menu provider must be a function");
        const list = this._providers.get(location) ?? [];
        list.push(provider);
        this._providers.set(location, list);
        return () => {
            const index = list.indexOf(provider);
            if (index !== -1) list.splice(index, 1);
        };
    }

    /** true when a provider is registered for the location */
    has(location) {
        return !!this._providers.get(location)?.length;
    }

    /** Converts `{command: id}` shorthands into ContextMenu items bound to the context. */
    _toItem(item, ctx) {
        if (!item || typeof item !== "object" || typeof item.command !== "string") return item;
        const command = this.commands?.get(item.command);
        if (!command) return null;
        const label = item.content ?? (typeof command.label === "function" ? command.label(ctx) : command.label);
        return {
            ...item,
            id: item.id ?? item.command,
            content: label,
            disabled: item.disabled ?? !this.commands.isEnabled(item.command, ctx),
            callback: () => { this.commands.execute(item.command, { ...ctx, source: "menu" }); },
        };
    }

    /**
     * Collects the contributed items for a location.
     * @returns {Array<object|null>} ContextMenu items (null = separator)
     */
    collect(location, ctx = {}) {
        const items = [];
        for (const provider of [...(this._providers.get(location) ?? [])]) {
            let contributed;
            try {
                contributed = provider(ctx);
            } catch (error) {
                console.error?.(`menu provider for ${location} failed`, error);
                continue;
            }
            if (!Array.isArray(contributed)) continue;
            for (const item of contributed) {
                const converted = this._toItem(item, ctx);
                if (converted !== null || item === null) items.push(converted);
            }
        }
        return items;
    }

    /** Appends contributions to a built-in option list and removes hidden items (returns the same array). */
    contribute(location, ctx, options) {
        const items = this.collect(location, ctx);
        if (items.length && Array.isArray(options)) options.push(...items);
        return this.filterHidden(options, ctx?.canvas ?? null);
    }
}
