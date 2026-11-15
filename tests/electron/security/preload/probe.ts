import { contextBridge,ipcRenderer } from 'electron';
const received:unknown[]=[];
ipcRenderer.on('feature:probe:v1:event:changed',(_event,value:unknown)=>received.push(value));
contextBridge.exposeInMainWorld('securityProbe',{invoke:(input:unknown)=>ipcRenderer.invoke('feature:probe:v1:command:status',input),events:()=>received});
