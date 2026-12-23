import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { bundlePath } from '../local-build.mjs';
const require = createRequire(import.meta.url);
const { LiteGraph, LGraph } = require(bundlePath('build_node/litegraph_nodejs.full.cjs'));
LiteGraph.logging_set_level(0);
const manager = LiteGraph.LibraryManager;
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => {resolve=a;reject=b;}); return {promise,resolve,reject}; };
function child() {
    const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kills = 0;
    c.kill = () => { c.kills++; return true; };
    return c;
}
async function fixture(t, libs = {}) {
    const load = manager.loadLibrary, get = manager.getLib, loaded = manager.isLibraryLoaded;
    manager.loadLibrary = async () => [];
    manager.getLib = key => libs[key];
    manager.isLibraryLoaded = key => Object.hasOwn(libs,key);
    t.after(() => {manager.loadLibrary=load;manager.getLib=get;manager.isLibraryLoaded=loaded;});
    return async type => { const n=LiteGraph.createNode(type); await n.ready; n.eventsSeen=[];
        n.triggerSlot = name => n.eventsSeen.push({name, values:Object.fromEntries(n.outputs.map((o,i)=>[o.name,n.getOutputData(i)]))}); return n; };
}
const output = (n,name) => n.getOutputData(n.findOutputSlot(name));

test('command linked false and zero remain authoritative; errors publish before close', async t => {
    let callback, options; const c=child();
    const make=await fixture(t, {'child_process':{exec(cmd, opts, cb){options=opts;callback=cb;return c;},spawn(){assert.fail('linked false must select exec');}}});
    const n=await make('sys/runCommand');
    n.properties.keepRunning=true; n.properties.killPrevious=true; n.properties.timeout=99;
    n.getInputOrProperty=name=>({command:'fixture',timeout:0,keepRunning:false,killPrevious:false})[name];
    assert.equal(await n.executeCommand(),c); assert.equal(options.timeout,0);
    const err=Object.assign(new Error('failed'),{code:7}); callback(err,'out','detail'); c.emit('close',7);
    assert.deepEqual(n.eventsSeen.map(x=>x.name),['onData','onClose','onError']);
    assert.match(n.eventsSeen[1].values.stderr,/detail/); assert.equal(n.eventsSeen[1].values.exitCode,7);
    assert.equal(output(n,'processInstance'),null); assert.equal(n._ownedChildren.size,0);
});

test('concurrent commands remain owned and removal suppresses late replies until real close', async t => {
    const calls=[];
    const make=await fixture(t, {'child_process':{exec(cmd,opts,cb){const c=child();calls.push({c,cb});return c;}}});
    const n=await make('sys/runCommand'); n.properties.command='fixture'; n.properties.killPrevious=false;
    await n.executeCommand(); await n.executeCommand();
    assert.equal(n._ownedChildren.size,2);
    const cleanup=n.onRemoved(); let done=false; cleanup.then(()=>done=true);
    assert.deepEqual(calls.map(x=>x.c.kills),[1,1]);
    for(const {c,cb} of calls){cb(null,'obsolete','');c.emit('error',new Error('after cancel'));}
    assert.deepEqual(n.eventsSeen,[]); await Promise.resolve(); assert.equal(done,false);
    for(const {c} of calls)c.emit('close',0);
    await cleanup; assert.equal(n._ownedChildren.size,0);
});

test('replacement waits for close and cannot resurrect after configure', async t => {
    const calls=[];
    const make=await fixture(t, {'child_process':{spawn(){const c=child();calls.push(c);return c;}}});
    const n=await make('sys/runCommand'); n.properties.command='fixture';n.properties.keepRunning=true;
    await n.executeCommand(); const replace=n.executeCommand(); await Promise.resolve();
    assert.equal(calls.length,1); assert.equal(calls[0].kills,1);
    const cleanup=n.onConfigure(); calls[0].emit('close',0); await Promise.all([replace,cleanup]);
    assert.equal(calls.length,1); assert.deepEqual(n.eventsSeen,[]);
});

test('process restart waits for close; rejected kill does not start another child', async t => {
    const calls=[];const cp={spawn(){const c=child();calls.push(c);return c;}};
    const make=await fixture(t,{'child_process':cp});const n=await make('sys/processControl');
    await n.startProcess(cp,'fixture',[],{}); assert.equal(n.eventsSeen[0].values.status,'running');
    assert.equal(await n.startProcess(cp,'duplicate',[],{}),calls[0]); assert.equal(calls.length,1);
    calls[0].kill=()=>false; await n.restartProcess(cp,'next',[],{});assert.equal(calls.length,1);
    calls[0].kill=()=>true; const restart=n.restartProcess(cp,'next',[],{});await Promise.resolve();assert.equal(calls.length,1);
    calls[0].emit('close',0);await restart;assert.equal(calls.length,2);
    assert.equal(n.eventsSeen.at(-1).name,'onRestarted');
    const cleanup=n.onRemoved();calls[1].emit('close',0);await cleanup;
});

