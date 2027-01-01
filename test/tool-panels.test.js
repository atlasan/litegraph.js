// The panels of the bundled extensions: selection inspector, node presets, settings profiles,
// problems and trace (roadmap Q3, Q5, Q7).
import { jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphCanvas } from '../src/lgraphcanvas.js';
import { LGraphGroup } from '../src/lgraphgroup.js';
import { SettingsRegistry } from '../src/settings.js';
import '../src/subgraph.js';
import '../src/extensions/view_tools.js';
import { registerSelectionField, selectionInspectorExtension, showSelectionInspector } from '../src/extensions/selection_inspector.js';
import { NODE_PRESETS_SETTING, applyNodePreset, captureNodePreset, listNodePresets, removeNodePreset, saveNodePreset } from '../src/extensions/node_presets.js';
import { SettingsProfiles, getSettingsProfiles } from '../src/extensions/settings_profiles.js';
import { problemsExtension, showProblemsPanel } from '../src/extensions/problems.js';
import { documentTrace, showTracePanel } from '../src/extensions/execution_trace.js';
import { goToNode } from '../src/extensions/tool_panel.js';

let historyWas, dom, graph, canvas, node, other, third;
beforeAll(async () => {
    LiteGraph.initialize();
    await LiteGraph.LibraryManager.ready;
    class Box {
        constructor() {
            this.addInput('in', 'number');
            this.addProperty('amount', 1, 'number', { min: 0, max: 10 });
            this.addProperty('label', 'a', 'string');
            this.addProperty('api_key', 'xyz', 'string');
            this.addWidget('combo', 'kind', 'one', null, { values: ['one', 'two'] });
        }
        onExecute() {}
    }
    Box.presets = { Loud: { properties: { amount: 9 } } };
    LiteGraph.registerNodeType('tools/box', Box);
    class Text { constructor() { this.addProperty('label', 'a', 'string'); this.addProperty('amount', 'much', 'string'); } }
    LiteGraph.registerNodeType('tools/text', Text);
});
const add = (type, x, target = graph) => { const made = LiteGraph.createNode(type); made.pos = [x, 100]; target.add(made); return made; };
beforeEach(() => {
    historyWas = LiteGraph.actionHistory_enabled; LiteGraph.actionHistory_enabled = true;
    dom = new JSDOM('<main></main>', { pretendToBeVisual: true });
    globalThis.window = dom.window; globalThis.document = dom.window.document;
    const target = {};
    dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy(target, { get: (t, key) => key in t ? t[key] : () => ({ width: 10, addColorStop() {} }), set: (t, key, value) => { t[key] = value; return true; } });
    for (const level of ['info', 'debug', 'log', 'warn', 'error']) jest.spyOn(console, level).mockImplementation(() => {});
    graph = new LGraph();
    const el = document.createElement('canvas'); el.width = 800; el.height = 600;
    document.querySelector('main').appendChild(el);
    canvas = new LGraphCanvas(el, graph, { skip_render: true });
    LGraphCanvas.active_canvas = canvas;
    LiteGraph.extensions.attachCanvas(canvas);
    [node, other, third] = [add('tools/box', 100), add('tools/box', 400), add('tools/text', 700)];
    graph.onGraphChanged({ action: 'start', doSave: true });
});
afterEach(() => {
    LiteGraph.actionHistory_enabled = historyWas;
    LiteGraph.settings.resetAll('LiteGraph.');
    canvas.closePanels();
    dom.window.close(); delete globalThis.window; delete globalThis.document;
    jest.restoreAllMocks();
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 45));
const row = (panel, name) => panel._rows.find((r) => r.dataset.property === name);
const chip = (r) => r.querySelector('.lg-mixed-chip');

