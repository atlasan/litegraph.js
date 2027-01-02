import { LiteGraph } from "./litegraph.js";
import { installHooks } from "./callbackhandler.js";

export class LGraphGroup {

    static opts = {
        inclusion_distance: 36, // distance to border to consider included inside the group
        toggle_size: 10, // header toggle size in graph units (as the node pin)
        toggle_max_px: 14, // largest on-screen header toggle
        toggle_min_px: 6, // smaller on screen than this, the toggle is hidden
    }

    /**
     * Constructor for the LGraphGroup class.
     * @param {string} [title="Group"] - The title of the group.
     */
    constructor(title = "Group") {
        this.title = title;
        this.font_size = 24;
        this.color = LiteGraph.LGraphCanvas?.node_colors?.pale_blue?.groupcolor ?? "#AAA";
        this._bounding = new Float32Array([10, 10, 140, 80]);
        this._pos = this._bounding.subarray(0, 2);
        this._size = this._bounding.subarray(2, 4);
        this._nodes = [];
        this._groups = [];
        this._reroutes = [];
        this._memberIds = null;
        this.graph = null;
        /** free key/value data of the group; serialized only when it has entries */
        this.properties = {};
    }

    /**
     * Sets a group property. `onPropertyChanged(name, value, previous)` may return false to refuse it.
     * @returns {boolean} true when the value changed
     */
    setProperty(name, value) {
        if (!name) return false;
        this.properties ??= {};
        const previous = this.properties[name];
        if (Object.is(previous, value)) return false;
        if (this.onPropertyChanged?.(name, value, previous) === false) return false;
        if (value === undefined) delete this.properties[name];
        else this.properties[name] = value;
        this.setDirtyCanvas?.(true, true);
        return true;
    }

    /** removes a group property; true when there was one */
    removeProperty(name) {
        if (!this.properties || !(name in this.properties)) return false;
        return this.setProperty(name, undefined);
    }

    set pos(v) {
        if (!v || v.length < 2) {
            return;
        }
        this._pos[0] = v[0];
        this._pos[1] = v[1];
    }
    get pos() {
        return this._pos;
    }

    set size(v) {
        if (!v || v.length < 2) {
            return;
        }
        this._size[0] = Math.max(140, v[0]);
        this._size[1] = Math.max(80, v[1]);
    }
    get size() {
        return this._size;
    }

    /**
     * Updates the properties of the LGraphGroup instance based on the provided configuration object.
     * @param {Object} o - The configuration object with properties to update.
     * @param {string} o.title - The new title for the group.
     * @param {Float32Array} o.bounding - The new bounding box for the group.
     * @param {string} o.color - The new color for the group.
     * @param {number} o.font_size - The new font size for the group.
     */
    configure(o) {
        this.title = o.title;
        if (o.id !== undefined) this.id = o.id;
        // this._bounding.set(o.bounding); // TODO original, will remove this comment: Happens that arrays are sometimes (strangely) exported as object with keyed strings: eg. [v0, v1] to {"0": v0, "1": v1}
        // this._bounding = LiteGraph.parseStringifyObject(o.bounding, this._bounding); // tried specific cleaner implementation, reverted to cloneObject
        this._bounding = LiteGraph.cloneObject(o.bounding, this._bounding);
        this.color = o.color;
        if(o.font_size)
            this.font_size = o.font_size;
        this.properties = o.properties && typeof o.properties === "object" && !Array.isArray(o.properties)
            ? LiteGraph.cloneObject(o.properties) : {};
        // keep fields this runtime does not model (e.g. another editor's id/flags/locked) for serialize
        const ids = o.litegraphMembers;
        this._memberIds = ids && typeof ids === "object" ? Object.fromEntries(
            ["nodes", "groups", "reroutes"].map(key => [key, Array.isArray(ids[key]) ?
                ids[key].filter(id => typeof id === "string" || Number.isFinite(id)) : []])) : null;
        this.extra_fields = {};
        for (const key in o) {
            if (!["id", "title", "bounding", "color", "font_size", "properties", "litegraphMembers"].includes(key)) {
                this.extra_fields[key] = LiteGraph.cloneObject(o[key]);
            }
        }
    }

