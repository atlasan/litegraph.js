import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const root=process.cwd();
const require=createRequire(path.join(root,'package.json'));
const {parse}=require('espree');
const walk=(dir)=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]);
const registrations=[], replacements=[], dynamic=[];
for(const file of [...walk('src').filter(f=>f.endsWith('.js')),'apps/editor/js/demos.js','apps/editor/js/upstream-demo-nodes.js']){
 const source=fs.readFileSync(file,'utf8');
 const ast=parse(source,{ecmaVersion:'latest',sourceType:'module',loc:true,range:true});
 const visit=(n)=>{if(!n||typeof n!=='object')return;
 if(n.type==='CallExpression'){
 const method=n.callee?.property?.name??n.callee?.name;
 if(['registerNodeType','wrapFunctionAsNode','registerShaderNode','registerNodeReplacement'].includes(method)){
 const arg=n.arguments[0]; const value=arg?.type==='Literal'?arg.value:null;
 const entry={file,line:n.loc.start.line,method,type:typeof value==='string'?(method==='registerShaderNode'?'shader::'+value:value):null,expression:source.slice(n.range[0],n.range[1]).split('\n')[0].slice(0,200)};
 if(method==='registerNodeReplacement'){
 for(const prop of arg?.properties??[])if(['old_type','new_type','auto'].includes(prop.key.name))entry[prop.key.name]=prop.value.value;
 replacements.push(entry);
 }else if(entry.type)registrations.push(entry);else dynamic.push(entry);
 }
 }
 for(const [k,v]of Object.entries(n))if(!['loc','range'].includes(k)){if(Array.isArray(v))v.forEach(visit);else visit(v);}
 };visit(ast);
}
const {loadCatalog,createForReference}=await import(pathToFileURL(path.join(root,'tools/node-reference.mjs')));
const saved=console.log;for(const k of ['log','warn','info','debug','error'])console[k]=()=>{};
const {LiteGraph}=await loadCatalog();
const runtime=[];
for(const type of Object.keys(LiteGraph.registered_node_types).sort()){
 const node=await createForReference(LiteGraph,type), def=LiteGraph.getNodeDefinition(type);
 runtime.push({type,created:!!node,pack:def.pack?.id,capabilities:def.capabilities,execution:def.execution,inputs:node?.inputs?.map(s=>[s.name,s.type]),outputs:node?.outputs?.map(s=>[s.name,s.type]),properties:Object.keys(node?.properties??{}),source:registrations.filter(r=>r.type===type)});
}
const testFiles=[...walk('test'),...walk('tools/tests'),...walk('tools/browser')].filter(f=>/\.(?:js|mjs)$/.test(f));
const exampleIndex=JSON.parse(fs.readFileSync('apps/editor/examples/index.json','utf8'));
const examples=[];
for(const entry of exampleIndex.examples){
 const file=path.join('apps/editor/examples',entry.file);
 if(!fs.existsSync(file))continue;
 const types=new Set();
 const collect=value=>{if(!value||typeof value!=='object')return;if(typeof value.type==='string')types.add(value.type);Object.values(value).forEach(v=>Array.isArray(v)?v.forEach(collect):collect(v));};
 collect(JSON.parse(fs.readFileSync(file,'utf8')));
 examples.push({id:entry.id,file,status:entry.category==='wip'?'wip':entry.needs?.some(n=>['network','audio','midi'].includes(n))?'load only':'run fixture',types:[...types].sort()});
}
for(const entry of runtime){
 entry.testReferences=testFiles.filter(file=>{const source=fs.readFileSync(file,'utf8');return source.includes(JSON.stringify(entry.type))||source.includes("'"+entry.type+"'");});
 entry.examples=examples.filter(e=>e.types.includes(entry.type)).map(({types,...rest})=>rest);
}
const result={base:'LG/dev_node_base @ 921b9047 + pre-existing node-base changes',registrations,replacements,dynamic,runtime,examples,unregisteredImplementations:[{file:'src/nodes/libraries/udp.js',class:'UDPClientNode',status:'source only; no registration'}]};
const output=new URL('./inventory.json',import.meta.url);
fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');
process.stdout.write(JSON.stringify({runtime:runtime.length,constructed:runtime.filter(x=>x.created).length,literalSites:registrations.length,dynamicSites:dynamic.length,output:'inventory.json'})+'\n');
process.exit(0);