describe('selection inspector', () => {
    test('shows what the items share, marks what differs, and edits all as one undo step', async () => {
        other.properties.amount = 5; graph.onGraphChanged({ action: 'set', doSave: true });
        canvas.selectNodes([node, other]);
        const panel = showSelectionInspector(canvas);
        expect(row(panel, 'label')).toBeTruthy();
        expect(chip(row(panel, 'label')).hidden).toBe(true);
        const amount = row(panel, 'amount');
        expect([amount.value, chip(amount).hidden, amount.classList.contains('lg-mixed')]).toEqual([1, false, true]);
        expect(chip(amount).title).toContain('2 different values: 1, 5');
        const revision = graph.revision;
        chip(amount).click();
        expect([node.properties.amount, other.properties.amount, chip(amount).hidden]).toEqual([1, 1, true]);
        expect(graph.revision).toBe(revision + 1);
        graph.actionHistoryBack();
        expect(graph.getNodeById(other.id).properties.amount).toBe(5);
        await settle();
        expect(canvas.tool_panel === panel).toBe(true); // it follows what undo left selected
    });

    test('a property of the same name but another type is not shared; a widget is', () => {
        canvas.selectNodes([node, other]);
        const panel = showSelectionInspector(canvas);
        expect(row(panel, 'kind')).toBeTruthy();
        canvas.selectNodes([node, third]);
        panel.refresh();
        expect([!!row(panel, 'label'), !!row(panel, 'amount'), !!row(panel, 'kind')]).toEqual([true, false, false]);
    });

    test('nodes, groups and reroutes: position lines all up, colour reaches nodes and groups', () => {
        const group = new LGraphGroup('g'); group.pos = [900, 900]; graph.add(group);
        node.addOutput('out', 'number');
        const reroute = graph.addReroute([300, 300], node.connect(0, other, 0));
        canvas.selectNodes([node, other]);
        canvas.selectItem(group, true); canvas.selectItem(reroute, true);
        const panel = showSelectionInspector(canvas);
        const swatch = [...row(panel, 'color').querySelectorAll('.lg-swatch')].find((b) => /red/i.test(b.title));
        swatch.click();
        expect([node.bgcolor, other.color, group.color]).toEqual([LGraphCanvas.node_colors.red.bgcolor, LGraphCanvas.node_colors.red.color, LGraphCanvas.node_colors.red.groupcolor]);
        other.pin(true);
        chip(row(panel, 'x')).click();
        expect([node.pos[0], other.pos[0], group.pos[0], reroute.pos[0]]).toEqual([100, 400, 100, 100]);
        expect(panel.querySelector('.lg-tool-head').textContent).toBe('2 nodes, 1 group, 1 reroute');
        expect(row(panel, 'amount')).toBeTruthy(); // the nodes' own, whatever else is selected
    });

    test('Details turns into it and back while it follows the selection', async () => {
        LiteGraph.settings.set('LiteGraph.Panel.FollowSelection', true);
        canvas.selectNodes([node]);
        canvas.openNodePanel(node);
        canvas.selectNodes([other], true); await settle();
        expect([canvas.tool_panel?.panel_id, canvas.node_panel]).toEqual(['selection', null]);
        canvas.selectNodes([other]); await settle();
        expect([canvas.tool_panel, canvas.node_panel?.node]).toEqual([null, other]);
        LiteGraph.settings.set('LiteGraph.Panel.InspectSelection', false);
        canvas.selectNodes([node], true); await settle();
        expect(canvas.tool_panel).toBeNull();
    });

    test('packs add fields and sections; switching the extension off closes the panel', () => {
        const removeField = registerSelectionField({ id: 'area', label: 'Area', kinds: ['node'], info: () => ({ type: 'number', readonly: true }), get: (n) => n.size[0] * n.size[1], set: () => false });
        const render = jest.fn();
        const removeSection = LiteGraph.registerPanelSection({ id: 'mine', panel: 'selection', title: 'Mine', render });
        canvas.selectNodes([node, other]);
        const panel = showSelectionInspector(canvas);
        expect(row(panel, 'area')).toBeTruthy();
        expect(render.mock.calls[0][1].items).toEqual([node, other]);
        expect(() => registerSelectionField({ id: 'mode', kinds: ['node'], get() {}, set() {} })).toThrow('already');
        removeField(); removeSection();
        LiteGraph.settings.set(`LiteGraph.Extensions.${selectionInspectorExtension.name}.Enabled`, false);
        expect(canvas.tool_panel).toBeNull();
        expect(LiteGraph.commands.get('litegraph.selection.edit')).toBeFalsy();
    });

    test('a read-only canvas shows the values and changes nothing', () => {
        other.properties.amount = 5; canvas.read_only = true;
        canvas.selectNodes([node, other]);
        const amount = row(showSelectionInspector(canvas), 'amount');
        expect(chip(amount).disabled).toBe(true);
        chip(amount).click();
        expect(other.properties.amount).toBe(5);
    });
});

