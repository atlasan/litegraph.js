import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { NodeProfiles } from '../src/profiles.js';
import '../src/subgraph.js';
import '../src/searchbox.js';
import '../src/nodes/base.js';
import '../src/nodes/math.js';
import '../src/extensions/keyboard_helper.js';

// Node profiles and host policy (agents/plans/2026-12-22-node-baseline-contracts.md)
class Special {
    constructor() {
        this.addInput('in', 'number');
        this.addOutput('out', 'number');
        this.addProperty('gain', 1);
        this.ran = 0;
    }
    onExecute() { this.ran++; this.setOutputData(0, (this.getInputData(0) ?? 0) * this.properties.gain); }
}
Special.title = 'Special';
const loose = class extends Special {};
loose.title = 'Loose';

const pack = (id, extra = {}) => ({ id, version: '1.0.0', title: id, ...extra });
const json = (graph) => JSON.parse(JSON.stringify(graph.serialize()));
let original, dom;

beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    LiteGraph.packs.register(pack('prf-special', { tier: 'specialist' }), () => LiteGraph.registerNodeType('prf/special', Special));
    LiteGraph.packs.register(pack('prf-base'), () => LiteGraph.registerNodeType('prf/base', class extends Special {}));
    LiteGraph.packs.register(pack('prf-needs', { requires: { packs: { 'prf-base': '^1.0' } } }), () => LiteGraph.registerNodeType('prf/needs', class extends Special {}));
    LiteGraph.registerNodeType('prf/loose', loose);
    original = LiteGraph.profiles;
});
beforeEach(() => {
    for (const level of ['info', 'debug', 'log', 'warn', 'error']) jest.spyOn(console, level).mockImplementation(() => {});
    LiteGraph.profiles = new NodeProfiles(LiteGraph); // a page of its own: a host policy is final
    LGraphCanvas.active_canvas = null;
    dom = new JSDOM('<main></main>', { pretendToBeVisual: true });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
});
afterEach(() => {
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    LiteGraph.profiles = original;
    LiteGraph.settings.reset('LiteGraph.Packs.Tunings');
    jest.restoreAllMocks();
});

const add = (graph, type, setup) => {
    const node = LiteGraph.createNode(type);
    setup?.(node);
    graph.add(node);
    return node;
};
/** number -> special -> watch, the special node with its own values */
const sample = () => {
    const graph = new LGraph();
    const number = add(graph, 'basic/const');
    const special = add(graph, 'prf/special', (node) => { node.title = 'Mine'; node.pos = [300, 40]; });
    const watch = add(graph, 'basic/watch');
    number.setProperty('value', 3);
    special.setProperty('gain', 7);
    number.connect(0, special, 0);
    special.connect(0, watch, 0);
    return { graph, number, special, watch };
};
/** a rendering canvas is not needed: only what the entry points use */
const makeCanvas = (graph) => {
    const element = document.createElement('canvas');
    jest.spyOn(dom.window.HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({ measureText: () => ({ width: 10 }) }, { get: (target, key) => target[key] ?? (() => {}), set: () => true }));
    const canvas = new LGraphCanvas(element, graph, { skip_render: true, skip_events: true });
    canvas.showExecutionNotice = jest.fn();
    return canvas;
};

