import { LiteGraph } from "./litegraph.js";

/**
 * The node palette's data (Wave 4d, decision W4-7): node types grouped by pack and category,
 * search, favourites and recently used types. The Editor draws it as a DOM panel; other hosts
 * can draw their own from the same data.
 *
 * Favourites live in the setting `LiteGraph.Palette.Favorites`, recently used types in
 * `LiteGraph.Palette.Recent`, so they persist with the other settings. Both go through the node
 * search's usage store (LiteGraph.nodeSearch.usage), so search ranking sees them too.
 */
export class NodePalette {

    static RECENT_LIMIT = 12;

    /** previews do not build nodes of types that open devices or contexts */
    static PREVIEW_SKIP_CAPABILITIES = ["audio", "webgl", "midi", "sys"];

    constructor(host) {
        this.host = host;
        this._previews = new Map();
    }

    get _settings() {
        return this.host?.settings ?? null;
    }

    _list(id) {
        const value = this._settings?.has?.(id) ? this._settings.get(id) : [];
        return Array.isArray(value) ? value.filter((type) => typeof type === "string") : [];
    }

    /** the definitions the palette offers: not hidden, supported here, deprecated only on request */
    definitions({ includeDeprecated = false } = {}) {
        const host = this.host;
        return this._listed(host.listNodeDefinitions?.({ includeDeprecated, supportedOnly: true }) ?? []);
    }

    /** what a palette can show at all: subgraph inputs and outputs are added from their subgraph instead */
    _listed(definitions) {
        return definitions.filter((def) => !def.hidden && !def.type.startsWith("graph/input") && !def.type.startsWith("graph/output"));
    }

    /**
     * Definitions matching a query (through LiteGraph.nodeSearch) or every one, with a
     * `favorite` flag, optionally limited to a pack, a category or the favourites. With `graph`,
     * only the types that belong in that graph (see acceptsInGraph); without it, every type.
     * Only types the active flavour offers (LiteGraph.packs); a query also lists the others with `is:all`.
     * @param {{query?: string, pack?: string, category?: string, favoritesOnly?: boolean, sort?: string, graph?: object, canvas?: object}} [options]
     *   `graph` and `canvas` also apply their node profile (LiteGraph.profiles)
     * @returns {Array<object>} definitions (frozen) wrapped as `{...def, favorite}`
     */
    list({ query = "", pack, category, favoritesOnly = false, sort, graph, canvas } = {}) {
        const favorites = new Set(this.favorites());
        const nodeSearch = this.host.nodeSearch;
        const search = query ? nodeSearch : null;
        // the same rule as the search box, Add Node and the wire suggestions
        const offered = nodeSearch?.offering({ graph, canvas, anyGraph: graph === undefined, query: search ? nodeSearch.constructor.parseQuery(query) : undefined })
            ?? ((def) => this.offers(def.type) && (graph === undefined || this.acceptsInGraph(def.type, graph)));
        const eligible = (nodeSearch ? this._listed(this.host.listNodeDefinitions()) : this.definitions())
            .filter((def) => offered(def)
                && (pack === undefined || (def.pack?.id ?? "") === pack)
                && (category === undefined || def.category === category || def.category.startsWith(category + "/"))
                && (!favoritesOnly || favorites.has(def.type)));
        const defs = search
            ? search.search(query, { types: eligible.map((def) => def.type), sort, probe: search.constructor.probeSetting?.() ?? false }).map(({ def }) => def)
            : eligible.sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
        return defs.map((def) => ({ ...def, favorite: favorites.has(def.type) }));
    }

    /**
     * Whether a node type belongs in a graph's palette: its `filter` equals the graph's (both
     * absent for ordinary graphs), the rule the canvas menu uses. Shader types stay in shader graphs.
     * @param {string} type
     * @param {{filter?: string}|null} graph
     * @returns {boolean}
     */
    acceptsInGraph(type, graph) {
        const ctor = this.host.registered_node_types?.[type];
        return !!ctor && (ctor.filter ?? null) === (graph?.filter ?? null);
    }

    /** Whether the active flavour offers a type (LiteGraph.packs.offersType); true without a pack registry. */
    offers(type) {
        return this.host.packs?.offersType?.(type) ?? true;
    }

    /** Search sections use the shared sort and grouping. Browse sections use groups(). */
    searchGroups({ groupBy, ...options } = {}) {
        const items = this.list(options);
        const search = this.host.nodeSearch;
        if (!search) return items.length ? [{ key: "", label: "", items }] : [];
        return search.groupResults(items.map((def) => ({ def })), groupBy)
            .map((group) => ({ ...group, items: group.items.map(({ def }) => def) }));
    }

