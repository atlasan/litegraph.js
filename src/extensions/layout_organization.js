import { LiteGraph } from "../litegraph.js";
import { PanelHost } from "../panels.js";
import { addToolRow, closeToolPanel, openToolPanel, toolButton, toolElement } from "./tool_panel.js";
import { findLayoutSpace, includeLayoutRoutes, layoutFits, layoutMembers, layoutModel, layoutOffsets, layoutUnits, suggestLayoutGroups } from "./layout_geometry.js";

const LAYOUT_PANEL = "layout-groups";
const LAYOUT_AUTO = "LiteGraph.Layout.AutoPlace";
const LAYOUT_GAP = "LiteGraph.Layout.Spacing";
const LAYOUT_SCOPE = "LiteGraph.Layout.Scope";
const LAYOUT_CONFLICT = "No room without changing a group or overlapping another node. Try more space or a smaller selection.";
const LAYOUT_STALE = "The graph or selection changed. Run the command again.";
const layoutFrame = item => item instanceof LiteGraph.LGraphGroup;
const layoutNode = item => LiteGraph.LGraphCanvas.isNodeItem(item);
function layoutTargets(ctx) {
    if (ctx.group) return [ctx.group];
    const selection = ctx.selectedItems ?? ctx.selectedNodes ?? ctx.canvas?.selectedItems ?? [];
    return ctx.node && !selection.includes(ctx.node) ? [ctx.node] : selection;
}
const layoutEditable = ({ canvas, graph }, action = "edit") => !!graph && graph === canvas?.graph && !canvas.read_only &&
    (!LiteGraph.profiles?.active || LiteGraph.profiles.canPerform(action, { canvas, graph }).allowed);

function layoutNotice(canvas, error) {
    canvas.showExecutionNotice?.(error);
    return { moved: 0, error };
}

// No graph transaction spans a library load, an engine promise, or a preview.
// A revision alone misses direct position edits, new selections and a change of document.
function layoutGuard(ctx) {
    const { graph, canvas } = ctx;
    const mount = canvas._placeNewNode;
    const items = () => [...graph._nodes, ...graph._groups, ...graph.reroutes.values(), ...(canvas.selectedItems ?? [])];
    const state = items();
    const geometry = () => {
        const { isLocked } = LiteGraph.LGraphGroup.resolveMembership(graph);
        return JSON.stringify([graph.revision,
            state.map(item => [item.id, ...(item.pos ?? []), ...(item.getBounding?.() ?? []), isLocked(item), item.parentId, item._memberIds]),
            Object.values(graph.links).map(l => [l.id, l.origin_id, l.origin_slot, l.target_id, l.target_slot, l.parentId])]);
    };
    const before = geometry();
    return () => {
        if (mount !== canvas._placeNewNode || !layoutEditable(ctx)) return false;
        const now = items();
        return state.length === now.length && state.every((item, i) => item === now[i]) && before === geometry();
    };
}

function applyLayout(ctx, moves, action) {
    const { graph, canvas } = ctx;
    if (!moves) return layoutNotice(canvas, LAYOUT_CONFLICT);
    if (!layoutEditable(ctx)) return { moved: 0 };
    includeLayoutRoutes(graph, moves);
    const changed = [...moves].filter(([, [x, y]]) => x || y);
    if (!changed.length) return { moved: 0 };
    if (!layoutFits(graph, moves)) return layoutNotice(canvas, LAYOUT_CONFLICT);
    return graph.transact(action, () => {
        for (const [item, [dx, dy]] of changed) {
            item.pos[0] += dx;
            item.pos[1] += dy;
        }
        graph._markChange("layout");
        graph.onGraphChanged({ action });
        graph.setDirtyCanvas(true, true);
        return { moved: changed.length };
    });
}

function layoutLabel(ctx) {
    const items = layoutTargets(ctx);
    if (!items.length && LiteGraph.settings.get(LAYOUT_SCOPE) !== "selection") return "Arrange all";
    if (items.length === 1) {
        if (layoutFrame(items[0])) return "Arrange inside group";
        if (layoutNode(items[0])) return "Find space";
    }
    return "Arrange selection";
}

function canArrange(ctx) {
    if (!layoutEditable(ctx)) return false;
    const items = layoutTargets(ctx);
    if (!items.length) return LiteGraph.settings.get(LAYOUT_SCOPE) !== "selection" && ctx.graph._nodes.length + ctx.graph._groups.length > 1;
    return items.some(item => (layoutNode(item) || layoutFrame(item)) && item.graph === ctx.graph && !LiteGraph.isPositionLocked(item));
}