describe('resolving a profile', () => {
    const ids = (set) => [...set].filter((id) => id.startsWith('prf-') || id === 'litegraph/math' || id === 'litegraph/core' || id === 'unpacked').sort();

    test('omitted fields inherit, empty lists stay empty, and subgraphs always load', () => {
        const { profiles } = LiteGraph;
        const all = ['litegraph/core', 'litegraph/math', 'prf-base', 'prf-needs', 'prf-special', 'unpacked'];
        expect(ids(profiles.resolveProfile('all').visible)).toEqual(all);
        expect(ids(profiles.resolveProfile('standard').enabled)).toEqual(all);
        expect(ids(profiles.resolveProfile('standard').visible)).toEqual(all.filter((id) => id !== 'prf-special'));
        expect(ids(profiles.resolveProfile('essential').enabled)).toEqual(['litegraph/core', 'litegraph/math']);
        expect(ids(profiles.resolveProfile('empty').enabled)).toEqual(['litegraph/core']);
        expect(ids(profiles.resolveProfile('empty').visible)).toEqual([]);
        expect(ids(profiles.resolveProfile({ extends: 'essential', visible: [] }).enabled)).toEqual(['litegraph/core', 'litegraph/math']);
        // visible does not enable
        expect(ids(profiles.resolveProfile({ enabled: ['prf-base'], visible: ['*'] }).visible)).toEqual(['litegraph/core', 'prf-base']);
        expect(ids(profiles.resolveProfile({ enabled: ['prf-', '!prf-special'].concat('prf-base') }).enabled)).toEqual(['litegraph/core', 'prf-base']);
    });

    test('a host policy bounds every profile and says why', () => {
        const resolved = LiteGraph.profiles.resolveProfile('all', { enabled: ['*', '!prf-special'], visible: ['!prf-base', '*'], reason: 'Ask IT.' });
        expect(resolved.enabled.has('prf-special')).toBe(false);
        expect(resolved.reasons.get('prf-special')).toEqual({ code: 'host', message: 'The host does not allow the pack "prf-special" (prf-special). Ask IT.' });
        expect(resolved.enabled.has('prf-base')).toBe(true);
        expect(resolved.visible.has('prf-base')).toBe(false);
    });

    test('a pack whose requirement is off is off, and nothing is switched on for it', () => {
        const { profiles } = LiteGraph;
        const resolved = profiles.resolveProfile('all', { enabled: ['*', '!prf-base'] });
        expect(resolved.enabled.has('prf-needs')).toBe(false);
        expect(resolved.missing).toEqual([expect.objectContaining({ pack: 'prf-needs', requires: 'prf-base', forbidden: true })]);
        const custom = profiles.resolveProfile({ enabled: ['prf-needs'] });
        expect(custom.enabled.has('prf-base')).toBe(false);
        expect(custom.missing[0]).toMatchObject({ pack: 'prf-needs', forbidden: false });
    });

    test('mistakes throw instead of opening access', () => {
        const { profiles } = LiteGraph;
        expect(() => profiles.resolveProfile('nope')).toThrow(/unknown node profile "nope"/);
        expect(() => profiles.define({ id: 'loop', extends: 'loop' })).toThrow(/extends itself/);
        expect(profiles.get('loop')).toBeNull();
        expect(() => profiles.setHostPolicy({ enable: [] })).toThrow(/unknown field "enable"/);
        expect(() => profiles.setHostPolicy({ actions: { remove: false } })).toThrow(/unknown action "remove"/);
        expect(() => profiles.canPerform('remove')).toThrow(/unknown action/);
        expect(profiles.active).toBe(false);
    });
});

describe('without a profile', () => {
    test('nothing changes and nothing is looked up', () => {
        const spy = jest.spyOn(LiteGraph.profiles, 'canPerform');
        const { graph } = sample();
        graph.runStep(1);
        new LGraph().configure(json(graph));
        graph.remove(graph._nodes[1]);
        expect(spy).not.toHaveBeenCalled();
        expect(LiteGraph.profiles.canPerform('delete', { graph })).toEqual({ allowed: true, code: null, reason: '' });
    });
});

