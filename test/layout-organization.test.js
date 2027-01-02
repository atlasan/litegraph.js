import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { LGraphGroup } from '../src/lgraphgroup.js';
import '../src/extensions/view_tools.js';
import '../src/extensions/keyboard_helper.js';
import '../src/extensions/layout_organization.js';

let dom, graph, canvas, historyWas;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Box {
        constructor() {
            this.addInput('in', 'number');
            this.addOutput('out', 'number');
        }
    }
    LiteGraph.registerNodeType('org/box', Box);
});
beforeEach(() => {
    dom = new JSDOM('<main><canvas></canvas></main>', { pretendToBeVisual: true });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => ({ width: 10 }) });
    for (const level of ['debug', 'log', 'info', 'warn']) jest.spyOn(console, level).mockImplementation(() => {});
    historyWas = LiteGraph.actionHistory_enabled;
    LiteGraph.actionHistory_enabled = true;
    graph = new LGraph();
    graph.config.align_to_grid = false;
    canvas = new LGraphCanvas(document.querySelector('canvas'), graph, { skip_render: true });
    jest.spyOn(canvas, 'showExecutionNotice').mockImplementation(() => {});
    LiteGraph.settings.set('LiteGraph.Layout.Engine', 'layered');
});
afterEach(() => {
    LiteGraph.extensions.setEnabled('litegraph.layout', true);
    LiteGraph.settings.resetAll('LiteGraph.Layout.');
    LiteGraph.actionHistory_enabled = historyWas;
    canvas.closePanels();
    canvas.dispose();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    jest.restoreAllMocks();
});
const add = (x, y) => {
    const n = LiteGraph.createNode('org/box');
    n.pos = [x, y];
    graph.add(n);
    return n;
};
const frame = (...items) => {
    const group = new LGraphGroup();
    group.resizeTo(items, 40);
    graph.add(group);
    return group;
};
const cmd = (name, extra = {}) => LiteGraph.commands.execute('litegraph.layout.' + name, LiteGraph.commands.contextFor(canvas, extra));
const pos = item => [...item.pos];
const positions = () => graph._nodes.map(pos);
const history = () => graph.history.actionHistoryVersions.length;
const seed = () => graph.onGraphChanged({ action: 'seed', doSave: true });
const overlap = (a, b) => LiteGraph.overlapBounding(a.getBounding(), b.getBounding(), -0.01);

test('the invoking selection is arranged around a pin, with one undo and redo', async () => {
    const a = add(600, 350), b = add(50, 100), pin = add(270, 100), other = add(1000, 1000);
    a.connect(0, b, 0);
    pin.flags.pinned = true;
    canvas.selectNodes([a, b, pin]);
    seed();
    const before = positions(), count = history();
    expect((await cmd('auto').result).engine).toBe('layered');
    expect(a.pos[0]).toBeLessThan(b.pos[0]);
    expect(overlap(pin, b)).toBe(false);
    expect([pos(pin), pos(other)]).toEqual(before.slice(2));
    expect(history()).toBe(count + 1);
    const after = positions();
    graph.actionHistoryBack();
    expect(positions()).toEqual(before);
    graph.actionHistoryForward();
    expect(positions()).toEqual(after);
});

test('one node never arranges the graph, no selection has an explicit scope', async () => {
    const a = add(400, 400), b = add(0, 0);
    a.connect(0, b, 0);
    canvas.selectNodes([a]);
    const before = history();
    expect(await cmd('arrange').result).toEqual({ moved: 0 });
    expect(history()).toBe(before);
    expect(LiteGraph.menus.collect('canvas', LiteGraph.commands.contextFor(canvas)).map(x => x?.content)).toContain('Find space');
    canvas.deselectAllNodes();
    LiteGraph.settings.set('LiteGraph.Layout.Scope', 'selection');
    expect(cmd('arrange').executed).toBe(false);
    expect((await cmd('all').result).moved).toBeGreaterThan(0);
    canvas.read_only = true;
    expect(cmd('all').executed).toBe(false);
    expect(cmd('suggest').executed).toBe(false);
});

