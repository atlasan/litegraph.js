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
 * - the command "Delete selection, with the links through selected reroutes" (Shift+Delete).
 *
 * Every behaviour is a `LiteGraph.Canvas.Reroute.*` setting. It uses the canvas interaction hooks
 * (addPressHandler, addLinkDropTarget, addLinkDragKeyHandler, addClickConnectHandler,
 * addContextMenuHandler, addReleaseSettler, addNodeDragEndHandler) and the menu locations "link"
 * and "link-release". See agents/plans/2026-12-19-reroutes-extension-and-settings-files.md.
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
];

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
        ctx.arc(x, y, 11, 0, Math.PI * 2);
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
    }],
    keybindings: [{ combo: "shift+delete", commandId: "litegraph.edit.deleteWithLinks" }],
    menus: {
        // the link menu opened at a point of the wire
        link: (ctx) => (ctx.at?.pos && !ctx.at.reroute && ctx.link && rerouteSetting("WireMenu", true) ? [{
            content: "Add reroute here",
            callback: () => ctx.canvas.insertRerouteOnWire(ctx.link, ctx.at.segment, ctx.at.pos),
        }] : []),
        // the menus of a link released on empty space
        "link-release": (ctx) => (ctx.dropped && rerouteSetting("ReleaseMenuReroute", true) ? [{
            content: "Add reroute here",
            callback: () => addReleaseReroute(ctx.canvas, ctx.dropped, ctx.event),
        }] : []),
    },
    setup(ctx) {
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
        });
    },
};

/** Registers the extension once (the full bundles and both editors load it). */
export function registerExtension_reroutes(graphcanvas) {
    if (!LiteGraph.extensions?.has(reroutesExtension.name)) LiteGraph.registerExtension(reroutesExtension);
    if (graphcanvas) LiteGraph.extensions.attachCanvas(graphcanvas);
}

registerExtension_reroutes();
