import { LiteGraph } from "./litegraph.js";

/**
 * State machine for dragging links on a canvas.
 *
 *   idle --startFromOutput/startFromInput--> connecting --dropOnSlot/dropOnNode--> idle
 *   idle --moveInputLink/moveOutputLinks--> moving (links detached) --drop--> idle
 *                                                                   --cancel--> idle (links restored)
 *
 * Moving existing links detaches them when the drag starts; the whole move (detach + reconnect)
 * is one graph transaction, so it is a single undo step, and cancelling reconnects the
 * original links. Design follows the LinkConnector idea in Comfy-Org/litegraph.js (MIT);
 * independent implementation for this runtime's slots and events.
 *
 * Lifecycle: `onEvent(type, detail)` (set by the canvas) receives "link-drag-start" when a drag
 * starts and "link-drag-end" when it ends, with `outcome` "connected", "rejected" (dropped on a
 * node that refused it), "dropped" (on empty space) or "cancelled".
 */
export class LinkConnector {
    constructor() {
        /** @type {((type: string, detail: object) => void) | null} */
        this.onEvent = null;
        /** why the last dropOnReroute was refused (kept across reset) */
        this.lastRefusal = null;
        this.reset();
    }

    /** back to idle (does not touch the graph) */
    reset() {
        /** node the dragged link end is attached to */
        this.node = null;
        /** slot index on that node */
        this.slot = -1;
        /** output slot object when dragging from an output */
        this.output = null;
        /** input slot object when dragging from an input */
        this.input = null;
        /** connection position of the fixed end (graph space) */
        this.pos = null;
        /** inputs whose links were detached from an output and are being moved: [{node, slot}] */
        this.movingInputs = null;
        /** original links detached by a move, restored on cancel: [{origin_id, origin_slot, target_id, target_slot}] */
        this.detached = null;
        /** reroute the drag started from: a new link is routed through it */
        this.reroute = null;
        this._routeId = undefined;
        this._startReroute = null;
        this._startRouteId = undefined;
        this._graph = null;
        this.pendingMove = null;
        /** set by the canvas for a Shift move of an input link: the drop asks move / keep both / cancel */
        this.askOnDrop = false;
        /** waypoint reroutes placed during this drag (addWaypoint), in the order they were placed */
        this.waypoints = [];
        /** where the fixed end was before the first waypoint (graph space), for the preview */
        this.anchor = null;
        this._ownTransaction = false;
    }

    get isConnecting() {
        return !!this.node;
    }

    /** true while existing links are being moved */
    get isMoving() {
        return !!(this.detached || this.pendingMove);
    }

    /** type of the dragged link end */
    get type() {
        return (this.output || this.input)?.type;
    }

    /** the host policy keeps the links as they are: no drag starts (LiteGraph.profiles) */
    static _locked(graph) {
        return !!LiteGraph.profiles?.active && !LiteGraph.profiles.permits("connect", graph);
    }

    /** start a new link from an output slot */
    startFromOutput(node, slot) {
        this._restart();
        if (LinkConnector._locked(node.graph)) return this;
        this._attachOutput(node, slot);
        this._started();
        return this;
    }

    /** start a new link from an input slot */
    startFromInput(node, slot) {
        this._restart();
        if (LinkConnector._locked(node.graph)) return this;
        this._attachInput(node, slot);
        this._started();
        return this;
    }

    /**
     * Start a new link from a reroute: it leaves the output feeding the reroute and is routed
     * through it (and the reroutes before it).
     * @param {Reroute} reroute
     * @param {LGraph} graph
     * @param {{wholeChain?: boolean}} [options] - a floating chain: start from its free end, so the
     *   new link runs through the whole chain
     * @returns {boolean} false when no link passes through the reroute
     */
    startFromReroute(reroute, graph, { wholeChain = false } = {}) {
        const end = LinkConnector.rerouteEnd(reroute, graph, { wholeChain });
        if (!end || LinkConnector._locked(graph)) return false;
        if (wholeChain && end.floating) {
            // the drag leaves from the chain's free end: on an output, the reroute nearest that end;
            // on an input, the chain's first reroute (parentId runs toward the origin side)
            let free = graph.reroutes.get(end.parentId);
            if (!end.isOutput) while (free?.parentId !== undefined && graph.reroutes.has(free.parentId)) free = graph.reroutes.get(free.parentId);
            reroute = free ?? reroute;
        }
        this._restart();
        if (end.isOutput) this._attachOutput(end.node, end.slot);
        else this._attachInput(end.node, end.slot);
        this.reroute = reroute;
        this._routeId = end.parentId;
        this._startReroute = reroute;
        this._startRouteId = end.parentId;
        this.pos = [reroute.pos[0], reroute.pos[1]];
        this._started();
        return true;
    }

