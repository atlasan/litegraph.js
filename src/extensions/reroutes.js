import { LiteGraph } from "../litegraph.js";
import { LinkConnector } from "../linkconnector.js";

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
export const REROUTE_SETTINGS = [
    { id: ID + "Drag", name: "Dragging a reroute", type: "combo", default: "move", options: [
        { text: "Moves it (Shift-drag starts a link)", value: "move" }, { text: "Starts a link from it (Shift-drag moves it)", value: "link" },
    ], tooltip: "For a reroute a link runs through. A link started from a reroute leaves the output that feeds it and is routed through it. With this extension off, a drag moves and Shift-drag starts a link." },
    { id: ID + "FloatingDrag", name: "Dragging a reroute that is connected on one side only", type: "combo", default: "connect", options: [
        { text: "Starts a link through its whole chain (Shift-drag moves it)", value: "connect" },
        { text: "Starts a link through the chain up to it", value: "connect-here" },
        { text: "Moves it, as a connected reroute", value: "move" },
    ], tooltip: "A floating chain hangs from an output or an input. Dragging one of its reroutes starts a link from that slot, routed through the chain: to an input when it hangs from an output, from an output when it hangs from an input. Drop it on a slot to finish the connection." },
    { id: ID + "DoubleClick", name: "Double click on a reroute", type: "combo", default: "select-chain", options: [
        { text: "Selects its chain", value: "select-chain" }, { text: "Removes it", value: "remove" }, { text: "Nothing", value: "none" },
    ], tooltip: "The chain is every reroute on the links that pass through it. Delete removes selected reroutes; Alt+click removes one; Shift+Delete also removes their links." },
    { id: ID + "AltClick", name: "Alt+click removes", type: "boolean", default: true,
        tooltip: "Alt+click on a reroute removes it (its links stay, routed through the rest of the chain); on a wire it deletes the link. Off: Alt+click acts as a plain click." },
    { id: ID + "DropOnReroute", name: "Drop a link on a reroute", type: "boolean", default: true,
        tooltip: "Connects through the reroute: from an input it taps the reroute's source; from an output it rewires every link through it; on a floating chain it makes a link again. A ring and a hint show what a drop does, or why not. Off: a reroute is empty canvas for a dropped link." },
    { id: ID + "WireDrag", name: "Dragging a wire", type: "combo", default: "off", options: [
        { text: "Nothing: pan and select as on empty canvas", value: "off" },
        { text: "Adds a reroute and bends the wire", value: "reroute" }, { text: "Moves the link's target end", value: "move-input" },
    ], tooltip: "The wire body, away from its centre marker. Off by default, so a drag never adds reroutes by accident: double click the wire, or drag its centre marker, to add one. Shift-drag always moves the target end." },
    { id: ID + "MarkerDrag", name: "Dragging a link's centre marker", type: "combo", default: "reroute", options: [
        { text: "Adds a reroute there and moves it", value: "reroute" }, { text: "Moves the link's target end", value: "move-input" },
    ], tooltip: "The circle in the middle of a direct link: the one place a drag creates a reroute by default. A click opens the link menu; Shift-drag moves the target end." },
    { id: ID + "WireDoubleClick", name: "Double click on a wire", type: "boolean", default: true,
        tooltip: "Adds a reroute where you double click, in that segment of the wire, and selects it. Off: the double click acts as on empty canvas." },
    { id: ID + "WireMenu", name: "Right click on a wire", type: "boolean", default: true,
        tooltip: "Opens the link menu with Add reroute here at that point. Off: the canvas menu opens, as on empty canvas. The link's centre marker always opens its menu." },
    { id: ID + "NodeOnWire", name: "Node dropped on a wire", type: "combo", default: "off", options: [
        { text: "Stays where it is dropped", value: "off" }, { text: "Is inserted into that link", value: "insert" },
    ], tooltip: "Insert: a single node with no links of its own, dragged onto a wire, goes into that link where it was dropped, in the move's undo step." },
    { id: ID + "Waypoints", name: "Waypoints while dragging a link", type: "boolean", default: true,
        tooltip: "Off: no waypoints at all (the key and the click below do nothing). On: the link goes on from each waypoint and connects through them in order; Escape removes them." },
    { id: ID + "WaypointKey", name: "Waypoint key", type: "text", default: "r",
        tooltip: "The key that drops a waypoint at the pointer while a link is dragged: a single key such as r, or a key name such as Insert. Empty: no key.", examples: ["r", "w", "Insert"] },
    { id: ID + "ClickToConnectClick", name: "Click on empty canvas while click-connecting", type: "combo", default: "waypoint", options: [
        { text: "Drops a waypoint (a double click ends the link)", value: "waypoint" }, { text: "Ends the link there", value: "end" },
    ], tooltip: "Ending the link on empty canvas opens the release menu. Only used with click to connect (LiteGraph.Canvas.ClickToConnect)." },
    { id: ID + "ReleaseMenuReroute", name: "Add reroute here in the release menu", type: "boolean", default: true,
        tooltip: "The menu of a link released on empty space offers a reroute at that point, kept as a floating chain on the slot to finish later." },
    { id: ID + "MenuNodeRoute", name: "A node picked from the release menu takes the route", type: "boolean", default: true,
        tooltip: "Its link runs through the waypoints of the drag, or the reroutes of a moved link. Off: the new link is direct, and the waypoints stay as a floating chain." },
    { id: ID + "StraightenTo", name: "Straighten reroutes (Q) lines them up with", type: "combo", default: "source", options: [
        { text: "The source side: the output, or the reroute before", value: "source" },
        { text: "The target side: the input, or the reroute after", value: "target" },
    ], tooltip: "The command Straighten reroutes (key Q) moves the selected reroutes, or the hovered one, to the height of the point before them on their route, as Unreal's Q does; selected neighbours end up on one line. A floating chain uses the end it has." },
    { id: ID + "Shape", name: "Reroute look", type: "combo", default: "ring", options: [
        { text: "A ring with an arrow showing the flow", value: "ring" }, { text: "A dot (classic)", value: "dot" },
    ], tooltip: "The ring points from the output toward the input, so a reroute does not look like a link's centre marker. Zoomed out below half size it is drawn as a plain dot. With this extension off, the classic dot." },
    { id: ID + "RingSize", name: "Reroute ring size", type: "number", default: 6, min: 3, max: 20, step: 1, unit: "px",
        tooltip: "Radius of the ring at zoom 1, in graph units. The reroute can be grabbed at least this far out (and at least LiteGraph.Canvas.Reroute.HitRadius screen pixels)." },
    { id: ID + "Tangents", name: "Curves through reroutes", type: "combo", default: "smooth", options: [
        { text: "Pass smoothly, along the line between the neighbours", value: "smooth" }, { text: "Leave rightwards and arrive leftwards (classic)", value: "horizontal" },
    ], tooltip: "Smooth: at each reroute the curve follows the direction from the point before it to the point after it, so a route that turns back does not loop. Only the spline link style uses it; linear and straight links keep their corners." },
    { id: ID + "ChainHover", name: "Highlight the route under the pointer", type: "boolean", default: true,
        tooltip: "Hovering a reroute highlights every link that runs through it, along their whole path, and rings the reroutes on those links." },
    { id: ID + "FloatingHint", name: "Hint on unconnected reroutes", type: "boolean", default: true,
        tooltip: "Hovering a reroute that hangs from one slot only shows what can be done with it: drag it to connect, or drop a link on it." },
    { id: ID + "Nub", name: "Link handle on a hovered reroute", type: "boolean", default: true,
        tooltip: "A small handle on the flow side of a hovered or selected ring: dragging it starts a new link from the reroute's source, routed through it (as Shift-drag does). Needs the ring look." },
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
    for (const reroute of targetReroutes(canvas)) for (const id of used.get(reroute.id) ?? []) links.add(graph.links[id]);
    for (const node of Object.values(canvas.selected_nodes ?? {})) {
        for (const input of node.inputs ?? []) if (input.link != null) links.add(graph.links[input.link]);
        for (const output of node.outputs ?? []) for (const id of output.links ?? []) links.add(graph.links[id]);
    }
    if (!links.size && canvas.over_link_center && graph.links[canvas.over_link_center.id] === canvas.over_link_center) links.add(canvas.over_link_center);
    return [...links].filter((link) => link && link.parentId !== undefined);
}

