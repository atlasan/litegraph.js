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

test.each(['legacy','current'])('Selector retention is explicit and falsy values remain data: %s', profile => {
    const [graph,node]=load('logic/selector',profile);let selected=0;let value='A';
    node.getInputData=index=>index===0?selected:value;
    node.onExecute(); expect(node.getOutputData(0)).toBe('A');
    selected=1;value=undefined;node.onExecute();expect(node.getOutputData(0)).toBe(profile==='legacy'?'A':undefined);
    for(value of [false,0,'',null]){node.onExecute();expect(node.getOutputData(0)).toBe(value);}
    const copy=new LGraph();copy.configure(graph.serialize());expect(copy.getNodeById('old').getCompatibilityProfile()).toBe(profile);
});

test.each(['legacy','current'])('Property Reader preserves only the chosen absent-object semantics: %s', profile => {
    const [,node]=load('objects/get_property',profile);node.properties.value='value';let object={value:'A'};node.getInputData=()=>object;
    node.onExecute();object=undefined;node.onExecute();expect(node.getOutputData(0)).toBe(profile==='legacy'?'A':undefined);
    object={value:0};node.onExecute();expect(node.getOutputData(0)).toBe(0);
    object=null;node.onExecute();expect(node.getOutputData(0)).toBe(profile==='legacy'?0:null);
    object={};node.onExecute();expect(node.getOutputData(0)).toBeUndefined();
});

test.each(['legacy','current'])('Image legacy holds only until the next execution and rejects old callbacks: %s', profile => {
    const [,node]=load('graphics/image',profile);const images=[];
    globalThis.document={createElement:()=>{const img={width:0,removeAttribute:jest.fn()};images.push(img);return img;}};
    node.loadImage('A');const a=images[0];a.width=1;a.onload();node.onExecute();expect(node.getOutputData(0)).toBe(a);
    const stale=a.onload;node.loadImage('B');expect(node.getOutputData(0)).toBe(profile==='legacy'?a:null);
    stale();expect(node.img).toBe(images[1]);node.onExecute();expect(node.getOutputData(0)).toBeNull();
});

test('captured pre-node-base document reproduces historical traces without identity/port changes', () => {
    const graph=new LGraph();graph.configure(historical.document,false,{compatibilityProfile:'legacy'});
    const selector=graph.getNodeById(1);let value='A';selector.getInputData=index=>index===0?0:value;selector.onExecute();value=undefined;selector.onExecute();
    expect(selector.getOutputData(0)).toBe(historical.expected.selectorMissing);
    const property=graph.getNodeById(2);let object={value:'A'};property.getInputData=()=>object;property.onExecute();object=undefined;property.onExecute();
    expect(property.getOutputData(0)).toBe(historical.expected.propertyMissing);
    let closes=0;graph.getNodeById(4)._ws={close(){closes++;}};graph.getNodeById(5).peerConnection={close(){closes++;}};
    graph.start(0,{manual:true});graph.stop();expect(closes).toBe(historical.expected.stopCloses);
    const shape=doc=>doc.nodes.map(({id,type,pos,size,mode,inputs,outputs})=>({id,type,pos,size,mode,inputs:inputs?.map(({name,type,link})=>({name,type,link})),outputs:outputs?.map(({name,type,links})=>({name,type,links}))}));
    expect(shape(graph.serialize())).toEqual(shape(historical.document));
    graph.clear();expect(closes).toBe(2);
});

test('a retained completed image stays usable until execution, and repeated edits/removal release owners', () => {
    const [,node]=load('graphics/image','legacy');const images=[];
    globalThis.document={createElement(){const img={width:0,removeAttribute:jest.fn()};images.push(img);return img;}};
    node.loadImage('A');images[0].width=1;node.onExecute();node.loadImage('B');node.loadImage('C');
    expect(node.getOutputData(0)).toBe(images[0]);expect(images[0].removeAttribute).not.toHaveBeenCalled();expect(images[1].removeAttribute).toHaveBeenCalledTimes(1);
    expect(historical.expected.imageBeforeStepHold).toBe(true);node.onExecute();expect(node.getOutputData(0)).toBeNull();
    expect(historical.expected.imagePendingStepNull).toBe(true);expect(images[0].removeAttribute).toHaveBeenCalledTimes(1);
    node.onRemoved();expect(images[2].removeAttribute).toHaveBeenCalledTimes(1);
});

test('an explicitly released image reacquires its saved URL on a new owner Start', async () => {
    const [graph,node]=load('graphics/image','legacy');const images=[];
    globalThis.document={createElement(){const img={width:0,removeAttribute:jest.fn()};images.push(img);return img;}};
    node.setProperty('url','A');expect(images.length).toBe(1);await graph.releaseResources();expect(node.img).toBeNull();
    graph.start(0,{manual:true});expect(images.length).toBe(2);graph.stop();await graph.releaseResources();
});

test('legacy native image replacement retains the completed owner until execution, then releases both URLs once', () => {
    const [,node]=load('graphics/image','legacy');const images=[];
    globalThis.document={createElement(){const img={width:0,removeAttribute:jest.fn()};images.push(img);return img;}};
    const revoke=jest.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
    jest.spyOn(URL,'createObjectURL').mockReturnValue('blob:B');
    node.properties.url='saved-A';node.loadImage('blob:A',undefined,true);images[0].width=1;node.onExecute();
    node.onDropFile({name:'B.png'});expect(node.properties.url).toBe('');expect(node.getOutputData(0)).toBe(images[0]);
    expect(revoke).not.toHaveBeenCalled();node.onExecute();expect(revoke).toHaveBeenCalledWith('blob:A');
    node.onRemoved();expect(revoke.mock.calls.map(args=>args[0])).toEqual(['blob:A','blob:B']);
});
