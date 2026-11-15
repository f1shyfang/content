import assert from 'node:assert/strict';
import { mkdtemp,mkdir,writeFile,rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createPackage,extractFile,listPackage,statFile } from '@electron/asar';
import { auditPackagedSources } from '../../scripts/package-source-audit';
export async function packageSourceRegressions(archive:string,output:string):Promise<void> {
 const directory=await mkdtemp(path.join(os.tmpdir(),'dune-packaged-source-'));
 const stage=path.join(directory,'stage');await mkdir(stage);
 const all=listPackage(archive,{isPack:false}).map(file=>file.replace(/^\//,''));
 const files=all.filter(file=>!('files' in statFile(archive,file,false)));
 const records=[];
 try {
  for(const file of files){await mkdir(path.dirname(path.join(stage,file)),{recursive:true});await writeFile(path.join(stage,file),extractFile(archive,file));}
  let candidate=path.join(directory,'positive.asar');
  await createPackage(stage,candidate);await auditPackagedSources(candidate);records.push({name:'equivalent archived classified payload',status:'PASS'});
  await writeFile(path.join(stage,'rogue.js'),"localStorage.setItem('rogue','rogue');");candidate=path.join(directory,'unclassified.asar');await createPackage(stage,candidate);
  await assert.rejects(auditPackagedSources(candidate),/ARCH-CLASS-001/);records.push({name:'additional unclassified packaged JavaScript rejected',status:'PASS',diagnostic:'ARCH-CLASS-001'});
  await rm(path.join(stage,'rogue.js'));
  candidate=path.join(directory,'changed-byte.asar');
  const preload='.vite/build/preload.cjs';await writeFile(path.join(stage,preload),extractFile(archive,preload).toString()+'\nvoid 0;\n');await createPackage(stage,candidate);
  await assert.rejects(auditPackagedSources(candidate),/ARCH-BUNDLE-001/);records.push({name:'changed executable bytes with unchanged provenance rejected',status:'PASS',diagnostic:'ARCH-BUNDLE-001'});
  await writeFile(path.join(output,'packaged-source-regressions.json'),JSON.stringify({status:'PASS',count:records.length,records},null,2)+'\n');
 } finally {await rm(directory,{recursive:true,force:true});}
}
