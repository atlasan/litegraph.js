import fs from 'node:fs';
import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import '../src/nodes/base.js';
import '../src/nodes/watch.js';
import '../src/nodes/interface.js';

// These documents were saved with c19e52f4, before the node-base implementation.
// Provenance and intentional corrections live beside the fixtures, not in snapshots
// regenerated from the runtime under test.
const fixture = name => JSON.parse(fs.readFileSync(new URL(`./fixtures/node-base-compatibility/${name}.json`, import.meta.url), 'utf8'));
const json = value => JSON.parse(JSON.stringify(value));
const turn = () => new Promise(resolve => setImmediate(resolve));
const graphs = [];
let scripts, history;

beforeAll(() => LiteGraph.initialize());
beforeEach(() => {
    scripts = LiteGraph.allow_scripts;
    history = LiteGraph.actionHistory_enabled;
    LiteGraph.allow_scripts = false;
    LiteGraph.actionHistory_enabled = true;
});
afterEach(() => {
    for (const graph of graphs.splice(0)) graph.clear();
    LiteGraph.allow_scripts = scripts;
    LiteGraph.actionHistory_enabled = history;
    jest.restoreAllMocks();
});

function load(data) {
    const graph = new LGraph();
    graphs.push(graph);
    expect(graph.configure(json(data))).toBe(false);
    expect(graph.getMissingNodes()).toEqual([]);
    return graph;
}

// Stored identities and geometry matter; transient labels, UUID samples, revision
// counters and implementation helpers do not define a compatibility contract.
function layout(data) {
    return {
        execution: data.config.execution,
        nodes: data.nodes.map(node => ({
            id: node.id, type: node.type, pos: Array.from(node.pos), size: Array.from(node.size), mode: node.mode,
            inputs: (node.inputs ?? []).map(slot => [slot.name, slot.type, slot.link]),
            outputs: (node.outputs ?? []).map(slot => [slot.name, slot.type, slot.links]),
        })),
        links: data.links,
    };
}

test.each(['values', 'script-c', 'file-relative', 'console', 'watch-displays'])(
    '%s preserves historical port/link identities, modes and saved geometry through reopen', async name => {
        // A saved File may load even while stopped; never use the network here.
        jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{"report":1}'));
        const document = fixture(name);
        const graph = load(document);
        await turn();
        const saved = json(graph.serialize());
        expect(layout(saved)).toEqual(layout(document));
        const reopened = load(saved);
        await turn();
        expect(layout(reopened.serialize())).toEqual(layout(document));
    },
);

test('historical wired defaults survive undefined/null, disconnection, editing and undo/redo', () => {
    const document = fixture('values');
    const graph = load(document);
    const source = graph.getNodeById(1);
    let compare = graph.getNodeById(2);
    graph.runStep(1, true);
    expect(compare.getOutputData(0)).toBe(true);
    for (const value of [undefined, null, false, 0, '']) {
        source.setOutputData(0, value);
        expect(compare.getInputOrProperty('A')).toBe(value);
        expect(compare.properties.A).toBe(7);
    }
    graph.onGraphChanged({ action: 'Saved baseline' });
    graph.transact('Disconnect A', () => compare.disconnectInput(0));
    expect(compare.getInputOrProperty('A')).toBe(7);
    expect(graph.actionHistoryBack()).toBe(true);
    compare = graph.getNodeById(2);
    expect(compare.inputs[0].link).toBe(document.nodes[1].inputs[0].link);
    expect(graph.actionHistoryForward()).toBe(true);
    compare = graph.getNodeById(2);
    expect(compare.getInputOrProperty('A')).toBe(7);
    graph.transact('Edit fallback', () => {
        compare.setProperty('A', 9);
        graph.onGraphChanged({ action: 'Edit fallback' });
    });
    const reopened = load(graph.serialize());
    expect(reopened.getNodeById(2).getInputOrProperty('A')).toBe(9);
    // The historical small Array Length box must not be reset to the new default.
    expect(Array.from(reopened.getNodeById(5).size)).toEqual(document.nodes[4].size);
});

