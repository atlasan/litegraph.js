import { LiteGraph } from "../litegraph.js";

// Work in graph space, including title bars and the actual collapsed widths.
const isFrame = item => item instanceof LiteGraph.LGraphGroup;
const intersects = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] &&
    a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
const shiftedBox = (box, [dx, dy] = [0, 0]) => [box[0] + dx, box[1] + dy, box[2], box[3]];

// Match LGraphGroup.recomputeInsideNodes without changing a live group's drag caches.
function inFrame(group, item, box) {
    if (isFrame(item)) return LiteGraph.isBoundingInsideRectangle(box, ...group);
    if (!item.getBounding) return LiteGraph.isInsideRectangle(box[0], box[1], ...group);
    return LiteGraph.overlapBounding(group, box, -LiteGraph.LGraphGroup.opts.inclusion_distance);
}

export function layoutMembers(graph, frame) {
    return [...graph._nodes, ...graph._groups, ...graph.reroutes.values()].filter(item =>
        item !== frame && inFrame(frame._bounding, item, item.getBounding?.() ?? item.pos));
}

/**
 * Try the requested position first, then the closest edges of blocking rectangles.
 * Combining horizontal and vertical escapes also finds corners between several neighbors.
 * Bound the search on a crowded canvas. An unbounded canvas has an outer edge fallback.
 */
function freeBox(box, obstacles, parents, grid = 1) {
    const queue = [box];
    const seen = new Set();
    const distance = b => (b[0] - box[0]) ** 2 + (b[1] - box[1]) ** 2;
    const offer = (x, y) => {
        const key = x + "," + y;
        if (seen.has(key)) return;
        seen.add(key);
        queue.push([x, y, box[2], box[3]]);
    };
    const up = n => Math.ceil(n / grid) * grid;
    const down = n => Math.floor(n / grid) * grid;
    const left = Math.max(...parents.map(p => p[0] + 1));
    const top = Math.max(...parents.map(p => p[1] + 1));
    const right = Math.min(...parents.map(p => p[0] + p[2] - 1 - box[2]));
    const bottom = Math.min(...parents.map(p => p[1] + p[3] - 1 - box[3]));
    if (left > right || top > bottom) return null;
    for (let tries = 0; queue.length && tries < 128; tries++) {
        queue.sort((a, b) => distance(a) - distance(b));
        const candidate = queue.shift();
        const [x, y] = candidate;
        if (x < left || x > right || y < top || y > bottom) {
            offer(Math.min(down(right), Math.max(up(left), x)), Math.min(down(bottom), Math.max(up(top), y)));
            continue;
        }
        const hit = obstacles.find(other => intersects(candidate, other));
        if (!hit) return candidate;
        const [ox, oy, w, h] = hit;
        offer(up(ox + w), y);
        offer(x, up(oy + h));
        offer(down(ox - box[2]), y);
        offer(x, down(oy - box[3]));
    }
    if (parents.length) return null;
    return [up(Math.max(...obstacles.map(o => o[0] + o[2]))), box[1], box[2], box[3]];
}

/** Only an actual overlap triggers placement. A clear request keeps even fractional coordinates. */
export function findLayoutSpace(canvas, node) {
    const graph = canvas.graph;
    const box = node.getBounding();
    const obstacles = graph._nodes.filter(other => other !== node).map(other => other.getBounding());
    const parents = [], outside = [];
    for (const group of graph._groups) {
        if (LiteGraph.isPositionLocked(group)) obstacles.push(group._bounding);
        else if (inFrame(group._bounding, node, box)) {
            const [x, y, w, h] = group._bounding;
            const title = canvas.getGroupTitleHeight(group);
            parents.push([x, y + title, w, h - title]);
        } else outside.push(group._bounding);
    }
    if (!obstacles.some(other => intersects(box, other))) return [0, 0];
    obstacles.push(...outside);
    const grid = graph.config.align_to_grid || canvas.align_to_grid ? LiteGraph.CANVAS_GRID_SIZE : 1;
    // Snap the node's origin, which can differ from its top edge by a non-grid title height.
    const offset = node.pos[1] - box[1];
    const translate = b => shiftedBox(b, [0, offset]);
    const request = translate(box);
    if (grid > 1) {
        request[0] = Math.round(request[0] / grid) * grid;
        request[1] = Math.round(request[1] / grid) * grid;
    }
    const pos = freeBox(request, obstacles.map(translate), parents.map(translate), grid);
    return pos && [pos[0] - box[0], pos[1] - node.pos[1]];
}

