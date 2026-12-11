import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.argv[2];
const {createForReference}=await import(pathToFileURL(path.resolve('tools/node-reference.mjs')));
new Function(fs.readFileSync(path.join(root,'vendor/gl-matrix-min.js'),'utf8')).call(globalThis);
const {LiteGraph}=await import(pathToFileURL(path.join(root,'.lg/local-build/build/litegraph_nodejs.full.js')));await LiteGraph.LibraryManager.ready;const failed=[];
const result={failed,nodes:[]};
for(const type of Object.keys(LiteGraph.registered_node_types).sort()){
 let node;try{node=await createForReference(LiteGraph,type);}catch{}
 result.nodes.push({type,created:!!node,inputs:node?.inputs?.map(s=>[s.name,s.type,s.pos??null]),outputs:node?.outputs?.map(s=>[s.name,s.type,s.pos??null]),size:node?.size?Array.from(node.size):null,connectionPositions:node?{inputs:(node.inputs??[]).map((_,i)=>Array.from(node.getConnectionPos(true,i))),outputs:(node.outputs??[]).map((_,i)=>Array.from(node.getConnectionPos(false,i)))}:null,methods:node?Object.getOwnPropertyNames(Object.getPrototypeOf(node)).filter(k=>!k.startsWith('_')&&typeof Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node),k)?.value==='function').sort():[],classFields:node?Object.getOwnPropertyNames(node.constructor).filter(k=>!k.startsWith('_')&&!['name','length','prototype'].includes(k)).sort():[],mode:node?.mode,properties:node?.properties,widgets:node?.widgets?.map(w=>[w.name,w.type,w.value,w.options?.property]),optionalInputs:node?.onGetInputs?.(),optionalOutputs:node?.onGetOutputs?.()});
}
fs.writeFileSync(process.argv[3],JSON.stringify(result,null,2));
process.stdout.write(JSON.stringify({registered:result.nodes.length,constructed:result.nodes.filter(n=>n.created).length,failed})+'\n');process.exit();