test('saved persistent arrays initialize correctly without persisting downstream mutations', () => {
    const graph = load(fixture('values'));
    const array = graph.getNodeById(4), length = graph.getNodeById(5);
    graph.runStep(1, true);
    const shared = array.getOutputData(0);
    expect(shared).toEqual([1, 2]); // keep the initialization fix, not the old bug
    shared.push(3);
    graph.runStep(1, true);
    expect(array.getOutputData(0)).toBe(shared);
    expect(length.getOutputData(0)).toBe(3);
    graph.start(0, { manual: true });
    graph.stop();
    expect(array.getOutputData(0)).toBe(shared);
    const reopened = load(graph.serialize());
    reopened.runStep(1, true);
    expect(reopened.getNodeById(4).getOutputData(0)).toEqual([1, 2]);
    expect(reopened.getNodeById(5).getOutputData(0)).toBe(2);
});

test.each(['legacy', 'ancestors'])(
    'Script keeps old output C while an undoable new input C works under %s', model => {
        LiteGraph.allow_scripts = true;
        const document = fixture('script-c');
        const graph = load(document);
        graph.setExecutionModel(model);
        graph.runStep(1, true);
        expect(graph.getNodeById(4).getOutputData(0)).toBe(5);
        const originalLink = document.nodes[2].outputs[1].links[0];
        const script = graph.getNodeById(3);
        expect(script.onGetInputs()).toContainEqual(['C', 0]);
        graph.onGraphChanged({ action: 'Saved baseline' });
        const before = graph.history.actionHistoryVersions.length;
        graph.transact('Wire optional C', () => {
            script.addInput(...script.onGetInputs()[0]);
            graph.getNodeById(2).connect(0, script, 2);
        });
        expect(graph.history.actionHistoryVersions).toHaveLength(before + 1);
        graph.runStep(1, true);
        expect(graph.getNodeById(4).getOutputData(0)).toBe(8);
        expect(script.outputs[1]).toMatchObject({ name: 'C', links: [originalLink] });
        expect(graph.links[originalLink]).toMatchObject({ origin_id: 3, origin_slot: 1, target_id: 5, target_slot: 0 });
        expect(graph.actionHistoryBack()).toBe(true);
        expect(graph.getNodeById(3).inputs.map(slot => slot.name)).toEqual(['A', 'B']);
        expect(graph.getNodeById(3).outputs[1].links).toEqual([originalLink]);
        expect(graph.actionHistoryForward()).toBe(true);
        const reopened = load(graph.serialize());
        reopened.runStep(1, true);
        expect(reopened.getNodeById(4).getOutputData(0)).toBe(8);
        expect(reopened.getNodeById(3).inputs.map(slot => slot.name)).toEqual(['A', 'B', 'C']);
        expect(reopened.getNodeById(3).outputs.map(slot => slot.name)).toEqual(['out', 'C']);
    },
);

test('Script permission changes keep the last result but never run stale or disabled code after reopen', () => {
    const graph = load(fixture('script-c'));
    graph.runStep(1, true);
    expect(graph.getNodeById(3).data).toEqual({});
    LiteGraph.allow_scripts = true;
    graph.runStep(1, true);
    const script = graph.getNodeById(3);
    expect(script.data.calls).toBe(1);
    LiteGraph.allow_scripts = false;
    script.setProperty('onExecute', 'DATA.calls=(DATA.calls||0)+1; return 42;');
    graph.runStep(1, true);
    expect(script.data.calls).toBe(1);
    expect(graph.getNodeById(4).getOutputData(0)).toBe(5);
    const reopened = load(graph.serialize());
    reopened.runStep(1, true);
    expect(reopened.getNodeById(3).data).toEqual({});
    LiteGraph.allow_scripts = true;
    reopened.runStep(1, true);
    expect(reopened.getNodeById(4).getOutputData(0)).toBe(42);
    expect(reopened.getNodeById(3).data.calls).toBe(1);
});

