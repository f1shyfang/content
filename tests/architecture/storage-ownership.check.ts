import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { audit } from '../../scripts/arch-boundaries';
import { auditStorageOwnership } from '../../scripts/architecture/storage-ownership';
const root=process.cwd(),directory=await fs.mkdtemp(path.join(root,'.storage-ownership-fixture-'));
const main='src/electron-main/features/scratchpad/index.ts',owner='src/electron-main/features/scratchpad/store.ts',composition='src/electron-main/generated/features.generated.ts';
const exactAuditMutation="import type { ResourceHandle } from '../../persistence/public';\nimport { createStore } from './store';\nimport { createHandlers } from './handlers';\nexport async function createFeature(deps:{entries:ResourceHandle;publish:(event:string,value:unknown)=>void}){\n await unauthorizedWriter(deps.entries);\n const store=await createStore(deps.entries,deps.publish);\n return {handlers:createHandlers(store),dispose:store.dispose};\n}\n\nexport async function unauthorizedWriter(handle: {replace(contents:string):Promise<void>}) { await handle.replace('rogue'); }\n";
const records:{name:string;status:string;diagnostic?:string;typecheck:boolean;diagnostics:unknown[]}[]=[];
async function write(file:string,text:string){await fs.mkdir(path.dirname(path.join(directory,file)),{recursive:true});await fs.writeFile(path.join(directory,file),text);}
function program(){const config=ts.readConfigFile(path.join(directory,'tsconfig.main.json'),ts.sys.readFile);const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,directory);return ts.createProgram(parsed.fileNames,parsed.options);}
async function checkCurrent(){
 const current=program();const errors=ts.getPreEmitDiagnostics(current);
 if(process.argv.includes('--module-only')){
  const diagnostics:unknown[]=[];for(const source of current.getSourceFiles()){const file=path.relative(directory,source.fileName).replaceAll('\\','/');if(file.startsWith('src/'))auditStorageOwnership(source,current.getTypeChecker(),file,new Set([owner]),(...args)=>diagnostics.push({id:args[0],file:args[1],target:args[2]}));}
  return {typecheck:errors.length===0,diagnostics};
 }
 return {typecheck:errors.length===0,diagnostics:(await audit(directory)).diagnostics};
}
try{
 for(const name of ['src','scripts','architecture','tests'])await fs.cp(name,path.join(directory,name),{recursive:true,filter:file=>!path.relative(root,file).split(path.sep).some(part=>part.startsWith('.')||part==='node_modules')});
 await fs.mkdir(path.join(directory,'web'),{recursive:true});await fs.cp('web/recovery',path.join(directory,'web/recovery'),{recursive:true});
 for(const name of await fs.readdir(root))if(/^(tsconfig.*\.json|vite.*\.ts|package\.json|eslint\.config\.mjs|forge\.config\.cjs|index\.html)$/.test(name))await fs.copyFile(name,path.join(directory,name));
 const base=await fs.readFile(path.join(directory,main),'utf8'),baseOwner=await fs.readFile(path.join(directory,owner),'utf8'),generated=await fs.readFile(path.join(directory,composition),'utf8');
 if(process.argv.includes('--baseline')){
  await write(main,exactAuditMutation);const evidence=[];
  for(const [name,args]of [['architecture',['--import','tsx','scripts/arch-boundaries.ts','--json']],['main typecheck',[path.join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.main.json']],['lint',[path.join(root,'node_modules/eslint/bin/eslint.js'),'src']]]as const){const result=spawnSync(process.execPath,[...args],{cwd:directory,encoding:'utf8',timeout:120000});evidence.push({name,exit:result.status,stdout:result.stdout,stderr:result.stderr});}
  console.log(JSON.stringify(evidence));throw new Error('Baseline is historical evidence only; the remediated production checker must now reject this mutation');
 }
 const baseline=await checkCurrent();assert.equal(baseline.typecheck,true,'unchanged Main must typecheck');assert.equal(baseline.diagnostics.length,0,JSON.stringify(baseline.diagnostics));records.push({name:'unchanged generated injection and designated store',status:'PASS',...baseline});
 async function mutation(name:string,file:string,text:string,typecheck=true){
  const filename=path.join(directory,file);let previous:string|undefined;try{previous=await fs.readFile(filename,'utf8');}catch{}
  await write(file,text);
  try{const checked=await checkCurrent();assert(checked.diagnostics.some(item=>typeof item==='object'&&item!==null&&Reflect.get(item,'id')==='ARCH-OWNER-001'),`${name}: expected ARCH-OWNER-001, received ${JSON.stringify(checked.diagnostics)}`);if(typecheck)assert.equal(checked.typecheck,true,`${name}: must remain well-typed so nominal branding alone cannot explain rejection`);records.push({name,status:'PASS',diagnostic:'ARCH-OWNER-001',...checked});}
  finally{if(previous===undefined){await fs.rm(filename);let parent=path.dirname(filename);while(parent.startsWith(directory+path.sep)&&(await fs.readdir(parent)).length===0){await fs.rmdir(parent);parent=path.dirname(parent);}}else await fs.writeFile(filename,previous);}
 }
 const before=(code:string)=>base.replace(' const store=await createStore',code+'\n const store=await createStore');
 await mutation('private raw executor handle cannot become another writer','src/electron-main/persistence/extra.ts',"import {createFixedHandle} from './executor';const raw=createFixedHandle('/fixture-only','entries.json');export const writer=raw.replace;");
 await mutation('private raw executor handle cannot be destructured into another writer','src/electron-main/persistence/extra.ts',"import {createFixedHandle} from './executor';const {replace:writer}=createFixedHandle('/fixture-only','entries.json');export {writer};");
 await mutation('exact audited entrypoint',main,exactAuditMutation,false);
 await mutation('well-typed structural helper widening',main,before(' await unauthorizedWriter(deps.entries);')+"\nexport async function unauthorizedWriter(handle:{replace(contents:string):Promise<void>}){await handle.replace('rogue');}\n");
 await mutation('local structural annotation',main,before(" const widened:{replace(contents:string):Promise<void>}=deps.entries;await widened.replace('rogue');"));
 await mutation('identity helper around whole capability',main,base.replace('createStore(deps.entries,','createStore(identity(deps.entries),')+'\nfunction identity<T>(value:T):T{return value;}\n');
 await mutation('retained handle alias',main,base.replace(' const store=await createStore(deps.entries,',' const retained=deps.entries;\n const store=await createStore(retained,'));
 await mutation('retained dependency container alias',main,base.replace(' const store=await createStore(deps.entries,',' const retained=deps;\n const store=await createStore(retained.entries,'));
 await mutation('destructured capability alias',main,base.replace(' const store=await createStore(deps.entries,',' const {entries}=deps;\n const store=await createStore(entries,'));
 await mutation('computed capability wiring',main,base.replace('createStore(deps.entries,',"createStore(deps['entries'],"));
 await mutation('duplicate owner consumer',main,before(' await createStore(deps.entries,deps.publish);'));
 await mutation('feature entry directly writes',main,before(" await deps.entries.replace('rogue');"));
 await mutation('feature entry directly reads',main,before(' await deps.entries.read();'));
 await mutation('entrypoint resource parameter impersonation',main,base+"\nexport async function rogue(handle:ResourceHandle<'scratchpad.entries'>){await handle.replace('rogue');}\n");
 await mutation('owner additional exported resource factory',owner,baseOwner+"\nexport async function rogue(handle:ResourceHandle<'scratchpad.entries'>){await handle.replace('rogue');}\n");
 await mutation('owner delegates capability to private helper',owner,baseOwner.replace(' if(claimed.has(handle))'," await rogue(handle);\n if(claimed.has(handle))")+"\nasync function rogue(handle:ResourceHandle<'scratchpad.entries'>){await handle.replace('rogue');}\n");
 await mutation('owner retains whole capability in returned value',owner,baseOwner.replace(' return {\n  list(', ' return {\n  leaked:handle,\n  list('));
 await mutation('structural whole container widening',main,before(" const structural:{entries:{replace(contents:string):Promise<void>}}=deps;await structural.entries.replace('rogue');"));
 await mutation('anonymous structural writer',main,before(" await (async(handle:{replace(contents:string):Promise<void>})=>handle.replace('rogue'))(deps.entries);"));
 await mutation('resource-specific handle cannot be widened',main,before(" const widened:ResourceHandle<string>=deps.entries;void widened;"),false);
 await mutation('resource-specific handle cannot impersonate another resource',main,before(" const foreign:ResourceHandle<'other.entries'>=deps.entries;void foreign;"),false);
 await mutation('cross-feature capability delegation','src/electron-main/features/rogue/index.ts',"import type {ResourceHandle} from '../../persistence/public';import {createStore} from '../scratchpad/store';export async function createFeature(deps:{entries:ResourceHandle<'scratchpad.entries'>;publish:(event:string,value:unknown)=>void}){return createStore(deps.entries,deps.publish);}");
 await mutation('generated whole factory namespace cannot escape',composition,generated+"\nimport * as P from '../persistence/public';export const leaked=P;\n");
 await mutation('generated computed factory alias',composition,generated+"\nimport * as P from '../persistence/public';const key='createResourceHandle';export const leakedFactory=P[key];\n");
 await mutation('generated destructured factory alias',composition,generated+"\nimport * as P from '../persistence/public';export const {createResourceHandle:leakedFactory}=P;\n");
 await mutation('generated exported namespace factory escapes authority',composition,generated+"\nimport * as P from '../persistence/public';export const leakedFactory=P.createResourceHandle;\n");
 await mutation('factory function alias',composition,generated.replace(' const feature0 =', ' const factory=createResourceHandle;\n const feature0 =').replace('entries:createResourceHandle(', 'entries:factory('));
 await mutation('factory return retained before injection',composition,generated.replace(' const feature0 =', ' const retained=createResourceHandle(dataDirectory,"scratchpad.entries");\n const feature0 =').replace('entries:createResourceHandle(dataDirectory,"scratchpad.entries")','entries:retained'));
 await mutation('duplicate capability creation',composition,generated.replace(' const feature0 =',' const extra=createResourceHandle(dataDirectory,"scratchpad.entries");void extra;\n const feature0 ='));
 await mutation('computed generated injection property',composition,generated.replace('entries:createResourceHandle','["entries"]:createResourceHandle'));
 await mutation('spread generated injection container',composition,generated.replace('{entries:createResourceHandle(dataDirectory,"scratchpad.entries"),publish:', '{...{entries:createResourceHandle(dataDirectory,"scratchpad.entries")},publish:'));
 await mutation('factory explicit generic override',composition,generated.replace('createResourceHandle(dataDirectory,"scratchpad.entries")','createResourceHandle<"scratchpad.entries">(dataDirectory,"scratchpad.entries")'));
 const localOwnerAlias=baseOwner.replace('const text=await handle.read();','const reader=handle.read;const text=await reader();');
 await write(owner,localOwnerAlias);const localAlias=await checkCurrent();assert.equal(localAlias.typecheck,true);assert.equal(localAlias.diagnostics.length,0,JSON.stringify(localAlias.diagnostics));records.push({name:'declared owner local method alias remains private and callable',status:'PASS',...localAlias});await write(owner,baseOwner);
 await mutation('owner method alias escapes through shorthand value',owner,localOwnerAlias.replace('return new TextDecoder', 'return new TextDecoder').replace('const reader=handle.read;const text=await reader();','const reader=handle.read;const leak={reader};void leak;const text=await reader();'));
 await write(main,base+"\nexport type StructuralWriter={replace(contents:string):Promise<void>};\nexport type OwnerCapability=ResourceHandle<'scratchpad.entries'>;\ntype Assert<T extends true>=T;\nexport type CannotSwap=Assert<ResourceHandle<'scratchpad.entries'> extends ResourceHandle<'other.entries'>?false:true>;\nexport type CannotWiden=Assert<ResourceHandle<'scratchpad.entries'> extends ResourceHandle<string>?false:true>;\n");
 const pure=await checkCurrent();assert.equal(pure.typecheck,true,'resource identity must be noninterchangeable');assert.equal(pure.diagnostics.length,0,JSON.stringify(pure.diagnostics));records.push({name:'pure type declarations and invariant resource identities',status:'PASS',...pure});await write(main,base);
 const restored=await checkCurrent();assert.equal(restored.typecheck,true);assert.equal(restored.diagnostics.length,0,JSON.stringify(restored.diagnostics));
 await fs.mkdir('docs/evidence',{recursive:true});const file=`docs/evidence/storage-ownership-${process.argv.includes('--module-only')?'module':'production'}.json`;await fs.writeFile(file,JSON.stringify({status:'PASS',driver:process.argv.includes('--module-only')?'bound TypeScript storage module only':'actual production architecture checker',count:records.length,records},null,2)+'\n');
 console.log(`PASS ${records.length} storage ownership fixtures; ${file}`);
}finally{await fs.rm(directory,{recursive:true,force:true});}
