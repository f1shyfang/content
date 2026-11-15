// Excluded privileged composition fixture; all behavior uses unchanged production adapters.
import { app,protocol } from 'electron';
import path from 'node:path';
import { WindowRegistry } from '../../../../../src/electron-main/security/registry';
import { APP_DOCUMENT } from '../../../../../src/electron-main/security/documents';
import { createSecureSession } from '../../../../../src/electron-main/security/session';
import { createWindow } from '../../../../../src/electron-main/startup/window';
import { initializeIpc,registeredChannels,disposeIpc } from '../../../../../src/electron-main/ipc/public';
import { registerFeatures } from '../../../../../src/electron-main/generated/features.generated';
const profile=process.env.DUNE_TEST_PROFILE;if(!profile)throw new Error('Test profile required');
app.setPath('userData',profile);app.enableSandbox();
protocol.registerSchemesAsPrivileged([{scheme:'app',privileges:{standard:true,secure:true,supportFetchAPI:true}}]);
if(!app.requestSingleInstanceLock())app.quit();
else{
 let quitting=false;let disposers:Array<()=>void|Promise<void>>=[];
 app.on('before-quit',event=>{if(quitting)return;event.preventDefault();quitting=true;void disposeIpc().then(async()=>{for(const dispose of disposers)await dispose();app.quit();}).catch(()=>app.exit(1));});
 void app.whenReady().then(async()=>{
  const registry=new WindowRegistry(),session=await createSecureSession(path.resolve('.vite/renderer/desktop'));
  initializeIpc(registry);disposers=await registerFeatures(profile);console.log('SCRATCHPAD_OWNER_INITIALIZED');
  for(let index=0;index<2;index++){const window=createWindow(session,registry,APP_DOCUMENT,path.resolve('.vite/build/preload.cjs'),registeredChannels());await window.loadURL(APP_DOCUMENT);}
  app.on('window-all-closed',()=>app.quit());
 }).catch(()=>app.exit(1));
}
