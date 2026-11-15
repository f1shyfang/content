import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import { build } from 'vite';
import { runElectronSequence } from '../../../scripts/electron-harness';
import type { Desktop } from '../../../src/shared/types/desktop.generated';
import type { Evidence } from '../../../scripts/electron-harness';
const peerWindows=new WeakMap<Page,readonly Page[]>();
async function ready(page:Page){await page.getByRole('link',{name:'Scratchpad',exact:true}).click();await page.getByRole('heading',{name:'Scratchpad',exact:true}).waitFor();await page.waitForFunction(()=>!document.querySelector('[data-testid="scratchpad-status"]')?.textContent?.includes('Loading'),undefined,{polling:100});}
async function visible(page:Page,texts:string[]){
 try{await page.waitForFunction(expected=>JSON.stringify([...document.querySelectorAll('.scratchpad-text')].map(item=>item.textContent))===JSON.stringify(expected),texts,{polling:100});}
 catch(error){const windows=await Promise.all((peerWindows.get(page)??[page]).map(async current=>current.evaluate(()=>({url:location.href,entries:[...document.querySelectorAll('.scratchpad-text')].map(item=>item.textContent),body:document.body.textContent})).catch(()=>({url:current.url(),contextUnavailable:true}))));throw Object.assign(error instanceof Error?error:new Error(String(error)),{evidence:{expected:texts,windows}});}
}
export async function scenario(executablePath?:string):Promise<Evidence>{
 const evidence=await runElectronSequence('scratchpad-crud-restart',async sequence=>{
  const page=sequence.page;await ready(page);
  const userData=await sequence.application.evaluate(({app})=>app.getPath('userData'));
  const file=path.join(userData,'resources/scratchpad/entries.json');
  await page.getByLabel('New entry',{exact:true}).fill('First entry');await page.getByRole('button',{name:'Add entry',exact:true}).click();await visible(page,['First entry']);
  await page.getByLabel('New entry',{exact:true}).fill('Second entry');await page.getByRole('button',{name:'Add entry',exact:true}).click();await visible(page,['First entry','Second entry']);
  await page.getByRole('button',{name:'Edit entry 1',exact:true}).click();await page.getByLabel('Edit entry',{exact:true}).fill('Edited survivor');await page.getByRole('button',{name:'Save changes',exact:true}).click();await visible(page,['Edited survivor','Second entry']);
  await page.getByRole('button',{name:'Delete entry 2',exact:true}).click();await visible(page,['Edited survivor']);
  const committed=JSON.parse(await fs.readFile(file,'utf8'));assert.equal(committed.revision,4);assert.deepEqual(committed.entries.map((entry:{text:string})=>entry.text),['Edited survivor']);
  const malformed=await page.evaluate(async()=>{
   const api=Reflect.get(Reflect.get(window,'desktop'),'scratchpad');const current=await api.list();if(!current.ok)throw new Error('Missing initial state');
   const inputs=[{text:'x',expectedRevision:current.value.revision,extra:true},{text:3,expectedRevision:current.value.revision},{text:'x',expectedRevision:-1},{text:'x'.repeat(16385),expectedRevision:current.value.revision},{text:{a:{b:{c:{d:{e:{f:{g:{h:'deep'}}}}}}}},expectedRevision:current.value.revision}];
   const results=[];for(const input of inputs)results.push(await api.create(input));
   results.push(await api.update({id:'invalid',text:'bad',expectedRevision:current.value.revision}));
   return results;
  });
  for(const result of malformed){assert.equal(result.ok,false);assert(['INVALID_INPUT','LIMIT_EXCEEDED'].includes(result.error.code));assert.deepEqual(Object.keys(result.error).sort(),['code','message','requestId']);assert(!/\.json|Error:|\/home\/|survivor/.test(result.error.message));}
  assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')),committed,'invalid named bridge calls must not modify disk');
  const beforePid=sequence.application.process().pid;await sequence.restart();assert.notEqual(sequence.application.process().pid,beforePid);await ready(sequence.page);await visible(sequence.page,['Edited survivor']);
  const restored=await sequence.page.evaluate(()=>{const api:Desktop['scratchpad']=Reflect.get(Reflect.get(window,'desktop'),'scratchpad');return api.list();});assert(restored.ok);assert.equal(restored.value.revision,4);assert.deepEqual(restored.value.entries,committed.entries);
  return {assertions:['UI creates two entries, edits one and deletes the other through actual contextBridge','persisted complete version1 revision4 contains edited survivor','malformed named requests fail safely without disk changes','entire application exits cleanly; new PID restores exact committed survivor'],committed,malformed};
 },executablePath);
 return evidence;
}
export async function multiwindowScenario():Promise<Evidence>{
 const directory=path.resolve('artifacts',`scratchpad-fixture-${randomUUID()}`);await fs.mkdir(directory,{recursive:true});
 const entry=path.join(directory,'bootstrap.cjs');
 await build({configFile:false,logLevel:'error',build:{outDir:directory,emptyOutDir:false,lib:{entry:'tests/electron/features/scratchpad-fixtures/main/bootstrap.ts',formats:['cjs'],fileName:()=> 'bootstrap.cjs'},rollupOptions:{external:['electron','node:path','node:fs/promises','node:crypto'],output:{inlineDynamicImports:true}}}});
 try{return await runElectronSequence('scratchpad-multiwindow-timeout',async sequence=>{
  const first=sequence.page;await ready(first);if(sequence.application.windows().length<2)await sequence.application.waitForEvent('window',{timeout:10000});const pages=sequence.application.windows();assert.equal(pages.length,2);const second=pages.find(page=>page!==first)!;await ready(first);await ready(second);for(const page of pages)peerWindows.set(page,pages);
  await sequence.application.evaluate(({BrowserWindow})=>{for(const window of BrowserWindow.getAllWindows()){const contents=window.webContents;contents.on('did-start-navigation',(_event,url,inPlace,isMainFrame)=>console.info(JSON.stringify({probe:'navigation',windowId:contents.id,url,inPlace,isMainFrame})));contents.on('render-process-gone',(_event,details)=>console.info(JSON.stringify({probe:'renderer-exit',windowId:contents.id,reason:details.reason})));}});
  await first.evaluate(()=>{location.hash='#/scratchpad';});await second.evaluate(()=>{location.hash='#/scratchpad';});
  await first.reload();await second.reload();await ready(first);await ready(second);
  await sequence.application.evaluate(({ipcMain})=>{
   const table:Map<string,(event:Electron.IpcMainInvokeEvent,input:unknown)=>Promise<unknown>>=Reflect.get(ipcMain,'_invokeHandlers');
   const original=table.get('feature:scratchpad:v1:command:create');if(!original)throw new Error('Missing real scratchpad handler');let delayed=false;
   table.set('feature:scratchpad:v1:command:create',async(event,input)=>{const result=await original(event,input);if(!delayed){delayed=true;await new Promise(resolve=>setTimeout(resolve,11000));}return result;});
  });
  await first.getByLabel('New entry',{exact:true}).fill('Committed despite timeout');await first.getByRole('button',{name:'Add entry',exact:true}).click();
  await visible(second,['Committed despite timeout']);await first.waitForFunction(()=>!document.querySelector('button[type="submit"]')?.hasAttribute('disabled'),undefined,{timeout:15000});
  assert.equal(await first.getByLabel('New entry',{exact:true}).inputValue(),'Committed despite timeout','timeout retains draft');
  const afterTimeout=await first.evaluate(()=>{const api:Desktop['scratchpad']=Reflect.get(Reflect.get(window,'desktop'),'scratchpad');return api.list();});assert(afterTimeout.ok);assert.equal(afterTimeout.value.revision,1);assert.equal(afterTimeout.value.entries.length,1,'no automatic create retry');
  const concurrent=await Promise.all([first.evaluate(()=>{const api:Desktop['scratchpad']=Reflect.get(Reflect.get(window,'desktop'),'scratchpad');return api.create({text:'Race A',expectedRevision:1});}),second.evaluate(()=>{const api:Desktop['scratchpad']=Reflect.get(Reflect.get(window,'desktop'),'scratchpad');return api.create({text:'Race B',expectedRevision:1});})]);
  assert.equal(concurrent.filter(result=>result.ok).length,1);assert.equal(concurrent.filter(result=>!result.ok&&result.error.code==='CONFLICT').length,1);
  const winner=concurrent.find(result=>result.ok);assert(winner?.ok);await visible(first,['Committed despite timeout',winner.value.entry.text]);await visible(second,['Committed despite timeout',winner.value.entry.text]);
  await first.getByRole('button',{name:'Edit entry 1',exact:true}).click();await first.getByLabel('Edit entry',{exact:true}).fill('Retained local draft');
  const foreign=await second.evaluate(()=>{const api:Desktop['scratchpad']=Reflect.get(Reflect.get(window,'desktop'),'scratchpad');return api.list().then(result=>{if(!result.ok)throw new Error('Missing snapshot');return api.update({id:result.value.entries[0]!.id,text:'Foreign update',expectedRevision:result.value.revision});});});assert(foreign.ok);
  await visible(first,['Foreign update',winner.value.entry.text]);await first.getByRole('button',{name:'Save changes',exact:true}).click();
  await first.waitForFunction(()=>document.querySelector('[data-testid="scratchpad-status"]')?.textContent?.includes('draft is preserved'));assert.equal(await first.getByLabel('Edit entry',{exact:true}).inputValue(),'Retained local draft');
  await first.getByRole('button',{name:'Save changes',exact:true}).click();await visible(first,['Retained local draft',winner.value.entry.text]);await visible(second,['Retained local draft',winner.value.entry.text]);
  const runtime=await sequence.application.evaluate(({app})=>({userData:app.getPath('userData'),exe:process.execPath}));
  const other=spawn(runtime.exe,[entry],{env:{...process.env,DUNE_TEST_PROFILE:runtime.userData,XDG_CONFIG_HOME:path.join(sequence.profile,'config'),XDG_CACHE_HOME:path.join(sequence.profile,'cache')}});let output='';other.stdout.on('data',data=>output+=data);other.stderr.on('data',data=>output+=data);
  const timer=setTimeout(()=>other.kill('SIGTERM'),5000);const exit=await new Promise<number|null>((resolve,reject)=>{other.once('error',reject);other.once('exit',resolve);});clearTimeout(timer);assert.equal(exit,0);assert(!output.includes('SCRATCHPAD_OWNER_INITIALIZED'),'second process must exit before owner composition');
  await first.reload();await ready(first);await visible(first,['Retained local draft',winner.value.entry.text]);
  await first.evaluate(()=>{const api:Desktop['scratchpad']=Reflect.get(Reflect.get(window,'desktop'),'scratchpad');const counts={removed:0,active:0};const stop=api.onChanged(()=>counts.removed++);const dispose=api.onChanged(()=>counts.active++);stop();stop();Reflect.set(window,'scratchpadProbe',{counts,dispose});});
  await sequence.application.evaluate(({ipcMain})=>{const handlers:Map<string,(event:Electron.IpcMainInvokeEvent,input:unknown)=>Promise<unknown>>=Reflect.get(ipcMain,'_invokeHandlers');const original=handlers.get('feature:scratchpad:v1:command:create')!;handlers.set('feature:scratchpad:v1:command:create',async(event,input)=>{const result=await original(event,input);await new Promise(resolve=>setTimeout(resolve,3000));return result;});});
  let replySettled=false;const sending=second.evaluate(()=>{const api:Desktop['scratchpad']=Reflect.get(Reflect.get(window,'desktop'),'scratchpad');return api.create({text:'Committed after sender closes',expectedRevision:4});}).catch(()=>null).finally(()=>{replySettled=true;});
  await visible(first,['Retained local draft',winner.value.entry.text,'Committed after sender closes']);assert.equal(replySettled,false,'mutation reply must still be pending when sender closes');await second.close();const senderOutcome=await sending;assert.equal(senderOutcome,null,'destroyed sender must lose its pending reply');
  const listenerCounts=await first.evaluate(()=>{const probe=Reflect.get(window,'scratchpadProbe');probe.dispose();Reflect.deleteProperty(window,'scratchpadProbe');return probe.counts;});assert.deepEqual(listenerCounts,{removed:0,active:1});
  const snapshot=await first.evaluate(()=>{const api:Desktop['scratchpad']=Reflect.get(Reflect.get(window,'desktop'),'scratchpad');return api.list();});assert(snapshot.ok);assert.equal(snapshot.value.revision,5);assert.equal(snapshot.value.entries.length,3);
  const persisted=JSON.parse(await fs.readFile(path.join(runtime.userData,'resources/scratchpad/entries.json'),'utf8'));assert.deepEqual(persisted,{schemaVersion:1,...snapshot.value});assert.equal(persisted.entries.filter((entry:{text:string})=>entry.text==='Committed after sender closes').length,1);
  return {assertions:['both registered documents survive legitimate feature-hash reload before mutations','production Preload timeout after commit reconciles one create without retry; draft retained','two registered sandboxed windows converge on committed revision','same-revision concurrent writes yield one success and one CONFLICT','editing draft retains its base revision despite hints; UI conflict preserves draft and requires explicit resubmission','second real Main process exits0 without initializing owner','reload reconciles current snapshot without duplicate writes','idempotent event unsubscribe removes only its callback; remaining callback fires once','destroyed sending window cannot undo an accepted committed write'],concurrent,snapshot,persisted,listenerCounts,secondProcess:{exit,output}};
 },undefined,{entry});}finally{await fs.rm(directory,{recursive:true,force:true});}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const index=process.argv.indexOf('--executable');const executablePath=index>=0?process.argv[index+1]:undefined;
 const results=[await scenario(executablePath)];if(!executablePath)results.push(await multiwindowScenario());
 console.log(JSON.stringify(results,null,2));process.exitCode=results.some(result=>result.status==='FAIL')?1:results.some(result=>result.status==='UNAVAILABLE')?2:0;
}
