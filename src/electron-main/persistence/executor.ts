import * as fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ResourceWriteError } from './errors';
import type { FixedResourceIO } from './types';
export type AtomicIO=Pick<typeof fs,'open'|'rename'|'mkdir'|'readdir'|'unlink'|'lstat'>;
const maxBytes=4*1024*1024;
/** Internal fixed-file executor. Constructor injection permits filesystem fault tests. */
export function createFixedHandle(directory:string,basename:string,io:AtomicIO=fs):FixedResourceIO {
 const file=path.join(directory,basename);let prepared:Promise<void>|undefined;
 function prepare():Promise<void>{
  prepared??=(async()=>{
   await io.mkdir(directory,{recursive:true});
   if((await io.lstat(directory)).isSymbolicLink())throw new Error('Resource directory unavailable');
   const orphan=new RegExp(`^\\.${basename.replaceAll('.','\\.')}\\.dune-[0-9a-f-]{36}\\.tmp$`);
   for(const name of await io.readdir(directory))if(orphan.test(name))await io.unlink(path.join(directory,name));
  })();return prepared;
 }
 return {
  async read(){
   await prepare();let handle;
   try{handle=await io.open(file,'r');}catch(error){if(error instanceof Error&&'code' in error&&error.code==='ENOENT')return null;throw error;}
   try{const stat=await handle.stat();if(stat.size>maxBytes)throw new Error('Resource exceeds quota');
    const buffer=Buffer.alloc(Math.min(maxBytes+1,stat.size+1));let length=0;
    while(length<buffer.length){const result=await handle.read(buffer,length,buffer.length-length,null);if(!result.bytesRead)break;length+=result.bytesRead;}
    if(length>maxBytes||length!==stat.size)throw new Error('Resource read changed');return new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,length));
   }finally{await handle.close();}
  },
  async replace(contents){
   if(Buffer.byteLength(contents,'utf8')>maxBytes)throw new ResourceWriteError(false);
   let temporary:string|undefined;let handle;let renamed=false;
   try{
    await prepare();temporary=path.join(directory,`.${basename}.dune-${randomUUID()}.tmp`);
    handle=await io.open(temporary,'wx',0o600);await handle.writeFile(contents,'utf8');await handle.sync();await handle.close();handle=undefined;
    await io.rename(temporary,file);renamed=true;
    const parent=await io.open(directory,'r');try{await parent.sync();}finally{await parent.close();}
   }catch{
    throw new ResourceWriteError(renamed);
   }finally{
    await handle?.close().catch(()=>{});
    if(temporary&&!renamed)await io.unlink(temporary).catch(()=>{});
   }
  }
 };
}
