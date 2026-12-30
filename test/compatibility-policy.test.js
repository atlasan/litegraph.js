import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { jest } from '@jest/globals';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import '../src/nodes/logic.js';
import '../src/nodes/objects.js';
import '../src/nodes/network.js';
import '../src/nodes/graphics.js';

beforeAll(() => LiteGraph.initialize());
afterEach(() => { jest.restoreAllMocks(); delete globalThis.document; });
const mark = profile => ({ version: 1, profile });
const oldDocument = type => ({ version: 0.4, litegraph_version: '0.18.1', litegraph_modes: 2, config: {}, nodes: [{ id: 'old', type, pos: [91, 73], size: [220, 90], mode: LiteGraph.ALWAYS, properties: {} }], links: [] });
const load = (type, profile) => { const graph = new LGraph(); graph.configure(oldDocument(type), false, {compatibilityProfile: profile}); return [graph, graph.getNodeById('old')]; };

const historical=JSON.parse(fs.readFileSync(new URL('./fixtures/node-base-compatibility/historical-policies.json',import.meta.url),'utf8'));

test('new graphs and detached nodes save current semantics without changing properties', () => {
    const graph = new LGraph();
    const node = graph.add(LiteGraph.createNode('logic/selector'));
    const properties = {...node.properties};
    const doc = graph.serialize();
    expect(doc.config.litegraph_compatibility).toEqual(mark('current'));
    expect(doc.nodes[0].litegraph_compatibility).toEqual(mark('current'));
    expect(node.properties).toEqual(properties);
    expect(LiteGraph.createNode('logic/selector').serialize().litegraph_compatibility).toEqual(mark('current'));
});

test('ambiguous unmarked 0.18.1 imports refuse atomically, including validated/off paths', () => {
    const graph = new LGraph(); const original = graph.add(new LGraphNode('preserved'));
    const data = oldDocument('network/websocket'); const before = JSON.stringify(data);
    expect(() => graph.configure(data)).toThrow(/Choose legacy/);
    const result = graph.configureValidated(data);
    expect(result.ok).toBe(false); expect(result.report.issues[0].code).toBe('compatibility-required');
    expect(graph._nodes).toEqual([original]); expect(JSON.stringify(data)).toBe(before);
    const getSetting = LiteGraph.settings.get.bind(LiteGraph.settings);
    jest.spyOn(LiteGraph.settings, 'get').mockImplementation(key => key === 'LiteGraph.Loader.OnOpen' ? 'off' : getSetting(key));
    expect(graph._configureOpened(data, 'test').ok).toBe(false);
    expect(graph._nodes).toEqual([original]);
});

test('explicit host/import selection is saved, and saved markers outrank project defaults', () => {
    const graph = new LGraph(); graph.unmarkedCompatibilityProfile = 'legacy';
    graph.configure(oldDocument('logic/selector'));
    const saved = graph.serialize(); const clone = new LGraph();
    clone.configure(saved, false, {compatibilityProfile: 'current'});
    expect(clone.getCompatibilityProfile()).toBe('legacy');
    expect(clone.getNodeById('old').getCompatibilityProfile()).toBe('legacy');
    expect(saved.nodes[0].pos).toEqual([91,73]); expect(saved.nodes[0].size).toEqual([220,90]);
    expect(clone.getNodeById('old').clone().litegraph_compatibility).toEqual(mark('legacy'));
});

test('resolver sees paths, cancel keeps graph intact, and no library-version heuristic is used', () => {
    const graph = new LGraph(); graph.compatibilityResolver = jest.fn(() => null);
    expect(graph.configureValidated(oldDocument('objects/get_property')).ok).toBe(false);
    expect(graph.compatibilityResolver).toHaveBeenCalledWith(expect.objectContaining({paths:['$.nodes[0]']}));
    graph.compatibilityResolver.mockReturnValue('current');
    expect(graph.configureValidated(oldDocument('objects/get_property')).ok).toBe(true);
    expect(graph.serialize().config.litegraph_compatibility).toEqual(mark('current'));
});