test.each(['pin', 'position', 'selection', 'disable', 'read-only', 'graph'])('a pending engine result expires on %s', async reason => {
    const a = add(500, 300), b = add(100, 100);
    canvas.selectNodes([a, b]);
    let resolve;
    const off = LiteGraph.layout.register('delayed', { layout: () => new Promise(done => { resolve = done; }) });
    try {
        const run = cmd('arrange', { engine: 'delayed' });
        expect(graph.isInTransaction).toBe(false);
        if (reason === 'pin') b.flags.pinned = true;
        if (reason === 'position') b.pos[1]++;
        if (reason === 'selection') canvas.selectNodes([b]);
        if (reason === 'disable') LiteGraph.extensions.setEnabled('litegraph.layout', false);
        if (reason === 'read-only') canvas.read_only = true;
        if (reason === 'graph') canvas.setGraph(new LGraph());
        const before = [positions(), history(), graph.revision];
        resolve({ positions: { box0: [0, 0], box1: [220, 0] } });
        expect((await run.result).moved).toBe(0);
        expect([positions(), history(), graph.revision]).toEqual(before);
    } finally { off(); }
});

test('a missing optional engine library falls back to layered and respects spacing', async () => {
    const a = add(500, 100), b = add(10, 200);
    a.connect(0, b, 0);
    LiteGraph.settings.set('LiteGraph.Layout.Spacing', 20);
    jest.spyOn(LiteGraph.LibraryManager, 'waitForLib').mockRejectedValue(new Error('offline'));
    expect((await cmd('all', { engine: 'dagre' }).result).engine).toBe('layered');
    expect(b.pos[0] - a.pos[0] - a.getBounding()[2]).toBeCloseTo(40, 0);
    const count = history();
    expect((await cmd('all').result).moved).toBe(0);
    expect(history()).toBe(count);
});

test('one frame arranges its direct children and carries a nested frame and route once', async () => {
    const a = add(700, 100), b = add(960, 100), c = add(80, 320);
    const point = graph.addReroute([890, 100], a.connect(0, b, 0));
    b.connect(0, c, 0);
    const inner = frame(a, b), outer = frame(inner, c);
    canvas.selectItem(outer);
    const before = [inner, a, b, point].map(pos);
    const previous = pos(outer);
    expect((await cmd('arrange').result).moved).toBeGreaterThan(0);
    const shifts = [inner, a, b, point].map((item, i) => pos(item).map((v, j) => v - before[i][j]));
    for (const shift of shifts) shift.forEach((value, i) => expect(value).toBeCloseTo(shifts[0][i], 4));
    expect(pos(outer)).toEqual(previous);
    inner.recomputeInsideNodes();
    expect(inner._nodes).toEqual([a, b]);
    expect(b.pos[0]).toBeLessThan(c.pos[0]);
});

test('a lock persists, protects the frame and members and disables keyboard movement', async () => {
    const a = add(21, 100), b = add(311, 100), group = frame(a, b);
    canvas.selectItem(group);
    cmd('lock');
    expect(group.serialize().locked).toBe(true);
    canvas.selectNodes([a, b]);
    const count = history(), before = positions();
    expect(cmd('arrange').executed).toBe(false);
    expect(cmd('left').executed).toBe(false);
    LiteGraph.commands.execute('litegraph.selection.moveRight', LiteGraph.commands.contextFor(canvas));
    group.move(200, 300);
    expect(positions()).toEqual(before);
    expect(history()).toBe(count);
    expect(canvas._alignmentTargets(new Set())).toHaveLength(0);
    graph.actionHistoryBack();
    expect(LiteGraph.isPositionLocked(graph.getNodeById(a.id))).toBe(false);
    graph.actionHistoryForward();
    expect(LiteGraph.isPositionLocked(graph.getNodeById(a.id))).toBe(true);
});