describe('a graph with a pack that is off', () => {
    test('keeps the node, its values and links through save and reopen, and restores them', () => {
        const { graph } = sample();
        const before = json(graph);

        const closed = new LGraph();
        LiteGraph.profiles.attach(closed, { profile: 'essential' });
        closed.configure(json(graph));
        const placeholder = closed._nodes[1];
        expect(LiteGraph.packs.constructor.isMissingNodePlaceholder(placeholder)).toBe(true);
        expect(placeholder.onExecute).toBeUndefined();
        expect(closed.getMissingNodes()[0]).toMatchObject({ type: 'prf/special', available: false, blocked: { code: 'profile' } });
        closed.runStep(2);

        const saved = json(closed);
        expect(saved.nodes[1]).toEqual(before.nodes[1]);
        expect(saved.links).toEqual(before.links);

        // the stored document opens elsewhere as it was
        const open = new LGraph();
        open.configure(saved);
        open.runStep(1);
        expect(open._nodes[1]).toMatchObject({ title: 'Mine', properties: { gain: 7 }, ran: 1 });
        expect(open._nodes[2].getInputData(0)).toBe(21);

        // and the same graph comes back when the pack is enabled
        const report = LiteGraph.profiles.change(closed, 'all');
        expect(report).toMatchObject({ applied: true, restore: [expect.objectContaining({ type: 'prf/special' })] });
        closed.runStep(1);
        expect(closed._nodes[1]).toMatchObject({ title: 'Mine', ran: 1, properties: { gain: 7 } });
        expect(closed._nodes[2].getInputData(0)).toBe(21);
        expect(closed.getMissingNodes()).toEqual([]);
    });

    test('nested graphs follow the root', () => {
        const { graph, special } = sample();
        const subgraph = graph.convertToSubgraph([special]);
        expect(subgraph.subgraph._nodes.some((node) => node.type === 'prf/special')).toBe(true);
        const report = LiteGraph.profiles.attach(graph, { profile: 'essential' });
        expect(report.deactivate.map((node) => node.path)).toEqual([expect.stringContaining(':')]);
        const inner = graph._nodes.find((node) => node.subgraph).subgraph;
        expect(inner.getMissingNodes()[0].type).toBe('prf/special');
        expect(inner.add(LiteGraph.createNode('prf/special'))).toBeUndefined();
        expect(LiteGraph.profiles.change(graph, 'all').restore).toHaveLength(1);
        graph.runStep(1);
        expect(graph._nodes.find((node) => node.type === 'basic/watch').getInputData(0)).toBe(21);
    });

    test('a subgraph built outside the document is checked when it is added', () => {
        const { graph, special } = sample();
        const data = LiteGraph.cloneObject(graph.convertToSubgraph([special]).serialize());
        const target = new LGraph();
        LiteGraph.profiles.attach(target, { profile: 'essential' });
        const node = LiteGraph.createNode('graph/subgraph');
        node.configure(data);
        expect(target.add(node)).toBe(node);
        expect(node.subgraph.getMissingNodes()[0]).toMatchObject({ type: 'prf/special', blocked: { code: 'profile' } });
    });

    test('is not brought back or replaced against the policy', () => {
        const { graph } = sample();
        LiteGraph.profiles.attach(graph, { policy: { enabled: ['*', '!prf-special'] } });
        const placeholder = graph._nodes[1];
        expect(() => graph.replaceNode(placeholder)).toThrow(/does not allow the pack/);
        expect(graph.replaceNodes().skipped[0].reason).toMatch(/does not allow the pack/);
        expect(() => graph.replaceNode(graph._nodes[0], 'prf/special')).toThrow(/does not allow the pack/);
        expect(graph.convertToSubgraph([placeholder])).toBeNull();
        expect(graph._nodes).toHaveLength(3);
        // the user may still delete it
        graph.remove(placeholder);
        expect(graph._nodes).toHaveLength(2);
    });
});