/** Collapse each outermost selected frame to one engine box. Never move a member twice. */
export function layoutUnits(graph, items) {
    const frames = items.filter(isFrame);
    const roots = frames.filter(f => !frames.some(other => other !== f && inFrame(other._bounding, f, f._bounding)));
    const owners = new Map();
    const units = [];
    for (const item of [...roots, ...items.filter(n => !isFrame(n))]) {
        if (owners.has(item)) continue;
        const members = isFrame(item) ? [item, ...layoutMembers(graph, item)] : [item];
        if (members.some(m => owners.has(m))) return null;
        const unit = { item, members, box: item.getBounding(), id: "box" + units.length };
        for (const member of members) owners.set(member, unit);
        if (!members.some(m => LiteGraph.isPositionLocked(m))) units.push(unit);
    }
    return units;
}

export function layoutModel(graph, units) {
    const owners = new Map();
    const nodes = units.map(({ id, box, members }) => {
        for (const member of members) if (LiteGraph.LGraphCanvas.isNodeItem(member)) owners.set(member.id, id);
        return { id, x: box[0], y: box[1], width: box[2], height: box[3] };
    });
    const edges = [];
    for (const link of Object.values(graph.links)) {
        const source = owners.get(link.origin_id), target = owners.get(link.target_id);
        if (source && target && source !== target) {
            edges.push({ id: link.id, source, target, sourceSlot: link.origin_slot, targetSlot: link.target_slot });
        }
    }
    return { nodes, edges };
}

/** Anchor the result at the old top left. Reserve everything outside the requested scope. */
export function layoutOffsets(graph, units, positions) {
    const points = units.map(u => positions?.[u.id]);
    if (points.some(p => !Number.isFinite(p?.[0]) || !Number.isFinite(p?.[1]))) return null;
    const origin = [0, 1].map(axis => Math.min(...units.map(u => u.box[axis])) - Math.min(...points.map(p => p[axis])));
    const moving = new Set(units.flatMap(u => u.members));
    const occupied = graph._nodes.filter(node => !moving.has(node)).map(node => node.getBounding());
    const frames = graph._groups.filter(group => !moving.has(group));
    const moves = new Map();
    for (const { id, item, box, members } of units) {
        const request = [Math.round(positions[id][0] + origin[0]), Math.round(positions[id][1] + origin[1]), box[2], box[3]];
        const parents = [], obstacles = occupied.slice();
        for (const frame of frames) {
            (inFrame(frame._bounding, item, box) ? parents : obstacles).push(frame._bounding);
        }
        const next = freeBox(request, obstacles, parents);
        if (!next) return null;
        occupied.push(next);
        for (const member of members) moves.set(member, [next[0] - box[0], next[1] - box[1]]);
    }
    return moves;
}