test('visible centers and equal gaps ignore pinned and locked references and skip unchanged results', () => {
    const a = add(0, 50), b = add(350, 240), c = add(1000, 500), pin = add(1600, 1200), lock = add(2000, 1500);
    b.flags.collapsed = true;
    c.size = [220, 150];
    pin.flags.pinned = lock.flags.locked = true;
    canvas.selectNodes([a, b, c, pin, lock]);
    const count = history();
    cmd('centerY');
    const center = n => n.getBounding()[1] + n.getBounding()[3] / 2;
    expect(center(a)).toBe(center(b));
    expect(center(b)).toBe(center(c));
    cmd('gapX');
    const gap = (l, r) => r.pos[0] - l.pos[0] - l.getBounding()[2];
    expect(gap(a, b)).toBeCloseTo(gap(b, c), 4);
    cmd('gapX');
    expect(history()).toBe(count + 2);
    expect([pos(pin), pos(lock)]).toEqual([[1600, 1200], [2000, 1500]]);
    expect(cmd('left', { anchor: pin }).executed).toBe(false);
});

test('interactive placement respects the grid, a clear spot, opt-out and manual Find space', async () => {
    const a = add(50, 100);
    a.flags.pinned = true;
    graph.config.align_to_grid = true;
    const count = history();
    const b = LiteGraph.palette.insert(canvas, 'org/box', [50, 100]);
    expect(overlap(a, b)).toBe(false);
    expect(pos(b).every(x => x % LiteGraph.CANVAS_GRID_SIZE === 0)).toBe(true);
    expect(history()).toBe(count + 1);
    const c = LiteGraph.palette.insert(canvas, 'org/box', [1100, 1000]);
    expect(pos(c)).toEqual([1100, 1000]);
    LiteGraph.settings.set('LiteGraph.Layout.AutoPlace', false);
    const d = LiteGraph.palette.insert(canvas, 'org/box', [50, 100]);
    expect(pos(d)).toEqual(pos(a));
    expect((await cmd('arrange').result).moved).toBe(1);
    expect(overlap(a, d)).toBe(false);
    expect(overlap(b, d)).toBe(false);
    expect(pos(add(50, 100))).toEqual(pos(a));
    LiteGraph.extensions.setEnabled('litegraph.layout', false);
    expect(pos(LiteGraph.palette.insert(canvas, 'org/box', [50, 100]))).toEqual(pos(a));
    expect(cmd('arrange').executed).toBe(false);
    expect(LiteGraph.commands.has('litegraph.layout.auto')).toBe(true);
});

test('inserting on a wire places only the new node, undo restores the exact wire', () => {
    const a = add(0, 200), b = add(700, 200), obstacle = add(350, 200);
    const link = a.connect(0, b, 0);
    seed();
    const count = history(), before = positions();
    const node = LiteGraph.createNode('org/box');
    expect(canvas._insertNodeOnLink(link, node)).toBe(true);
    expect(overlap(node, obstacle)).toBe(false);
    expect(history()).toBe(count + 1);
    graph.actionHistoryBack();
    expect(positions()).toEqual(before);
    expect(graph.links[link.id]).toMatchObject({ origin_id: a.id, target_id: b.id });
    graph.actionHistoryForward();
    expect(Object.values(graph.links)).toHaveLength(2);
});

test('suggestions leave shared sources outside, allow partial acceptance and never duplicate frames', () => {
    const source = add(-500, 200), a = add(100, 100), b = add(450, 100), c = add(100, 500), d = add(450, 500);
    source.connect(0, a, 0);
    source.connect(0, c, 0);
    a.connect(0, b, 0);
    c.connect(0, d, 0);
    seed();
    const count = history(), before = positions();
    const panel = cmd('suggest').result;
    const checks = panel.querySelectorAll('input[type=checkbox]');
    expect(checks).toHaveLength(2);
    checks[1].click();
    expect(history()).toBe(count);
    panel.footer.lastChild.click();
    expect(graph._groups).toHaveLength(1);
    graph._groups[0].recomputeInsideNodes();
    expect(graph._groups[0]._nodes).toEqual([a, b]);
    expect(positions()).toEqual(before);
    expect(history()).toBe(count + 1);
    const next = cmd('suggest').result;
    expect(next.querySelectorAll('input[type=checkbox]')).toHaveLength(1);
    next.footer.firstChild.click();
    expect(history()).toBe(count + 1);
    graph.actionHistoryBack();
    expect(graph._groups).toHaveLength(0);
});