    /**
     * Serializes the LGraphGroup instance into a plain JavaScript object.
     * @returns {Object} - The serialized representation of the LGraphGroup instance.
     * - title: string - The title of the group.
     * - bounding: Array<number> - The bounding box coordinates [x, y, width, height].
     * - color: string - The color of the group.
     * - font_size: number - The font size of the group.
     * - properties: Object - the group's properties, only when it has some.
     */
    serialize() {
        var b = this._bounding;
        return {
            ...LiteGraph.cloneObject(this.extra_fields ?? {}),
            ...(this.id !== undefined ? { id: this.id } : {}),
            ...(this._memberIds ? { litegraphMembers: LiteGraph.cloneObject(this._memberIds) } : {}),
            title: this.title,
            bounding: Array.from(b, (value) => Math.round(value)), // plain array, not a typed array (JSON tuple)
            color: this.color,
            font_size: this.font_size,
            // only when set, so documents without group properties keep their exact form
            ...(this.properties && Object.keys(this.properties).length ? { properties: LiteGraph.cloneObject(this.properties) } : {}),
        };
    }

    /**
     * Moves the LGraphGroup instance by the specified deltas and optionally moves its nodes, reroutes and nested groups.
     * @param {number} deltax - The amount to move the group along the x-axis.
     * @param {number} deltay - The amount to move the group along the y-axis.
     * @param {boolean} ignore_nodes - When true, move only the group frame.
     */
    move(deltax, deltay, ignore_nodes, useSnapshot = false) {
        const isLocked = this.graph && !ignore_nodes
            ? LGraphGroup.resolveMembership(this.graph).isLocked : item => LiteGraph.isPositionLocked(item);
        if (isLocked(this)) return;
        if(isNaN(deltax))
            console.error?.("LGraphGroup.move() deltax NaN");
        if(isNaN(deltay))
            console.error?.("LGraphGroup.move() deltay NaN");

        if (!ignore_nodes && !useSnapshot && this.graph) this.recomputeInsideNodes();
        this._pos[0] += deltax;
        this._pos[1] += deltay;

        if (ignore_nodes) {
            return;
        }
        for (const item of [...this._nodes, ...this._groups, ...this._reroutes]) {
            if (isLocked(item)) continue;
            item.pos[0] += deltax;
            item.pos[1] += deltay;
        }
    }

    /**
     * Resizes the group to enclose items (nodes, groups, reroutes), with padding and room for the title.
     * Adapted from Comfy-Org/litegraph.js (MIT) LGraphGroup.resizeTo.
     * @param {Array<object>} items
     * @param {number} [padding=10]
     * @returns {boolean} false when there was nothing to enclose
     */
    resizeTo(items, padding = 10) {
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        const bounding = new Float32Array(4);
        for (const item of items ?? []) {
            if (!item || item === this) continue;
            if (typeof item.getBounding === "function") item.getBounding(bounding);
            else if (item.pos) bounding.set([item.pos[0] - 6, item.pos[1] - 6, 12, 12]); // reroute
            else continue;
            box[0] = Math.min(box[0], bounding[0]);
            box[1] = Math.min(box[1], bounding[1]);
            box[2] = Math.max(box[2], bounding[0] + bounding[2]);
            box[3] = Math.max(box[3], bounding[1] + bounding[3]);
        }
        if (!Number.isFinite(box[0])) return false;
        // room for every title line (a title with line breaks has several)
        const lines = String(this.title ?? "").split("\n").length;
        const title = (this.font_size ?? LiteGraph.DEFAULT_GROUP_FONT_SIZE ?? 24) * (0.4 + lines);
        this._bounding[0] = box[0] - padding;
        this._bounding[1] = box[1] - padding - title;
        this._bounding[2] = box[2] - box[0] + padding * 2;
        this._bounding[3] = box[3] - box[1] + padding * 2 + title;
        return true;
    }

    /** Shrinks or grows the group around what is currently inside it. */
    fitToContents(padding = 10) {
        if (!this.graph) return false;
        this.recomputeInsideNodes();
        return this.resizeTo([...this._nodes, ...this._groups, ...(this._memberIds ? this._reroutes : [])], padding);
    }

    /**
     * Sets the execution mode of every node inside the group (LiteGraph.ALWAYS, NEVER, ...).
     * Nodes whose type declares the mode invalid keep theirs: they are listed in `changed.skipped`.
     * @returns {Array<object>} the nodes changed, with `skipped` (the nodes that refused the mode)
     */
    setNodesMode(mode) {
        return this._changeNodeModes(() => mode);
    }

