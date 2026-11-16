import { app, protocol } from 'electron';
import path from 'node:path';
import { WindowRegistry } from '../security/registry';
import { APP_DOCUMENT, developmentDocument } from '../security/documents';
import { createSecureSession } from '../security/session';
import { initializeIpc, registeredChannels, disposeIpc } from '../ipc/public';
import { registerFeatures } from '../generated/features.generated';
import { createWindow } from './window';

const devDocument=developmentDocument(typeof DESKTOP_VITE_DEV_SERVER_URL==='string'?DESKTOP_VITE_DEV_SERVER_URL:undefined);
if (devDocument) app.setPath('userData',path.join(app.getPath('temp'),'content-development'));
// Preserve the existing profile so device-only data survives the package rename.
else app.setPath('userData',path.join(app.getPath('appData'),'dune-desktop'));
app.enableSandbox();
protocol.registerSchemesAsPrivileged([{scheme:'app',privileges:{standard:true,secure:true,supportFetchAPI:true}}]);
const primary=app.requestSingleInstanceLock();
if (!primary) app.quit();
else {
  let shutdown=false;
  let disposers:Array<()=>void|Promise<void>>=[];
  app.on('before-quit',event=>{
    if (shutdown) return;
    event.preventDefault();shutdown=true;
    const timer=setTimeout(()=>{console.error('Shutdown drain timed out');app.exit(1);},15000);
    void disposeIpc().then(async()=>{for (const dispose of disposers) await dispose();clearTimeout(timer);app.quit();}).catch(()=>{clearTimeout(timer);app.exit(1);});
  });
  void app.whenReady().then(async()=>{
    if (shutdown) return;
    const registry=new WindowRegistry();
    const ses=await createSecureSession(path.join(__dirname,'../renderer/desktop'),devDocument);
    if (shutdown) return;
    initializeIpc(registry);
    disposers=await registerFeatures(app.getPath('userData'));
    const window=createWindow(ses,registry,devDocument??APP_DOCUMENT,path.join(__dirname,'preload.cjs'),registeredChannels());
    app.on('second-instance',()=>{if (!window.isDestroyed()) {window.show();window.focus();}});
    app.on('window-all-closed',()=>app.quit());
    await window.loadURL(devDocument??APP_DOCUMENT);
  }).catch(()=>{console.error('Application initialization failed');app.exit(1);});
}