describe('changing a profile', () => {
    test('preview changes nothing; change stops the graph and keeps the undo history', () => {
        const { graph } = sample();
        LiteGraph.profiles.attach(graph, { profile: 'all' });
        graph.start(1000);
        const { history } = graph;
        const plan = LiteGraph.profiles.preview(graph, 'essential');
        expect(plan).toMatchObject({ allowed: true, applied: false, running: true, disable: expect.arrayContaining(['prf-special']) });
        expect(plan.deactivate).toEqual([expect.objectContaining({ type: 'prf/special', reason: expect.stringContaining('Essential') })]);
        expect(graph.status).toBe(LGraph.STATUS_RUNNING);
        const revision = graph.revision;
        LiteGraph.profiles.change(graph, 'essential');
        expect(graph.status).toBe(LGraph.STATUS_STOPPED);
        expect(graph.history).toBe(history);
        expect(graph.revision).toBe(revision);
    });

    test('is refused when a requirement is missing, unless the caller accepts that', () => {
        const graph = new LGraph();
        LiteGraph.profiles.attach(graph, { profile: 'all' });
        const refused = LiteGraph.profiles.change(graph, { id: 'mine', enabled: ['prf-needs'] });
        expect(refused).toMatchObject({ allowed: false, applied: false });
        expect(refused.reason).toMatch(/needs prf-base \^1\.0, which is off here/);
        expect(LiteGraph.profiles.resolvedFor(graph).profile.id).toBe('all');
        expect(LiteGraph.profiles.change(graph, { id: 'mine', enabled: ['prf-needs'] }, { partial: true }).applied).toBe(true);
    });

    test('is undone when the reload is cancelled', () => {
        const { graph } = sample();
        LiteGraph.profiles.attach(graph, { profile: 'all' });
        graph.events.on('configuring', (event) => event.preventDefault());
        expect(() => LiteGraph.profiles.change(graph, 'essential')).toThrow(/cancelled/);
        expect(LiteGraph.profiles.resolvedFor(graph).profile.id).toBe('all');
        expect(graph._nodes[1].properties.gain).toBe(7);
    });

    test('is undone when the reload that brings nodes back is cancelled', () => {
        const { graph } = sample();
        LiteGraph.profiles.attach(graph, { profile: 'essential' });
        const cancel = (event) => event.preventDefault();
        graph.events.on('configuring', cancel);
        expect(() => LiteGraph.profiles.change(graph, 'all')).toThrow(/cancelled/);
        expect(LiteGraph.profiles.resolvedFor(graph).profile.id).toBe('essential');
        graph.events.off('configuring', cancel);
        expect(LiteGraph.profiles.change(graph, 'all').restore).toHaveLength(1);
        expect(graph.getMissingNodes()).toEqual([]);
    });

    test('a canvas inside a subgraph is shown the same subgraph again', () => {
        const { graph, special } = sample();
        const node = graph.convertToSubgraph([special]);
        const canvas = makeCanvas(graph);
        canvas.openSubgraph(node.subgraph);
        LiteGraph.profiles.attach(graph, { profile: 'essential' });
        expect(canvas.graph).toBe(graph.getNodeById(node.id).subgraph);
        canvas.closeSubgraph();
        expect(canvas.graph).toBe(graph);
    });

    test('refresh follows packs registered later', () => {
        const graph = new LGraph();
        LiteGraph.profiles.attach(graph, { profile: 'all' });
        graph.configure({ nodes: [{ id: 1, type: 'prf/late', pos: [0, 0], properties: { gain: 4 } }], links: [] });
        const dispose = LiteGraph.packs.register(pack('prf-late'), () => LiteGraph.registerNodeType('prf/late', class extends Special {}));
        expect(LiteGraph.profiles.refresh(graph).restore).toHaveLength(1);
        expect(graph._nodes[0].properties.gain).toBe(4);
        dispose();
    });
});