test('a cycle is one proposal, stale or cancelled proposals produce no edits', () => {
    const a = add(0, 100), b = add(400, 100);
    a.connect(0, b, 0);
    b.connect(0, a, 0);
    const count = history();
    const panel = cmd('suggest').result;
    expect(panel.querySelectorAll('input[type=checkbox]')).toHaveLength(1);
    a.flags.pinned = true;
    panel.footer.lastChild.click();
    expect(graph._groups).toHaveLength(0);
    expect(history()).toBe(count);
});

test('a crowded group refuses insertion without changing the saved graph or history', () => {
    const a = add(100, 100);
    const group = frame(a);
    group.resizeTo([a], 1);
    seed();
    const before = [positions(), graph.revision, history()];
    const node = LiteGraph.palette.insert(canvas, 'org/box', [100, 100]);
    expect(node).toBeNull();
    expect([positions(), graph.revision, history()]).toEqual(before);
    expect(canvas.showExecutionNotice).toHaveBeenCalledWith(expect.stringContaining('No room'));
});

test('search creates and connects a node in the free part of the original frame in one step', () => {
    const source = add(-400, 200), obstacle = add(200, 200);
    const group = frame(obstacle);
    group.size = [750, 360];
    seed();
    const before = history();
    canvas.showSearchBox(new window.MouseEvent('dblclick', { clientX: 200, clientY: 200 }), {
        node_from: source, slot_from: 0, type_filter_in: 'number',
    });
    const inserted = canvas.search_box.searchBox.select('org/box');
    expect(overlap(inserted, obstacle)).toBe(false);
    expect(inserted.inputs[0].link).not.toBeNull();
    group.recomputeInsideNodes();
    expect(group._nodes).toContain(inserted);
    expect(history()).toBe(before + 1);
    graph.actionHistoryBack();
    expect(graph._nodes).toHaveLength(2);
    expect(Object.values(graph.links)).toHaveLength(0);
});

test('a pinned member anchors its whole frame while other units can move', async () => {
    const a = add(50, 80), b = add(240, 150), protectedFrame = frame(a, b);
    const c = add(1400, 100), d = add(900, 600);
    c.connect(0, d, 0);
    a.flags.pinned = true;
    const before = [a, b, protectedFrame].map(pos);
    expect((await cmd('all').result).moved).toBeGreaterThan(0);
    expect([a, b, protectedFrame].map(pos)).toEqual(before);
    expect(c.pos[0]).toBeLessThan(d.pos[0]);
});

test('ambiguous frames or an alignment that would capture a node are rejected atomically', async () => {
    const a = add(100, 100), shared = add(400, 100), b = add(750, 100);
    const left = frame(a, shared), right = frame(shared, b);
    canvas.selectItem(left);
    canvas.selectItem(right, true);
    const before = [history(), graph.revision, positions(), pos(left), pos(right)];
    expect((await cmd('arrange').result).error).toMatch(/share/);
    canvas.selectNodes([a, b]);
    expect(cmd('left').result.moved).toBe(0);
    expect([history(), graph.revision, positions(), pos(left), pos(right)]).toEqual(before);
});

test('a preview cannot split a feedback loop, capture an unrelated point or wrap a singleton', () => {
    const a = add(100, 100), b = add(400, 100), c = add(700, 100), single = add(1200, 600);
    a.connect(0, b, 0);
    b.connect(0, c, 0);
    c.connect(0, a, 0);
    canvas.selectNodes([a, b]);
    expect(cmd('suggest').result.moved).toBe(0);
    canvas.selectNodes([single]);
    expect(cmd('suggest').result.moved).toBe(0);
    canvas.deselectAllNodes();
    graph.addReroute([300, 100]);
    expect(cmd('suggest').result.moved).toBe(0);
    expect(graph._groups).toHaveLength(0);
});