/** the wire under the pointer (keyboard commands), or the hovered link's centre */
function wireUnderPointer(canvas) {
    const [x, y] = canvas.graph_mouse ?? [NaN, NaN];
    const hit = Number.isFinite(x) ? canvas.wireAt(x, y) : null;
    if (hit) return { link: hit.link, segment: hit.segment, pos: [hit.pos[0], hit.pos[1]] };
    const link = canvas.over_link_center;
    if (link?._pos && !link._markerHidden && canvas.graph?.links[link.id] === link) {
        return { link, segment: canvas.graph.getRerouteChain(link).length, pos: [link._pos[0], link._pos[1]] };
    }
    return null;
}

const editable = (ctx) => !!ctx.canvas?.graph && !ctx.canvas.read_only;

/** the reroute commands (category "reroute") */
const REROUTE_COMMANDS = [
    {
        id: "litegraph.reroute.straighten",
        label: "Straighten reroutes (line up with their source)",
        category: "reroute",
        mutatesGraph: true,
        when: (ctx) => editable(ctx) && targetReroutes(ctx.canvas).length > 0,
        run: ({ canvas }) => canvas.graph.straightenReroutes(targetReroutes(canvas).map((r) => r.id), { to: rerouteSetting("StraightenTo", "source") }),
    },
    {
        id: "litegraph.reroute.selectChain",
        label: "Select the chains of the selected reroutes",
        category: "reroute",
        when: (ctx) => !!ctx.canvas?.graph && targetReroutes(ctx.canvas).length > 0,
        run: ({ canvas }) => {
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
        run: ({ canvas }) => canvas.graph.unrouteLinks(targetLinks(canvas)),
    },
    {
        id: "litegraph.reroute.convertNodes",
        label: "Convert Reroute nodes to native reroutes (the selected ones, or all)",
        category: "reroute",
        mutatesGraph: true,
        when: (ctx) => editable(ctx) && ctx.canvas.graph._nodes.some((node) => node?.type === "Reroute"),
        run: ({ canvas }) => {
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
        run: ({ canvas }) => canvas.graph.convertReroutesToNodes(targetReroutes(canvas)),
    },
    {
        id: "litegraph.reroute.insert",
        label: "Insert a reroute on the wire under the pointer",
        category: "reroute",
        when: (ctx) => editable(ctx) && !ctx.canvas.linkConnector?.isConnecting,
        run: ({ canvas }) => {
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
    const px = -dir[1], py = dir[0];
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
    return tangents.length + 1 === points.length - 1
        ? Array.from({ length: points.length - 1 }, (_, k) => ({
            start: k === 0 ? info.start_dir : tangents[k - 1],
            end: k === last ? info.end_dir : [-tangents[k][0], -tangents[k][1]],
        }))
        : null;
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
function reroutePress(canvas, { reroute }, e, { isDoubleClick }) {
    const graph = canvas.graph;
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    if (isDoubleClick) {
        const doubleClick = rerouteSetting("DoubleClick", "select-chain");
        if (doubleClick === "none") return false;
        canvas.pointer.onDoubleClick = doubleClick === "remove"
            ? () => graph.transact("removeReroute", () => graph.removeReroute(reroute.id))
            : () => canvas.selectRerouteChain(reroute, additive);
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
        canvas.pointer.onDragStart = () => canvas._startLinkDrag(() => canvas.linkConnector.startFromReroute(reroute, graph, { wholeChain }));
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
function wirePress(canvas, hit, e, { isDoubleClick }) {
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
        reroute = graph.addReroute([Math.round(pos[0]), Math.round(pos[1])], link, { segment });
    } finally {
        if (!reroute && graph.isInTransaction) graph.commitTransaction();
    }
    if (!reroute) return;
    canvas.selectItem(reroute);
    canvas._dragRerouteGesture(reroute); // its onDragStart is past: the transaction above holds the move
    const pointer = canvas.pointer;
    const finish = pointer.finally;
    pointer.finally = (event) => {
        try { finish?.(event); } finally {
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
        const { ok, reason, count } = connector.planRerouteDrop(hit.reroute, canvas.graph);
        return { reroute: hit.reroute, ok, reason, count };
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
function waypointClick(canvas, e, hit, connector, { isDoubleClick }) {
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
    canvas.showLinkMenu(hit.link, event, { segment: hit.segment, pos: hit.pos });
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
        run: ({ canvas }) => canvas.deleteSelected({ withLinks: true }),
    }, ...REROUTE_COMMANDS],
    keybindings: [
        { combo: "shift+delete", commandId: "litegraph.edit.deleteWithLinks" },
        { combo: "q", commandId: "litegraph.reroute.straighten" },
        { combo: "r", commandId: "litegraph.reroute.insert" },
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
                    graph.straightenReroutes([ctx.reroute.id], { to: rerouteSetting("StraightenTo", "source") })),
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
            [ID + "Shape"]: { low: "dot", high: "ring" },
            [ID + "Tangents"]: { low: "horizontal", high: "smooth" },
            [ID + "ChainHover"]: { low: false, high: true },
            [ID + "Nub"]: { low: false, high: true },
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
            scope.addDisposer(() => { canvas.reroute_draw_radius = 0; canvas.setDirty?.(true, true); });
        });
        return removeQuality;
    },
};

/** Registers the extension once (the full bundles and both editors load it). */
export function registerExtension_reroutes(graphcanvas) {
    if (!LiteGraph.extensions?.has(reroutesExtension.name)) LiteGraph.registerExtension(reroutesExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}

registerExtension_reroutes();