    /**
     * The route the fixed end already has: a reroute the drag started from, the waypoints placed, or
     * the reroutes of a single input link being moved (kept when it connects).
     * @returns {number|undefined} reroute id nearest the dragged end
     */
    fixedRoute() {
        if (this._routeId !== undefined) return this._routeId;
        if (this.output && this.isMovingInputLink) return (this.detached?.[0] ?? this.pendingMove?.links?.[0])?.parentId;
        return undefined;
    }

    /**
     * Why a waypoint can't be placed now, or null when it can.
     * @returns {string|null}
     */
    waypointRefusal(graph = this._graph ?? this.node?.graph) {
        if (!this.isConnecting || !graph?.reroutes) return "No link is being dragged";
        if (this.movingInputs) return "Waypoints need a single link";
        if (!this.output && this.waypoints.length === 0 && this._routeId !== undefined) {
            const tail = graph.getRerouteChain({ parentId: this._routeId })[0];
            if (tail && graph.getRerouteLinkIds().has(tail.id)) return "That reroute is shared by other links";
        }
        return null;
    }

    /**
     * Drops a waypoint reroute at `pos` and goes on dragging from it: the link that connects is
     * routed through every waypoint, in order. The first waypoint opens a transaction (a move's is
     * reused), so the waypoints and the connection are one undo step; cancelling removes them.
     * @param {number[]} pos - graph space
     * @returns {Reroute|null}
     */
    addWaypoint(pos, graph = this._graph ?? this.node?.graph) {
        if (this.waypointRefusal(graph) || !this.activateMove()) return null;
        if (!this._graph && graph.beginTransaction) {
            graph.beginTransaction("linkWaypoints");
            this._graph = graph;
            this._ownTransaction = true;
        }
        if (!this.waypoints.length) this.anchor = [this.pos[0], this.pos[1]];
        const reroute = graph.addReroute([Math.round(pos[0]), Math.round(pos[1])]);
        if (!reroute) return null;
        if (this.output) {
            // origin side: the new reroute continues the route toward the dragged (target) end
            const parentId = this.fixedRoute();
            if (parentId !== undefined && graph.reroutes.has(parentId)) reroute.parentId = parentId;
            this._routeId = reroute.id;
        } else {
            // target side: the route starts at the input; the new reroute goes beyond its far end
            const tail = this._routeId !== undefined ? graph.getRerouteChain({ parentId: this._routeId })[0] : null;
            if (tail) tail.parentId = reroute.id;
            else this._routeId = reroute.id;
        }
        this.reroute = reroute;
        this.pos = [reroute.pos[0], reroute.pos[1]];
        this.waypoints.push(reroute);
        return reroute;
    }

    /** takes back the last waypoint (the drag goes on from the one before, or from the slot) */
    removeLastWaypoint(graph = this._graph ?? this.node?.graph) {
        const last = this.waypoints.pop();
        if (!last) return false;
        graph?.removeReroute(last.id);
        if (this.output) this._routeId = last.parentId;
        else if (!this.waypoints.length) this._routeId = this._startRouteId;
        const previous = this.waypoints.at(-1);
        this.reroute = previous ?? this._startReroute ?? null;
        this.pos = previous ? [previous.pos[0], previous.pos[1]] : this.anchor;
        if (!this.waypoints.length) this.anchor = null;
        return true;
    }

    /** removes every waypoint of this drag */
    _removeWaypoints(graph = this._graph ?? this.node?.graph) {
        while (this.waypoints.length) this.removeLastWaypoint(graph);
    }

    /**
     * Joins the waypoints (target-side drag) to the route beyond them.
     * @returns {number|undefined} the route of the link to make
     */
    _joinWaypointsUpstream(graph, upstreamId) {
        if (this.output || !this.waypoints.length) return upstreamId;
        const tail = this.waypoints.at(-1);
        if (upstreamId !== undefined && graph.reroutes.has(upstreamId)) tail.parentId = upstreamId;
        return this._routeId;
    }

