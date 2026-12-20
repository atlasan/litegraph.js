import { LiteGraph } from "../litegraph.js";

// Only presentation intent belongs to the graph. Every view owns its reveal switch and hit areas.
const linkToolViews = new WeakMap();

function linkToolMenu({ canvas, link }) {
    const view = linkToolViews.get(canvas);
    if (!view || !link || canvas.read_only) return [];
    const graph = canvas.graph;
    const current = () => linkToolViews.get(canvas) === view && canvas.graph === graph &&
        !canvas.read_only && graph?.links[link.id] === link;
    return [
        { content: link.label ? "Rename link…" : "Name link…", callback: (_value, _options, event) => {
            if (!current()) return;
            view.dialog = canvas.prompt("Link name", link.label ?? "", (text) => {
                if (current()) graph.setLinkPresentation(link, { label: text.trim() || null });
            }, event);
        } },
        { content: link.hidden ? "Show link" : "Hide link", callback: () => {
            if (current()) graph.setLinkPresentation(link, { hidden: link.hidden ? null : true });
        } },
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
        const from = endpoint(link.origin_id, "outputs", link.origin_slot);
        const to = endpoint(link.target_id, "inputs", link.target_slot);
        return {
            content: LiteGraph.LGraphCanvas.escapeHTML((link.label ? link.label + " · " : "") + from + " → " + to),
            has_submenu: true,
            submenu: { options: canvas.getLinkMenuOptions(link) },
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
        if (!sockets.has(key)) sockets.set(key, { node, input, slot, links: [] });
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
        for (const { node, input, slot, links } of sockets.values()) {
            const [x, anchorY] = node.getConnectionPos(input, slot);
            const first = links[0];
            const name = links.every(l => l.label === first.label) ? first.label : null;
            const caption = name ? (name.length > 18 ? name.slice(0, 17) + "…" : name) : "#" + first.id;
            const text = links.length === 1 ? caption : (name ? caption + " · " : "") + links.length + " links";
            const width = Math.min(155, ctx.measureText(text).width + 16);
            const dir = node.getSlotDir(input, slot);
            const vertical = dir === LiteGraph.UP || dir === LiteGraph.DOWN;
            const y = anchorY + (vertical ? (dir === LiteGraph.UP ? -18 : 18) : 0);
            const left = vertical ? x - width / 2 : dir === LiteGraph.LEFT ? x - 10 - width : x + 10;
            ctx.fillStyle = "#183548";
            ctx.strokeStyle = "#77bfd9";
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(left, y - 8, width, 16, 5);
            else ctx.rect(left, y - 8, width, 16);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#e3f7ff";
            ctx.fillText(text, left + width / 2, y, width - 8);
            view.badges.push({ left, y, width, links });
        }
    } finally { ctx.restore(); }
}

export const linkToolsExtension = {
    name: "litegraph.link_tools",
    label: "Link tools",
    description: "Name or hide a wire in its menu. Click a hidden endpoint badge to inspect its links. Alt+L temporarily reveals hidden wires in this view. Switching off keeps saved names and visibility.",
    toggleable: true,
    commands: [{
        id: "litegraph.links.reveal",
        category: "view",
        label: ({ canvas }) => canvas?.revealHiddenLinks ? "Restore hidden links" : "Reveal hidden links",
        when: ({ canvas }) => !!canvas?.graph && linkToolViews.has(canvas),
        run({ canvas }) {
            const view = linkToolViews.get(canvas);
            canvas.revealHiddenLinks = !canvas.revealHiddenLinks;
            view.badges = [];
            canvas.setDirty(true, true);
            return canvas.revealHiddenLinks;
        },
    }],
    keybindings: [{ combo: "alt+l", commandId: "litegraph.links.reveal" }],
    menus: {
        link: linkToolMenu,
        canvas: ({ canvas }) => {
            if (!canvas?.graph) return [];
            const entries = [{ command: "litegraph.links.reveal" }];
            const links = Object.values(canvas.graph.links).filter(l => l?.hidden || l?.label);
            if (links.length && !canvas.read_only) entries.push({
                content: "Named and hidden links…", has_submenu: true, submenu: { options: linkToolChoices(canvas, links) },
            });
            return entries;
        },
    },
    setup(ctx) {
        ctx.onCanvas((canvas, scope) => {
            const view = { badges: [], dialog: null };
            linkToolViews.set(canvas, view);
            const reset = () => {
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
            scope.onEvent("canvas-graph-changed", reset);
            scope.addDisposer(canvas.addLinkStyle(({ link }) => {
                if (link?.hidden && !canvas.revealHiddenLinks) return { visible: false };
                return link?.label ? { label: link.label } : null;
            }));
            scope.addDisposer(canvas.addOverlay(ctx => drawLinkToolBadges(canvas, ctx, view)));
            scope.addDisposer(canvas.addPressHandler("overlay", ({ pos: [x, y] }, event) => {
                const badge = view.badges.find(b => x >= b.left && x <= b.left + b.width && Math.abs(y - b.y) <= 8);
                if (!badge || canvas.read_only || canvas.live_mode) return false;
                canvas.pointer.onClick = () => {
                    if (linkToolViews.get(canvas) !== view) return;
                    const links = badge.links.filter(l => l.hidden && canvas.graph?.links[l.id] === l);
                    if (links.length === 1) canvas.showLinkMenu(links[0], event);
                    else if (links.length) LiteGraph.ContextMenu(linkToolChoices(canvas, links), { event, title: "Hidden links" }, canvas.getCanvasWindow());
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

registerExtension_linkTools();