// An internal route follows both ends. A shared point already carried by a frame wins.
export function includeLayoutRoutes(graph, moves) {
    for (const link of Object.values(graph.links)) {
        if (link.parentId == null) continue;
        const a = moves.get(graph.getNodeById(link.origin_id)), b = moves.get(graph.getNodeById(link.target_id));
        if (!a || !b) continue;
        for (const point of graph.getRerouteChain(link)) {
            if (!moves.has(point)) moves.set(point, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        }
    }
}

/** Check the complete proposed geometry, including accidental captures by a moving frame. */
export function layoutFits(graph, moves) {
    const boxes = new Map();
    for (const item of [...graph._nodes, ...graph._groups, ...graph.reroutes.values()]) {
        const before = item.getBounding?.() ?? item.pos;
        boxes.set(item, { before, after: shiftedBox(before, moves.get(item)) });
    }
    for (const group of graph._groups) {
        const frame = boxes.get(group);
        for (const [item, box] of boxes) {
            if (group === item || (!moves.has(group) && !moves.has(item))) continue;
            const inside = inFrame(frame.before, item, box.before);
            if (inside !== inFrame(frame.after, item, box.after)) return false;
            if (inside && LiteGraph.isPositionLocked(group) && moves.has(item)) return false;
        }
    }
    for (const [item, delta] of moves) {
        if (!delta.every(Number.isFinite) || LiteGraph.isPositionLocked(item)) return false;
        if (!LiteGraph.LGraphCanvas.isNodeItem(item)) continue;
        const box = boxes.get(item);
        for (const other of graph._nodes) {
            if (other === item) continue;
            const neighbor = boxes.get(other);
            if (intersects(box.after, neighbor.after) && !intersects(box.before, neighbor.before)) return false;
        }
    }
    return true;
}

/** Find unambiguous chains and disconnected cycles. Stop at shared sources and joins. */
export function suggestLayoutGroups(graph, selection) {
    const nodes = selection.length ? selection : graph._nodes;
    const eligible = new Set(nodes.filter(n => LiteGraph.LGraphCanvas.isNodeItem(n) && !LiteGraph.isPositionLocked(n) &&
        !graph._groups.some(group => inFrame(group._bounding, n, n.getBounding()))));
    const adjacency = new Map(graph._nodes.map(n => [n, { inputs: new Set(), outputs: new Set() }]));
    for (const link of Object.values(graph.links)) {
        const a = graph.getNodeById(link.origin_id), b = graph.getNodeById(link.target_id);
        if (!a || !b || a === b) continue;
        adjacency.get(a).outputs.add(b);
        adjacency.get(b).inputs.add(a);
    }
    for (const [node, { inputs, outputs }] of adjacency) {
        if (inputs.size > 1 || outputs.size > 1) eligible.delete(node);
    }
    const suggestions = [];
    // A branch that feeds back through a fork or a group is only part of a cycle.
    const splitsCycle = members => {
        const seen = new Set(), pending = [];
        for (const node of members) {
            for (const next of adjacency.get(node).outputs) if (!members.has(next)) pending.push(next);
        }
        while (pending.length) {
            const node = pending.pop();
            if (members.has(node)) return true;
            if (seen.has(node)) continue;
            seen.add(node);
            pending.push(...adjacency.get(node).outputs);
        }
        return false;
    };
    for (const seed of eligible) {
        const members = new Set(), pending = [seed];
        while (pending.length) {
            const node = pending.pop();
            if (!eligible.delete(node)) continue;
            members.add(node);
            const { inputs, outputs } = adjacency.get(node);
            pending.push(...inputs, ...outputs);
        }
        if (members.size < 2 || splitsCycle(members)) continue;
        const group = new LiteGraph.LGraphGroup("Group " + (graph._groups.length + suggestions.length + 1));
        group.resizeTo(members, 16);
        const box = group._bounding;
        if (graph._nodes.some(n => !members.has(n) && intersects(box, n.getBounding())) ||
            graph._groups.some(frame => intersects(box, frame._bounding)) ||
            suggestions.some(s => intersects(box, s.group._bounding))) continue;
        // Spatial frames also carry reroutes. Only enclose points internal to this branch.
        const points = new Set([...graph.reroutes.values()].filter(point => inFrame(box, point, point.pos)));
        if (points.size) {
            let shared = false;
            for (const link of Object.values(graph.links)) {
                if (link.parentId == null) continue;
                for (const point of graph.getRerouteChain(link)) {
                    if (!inFrame(box, point, point.pos)) continue;
                    if (!members.has(graph.getNodeById(link.origin_id)) || !members.has(graph.getNodeById(link.target_id))) shared = true;
                    points.delete(point);
                }
            }
            if (points.size || shared) continue;
        }
        suggestions.push({ group, members: [...members], enabled: true });
    }
    return suggestions;
}
