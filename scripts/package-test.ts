import { scenario as scratchpadScenario } from '../tests/electron/features/scratchpad.electron.spec';
import { scenario as importScenario } from '../tests/electron/features/content-import.check';
import { cp,mkdir,mkdtemp,readFile,writeFile,rm } from 'node:fs/promises';
import { createHash,randomUUID } from 'node:crypto';
import { spawn,spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { flipFuses,getCurrentFuseWire,FuseVersion,FuseV1Options,FuseState } from '@electron/fuses';
import { listPackage,extractFile } from '@electron/asar';
import { runElectron } from './electron-harness';
import { auditPackagedSources } from './package-source-audit';
import { packageSourceRegressions } from '../tests/architecture/package-source.check';
import type { Evidence } from './electron-harness';
const output=path.resolve('artifacts',`package-${randomUUID()}`);await mkdir(output,{recursive:true});
const checks:Evidence[]=[];const automation=path.resolve('out/dune-desktop-linux-x64');const release=path.resolve('out/release-linux-x64');
try{
 await cp(automation,release,{recursive:true,force:true});
 const executable=path.join(release,'dune-desktop');
 const automationFuses=await getCurrentFuseWire(path.join(automation,'dune-desktop'));
 const expectedAutomation=[true,false,true,true,false,false,false,true,true];
 assert.deepEqual(Object.keys(automationFuses).filter(key=>key!=='version').sort(),expectedAutomation.map((_,i)=>String(i)));
 expectedAutomation.forEach((enabled,index)=>assert.equal(Reflect.get(automationFuses,String(index)),enabled?FuseState.ENABLE:FuseState.DISABLE));
 const payload=await readFile(path.join(automation,'resources/app.asar'));const releasePayload=await readFile(path.join(release,'resources/app.asar'));
 assert.equal(createHash('sha256').update(payload).digest('hex'),createHash('sha256').update(releasePayload).digest('hex'));
 await packageSourceRegressions(path.join(release,'resources/app.asar'),output);
 const sourceProvenance=await auditPackagedSources(path.join(release,'resources/app.asar'));
 await writeFile(path.join(output,'packaged-source-provenance.json'),JSON.stringify(sourceProvenance,null,2)+'\n');
 checks.push({name:'packaged executable source admission and byte provenance',status:'PASS',detail:`${sourceProvenance.length} packaged files match classified current build`,path:path.join(output,'packaged-source-provenance.json')});
 const files=listPackage(path.join(release,'resources/app.asar'),{isPack:false});
 assert(!files.some(file=>/^\/(tests|scripts|src|docs)\//.test(file)));
 const main=extractFile(path.join(release,'resources/app.asar'),'.vite/build/bootstrap.cjs').toString();
 assert(!main.includes('http://localhost:5173'));assert(!main.includes('desktop.test'));assert(!main.includes('--no-sandbox'));
 checks.push({name:'production payload equivalence and excluded test hooks',status:'PASS',detail:`identical app.asar SHA256 ${createHash('sha256').update(payload).digest('hex')}; no source/test roots shipped`});
 checks.push(await runElectron('automation-package',async(app,page)=>{
  await page.waitForSelector('#root');const settings=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().map(win=>Reflect.apply(Reflect.get(win.webContents,'getLastWebPreferences'),win.webContents,[]))[0]);assert.equal(Reflect.get(Object(settings),'sandbox'),true);assert.equal(Reflect.get(Object(settings),'contextIsolation'),true);return {settings,body:await page.locator('body').innerText()};
 },path.join(automation,'dune-desktop')));
 checks.push(await scratchpadScenario(path.join(automation,'dune-desktop')));
 checks.push(await importScenario(false,path.join(automation,'dune-desktop')));
 const expectedRelease=[false,false,false,false,false,true,false,false,true];
 await flipFuses(executable,{version:FuseVersion.V1,strictlyRequireAllFuses:true,
 [FuseV1Options.RunAsNode]:false,[FuseV1Options.EnableCookieEncryption]:false,
 [FuseV1Options.EnableNodeOptionsEnvironmentVariable]:false,[FuseV1Options.EnableNodeCliInspectArguments]:false,
 [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]:false,[FuseV1Options.OnlyLoadAppFromAsar]:true,
 [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]:false,[FuseV1Options.GrantFileProtocolExtraPrivileges]:false,[FuseV1Options.WasmTrapHandlers]:true});
 const fuses=await getCurrentFuseWire(executable);
 expectedRelease.forEach((enabled,index)=>assert.equal(Reflect.get(fuses,String(index)),enabled?FuseState.ENABLE:FuseState.DISABLE));
 checks.push({name:'hardened fuse audit',status:'PASS',detail:JSON.stringify({fuses,integrity:'Linux ASAR integrity validation unsupported; not claimed'})});
 const tools=process.env.DUNE_NATIVE_TOOLS;const xdotool=tools?path.join(tools,'usr/bin/xdotool'):'xdotool';const capture=tools?path.join(tools,'usr/bin/import-im6.q16'):'import';
 const toolEnv={...process.env,...(tools?{LD_LIBRARY_PATH:path.join(tools,'usr/lib/x86_64-linux-gnu'),MAGICK_CONFIGURE_PATH:path.join(tools,'etc/ImageMagick-6'),MAGICK_CODER_MODULE_PATH:path.join(tools,'usr/lib/x86_64-linux-gnu/ImageMagick-6.9.12/modules-Q16/coders')}:{})};
 if(spawnSync(xdotool,['version'],{env:toolEnv}).error||spawnSync(capture,['-version'],{env:toolEnv}).error||!process.env.DISPLAY){checks.push({name:'native hardened launch/render/close',status:'UNAVAILABLE',detail:'Requires DISPLAY, xdotool and host ImageMagick import; no inspector fallback.'});}
 else {
  const profile=await mkdtemp(path.join(tmpdir(),'dune-release-'));const child=spawn(executable,[],{env:{...process.env,XDG_CONFIG_HOME:path.join(profile,'config'),XDG_CACHE_HOME:path.join(profile,'cache')},stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',data=>{stderr+=data;});
  const exited=new Promise<number|null>(resolve=>child.on('exit',resolve));
  try{
   let windowId='';const deadline=Date.now()+20000;
   while(Date.now()<deadline){const found=spawnSync(xdotool,['search','--onlyvisible','--pid',String(child.pid),'--name','Dune Desktop'],{encoding:'utf8',env:toolEnv});if(found.status===0){windowId=found.stdout.trim().split('\n')[0]!;break;}await new Promise(resolve=>setTimeout(resolve,200));}
   assert(windowId,'Hardened window did not appear');await new Promise(resolve=>setTimeout(resolve,1500));
   const screenshot=spawnSync(capture,['-window',windowId,path.join(output,'hardened.png')],{encoding:'utf8',env:toolEnv});assert.equal(screenshot.status,0,screenshot.stderr);
   const focus=spawnSync(xdotool,['windowfocus','--sync',windowId],{env:toolEnv});assert.equal(focus.status,0);
   const close=spawnSync(xdotool,['key','--clearmodifiers','ctrl+w'],{env:toolEnv});assert.equal(close.status,0);
   const exit=await Promise.race([exited,new Promise(resolve=>setTimeout(()=>resolve('timeout'),15000))]);assert.equal(exit,0,`Hardened close failed: ${stderr}`);
   checks.push({name:'native hardened launch/render/close',status:'PASS',detail:'Native visible titled window, host screenshot and clean process exit without inspector',path:path.join(output,'hardened.png')});
  }finally{
   if(child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await Promise.race([exited,new Promise(resolve=>setTimeout(resolve,3000))]);if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await exited;}}
   await writeFile(path.join(output,'hardened.stderr'),stderr);
   await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
 }
}catch(error){checks.push({name:'package acceptance',status:'FAIL',detail:String(error)});}
await writeFile(path.join(output,'report.json'),JSON.stringify(checks,null,2)+'\n');for(const check of checks)console.log(`${check.status} ${check.name}: ${check.detail}`);
process.exitCode=checks.some(check=>check.status==='FAIL')?1:checks.some(check=>check.status==='UNAVAILABLE')?2:0;