    /**
     * Where a link started from a reroute is anchored: the output feeding it (a link passes through
     * it, or a floating link attached to an output), or the input a floating link is attached to.
     * `parentId` is the route the new link takes. With `wholeChain`, a floating chain on an output
     * gives its whole route (to its free end), not only the part up to this reroute.
     * @returns {{node, slot: number, isOutput: boolean, parentId: number, floating?: LLink}|null}
     */
    static rerouteEnd(reroute, graph, { wholeChain = false } = {}) {
        if (!reroute || !graph) return null;
        for (const id of graph.getRerouteLinkIds?.().get(reroute.id) ?? []) {
            const link = graph.links[id];
            const node = link && graph.getNodeById(link.origin_id);
            if (node) return { node, slot: link.origin_slot, isOutput: true, parentId: reroute.id };
        }
        for (const floating of graph.getFloatingLinksThrough?.(reroute.id) ?? []) {
            const end = graph.getFloatingLinkEnd(floating);
            if (!end) continue;
            // towards an output the route ends at this reroute; towards an input it is the whole chain
            return { ...end, parentId: end.isOutput && !wholeChain ? reroute.id : floating.parentId, floating };
        }
        return null;
    }

    /**
     * The slot a drop on `target`'s body would connect to: a compatible free slot first, then any
     * compatible slot, then a generic one. -1 when none (the drop may still create an event slot).
     * @returns {number}
     */
    findTargetSlot(target) {
        if (!this.isConnecting || !target || target === this.node) return -1;
        const isInput = !!this.output; // dragging from an output looks for an input
        const type = this.type ?? 0;
        let slot = target.findSlotByType?.(isInput, type, false, true) ?? -1;
        if (slot < 0 && ![0, "", "*"].includes(type)) slot = target.findSlotByType?.(isInput, 0, false, true) ?? -1;
        return slot;
    }

    /**
     * Detach the link entering an input and drag it from its origin output.
     * @returns {boolean} false when the input has no link
     */
    moveInputLink(node, slot, defer = false) {
        const graph = node.graph;
        const link = graph?.links[node.inputs?.[slot]?.link];
        const origin = link && graph.getNodeById(link.origin_id);
        if (!origin || LinkConnector._locked(graph)) return false;
        this._restart();
        this._attachOutput(origin, link.origin_slot);
        this._prepareMove(graph, node, slot, [link], true, defer);
        this._started();
        return true;
    }

    /**
     * Detach every link leaving an output and drag them together from their target inputs.
     * @returns {boolean} false when the output has no links
     */
    moveOutputLinks(node, slot, defer = false) {
        const graph = node.graph;
        const links = (node.outputs?.[slot]?.links ?? [])
            .map((id) => graph?.links[id])
            .filter((link) => link && graph.getNodeById(link.target_id));
        if (!links.length || LinkConnector._locked(graph)) return false;
        const first = graph.getNodeById(links[0].target_id);
        this._restart();
        this._attachInput(first, links[0].target_slot);
        this.movingInputs = links.map((link) => ({ node: graph.getNodeById(link.target_id), slot: link.target_slot }));
        this._prepareMove(graph, node, slot, links, false, defer);
        this._started();
        return true;
    }

    _prepareMove(graph, node, slot, links, input, defer) {
        this.pendingMove = { graph, node, slot, links, input };
        if (!defer) this.activateMove();
    }

    /** Detach only when the drag starts or the click-to-connect wire is dropped. */
    activateMove() {
        const move = this.pendingMove;
        if (!move) return true;
        const { graph, node, slot, links, input } = move;
        if (node.graph !== graph || links.some(link => graph.links[link.id] !== link)) return false;
        if (input ? node.inputs?.[slot]?.link !== links[0].id :
            node.outputs?.[slot]?.links?.length !== links.length || links.some(link => !node.outputs[slot].links.includes(link.id))) return false;
        this.pendingMove = null;
        this._beginMove(graph, links);
        if (input) node.disconnectInput(slot);
        else node.disconnectOutput(slot);
        return true;
    }

