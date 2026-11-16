import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { audit } from './arch-boundaries';
const directory=await fs.mkdtemp(path.join(process.cwd(),'architecture/tests/.run-'));
const names=['electron-main','electron-preload','electron-renderer','shared'];
const records:{name:string;status:'PASS'|'FAIL';diagnostic:string}[]=[];
try{
 for(const file of ['tsconfig.base.json','tsconfig.main.json','tsconfig.preload.json','tsconfig.renderer.json','tsconfig.shared.json','vite.main.config.ts','vite.preload.config.ts','vite.renderer.config.ts','index.html','forge.config.cjs','package.json'])await fs.copyFile(file,path.join(directory,file));
 await fs.mkdir(path.join(directory,'scripts'),{recursive:true});for(const file of ['boundary-build-plugin.ts','bundle-audit-plugin.ts'])await fs.copyFile(path.join('scripts',file),path.join(directory,'scripts',file));
 const neutralConfig=JSON.parse(await fs.readFile(path.join(directory,'tsconfig.shared.json'),'utf8'));delete neutralConfig.compilerOptions.jsx;await fs.writeFile(path.join(directory,'tsconfig.shared.json'),JSON.stringify(neutralConfig));
 await fs.mkdir(path.join(directory,'web'),{recursive:true});await fs.cp('web/recovery',path.join(directory,'web/recovery'),{recursive:true});
 await fs.mkdir(path.join(directory,'architecture'));
 await fs.copyFile('architecture/policy.json',path.join(directory,'architecture/policy.json'));await fs.writeFile(path.join(directory,'architecture/exceptions.json'),'[]');
 for(const root of names){await fs.mkdir(path.join(directory,'src',root),{recursive:true});await fs.writeFile(path.join(directory,'src',root,'probe.ts'),"export type Probe={ready:true};export const value=1;\n");}
 for(const entry of ['src/electron-renderer/App.tsx','src/electron-main/startup/bootstrap.ts','src/electron-preload/bridge.ts']){await fs.mkdir(path.dirname(path.join(directory,entry)),{recursive:true});await fs.writeFile(path.join(directory,entry),'export const ready=true;\n');}
 const baseline=await audit(directory);assert.equal(baseline.status,'PASS',JSON.stringify(baseline.diagnostics));records.push({name:'approved isolated process roots',status:'PASS',diagnostic:'none'});
 async function check(name:string,file:string,text:string,diagnostic:string):Promise<void>{
  const full=path.join(directory,file);await fs.mkdir(path.dirname(full),{recursive:true});let previous:string|undefined;try{previous=await fs.readFile(full,'utf8');}catch{}
  await fs.writeFile(full,text);
  try{const result=await audit(directory);assert(result.diagnostics.some(item=>item.id===diagnostic),`${name}: expected ${diagnostic}, received ${JSON.stringify(result.diagnostics)}`);records.push({name,status:'PASS',diagnostic});}
  finally{if(previous===undefined)await fs.rm(full);else await fs.writeFile(full,previous);}
 }
 const forms=[
  ['value import',(target:string)=>`import {value} from '${target}';export const x=value;`],
  ['type import',(target:string)=>`import type {Probe} from '${target}';export type X=Probe;`],
  ['inline type import',(target:string)=>`import {type Probe} from '${target}';export type X=Probe;`],
  ['type reexport',(target:string)=>`export type {Probe} from '${target}';`],
  ['star reexport',(target:string)=>`export * from '${target}';`],
  ['import type expression',(target:string)=>`export type X=import('${target}').Probe;`],
  ['typeof import',(target:string)=>`export type X=typeof import('${target}');`],
  ['import equals',(target:string)=>`import x = require('${target}');export type X=x.Probe;`],
  ['ambient module',(target:string)=>`declare module 'ambient-probe' {import type {Probe} from '${target}';export type X=Probe;}`],
  ['JSDoc import',(target:string)=>`/** @type {import('${target}').Probe} */\nexport const x=null;`],
  ['triple slash',(target:string)=>`/// <reference path="${target}.ts"/>\nexport {};`]
 ] as const;
 for(const from of (process.argv.includes('--integration-only')?[]:names))for(const to of names){if(from===to||to==='shared')continue;for(const [kind,render] of forms)await check(`${from} -> ${to}: ${kind}`,`src/${from}/attack.ts`,render(`../${to}/probe`),from==='shared'?'ARCH-SHARED-001':'ARCH-PROC-001');}
 await check('generated declaration has no exemption','src/electron-renderer/generated/attack.d.ts',"export type {Probe} from '../../electron-main/probe';",'ARCH-PROC-001');
 await check('unknown production directory','src/unclassified/attack.ts','export const x=1;','ARCH-CLASS-001');
 await check('tooling laundering','src/electron-renderer/attack.ts',"export type X=import('../../scripts/probe').Probe;",'ARCH-UNRESOLVED-001');
 await fs.mkdir(path.join(directory,'scripts'),{recursive:true});await fs.writeFile(path.join(directory,'scripts/probe.ts'),"export type {Probe} from '../src/electron-main/probe';");
 await check('tooling resolved laundering','src/electron-renderer/attack.ts',"export type X=import('../../scripts/probe').Probe;",'ARCH-DEP-001');
 for(const global of ['window','document','process','Buffer','URL','navigator'])await check(`shared global ${global}`,'src/shared/attack.ts',`export const x=${global};`,'ARCH-SHARED-001');
 for(const external of ['node:fs','fs','electron','react','react-dom'])await check(`shared external ${external}`,'src/shared/attack.ts',`import * as x from '${external}';export {x};`,'ARCH-SHARED-001');
 for(const storage of ["window.localStorage","window['indexedDB']","const {localStorage:cache}=window;void cache;"]){const text=storage.startsWith('const')?storage:`void ${storage};`;await check(`browser persistence ${storage}`,'src/electron-renderer/attack.ts',text,'ARCH-STORAGE-001');}
 await check('computed Desktop access','src/electron-renderer/attack.ts',"void window['desktop'];",'ARCH-DESKTOP-001');
 await check('raw Node write','src/electron-main/attack.ts',"import {writeFile} from 'node:fs/promises';void writeFile;",'ARCH-OWNER-001');
 await check('nonliteral dynamic loader','src/electron-renderer/attack.ts',"const name='x';void import(name);",'ARCH-API-001');
 await check('inline suppression','src/electron-renderer/attack.ts','// @ts-ignore\nexport const x=1;','ARCH-SUPPRESS-001');
 const renderer=JSON.parse(await fs.readFile(path.join(directory,'tsconfig.renderer.json'),'utf8'));renderer.compilerOptions.paths={'@main/*':['./src/electron-main/*']};
 await check('config alias weakening','tsconfig.renderer.json',JSON.stringify(renderer),'ARCH-CONFIG-001');
 const shared=JSON.parse(await fs.readFile(path.join(directory,'tsconfig.shared.json'),'utf8'));shared.compilerOptions.lib.push('DOM');
 await check('DOM ambient config weakening','tsconfig.shared.json',JSON.stringify(shared),'ARCH-CONFIG-001');
 const badException={rule:'ARCH-PROC-001',source:'src/*',target:'*',rationale:'test',risk:'test',verificationTest:'test',issue:'test',reviewer:'self',expiry:'2099-01-01'};
 await check('nonexemptible wildcard exception','architecture/exceptions.json',JSON.stringify([badException]),'ARCH-EXCEPTION-001');
 await check('expired exception','architecture/exceptions.json',JSON.stringify([{...badException,rule:'ARCH-API-001',source:'src/electron-main/probe.ts',target:'fs',expiry:'2000-01-01'}]),'ARCH-EXCEPTION-001');
 await check('unused self-reported exception','architecture/exceptions.json',JSON.stringify([{...badException,rule:'ARCH-API-001',source:'src/electron-main/probe.ts',target:'fs'}]),'ARCH-EXCEPTION-001');
 await fs.symlink(path.join(directory,'src/electron-main/probe.ts'),path.join(directory,'src/electron-renderer/link.ts'));
 const linked=await audit(directory);assert(linked.diagnostics.some(item=>item.id==='ARCH-SYMLINK-001'));records.push({name:'source symlink',status:'PASS',diagnostic:'ARCH-SYMLINK-001'});await fs.rm(path.join(directory,'src/electron-renderer/link.ts'));
 await fs.mkdir(path.join(directory,'src/electron-main/features/sample'),{recursive:true});
 await fs.writeFile(path.join(directory,'src/electron-main/features/sample/store.ts'),'export function createStore(){return {ready:true};}');
 const ownership='src/electron-main/features/sample/ownership.json';
 const owner={resource:'sample.entries',ownerFile:'store.ts',formatVersion:1};
 await fs.writeFile(path.join(directory,ownership),JSON.stringify([owner]));
 await check('duplicate resource owner',ownership,JSON.stringify([owner,owner]),'ARCH-OWNER-001');
 await check('owner outside feature namespace',ownership,JSON.stringify([{...owner,resource:'other.entries'}]),'ARCH-OWNER-001');
 await check('owner path escape',ownership,JSON.stringify([{...owner,ownerFile:'../other/store.ts'}]),'ARCH-OWNER-001');
 await check('unauthorized owner import','src/electron-main/features/sample/rogue.ts',"import {createStore} from './store';export const extra=createStore();",'ARCH-OWNER-001');
 await check('duplicate owner instantiation','src/electron-main/features/sample/index.ts',"import {createStore} from './store';export function createFeature(){return [createStore(),createStore()];}",'ARCH-OWNER-001');
 await fs.writeFile(path.join(directory,'src/electron-main/features/sample/index.ts'),"export function createFeature(){return {dispose(){}};}");
 await check('own feature cannot instantiate entrypoint','src/electron-main/features/sample/handlers.ts',"import {createFeature} from './index';export const duplicate=createFeature();",'ARCH-OWNER-001');
 await check('unrelated index cannot instantiate owner','src/electron-main/startup/index.ts',"import {createStore} from '../features/sample/store';export const duplicate=createStore();",'ARCH-OWNER-001');
 await fs.rm(path.join(directory,'src/electron-main/features'),{recursive:true});
 const secure="import { BrowserWindow } from 'electron';export const open=()=>new BrowserWindow({webPreferences:{session:undefined,preload:'preload.cjs',nodeIntegration:false,nodeIntegrationInWorker:false,nodeIntegrationInSubFrames:false,contextIsolation:true,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false}});";
 for(const flag of ['nodeIntegration','nodeIntegrationInWorker','nodeIntegrationInSubFrames','contextIsolation','sandbox','webSecurity','allowRunningInsecureContent','webviewTag'])await check(`secure preference ${flag}`,'src/electron-main/startup/window.ts',secure.replace(new RegExp(`${flag}:(?:true|false),?`),''),'ARCH-SECURITY-001');
 await check('spread cannot override security','src/electron-main/startup/window.ts',secure.replace('webPreferences:{','webPreferences:{...{},'),'ARCH-SECURITY-001');
 await check('alternate window constructor alias','src/electron-main/startup/alternative.ts',secure.replace('export const open','const Alias=BrowserWindow;export const open').replace('new BrowserWindow','new Alias'),'ARCH-API-001');

 // Multi-hop and external declaration closures must retain erased process edges.
 await fs.mkdir(path.join(directory,'src/shared/laundering'),{recursive:true});
 await fs.writeFile(path.join(directory,'src/shared/laundering/leaf.ts'),"export type {Probe} from '../../electron-main/probe';");
 await fs.writeFile(path.join(directory,'src/shared/laundering/barrel.ts'),"export type {Probe} from './leaf';");
 await check('multi-hop shared barrel laundering','src/electron-renderer/attack.ts',"export type {Probe} from '../shared/laundering/barrel';",'ARCH-SHARED-001');
 await fs.rm(path.join(directory,'src/shared/laundering'),{recursive:true});
 const external=path.join(directory,'node_modules/zod');await fs.mkdir(external,{recursive:true});
 await fs.writeFile(path.join(external,'package.json'),JSON.stringify({name:'zod',version:'0.0.0',types:'index.d.ts'}));
 await fs.writeFile(path.join(external,'index.d.ts'),'export type Probe={ready:true};');
 await fs.writeFile(path.join(directory,'src/shared/external.ts'),"export type {Probe} from 'zod';");
 const allowedExternal=await audit(directory);assert.equal(allowedExternal.status,'PASS',JSON.stringify(allowedExternal.diagnostics));records.push({name:'neutral approved external declarations positive',status:'PASS',diagnostic:'none'});
 await check('neutral-looking external reexports process declaration','node_modules/zod/index.d.ts',"export type {Probe} from '../../src/electron-main/probe';",'ARCH-SHARED-001');
 await fs.writeFile(path.join(external,'index.d.ts'),"export type {Probe} from './linked';");await fs.symlink(path.join(directory,'src/electron-main/probe.ts'),path.join(external,'linked.d.ts'));
 const externalRealpath=await audit(directory);assert(externalRealpath.diagnostics.some(item=>item.id==='ARCH-SHARED-001'));records.push({name:'external declaration symlink realpath cannot launder process types',status:'PASS',diagnostic:'ARCH-SHARED-001'});
 await fs.rm(path.join(directory,'src/shared/external.ts'));await fs.rm(path.join(directory,'node_modules'),{recursive:true});
 // Reject capabilities when referenced or destructured, before aliases can hide later invocation.
 await fs.mkdir(path.join(directory,'src/electron-main/security'),{recursive:true});
 const writerForms=[
  ['namespace writer alias',"import * as fs from 'node:fs/promises';const writer=fs.writeFile;void writer;"],
  ['destructured writer alias',"import * as fs from 'node:fs/promises';const {writeFile:writer}=fs;void writer;"],
  ['constant computed writer',"import * as fs from 'node:fs/promises';const key='writeFile';const writer=fs[key];void writer;"],
  ['writer wrapper',"import * as fs from 'node:fs/promises';export const save=()=>fs.writeFile('/fixture-only','data');"],
  ['sync namespace writer alias',"import * as fs from 'node:fs';const writer=fs.writeFileSync;void writer;"]
 ] as const;
 for(const [name,text]of writerForms)await check(name,'src/electron-main/security/writer.ts',text,'ARCH-OWNER-001');
 await fs.mkdir(path.join(directory,'src/electron-main/persistence'),{recursive:true});
 await fs.writeFile(path.join(directory,'src/electron-main/persistence/types.ts'),"declare const resourceIdentity:unique symbol;export interface ResourceHandle<R extends string=string>{readonly [resourceIdentity]:{resource:R;accept:(resource:R)=>R};read():Promise<string|null>;replace(contents:string):Promise<void>}");
 await fs.writeFile(path.join(directory,'src/electron-main/persistence/public.ts'),"export type {ResourceHandle} from './types';");
 await fs.mkdir(path.join(directory,'src/electron-main/features/sample'),{recursive:true});
 for(const [name,text]of [['handle method alias',"const reader=handle.read;void reader;"],['destructured handle method',"const {read:reader}=handle;void reader;"],['computed handle method',"const key='replace';const writer=handle[key];void writer;"]] as const)await check(name,'src/electron-main/features/sample/index.ts',"import type {ResourceHandle} from '../../persistence/public';export function createFeature(handle:ResourceHandle){"+text+"return {dispose(){}};}",'ARCH-OWNER-001');
 await fs.writeFile(path.join(directory,'src/electron-main/persistence/executor.ts'),"import * as fs from 'node:fs/promises';export const writer=fs.writeFile;");
 await fs.writeFile(path.join(directory,'src/electron-main/features/sample/store.ts'),"import type {ResourceHandle} from '../../persistence/public';export function createStore(handle:ResourceHandle<'sample.entries'>){const reader=handle.read;return reader();}");
 await fs.writeFile(path.join(directory,'src/electron-main/features/sample/ownership.json'),JSON.stringify([{resource:'sample.entries',ownerFile:'store.ts',formatVersion:1}]));
 const allowedCapabilities=await audit(directory);assert.equal(allowedCapabilities.status,'PASS',JSON.stringify(allowedCapabilities.diagnostics));records.push({name:'equivalent executor writer and declared-owner handle references allowed',status:'PASS',diagnostic:'none'});
 await fs.rm(path.join(directory,'src/electron-main/features'),{recursive:true});await fs.rm(path.join(directory,'src/electron-main/persistence'),{recursive:true});
 for(const [name,text]of [
  ['shared top-level throw',"throw new Error('initialization side effect');export {};"],
  ['shared arbitrary expression',"(()=>{throw new Error('effect');})();export {};"],
  ['shared helper executes at initialization',"function run(){throw new Error('effect');}export const effect=run();"],
  ['shared unsafe constructor',"class Effect{constructor(){throw new Error('effect');}}export const value=new Effect();"],
  ['shared getter initialization',"const source={get value(){throw new Error('effect');}};export const value=source.value;"]
 ] as const)await check(name,'src/shared/initialization.ts',text,'ARCH-SHARED-001');
 await fs.writeFile(path.join(directory,'src/shared/pure-helper.ts'),"export function schemaHelper<T>(schema:T){return schema;}export const declarative=schemaHelper({ready:true} as const);");
 const allowedHelper=await audit(directory);assert.equal(allowedHelper.status,'PASS',JSON.stringify(allowedHelper.diagnostics));records.push({name:'statically pure shared helper initialization allowed',status:'PASS',diagnostic:'none'});await fs.rm(path.join(directory,'src/shared/pure-helper.ts'));
 // Strict rejection must survive Zod aliases and computed/destructured method references.
 const strict='import {z} from \'zod\';export const schema=z.strictObject({text:z.string()});';
 await fs.writeFile(path.join(directory,'src/shared/strict.ts'),strict);
 const strictPositive=await audit(directory);assert.equal(strictPositive.status,'PASS',JSON.stringify(strictPositive.diagnostics));records.push({name:'strict Zod wire object positive',status:'PASS',diagnostic:'none'});await fs.rm(path.join(directory,'src/shared/strict.ts'));
 for(const [name,text]of [
  ['loose Zod object',"import {z} from 'zod';export const schema=z.object({text:z.string()});"],
  ['Zod object named alias',"import {object as loose,string} from 'zod';export const schema=loose({text:string()});"],
  ['Zod object namespace alias',"import * as Z from 'zod';const loose=Z.object;export const schema=loose({});"],
  ['Zod object destructured alias',"import {z} from 'zod';const {object:loose}=z;export const schema=loose({});"],
  ['Zod object computed alias',"import {z} from 'zod';const key='object';const loose=z[key];export const schema=loose({});"],
  ['Zod passthrough',"import {z} from 'zod';export const schema=z.strictObject({}).passthrough();"],
  ['Zod passthrough computed',"import {z} from 'zod';const schema=z.strictObject({});const key='passthrough';const loose=schema[key];void loose;"],
  ['Zod strip',"import {z} from 'zod';export const schema=z.strictObject({}).strip();"],
  ['Zod catch default',"import {z} from 'zod';export const schema=z.string().catch('fallback');"],
  ['Zod catch alias',"import {z} from 'zod';const {catch:fallback}=z.string();void fallback;"],
  ['Zod nonstrict alias',"import {z} from 'zod';const loose=z.strictObject({}).nonstrict;void loose;"],
  ['Zod default alias',"import {z} from 'zod';const fallback=z.string().default;void fallback;"],
  ['Zod transform alias',"import {z} from 'zod';const transform=z.string().transform;void transform;"],
  ['Zod preprocess named alias',"import {preprocess as normalize,string} from 'zod';export const schema=normalize(value=>value,string());"],
  ['Zod coerce computed',"import {z} from 'zod';const key='coerce';const coercion=z[key];void coercion;"]
 ] as const)await check(name,'src/shared/loose.ts',text,'ARCH-SHARED-001');
 for(const [name,text]of [
  ['Electron namespace IPC alias',"import * as E from 'electron';const raw=E.ipcMain;void raw;"],
  ['Electron namespace IPC destructuring',"import * as E from 'electron';const {ipcMain:raw}=E;void raw;"],
  ['Electron computed IPC alias',"import * as E from 'electron';const key='ipcMain';const raw=E[key];void raw;"],
  ['Electron namespace bridge alias',"import * as E from 'electron';const bridge=E.contextBridge;void bridge;"]
 ] as const)await check(name,'src/electron-main/startup/alias.ts',text,'ARCH-API-001');
 await fs.mkdir(path.join(directory,'src/electron-main/ipc'),{recursive:true});await fs.writeFile(path.join(directory,'src/electron-main/ipc/public.ts'),"import * as E from 'electron';export const raw=E.ipcMain;");
 await fs.mkdir(path.join(directory,'src/electron-main/persistence'),{recursive:true});await fs.writeFile(path.join(directory,'src/electron-main/persistence/types.ts'),"declare const resourceIdentity:unique symbol;export interface ResourceHandle<R extends string=string>{readonly [resourceIdentity]:{resource:R;accept:(resource:R)=>R};read():Promise<string|null>;replace(contents:string):Promise<void>}");await fs.writeFile(path.join(directory,'src/electron-main/persistence/public.ts'),"import type {ResourceHandle} from './types';export type {ResourceHandle} from './types';export function createResourceHandle<R extends string>(_data:string,_resource:R):ResourceHandle<R>{throw new Error();}");
 for(const [name,text]of [
  ['factory namespace alias',"import * as P from '../persistence/public';const factory=P.createResourceHandle;void factory;"],
  ['factory destructured alias',"import * as P from '../persistence/public';const {createResourceHandle:factory}=P;void factory;"],
  ['factory computed alias',"import * as P from '../persistence/public';const key='createResourceHandle';const factory=P[key];void factory;"]
 ] as const)await check(name,'src/electron-main/startup/factory.ts',text,'ARCH-OWNER-001');
 await fs.mkdir(path.join(directory,'src/electron-main/generated'),{recursive:true});await fs.mkdir(path.join(directory,'src/electron-main/features/sample'),{recursive:true});await fs.writeFile(path.join(directory,'src/electron-main/features/sample/ownership.json'),JSON.stringify([{resource:'sample.entries',ownerFile:'store.ts',formatVersion:1}]));await fs.writeFile(path.join(directory,'src/electron-main/features/sample/store.ts'),"import type {ResourceHandle} from '../../persistence/public';export function createStore(handle:ResourceHandle<'sample.entries'>){return handle.read();}");await fs.writeFile(path.join(directory,'src/electron-main/features/sample/index.ts'),"import type {ResourceHandle} from '../../persistence/public';import {createStore} from './store';export function createFeature(deps:{entries:ResourceHandle<'sample.entries'>}){return createStore(deps.entries);}");await fs.writeFile(path.join(directory,'src/electron-main/generated/features.generated.ts'),"import {createResourceHandle} from '../persistence/public';import {createFeature} from '../features/sample/index';export function registerFeatures(dataDirectory:string){return createFeature({entries:createResourceHandle(dataDirectory,'sample.entries')});}");
 await fs.writeFile(path.join(directory,'src/electron-main/startup/erased.ts'),"import type {ipcMain,BrowserWindow} from 'electron';import type {ResourceHandle} from '../persistence/public';export type Types={ipc:typeof ipcMain;window:BrowserWindow;resource:ResourceHandle};");
 const privilegedPositive=await audit(directory);assert.equal(privilegedPositive.status,'PASS',JSON.stringify(privilegedPositive.diagnostics));records.push({name:'exact IPC adapter, generated factory and erased capability types positive',status:'PASS',diagnostic:'none'});
 await fs.rm(path.join(directory,'src/electron-main/ipc'),{recursive:true});await fs.rm(path.join(directory,'src/electron-main/persistence'),{recursive:true});await fs.rm(path.join(directory,'src/electron-main/generated'),{recursive:true});await fs.rm(path.join(directory,'src/electron-main/startup/erased.ts'));await fs.rm(path.join(directory,'src/electron-main/features'),{recursive:true});
 await check('unclassified JavaScript cannot evade compiler audit','src/electron-renderer/unsupported.js','export const probe=1;','ARCH-CLASS-001');
 const final=await audit(directory);assert.equal(final.status,'PASS',JSON.stringify(final.diagnostics));
 await fs.mkdir('docs/evidence',{recursive:true});await fs.writeFile(process.argv.includes('--integration-only')?'docs/evidence/architecture-negative-integration.json':'docs/evidence/architecture-negative.json',JSON.stringify({status:'PASS',checker:'scripts/arch-boundaries.ts',profile:process.argv.includes('--integration-only')?'integration-only':'full',count:records.length,records},null,2));
 console.log(`PASS ${records.length} actual production-checker fixtures (${process.argv.includes('--integration-only')?'focused owner/window/config/API regressions':'all process pairs, erased edges, ambient/reference forms, config and API attacks'})`);
}finally{await fs.rm(directory,{recursive:true,force:true});}
