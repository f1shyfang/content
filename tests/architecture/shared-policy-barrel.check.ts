import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {audit} from '../../scripts/arch-boundaries';
const root=process.cwd();const stage=await fs.mkdtemp(path.join(os.tmpdir(),'dune-shared-barrel-'));
const output=path.resolve('artifacts',`shared-barrel-${randomUUID()}`);await fs.mkdir(output,{recursive:true});
const records=[];
try{
 for(const directory of ['src','scripts','architecture','tests/main','tests/renderer','tests/shared','tests/electron/features','web/recovery']){await fs.mkdir(path.dirname(path.join(stage,directory)),{recursive:true});try{await fs.cp(path.join(root,directory),path.join(stage,directory),{recursive:true,filter:file=>!file.includes('/.run-')&&!file.includes('/.shared-policy-')});}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
 for(const file of ['package.json','tsconfig.base.json','tsconfig.main.json','tsconfig.preload.json','tsconfig.renderer.json','tsconfig.shared.json','vite.main.config.ts','vite.preload.config.ts','vite.renderer.config.ts','forge.config.cjs','index.html'])await fs.copyFile(path.join(root,file),path.join(stage,file));
 await fs.symlink(path.join(root,'node_modules'),path.join(stage,'node_modules'),'dir');
 const helpers=path.join(stage,'src/shared/helpers');await fs.mkdir(helpers,{recursive:true});
 for(const [name,provider,barrel,consumer,allowed]of [
  ['renamed write/read through shared barrel',"const state:string[]=[];export function write(value:string){state.push(value);}export function read(){return state;}","export {write as update,read as list} from './provider';","import {update as save,list} from './barrel';export function exercise(){save('value');return list();}",false],
  ['readonly exported object methods closing state through barrel',"const state:string[]=[];export const api={write:(value:string)=>state.push(value),read:()=>state} as const;","export {api as stateApi} from './provider';","import {stateApi as api} from './barrel';export function exercise(){api.write('value');return api.read();}",false],
  ['immutable constant pure lookup through barrel',"const values=['one','two'] as const;export function has(value:string){return values.some(item=>item===value);}","export {has as contains} from './provider';","import {contains as has} from './barrel';export function exercise(){return has('one');}",true]
 ] as const){
  for(const [file,text]of [['provider.ts',provider],['barrel.ts',barrel],['consumer.ts',consumer]])await fs.writeFile(path.join(helpers,file!),text!);
  const result=await audit(stage);
  if(allowed)assert.equal(result.status,'PASS',`${name}: ${JSON.stringify(result)}`);else{assert.equal(result.status,'FAIL');assert(result.diagnostics.some(item=>item.id==='ARCH-SHARED-001'&&item.file==='src/shared/helpers/provider.ts'),`${name}: ${JSON.stringify(result)}`);}
  records.push({name,status:'PASS',expected:allowed?'PASS':'ARCH-SHARED-001',command:'actual production audit(stage), original source/config tree',diagnostics:result.diagnostics});
 }
 await fs.writeFile(path.join(output,'report.json'),JSON.stringify({status:'PASS',productionCheckerCount:records.length,records},null,2)+'\n');console.log(`PASS ${records.length} actual shared-barrel checker fixtures; ${output}/report.json`);
}finally{await fs.rm(stage,{recursive:true,force:true});}