    /**
     * Drop the link on a node.
     * @param {LGraphNode} target
     * @param {number} targetSlot - slot under the pointer (input when dragging from an output and
     *   vice versa), or -1 to pick the first compatible slot
     * @returns {*} the connection result (falsy when nothing connected)
     */
    dropOnNode(target, targetSlot = -1, { keepOriginal = false, widget = null } = {}) {
        if (!this.isConnecting || !target || !this.activateMove()) return this.cancel();
        const graph = this._graph ?? target.graph ?? this.node.graph;
        if (targetSlot === -1 && !widget) targetSlot = this.findTargetSlot(target);
        const connect = () => {
            if (this.output) {
                let added = null;
                if (widget) {
                    const before = [...(target.inputs ?? [])];
                    const input = target.addWidgetInput(widget);
                    if (!input) return null;
                    targetSlot = target.inputs.indexOf(input);
                    if (!before.includes(input)) added = input;
                }
                const link = targetSlot !== -1
                    ? this.node.connect(this.slot, target, targetSlot)
                    : this.node.connectByType(this.slot, target, this.type);
                // a refused link leaves no new input behind
                if (!link && added) target.removeInput(target.inputs.indexOf(added));
                this._keepRoute(link, (d) => d.origin_id === this.node.id && d.origin_slot === this.slot);
                this._routeThroughReroute(graph, link);
                // keep both: a moved input link is connected again where it was (same transaction, one undo step)
                if (link && keepOriginal) this._restoreDetached(graph);
                return link;
            }
            const inputs = this.movingInputs ?? [{ node: this.node, slot: this.slot }];
            let result = null;
            for (const { node, slot } of inputs) {
                result = targetSlot !== -1
                    ? target.connect(targetSlot, node, slot)
                    : node.connectByTypeOutput(slot, target, this.type);
                this._keepRoute(result, (d) => d.target_id === node.id && d.target_slot === slot);
                this._routeThroughReroute(graph, result);
            }
            return result;
        };
        let result;
        const ended = this._snapshot();
        try {
            result = graph?.transact && !this._graph ? graph.transact("connectLink", connect) : connect();
        } finally {
            this._finishTransaction();
            this.reset();
        }
        this._emit("link-drag-end", { ...ended, outcome: result ? "connected" : "rejected", link: result || null, target });
        return result;
    }