test.each(['pinned', 'locked'])('%s nodes are silent for keyboard nudges and direct layout', async flag => {
    const fixed = add(13, 27);
    fixed.flags[flag] = true;
    canvas.selectNodes([fixed]);
    const changes = jest.spyOn(graph, 'onGraphChanged'), visual = jest.spyOn(graph, 'change');
    const before = [history(), graph.revision];
    for (const type of ['keydown', 'keyup']) canvas.processKey(new window.KeyboardEvent(type, { key: 'ArrowRight' }));
    expect(cmd('arrange').executed).toBe(false);
    expect(await graph.autoLayout({ engine: 'layered' })).toEqual({ moved: 0, engine: 'layered' });
    expect(pos(fixed)).toEqual([13, 27]);
    expect(changes).not.toHaveBeenCalled();
    expect(visual).not.toHaveBeenCalled();
    expect([history(), graph.revision]).toEqual(before);
});

test('canvas menu providers can use a host context without selection fields', () => {
    const a = add(10, 100);
    add(600, 300);
    canvas.selectNodes([a]);
    const errors = jest.spyOn(console, 'error');
    const menu = LiteGraph.menus.collect('canvas', { canvas, graph });
    expect(menu.find(item => item?.id === 'litegraph.layout.arrange')?.content).toBe('Find space');
    expect(errors).not.toHaveBeenCalled();
});

test('persistent membership wins over overlapping spatial frames, even outside the owner', () => {
    const a = add(100, 100), b = add(600, 100);
    const owner = frame(a), other = frame(a);
    expect(owner.serialize().litegraphMembers).toBeUndefined();
    seed();
    const count = history();
    expect(owner.setMembership('persistent')).toBe(true);
    expect(owner.setMembership('persistent')).toBe(false);
    expect(history()).toBe(count + 1);
    expect(other.getMembers()).toEqual([]);
    graph.actionHistoryBack();
    expect(graph._groups.map(group => group.getMembers().length)).toEqual([1, 1]);
    graph.actionHistoryForward();
    const [saved, spatial] = graph._groups;
    const node = graph.getNodeById(a.id), replacement = graph.getNodeById(b.id);
    node.pos = [800, 200];
    replacement.pos = [100, 100];
    expect(saved.getMembers()).toEqual([node]);
    expect(spatial.getMembers()).toEqual([replacement]);
    saved.extra_fields.locked = true;
    expect(LiteGraph.isPositionLocked(node)).toBe(true);
    expect(LiteGraph.isPositionLocked(replacement)).toBe(false);
    expect(spatial.setMembership('persistent', [node])).toBe(false);
    saved.extra_fields.locked = false;
    spatial.setNodesMode(LiteGraph.NEVER);
    expect(node.mode).toBe(LiteGraph.ALWAYS);
    expect(replacement.mode).toBe(LiteGraph.NEVER);
    expect(saved.setMembership('spatial')).toBe(true);
    expect(saved.getMembers()).toEqual([replacement]);
    expect(saved.serialize().litegraphMembers).toBeUndefined();
});

test('persistent nested groups and points survive reload and fragment remapping without claiming originals', () => {
    const a = add(100, 100), b = add(500, 100);
    const point = graph.addReroute([350, 100], a.connect(0, b, 0));
    const child = frame(a), parent = frame(child, b);
    child.setMembership('persistent');
    parent.setMembership('persistent');
    expect(new Set(parent.getMembers(true))).toEqual(new Set([child, b, point]));
    expect(child.setMembership('persistent', [parent])).toBe(false);
    a.pos = [1200, 100];
    const loaded = new LGraph();
    loaded.configure(JSON.parse(JSON.stringify(graph.serialize())));
    expect(loaded._groups[1].getMembers()).toHaveLength(4);
    canvas.selectNodes([a, b]);
    canvas.selectItem(child, true);
    canvas.selectItem(parent, true);
    const copy = graph.insertFragment(canvas.serializeSelection(), [2000, 0]);
    expect(copy.groups[0].getMembers()).toEqual([copy.nodes[0]]);
    const members = copy.groups[1].getMembers();
    expect(members).toHaveLength(4);
    expect(members.some(item => parent.getMembers().includes(item))).toBe(false);
    graph.remove(a);
    expect(child.serialize().litegraphMembers.nodes).toEqual([]);
    canvas.selectItem(parent);
    expect(graph.insertFragment(canvas.serializeSelection(), [0, 0]).groups[0].getMembers()).toEqual([]);
});

