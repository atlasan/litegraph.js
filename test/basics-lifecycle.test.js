import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import '../src/nodes/base.js';
import '../src/nodes/watch.js';

beforeAll(() => LiteGraph.initialize());
afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
});
const make = type => LiteGraph.createNode('basic/' + type);
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

test('permission changes invalidate executable code while retaining the last successful output', () => {
    const permission = LiteGraph.allow_scripts;
    try {
        LiteGraph.allow_scripts = true;
        const script = make('script');
        script.setProperty('onExecute', 'DATA.calls = (DATA.calls || 0) + 1; return 7;');
        script.onExecute();
        LiteGraph.allow_scripts = false;
        script.onExecute();
        expect(script.data.calls).toBe(1);
        script.setProperty('onExecute', 'return 8;');
        script.compileCode('return 99;');
        script.onExecute();
        expect(script.getOutputData(0)).toBe(7);
        LiteGraph.allow_scripts = true;
        script.onExecute();
        expect(script.getOutputData(0)).toBe(8);
    } finally { LiteGraph.allow_scripts = permission; }
});

test('bound widget emits the accepted numeric value once and ignores veto and normalized no-op', () => {
    const graph = new LGraph();
    const node = graph.add(make('const'));
    node.onPropertyChanged = (key, value) => {
        if (value < 0) return false;
        node.properties[key] = Math.floor(value);
    };
    const seen = [];
    graph.events.on('widget-changed', event => seen.push(event.detail.value));
    const edit = value => LGraphCanvas.prototype.applyWidgetValue.call({}, node, node.widget, value);
    expect(edit(2.5)).toBe(true);
    expect(edit(-1)).toBe(false);
    expect(edit(2.7)).toBe(false);
    expect(seen).toEqual([2]);
    expect(node.widget.value).toBe(2);
});

test('file captures the decoder and discards obsolete and removed request results', async () => {
    const pending = new Map();
    jest.spyOn(globalThis, 'fetch').mockImplementation((url, options) => new Promise(resolve => pending.set(url, { resolve, options })));
    const graph = new LGraph();
    const file = graph.add(make('file'));
    file.setProperty('url', 'old');
    await flush();
    file.setProperty('type', 'json');
    file.setProperty('url', 'new');
    await flush();
    expect(pending.get('old').options.signal.aborted).toBe(true);
    pending.get('new').resolve(new Response('{"new":true}'));
    await flush();
    pending.get('old').resolve(new Response('old text'));
    await flush();
    expect(file.getOutputData(0)).toEqual({ new: true });
    file.setProperty('url', 'third');
    await flush();
    expect(file.getOutputData(0)).toEqual({ new: true });
    graph.remove(file);
    pending.get('third').resolve(new Response('null'));
    await flush();
    expect(file.getOutputData(0)).toEqual({ new: true });
});

test.each([
    { url: 'fixture', type: 'json' },
    { type: 'json', url: 'fixture' },
])('file hydration loads the final source and format once (%j)', async properties => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"ready":true}'));
    const file = make('file');
    file.configure({ properties });
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(file.getOutputData(0)).toEqual({ ready: true });
});

test('dropped Blob preserves bytes and can be decoded again as text', async () => {
    const file = make('file');
    const blob = new File(['abc'], 'some.txt');
    file.setProperty('type', 'blob');
    file.onDropFile(blob);
    await flush();
    expect(file.getOutputData(0)).toBe(blob);
    file.setProperty('type', 'text');
    await flush();
    expect(file.getOutputData(0)).toBe('abc');
});

test('every Watch display samples cyclic structures without invoking own getters', () => {
    const watch = make('watch');
    const value = [];
    value.push(value);
    const getter = jest.fn(() => 1);
    Object.defineProperty(value, '1', { enumerable: true, get: getter });
    jest.spyOn(watch, 'getInputData').mockReturnValue(value);
    for (const display of ['text', 'tree', 'value', 'auto']) {
        watch.setProperty('display', display);
        watch.onExecute();
        if (display === 'text') expect(watch.value).toContain('[Circular]');
        if (display === 'tree') expect(watch._treeViewer.value).toEqual(['[Circular]', '[Accessor]']);
    }
    expect(getter).not.toHaveBeenCalled();
    expect(watch._treeViewer).toBeNull();
});

test('Console defaults to legacy arguments and supports explicit event payloads', () => {
    const node = make('console');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    node.setProperty('msg', 'message');
    node.onAction('warn', false);
    node.setProperty('include_payload', true);
    const restored = make('console');
    restored.configure(JSON.parse(JSON.stringify(node.serialize())));
    restored.onAction('warn', false);
    expect(warn.mock.calls).toEqual([['message', 'warn'], ['message', false]]);
});