async function arrangeLayout(ctx, all = false) {
    const { canvas, graph } = ctx;
    let items = layoutTargets(ctx);
    if (all || !items.length) items = [...graph._groups, ...graph._nodes];
    else if (items.length === 1) {
        const item = items[0];
        if (layoutNode(item)) {
            const delta = findLayoutSpace(canvas, item);
            return applyLayout(ctx, delta && new Map([[item, delta]]), "findSpace");
        }
        if (layoutFrame(item)) items = layoutMembers(graph, item);
    }
    if (items.some(item => item.getBounding && item.graph !== graph)) return { moved: 0 };
    const units = layoutUnits(graph, items.filter(i => layoutFrame(i) || layoutNode(i)));
    if (!units) return layoutNotice(canvas, "Overlapping groups share members. Arrange one group at a time.");
    if (units.length < 2) return { moved: 0 };
    const current = layoutGuard(ctx);
    const model = layoutModel(graph, units);
    let engine = ctx.engine ?? LiteGraph.settings.get("LiteGraph.Layout.Engine") ?? "dagre";
    let impl = LiteGraph.layout.get(engine);
    if (!impl) return layoutNotice(canvas, "Unknown layout engine: " + engine);
    const spacing = LiteGraph.settings.get(LAYOUT_GAP);
    const options = { direction: ctx.direction ?? "LR", spacing: { node: spacing, rank: spacing * 2 } };
    try {
        let lib;
        if (impl.library) {
            try { lib = await LiteGraph.LibraryManager.waitForLib(impl.library); }
            catch {
                engine = "layered";
                impl = LiteGraph.layout.get(engine);
            }
        }
        const { positions } = await impl.layout(model, options, lib);
        if (!current()) return layoutNotice(canvas, LAYOUT_STALE);
        return { ...applyLayout(ctx, layoutOffsets(graph, units, positions), "arrange"), engine };
    } catch (error) {
        return layoutNotice(canvas, error.message);
    }
}

function editMembership(ctx) {
    const group = layoutGroup(ctx), { canvas, graph } = ctx;
    closeToolPanel(canvas, LAYOUT_PANEL);
    const current = layoutGuard(ctx);
    const resolved = LiteGraph.LGraphGroup.resolveMembership(graph);
    const chosen = new Set(resolved.direct(group));
    const candidates = new Set([...chosen, ...canvas.selectedItems.filter(item =>
        item !== group && (layoutNode(item) || layoutFrame(item) || graph.reroutes.get(item.id) === item))]);
    const name = item => (item.title || item.type || "Reroute") + " #" + item.id;
    let mode = group.membership;
    return openToolPanel(canvas, {
        id: LAYOUT_PANEL, title: "Group membership",
        setup(panel) {
            panel.addDisposer(canvas.events.on("canvas-graph-changed", () => panel.close()));
        },
        render(panel) {
            const select = toolElement(panel, "select", "lg-input");
            select.setAttribute("aria-label", "Membership");
            for (const value of ["spatial", "persistent"]) {
                const option = toolElement(panel, "option", "", value === "spatial" ? "Spatial" : "Persistent");
                option.value = value;
                select.append(option);
            }
            select.value = mode;
            select.onchange = () => { mode = select.value; panel.refresh(); };
            addToolRow(panel, "", group.title, toolElement(panel, "strong", "property_name", group.title), select);
            const summary = toolElement(panel, "div", "lg-tool-text");
            const apply = toolButton(panel, "Apply", "Save membership", () => {
                if (current()) group.setMembership(mode, chosen);
                else layoutNotice(canvas, LAYOUT_STALE);
                panel.close();
            });
            const update = () => {
                const plan = group._membershipPlan(mode, chosen);
                apply.disabled = !plan;
                if (!plan) {
                    summary.textContent = "Check locked groups, nesting and pending mode restores.";
                    return;
                }
                const before = plan.before.members(group), after = plan.after.members(group);
                const diff = (a, b, sign) => [...a].filter(item => !b.has(item)).map(item => sign + name(item));
                summary.textContent = [after.size + " total", ...diff(after, before, "+ "), ...diff(before, after, "− ")].join(" · ");
            };
            panel.addNote(mode === "spatial" ? "Contents follow the frame. Persistent assignments take priority." :
                "Checked items stay with this group. Select items on the canvas before opening to add them.");
            if (mode === "persistent") for (const item of candidates) {
                const label = toolElement(panel, "label", "lg-tool-text");
                const check = toolElement(panel, "input", "");
                check.type = "checkbox";
                check.checked = chosen.has(item);
                check.onchange = () => {
                    if (check.checked) chosen.add(item);
                    else chosen.delete(item);
                    update();
                };
                const owner = resolved.owners.get(item);
                label.append(check, name(item), owner && owner !== group ? " (move from " + name(owner) + ")" : "");
                addToolRow(panel, "lg-layout-choice", name(item), label);
            }
            addToolRow(panel, "lg-layout-choice", "", summary);
            update();
            panel.footer.append(toolButton(panel, "Cancel", "Discard changes", () => panel.close()), apply);
        },
    });
}