test('an old relative File URL remains a URL and a native drop survives save only as metadata', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async url => new Response(JSON.stringify({ url })));
    const graph = load(fixture('file-relative'));
    await turn();
    graph.runStep(1, true);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenLastCalledWith('assets/report.json', expect.anything());
    expect(graph.getNodeById(2).getOutputData(0)).toEqual({ url: 'assets/report.json' });
    const file = graph.getNodeById(1);
    file.onDropFile(new File(['{"native":true}'], 'report.json'));
    await turn();
    graph.runStep(1, true);
    expect(graph.getNodeById(2).getOutputData(0)).toEqual({ native: true });
    const saved = json(graph.serialize());
    expect(saved.nodes[0].properties).toEqual({ url: '', type: 'json', dropped_file: 'report.json' });
    const reopened = load(saved);
    await turn();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(reopened.getNodeById(1).execution_state.status).toBe('skipped');
    expect(reopened.getNodeById(1).getOutputData(0)).toBeNull();
    reopened.getNodeById(3).connect(0, reopened.getNodeById(1), 0);
    reopened.runStep(1, true);
    await turn();
    reopened.runStep(1, true);
    expect(reopened.getNodeById(2).getOutputData(0)).toEqual({ url: 'assets/override.json' });
    expect(reopened.getNodeById(1).serialize().properties).toEqual(saved.nodes[0].properties);
    reopened.getNodeById(1).disconnectInput(0);
    reopened.runStep(1, true);
    expect(reopened.getNodeById(1).execution_state.status).toBe('skipped');
    reopened.getNodeById(1).onDropFile(new File(['{"redropped":true}'], 'report.json'));
    await turn();
    reopened.runStep(1, true);
    expect(reopened.getNodeById(2).getOutputData(0)).toEqual({ redropped: true });
    expect(fetch).toHaveBeenCalledTimes(2);
});

test.each(['remove', 'clear', 'stop'])(
    'File edit then %s cancels queued work without fetching on the next microtask', async action => {
        const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"initial":true}'));
        const graph = load(fixture('file-relative'));
        await turn();
        if (action === 'stop') graph.start(0, { manual: true });
        const file = graph.getNodeById(1);
        file.setProperty('url', 'assets/never-started.json');
        expect(fetch).toHaveBeenCalledTimes(1);
        if (action === 'remove') graph.remove(file);
        else graph[action]();
        await turn();
        expect(fetch).toHaveBeenCalledTimes(1);
        // Stop is a running-to-stopped transition. Stopped edits remain allowed;
        // removal/clear must also work when the graph was never started.
    },
);

test('saving pending File work does not refetch or share its decoder with a reopened graph', async () => {
    const pending = [];
    const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation((_url, { signal }) => {
        let decode;
        const body = new Promise(resolve => { decode = resolve; });
        pending.push({ signal, decode });
        return Promise.resolve({ ok: true, json: () => body });
    });
    const graph = load(fixture('file-relative'));
    await turn();
    graph.runStep(1, true);
    const saved = json(graph.serialize());
    await turn();
    expect(fetch).toHaveBeenCalledTimes(1);
    const reopened = load(saved);
    await turn();
    reopened.runStep(1, true);
    expect(fetch).toHaveBeenCalledTimes(2);
    const revision = reopened.revision;
    graph.clear();
    expect(pending[0].signal.aborted).toBe(true);
    pending[0].decode({ obsolete: true }); // deliberately ignore abort during decoding
    await turn();
    expect(reopened.getNodeById(1).execution_state.status).toBe('running');
    expect(reopened.getNodeById(1).getOutputData(0)).toBeNull();
    pending[1].decode({ current: true });
    await turn();
    reopened.runStep(1, true);
    expect(reopened.getNodeById(2).getOutputData(0)).toEqual({ current: true });
    expect(reopened.revision).toBe(revision);
    reopened.start(0, { manual: true });
    reopened.stop();
    reopened.start(0, { manual: true });
    reopened.runStep(1, true);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(reopened.getNodeById(2).getOutputData(0)).toEqual({ current: true });
    reopened.stop();
});

