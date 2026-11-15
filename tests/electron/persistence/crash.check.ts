import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
const reports=[];
for(const stage of ['before','after']){
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'dune-crash-'));let child;
 try{
  const file=path.join(directory,'entries.json');const old={schemaVersion:1,revision:0,entries:[]};await fs.writeFile(file,JSON.stringify(old));
  child=spawn(process.execPath,['--import','tsx','tests/electron/persistence/crash-worker.ts',directory,stage],{stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',chunk=>{stderr+=chunk;});
  await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error(`Crash fixture readiness timeout: ${stderr}`)),10000);child!.stdout.on('data',chunk=>{if(String(chunk).includes('READY')){clearTimeout(timer);resolve();}});child!.once('exit',code=>{clearTimeout(timer);reject(new Error(`Crash worker exited before kill: ${code} ${stderr}`));});});
  const exited=once(child,'exit');child.kill('SIGKILL');await exited;const raw=await fs.readFile(file,'utf8');const data=JSON.parse(raw);assert.equal(data.revision,stage==='before'?0:1);assert.equal(data.entries.length,stage==='before'?0:1);if(stage==='before')assert.deepEqual(data,old);
  reports.push({stage,status:'PASS',signal:'SIGKILL',revision:data.revision,completeJSON:true});
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');await fs.rm(directory,{recursive:true,force:true});}
}
await fs.mkdir('artifacts/persistence',{recursive:true});await fs.writeFile('artifacts/persistence/crash.json',JSON.stringify({status:'PASS',reports},null,2)+'\n');console.log('PASS actual process termination before and after rename preserves complete old/new JSON');
