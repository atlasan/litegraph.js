// Explicit regeneration from the fixed pre-node-base source; never from current runtime.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const root=process.argv[2], output=process.argv[3];
if(!root||!output)throw Error('Usage: node generate-policy.mjs <archived-c19e52f4-root> <output-file>');
const expected={
  "src/lgraph.js": "172c3f5fb367ed29f04cf1492f51087baf39783f0be736b0eaa9956a1e8c189e",
  "src/lgraphnode.js": "7e3957e9b997484ae9b7635e2ca002297f720259d47c917b18670f4829cbc8f3",
  "src/nodes/logic.js": "77815797554c88ad5f97b7e4b341121381fbffa632cd23e1f7b0e0ef88ca720c",
  "src/nodes/objects.js": "6496edbfbca8070520656cc7e6c02f9ebc5646924d5ef5f50fc0043695d103e0",
  "src/nodes/graphics.js": "bc33c3e543dabe1f0b29e6e70d4384467333106471e2c78eb3f8e6ecb767b71f",
  "src/nodes/network.js": "0186670cfc2342ef63cb61c3d1caa40c0f78be25d67a3755a60b28a549977fde"
};
for(const [file,hash]of Object.entries(expected))if(createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')!==hash)throw Error('Historical source mismatch: '+file);
const {LiteGraph}=await import(pathToFileURL(path.join(root,'src/litegraph.js')));
const {LGraph}=await import(pathToFileURL(path.join(root,'src/lgraph.js')));
LiteGraph.initialize();LiteGraph.logging_set_level(0);
for(const name of ['logic','objects','graphics','network'])await import(pathToFileURL(path.join(root,'src/nodes/'+name+'.js')));
globalThis.fetch=()=>{throw Error('Historical generation must not fetch');};
const graph=new LGraph();graph.id='nbc-historical-policies';
for(const [index,type]of ['logic/selector','objects/get_property','graphics/image','network/websocket','network/webrtc'].entries()){
 const node=LiteGraph.createNode(type);node.id=index+1;node.pos=[100+index*250,80];graph.add(node);
}
const selector=graph._nodes[0];let value='A';selector.getInputData=index=>index===0?0:value;
selector.onExecute();value=undefined;selector.onExecute();const selectorMissing=selector.getOutputData(0);
const property=graph._nodes[1];property.properties.value='value';let object={value:'A'};property.getInputData=()=>object;
property.onExecute();object=undefined;property.onExecute();const propertyMissing=property.getOutputData(0);
const ws=graph._nodes[3];let closes=0;ws._ws={close(){closes++;}};ws.onStop?.();
const rtc=graph._nodes[4];rtc.peerConnection={close(){closes++;}};rtc.onStop?.();
const image=graph._nodes[2];const images=[];
globalThis.document={createElement(){const img={width:0};images.push(img);return img;}};
image.loadImage('A');images[0].width=1;image.onExecute();const frame=images[0];image.loadImage('B');
const imageBeforeStepHold=image.getOutputData(0)===frame;image.onExecute();const imagePendingStepNull=image.getOutputData(0)===null;
const document=graph.serialize();
fs.writeFileSync(output,JSON.stringify({source:'c19e52f4',sourceHashes:expected,document,expected:{selectorMissing,propertyMissing,stopCloses:closes,imageBeforeStepHold,imagePendingStepNull}},null,2)+'\n');