describe('host policy', () => {
    test('is final, copied and frozen', () => {
        const policy = { enabled: ['*', '!prf-special'], actions: { delete: false } };
        const applied = LiteGraph.profiles.setHostPolicy(policy);
        policy.enabled.length = 0;
        policy.actions.delete = true;
        expect(applied.enabled).toEqual(['*', '!prf-special']);
        expect(Object.isFrozen(applied) && Object.isFrozen(applied.actions) && Object.isFrozen(applied.enabled)).toBe(true);
        expect(() => LiteGraph.profiles.setHostPolicy({})).toThrow(/already set/);
        const graph = new LGraph();
        LiteGraph.profiles.attach(graph, { policy: { actions: { run: false } } });
        expect(() => LiteGraph.profiles.attach(graph, { policy: {} })).toThrow(/cannot be changed/);
        // a graph policy adds to the page's
        expect(LiteGraph.profiles.canPerform('delete', { graph }).allowed).toBe(false);
        expect(LiteGraph.profiles.canPerform('run', { graph }).allowed).toBe(false);
    });

    test('locked packs ignore the profile and imported settings', () => {
        const graph = new LGraph();
        const { profiles } = LiteGraph;
        profiles.attach(graph, { profile: 'standard', policy: { locked: ['prf-special', 'prf-base'] } });
        LiteGraph.settings.load(JSON.stringify({ litegraph_settings: 1, values: { 'LiteGraph.Packs.Tunings': { 'prf-special': true, 'prf-base': false, 'litegraph/math': false } } }));
        expect(profiles.offers('prf/special', { graph })).toBe(false);
        expect(profiles.offers('prf/base', { graph })).toBe(true);
        expect(profiles.offers('math/operation', { graph })).toBe(false); // not locked: the user's choice
        expect(profiles.change(graph, 'empty').applied).toBe(true);
        expect(profiles.resolvedFor(graph).enabled.has('prf-base')).toBe(true);
        expect(profiles.resolvedFor(graph).enabled.has('litegraph/math')).toBe(false);
    });

    test('a fully locked profile cannot be changed by the user', () => {
        const graph = new LGraph();
        const denied = jest.fn();
        graph.events.on('action-denied', ({ detail }) => denied(detail));
        LiteGraph.profiles.attach(graph, { profile: 'essential', policy: { locked: true, reason: 'School computer.' } });
        const result = LiteGraph.profiles.change(graph, 'all');
        expect(result).toMatchObject({ allowed: false, applied: false, reason: 'The host locked the node profile. School computer.' });
        expect(denied).toHaveBeenCalledWith(expect.objectContaining({ action: 'profile', code: 'host' }));
        expect(LiteGraph.profiles.canPerform('profile', { graph }).allowed).toBe(false);
    });

    test('keeps a refused pack from running its setup', () => {
        LiteGraph.profiles.setHostPolicy({ enabled: ['*', '!prf-no'] });
        const setup = jest.fn();
        const dispose = LiteGraph.packs.register(pack('prf-no'), setup);
        expect(setup).not.toHaveBeenCalled();
        expect(LiteGraph.packs.describe().find(({ id }) => id === 'prf-no')).toMatchObject({ state: 'disabled', error: expect.stringContaining('does not allow') });
        dispose();
    });

    test.each([
        ['create', (g) => expect(g.add(LiteGraph.createNode('basic/const'))).toBeUndefined()],
        ['delete', (g) => { g.remove(g._nodes[0]); g.clear(); }],
        ['clone', (g) => expect(g._nodes[0].clone()).toBeNull()],
        ['connect', (g) => {
            const [number, special, watch] = g._nodes;
            expect(number.connect(0, watch, 0)).toBeNull();
            expect(special.disconnectInput(0)).toBe(false);
            expect(special.disconnectOutput(0)).toBe(false);
            expect(g.addReroute([0, 0])).toBeNull();
        }],
        ['edit', (g) => {
            g._nodes[1].setProperty('gain', 99);
            expect(g._nodes[1].changeMode(LiteGraph.NEVER)).toBe(false);
            const run = jest.fn();
            g.transact('Rename', run);
            expect(run).not.toHaveBeenCalled();
            g.remove(g._nodes[0]); // read-only covers the other edits
            expect(g.add(LiteGraph.createNode('basic/const'))).toBeUndefined();
        }],
        ['expose', (g) => expect(g._nodes[1].exposeSlotValue(true, 'gain')).toBeNull()],
        ['import', (g) => {
            expect(g.configureValidated({ nodes: [], links: [] })).toMatchObject({ ok: false, report: { issues: [{ code: 'not-allowed' }] } });
            expect(g._configureOpened('{"nodes":[],"links":[]}', 'file')).toMatchObject({ ok: false });
        }],
    ])('refuses %s where it happens, and only there', (action, attempt) => {
        const { graph } = sample();
        LiteGraph.profiles.attach(graph, { policy: { actions: { [action]: false } } });
        const before = json(graph);
        const denied = jest.fn();
        graph.events.on('action-denied', ({ detail }) => denied(detail.action));
        attempt(graph);
        expect(denied).toHaveBeenCalledWith(action);
        expect(json(graph)).toEqual(before);
        // loading, running and the host's own code go on
        graph.runStep(1);
        expect(graph._nodes[1].ran).toBe(1);
        graph.configure(before);
        expect(graph._nodes).toHaveLength(3);
        LiteGraph.profiles.asHost(() => graph.remove(graph._nodes[0]));
        expect(graph._nodes).toHaveLength(2);
    });

    test('run blocks the whole graph; trigger blocks actions started by hand while it is stopped', () => {
        const { graph, special } = sample();
        LiteGraph.profiles.attach(graph, { policy: { actions: { run: false } } });
        graph.start(1000);
        graph.runStep(1);
        special.doExecute();
        expect(graph.status).not.toBe(LGraph.STATUS_RUNNING);
        expect(special.ran).toBe(0);
        expect(graph.getExecutionBlockReason()).toBe('The host does not allow running the graph.');

        const other = sample();
        LiteGraph.profiles.attach(other.graph, { policy: { actions: { trigger: false } } });
        other.special.doExecute();
        expect(other.special.ran).toBe(0);
        other.graph.start(1000);
        other.special.doExecute();
        expect(other.special.ran).toBeGreaterThan(0);
        other.graph.stop();
    });

    test('a document cannot lift it', () => {
        const { graph } = sample();
        const policy = { enabled: ['*', '!prf-special'], actions: { delete: false, import: true } };
        const target = new LGraph();
        LiteGraph.profiles.attach(target, { policy });
        const data = { ...json(graph), _configuring: 5, _subgraph_node: { graph: {} }, _transaction: { depth: 1 }, _removingNodes: {}, _configureReason: 'x', status: LGraph.STATUS_RUNNING, profile: 'all', policy: {}, config: { profile: 'all' } };
        data.extra = { profile: 'all', hostPolicy: {} };
        for (const load of [() => target.configure(data), () => target.configureValidated(data)]) {
            load();
            expect(target.rootGraph).toBe(target);
            expect(target.isConfiguring).toBe(false);
            expect(target.status).toBe(LGraph.STATUS_STOPPED);
            expect(target.getMissingNodes()[0].blocked.code).toBe('host');
            const count = target._nodes.length;
            target.remove(target._nodes[0]);
            expect(target._nodes).toHaveLength(count);
        }
    });

    test('nodes that change their graph while it runs are not user edits, but cannot add what is off', () => {
        const { graph, special } = sample();
        LiteGraph.profiles.attach(graph, { policy: { enabled: ['*', '!prf-base'], actions: { edit: false } } });
        const seen = {};
        graph._nodes[1].onExecute = function () {
            this.setProperty('gain', 5);
            seen.added = graph.add(LiteGraph.createNode('prf/loose'));
            seen.refused = graph.add(LiteGraph.createNode('prf/base'));
        };
        graph.runStep(1);
        expect(graph._nodes[1].properties.gain).toBe(5);
        expect(seen.added?.type).toBe('prf/loose');
        expect(seen.refused).toBeUndefined();
        expect(special.type).toBe('prf/special');
    });
});

