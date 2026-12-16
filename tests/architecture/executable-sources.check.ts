import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { audit } from '../../scripts/arch-boundaries';
import { auditExecutableSources,checkRuntimeImport,checkRuntimeModule,executableFingerprint,executableFingerprintFiles,runtimeRole } from '../../scripts/architecture/executable-sources';
const root=process.cwd();const directory=await fs.mkdtemp(path.join(tmpdir(),'dune-executable-sources-'));
const results:{name:string;status:'PASS';diagnostics?:string[];command?:string;exit?:number|null}[]=[];
async function reset():Promise<void>{await fs.rm(directory,{recursive:true,force:true});await fs.cp(root,directory,{recursive:true,filter:source=>!['node_modules','.git','.vite','out','artifacts','.agents','.codex','.aws'].some(name=>path.relative(root,source).split(path.sep)[0]===name)&&!path.relative(root,source).split(path.sep).some(part=>['.storage-ownership-fixture-','.shared-policy-','.run-','.generate-stage-','.feature-stage-'].some(prefix=>part.startsWith(prefix)))});await fs.symlink(path.join(root,'node_modules'),path.join(directory,'node_modules'),'dir');}
async function mutation(name:string,change:()=>Promise<void>,expected:string):Promise<void>{await reset();await change();const result=await audit(directory,{cruiser:false});assert(result.diagnostics.some(item=>item.id===expected),`${name}: ${JSON.stringify(result.diagnostics)}`);results.push({name,status:'PASS',diagnostics:[...new Set(result.diagnostics.map(item=>item.id))]});}
async function write(file:string,text:string):Promise<void>{await fs.mkdir(path.dirname(path.join(directory,file)),{recursive:true});await fs.writeFile(path.join(directory,file),text);}
try{
 await reset();const positive=await audit(directory,{cruiser:false});assert.equal(positive.status,'PASS',JSON.stringify(positive.diagnostics));results.push({name:'ordinary production entry and all process programs',status:'PASS'});
 const originalHtml=await fs.readFile(path.join(root,'index.html'),'utf8');
 const exactHtml='<!doctype html><html><head><meta charset="UTF-8"><title>Content</title><script type="module" src="/rogue.ts"></script></head><body><div id="root"></div><script type="module" src="/src/electron-renderer/App.tsx"></script></body></html>';
 const exactRogue="import type { ScratchpadStore } from './src/electron-main/features/scratchpad/store';\nexport type LeakedMainType = ScratchpadStore;\nlocalStorage.setItem('audit-unclassified', 'writer outside source roots');\n";
 await mutation('AUD-01 exact independent-audit HTML and erased Main type',async()=>{await write('index.html',exactHtml);await write('rogue.ts',exactRogue);},'ARCH-CLASS-001');
 for(const specifier of ['./src/electron-main/features/scratchpad/store','./src/electron-preload/transport'])await mutation(`HTML outside-root erased dependency ${specifier}`,async()=>{await write('index.html',exactHtml);await write('rogue.ts',`export type Leaked=typeof import('${specifier}');`);},'ARCH-CLASS-001');
 await mutation('indirect import outside Renderer root',async()=>{await fs.appendFile(path.join(directory,'src/electron-renderer/App.tsx'),"\nimport '../../rogue';\n");await write('rogue.ts',exactRogue);},'ARCH-CLASS-001');
 await mutation('alternate HTML Vite input',async()=>{await fs.appendFile(path.join(directory,'vite.renderer.config.ts'),"\nconst alternate={input:'alternate.html'};void alternate;\n");await write('alternate.html',originalHtml);},'ARCH-CONFIG-001');
 await mutation('changed effective Vite lib entry',async()=>{await fs.appendFile(path.join(directory,'vite.main.config.ts'),"\nconst alternate={entry:'rogue.ts'};void alternate;\n");await write('rogue.ts','export {};');},'ARCH-CONFIG-001');
 await mutation('shadowed pre-emit plugin name cannot replace protected imported binding',async()=>{
  const file=path.join(directory,'vite.renderer.config.ts');const source=await fs.readFile(file,'utf8');
  await fs.writeFile(file,source.replace('import { boundaryBuildGate }','import { boundaryBuildGate as originalGate }')+"\nfunction boundaryBuildGate(){return {name:'pre-emit-process-boundaries'};}void originalGate;\n");
 },'ARCH-CONFIG-001');
 await mutation('config helper cannot supply an unchecked plugin',async()=>{
  const file=path.join(directory,'vite.renderer.config.ts');const source=await fs.readFile(file,'utf8');await fs.writeFile(file,source.replace('./scripts/boundary-build-plugin','./fake-helper'));await write('fake-helper.ts',"export function boundaryBuildGate(){return {name:'pre-emit-process-boundaries'};}");
 },'ARCH-CONFIG-001');
 await mutation('package cannot select another process artifact as Main',async()=>{const file=path.join(directory,'package.json');const manifest=JSON.parse(await fs.readFile(file,'utf8'));manifest.main='.vite/build/preload.cjs';await fs.writeFile(file,JSON.stringify(manifest));},'ARCH-CONFIG-001');
 await mutation('inline module HTML',()=>write('index.html',originalHtml.replace('</head>',"<script type=\"module\">localStorage.setItem('x','x')</script></head>")),'ARCH-CONFIG-001');
 await mutation('HTML entity source confusion',()=>write('index.html',originalHtml.replace('/src/electron-renderer/App.tsx','/src/electron-renderer/&#65;pp.tsx')),'ARCH-CONFIG-001');
 await mutation('unclassified public executable copy',()=>write('public/rogue.js','localStorage.setItem("x","x")'),'ARCH-CLASS-001');
 await mutation('worker URL source outside root',async()=>{await fs.appendFile(path.join(directory,'src/electron-renderer/App.tsx'),"\nconst worker=new URL('../../rogue.ts',import.meta.url);void worker;\n");await write('rogue.ts',exactRogue);},'ARCH-CLASS-001');
 await reset();
 const inputs=executableFingerprintFiles(directory).map(file=>path.relative(directory,file));
 for(const file of ['index.html','forge.config.cjs','vite.renderer.config.ts','scripts/boundary-build-plugin.ts','scripts/architecture/executable-sources.ts']){
  assert(inputs.includes(file),`watch fingerprint must include ${file}`);
 }
 const initialFingerprint=executableFingerprint(directory);
 const editedHtml=originalHtml.replace('<title>','<TITLE>');
 assert.notEqual(editedHtml,originalHtml,'expected a title tag for the same-size HTML edit');
 await write('index.html',editedHtml);
 assert.notEqual(executableFingerprint(directory),initialFingerprint,'HTML edit must change the fingerprint');
 await write('index.html',originalHtml);
 assert.equal(executableFingerprint(directory),initialFingerprint);
 const helper=path.join(directory,'scripts/bundle-audit-plugin.ts');
 const helperSource=await fs.readFile(helper,'utf8');
 await fs.writeFile(helper,helperSource.replace('audit-','Audit-'));
 assert.notEqual(executableFingerprint(directory),initialFingerprint,'helper edit must change the fingerprint');
 results.push({name:'watch fingerprints cover same-size HTML edits and imported configuration helper changes',status:'PASS'});
 for(const [id,allowed] of [['rogue.ts',false],['\0rogue',false],['src/electron-main/features/scratchpad/store.ts',false],['src/electron-renderer/App.tsx',true],['src/shared/contracts/ipc.ts',true],['\0vite/preload-helper.js',true],['node_modules/react/index.js',true]] as const)assert.equal(!!runtimeRole(directory,id,'renderer'),allowed,id);
 results.push({name:'complete module role admission rejects unknown local and virtual modules',status:'PASS'});
 await reset();
 const mainConfig=await fs.readFile(path.join(directory,'vite.main.config.ts'),'utf8');
 for(const [name,changed]of [
  ['other package alias',mainConfig.replace("find:'mediabunny'","find:'electron'")],
  ['Node media entry',mainConfig.replace('dist/bundles/mediabunny.mjs','dist/modules/src/index.js')],
  ['extra resolver',mainConfig.replace("find:'mediabunny'","customResolver:()=>'',find:'mediabunny'")],
  ['duplicate resolve',mainConfig.replace('plugins:[','resolve:{alias:[]},plugins:[')],
  ['quoted duplicate resolve',mainConfig.replace('plugins:[','"resolve":{conditions:["browser"]},plugins:[')],
  ['extra alias',mainConfig.replace("alias:[{","alias:[{find:'x',replacement:'y'},{")],
  ['escaped URL pathname',mainConfig.replace("fileURLToPath(new URL('./node_modules/mediabunny/dist/bundles/mediabunny.mjs',import.meta.url))","new URL('./node_modules/mediabunny/dist/bundles/mediabunny.mjs',import.meta.url).pathname")],
  ['computed resolver',mainConfig.replace('resolve:{',"['resolve']:{")],
 ]as const){
  await fs.writeFile(path.join(directory,'vite.main.config.ts'),changed);const diagnostics:string[]=[];auditExecutableSources(directory,id=>diagnostics.push(id));assert(diagnostics.includes('ARCH-CONFIG-001'),name);results.push({name:`reject ${name}`,status:'PASS'});
 }
 await fs.writeFile(path.join(directory,'vite.main.config.ts'),mainConfig);
 const rendererConfig=await fs.readFile(path.join(directory,'vite.renderer.config.ts'),'utf8');await fs.writeFile(path.join(directory,'vite.renderer.config.ts'),rendererConfig.replace('defineConfig({','defineConfig({resolve:{alias:[]},'));const rendererDiagnostics:string[]=[];auditExecutableSources(directory,id=>rendererDiagnostics.push(id));assert(rendererDiagnostics.includes('ARCH-CONFIG-001'));await fs.writeFile(path.join(directory,'vite.renderer.config.ts'),rendererConfig);results.push({name:'reject Renderer package alias',status:'PASS'});
 for(const importer of ['node_modules/mediabunny/dist/modules/src/node.js',path.join(directory,'node_modules/mediabunny/dist/modules/src/node.js')])for(const imported of ['fs','node:fs','fs/promises','node:fs/promises','module','node:worker_threads']){const diagnostics:string[]=[];checkRuntimeImport(importer,imported,id=>diagnostics.push(id));assert(diagnostics.includes('ARCH-EXTERNAL-001'),`${importer} -> ${imported}`);}
 for(const id of ['node_modules/mediabunny/dist/modules/src/index.js','node_modules/fflate/esm/index.mjs','node_modules/@hyzyla/pdfium/dist/index.esm.js'])assert.equal(runtimeRole(directory,id,'main'),undefined,id);
 const loaderDirectory=await fs.mkdtemp(path.join(tmpdir(),'dune-loader-audit-'));const loaderFile=path.join(loaderDirectory,'node_modules/tinyld/probe.js');await fs.mkdir(path.dirname(loaderFile),{recursive:true});
 try{for(const code of ["process.getBuiltinModule('fs').readFileSync('x')","process['getBuiltinModule']('fs')","const load=process.getBuiltinModule;load('fs')","const load=Reflect.get(process,'getBuiltinModule');load('fs')","process.getBuiltinModule('module').createRequire(import.meta.url)","process['binding']('fs')","const load=process._linkedBinding;load('fs')","require('fs')","const load=require;load('fs')","module['require']('fs')","const run=eval;run('process')","import(location.href)","new Function('return process')","new globalThis['Function']('return process')()"]){await fs.writeFile(loaderFile,code);const diagnostics:string[]=[];checkRuntimeModule(loaderDirectory,loaderFile,'main',false,id=>diagnostics.push(id));assert(diagnostics.includes('ARCH-EXTERNAL-001'),code);}}finally{await fs.rm(loaderDirectory,{recursive:true,force:true});}
 results.push({name:'vendor Node edges, server entries, indirect builtin loaders and executable loaders rejected',status:'PASS'});
 const vendorFixture=await fs.mkdtemp(path.join(tmpdir(),'dune-vite-provenance-'));
 try{
  const cache=path.join(vendorFixture,'node_modules/.vite/deps');await fs.mkdir(cache,{recursive:true});await fs.mkdir(path.join(vendorFixture,'node_modules/react'),{recursive:true});await fs.writeFile(path.join(vendorFixture,'node_modules/react/index.js'),'export const ready=true;');
  await fs.writeFile(path.join(cache,'_metadata.json'),JSON.stringify({optimized:{react:{src:'../../react/index.js',file:'react.js'}},chunks:{}}));
  await fs.writeFile(path.join(cache,'react.js'),'export const ready=true;');await fs.writeFile(path.join(cache,'react.js.map'),JSON.stringify({sources:['../../react/index.js']}));
  const id=path.join(cache,'react.js')+'?v=abc123';assert.equal(runtimeRole(vendorFixture,id,'renderer',false,true),'audited-vite-optimized-dependency');assert.equal(runtimeRole(vendorFixture,id,'renderer',false,false),undefined);
  await fs.writeFile(path.join(cache,'react.js.map'),JSON.stringify({sources:['../../../rogue.ts']}));assert.equal(runtimeRole(vendorFixture,id,'renderer',false,true),undefined);
  assert.equal(runtimeRole(vendorFixture,path.join(cache,'unknown.js')+'?v=abc123','renderer',false,true),undefined);
  await fs.rm(path.join(cache,'react.js.map'));await fs.writeFile(path.join(cache,'react.js'),"localStorage.setItem('rogue','rogue');");assert.equal(runtimeRole(vendorFixture,id,'renderer',false,true),undefined);
  results.push({name:'dev optimizer requires metadata plus audited source provenance; unknown output, rogue source, arbitrary unmapped code and production cache imports rejected',status:'PASS'});
 }finally{await fs.rm(vendorFixture,{recursive:true,force:true});}

 // Required commands must fail before producing any JavaScript, not just a helper predicate.
 for(const command of ['typecheck','build','package']){
  await reset();await write('index.html',exactHtml);await write('rogue.ts',exactRogue);
  const result=spawnSync('npm',['run',command],{cwd:directory,encoding:'utf8',timeout:120000});await fs.writeFile(path.join(directory,`${command}.log`),result.stdout+result.stderr);
  assert.equal(result.status,1,`${command}: ${result.error?.message??result.stdout+result.stderr}`);assert.match(result.stdout+result.stderr,/ARCH-(?:CLASS|CONFIG)-001/);
  await assert.rejects(fs.access(path.join(directory,'.vite/build/bootstrap.cjs')));
  results.push({name:`exact AUD-01 rejected before emit by actual ${command}`,command:`npm run ${command}`,exit:result.status,status:'PASS'});
 }
 await fs.mkdir(path.join(root,'artifacts'),{recursive:true});await fs.writeFile(path.join(root,'artifacts/aud01-remediation.json'),JSON.stringify({directory,results},null,2)+'\n');console.log(JSON.stringify({status:'PASS',results,directory},null,2));
}finally{if(!process.env.KEEP_ARCH_FIXTURES)await fs.rm(directory,{recursive:true,force:true});}
