import type { Plugin } from 'vite';
import { mkdir,writeFile } from 'node:fs/promises';
import path from 'node:path';
import { checkRuntimeModule,checkRuntimeImport } from './architecture/executable-sources';
import type { Add,Target } from './architecture/executable-sources';
export function bundleAudit(target:Target):Plugin {
 const normalize=(id:string)=>id.startsWith(process.cwd()+path.sep)?path.relative(process.cwd(),id).replaceAll('\\','/'):id;
 const reject:Add=(id,file,edge,owner,replacement)=>{throw new Error(`${id} ${file} -> ${edge}; owner: ${owner}; use: ${replacement}`);};
 return {name:`audit-${target}`,
  generateBundle(_options,bundle){
   for(const id of this.getModuleIds()){
    const info=this.getModuleInfo(id);const external=info?.code===null;
    checkRuntimeModule(process.cwd(),id,target,external,reject);
    for(const imported of [...(info?.importedIds??[]),...(info?.dynamicallyImportedIds??[])]){checkRuntimeImport(id,imported,reject);const dependency=this.getModuleInfo(imported);checkRuntimeModule(process.cwd(),imported,target,dependency?.code===null,reject);}
   }
   for(const output of Object.values(bundle)){
    if(output.type==='asset'&&/\.(?:[cm]?js|html)$/i.test(output.fileName)&&!(target==='renderer'&&output.fileName==='index.html'))reject('ARCH-CLASS-001',`build:${target}`,`executable asset without admitted module graph: ${output.fileName}`);
    if(output.type==='chunk')for(const id of Object.keys(output.modules))checkRuntimeModule(process.cwd(),id,target,false,reject);
   }
  },
  async writeBundle(_options,bundle){
   const complete=new Set([...this.getModuleIds(),...Object.values(bundle).flatMap(output=>output.type==='chunk'?Object.keys(output.modules):[])]);
   const modules=[...complete].sort().map(id=>{const info=this.getModuleInfo(id);return {id:normalize(id),external:info?.code===null,imports:[...(info?.importedIds??[]),...(info?.dynamicallyImportedIds??[])].map(normalize).sort()};});
   const outputs=Object.values(bundle).map(output=>({file:output.fileName,type:output.type,...(output.type==='chunk'?{modules:Object.keys(output.modules).map(normalize).sort(),entry:output.isEntry,facade:output.facadeModuleId?normalize(output.facadeModuleId):null}:{})}));
   await mkdir('.vite/audit',{recursive:true});await writeFile(`.vite/audit/${target}.json`,JSON.stringify({schemaVersion:2,target,modules,outputs},null,2)+'\n');
  }
 };
}