function previewLayoutGroups(ctx) {
    const { canvas, graph } = ctx;
    closeToolPanel(canvas, LAYOUT_PANEL);
    const proposals = suggestLayoutGroups(graph, layoutTargets(ctx));
    if (!proposals.length) return layoutNotice(canvas, "No separate branches can be grouped without capturing other items.");
    const current = layoutGuard(ctx);
    const preview = openToolPanel(canvas, {
        id: LAYOUT_PANEL, title: "Suggest groups",
        setup(panel) {
            panel.addDisposer(canvas.addOverlay(c => {
                if (canvas.graph !== graph) return;
                c.save();
                c.strokeStyle = "#69d5ff";
                c.lineWidth = 2 / canvas.ds.scale;
                c.setLineDash([6 / canvas.ds.scale, 4 / canvas.ds.scale]);
                c.fillStyle = c.strokeStyle;
                c.font = "bold 15px sans-serif";
                c.textAlign = "left";
                for (const { group, enabled } of proposals) {
                    if (!enabled) continue;
                    c.strokeRect(...group._bounding);
                    c.fillText(group.title, group.pos[0] + 10, group.pos[1] + 23);
                }
                c.restore();
            }));
            panel.addDisposer(canvas.events.on("canvas-graph-changed", () => panel.close()));
            panel.addDisposer(() => canvas.setDirty(true, true));
            canvas.setDirty(true, true);
        },
        render(panel) {
            panel.addNote("Choose the frames to add. Nodes stay where they are.");
            const apply = toolButton(panel, "Apply", "Add checked groups in one step", () => {
                if (!current() || !layoutEditable(ctx, "create")) {
                    panel.close();
                    layoutNotice(canvas, LAYOUT_STALE);
                    return;
                }
                const accepted = proposals.filter(p => p.enabled);
                if (accepted.length) graph.transact("addGroups", () => {
                    for (const { group } of accepted) graph.add(group);
                });
                panel.close();
            });
            for (const proposal of proposals) {
                const label = toolElement(panel, "label", "lg-tool-text");
                const check = toolElement(panel, "input", "");
                check.type = "checkbox";
                check.checked = proposal.enabled;
                check.onchange = () => {
                    proposal.enabled = check.checked;
                    apply.disabled = !proposals.some(p => p.enabled);
                    canvas.setDirty(true, true);
                };
                const names = proposal.members.map(n => n.getTitle?.() ?? n.title).join(", ");
                label.append(check, toolElement(panel, "strong", "", proposal.group.title), toolElement(panel, "span", "", names));
                addToolRow(panel, "lg-layout-choice", names, label);
            }
            panel.footer.append(toolButton(panel, "Cancel", "Discard suggestions", () => panel.close()), apply);
        },
    });
    // Start on the side that obscures fewer previews, without changing the saved dock.
    if (preview) {
        const width = canvas.canvas.clientWidth;
        const covered = [0, 0];
        for (const { group } of proposals) {
            const x = (group.pos[0] + canvas.ds.offset[0]) * canvas.ds.scale;
            if (x < preview.offsetWidth) covered[0]++;
            if (x + group.size[0] * canvas.ds.scale > width - preview.offsetWidth) covered[1]++;
        }
        if (covered[0] !== covered[1]) PanelHost.setSide(preview, covered[0] > covered[1] ? "right" : "left");
    }
    return preview;
}

const layoutAlignments = [
    ["left", "Left"], ["centerX", "Horizontal centers"], ["right", "Right"],
    ["top", "Top"], ["centerY", "Vertical centers"], ["bottom", "Bottom"],
    ["gapX", "Equal horizontal gaps"], ["gapY", "Equal vertical gaps"],
];
function layoutGroup(ctx) {
    if (ctx.group) return ctx.group;
    const frames = ctx.selectedItems?.filter(layoutFrame);
    return frames?.length === 1 ? frames[0] : null;
}

