import { LiteGraph } from "../litegraph.js";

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
            if (name) sources.push({ node, output, index, name });
        });
    }
    return sources.sort((a, b) => a.name.localeCompare(b.name));
}

function sourceTitle({ node, output, index, name }) {
    return LiteGraph.LGraphCanvas.escapeHTML(name + " · " + (node.title || node.type) + " #" + node.id +
        " · " + (output.label || output.name || "out") + " [" + index + "]");
}

function currentSource(graph, { node, output, index, name }) {
    return graph.getNodeById(node.id) === node && node.outputs?.[index] === output && outputAlias(output) === name;
}

function canBindOutput(source, target, input, count = 1) {
    const { node, output } = source;
    if (!input || node === target || !LiteGraph.isValidConnection(output.type, input.type)) return false;
    return output.type !== LiteGraph.EVENT || LiteGraph.allow_multi_output_for_events ||
        (output.links?.length ?? 0) + count <= 1;
}

// Ordinary typed links remain authoritative. Names never trigger a lookup during execution.
function bindOutput(source, target, index, previous) {
    const link = source.node.connect(source.index, target, index, { fixedInput: true });
    if (!link) return null;
    if (previous) {
        Object.assign(link, LiteGraph.LLink.presentation(previous));
        if (previous.parentId != null) link.parentId = previous.parentId;
    } else link.hidden = true;
    return link;
}

function inputBindings(canvas, target, index) {
    const graph = canvas.graph, view = linkToolViews.get(canvas);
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
    return options.length ? [{ content: previous ? "Rebind to named output…" : "Connect by name…",
        has_submenu: true, submenu: { options } }] : [];
}

function outputBindings(canvas, node, index) {
    const graph = canvas.graph, view = linkToolViews.get(canvas);
    const output = node.outputs[index];
    const name = outputAlias(output);
    const destination = { node, output, index, name };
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
                    graph.onGraphChanged({ action: "nameOutput" });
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
                        graph.onGraphChanged({ action: "moveNamedOutput" });
                        graph.setDirtyCanvas(true, true);
                    }), { rollback: true });
                } catch (error) {
                    if (error !== refused) throw error;
                    canvas.showExecutionNotice("A node refused the connection. No links moved.");
                }
            },
        });
    }
    if (options.length) items.push({ content: "Move name and all links here…", has_submenu: true, submenu: { options } });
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
    when: ({ canvas }) => linkToolViews.has(canvas) && !canvas.read_only && !canvas.live_mode && selectedWires(canvas).some(test),
    run({ canvas }) {
        const graph = canvas.graph;
        const links = selectedWires(canvas).filter(test);
        graph.transact(action + "Links", () => {
            if (action === "delete") {
                graph._withoutFloatingLinks(() => {
                    for (const link of links) if (graph.links[link.id] === link) graph.removeLink(link.id);
                });
            } else {
                for (const link of links) graph.setLinkPresentation(link, { hidden: action === "hide" ? true : null });
            }
        });
        return links.length;
    },
}));

function wireActionMenu(canvas) {
    if (!selectedWires(canvas).length) return [];
    return wireActions.map(({ id }) => ({ command: id }));
}

function linkToolMenu({ canvas, link }) {
    const view = linkToolViews.get(canvas);
    if (!view || !link || canvas.read_only || canvas.live_mode || canvas.graph?.links[link.id] !== link) return [];
    const graph = canvas.graph;
    const current = () => editableLinkView(canvas, view, graph) && graph.links[link.id] === link;
    return [
        { content: link.label ? "Rename link…" : "Name link…", callback: (_value, _options, event) => {
            if (!current()) return;
            view.dialog = canvas.prompt("Link name", link.label ?? "", (text) => {
                if (current()) graph.setLinkPresentation(link, { label: text.trim() || null });
            }, event);
        } },
        ...inputBindings(canvas, graph.getNodeById(link.target_id), link.target_slot),
        { content: canvas.isItemSelected(link) ? "Deselect link" : "Select link", callback: () => {
            if (!current()) return;
            if (canvas.isItemSelected(link)) canvas.deselectItem(link);
            else canvas.selectItem(link, true);
        } },
        ...wireActionMenu(canvas),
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
        const caption = wireCaption(graph, link);
        const from = endpoint(link.origin_id, "outputs", link.origin_slot);
        const to = endpoint(link.target_id, "inputs", link.target_slot);
        return {
            content: LiteGraph.LGraphCanvas.escapeHTML((caption ? caption + " · " : "") + from + " → " + to),
            has_submenu: true,
            // Only build the chosen endpoint menu. Each menu looks up compatible outputs.
            submenu: { get options() {
                return canvas.graph === graph && graph.links[link.id] === link && !canvas.read_only
                    ? canvas.getLinkMenuOptions(link) : [];
            } },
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
            view.badges.push({ left, y, width, links });
        }
    } finally { ctx.restore(); }
}

export const linkToolsExtension = {
    name: "litegraph.link_tools",
    label: "Link tools",
    description: "Name outputs and connect inputs by name from socket menus. Ctrl-click wires or Ctrl+Alt-drag to select them. Click a badge to inspect hidden wires. Alt+L temporarily reveals them. Switching off preserves connections, names and visibility.",
    toggleable: true,
    commands: [...wireActions, {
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
        slot: ({ canvas, node, slot }) => {
            if (!slot || !node || !editableLinkView(canvas, linkToolViews.get(canvas), node.graph)) return [];
            return slot.output ? outputBindings(canvas, node, slot.slot) : inputBindings(canvas, node, slot.slot);
        },
        canvas: ({ canvas }) => {
            if (!canvas?.graph) return [];
            const entries = [{ command: "litegraph.links.reveal" }];
            const selected = selectedWires(canvas);
            if (selected.length && !canvas.read_only) {
                entries.push({ content: "Selected links (" + selected.length + ")", has_submenu: true,
                    submenu: { options: linkToolChoices(canvas, selected) } }, ...wireActionMenu(canvas));
            }
            const links = Object.values(canvas.graph.links).filter(l => l && (l.hidden || wireCaption(canvas.graph, l)));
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
                offRemoved = canvas.graph?.events?.on("link-removed", ({ detail }) => {
                    if (canvas.isItemSelected(detail.link)) canvas.deselectItem(detail.link);
                });
            };
            attach();
            scope.onEvent("canvas-graph-changed", attach);
            scope.addDisposer(canvas.addBoxSelectionHandler((rect, e) => selectWireBox(canvas, rect, e)));
            scope.addDisposer(canvas.addLinkStyle(({ link }) => {
                if (link?.hidden && !canvas.revealHiddenLinks) return { visible: false };
                if (!link) return null;
                const label = wireCaption(canvas.graph, link);
                const style = label ? { label } : null;
                return canvas.isItemSelected(link) ? { ...style, color: "#ffd266", width: 5 } : style;
            }, { active: () => hasStyledLinks(canvas) }));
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