describe('node presets', () => {
    test('save, list, apply as one undo step, remove; keys and passwords stay out', () => {
        node.properties.amount = 7; node.widgets[0].value = 'two';
        expect(saveNodePreset(node, 'Mine')).toEqual({ properties: { amount: 7, label: 'a' }, widgets: { kind: 'two' } });
        expect(listNodePresets(node.type).map((p) => [p.name, p.own])).toEqual([['Mine', true], ['Loud', false]]);
        const revision = graph.revision;
        expect(applyNodePreset([other], 'Mine', canvas)).toBe(true);
        expect([other.properties.amount, other.widgets[0].value, graph.revision]).toEqual([7, 'two', revision + 1]);
        applyNodePreset([node, other], 'Loud');
        expect([node.properties.amount, other.properties.amount, other.properties.label]).toEqual([9, 9, 'a']);
        expect(applyNodePreset([node], 'None')).toBe(false);
        // a settings file carries them
        expect(LiteGraph.settings.toJSON().values[NODE_PRESETS_SETTING][node.type].Mine).toBeTruthy();
        expect([removeNodePreset(node.type, 'Mine'), removeNodePreset(node.type, 'Loud')]).toEqual([true, false]);
        expect(LiteGraph.settings.get(NODE_PRESETS_SETTING)).toEqual({});
    });

    test('a stored value is a copy, and values a node does not have are skipped', () => {
        node.addProperty('list', [1]);
        const preset = captureNodePreset(node);
        applyNodePreset([other], { properties: { ...preset.properties, nothing: 1 } });
        expect(other.properties.nothing).toBeUndefined();
        node.properties.list.push(2);
        expect(preset.properties.list).toEqual([1]);
    });

    test('the node menu and Details offer them', () => {
        saveNodePreset(node, 'Mine');
        const items = LiteGraph.menus.collect('node', LiteGraph.commands.contextFor(canvas, { node }));
        const menu = items.find((item) => item?.id === 'node.presets');
        expect(menu.submenu.options.map((o) => o?.content)).toEqual(['Mine', 'Loud', undefined, 'Save as preset…', 'Remove']);
        canvas.openNodePanel(node);
        const lines = [...canvas.node_panel.querySelectorAll('.lg-tool-line .lg-tool-name')].map((el) => el.textContent);
        expect(lines).toEqual(['Mine', 'Loud']);
    });
});

describe('settings profiles', () => {
    const make = () => {
        const settings = new SettingsRegistry();
        settings.define({ id: 'LiteGraph.Settings.Profiles', type: 'json', default: () => ({}), hidden: true, fromFile: false });
        settings.define({ id: 'LiteGraph.Settings.Profile', default: '', hidden: true, fromFile: false });
        settings.define({ id: 'A.One', default: 1 }); settings.define({ id: 'A.Two', default: false });
        settings.define({ id: 'A.State', default: 'x', hidden: true });
        return { settings, profiles: new SettingsProfiles(settings) };
    };

    test('switching sets every setting, and the settings before are kept', () => {
        const { settings, profiles } = make();
        settings.set('A.One', 5); settings.set('A.State', 'kept');
        profiles.save('Mine');
        expect([profiles.active, profiles.modified]).toEqual(['Mine', false]);
        settings.set('A.Two', true);
        expect(profiles.modified).toBe(true);
        expect(profiles.use('Defaults')).toMatchObject({ kept: true, reset: ['A.One', 'A.Two'] });
        expect([settings.get('A.One'), settings.get('A.Two'), settings.get('A.State')]).toEqual([1, false, 'kept']);
        expect(profiles.use('Mine').kept).toBe(false);
        expect([settings.get('A.One'), settings.get('A.Two')]).toEqual([5, false]);
        profiles.use(SettingsProfiles.PREVIOUS);
        expect([settings.get('A.One'), settings.get('A.Two')]).toEqual([5, true]);
    });

    test('a host registers its own; files are checked; built-in names are refused', () => {
        const { settings, profiles } = make();
        const remove = profiles.register('House', { litegraph_settings: 1, about: 'ours', values: { 'A.One': 3, 'A.Two': 'no' } });
        expect(profiles.use('House').refused.map((r) => r.id)).toEqual(['A.Two']);
        expect(settings.get('A.One')).toBe(3);
        expect(() => profiles.save('House')).toThrow('built in');
        expect(() => profiles.add('Bad', '{"values":{}}')).toThrow('settings file');
        profiles.add('File', JSON.stringify({ litegraph_settings: 1, values: { 'A.One': 8 } }));
        expect(profiles.list().map((r) => [r.name, r.own])).toEqual([['Defaults', false], ['House', false], ['File', true]]);
        remove();
        expect(profiles.active).toBe('');
        expect(profiles.remove('File')).toBe(true);
        expect(() => profiles.use('File')).toThrow('no File');
    });

    test('a profile switches other extensions, never the one that switches profiles', () => {
        const profiles = getSettingsProfiles();
        const off = 'LiteGraph.Extensions.litegraph.problems.Enabled', own = 'LiteGraph.Extensions.litegraph.settings_profiles.Enabled';
        const remove = profiles.register('Quiet', { litegraph_settings: 1, values: { [off]: false, [own]: false, 'LiteGraph.Problems.Show': 'error' } });
        profiles.use('Quiet');
        expect([LiteGraph.settings.get(off), LiteGraph.settings.get(own)]).toEqual([false, true]);
        profiles.use('Defaults');
        expect([LiteGraph.settings.get(off), LiteGraph.settings.get('LiteGraph.Problems.Show')]).toEqual([true, 'info']);
        remove();
    });

    test('Options has a Profiles tab, and the canvas menu lists them once there is one', () => {
        const menu = () => LiteGraph.menus.collect('canvas', LiteGraph.commands.contextFor(canvas)).find((item) => item?.id === 'canvas.settings-profile');
        expect(menu()).toBeUndefined();
        getSettingsProfiles().save('Mine');
        expect(menu().submenu.options.map((o) => o?.content)).toEqual(['Defaults', '✓ Mine', undefined, 'Save settings as profile…']);
        canvas.showShowGraphOptionsPanel();
        expect([...canvas.options_panel.querySelectorAll('.lg-tool-line .lg-tool-name')].map((el) => el.textContent)).toEqual(['Defaults', '✓ Mine']);
    });
});

