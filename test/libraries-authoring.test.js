import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import '../src/nodes/libraries.js';

const graphs = [];
const make = type => {
    const graph = new LGraph();
    graphs.push(graph);
    return graph.add(LiteGraph.createNode('libraries/' + type));
};
const deferred = () => {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
};
const turn = () => new Promise(resolve => setImmediate(resolve));
beforeAll(async () => { LiteGraph.initialize(); await LiteGraph.LibraryManager.ready; });
beforeEach(() => jest.spyOn(LiteGraph, 'logDiagnostic').mockImplementation(() => {}));
afterEach(() => { for (const graph of graphs.splice(0)) graph.clear(); jest.restoreAllMocks(); });

function receiveEvents(node) {
    const sink = node.graph.add(new LGraphNode());
    const events = [];
    for (const name of ['ready', 'error']) {
        sink.addInput(name, LiteGraph.ACTION);
        node.connect(node.findOutputSlot(name), sink, sink.inputs.length - 1);
    }
    sink.onAction = action => events.push([action, node.boxcolor,
        node.outputs.map((_, slot) => node.getOutputData(slot))]);
    return events;
}

test('load handles shared manager Promise and callback completion once, and catches failure', async () => {
    const node = make('load');
    node.setProperty('name', 'fixture');
    const events = receiveEvents(node);
    const pending = deferred();
    const load = jest.spyOn(LiteGraph.LibraryManager, 'loadLibrary').mockImplementation((_name, callback) =>
        pending.promise.then(value => { callback(value); return value; }));
    const task = node.load();
    expect(task).toBeInstanceOf(Promise);
    pending.resolve({});
    await task;
    expect(events.map(([action, color]) => [action, color])).toEqual([['ready', '#0F0']]);
    load.mockRejectedValue(new Error('missing fixture'));
    await node.load();
    expect(events.map(([action, color]) => [action, color])).toEqual([['ready', '#0F0'], ['error', '#F00']]);
});

test.each(['onStop', 'onRemoved', 'onConfigure'])('load ignores completions after %s without cancelling a shared manager', async hook => {
    const node = make('load');
    node.setProperty('name', 'fixture');
    const pending = deferred();
    const events = receiveEvents(node);
    jest.spyOn(LiteGraph.LibraryManager, 'loadLibrary').mockReturnValue(pending.promise);
    const task = node.load();
    node[hook]();
    pending.resolve({});
    await task;
    expect(events).toEqual([]);
});

test('load retains a callback-only host manager and suppresses superseded failures', async () => {
    const node = make('load');
    node.setProperty('name', 'fixture');
    const events = receiveEvents(node);
    const old = deferred();
    let callback;
    jest.spyOn(LiteGraph.LibraryManager, 'loadLibrary')
        .mockReturnValueOnce(old.promise)
        .mockImplementationOnce((_name, loaded) => { callback = loaded; });
    const first = node.load();
    expect(node.load()).toBeUndefined();
    old.reject(new Error('obsolete'));
    await first;
    callback({}); callback({});
    expect(events.map(([action]) => action)).toEqual(['ready']);
});

test('Register keeps the load port, accepts historical register action and reports registration without fetching', () => {
    const node = make('register');
    expect(node.inputs.map(({ name }) => name)).toEqual(['load', 'lib_spec', 'url', 'name']);
    expect(node.properties.module).toBe(true);
    expect(node.widgets[2].value).toBe(true);
    node.setProperty('url', 'https://fixture.invalid/lib.js');
    node.setProperty('name', 'fixture');
    const register = jest.spyOn(LiteGraph.LibraryManager, 'registerLibrary').mockImplementation(() => {});
    const load = jest.spyOn(LiteGraph.LibraryManager, 'loadLibrary');
    const events = receiveEvents(node);
    node.onAction('load');
    node.onAction('register');
    expect(register).toHaveBeenCalledTimes(2);
    expect(load).not.toHaveBeenCalled();
    expect(events.map(([action, color]) => [action, color])).toEqual([['ready', '#0F0'], ['ready', '#0F0']]);
    register.mockImplementation(() => { throw new Error('registration failed'); });
    node.onAction('load');
    expect(events.at(-1).slice(0, 2)).toEqual(['error', '#F00']);
});