test('removing stopped nodes cancels every pending alert and download', () => {
    jest.useFakeTimers({ doNotFake: ['performance'] });
    const previousAlert = globalThis.alert;
    globalThis.alert = jest.fn();
    try {
        const graph = new LGraph();
        const alert = graph.add(make('alert'));
        const download = graph.add(make('download'));
        jest.spyOn(download, 'getInputData').mockReturnValue(false);
        const save = jest.spyOn(download, 'downloadAsFile').mockImplementation(() => {});
        for (let i = 0; i < 2; i++) {
            alert.onAction();
            download.onAction();
        }
        expect(alert._actionTimers.size).toBe(2);
        expect(download._actionTimers.size).toBe(2);
        graph.clear();
        jest.runAllTimers();
        expect(save).not.toHaveBeenCalled();
        expect(alert._actionTimers.size).toBe(0);
        expect(globalThis.alert).not.toHaveBeenCalled();
    } finally {
        if (previousAlert === undefined) delete globalThis.alert;
        else globalThis.alert = previousAlert;
    }
});

test('dropped files reopen without fetching the filename and accept a new drop', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('remote'));
    const graph = new LGraph();
    const file = graph.add(make('file'));
    file.setProperty('url', 'old.txt');
    file.onDropFile(new File(['first'], 'relative.txt'));
    await flush();
    expect(file.getOutputData(0)).toBe('first');
    const saved = JSON.parse(JSON.stringify(file.serialize()));
    expect(saved.properties).toEqual({ url: '', type: 'text', dropped_file: 'relative.txt' });
    expect(saved).not.toHaveProperty('_droppedFile');

    const reopened = graph.add(make('file'));
    delete saved.id;
    reopened.configure(saved);
    await flush();
    expect(fetch).not.toHaveBeenCalled();
    expect(reopened.getOutputData(0)).toBeNull();
    expect(reopened.getTitle()).toBe('Drop file again');
    expect(reopened.execution_state).toMatchObject({ status: 'skipped', message: 'Drop relative.txt again' });

    const source = graph.add(make('string'));
    source.connect(0, reopened, 0);
    source.setOutputData(0, 'wired.txt');
    reopened.doExecute();
    await flush();
    expect(fetch).toHaveBeenCalledWith('wired.txt', expect.anything());
    expect(reopened.serialize().properties).toEqual(saved.properties);
    reopened.disconnectInput(0);
    reopened.onExecute();
    expect(reopened.execution_state?.status).toBe('skipped');

    reopened.onDropFile(new File(['second'], 'relative.txt'));
    await flush();
    expect(reopened.getOutputData(0)).toBe('second');
    reopened.setProperty('url', 'relative.txt');
    expect(reopened.serialize().properties).toEqual({ url: 'relative.txt', type: 'text' });
    await flush();
    expect(fetch).toHaveBeenLastCalledWith('relative.txt', expect.anything());
    expect(reopened.getOutputData(0)).toBe('remote');
});

test.each(['legacy', 'ancestors', 'step', 'strict'])(
    'File reports pending decode, success and persistent error under %s', async model => {
        jest.spyOn(LiteGraph, 'logDiagnostic').mockImplementation(() => {});
        let resolveDecode;
        const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
            ok: true, text: () => new Promise(resolve => { resolveDecode = resolve; }),
        }).mockResolvedValueOnce({ ok: false, status: 404 });
        const graph = new LGraph();
        graph.executionModel = model;
        const file = graph.add(make('file'));
        const messages = [];
        graph.events.on('execution-state', event => messages.push(event.detail.message));
        file.setProperty('url', 'first.txt');
        graph.runStep();
        await flush();
        graph.runStep(2);
        expect(messages.map(m => m.status)).toEqual(['running']);
        expect(messages[0]).toMatchObject({ v: 1, kind: 'status', path: file.getPath() });
        resolveDecode('complete');
        await flush();
        expect(file.getOutputData(0)).toBe('complete');
        expect(messages.map(m => m.status)).toEqual(['running', 'done']);

        file.setProperty('url', 'missing.txt');
        graph.runStep();
        await flush();
        graph.runStep(2);
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(messages.map(m => m.status)).toEqual(['running', 'done', 'running', 'error']);
        expect(messages.at(-1)).toMatchObject({ kind: 'error', message: 'HTTP 404' });
    },
);

test('stop resets pending file status and a late response cannot settle the restarted request', async () => {
    const pending = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation((url, { signal }) => (
        new Promise(resolve => pending.push({ resolve, signal }))
    ));
    const graph = new LGraph();
    const file = graph.add(make('file'));
    file.setProperty('url', 'fixture.txt');
    graph.start(0, { manual: true });
    graph.runStep();
    graph.stop();
    expect(pending[0].signal.aborted).toBe(true);
    expect(file.execution_state).toBeUndefined();
    graph.start(0, { manual: true });
    graph.runStep();
    pending[0].resolve(new Response('obsolete'));
    await flush();
    expect(file.execution_state?.status).toBe('running');
    pending[1].resolve(new Response('current'));
    await flush();
    expect(file.execution_state?.status).toBe('done');
    expect(file.getOutputData(0)).toBe('current');
    graph.stop();
});
