import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const tool=fileURLToPath(new URL('../migrate-compatibility.mjs',import.meta.url));
const historical=JSON.parse(fs.readFileSync(new URL('../../test/fixtures/node-base-compatibility/historical-policies.json',import.meta.url))).document;
function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nbc-migrate-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return path.join(dir,'graph.json');}
const run=(...args)=>spawnSync(process.execPath,[tool,...args],{encoding:'utf8'});
test('compatibility migration is dry by default and explicit adoption preserves historical node/slot identity',t=>{
 const file=fixture(t);const original=JSON.stringify(historical);fs.writeFileSync(file,original,{mode:0o600});
 assert.equal(run('--profile','legacy',file).status,0);assert.equal(fs.readFileSync(file,'utf8'),original);assert.equal(fs.existsSync(file+'.nbc-backup'),false);
 assert.equal(run('--profile','legacy','--write',file).status,0);const migrated=JSON.parse(fs.readFileSync(file));assert.equal(migrated.config.litegraph_compatibility.profile,'legacy');
 const clean=structuredClone(migrated);delete clean.config.litegraph_compatibility;for(const node of clean.nodes)delete node.litegraph_compatibility;
 assert.deepEqual(clean,historical);assert.equal(fs.readFileSync(file+'.nbc-backup','utf8'),original);
 if(process.platform!=='win32'){assert.equal(fs.statSync(file).mode&0o777,0o600);assert.equal(fs.statSync(file+'.nbc-backup').mode&0o777,0o600);}
 assert.equal(run('--profile','current','--write',file).status,0);assert.deepEqual(JSON.parse(fs.readFileSync(file)),migrated,'import defaults cannot replace saved semantics');
});
test('future profiles and invalid batches refuse without replacing files or creating backups',t=>{
 const file=fixture(t);const data=structuredClone(historical);data.config.litegraph_compatibility={version:2,profile:'legacy'};const original=JSON.stringify(data);fs.writeFileSync(file,original);
 assert.notEqual(run('--profile','current','--write',file).status,0);assert.equal(fs.readFileSync(file,'utf8'),original);assert.equal(fs.existsSync(file+'.nbc-backup'),false);
 assert.notEqual(run('--profile','guess',file).status,0);
});
test('an existing backup is never overwritten',t=>{
 const file=fixture(t);const original=JSON.stringify(historical);fs.writeFileSync(file,original);fs.writeFileSync(file+'.nbc-backup','keep me');
 assert.notEqual(run('--profile','legacy','--write',file).status,0);assert.equal(fs.readFileSync(file,'utf8'),original);assert.equal(fs.readFileSync(file+'.nbc-backup','utf8'),'keep me');
});