export const layoutExtension = {
    name: "litegraph.layout",
    label: "Layout",
    description: "Arrange a selection or a group, align and space nodes, and preview suggested groups. Turn off to restore View Tools layout and ordinary insertion.",
    toggleable: true,
    settings: [
        { id: LAYOUT_AUTO, name: "Find space for new nodes", type: "boolean", default: true,
            tooltip: "On overlap, move only the new node. Off keeps the requested position. Find space is still available manually." },
        { id: LAYOUT_GAP, name: "Arrangement spacing", type: "number", min: 4, max: 200, step: 4, default: 40,
            tooltip: "Gap between nodes in graph units. Columns use twice this distance." },
        { id: LAYOUT_SCOPE, name: "Arrange with no selection", type: "combo", default: "all",
            options: [{ text: "Arrange all", value: "all" }, { text: "Require a selection", value: "selection" }],
            tooltip: "Choose whether the Arrange command can act on the whole graph. Arrange all is always available explicitly." },
    ],
    commands: [
        { id: "litegraph.layout.arrange", category: "layout", label: layoutLabel, when: canArrange, run: ctx => arrangeLayout(ctx) },
        { id: "litegraph.layout.all", category: "layout", label: "Arrange all",
            when: ctx => layoutEditable(ctx) && ctx.graph._nodes.length + ctx.graph._groups.length > 1, run: ctx => arrangeLayout(ctx, true) },
        { id: "litegraph.layout.suggest", category: "layout", label: "Suggest groups…",
            when: ctx => layoutEditable(ctx) && layoutEditable(ctx, "create") && ctx.graph._nodes.length > 1, run: previewLayoutGroups },
        { id: "litegraph.layout.membership", category: "layout", label: "Group membership…",
            when: ctx => layoutEditable(ctx) && layoutGroup(ctx)?.graph === ctx.graph && !LiteGraph.isPositionLocked(layoutGroup(ctx)),
            run: editMembership },
        { id: "litegraph.layout.lock", category: "layout", label: ctx => layoutGroup(ctx)?.extra_fields?.locked ? "Unlock group" : "Lock group",
            when: ctx => layoutEditable(ctx) && layoutGroup(ctx)?.graph === ctx.graph,
            run(ctx) {
                const group = layoutGroup(ctx);
                ctx.graph.transact("groupLock", () => {
                    group.extra_fields ??= {};
                    group.extra_fields.locked = !group.extra_fields.locked;
                    ctx.graph.onGraphChanged({ action: "groupLock" });
                });
                ctx.canvas.setDirty(true, true);
            } },
        ...layoutAlignments.map(([direction, label]) => ({
            id: "litegraph.layout." + direction, category: "layout", label: direction.startsWith("gap") ? label : "Align " + label.toLowerCase(),
            when: ctx => layoutEditable(ctx) && !LiteGraph.isPositionLocked(ctx.anchor) &&
                ctx.selectedNodes?.filter(node => node.graph === ctx.graph && !LiteGraph.isPositionLocked(node)).length >= (direction.startsWith("gap") ? 3 : 2),
            run: ctx => applyLayout(ctx, LiteGraph.LGraphCanvas._alignmentMoves(ctx.selectedNodes, direction, ctx.anchor), "alignNodes"),
        })),
    ],
    menus: {
        canvas(ctx) {
            if (!layoutEditable(ctx)) return [];
            const items = layoutTargets(ctx);
            const entries = [];
            if (canArrange(ctx)) entries.push({ command: "litegraph.layout.arrange" });
            if (items.length || LiteGraph.settings.get(LAYOUT_SCOPE) === "selection") entries.push({ command: "litegraph.layout.all" });
            if (layoutGroup(ctx)) entries.push({ command: "litegraph.layout.membership" }, { command: "litegraph.layout.lock" });
            if (!items.length || items.filter(layoutNode).length > 1) entries.push({ command: "litegraph.layout.suggest" });
            return entries;
        },
        group: ctx => layoutEditable(ctx) ? [{ command: "litegraph.layout.arrange" }, { command: "litegraph.layout.membership" }, { command: "litegraph.layout.lock" }] : [],
        node: ctx => !LiteGraph.isPositionLocked(ctx.node) && canArrange(ctx) ? [{ command: "litegraph.layout.arrange" }] : [],
        alignment: ctx => layoutAlignments.map(([direction, content]) => ({ command: "litegraph.layout." + direction, content }))
            .filter(item => LiteGraph.commands.isEnabled(item.command, ctx)),
    },
    setup(ctx) {
        ctx.onCanvas(canvas => {
            canvas._placeNewNode = node => {
                if (LiteGraph.settings.get(LAYOUT_AUTO) === false || node?.graph !== canvas.graph || canvas.read_only ||
                    LiteGraph.isPositionLocked(node, false)) return;
                const delta = findLayoutSpace(canvas, node);
                if (!delta) {
                    layoutNotice(canvas, "No room in this group. Choose another spot or turn off Find space for new nodes.");
                    return false;
                }
                node.pos[0] += delta[0];
                node.pos[1] += delta[1];
            };
            return () => {
                delete canvas._placeNewNode;
                closeToolPanel(canvas, LAYOUT_PANEL);
            };
        });
    },
};

export function registerExtension_layout(canvas) {
    if (!LiteGraph.extensions?.has(layoutExtension.name)) LiteGraph.registerExtension(layoutExtension);
    if (canvas) LiteGraph.extensions.attachCanvas(canvas);
}

registerExtension_layout();
