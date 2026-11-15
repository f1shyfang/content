import * as fs from 'node:fs/promises';
import { createFixedHandle } from '../../../src/electron-main/persistence/executor';
import type { AtomicIO } from '../../../src/electron-main/persistence/executor';
const directory=process.argv[2];const stage=process.argv[3];if(!directory||!stage)throw new Error('Private fixture arguments missing');
const keepAlive=setInterval(()=>{},1000);
const io:AtomicIO={...fs,rename:async(from,to)=>{
 if(stage==='before'){console.log('READY');await new Promise(()=>{});}
 await fs.rename(from,to);
 if(stage==='after'){console.log('READY');await new Promise(()=>{});}
}};
await createFixedHandle(directory,'entries.json',io).replace(JSON.stringify({schemaVersion:1,revision:1,entries:[{id:'b8cd2bb0-4a58-4cc2-ae57-4d9d8058d684',text:'committed'}]}));

clearInterval(keepAlive);