test('membership preview is silent until Apply and transfers only checked items', () => {
    const a = add(100, 100), b = add(500, 100);
    const source = frame(a), group = frame(b);
    source.setMembership('persistent');
    canvas.selectNodes([a]);
    const before = [graph.revision, history()];
    const open = () => {
        cmd('membership', { group });
        const panel = canvas.tool_panel;
        const select = panel.querySelector('select[aria-label="Membership"]');
        select.value = 'persistent';
        select.onchange();
        expect(panel.textContent).toContain('move from');
        panel.querySelector('input[type=checkbox]:not(:checked)').click();
        return panel.footer;
    };
    open().firstChild.click();
    expect([graph.revision, history()]).toEqual(before);
    expect(source.getMembers()).toEqual([a]);
    open().lastChild.click();
    expect(source.getMembers()).toEqual([]);
    expect(new Set(group.getMembers())).toEqual(new Set([a, b]));
    expect(history()).toBe(before[1] + 1);
});

test('persistent ancestors carry an outside member once and protect reroutes from dragging', () => {
    const a = add(100, 100), b = add(700, 100);
    const point = graph.addReroute([350, 100], a.connect(0, b, 0));
    const child = frame(a, point), parent = frame(child);
    child.setMembership('persistent');
    a.pos = [1200, 100];
    point.pos = [1100, 100];
    parent.move(10, 0);
    expect(pos(a)).toEqual([1210, 100]);
    expect(pos(point)).toEqual([1110, 100]);
    parent.extra_fields = { locked: true };
    expect(LiteGraph.isPositionLocked(point)).toBe(true);
    canvas.selectItem(point);
    const before = [graph.revision, history()];
    canvas.moveSelected(40, 0);
    expect([graph.revision, history()]).toEqual(before);
    expect(pos(point)).toEqual([1110, 100]);
});

test('load drops missing ids, duplicate owners and cycles deterministically', () => {
    const a = add(100, 100);
    const first = frame(a), second = frame(a);
    const data = JSON.parse(JSON.stringify(graph.serialize()));
    data.groups[0].litegraphMembers = { nodes: [a.id, a.id, 900], groups: [second.id] };
    data.groups[1].litegraphMembers = { nodes: [a.id], groups: [first.id] };
    graph.configure(data);
    expect(graph._groups[0].getMembers()).toHaveLength(2);
    expect(graph._groups[1].getMembers()).toEqual([]);
    expect(graph._groups[0].serialize().litegraphMembers.nodes).toEqual([a.id]);
});

test('returning to spatial previews gains and losses and rejects stale changes', () => {
    const inside = add(100, 100), outside = add(700, 100);
    const group = frame(inside);
    group.setMembership('persistent', [outside]);
    cmd('membership', { group });
    const panel = canvas.tool_panel;
    const select = panel.querySelector('select[aria-label="Membership"]');
    select.value = 'spatial';
    select.onchange();
    expect(panel.textContent).toContain('+ ' + inside.title);
    expect(panel.textContent).toContain('− ' + outside.title);
    const count = history();
    outside.pos = [800, 200];
    panel.footer.lastChild.click();
    expect(group.membership).toBe('persistent');
    expect(history()).toBe(count);
});

test('a pending mode restore protects a member against reassignment', () => {
    const node = add(100, 100), group = frame(node);
    group.setMembership('persistent');
    canvas._applyGroupMode(group, LiteGraph.NEVER);
    const count = history();
    expect(group.setMembership('persistent', [])).toBe(false);
    expect(history()).toBe(count);
    canvas._applyGroupMode(group);
    expect(node.mode).toBe(LiteGraph.ALWAYS);
    expect(group.setMembership('persistent', [])).toBe(true);
    expect(group.getMembers()).toEqual([]);
});