test('nested detached processes are awaited without deleting graph ports', async t => {
    const c=child();const cp={spawn(){return c;}};const make=await fixture(t,{'child_process':cp});
    const graph=new LGraph();const outer=LiteGraph.createNode('graph/subgraph');graph.add(outer);
    outer.subgraph.addInput('saved','number');const n=await make('sys/processControl');outer.subgraph.add(n);
    await n.startProcess(cp,'fixture',[],{});graph.remove(outer);let done=false;const idle=graph.whenIdle().then(()=>done=true);
    await Promise.resolve();assert.equal(done,false);assert.equal(c.kills,1);assert.ok(outer.subgraph.inputs.saved);
    c.emit('close',0);await idle;assert.ok(outer.subgraph.inputs.saved);
});

test('obsolete process-list completion cannot replace newer empty success or removed data', async t => {
    const a=deferred(),b=deferred(),c=deferred();const queue=[a,b,c];
    const make=await fixture(t,{'ps-list':()=>queue.shift().promise});const n=await make('sys/processList');
    const first=n.fetchProcessList(), second=n.fetchProcessList();b.resolve([]);await second;
    a.resolve([{pid:1,name:'stale'}]);await first;assert.deepEqual(output(n,'processes'),[]);assert.equal(n.eventsSeen.length,1);
    const third=n.fetchProcessList();n.onRemoved();c.reject(new Error('late'));await third;assert.equal(n.eventsSeen.length,1);
});

test('service list uses builtin fallback and parses systemctl, service and Windows replies', async t => {
    let text='a.service loaded active running A\nb.service loaded inactive dead B\n';let exists='systemctl';const commands=[];
    const make=await fixture(t,{'child_process':{execFileSync(file,args){assert.equal(file,'sh');assert.equal(args[1],'command -v "$1"');if(args[3]!==exists)throw Error('missing');},exec(command,cb){commands.push(command);const c=child();queueMicrotask(()=>{cb(null,text,'');c.emit('close',0);});return c;}}});
    const n=await make('sys/serviceList');assert.deepEqual(n.libraries,['child_process']);
    assert.deepEqual(await n.listLinuxServices(),[{name:'a.service',status:'running'},{name:'b.service',status:'stopped'}]);
    exists='service';text=' [ + ] a\n [ - ] b\n [ ? ] c\n';
    assert.deepEqual((await n.listLinuxServices()).map(x=>x.status),['running','stopped','unknown']);
    text='SERVICE_NAME: a\r\nDISPLAY_NAME: A\r\nSTATE              : 4 RUNNING\r\n\r\nSERVICE_NAME: b\r\nSTATE : 1 STOPPED';
    assert.deepEqual((await n.fallbackListWindowsServices()).map(x=>x.name),['a','b']);assert.equal(commands.length,3);
});

test('service adapter results are published before events; stale removal does not change external services', async t => {
    const pending=deferred();const actions=[];const adapter={restart(name){actions.push(name);return pending.promise;}};
    const make=await fixture(t,{'node-linux-systemd':adapter});const n=await make('sys/serviceManager');n.platform='linux';n.linuxService=adapter;
    n.onExecute();const work=n.controlService('fixture','restart');await Promise.resolve();pending.resolve();await work;
    assert.equal(n.eventsSeen[0].name,'onRestarted');assert.equal(n.eventsSeen[0].values.serviceStatus,'running');
    n.updateServiceStatus('other');assert.equal(output(n,'serviceStatus'),'unknown');
    const later=deferred();adapter.restart=()=>later.promise;const stale=n.controlService('fixture','restart');await Promise.resolve();n.onRemoved();later.resolve();await stale;
    assert.equal(n.eventsSeen.length,1);assert.deepEqual(actions,['fixture']);
});

test('Node Sys saved interfaces and modes survive configure without side effects', async t => {
    const make=await fixture(t,{});const types=['sys/runCommand','sys/processControl','sys/serviceList','sys/fileRead','sys/fileWrite','sys/fileDelete','sys/fileExists','sys/fileList','sys/log'];
    for(const type of types){const n=await make(type);const shape=node=>({inputs:node.inputs?.map(x=>[x.name,x.type]),outputs:node.outputs.map(x=>[x.name,x.type]),mode:node.mode,properties:node.properties});const before=shape(n);n.configure(n.serialize());assert.deepEqual(shape(n),before,type);assert.deepEqual(n.eventsSeen,[]);}
});