test('Console retains old event arguments until payloads are explicitly enabled and saved', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const document = fixture('console');
    expect(document.nodes[1].properties).not.toHaveProperty('include_payload');
    const graph = load(document);
    graph.runStep(1, true);
    const emit = g => {
        g.start(0, { manual: true });
        g.getNodeById(3).triggerSlot(0, false);
        g.runStep(1, true);
        g.stop();
    };
    emit(graph);
    expect(warn.mock.calls).toEqual([['wired message', 'warn']]);
    graph.getNodeById(2).setProperty('include_payload', true);
    const reopened = load(graph.serialize());
    reopened.runStep(1, true);
    emit(reopened);
    expect(warn.mock.calls).toEqual([['wired message', 'warn'], ['wired message', false]]);
    expect(reopened.getNodeById(2).properties.msg).toBe('saved fallback');
});

test('saved Watch displays switch safely, undo once and reopen with the same ports and dimensions', () => {
    const document = fixture('watch-displays');
    const graph = load(document);
    graph.runStep(1, true);
    const watch = graph.getNodeById(2);
    const source = graph.getNodeById(1);
    const readGetter = jest.fn(() => { throw new Error('Display must not evaluate getters'); });
    const cyclic = { nested: {} }; cyclic.nested.self = cyclic;
    Object.defineProperty(cyclic, 'getter', { get: readGetter, enumerable: true });
    source.setOutputData(0, cyclic);
    graph.onGraphChanged({ action: 'Saved baseline' });
    const before = graph.history.actionHistoryVersions.length;
    graph.transact('Switch display', () => {
        watch.setProperty('display', 'tree');
        graph.onGraphChanged({ action: 'Switch display' });
    });
    watch.onExecute();
    expect(watch._treeViewer.value).toMatchObject({ nested: { self: '[Circular]' }, getter: '[Accessor]' });
    expect(graph.history.actionHistoryVersions).toHaveLength(before + 1);
    for (const display of ['value', 'auto', 'text']) {
        watch.setProperty('display', display);
        watch.onExecute();
    }
    expect(watch.value).toContain('[Circular]');
    expect(readGetter).not.toHaveBeenCalled();
    expect(graph.actionHistoryBack()).toBe(true);
    expect(graph.getNodeById(2).properties.display).toBe('text');
    expect(graph.actionHistoryForward()).toBe(true);
    expect(graph.getNodeById(2).properties.display).toBe('tree');
    const reopened = load(graph.serialize());
    reopened.runStep(1, true);
    expect(layout(reopened.serialize())).toEqual(layout(document));
    expect(reopened.getNodeById(2).properties).toMatchObject({ display: 'tree', font_family: 'Courier', font_size: 18, clip: true });
});

test('older unmarked Watch aliases migrate once without dropping their stored links or geometry', () => {
    const document = fixture('watch-migrations');
    expect(document.config).not.toHaveProperty('execution');
    const graph = load(document);
    expect(graph.executionModel).toBe('legacy');
    graph.runStep(1, true);
    expect(graph.getNodeById(2).properties).toMatchObject({ display: 'text', font_family: 'Courier', font_size: 18, clip: true });
    expect(graph.getNodeById(3).properties).toMatchObject({ display: 'tree', clip_area: false });
    const saved = json(graph.serialize());
    expect(saved.links).toEqual(document.links);
    for (const original of document.nodes) {
        const node = graph.getNodeById(original.id);
        expect(Array.from(node.pos)).toEqual(original.pos);
        expect(Array.from(node.size)).toEqual(original.size);
        expect(node.mode).toBe(original.mode);
        if (original.inputs.length) expect(node.inputs[0].link).toBe(original.inputs[0].link);
    }
    expect(saved.nodes.map(node => node.type)).toEqual(['basic/data', 'basic/watch', 'basic/watch']);
    const reopened = load(saved);
    reopened.runStep(1, true);
    expect(layout(reopened.serialize())).toEqual(layout(saved));
    expect(reopened.getNodeById(3)._treeViewer.value).toEqual({ nested: { count: 2 } });
});
