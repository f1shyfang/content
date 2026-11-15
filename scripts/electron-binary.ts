import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
/** Electron 45's package entrypoint may download. Diagnostics inspect installed files only. */
export function installedElectronBinary(packageDirectory?:string):string {
 let directory=packageDirectory;
 if(!directory){try{directory=path.dirname(createRequire(import.meta.url).resolve('electron/package.json'));}catch{directory=path.resolve('node_modules/electron');}}
 let executable=process.platform==='win32'?'electron.exe':process.platform==='darwin'?'Electron.app/Contents/MacOS/Electron':'electron';
 try{const installed=readFileSync(path.join(directory,'path.txt'),'utf8').trim();if(installed)executable=installed;}catch{/* prerequisites reports the missing executable without installation side effects. */}
 return path.join(directory,'dist',executable);
}
