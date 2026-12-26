import { spawnSync } from 'node:child_process';
import { mkdir,writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { discover } from './generate';
import { classifyFailure, featureSuiteTimeoutMs, subprocessStatus } from './verification-result';
export async function requiredScenarios(root=process.cwd()):Promise<{name:string;entry:string;extra:string[]}[]> {
 const features=await discover(root);
 return [
  {name:'foundation',entry:'scripts/verify.ts',extra:['electron','--json']},
  {name:'canonical resource and principal boundary (approved AC12)',entry:'tests/electron/security/canonical-boundary.ts',extra:[]},
  {name:'sender and lifecycle security',entry:'tests/electron/security/run.ts',extra:[]},
  {name:'process crash atomic replacement',entry:'tests/electron/persistence/crash.check.ts',extra:[]},
  ...features.map(feature=>({name:`feature ${feature.id}`,entry:feature.paths.scenario!,extra:[]}))
 ];
}
export async function runE2e(root=process.cwd()) {
 const output=path.resolve(root,'artifacts',`e2e-${randomUUID()}`);await mkdir(output,{recursive:true});
 const checks:{name:string;status:string;evidence:string}[]=[];
 try {
  const scenarios=await requiredScenarios(root);
  const executed=new Set<string>();
  for(const {name,entry,extra} of scenarios){
   if(executed.has(entry))throw new Error(`Duplicate required scenario: ${entry}`);
   executed.add(entry);
   const result=spawnSync(process.execPath,['--import','tsx',entry,...extra],{cwd:root,encoding:'utf8',timeout:name.startsWith('feature ')?featureSuiteTimeoutMs:180000,maxBuffer:8*1024*1024});
   const status=subprocessStatus(result);
   const evidence=path.join(output,`${checks.length+1}.json`);await writeFile(evidence,JSON.stringify({name,status,entry,exitCode:result.status,signal:result.signal,stdout:result.stdout,stderr:result.stderr,error:result.error?.message},null,2)+'\n');
   checks.push({name,status,evidence});console.log(`${status} ${name}: ${evidence}`);
  }
  if(executed.size!==scenarios.length)throw new Error('Required scenario coverage incomplete');
 } catch(error) {
  const evidence=path.join(output,'discovery-error.json');await writeFile(evidence,JSON.stringify({error:String(error)},null,2));
  const status=classifyFailure(error);checks.push({name:'required scenario discovery/coverage',status,evidence});console.log(`${status} required scenario discovery/coverage: ${evidence}`);
 }
 await writeFile(path.join(output,'report.json'),JSON.stringify({checks},null,2)+'\n');
 return checks.some(check=>check.status==='FAIL')?1:checks.some(check=>check.status==='UNAVAILABLE')?2:0;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))process.exitCode=await runE2e();
