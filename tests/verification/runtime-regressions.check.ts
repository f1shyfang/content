import assert from 'node:assert/strict';
import { mkdtemp,writeFile,readFile,cp,symlink,rm,mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createFeature } from '../../scripts/create-feature';
const output=path.resolve('artifacts',`verification-regressions-${randomUUID()}`);await mkdir(output,{recursive:true});
const fixture=await mkdtemp(path.join(os.tmpdir(),'dune-verification-regressions-'));
const records:unknown[]=[];
try {
 for(const [name,source] of [
  ['startup-throw',"throw new Error('audit intentional startup crash');"],
  ['missing-report',"import {app} from 'electron';app.whenReady().then(()=>app.quit());"],
  ['abnormal-exit',"import {app} from 'electron';app.whenReady().then(()=>app.exit(9));"],
  ['deadline',"import {app} from 'electron';app.whenReady().then(()=>setInterval(()=>{},1000));"]
 ]){
  const entry=path.join(fixture,`${name}.ts`);await writeFile(entry,source!);
  const result=spawnSync(process.execPath,['--import','tsx','tests/electron/security/run.ts',`--main=${entry}`,`--deadline-ms=${name==='deadline'?1000:3000}`],{encoding:'utf8',timeout:15000});
  const evidence=JSON.parse(await readFile('docs/evidence/security-runtime.json','utf8'));
  await writeFile(path.join(output,`${name}.json`),JSON.stringify({exitCode:result.status,stdout:result.stdout,stderr:result.stderr,evidence},null,2));
  assert.equal(result.status,1,`${name}: ${result.stdout}\n${result.stderr}`);assert.equal(evidence.result.status,'FAIL');
  if(name==='startup-throw')assert.match(evidence.stderr,/audit intentional startup crash/);
  records.push({name,status:'PASS',observed:'FAIL',exitCode:result.status});
 }
 const absent=spawnSync(process.execPath,['--import','tsx','tests/electron/security/run.ts'],{env:{...process.env,DISPLAY:'',WAYLAND_DISPLAY:''},encoding:'utf8',timeout:15000});
 assert.equal(absent.status,2,absent.stdout+absent.stderr);assert.equal(JSON.parse(absent.stdout).status,'UNAVAILABLE');
 records.push({name:'missing display',status:'PASS',observed:'UNAVAILABLE',exitCode:absent.status});
 const root=path.join(fixture,'feature-copy');await mkdir(root);
 for(const directory of ['src','scripts','tests','architecture','references'])await cp(directory,path.join(root,directory),{recursive:true,filter:source=>!source.includes('/.run-')});
 for(const file of ['package.json','package-lock.json','tsconfig.base.json','tsconfig.shared.json'])await cp(file,path.join(root,file));
 await symlink(path.resolve('node_modules'),path.join(root,'node_modules'),'dir');
 await createFeature('audit-required-scenario',{root});
 const scenario=path.join(root,'tests/electron/features/audit-required-scenario.electron.spec.ts');
 await writeFile(scenario,"import {writeFileSync} from 'node:fs';writeFileSync('required-scenario-executed','yes');throw new Error('AUD06 required scenario fails');\n");
 const result=spawnSync(process.execPath,['--import','tsx','scripts/e2e.ts'],{cwd:root,env:{...process.env,DISPLAY:'',WAYLAND_DISPLAY:''},encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});
 await writeFile(path.join(output,'required-scenario.json'),JSON.stringify({exitCode:result.status,stdout:result.stdout,stderr:result.stderr},null,2));
 assert.equal(await readFile(path.join(root,'required-scenario-executed'),'utf8'),'yes');
 assert.equal(result.status,1,result.stdout+result.stderr);assert.match(result.stdout,/FAIL feature audit-required-scenario/);
 await rm(scenario);
 const missing=spawnSync(process.execPath,['--import','tsx','scripts/e2e.ts'],{cwd:root,encoding:'utf8',timeout:15000});
 assert.equal(missing.status,1,missing.stdout+missing.stderr);assert.match(missing.stdout,/required scenario discovery\/coverage/);
 records.push({name:'new failing feature automatically executes and blocks normal E2E',status:'PASS',exitCode:result.status});
 records.push({name:'omitted required scenario blocks discovery',status:'PASS',exitCode:missing.status});
 await writeFile(path.join(output,'report.json'),JSON.stringify({status:'PASS',records},null,2)+'\n');console.log(`PASS verification regression evidence ${output}`);
} finally {await rm(fixture,{recursive:true,force:true});}