    /**
     * Definitions grouped by pack, then by category.
     * @returns {Array<{pack: {id: string, title: string, builtin: boolean}, categories: Array<{category: string, items: object[]}>}>}
     */
    groups(options = {}) {
        const byPack = new Map();
        for (const def of this.list(options)) {
            const id = def.pack?.id ?? "";
            if (!byPack.has(id)) {
                const manifest = id ? this.host.packs?.get(id) : null;
                byPack.set(id, { pack: { id, title: manifest?.title ?? (id || "Other"), builtin: !!def.pack?.builtin }, categories: new Map() });
            }
            const group = byPack.get(id);
            const category = def.category || "";
            if (!group.categories.has(category)) group.categories.set(category, []);
            group.categories.get(category).push(def);
        }
        return [...byPack.values()]
            .sort((a, b) => (a.pack.builtin === b.pack.builtin ? a.pack.title.localeCompare(b.pack.title) : a.pack.builtin ? 1 : -1))
            .map((group) => ({ pack: group.pack, categories: [...group.categories].map(([category, items]) => ({ category, items })) }));
    }

    /** Preview a section/pack inventory without constructing or executing any nodes. */
    starterPreview({ pack, category } = {}) {
        return this.host.listNodeDefinitions({ category, includeHidden: false }).filter((def) => !pack || def.pack?.id === pack)
            .sort((a, b) => a.category.localeCompare(b.category) || a.type.localeCompare(b.type))
            .map((def) => {
                const sensitive = def.capabilities.filter((cap) => !["browser", "node"].includes(cap));
                const reason = def.hidden || def.deprecated ? "Hidden or deprecated type"
                    : ["graph/input", "graph/output"].includes(def.type) ? "Subgraph interface type"
                    : !this.host.isNodeTypeSupported(def.type) ? "Unavailable in this host"
                    : sensitive.length ? `Requires individual setup: ${sensitive.join(", ")}` : "";
                return { type: def.type, title: def.title, category: def.category, pack: def.pack?.id ?? "",
                    description: def.description, suggestedDescription: def.description ? "" : `Explore ${def.title} (${def.type}).`,
                    usage: def.usage, reason };
            });
    }

    /** Append an organized, disconnected inventory in one undo step. Never starts the graph. */
    insertStarter(canvas, options = {}) {
        const graph = canvas?.graph;
        if (!graph || canvas.read_only) throw new Error("An editable graph is required");
        if (graph.status === this.host.LGraph.STATUS_RUNNING) throw new Error("Stop the graph before adding a starter workflow");
        const entries = this.starterPreview(options);
        const nodes = [], skipped = entries.filter((entry) => entry.reason).map((entry) => ({ type: entry.type, reason: entry.reason }));
        // Append below all existing content, preserving manual layouts and annotations.
        let y = Math.max(80, ...graph._nodes.map((node) => node.pos[1] + node.size[1] + 120),
            ...graph._groups.map((group) => group.pos[1] + group.size[1] + 120));
        // Lay out each section independently, then pack its measured bounds into rows.
        const rowWidth = Math.max(1100, Math.min(3600, (canvas.cssWidth || 1200) * 2));
        let nextX = 40, rowBottom = y;
        graph.transact("starterWorkflow", () => {
            for (const category of new Set(entries.map((entry) => entry.category))) {
                const section = [];
                let x = 80, localY = 100, rowHeight = 0;
                for (const entry of entries.filter((item) => item.category === category && !item.reason)) {
                    let node;
                    try { node = this.host.createNode(entry.type); }
                    catch (error) { skipped.push({ type: entry.type, reason: String(error?.message ?? error) }); continue; }
                    if (!node) { skipped.push({ type: entry.type, reason: "Constructor failed" }); continue; }
                    node.pos = [x, localY];
                    if (!graph.add(node)) { skipped.push({ type: entry.type, reason: "Not allowed here" }); continue; }
                    nodes.push(node);
                    section.push(node);
                    rowHeight = Math.max(rowHeight, node.size[1] + 70);
                    x += Math.max(220, node.size[0] + 50);
                    if (section.length % 3 === 0) { x = 80; localY += rowHeight; rowHeight = 0; }
                }
                if (section.length) {
                    const group = new this.host.LGraphGroup(category || "Nodes");
                    group.resizeTo(section, 30);
                    if (nextX > 40 && nextX + group.size[0] > rowWidth + 40) {
                        nextX = 40;
                        y = rowBottom + 60;
                    }
                    const dx = nextX - group.pos[0], dy = y - group.pos[1];
                    for (const node of section) {
                        node.pos[0] += dx;
                        node.pos[1] += dy;
                    }
                    group.pos = [nextX, y];
                    graph.add(group);
                    nextX += group.size[0] + 60;
                    rowBottom = Math.max(rowBottom, y + group.size[1]);
                }
            }
        }, { rollback: true });
        canvas.selectNodes?.(nodes);
        canvas.setDirty?.(true, true);
        return { nodes, skipped, entries };
    }

