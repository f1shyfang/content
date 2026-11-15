import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { extractFile,listPackage,statFile } from '@electron/asar';
import { checkRuntimeModule } from './architecture/executable-sources';
/** Bind the actual ASAR bytes to the same classified graphs and emitted files checked at build. */
export async function auditPackagedSources(archive:string):Promise<{file:string;sha256:string}[]> {
 const allowed=new Set(['package.json','.vite/renderer/desktop/assets.manifest.json']);
 for(const target of ['main','preload','renderer'] as const){
  const name=`.vite/audit/${target}.json`;allowed.add(name);
  const packed=extractFile(archive,name);assert(packed.equals(await readFile(name)),`ARCH-BUNDLE-001: packaged graph differs: ${target}`);
  const graph=JSON.parse(packed.toString());assert.equal(graph.schemaVersion,2);assert.equal(graph.target,target);
  for(const item of graph.modules)checkRuntimeModule(process.cwd(),item.id,target,item.external,(id,file,edge)=>{throw new Error(`${id} ${file} -> ${edge}`);});
  for(const output of graph.outputs){
   assert.equal(typeof output.file,'string');assert(!output.file.startsWith('/')&&!output.file.split(/[\\/]/).some((part:string)=>['','..','.'].includes(part)));
   allowed.add(target==='renderer'?`.vite/renderer/desktop/${output.file}`:`.vite/build/${output.file}`);
  }
 }
 const all=listPackage(archive,{isPack:false}).map(file=>file.replace(/^\//,''));
 const files=all.filter(file=>{const metadata=statFile(archive,file,false);assert(!('link' in metadata),`ARCH-CLASS-001: symlinked packaged file ${file}`);return !('files' in metadata);});
 const records=[];
 for(const file of files){
  assert(allowed.has(file),`ARCH-CLASS-001: unclassified packaged file ${file}`);
  const packed=extractFile(archive,file);
  if(file==='package.json')assert.equal(JSON.parse(packed.toString()).main,'.vite/build/bootstrap.cjs');
  else assert(packed.equals(await readFile(file)),`ARCH-BUNDLE-001: packaged bytes differ from admitted build: ${file}`);
  records.push({file,sha256:createHash('sha256').update(packed).digest('hex')});
 }
 for(const file of allowed)assert(files.includes(file),`ARCH-BUNDLE-001: missing packaged output ${file}`);
 return records;
}