    _changeNodeModes(resolve) {
        const changed = [];
        // the nodes that refused the mode (not enumerable: the result stays a plain list)
        Object.defineProperty(changed, "skipped", { value: [], enumerable: false });
        if (!this.graph) return changed;
        this.recomputeInsideNodes();
        for (const node of this._nodes) {
            const mode = resolve(node);
            if (node.mode === mode) continue;
            const ok = node.changeMode ? node.changeMode(mode) !== false : ((node.mode = mode), true);
            (ok ? changed : changed.skipped).push(node);
        }
        if (changed.skipped.length) {
            LiteGraph.log_warn("lgraphgroup", "setNodesMode", `${changed.skipped.length} node(s) kept their mode: ${changed.skipped.map((n) => n.mode_refusal ?? n.type).join("; ")}`);
        }
        return changed;
    }

    /** Old documents and new frames use spatial membership until explicitly converted. */
    get membership() {
        return this._memberIds ? "persistent" : "spatial";
    }

    // Only graph nodes, frames and reroutes enter the resolver, including in headless builds.
    static _isNode(item) {
        return !(item instanceof LGraphGroup) && typeof item.getBounding === "function";
    }

    static _ids(items) {
        const ids = { nodes: [], groups: [], reroutes: [] };
        for (const item of items) {
            const kind = item instanceof LGraphGroup ? "groups" : LGraphGroup._isNode(item) ? "nodes" : "reroutes";
            ids[kind].push(item.id);
        }
        return ids;
    }

    // One resolver for interaction, preview and proposed layout geometry. Explicit edges
    // are installed first. A spatial frame can carry an assigned item only via its owner.
    static resolveMembership(graph, bounds = null, changes = new Map()) {
        const frames = graph._groups;
        const assigned = new Map(), owners = new Map();
        const ids = group => changes.has(group) ? changes.get(group) : group._memberIds;
        const box = item => bounds?.get(item) ?? item._bounding ?? item.getBounding?.() ?? item.pos;
        const children = new Map(frames.map(group => [group, new Set()]));
        const byId = new Map(frames.map(group => [group.id, group]));
        const reaches = (start, target) => {
            const pending = new Set([start]);
            for (const group of pending) {
                if (group === target) return true;
                for (const next of children.get(group)) pending.add(next);
            }
            return false;
        };
        for (const group of frames) {
            const saved = ids(group);
            if (!saved) continue;
            const direct = new Set();
            assigned.set(group, direct);
            const claim = item => {
                if (!item || owners.has(item)) return;
                if (item instanceof LGraphGroup) {
                    if (reaches(item, group)) return;
                    children.get(group).add(item);
                }
                owners.set(item, group);
                direct.add(item);
            };
            for (const id of saved.groups) claim(byId.get(id));
            for (const id of saved.nodes) {
                const node = graph.getNodeById(id);
                if (node?.id === id) claim(node);
            }
            for (const id of saved.reroutes) claim(graph.reroutes.get(id));
        }
        const visitSpatial = group => {
            for (const child of frames) {
                if (child === group || owners.has(child) || !LiteGraph.isBoundingInsideRectangle(box(child), ...box(group))) continue;
                if (!assigned.size || !reaches(child, group)) children.get(group).add(child);
            }
        };
        if (assigned.size) for (const group of frames) if (!assigned.has(group)) visitSpatial(group);
        const cache = new Map();
        const members = group => {
            if (cache.has(group)) return cache.get(group);
            const result = new Set(), pending = new Set([group]);
            if (!assigned.size) visitSpatial(group);
            for (const frame of pending) {
                for (const child of children.get(frame)) {
                    if (assigned.size) pending.add(child);
                    result.add(child);
                }
                if (assigned.has(frame)) {
                    for (const item of assigned.get(frame)) result.add(item);
                    continue;
                }
                const rect = box(frame);
                for (const node of graph._nodes) {
                    if (!owners.has(node) && LiteGraph.overlapBounding(rect, box(node), -LGraphGroup.opts.inclusion_distance)) result.add(node);
                }
                for (const point of graph.reroutes.values()) {
                    if (!owners.has(point) && LiteGraph.isInsideRectangle(box(point)[0], box(point)[1], ...rect)) result.add(point);
                }
            }
            cache.set(group, result);
            return result;
        };
        const direct = group => {
            if (assigned.has(group)) return assigned.get(group);
            const result = new Set(members(group));
            for (const child of children.get(group)) for (const item of members(child)) result.delete(item);
            return result;
        };
        // Bulk operations (guides, layout, group moves) share a single lock snapshot.
        let locked;
        const isLocked = item => {
            if (!locked) {
                locked = new Set();
                for (const frame of frames) {
                    if (LiteGraph.isPositionLocked(frame, false)) for (const member of members(frame)) locked.add(member);
                }
            }
            return LiteGraph.isPositionLocked(item, false) || locked.has(item);
        };
        return { members, direct, owners, isLocked };
    }

