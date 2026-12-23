#!/usr/bin/env node
// Explicit NBC-4/5 metadata adoption. No nodes are constructed and no graph code runs.
import fs from 'node:fs';
import path from 'node:path';
import { LiteGraph } from '../src/litegraph.js';
import { LGraph } from '../src/lgraph.js';
LiteGraph.initialize();
const args=process.argv.slice(2);
const at=args.indexOf('--profile');
const profile=at<0?undefined:args.splice(at,2)[1];
const write=args.includes('--write');
const files=args.filter(arg=>arg!=='--write');
if(!['legacy','current'].includes(profile)||!files.length||files.some(file=>file.startsWith('--'))){
    console.error('Usage: node tools/migrate-compatibility.mjs --profile legacy|current [--write] graph.json ...\nDefault: dry run. --write creates a .nbc-backup before replacing a file; existing backups are never overwritten. Saved profiles always win over the import default.');
    process.exitCode=1;
}else{
    // Preflight every input before changing any file.
    try{
        const changes=files.map(file=>{
            if(!fs.lstatSync(file).isFile())throw Error(file+': migration requires a regular file');
            const original=fs.readFileSync(file,'utf8');const data=JSON.parse(original);
            const validation=LiteGraph.validateGraphData(data,{repair:false});
            if(!validation.ok)throw Error(file+': invalid graph document');
            const migrated=LGraph.prepareCompatibility(data,{compatibilityProfile:profile});
            const changed=JSON.stringify(data)!==JSON.stringify(migrated);
            if(write&&changed&&fs.existsSync(file+'.nbc-backup'))throw Error(file+': backup already exists');
            return {file,original,migrated,changed,mode:fs.statSync(file).mode & 0o777};
        });
        for(const {file,original,migrated,changed,mode}of changes){
            console.log(`${write?'write':'dry-run'} ${file}: ${changed?'add explicit compatibility metadata':'unchanged'} (import default ${profile})`);
            if(!write||!changed)continue;
            const backup=file+'.nbc-backup';const temporary=path.join(path.dirname(file),'.'+path.basename(file)+'.nbc-'+process.pid);
            fs.writeFileSync(backup,original,{flag:'wx',mode});fs.chmodSync(backup,mode);
            try{fs.writeFileSync(temporary,JSON.stringify(migrated,null,2)+'\n',{flag:'wx',mode});fs.chmodSync(temporary,mode);fs.renameSync(temporary,file);}
            finally{if(fs.existsSync(temporary))fs.unlinkSync(temporary);}
        }
    }catch(error){console.error(error.message);process.exitCode=1;}
}
