import { describe,it,expect } from 'vitest';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createStore } from '../../../src/electron-main/features/scratchpad/store';
import { createFixedHandle } from '../../../src/electron-main/persistence/executor';
import type { AtomicIO } from '../../../src/electron-main/persistence/executor';
import { ResourceWriteError } from '../../../src/electron-main/persistence/public';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { FixedResourceIO } from '../../../src/electron-main/persistence/types';
function owned(io:FixedResourceIO):ResourceHandle<'scratchpad.entries'>{return {...io,[resourceHandleBrand]:{resource:'scratchpad.entries',invariant:value=>value}};}
import type { Result } from '../../../src/shared/types/ipc';
const allowed={isAuthorized:()=>true};
function code<T>(result:Result<T>){return result.ok?'OK':result.error.code;}
async function fixture(run:(directory:string,file:string)=>Promise<void>){const directory=await fs.mkdtemp(path.join(os.tmpdir(),'dune-store-'));try{await run(directory,path.join(directory,'entries.json'));}finally{await fs.rm(directory,{recursive:true,force:true});}}
const initial=(revision=0,entries:{id:string;text:string}[]=[])=>JSON.stringify({schemaVersion:1,revision,entries});
describe('scratchpad single owner and actual persistence',()=>{
 it('creates, updates, removes, preserves insertion order/whitespace, restores committed revision',()=>fixture(async(directory,file)=>{
  const events:unknown[]=[];const store=await createStore(owned(createFixedHandle(directory,'entries.json')),(event,value)=>events.push({event,value}));
  const first=await store.create({text:'  first\n',expectedRevision:0},allowed);const second=await store.create({text:'second',expectedRevision:1},allowed);expect(first.ok&&second.ok).toBe(true);if(!first.ok||!second.ok)throw new Error('create failed');
  expect(code(await store.update({id:first.value.entry.id,text:'edited',expectedRevision:2},allowed))).toBe('OK');expect(code(await store.remove({id:second.value.entry.id,expectedRevision:3},allowed))).toBe('OK');
  expect(await store.list(null,allowed)).toEqual({ok:true,value:{revision:4,entries:[{id:first.value.entry.id,text:'edited'}]}});expect(events).toHaveLength(4);
  const bytes=await fs.readFile(file,'utf8');expect(JSON.parse(bytes)).toEqual({schemaVersion:1,revision:4,entries:[{id:first.value.entry.id,text:'edited'}]});await store.dispose();
  const restored=await createStore(owned(createFixedHandle(directory,'entries.json')),()=>{});expect(await restored.list(null,allowed)).toEqual({ok:true,value:{revision:4,entries:[{id:first.value.entry.id,text:'edited'}]}});
 }));
 it('serializes competing revisions, leaves conflicts/not-found unchanged and drains writes on disposal',()=>fixture(async(directory,file)=>{
  const store=await createStore(owned(createFixedHandle(directory,'entries.json')),()=>{});const results=await Promise.all([store.create({text:'one',expectedRevision:0},allowed),store.create({text:'two',expectedRevision:0},allowed)]);expect(results.map(code)).toEqual(['OK','CONFLICT']);
  const before=await fs.readFile(file,'utf8');expect(code(await store.remove({id:randomUUID(),expectedRevision:1},allowed))).toBe('NOT_FOUND');expect(code(await store.remove({id:randomUUID(),expectedRevision:0},allowed))).toBe('CONFLICT');expect(await fs.readFile(file,'utf8')).toBe(before);
  const accepted=store.create({text:'drained',expectedRevision:1},allowed);const disposing=store.dispose();expect(code(await accepted)).toBe('OK');await disposing;expect(JSON.parse(await fs.readFile(file,'utf8')).revision).toBe(2);expect(code(await store.list(null,allowed))).toBe('STORE_UNAVAILABLE');
 }));
 it('bounds queued admission, serializes list behind writes, and rechecks revoked queued authority',async()=>{
  let unblock:()=>void=()=>{};let started:()=>void=()=>{};const entered=new Promise<void>(resolve=>{started=resolve;});const gate=new Promise<void>(resolve=>{unblock=resolve;});let raw:string|null=null;let writes=0;const handle=owned({read:async()=>raw,replace:async text=>{writes++;started();await gate;raw=text;}});
  const store=await createStore(handle,()=>{});let firstAuthorized=true;const write=store.create({text:'committed',expectedRevision:0},{isAuthorized:()=>firstAuthorized});await entered;firstAuthorized=false;let authorized=true;const revoked=store.create({text:'forbidden',expectedRevision:1},{isAuthorized:()=>authorized});const read=store.list(null,allowed);const overflow=[];for(let i=0;i<254;i++)overflow.push(store.list(null,allowed));authorized=false;unblock();expect(code(await write)).toBe('OK');expect(code(await revoked)).toBe('FORBIDDEN');expect(await read).toMatchObject({ok:true,value:{revision:1}});expect((await Promise.all(overflow)).map(code)).toContain('BUSY');expect(writes).toBe(1);
  await expect(createStore(handle,()=>{})).rejects.toThrow('Duplicate');await store.dispose();
 });
 it('preserves corrupt, truncated, future, duplicate IDs, invalid UTF8 and oversized files read-only',()=>fixture(async(directory,file)=>{
  const duplicate=randomUUID();const examples:(string|Buffer)[]=['{',JSON.stringify({schemaVersion:2,revision:0,entries:[]}),initial(0,[{id:duplicate,text:'a'},{id:duplicate,text:'b'}]),Buffer.from([0x7b,0xff,0x7d]),' '.repeat(4*1024*1024+1)];
  for(const source of examples){await fs.writeFile(file,source);const before=await fs.readFile(file);const store=await createStore(owned(createFixedHandle(directory,'entries.json')),()=>{});expect(code(await store.list(null,allowed))).toBe('STORE_UNAVAILABLE');expect(code(await store.create({text:'never reset',expectedRevision:0},allowed))).toBe('STORE_UNAVAILABLE');expect(await fs.readFile(file)).toEqual(before);await store.dispose();}
 }));
 it('enforces entry/text/store/revision quotas and preserves old bytes',()=>fixture(async(directory,file)=>{
  for(const [revision,entries,text]of [[Number.MAX_SAFE_INTEGER,[],'x'],[0,Array.from({length:1000},()=>({id:randomUUID(),text:'x'})),'x'],[0,Array.from({length:255},()=>({id:randomUUID(),text:'x'.repeat(16384)})),'x'.repeat(16384)]] as const){await fs.writeFile(file,initial(revision,[...entries]));const before=await fs.readFile(file);const store=await createStore(owned(createFixedHandle(directory,'entries.json')),()=>{});expect(code(await store.create({text,expectedRevision:revision},allowed))).toBe('LIMIT_EXCEEDED');expect(await fs.readFile(file)).toEqual(before);await store.dispose();}
  await fs.unlink(file);const store=await createStore(owned(createFixedHandle(directory,'entries.json')),()=>{});expect(code(await store.create({text:'界'.repeat(6000),expectedRevision:0},allowed))).toBe('LIMIT_EXCEEDED');expect(code(await store.create({text:'',expectedRevision:0},allowed))).toBe('LIMIT_EXCEEDED');await store.dispose();
 }));
 it('pre-rename failures preserve old state; post-rename confirmation failure faults until restart',()=>fixture(async(directory,file)=>{
  await fs.writeFile(file,initial());const before=await fs.readFile(file);const pre:AtomicIO={...fs,rename:async()=>{throw new Error('private path must never escape');}};const store=await createStore(owned(createFixedHandle(directory,'entries.json',pre)),()=>{});
  const result=await store.create({text:'pre',expectedRevision:0},allowed);expect(code(result)).toBe('STORE_UNAVAILABLE');expect(JSON.stringify(result)).not.toContain('private path');expect(await fs.readFile(file)).toEqual(before);expect(await store.list(null,allowed)).toEqual({ok:true,value:{revision:0,entries:[]}});await store.dispose();
  const post:AtomicIO={...fs,open:async(...args)=>{const handle=await fs.open(...args);return args[0]===directory?new Proxy(handle,{get(target,key){if(key==='sync')return async()=>{throw new Error('directory flush failed');};const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}}):handle;}};
  const uncertain=await createStore(owned(createFixedHandle(directory,'entries.json',post)),()=>{});expect(code(await uncertain.create({text:'committed but uncertain',expectedRevision:0},allowed))).toBe('STORE_UNAVAILABLE');expect(code(await uncertain.list(null,allowed))).toBe('STORE_UNAVAILABLE');expect(JSON.parse(await fs.readFile(file,'utf8')).revision).toBe(1);await uncertain.dispose();const restarted=await createStore(owned(createFixedHandle(directory,'entries.json')),()=>{});expect(await restarted.list(null,allowed)).toMatchObject({ok:true,value:{revision:1,entries:[{text:'committed but uncertain'}]}});await restarted.dispose();
  expect((await fs.readdir(directory)).filter(name=>name.endsWith('.tmp'))).toEqual([]);
 }));
 it('removes only its orphan temporary files',()=>fixture(async(directory,file)=>{
  await fs.writeFile(file,initial());const orphan=`.entries.json.dune-${randomUUID()}.tmp`;await fs.writeFile(path.join(directory,orphan),'never promote');await fs.writeFile(path.join(directory,'unrelated.tmp'),'preserve');const handle=owned(createFixedHandle(directory,'entries.json'));expect(await handle.read()).toBe(initial());expect(await fs.readdir(directory)).not.toContain(orphan);expect(await fs.readFile(path.join(directory,'unrelated.tmp'),'utf8')).toBe('preserve');
  expect(new ResourceWriteError(true).committed).toBe(true);
 }));
});