test('system-info superseded observations retain only the latest result', async t => {
    const os=await import('node:os');const a=deferred(),b=deferred();const queue=[a,b];
    const make=await fixture(t,{'os':os,'node-os-utils':{cpu:{loadavg:()=>queue.shift().promise},netstat:{inOut:async()=>({total:{inputMb:1,outputMb:2}})}}});
    const n=await make('sys/info');const first=n.fetchSystemInfo(),second=n.fetchSystemInfo();b.resolve(2);await second;a.resolve(1);await first;
    assert.equal(output(n,'info').cpuLoad,2);assert.equal(n.eventsSeen.length,1);
});

test('logging publishes a full structured result and tolerates cyclic values', async t => {
    const written=[];const style=x=>x;const make=await fixture(t,{'fs':{appendFileSync(...args){written.push(args);}},'chalk':{blue:style,yellow:style,red:style,magenta:style}});
    const n=await make('sys/log');const log=console.log;console.log=()=>{};t.after(()=>console.log=log);
    n.properties.message={value:42};n.properties.logToFile=true;n.properties.filePath='fixture-only';
    await n.writeLog();assert.match(output(n,'formattedLog'),/"value": 42/);assert.equal(n.eventsSeen[0].values.formattedLog,output(n,'formattedLog'));
    assert.equal(written[0][0],'fixture-only');assert.equal(written[0][1],output(n,'formattedLog')+'\n');
    const cyclic={};cyclic.self=cyclic;n.properties.message=cyclic;await n.writeLog();assert.match(output(n,'formattedLog'),/Invalid JSON/);
    const shared={value:7};assert.equal(n.formatMessage({a:shared,b:shared}),JSON.stringify({a:shared,b:shared},null,2));
    assert.equal(n.formatMessage({toJSON(){return {safe:true};}}),JSON.stringify({safe:true},null,2));
});

const sysDefaults=JSON.parse(readFileSync(new URL('../../test/fixtures/node-base-compatibility/sys-defaults.json',import.meta.url)));
test('Sys constructors preserve pre-review input/output positions, types and saved defaults', async t => {
    const make=await fixture(t,{});
    for(const [type,expected] of Object.entries(sysDefaults)){const n=await make(type);assert.deepEqual({inputs:(n.inputs??[]).map(x=>[x.name,x.type]),outputs:n.outputs.map(x=>[x.name,x.type]),properties:n.properties},expected,type);assert.equal(n.mode,LiteGraph.ALWAYS,type);}
});

test('detached configure observes refused termination without hiding the caller rejection', async t => {
    const c=child();c.kill=()=>false;const cp={spawn(){return c;}};
    const make=await fixture(t,{'child_process':cp});const n=await make('sys/processControl');
    await n.startProcess(cp,'fixture',[],{});assert.equal(n.graph,null);
    await assert.rejects(n.onConfigure(),/refused termination/);
    c.emit('close',0);assert.equal(n._ownedChildren.size,0);
});

test('an onClose command chain waits for the completing child without killing it', async t => {
    const calls=[];const cp={exec(command,options,cb){const c=child();c.kill=()=>{assert.fail('completed command must not be killed');};calls.push({c,cb});return c;}};
    const make=await fixture(t,{'child_process':cp});const n=await make('sys/runCommand');n.properties.command='fixture';
    let next;n.triggerSlot=name=>{if(name==='onClose'&&calls.length===1)next=n.executeCommand();};
    await n.executeCommand();calls[0].cb(null,'complete','');assert.equal(calls.length,1);
    calls[0].c.emit('close',0);await next;assert.equal(calls.length,2);
    calls[1].cb(null,'next','');calls[1].c.emit('close',0);assert.equal(n._ownedChildren.size,0);
});

test('one refused child does not make detach finish before the other child closes', async t => {
    const calls=[];const cp={spawn(){const c=child();calls.push(c);return c;}};
    const make=await fixture(t,{'child_process':cp});const n=await make('sys/runCommand');
    n.properties.command='fixture';n.properties.keepRunning=true;n.properties.killPrevious=false;
    await n.executeCommand();await n.executeCommand();calls[0].kill=()=>false;
    let result;const cleanup=n.onRemoved().then(()=>{result='resolved';},error=>{result=error;});
    await new Promise(setImmediate);assert.equal(result,undefined);assert.equal(calls[1].kills,1);
    calls[1].emit('close',0);await cleanup;assert.match(result.message,/refused termination/);
    calls[0].emit('close',0);
});