test('CDN search publishes an empty success before ready and retains last success during pending/error', async () => {
    const node = make('search_CDN_lib');
    node.setProperty('name', 'a & b');
    const events = receiveEvents(node);
    jest.spyOn(LiteGraph.LibraryManager, 'registerLibrary').mockImplementation(() => {});
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true,
        json: async () => ({ results: [{ name: 'first', latest: 'https://fixture.invalid/first.js' }] }) });
    await node.search();
    expect(fetch.mock.calls[0][0]).toContain('search=a%20%26%20b');
    const previous = node.getOutputData(1);
    const pending = deferred();
    fetch.mockReturnValue(pending.promise);
    const task = node.search();
    expect(node.getOutputData(1)).toBe(previous);
    pending.resolve({ ok: true, json: async () => ({ results: [] }) });
    await task;
    expect(events.at(-1)[0]).toBe('ready');
    expect(events.at(-1)[2].slice(1, 4)).toEqual([[], null, null]);
    fetch.mockResolvedValue({ ok: false, status: 404 });
    await node.search();
    expect(events.map(([action]) => action)).toEqual(['ready', 'ready', 'error']);
    expect(node.getOutputData(1)).toEqual([]);
});

test('CDN obsolete responses cannot register or publish after replacement, Stop or removal', async () => {
    const node = make('search_CDN_lib');
    const events = receiveEvents(node);
    const pending = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation((_url, options) => {
        const task = deferred(); pending.push({ ...task, options }); return task.promise;
    });
    const register = jest.spyOn(LiteGraph.LibraryManager, 'registerLibrary').mockImplementation(() => {});
    const first = node.search(); await turn();
    const second = node.search(); await turn();
    expect(pending[0].options.signal.aborted).toBe(true);
    pending[1].resolve({ ok: true, json: async () => ({ results: [] }) });
    await second;
    pending[0].resolve({ ok: true, json: async () => ({ results: [{ name: 'obsolete', latest: 'x.js' }] }) });
    await first;
    expect(register).not.toHaveBeenCalled();
    expect(events.map(([action]) => action)).toEqual(['ready']);
    const stopped = node.search(); await turn();
    node.onStop(); pending[2].reject(new Error('late stopped failure')); await stopped;
    const removed = node.search(); await turn();
    node.graph.remove(node); pending[3].resolve({ ok: true, json: async () => ({ results: [] }) }); await removed;
    expect(events).toHaveLength(1);
});

test('search configure cancellation and malformed JSON/results report only the current failure', async () => {
    const node = make('search_CDN_lib');
    const events = receiveEvents(node);
    const pending = deferred();
    const fetch = jest.spyOn(globalThis, 'fetch').mockReturnValue(pending.promise);
    const task = node.search(); await turn(); node.onConfigure();
    pending.reject(new Error('old config')); await task;
    expect(events).toEqual([]);
    fetch.mockResolvedValue({ ok: true, json: async () => { throw new SyntaxError('bad json'); } });
    await node.search();
    fetch.mockResolvedValue({ ok: true, json: async () => ({ results: {} }) });
    await node.search();
    expect(events.map(([action]) => action)).toEqual(['error', 'error']);
});

test('selector edits respect veto/normalization and preserve the historical held selection policy', () => {
    const node = make('selector');
    const known = LiteGraph.LibraryManager.libraries_known;
    const previous = known.fixture;
    known.fixture = { key: 'fixture' };
    try {
        node.onPropertyChanged = (_key, value) => {
            if (value === 'reject') return false;
            node.properties.selectedLibrary = value.trim();
        };
        const edit = value => LGraphCanvas.prototype.applyWidgetValue.call({}, node, node.widgets[0], value);
        edit(' fixture '); node.onExecute();
        expect(node.properties.selectedLibrary).toBe('fixture');
        expect(node.getOutputData(0)).toBe(known.fixture);
        edit('reject');
        expect(node.properties.selectedLibrary).toBe('fixture');
        node.setProperty('selectedLibrary', 'toString'); node.onExecute();
        expect(node.getOutputData(0)).toBe(known.fixture);
    } finally { if (previous === undefined) delete known.fixture; else known.fixture = previous; }
});