    /**
     * What dropping the dragged link on a reroute would do, without doing it.
     * - From an input (or inputs being moved): connect each input to the output feeding the
     *   reroute, routed through it.
     * - From an output: that output becomes the source of every link through the reroute (each
     *   keeps its route), or, for a floating chain attached to an input, the chain becomes a link.
     * @returns {{ok: boolean, reason: string, count: number, apply?: () => *}} count: the links
     *   that would be made or rewired; reason: why not (ok false), or what it does (ok true)
     */
    planRerouteDrop(reroute, graph) {
        const no = (reason) => ({ ok: false, reason, count: 0 });
        if (!this.isConnecting || !reroute || !graph?.reroutes?.has(reroute.id)) return no("Nothing to drop");
        const valid = (outType, inType) => LiteGraph.isValidConnection(outType ?? 0, inType ?? 0);
        const end = LinkConnector.rerouteEnd(reroute, graph);
        if (!end) return no("No link passes through this reroute");

        if (!this.output) {
            // dragged from an input (or moving inputs): tap the output that feeds the reroute
            if (!end.isOutput) return no("No output feeds this reroute");
            const outType = end.node.outputs?.[end.slot]?.type;
            const inputs = this.movingInputs ?? [{ node: this.node, slot: this.slot }];
            const bad = inputs.find(({ node, slot }) => node === end.node || !valid(outType, node.inputs?.[slot]?.type));
            if (bad) return no(bad.node === end.node ? "A node can't feed itself through a reroute" : `Type ${outType} doesn't fit input ${bad.node.inputs?.[bad.slot]?.name ?? bad.slot}`);
            return {
                ok: true, count: inputs.length,
                reason: inputs.length > 1 ? `Connect ${inputs.length} inputs through this reroute` : "Connect through this reroute",
                apply: () => {
                    let result = null;
                    const route = this._joinWaypointsUpstream(graph, end.parentId);
                    for (const { node, slot } of inputs) {
                        result = end.node.connect(end.slot, node, slot);
                        this._keepRoute(result, d => d.target_id === node.id && d.target_slot === slot);
                        if (result && typeof result === "object") LinkConnector._route(graph, result, route);
                    }
                    return result;
                },
            };
        }

        // dragged from an output
        const outType = this.output.type;
        if (!end.isOutput) {
            // a floating chain left on an input: it becomes a link again
            if (end.node === this.node) return no("A node can't feed itself through a reroute");
            if (!valid(outType, end.node.inputs?.[end.slot]?.type)) return no(`Type ${outType} doesn't fit input ${end.node.inputs?.[end.slot]?.name ?? end.slot}`);
            if (end.node.inputs?.[end.slot]?.link != null) return no("That input is connected again already");
            return {
                ok: true, count: 1, reason: "Connect through this reroute",
                apply: () => {
                    // waypoints from the output lead to the far end of the floating chain
                    const head = this.waypoints.length ? graph.getRerouteChain({ parentId: end.parentId })[0] : null;
                    if (head) head.parentId = this._routeId;
                    const result = this.node.connect(this.slot, end.node, end.slot);
                    if (result && typeof result === "object") LinkConnector._route(graph, result, end.parentId);
                    return result;
                },
            };
        }
        if (end.node === this.node && end.slot === this.slot) return no("This output already feeds this reroute");
        const targets = (graph.getRerouteLinkIds().get(reroute.id) ?? [])
            .map((id) => graph.links[id])
            .filter((link) => link && graph.getNodeById(link.target_id))
            .map((link) => ({ node: graph.getNodeById(link.target_id), slot: link.target_slot, parentId: link.parentId, style: LiteGraph.LLink.presentation(link) }));
        const bad = targets.find(({ node, slot }) => node === this.node || !valid(outType, node.inputs?.[slot]?.type));
        if (bad) return no(bad.node === this.node ? "A node can't feed itself through a reroute" : `Type ${outType} doesn't fit input ${bad.node.inputs?.[bad.slot]?.name ?? bad.slot}`);
        const floating = graph.getFloatingLinksThrough(reroute.id).filter((f) => f.origin_id !== -1);
        return {
            ok: true, count: targets.length,
            reason: targets.length > 1 ? `Rewire ${targets.length} links to this output` : "Rewire the link to this output",
            apply: () => graph._withoutFloatingLinks(() => {
                let result = null;
                // waypoints from the output lead into the reroute
                if (this.waypoints.length) reroute.parentId = this._routeId;
                for (const { node, slot, parentId, style } of targets) {
                    result = this.node.connect(this.slot, node, slot);
                    if (result && typeof result === "object") LinkConnector._route(graph, Object.assign(result, style), parentId);
                }
                for (const f of floating) {
                    f.origin_id = this.node.id;
                    f.origin_slot = this.slot;
                    f.type = outType;
                }
                return result;
            }),
        };
    }

    /**
     * Drop the dragged link on a reroute (see planRerouteDrop). One transaction with a move the
     * drag started; a refused drop cancels (a moved link goes back) and reports the reason.
     * @returns {*} the last link made (falsy when refused); `this.lastRefusal` holds the reason
     */
    dropOnReroute(reroute, graph) {
        this.lastRefusal = null;
        if (!this.isConnecting || !this.activateMove()) return this.cancel();
        graph ??= this._graph ?? this.node?.graph;
        const plan = this.planRerouteDrop(reroute, graph);
        const ended = this._snapshot();
        if (!plan.ok) {
            this.lastRefusal = plan.reason;
            this._removeWaypoints(graph);
            if (this.detached) this._restoreDetached();
            this._quietOwnTransaction();
            this._finishTransaction();
            this.reset();
            this._emit("link-drag-end", { ...ended, outcome: "rejected", link: null, target: reroute, reason: plan.reason });
            return null;
        }
        let result;
        try {
            const run = () => {
                const made = plan.apply();
                graph?.onGraphChanged?.({ action: "linkRoute" });
                return made;
            };
            result = graph?.transact && !this._graph ? graph.transact("connectLinkReroute", run) : run();
        } finally {
            this._finishTransaction();
            this.reset();
        }
        this._emit("link-drag-end", { ...ended, outcome: result ? "connected" : "rejected", link: result || null, target: reroute });
        return result;
    }