describe('problems panel', () => {
    const texts = (panel) => [...panel.querySelectorAll('.lg-problem .lg-tool-text')].map((el) => el.textContent);
    test('lists the store live, leads into subgraphs, runs fixes and outlines nodes', async () => {
        const outer = add('graph/subgraph', 900);
        const inner = add('tools/box', 10, outer.subgraph);
        const panel = showProblemsPanel(canvas);
        const before = texts(panel).length;
        const run = jest.fn();
        graph.diagnostics.report({ source: 'host', code: 'deep', severity: 'error', path: inner.getPath(), message: 'Look inside', fix: { label: 'Mend', run } });
        graph.diagnostics.report({ source: 'host', code: 'near', severity: 'warning', path: node.getPath(), message: '<b>Near</b>' });
        await settle();
        expect(texts(panel).slice(0, 2)).toEqual(['Look inside', '<b>Near</b>']);
        expect(texts(panel).length).toBe(before + 2);
        expect(canvas.getNodeHighlights(node)).toHaveLength(1);
        [...panel.querySelectorAll('button')].find((b) => b.textContent === 'Mend').click();
        expect(run).toHaveBeenCalledTimes(1);
        panel.querySelector('.lg-link-btn').click();
        expect(canvas.graph).toBe(outer.subgraph);
        expect(canvas.selected_nodes[inner.id]).toBe(inner);
        await settle();
        expect(canvas.tool_panel).toBe(panel); // it stays open inside
        goToNode(canvas, node);
        expect([canvas.graph, canvas.selected_nodes[node.id]]).toEqual([graph, node]);
        panel.close();
        expect(canvas.getNodeHighlights(node)).toEqual([]);
    });

    test('the level setting, and following another document', async () => {
        graph.diagnostics.report({ source: 'host', code: 'near', severity: 'warning', message: 'Near' });
        LiteGraph.settings.set('LiteGraph.Problems.Show', 'error');
        const panel = showProblemsPanel(canvas);
        expect(texts(panel)).toEqual([]);
        expect(panel.textContent).toContain('more at other levels');
        const next = new LGraph();
        next.diagnostics.report({ source: 'host', code: 'x', severity: 'error', message: 'Next' });
        canvas.setGraph(next); await settle();
        expect(texts(panel)).toEqual(['Next']);
        expect(LiteGraph.commands.execute(problemsExtension.commands[0].id, LiteGraph.commands.contextFor(canvas)).result).toBe(false); // the key closes it
        expect(canvas.tool_panel).toBeNull();
    });
});

describe('trace panel', () => {
    test('records while open and on, lists nodes and calls, and stops when it closes', () => {
        const panel = showTracePanel(canvas, { record: true });
        const trace = documentTrace(graph);
        graph.runStep(); graph.runStep();
        panel.refresh();
        const names = [...panel.querySelectorAll('.lg-trace-node .lg-tool-name')].map((el) => el.textContent);
        expect(names.sort()).toEqual([node.title, other.title].sort());
        expect(panel.querySelector('.lg-trace-node .lg-tool-text').textContent).toMatch(/^2 runs · /);
        expect(panel.querySelectorAll('.lg-trace-call')).toHaveLength(4);
        panel.close();
        expect([trace.recording, trace.total]).toEqual([false, 4]);
        LiteGraph.commands.execute('litegraph.trace.record', LiteGraph.commands.contextFor(canvas));
        expect(trace.recording).toBe(true);
        LiteGraph.commands.execute('litegraph.trace.record', LiteGraph.commands.contextFor(canvas));
        expect(trace.recording).toBe(false);
    });

    test('one tool panel at a time, in the place of Details', () => {
        canvas.openNodePanel(node);
        showTracePanel(canvas);
        expect(canvas.node_panel).toBeNull();
        showProblemsPanel(canvas);
        expect([canvas.tool_panel.panel_id, document.querySelectorAll('.lg-tool-panel').length]).toEqual(['problems', 1]);
        canvas.openNodePanel(node);
        expect(canvas.tool_panel).toBeNull();
    });
});
