import { _electron } from 'playwright';
import type { ElectronApplication,Page } from 'playwright';
import { installedElectronBinary } from './electron-binary';
const electron=installedElectronBinary();
import { mkdtemp,mkdir,readFile,writeFile,rm,readdir,access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash,randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
export type CheckStatus='PASS'|'FAIL'|'UNAVAILABLE';
export type Evidence={name:string;status:CheckStatus;detail:string;path?:string};
import { classifyFailure } from './verification-result';
export { classifyFailure } from './verification-result';
export async function prerequisites(executablePath:string=electron):Promise<void> {
 if(process.platform==='linux'&&!process.env.DISPLAY&&!process.env.WAYLAND_DISPLAY)throw new Error('UNAVAILABLE: display missing');
 await access(executablePath,constants.X_OK).catch(error=>{throw new Error(`UNAVAILABLE: Electron executable cannot run: ${String(error)}`);});
}
async function hashBuild(directory:string):Promise<string> {
 const hash=createHash('sha256');
 async function visit(relative:string):Promise<void>{
  const entries=await readdir(path.join(directory,relative),{withFileTypes:true});
  for(const entry of entries.sort((a,b)=>a.name.localeCompare(b.name))){
   const name=path.join(relative,entry.name);
   if(entry.isSymbolicLink())throw new Error('Build includes symlink');
   if(entry.isDirectory())await visit(name);else{hash.update(name);hash.update(await readFile(path.join(directory,name)));}
  }
 }
 await visit('');return hash.digest('hex');
}
export interface ElectronSequence {
 readonly application:ElectronApplication;
 readonly page:Page;
 readonly profile:string;
 restart:()=>Promise<void>;
}
export async function runElectron(name:string,scenario:(app:ElectronApplication,page:Page,profile:string)=>Promise<unknown>,executablePath?:string):Promise<Evidence>{
 return runElectronSequence(name,sequence=>scenario(sequence.application,sequence.page,sequence.profile),executablePath);
}
export async function runElectronSequence(name:string,scenario:(sequence:ElectronSequence)=>Promise<unknown>,executablePath?:string,options?:{entry?:string;timeoutMs?:number;chromiumSandbox?:true}):Promise<Evidence>{
 const timeoutMs=options?.timeoutMs??90000;
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>300000)throw new Error('Invalid scenario deadline');
 const id=randomUUID();const output=path.resolve('artifacts',`${name.replace(/[^a-zA-Z0-9-]/g,'-')}-${id}`);await mkdir(output,{recursive:true});
 const profile=await mkdtemp(path.join(tmpdir(),'dune-verification-'));
 const stdout:string[]=[],stderr:string[]=[],rendererErrors:string[]=[],consoleMessages:string[]=[];
 const phases:Record<string,unknown>[]=[];
 const report:Record<string,unknown>={name,runId:id,profile,startedAt:new Date().toISOString(),os:process.platform,arch:process.arch,artifactProfile:executablePath?'automation-package':'production-build',assertions:[],rendererErrors,stdout,stderr,consoleMessages,phases};
 let application:ElectronApplication|undefined;let page:Page|undefined;let status:CheckStatus='FAIL';let detail='';let tracing=false;
 let exitPromise:Promise<{code:number|null;signal:NodeJS.Signals|null}>|undefined;
 const env={...process.env,XDG_CONFIG_HOME:path.join(profile,'config'),XDG_CACHE_HOME:path.join(profile,'cache'),...(executablePath?{}:{DUNE_TEST_PROFILE:profile})};
 async function start():Promise<void>{
  application=await _electron.launch({...(options?.chromiumSandbox ? { chromiumSandbox: true } : {}),executablePath:executablePath??electron,args:executablePath?[]:[path.resolve(options?.entry??'tests/electron/foundation/main/bootstrap.cjs')],env,timeout:20000});
  const child=application.process();
  child.stdout?.on('data',chunk=>stdout.push(String(chunk)));child.stderr?.on('data',chunk=>stderr.push(String(chunk)));
  exitPromise=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
  await application.context().tracing.start({screenshots:true,snapshots:true,sources:false});tracing=true;
  page=await application.firstWindow();page.on('pageerror',error=>rendererErrors.push(error.message));page.on('console',message=>consoleMessages.push(`${message.type()}: ${message.text()}`));await page.waitForLoadState();
  const runtime=await application.evaluate(({app,BrowserWindow})=>({versions:process.versions,isPackaged:app.isPackaged,userData:app.getPath('userData'),windows:BrowserWindow.getAllWindows().map(win=>({url:win.webContents.getURL(),preferences:Reflect.get(win.webContents,'getLastWebPreferences').call(win.webContents)}))}));
  report.runtime=runtime;phases.push({number:phases.length+1,pid:child.pid,runtime});
  if(runtime.userData!==profile&&!runtime.userData.startsWith(profile+path.sep))throw new Error('Application profile escaped the owned test directory');
 }
 async function close():Promise<void>{
  if(!application)return;
  const phase=phases[phases.length-1]!;
  if(page&&!page.isClosed()){
   const screenshot=path.join(output,`phase-${phases.length}-window.png`);await page.screenshot({path:screenshot});phase.screenshot=screenshot;report.screenshot=screenshot;
  }
  if(tracing){const trace=path.join(output,`phase-${phases.length}-trace.zip`);await application.context().tracing.stop({path:trace});tracing=false;phase.trace=trace;report.trace=trace;}
  await application.close();application=undefined;page=undefined;
  const exit=await exitPromise;phase.processExit=exit;report.processExit=exit;
  if(exit?.code!==0||exit.signal!==null)throw new Error(`Application did not exit cleanly: ${JSON.stringify(exit)}`);
 }
 try{
  await prerequisites(executablePath);
  try{report.commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();}catch{report.commit=null;}
  report.lockHash=createHash('sha256').update(await readFile('package-lock.json')).digest('hex');
  report.buildHash=executablePath?createHash('sha256').update(await readFile(path.join(path.dirname(executablePath),'resources/app.asar'))).digest('hex'):await hashBuild('.vite');
  await start();
  const sequence:ElectronSequence={
   get application(){if(!application)throw new Error('Electron is closed');return application;},
   get page(){if(!page)throw new Error('Electron page is closed');return page;},
   profile,
   async restart(){await close();await start();}
  };
  let deadline:ReturnType<typeof setTimeout>|undefined;
  try{report.assertions=await Promise.race([scenario(sequence),new Promise((_,reject)=>{deadline=setTimeout(()=>reject(new Error(`Scenario exceeded ${timeoutMs/1000} second deadline`)),timeoutMs);})]);}finally{clearTimeout(deadline);}
  if(rendererErrors.length)throw new Error('Renderer errors observed');
  await close();status='PASS';detail='Executed real Electron assertions and verified clean process exit for every phase';
 }catch(error){
  detail=error instanceof Error?error.message:String(error);status=classifyFailure(error);report.errorStack=error instanceof Error?error.stack:undefined;
  if(error&&typeof error==='object'&&'evidence' in error)report.scenarioEvidence=Reflect.get(error,'evidence');
  if(page&&!page.isClosed())await page.screenshot({path:path.join(output,'failure.png')}).then(()=>{report.screenshot=path.join(output,'failure.png');}).catch(()=>{});
 }finally{
  if(application){if(tracing)await application.context().tracing.stop({path:path.join(output,'failure-trace.zip')}).then(()=>{report.trace=path.join(output,'failure-trace.zip');}).catch(()=>{});await application.close().catch(()=>{});if(exitPromise)report.failureProcessExit=await exitPromise;}
  report.status=status;report.detail=detail;report.finishedAt=new Date().toISOString();
  await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');await rm(profile,{recursive:true,force:true});
 }
 return {name,status,detail,path:path.join(output,'report.json')};
}