    /**
     * Drop the link on empty space: moved links stay detached. Returns what was being dragged so
     * the canvas can offer a menu or search to create a node for it.
     * @returns {{node, slot: number, output: object|null, input: object|null, type: *}|null}
     */
    dropOnEmpty({ hold = false } = {}) {
        if (!this.isConnecting || !this.activateMove()) return this.cancel();
        const dropped = { node: this.node, slot: this.slot, output: this.output, input: this.input, type: this.type };
        const ended = this._snapshot();
        dropped.route = this.fixedRoute();
        if (this.waypoints.length) {
            // the waypoints stay as a floating chain on the fixed end, to finish later
            dropped.waypoints = [...this.waypoints];
            dropped.floating = this._graph?.addFloatingLink?.({ node: this.node, slot: this.slot, isOutput: !!this.output }, this._routeId) ?? null;
        }
        if (hold && (this.detached?.length || this.waypoints.length) && this._graph?.isInTransaction) {
            // the move stays one open undo step until the caller settles it (see LinkConnector.holdMove)
            dropped.held = LinkConnector.holdMove(this._graph, this.detached ?? [], { waypoints: dropped.waypoints, route: dropped.route });
            this._graph = null;
        } else {
            this._finishTransaction();
        }
        this.reset();
        this._emit("link-drag-end", { ...ended, outcome: "dropped", link: null });
        return dropped;
    }

    /** reconnects the links a move detached, keeping their reroutes */
    _restoreDetached(graph = this._graph) {
        LinkConnector._restoreLinks(graph, this.detached);
    }

    /**
     * A moved link dropped on empty space whose move transaction is still open (dropOnEmpty with
     * `hold`). `settle(restore)` ends it: restore reconnects the detached links; when nothing else
     * changed meanwhile the move then leaves no undo step. Otherwise the move is one undo step with
     * whatever was done while it was held (a new node connected to the dropped slot).
     * Waypoints placed during the drag (`waypoints`, `route`): restore removes them; links made
     * meanwhile from the dropped slot (`links`) are routed through them.
     * @returns {{graph, detached: object[], settled: boolean, settle: (restore: boolean, links?: object[]) => void}}
     */
    static holdMove(graph, detached, { waypoints = [], route } = {}) {
        const version = graph._version;
        const held = {
            graph, detached, settled: false,
            settle(restore, links = []) {
                if (held.settled) return;
                held.settled = true;
                if (!restore) {
                    for (const link of links) {
                        const original = detached.length === 1 ? detached[0] :
                            detached.find(d => d.target_id === link.target_id && d.target_slot === link.target_slot);
                        if (original && link) Object.assign(link, LiteGraph.LLink.presentation(original));
                    }
                }
                if (!restore && route !== undefined && graph.reroutes?.has(route)) {
                    for (const link of links) if (link && link.parentId === undefined) LinkConnector._route(graph, link, route);
                }
                if (restore) {
                    const quiet = graph._version === version;
                    for (const reroute of [...waypoints].reverse()) graph.removeReroute(reroute.id);
                    LinkConnector._restoreLinks(graph, detached);
                    const transaction = graph._transaction;
                    if (quiet && transaction?.depth === 1) transaction.changed = false;
                }
                if (graph.isInTransaction) graph.commitTransaction();
            },
        };
        return held;
    }

    /**
     * "Add reroute here" for a link dropped on empty space: a reroute at `pos` at the end of the
     * dropped slot's route, kept as a floating chain to finish later (`dropped.keep` is set).
     * @param {LGraph} graph
     * @param {object} dropped - from dropOnEmpty
     * @param {number[]} pos - graph space
     * @returns {Reroute|null}
     */
    static addRerouteToDropped(graph, dropped, pos) {
        if (!graph?.addReroute || !dropped?.node || dropped.node.graph !== graph) return null;
        const isOutput = !!dropped.output;
        const route = dropped.route !== undefined && graph.reroutes.has(dropped.route) ? dropped.route : undefined;
        const reroute = graph.addReroute([Math.round(pos[0]), Math.round(pos[1])]);
        if (!reroute) return null;
        let parentId;
        if (isOutput) {
            if (route !== undefined) reroute.parentId = route;
            parentId = reroute.id;
        } else {
            const tail = route !== undefined ? graph.getRerouteChain({ parentId: route })[0] : null;
            if (tail) tail.parentId = reroute.id;
            parentId = route ?? reroute.id;
        }
        if (dropped.floating && graph.floating_links?.get(dropped.floating.id) === dropped.floating) dropped.floating.parentId = parentId;
        else dropped.floating = graph.addFloatingLink({ node: dropped.node, slot: dropped.slot, isOutput }, parentId);
        dropped.route = parentId;
        dropped.keep = true;
        graph.onGraphChanged?.({ action: "rerouteAdd" });
        return reroute;
    }