test.each([{version:2,profile:'legacy'},{version:1,profile:'guess'},{version:1,profile:'legacy',session:'unknown'},null])('invalid/future markers refuse before construction: %p', compatibility => {
    const graph = new LGraph(); const data = oldDocument('network/websocket'); data.config.litegraph_compatibility = compatibility;
    const create = jest.spyOn(LiteGraph,'createNode');
    expect(graph.configureValidated(data).ok).toBe(false); expect(create).not.toHaveBeenCalled();
});

test('nested graphs, definitions and mixed node policies resolve without changing topology', () => {
    const doc = {nodes:[{id:1,type:'graph/subgraph',subgraph:oldDocument('logic/selector')}],links:[],definitions:{subgraphs:[oldDocument('objects/get_property')]}};
    expect(() => LGraph.prepareCompatibility(doc)).toThrow(/Choose legacy/);
    doc.nodes[0].subgraph.nodes[0].litegraph_compatibility=mark('current');
    const before=JSON.stringify(doc); const prepared=LGraph.prepareCompatibility(doc,{compatibilityProfile:'legacy'});
    expect(prepared.nodes[0].subgraph.nodes[0].litegraph_compatibility).toEqual(mark('current'));
    expect(prepared.definitions.subgraphs[0].nodes[0].litegraph_compatibility).toEqual(mark('legacy'));
    expect(JSON.stringify(doc)).toBe(before);
    const graph=new LGraph();graph.configure({nodes:doc.nodes,links:[]},false,{compatibilityProfile:'legacy'});
    expect(graph._nodes[0].subgraph._nodes[0].getCompatibilityProfile()).toBe('current');
});

test('runtime-only import defaults cannot be installed by serialized fields', () => {
    const graph=new LGraph();graph.configure({nodes:[],links:[],unmarkedCompatibilityProfile:'legacy',compatibilityResolver:'legacy'});
    expect(graph.unmarkedCompatibilityProfile).toBeUndefined();expect(graph.compatibilityResolver).toBeUndefined();
    expect(()=>graph.configure(oldDocument('logic/selector'))).toThrow(/Choose legacy/);
});

test('linked definition serialization stamps policies on first save and stays stable after reopen', () => {
    const graph=new LGraph();const outer=graph.add(LiteGraph.createNode('graph/subgraph'));
    const selector=outer.subgraph.add(LiteGraph.createNode('logic/selector'));selector.litegraph_compatibility=mark('legacy');
    const first=JSON.parse(JSON.stringify(graph.serialize({format:'definitions'})));const copy=new LGraph();
    expect(copy.configureValidated(first).ok).toBe(true);
    expect(copy._nodes[0].subgraph._nodes[0].getCompatibilityProfile()).toBe('legacy');
    const second=copy.serialize({format:'definitions'});
    expect(second.nodes.map(n=>n.id)).toEqual(first.nodes.map(n=>n.id));
    expect(second.definitions).toEqual(first.definitions);
});

test('curated old examples gain only the explicit legacy marker, with frozen source provenance', () => {
    const provenance=JSON.parse(fs.readFileSync(new URL('./fixtures/node-base-compatibility/example-policy-provenance.json',import.meta.url),'utf8'));
    for(const [file,hash]of Object.entries(provenance.files)){
        const text=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');const data=JSON.parse(text);
        expect(data.config.litegraph_compatibility).toEqual(mark('legacy'));
        const original=text.replace(/"litegraph_compatibility": \{"version": 1, "profile": "legacy"\},? ?/,'');
        expect(createHash('sha256').update(original).digest('hex')).toBe(hash);
    }
});

test('foreign host compatibility metadata remains untouched by the namespaced marker', () => {
    const data={nodes:[],links:[],config:{compatibility:{host:'foreign'}}};const graph=new LGraph();graph.configure(data);
    expect(graph.serialize().config.compatibility).toEqual({host:'foreign'});
    expect(graph.serialize().config.litegraph_compatibility).toEqual(mark('current'));
});
