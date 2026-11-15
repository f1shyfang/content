import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import ts from 'typescript';
import {discover,generate,render,validateId} from '../../scripts/generate';
import {createFeature} from '../../scripts/create-feature';
async function fixture(run:(root:string)=>Promise<void>){const root=await fs.mkdtemp(path.join(os.tmpdir(),'dune-generator-'));try{
 for(const name of ['tsconfig.base.json','tsconfig.shared.json','src/shared/contracts/ipc.ts','src/shared/types/ipc.ts']){await fs.mkdir(path.dirname(path.join(root,name)),{recursive:true});await fs.copyFile(name,path.join(root,name));}
 await fs.symlink(path.resolve('node_modules'),path.join(root,'node_modules'),'dir');await run(root);
 }finally{await fs.rm(root,{recursive:true,force:true});}}
async function mutate(root:string,file:string,transform:(source:string)=>string){await fs.writeFile(path.join(root,file),transform(await fs.readFile(path.join(root,file),'utf8')));}
test('zero-feature outputs, complete consistency and stale/missing/extra rejection',()=>fixture(async root=>{
 await generate(root);await generate(root,true);await fs.appendFile(path.join(root,'src/shared/types/desktop.generated.ts'),'// stale');await assert.rejects(generate(root,true),/GEN-STALE/);await generate(root);
 await fs.unlink(path.join(root,'src/electron-main/generated/features.generated.ts'));await assert.rejects(generate(root,true),/GEN-STALE/);await generate(root);
 await fs.writeFile(path.join(root,'src/electron-preload/generated/obsolete.ts'),'');await assert.rejects(generate(root,true),/GEN-STALE/);await generate(root);await assert.rejects(fs.stat(path.join(root,'src/electron-preload/generated/obsolete.ts')),/ENOENT/);
}));
test('two additive scaffolds, sorted deterministic output, null API, syntax and side effects',()=>fixture(async root=>{
 const baseline=await fs.readFile(path.join(root,'src/shared/contracts/ipc.ts'),'utf8');await createFeature('zeta',{root});await createFeature('alpha',{root,title:'Alpha <safe>'});
 const features=await discover(root);assert.deepEqual(features.map(f=>f.id),['alpha','zeta']);assert.equal(features[0]?.commands[0]?.noInput,true);
 const first=render(features);assert.deepEqual([...first],[...render(await discover(root))]);assert.equal(await fs.readFile(path.join(root,'src/shared/contracts/ipc.ts'),'utf8'),baseline);
 for(const [file,text]of first){if(!file.endsWith('.ts')&&!file.endsWith('.tsx'))continue;const result=ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true,fileName:file});assert.equal(result.diagnostics?.length,0,file+': '+result.diagnostics?.map(diagnostic=>ts.flattenDiagnosticMessageText(diagnostic.messageText,' ')).join(', '));}
 await fs.appendFile(path.join(root,'src/electron-main/features/alpha/index.ts'),"\nthrow new Error('generator executed Main');\n");await fs.appendFile(path.join(root,'src/shared/contracts/alpha/contract.ts'),"\nthrow new Error('generator executed contract');\n");await generate(root,true);
 const desktop=first.get('src/shared/types/desktop.generated.ts')!;assert.match(desktop,/"status":\(\)=>Promise/);assert.doesNotMatch(desktop,/electron-(main|renderer|preload)/);
}));
test('IDs, case collision, symlink, orphan and interrupted discovery fail closed',()=>fixture(async root=>{
 for(const id of ['A','a_b','constructor','prototype','__proto__','con','lpt9','a'.repeat(41),'../escape'])assert.throws(()=>validateId(id),/GEN-ID/);
 await createFeature('alpha',{root});await assert.rejects(createFeature('alpha',{root}),/GEN-EXISTS/);
 const metadata='src/shared/contracts/alpha/feature.json';const escapedDuplicate=JSON.stringify({schemaVersion:1,id:'alpha',title:'Alpha'}).replace('\"title\":','\"\\u0069d\":\"alpha\",\"title\":');const originalMetadata=await fs.readFile(path.join(root,metadata),'utf8');await fs.writeFile(path.join(root,metadata),escapedDuplicate);await assert.rejects(discover(root),/duplicate JSON key/);await fs.writeFile(path.join(root,metadata),originalMetadata);await mutate(root,metadata,s=>s.replace('"title":','"extra":true,"title":'));await assert.rejects(discover(root),/expected exact keys/);await mutate(root,metadata,s=>s.replace('"extra":true,',''));
 await fs.mkdir(path.join(root,'src/electron-main/features/orphan'));await assert.rejects(discover(root),/orphan/);await fs.rmdir(path.join(root,'src/electron-main/features/orphan'));
 await fs.rename(path.join(root,'src/electron-main/features/alpha/handlers.ts'),path.join(root,'outside.ts'));await fs.symlink(path.join(root,'outside.ts'),path.join(root,'src/electron-main/features/alpha/handlers.ts'));await assert.rejects(discover(root),/symlink/);
}));
test('missing exports, missing and extra handlers, duplicate channel names and literal contract enforcement',()=>fixture(async root=>{
 await createFeature('alpha',{root});const contract='src/shared/contracts/alpha/contract.ts';const original=await fs.readFile(path.join(root,contract),'utf8');
 for(const replacement of [original.replace('status:{','status:{input:statusInput,output:statusOutput},status:{'),original.replace('commands:{status:', 'commands:{["status"]:'),original.replace('commands:{status:', 'commands:{...{},status:')]){await fs.writeFile(path.join(root,contract),replacement);await assert.rejects(discover(root),/duplicate|literal/);}
 await fs.writeFile(path.join(root,contract),original);await mutate(root,'src/electron-main/features/alpha/handlers.ts',s=>s.replace('handlers={','handlers={extra:()=>({ok:true,value:{status:"ready"}}),'));await assert.rejects(discover(root),/extra handler/);
 await mutate(root,'src/electron-main/features/alpha/handlers.ts',s=>s.replace('extra:()=>({ok:true,value:{status:"ready"}}),',''));await mutate(root,'src/electron-main/features/alpha/index.ts',s=>s.replace('export function createFeature','function createFeature'));await assert.rejects(discover(root),/missing createFeature/);
}));
test('strict ownership namespaces, duplicate resources, owner file validation and concrete generated handles',()=>fixture(async root=>{
 await createFeature('alpha',{root});const ownership=path.join(root,'src/electron-main/features/alpha/ownership.json');await fs.writeFile(path.join(root,'src/electron-main/features/alpha/store.ts'),'export {};');
 const owner={resource:'alpha.entries',ownerFile:'store.ts',formatVersion:1};await fs.writeFile(ownership,JSON.stringify([owner]));const output=render(await discover(root));assert.match(output.get('src/electron-main/generated/features.generated.ts')!,/entries:createResourceHandle\(dataDirectory,"alpha.entries"\)/);
 await fs.writeFile(ownership,JSON.stringify([owner,owner]));await assert.rejects(discover(root),/duplicate resource/);
 for(const bad of [{...owner,resource:'other.entries'},{...owner,ownerFile:'../other/store.ts'},{...owner,ownerFile:'missing.ts'},{...owner,ownerFile:'index.ts'}]){await fs.writeFile(ownership,JSON.stringify([bad]));await assert.rejects(discover(root));}
}));
test('scaffold exclusive lock and rollback removes only newly created files',()=>fixture(async root=>{
 const sentinel=path.join(root,'sentinel.txt');await fs.writeFile(sentinel,'preserve');await assert.rejects(createFeature('alpha',{root,failAfter:5}),/GEN-INJECTED/);assert.equal(await fs.readFile(sentinel,'utf8'),'preserve');assert.deepEqual(await discover(root),[]);
 assert.equal((await fs.readdir(root)).some(file=>file.startsWith('.feature-stage-')||file==='.feature-create.lock'),false);
 await fs.writeFile(path.join(root,'.feature-create.lock'),'interrupted');await assert.rejects(createFeature('alpha',{root}),/GEN-LOCK/);await fs.unlink(path.join(root,'.feature-create.lock'));await createFeature('alpha',{root});await generate(root,true);
}));
