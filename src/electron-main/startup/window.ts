import { BrowserWindow } from 'electron';
import type { Session } from 'electron';
import path from 'node:path';
import { isDocument } from '../security/documents';
import type { WindowRegistry } from '../security/registry';

export function createWindow(ses: Session, registry: WindowRegistry, document: string, preload: string, grants: ReadonlySet<string>): BrowserWindow {
  if (!path.isAbsolute(preload)) throw new Error('Preload must be an absolute artifact path');
  const window=new BrowserWindow({title:'Dune Desktop',webPreferences:{
    session:ses,preload,nodeIntegration:false,nodeIntegrationInWorker:false,nodeIntegrationInSubFrames:false,
    contextIsolation:true,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false
  }});
  const contents=window.webContents;
  registry.register(contents,ses,document,grants);
  contents.setWindowOpenHandler(()=>({action:'deny'}));
  const attach=(event:Electron.Event)=>event.preventDefault();
  const navigate=(event:Electron.Event,url:string)=>{if (!isDocument(url,document)) event.preventDefault();};
  const frame=(event:Electron.Event<Electron.WebContentsWillFrameNavigateEventParams>)=>{if (!event.isMainFrame || !isDocument(event.url,document)) event.preventDefault();};
  const redirect=(event:Electron.Event)=>event.preventDefault();
  contents.on('will-attach-webview',attach);contents.on('will-navigate',navigate);
  contents.on('will-frame-navigate',frame);contents.on('will-redirect',redirect);
  contents.once('destroyed',()=>{contents.removeListener('will-attach-webview',attach);contents.removeListener('will-navigate',navigate);contents.removeListener('will-frame-navigate',frame);contents.removeListener('will-redirect',redirect);});
  return window;
}
