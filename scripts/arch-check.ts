import fs from 'node:fs';
import path from 'node:path';
import { audit } from './arch-boundaries';
import { checkRuntimeModule,checkRuntimeImport } from './architecture/executable-sources';
import { auditPackagedSources } from './package-source-audit';
const result=await audit();
const add=(id:string,file:string,target:string,owner='architecture policy',replacement='Use classified runtime modules')=>result.diagnostics.push({id,file,target,owner,replacement});
const mainFeatures='src/electron-main/features';
const resources=new Set<string>();const physical=new Set<string>();
if(fs.existsSync(mainFeatures))for(const directory of fs.readdirSync(mainFeatures,{withFileTypes:true}).filter(item=>item.isDirectory())){
 const id=directory.name;const declaration=path.join(mainFeatures,id,'ownership.json');
 try {
  const owners=JSON.parse(fs.readFileSync(declaration,'utf8'));
  if(!Array.isArray(owners))throw new Error('ownership must be array');
  for(const owner of owners){
   if(!owner||Object.keys(owner).sort().join()!==['formatVersion','ownerFile','resource'].join()||typeof owner.resource!=='string'||!new RegExp(`^${id}\\.[a-z][a-z0-9-]*$`).test(owner.resource)||owner.formatVersion!==1||typeof owner.ownerFile!=='string'||owner.ownerFile.includes('..')||path.isAbsolute(owner.ownerFile)||owner.ownerFile==='index.ts')throw new Error('invalid namespace, format or owner');
   const ownerPath=path.join(mainFeatures,id,owner.ownerFile);if(!fs.existsSync(ownerPath)||fs.lstatSync(ownerPath).isSymbolicLink())throw new Error('missing or symlink owner');
   const derived=`resources/${id}/${owner.resource.slice(id.length+1)}.json`;
   if(resources.has(owner.resource)||physical.has(derived))throw new Error('duplicate resource or path');
   resources.add(owner.resource);physical.add(derived);
  }
 }catch(error){add('ARCH-OWNER-001',declaration,error instanceof Error?error.message:'invalid ownership','feature-local store','Declare one exact namespaced owner');}
}
const graphFiles=['main','preload','renderer'].map(target=>`.vite/audit/${target}.json`);
if(process.argv.includes('--bundles')||graphFiles.some(file=>fs.existsSync(file))){
 const admitted=new Set<string>(['.vite/renderer/desktop/assets.manifest.json',...graphFiles]);
 for(const target of ['main','preload','renderer'] as const){
  const file=`.vite/audit/${target}.json`;
  if(!fs.existsSync(file)){add('ARCH-BUNDLE-001',file,'missing build graph','build tooling','Build all three process artifacts');continue;}
  try{
   const graph=JSON.parse(fs.readFileSync(file,'utf8'));
   if(graph.schemaVersion!==2||graph.target!==target||!Array.isArray(graph.modules)||!Array.isArray(graph.outputs))throw new Error('missing complete module/output graph; rebuild required');
   const identities=new Set<string>();
   for(const module of graph.modules){
    if(typeof module.id!=='string'||typeof module.external!=='boolean'||!Array.isArray(module.imports)||module.imports.some((id:unknown)=>typeof id!=='string'))throw new Error('invalid module graph record');
    if(identities.has(module.id))throw new Error('duplicate module graph identity');identities.add(module.id);
    checkRuntimeModule(process.cwd(),module.id,target,module.external,add);
   }
   for(const module of graph.modules)for(const imported of module.imports){checkRuntimeImport(module.id,imported,add);if(!identities.has(imported))add('ARCH-BUNDLE-001',file,imported,'complete resolved module graph','Include every static/dynamic dependency and its classified role');}
   for(const output of graph.outputs){
    if(typeof output.file!=='string'||path.isAbsolute(output.file)||output.file.split(/[\\/]/).some((part:string)=>!part||part==='.'||part==='..')||!['asset','chunk'].includes(output.type))throw new Error('invalid output graph record');
    const relative=target==='renderer'?`.vite/renderer/desktop/${output.file}`:`.vite/build/${output.file}`;
    admitted.add(relative);
    if(!fs.existsSync(relative)||fs.lstatSync(relative).isSymbolicLink())add('ARCH-BUNDLE-001',file,relative,'emitted process artifact','Emit each admitted output without symlinks');
    if(output.type==='chunk'){
     if(!Array.isArray(output.modules)||!output.modules.length)throw new Error('executable chunk has no admitted module provenance');
     for(const id of output.modules){checkRuntimeModule(process.cwd(),id,target,false,add);if(!identities.has(id))throw new Error('chunk module missing from complete graph');}
    }else if(/\.(?:[cm]?js|html)$/i.test(output.file)&&!(target==='renderer'&&output.file==='index.html'))add('ARCH-CLASS-001',file,output.file,'admitted chunk/module graph','Do not emit unchecked executable assets');
   }
  }catch(error){add('ARCH-BUNDLE-001',file,error instanceof Error?error.message:'invalid graph','build tooling','Emit complete production module/output graph');}
 }
 const walk=(directory:string):void=>{if(!fs.existsSync(directory))return;for(const entry of fs.readdirSync(directory,{withFileTypes:true})){const file=path.posix.join(directory,entry.name);if(entry.isSymbolicLink())add('ARCH-CLASS-001',file,'symlink output','admitted build outputs','Emit only graph-backed regular files');else if(entry.isDirectory())walk(file);else if(!admitted.has(file))add('ARCH-CLASS-001',file,'output absent from admitted graph','admitted build outputs','Remove unchecked output or provide classified module provenance');}};
 walk('.vite/build');walk('.vite/renderer/desktop');
 const archive='out/dune-desktop-linux-x64/resources/app.asar';
 if(process.argv.includes('--bundles')&&fs.existsSync(archive)){
  try{await auditPackagedSources(archive);}catch(error){const detail=error instanceof Error?error.message:String(error);const id=detail.match(/ARCH-(?:CLASS|BUNDLE)-001/)?.[0]??'ARCH-BUNDLE-001';add(id,archive,detail,'current classified packaged outputs','Package exactly the verified module/output graph without additional executable files');}
 }

}
const preload='.vite/build/preload.cjs';
if(fs.existsSync(preload)){
 const payload=fs.readFileSync(preload,'utf8');
 for(const match of payload.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g))if(match[1]!=='electron')add('ARCH-BUNDLE-001',preload,match[1]!,'sandboxed bundled Preload','Bundle all dependencies except Electron');
}
for(const file of ['vite.main.config.ts','vite.preload.config.ts','vite.renderer.config.ts']){
 const text=fs.readFileSync(file,'utf8');if(/skipLibCheck|no-sandbox|disable-web-security/.test(text))add('ARCH-CONFIG-001',file,'unreviewed build override','protected build configuration','Preserve independent entrypoint mapping');
}
const adapters=['src/electron-main/startup/window.ts','src/electron-main/startup/bootstrap.ts'];
for(const file of adapters){if(!fs.existsSync(file))continue;const text=fs.readFileSync(file,'utf8');
 if(/--no-sandbox|--disable-web-security|bypassCSP\s*:\s*true|webSecurity\s*:\s*false|contextIsolation\s*:\s*false|sandbox\s*:\s*false|nodeIntegration\s*:\s*true/.test(text))add('ARCH-SECURITY-001',file,'unsafe security setting','secure application bootstrap','Keep sandbox, isolation and CSP enabled');
}
result.status=result.diagnostics.length?'FAIL':'PASS';
if(process.argv.includes('--json'))console.log(JSON.stringify(result,null,2));else{for(const item of result.diagnostics)console.error(`${item.id} ${item.file} -> ${item.target}; owner: ${item.owner}; use: ${item.replacement}`);console.log(`${result.status}: architecture policy, owner declarations and available bundle audited`);}
process.exitCode=result.status==='PASS'?0:1;