    /** the search's usage store (LiteGraph.nodeSearch.usage), which owns favourites and recents */
    get _usage() {
        return this.host?.nodeSearch?.usage ?? null;
    }

    /** @returns {string[]} favourite node types */
    favorites() {
        return this._usage?.favorites() ?? this._list("LiteGraph.Palette.Favorites");
    }

    isFavorite(type) {
        return this.favorites().includes(type);
    }

    /** Adds or removes a favourite; returns whether it is now a favourite. */
    toggleFavorite(type, on = !this.isFavorite(type)) {
        if (this._usage) return this._usage.toggleFavorite(type, on);
        const list = this.favorites().filter((entry) => entry !== type);
        if (on) list.push(type);
        this._settings?.set("LiteGraph.Palette.Favorites", list);
        return on;
    }

    /** @returns {string[]} recently used node types, newest first (at most RECENT_LIMIT) */
    recent() {
        const recent = this._usage?.recent() ?? this._list("LiteGraph.Palette.Recent");
        return recent.filter((type) => this.host.getNodeDefinition(type)).slice(0, NodePalette.RECENT_LIMIT);
    }

    /** Records that a type was inserted (NodeSearchUsage.record: recents and search frequency). */
    recordUse(type) {
        if (typeof type !== "string" || !type) return;
        if (this._usage) { this._usage.record(type); return; }
        const list = [type, ...this.recent().filter((entry) => entry !== type)].slice(0, NodePalette.RECENT_LIMIT);
        this._settings?.set("LiteGraph.Palette.Recent", list);
    }

    /**
     * What a preview draws: title, icon, colours and slots, from the definition when it declares
     * its slots, else from a node built for the purpose (never added to a graph).
     * @returns {{type: string, title: string, icon: *, color: string|null, bgcolor: string|null,
     *   inputs: Array<{name: string, type: *}>, outputs: Array<{name: string, type: *}>}|null}
     */
    preview(type) {
        const def = this.host.getNodeDefinition?.(type);
        if (!def) return null;
        const slot = (s) => ({ name: s.label ?? s.name ?? "", type: s.type });
        if (this._previews.has(type)) return this._previews.get(type);
        let inputs = def.inputs?.map(slot) ?? null;
        let outputs = def.outputs?.map(slot) ?? null;
        let color = null;
        let bgcolor = null;
        const skip = (def.capabilities ?? []).some((capability) => NodePalette.PREVIEW_SKIP_CAPABILITIES.includes(capability));
        if ((!inputs || !outputs) && !skip) {
            try {
                const node = this.host.createNode(type);
                inputs ??= (node?.inputs ?? []).map(slot);
                outputs ??= (node?.outputs ?? []).map(slot);
                color = node?.color ?? node?.constructor?.color ?? null;
                bgcolor = node?.bgcolor ?? node?.constructor?.bgcolor ?? null;
            } catch {
                inputs ??= [];
                outputs ??= [];
            }
        }
        const preview = { type, title: def.title, icon: def.icon ?? null, color, bgcolor, inputs: inputs ?? [], outputs: outputs ?? [] };
        this._previews.set(type, preview);
        return preview;
    }

    /**
     * Inserts a node of `type` at a graph position, selected, as one undo step, and records the use.
     * @returns {object|null} the node
     */
    insert(canvas, type, pos) {
        const graph = canvas?.graph;
        if (!graph) return null;
        if (this.host.profiles?.active && !this.host.profiles.permits("create", graph, { canvas, type })) return null;
        const node = LiteGraph.LGraphCanvas._insertNode(canvas, "paletteInsert", () => {
            const added = this.host.createNode(type);
            if (!added) return null;
            added.pos = [Math.round(pos[0]), Math.round(pos[1])];
            return graph.add(added);
        });
        if (!node) return null;
        this.recordUse(type);
        canvas.selectNodes?.([node]);
        canvas.setDirty?.(true, true);
        return node;
    }
}
