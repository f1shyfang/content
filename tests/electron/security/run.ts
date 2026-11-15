import { build } from 'vite';
import { mkdtemp,mkdir,writeFile,rm,readFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { spawn,execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { installedElectronBinary } from '../../../scripts/electron-binary';
const electron=installedElectronBinary();
import { prerequisites, classifyFailure } from '../../../scripts/electron-harness';
import { securityProbeResult } from '../../../scripts/verification-result';
const mainEntry=process.argv.find(arg=>arg.startsWith('--main='))?.slice(7)??'tests/electron/security/main/probe.ts';
const deadline=Math.max(250,Math.min(25000,Number(process.argv.find(arg=>arg.startsWith('--deadline-ms='))?.slice(14))||25000));
const directory=await mkdtemp(path.join(tmpdir(),'dune-security-'));
try {
 await prerequisites(electron);
 for(const [entry,name] of [['tests/electron/security/preload/probe.ts','preload.cjs'],[mainEntry,'main.cjs']]) {
  await build({configFile:false,logLevel:'error',build:{outDir:directory,emptyOutDir:false,lib:{entry:entry!,formats:['cjs'],fileName:()=>name!},rollupOptions:{external:['electron',...['path','assert/strict','crypto'].map(name=>`node:${name}`)],output:{inlineDynamicImports:true}}}});
 }
 const buildHash=createHash('sha256').update(await readFile(path.join(directory,'main.cjs'))).update(await readFile(path.join(directory,'preload.cjs'))).digest('hex');
 const lockHash=createHash('sha256').update(await readFile('package-lock.json')).digest('hex');
 const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 const child=spawn(electron,[path.join(directory,'main.cjs')],{env:process.env});
 let stdout='',stderr='';child.stdout.on('data',data=>stdout+=data);child.stderr.on('data',data=>stderr+=data);
 let timedOut=false;const timer=setTimeout(()=>{timedOut=true;child.kill('SIGTERM');},deadline);
 const code=await new Promise<number|null>((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});clearTimeout(timer);
 const result=securityProbeResult({code,signal:child.signalCode,stdout,stderr,timedOut});
 await mkdir('docs/evidence',{recursive:true});await writeFile('docs/evidence/security-runtime.json',JSON.stringify({result,code,stdout,stderr,commit,lockHash,buildHash,os:process.platform,arch:process.arch,artifactProfile:'excluded-privileged-security-fixture',screenshot:null,trace:null},null,2));
 console.log(JSON.stringify(result,null,2));process.exitCode=code===0&&result.status==='PASS'?0:result.status==='UNAVAILABLE'?2:1;
} catch(error) {
 const result={status:classifyFailure(error),reason:error instanceof Error?error.message:String(error)};
 await mkdir('docs/evidence',{recursive:true});await writeFile('docs/evidence/security-runtime.json',JSON.stringify({result},null,2)+'\n');
 console.log(JSON.stringify(result));process.exitCode=result.status==='UNAVAILABLE'?2:1;
} finally {await rm(directory,{recursive:true,force:true});}