    static _restoreLinks(graph, detached) {
        for (const link of detached ?? []) {
            const origin = graph?.getNodeById(link.origin_id);
            const target = graph?.getNodeById(link.target_id);
            if (!origin || !target || target.inputs?.[link.target_slot]?.link != null) continue;
            const restored = origin.connect(link.origin_slot, target, link.target_slot);
            if (restored) Object.assign(restored, LiteGraph.LLink.presentation(link));
            if (restored && link.parentId !== undefined) LinkConnector._route(graph, restored, link.parentId);
        }
    }

    /** true while one input's link is being moved (dragged from its origin output) */
    get isMovingInputLink() {
        const move = this.pendingMove;
        return !!(this.output && (move ? move.input : this.detached?.length === 1 && !this.movingInputs));
    }

    /** abandon the drag; moved links are reconnected as they were */
    cancel() {
        const ended = this.isConnecting ? this._snapshot() : null;
        this._removeWaypoints();
        if (this.detached) this._restoreDetached();
        this._quietOwnTransaction();
        this._finishTransaction();
        this.reset();
        if (ended) this._emit("link-drag-end", { ...ended, outcome: "cancelled", link: null });
        return null;
    }

    /** a new drag replaces the one in progress (whose move transaction is committed) */
    _restart() {
        this._finishTransaction();
        this.reset();
    }

    /** what is being dragged, for the lifecycle events */
    _snapshot() {
        return {
            node: this.node, slot: this.slot, output: this.output, input: this.input, type: this.type,
            moving: this.isMoving, reroute: this.reroute, waypoints: [...this.waypoints],
        };
    }

    _started() {
        this._emit("link-drag-start", this._snapshot());
    }

    _emit(type, detail) {
        if (typeof this.onEvent !== "function") return;
        try { this.onEvent(type, detail); } catch (error) { console.error?.(`LinkConnector ${type} listener failed`, error); }
    }

    _attachOutput(node, slot) {
        this.node = node;
        this.slot = slot;
        this.output = node.outputs[slot];
        if (this.output) this.output.slot_index = slot;
        this.input = null;
        this.pos = node.getConnectionPos(false, slot);
    }

    _attachInput(node, slot) {
        this.node = node;
        this.slot = slot;
        this.input = node.inputs[slot];
        if (this.input) this.input.slot_index = slot;
        this.output = null;
        this.pos = node.getConnectionPos(true, slot);
    }

    _beginMove(graph, links) {
        // parentId: the reroute chain the link was routed through, kept when it is reconnected
        this.detached = links.map((link) => {
            const { origin_id, origin_slot, target_id, target_slot, parentId } = link;
            return { origin_id, origin_slot, target_id, target_slot, ...(parentId !== undefined ? { parentId } : {}), ...LiteGraph.LLink.presentation(link) };
        });
        if (graph?.beginTransaction) {
            graph.beginTransaction("moveLink");
            this._graph = graph;
        }
    }

    /** a moved link keeps the reroutes of the link it replaces */
    _keepRoute(link, matches) {
        if (!link || typeof link !== "object" || !this.detached) return;
        const original = this.detached.find(matches);
        if (original) Object.assign(link, LiteGraph.LLink.presentation(original));
        if (original?.parentId !== undefined && link.parentId === undefined) LinkConnector._route(this._graph ?? this.node?.graph, link, original.parentId);
    }

    /** a link started from a reroute is routed through it */
    _routeThroughReroute(graph, link) {
        if (!link || typeof link !== "object" || !this.reroute || this._routeId === undefined) return;
        if (!graph?.reroutes?.has(this._routeId)) return;
        LinkConnector._route(graph, link, this._routeId);
        graph.onGraphChanged?.({ action: "linkRoute" });
    }

    /** sets a link's route; through the graph when it can (floating links are re-attached) */
    static _route(graph, link, parentId) {
        if (typeof graph?.routeLink === "function") graph.routeLink(link, parentId);
        else link.parentId = parentId;
    }

    /** a transaction opened only for waypoints that were all removed again records nothing */
    _quietOwnTransaction() {
        const transaction = this._graph?._transaction;
        if (this._ownTransaction && !this.waypoints.length && transaction?.depth === 1) transaction.changed = false;
    }

    _finishTransaction() {
        const graph = this._graph;
        this._graph = null;
        this._ownTransaction = false;
        if (graph?.isInTransaction) graph.commitTransaction();
    }
}
