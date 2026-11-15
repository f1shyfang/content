import type { Plugin,ResolvedConfig } from 'vite';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { auditExecutableSources,checkRuntimeModule,executableFingerprint,executableFingerprintFiles,runtimeEntry } from './architecture/executable-sources';
import type { Add,Target } from './architecture/executable-sources';
const execute=promisify(execFile);
/** All admitted inputs, including HTML and configuration closure, gate watch transforms before emit. */
export function boundaryBuildGate():Plugin {
 let previous='';let checking:Promise<void>|undefined;let target:Target|undefined;let config:ResolvedConfig;
 const reject:Add=(id,file,edge,owner,replacement)=>{throw new Error(`${id} ${file} -> ${edge}; owner: ${owner}; use: ${replacement}`);};
 async function check():Promise<void>{
  if(checking){await checking;return check();}
  const next=executableFingerprint(process.cwd());if(next===previous)return;
  checking=(async()=>{try{await execute(process.execPath,['--import','tsx',path.resolve('scripts/arch-boundaries.ts')],{cwd:process.cwd(),maxBuffer:4*1024*1024});previous=next;}catch(error){if(error instanceof Error&&'stderr' in error)throw new Error(`Pre-emit architecture gate failed: ${String(error.stderr)}`);throw error;}})();
  try{await checking;}finally{checking=undefined;}
 }
 function effectiveInputs():void {
  if(!target)return reject('ARCH-CONFIG-001','Vite config','unclassified build target');
  if(path.resolve(config.root)!==process.cwd())reject('ARCH-CONFIG-001',config.configFile||'Vite config','changed application root');
  const options=config.build.rollupOptions;
  const entry=config.build.lib?config.build.lib.entry:options.input??'index.html';
  const values=typeof entry==='string'?[entry]:Array.isArray(entry)?entry:Object.values(entry??{});
  const expected=path.resolve(runtimeEntry(target));
  if(values.length!==1||values.some(value=>typeof value!=='string'||path.resolve(config.root,value)!==expected))reject('ARCH-CONFIG-001',config.configFile||'Vite config','effective input differs from protected process entry');
  auditExecutableSources(process.cwd(),reject);
 }
 return {
  name:'pre-emit-process-boundaries',enforce:'pre',
  configResolved(resolved){
   config=resolved;const name=path.basename(resolved.configFile||'');target=(['main','preload','renderer'] as const).find(value=>name===`vite.${value}.config.ts`);
   // Forge merges user configuration before calling Vite with configFile:false.
   if(!target){const entry=resolved.build.lib?resolved.build.lib.entry:resolved.build.rollupOptions.input;if(typeof entry==='string')target=(['main','preload'] as const).find(value=>path.resolve(entry)===path.resolve(runtimeEntry(value)));}
   if(!target&&!resolved.build.lib&&resolved.plugins.some(plugin=>plugin.name==='audit-renderer'))target='renderer';
   effectiveInputs();
  },
  async buildStart(){effectiveInputs();for(const file of executableFingerprintFiles(process.cwd()))this.addWatchFile(file);await check();},
  async transform(_code,id){
   if(!target)return reject('ARCH-CONFIG-001','Vite config','unclassified transform target');
   checkRuntimeModule(process.cwd(),id,target,false,reject,config.command==='serve');await check();return null;
  },
  transformIndexHtml:{order:'pre',async handler(_html,context){if(path.resolve(context.filename)!==path.resolve('index.html'))reject('ARCH-CONFIG-001',context.filename,'alternate HTML entry');effectiveInputs();await check();}},
  async handleHotUpdate(context){previous='';effectiveInputs();await check();return context.modules;}
 };
}