describe('two editors on one page', () => {
    test('are independent, and a canvas only narrows its graph', () => {
        const one = new LGraph(), two = new LGraph();
        const first = makeCanvas(one), second = makeCanvas(two);
        const { profiles } = LiteGraph;
        profiles.attach(one, { profile: 'essential' });
        profiles.attach(two, { profile: 'all' });
        expect(one.add(LiteGraph.createNode('prf/special'))).toBeUndefined();
        expect(first.showExecutionNotice).toHaveBeenCalledWith(expect.stringContaining('"Essential" leaves out'));
        expect(second.showExecutionNotice).not.toHaveBeenCalled();
        expect(two.add(LiteGraph.createNode('prf/special'))).toBeTruthy();
        expect(LiteGraph.registered_node_types['prf/special']).toBeTruthy();

        // the same graph on a second canvas that offers less
        const viewer = makeCanvas(two);
        profiles.attach(viewer, { profile: 'essential', policy: { actions: { edit: false } } });
        expect(viewer.read_only).toBe(true);
        expect(second.read_only).toBe(false);
        expect(profiles.offers('prf/special', { canvas: viewer })).toBe(false);
        expect(profiles.offers('prf/special', { canvas: second })).toBe(true);
        LGraphCanvas.active_canvas = viewer;
        two.remove(two._nodes[0]);
        expect(two._nodes).toHaveLength(1);
        LGraphCanvas.active_canvas = second;
        two.remove(two._nodes[0]);
        expect(two._nodes).toHaveLength(0);
        // a canvas cannot widen
        profiles.attach(first, { profile: 'all' });
        expect(profiles.offers('prf/special', { canvas: first })).toBe(false);
    });
});

