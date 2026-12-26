import { spawnSync } from 'node:child_process';
import { readFile,mkdir,writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runElectron,classifyFailure } from './electron-harness';
import type { Evidence } from './electron-harness';
import { discover } from './generate';
import { foundationScenario } from '../tests/electron/foundation/scenario';
import { featureSuiteTimeoutMs, subprocessStatus } from './verification-result';
export function exitCode(checks:Evidence[]):number {return checks.some(check=>check.status==='FAIL')?1:checks.some(check=>check.status==='UNAVAILABLE')?2:0;}
export async function verify(args:string[]):Promise<{mode:string;checks:Evidence[];reportPath:string}> {
 const mode=args.find(arg=>!arg.startsWith('--'))??'doctor';const checks:Evidence[]=[];
 const output=path.resolve('artifacts',`verify-${mode}-${randomUUID()}`);await mkdir(output,{recursive:true});
 function command(name:string,argv:string[],runtime=false){
  const result=spawnSync(process.execPath,argv,{encoding:'utf8',timeout:runtime?featureSuiteTimeoutMs:120000});
  const evidence=path.join(output,`${name.replace(/[^a-zA-Z0-9-]/g,'-')}.json`);
  const status=subprocessStatus(result);
  checks.push({name,status,detail:result.error?.message??`Command exit ${result.status}; ${runtime?'executed real Electron scenario':'static result only'}`,path:evidence});
  return writeFile(evidence,JSON.stringify({argv,status,exitCode:result.status,signal:result.signal,stdout:result.stdout,stderr:result.stderr,error:result.error?.message},null,2)+'\n');
 }
 try {
  if(mode==='features'){
   await command('validated generated metadata',['--import','tsx','scripts/generate.ts','--check']);
   if(checks[0]?.status==='PASS'){
    const features=await discover();checks.push({name:'feature inventory (static only)',status:'PASS',detail:JSON.stringify(features)});
   }
  }else if(mode==='doctor'){
   for(const [name,argv] of [['generated',['--import','tsx','scripts/generate.ts','--check']],['architecture',['--import','tsx','scripts/arch-check.ts']]] as const)await command(name,[...argv]);
   const manifest=JSON.parse(await readFile('package.json','utf8'));
   const dependencies={...manifest.dependencies,...manifest.devDependencies};
   const npmVersion=spawnSync('npm',['--version'],{encoding:'utf8'});
   const versions:Record<string,unknown>={hostNode:process.version,npm:npmVersion.stdout?.trim()??null};
   if(npmVersion.error)checks.push({name:'npm executable availability',status:'UNAVAILABLE',detail:npmVersion.error.message});
   for(const [name,pin] of Object.entries(dependencies)){try{const installed=JSON.parse(await readFile(path.join('node_modules',name,'package.json'),'utf8'));versions[name]={pin,installed:installed.version,engines:installed.engines,peers:installed.peerDependencies};}catch{versions[name]={pin,installed:null};}}
   const versionValues=Object.values(versions).filter(value=>typeof value==='object'&&value!==null);
   const missing=versionValues.some(value=>Reflect.get(value,'installed')===null);
   const mismatch=versionValues.some(value=>Reflect.get(value,'installed')!==Reflect.get(value,'pin'));
   checks.push({name:'installed tooling versions (static)',status:missing?'UNAVAILABLE':mismatch?'FAIL':'PASS',detail:JSON.stringify(versions)});
   const features=await discover();checks.push(await runElectron('doctor',(app,page)=>foundationScenario(app,page,features)));
  }else if(mode==='feature'){
   const id=args[args.indexOf('feature')+1];if(!id||!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id)||id.length>40)throw new Error('Valid feature ID required');
   const features=await discover();const feature=features.find(feature=>feature.id===id);if(!feature)throw new Error('Unknown feature');
   await command(`Electron feature ${id}`,['--import','tsx',feature.paths.scenario!],true);
  }else if(mode==='electron'){
   const features=await discover();checks.push(await runElectron('foundation',(app,page)=>foundationScenario(app,page,features),args.find(arg=>arg.startsWith('--executable='))?.slice(13)));
  }else checks.push({name:mode,status:'FAIL',detail:'Expected doctor, features, feature <id> or electron'});
 }catch(error){checks.push({name:mode,status:classifyFailure(error),detail:error instanceof Error?error.message:String(error)});}
 const reportPath=path.join(output,'report.json');await writeFile(reportPath,JSON.stringify({mode,checks},null,2)+'\n');return {mode,checks,reportPath};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);const report=await verify(args);
 if(args.includes('--json'))console.log(JSON.stringify(report));else for(const check of report.checks)console.log(`${check.status} ${check.name}: ${check.path??check.detail}`);
 process.exitCode=exitCode(report.checks);
}