    /** Returns a copy. Direct members omit items carried by nested frames. */
    getMembers(direct = false) {
        if (!this.graph) return [];
        const resolved = LGraphGroup.resolveMembership(this.graph);
        return [...(direct ? resolved.direct(this) : resolved.members(this))];
    }

    /** Compute a conversion or explicit reassignment without touching the live graph. */
    _membershipPlan(mode, items) {
        const graph = this.graph;
        if (!graph || !["persistent", "spatial"].includes(mode) || LiteGraph.isPositionLocked(this)) return null;
        const before = LGraphGroup.resolveMembership(graph);
        const changes = new Map();
        if (mode === "persistent") {
            const selected = new Set(items ?? before.direct(this));
            for (const item of selected) {
                if (!item || item === this || !(graph._nodes.includes(item) || graph._groups.includes(item) || graph.reroutes.get(item?.id) === item)) return null;
                if (item instanceof LGraphGroup && before.members(item).has(this)) return null;
                const owner = before.owners.get(item);
                if (owner && owner !== this) {
                    if (before.isLocked(owner)) return null;
                    changes.set(owner, LGraphGroup._ids([...before.direct(owner)].filter(member => !selected.has(member))));
                }
            }
            changes.set(this, LGraphGroup._ids(selected));
        } else changes.set(this, null);
        const after = LGraphGroup.resolveMembership(graph, null, changes);
        for (const group of graph._groups) {
            const previous = before.members(group), next = after.members(group);
            const lost = [...previous].filter(item => !next.has(item));
            if (before.isLocked(group) && (lost.length || previous.size !== next.size)) return null;
            // Do not strand an original execution mode on a group that can no longer restore it.
            if (Array.isArray(group.extra_fields?.litegraphNodeModes) && lost.some(item => LGraphGroup._isNode(item) &&
                group.extra_fields.litegraphNodeModes.some(row => row?.id === item.id && row.type === item.type && row.applied === item.mode))) return null;
        }
        return { changes, before, after };
    }

    /** Capture current contents, set explicit direct members or return to spatial membership. */
    setMembership(mode, items) {
        const plan = this._membershipPlan(mode, items);
        if (!plan) return false;
        const next = plan.after.direct(this), previous = plan.before.direct(this);
        if (this.membership === mode && previous.size === next.size && [...next].every(item => previous.has(item))) return false;
        return !!this.graph.transact("groupMembership", () => {
            for (const [group, ids] of plan.changes) group._memberIds = ids;
            this.graph.onGraphChanged({ action: "groupMembership" });
            this.graph.setDirtyCanvas(true, true);
            return true;
        });
    }

    /** Snapshot each item once at drag start, including shared points and nested groups. */
    recomputeInsideNodes() {
        const members = this.getMembers();
        this._nodes = members.filter(item => LGraphGroup._isNode(item));
        this._groups = members.filter(item => item instanceof LGraphGroup);
        this._reroutes = members.filter(item => !item.getBounding);
    }

    recomputeInsideGroups() {
        this._groups = this.getMembers().filter(item => item instanceof LGraphGroup);
    }

    /**
     * The group's rectangle [x, y, width, height]. A group's title is drawn inside its bounding
     * (unlike a node's, which sits above `pos`), so the node implementation does not apply.
     * @param {Float32Array|number[]} [out]
     * @returns {Float32Array|number[]} out
     */
    getBounding(out = new Float32Array(4)) {
        out[0] = this._bounding[0];
        out[1] = this._bounding[1];
        out[2] = this._bounding[2];
        out[3] = this._bounding[3];
        return out;
    }
    isPointInside = LiteGraph.LGraphNode.prototype.isPointInside;
    setDirtyCanvas = LiteGraph.LGraphNode.prototype.setDirtyCanvas;
}

// the hook API (registerCallbackHandler, processCallbackHandlers, onHook, ...)
installHooks(LGraphGroup);