describe('ways to add a node', () => {
    const offered = (canvas, query = 'special') => LiteGraph.palette.list({ query, canvas }).map((def) => def.type);

    test('palette, search, shortcuts, paste, drop and wire menus follow the profile', () => {
        const { graph, special } = sample();
        const canvas = makeCanvas(graph);
        canvas.selectNodes([special]);
        const fragment = canvas.serializeSelection();
        expect(fragment.nodes).toHaveLength(1);
        expect(offered(canvas)).toContain('prf/special');

        LiteGraph.profiles.attach(graph, { profile: 'standard' });
        expect(offered(canvas)).not.toContain('prf/special');
        expect(offered(canvas, 'special is:all')).toContain('prf/special'); // hidden, not off
        expect(canvas.insertFragment(fragment, [0, 0]).nodes).toHaveLength(1);

        LiteGraph.profiles.change(graph, 'essential');
        expect(offered(canvas, 'special is:all')).not.toContain('prf/special');
        const count = graph._nodes.length;
        expect(canvas.insertFragment(fragment, [0, 0]).nodes).toHaveLength(0);
        expect(LiteGraph.palette.insert(canvas, 'prf/special', [0, 0])).toBeNull();
        expect(LiteGraph.nodeSearch.insertItem({ provider: { id: 'x', create: () => LiteGraph.createNode('prf/special') }, item: { id: 'a' }, key: 'x:a' }, { graph, canvas })).toBeNull();
        LiteGraph.node_types_by_file_extension.prf = { type: 'prf/special' };
        canvas.checkDropItem({ dataTransfer: { files: [{ name: 'a.prf' }] }, canvasX: 0, canvasY: 0 });
        delete LiteGraph.node_types_by_file_extension.prf;
        expect(graph._nodes).toHaveLength(count);
        expect(canvas.showExecutionNotice).toHaveBeenCalledWith(expect.stringContaining('leaves out'));
    });

    test('what the host hides stays hidden from is:all', () => {
        const graph = new LGraph();
        const canvas = makeCanvas(graph);
        LiteGraph.profiles.attach(graph, { policy: { visible: ['*', '!prf-special'] } });
        LiteGraph.settings.set('LiteGraph.Packs.Tunings', { 'prf-special': true });
        expect(offered(canvas, 'special is:all')).not.toContain('prf/special');
        expect(graph.add(LiteGraph.createNode('prf/special'))).toBeTruthy(); // enabled: code may still use it
    });

    test('locked paste, drop and node menu are refused on the canvas', () => {
        const { graph, special } = sample();
        const canvas = makeCanvas(graph);
        LiteGraph.profiles.attach(graph, { policy: { actions: { paste: false, drop: false } } });
        LGraphCanvas._clipboard = { nodes: [special.serialize()], links: [] };
        canvas.pasteFromClipboard();
        expect(canvas.processDrop({ preventDefault() {}, clientX: 0, clientY: 0 })).toBe(false);
        expect(graph._nodes).toHaveLength(3);
        LGraphCanvas._clipboard = null;

        const locked = new LGraph();
        const view = makeCanvas(locked);
        const node = add(locked, 'basic/const');
        LiteGraph.profiles.attach(locked, { policy: { actions: { edit: false } } });
        LGraphCanvas.active_canvas = view;
        const menu = jest.spyOn(LiteGraph, 'ContextMenu');
        view.processContextMenu(node, { canvasX: 0, canvasY: 0 });
        expect(menu).not.toHaveBeenCalled();
        expect(view.showExecutionNotice).toHaveBeenCalledWith('The host does not allow editing the graph.');
    });

    test('a locked link drag does not start', () => {
        const { graph, special } = sample();
        const canvas = makeCanvas(graph);
        LiteGraph.profiles.attach(graph, { policy: { actions: { connect: false } } });
        const before = json(graph);
        canvas.linkConnector ??= canvas._createLinkConnector();
        expect(canvas.linkConnector.moveInputLink(special, 0)).toBe(false);
        canvas.linkConnector.startFromOutput(special, 0);
        expect(canvas.linkConnector.isConnecting).toBe(false);
        expect(json(graph)).toEqual(before);
    });

    test('describe lists every pack with its state', () => {
        const graph = new LGraph();
        LiteGraph.profiles.attach(graph, { profile: 'essential', policy: { locked: ['prf-base'] } });
        expect(LiteGraph.profiles.describe(graph).find(({ id }) => id === 'prf-special')).toMatchObject({ tier: 'specialist', enabled: false, code: 'profile' });
        expect(LiteGraph.profiles.describe(graph).find(({ id }) => id === 'prf-base')).toMatchObject({ locked: true });
    });
});
