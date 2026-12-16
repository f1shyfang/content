import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createFeature} from '../../scripts/create-feature';
import {generate} from '../../scripts/generate';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'dune-scaffold-electron-'));
const output=path.resolve('artifacts',`generator-electron-${randomUUID()}`);await fs.mkdir(output,{recursive:true});
try{
 for(const directory of ['src','architecture','references','tests','scripts','.git','web']){await fs.mkdir(path.dirname(path.join(root,directory)),{recursive:true});try{await fs.cp(directory,path.join(root,directory),{recursive:true});}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
 for(const config of ['package.json','package-lock.json','tsconfig.base.json','tsconfig.shared.json','tsconfig.main.json','tsconfig.preload.json','tsconfig.renderer.json','forge.config.cjs','vite.main.config.ts','vite.preload.config.ts','vite.renderer.config.ts','index.html','eslint.config.mjs'])try{await fs.copyFile(config,path.join(root,config));}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
 await fs.symlink(path.resolve('node_modules'),path.join(root,'node_modules'),'dir');
 const baseline=new Map<string,Buffer>();for(const file of ['src/electron-renderer/App.tsx','src/electron-main/startup/bootstrap.ts','src/electron-preload/bridge.ts','package.json','forge.config.cjs'])baseline.set(file,await fs.readFile(path.join(root,file)));
 await createFeature('unknown-reference',{root});await createFeature('zeta-reference',{root});await generate(root,true);
 for(const [file,contents]of baseline)assert.equal(Buffer.compare(contents,await fs.readFile(path.join(root,file))),0,`${file}: hand-maintained root changed`);
 const run=(name:string,args:string[],timeout=180000)=>{const result=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout,env:process.env});fs.writeFile(path.join(output,`${name}.log`),`${result.stdout}\n${result.stderr}`).catch(()=>{});assert.equal(result.status,0,`${name}: ${result.stdout}\n${result.stderr}`);};
 for(const config of ['shared','main','preload','renderer'])run(`typecheck-${config}`,[path.resolve('node_modules/typescript/bin/tsc'),'-p',`tsconfig.${config}.json`]);
 run('arch-boundaries',['--import','tsx','scripts/arch-boundaries.ts']);
 run('arch-check',['--import','tsx','scripts/arch-check.ts']);
 run('lint',[path.resolve('node_modules/eslint/bin/eslint.js'),'src']);
 // Forge runs the full pre-emit boundary audit for each of the three targets.
 run('forge-package',[path.resolve('node_modules/@electron-forge/cli/dist/electron-forge.js'),'package'],600000);
 for(const id of ['unknown-reference','zeta-reference'])run(`electron-${id}`,['--import','tsx',`tests/electron/features/${id}.electron.spec.ts`]);
 await fs.cp(path.join(root,'artifacts'),path.join(output,'evidence'),{recursive:true});await fs.writeFile(path.join(output,'result.json'),JSON.stringify({status:'PASS',features:['unknown-reference','zeta-reference'],assertions:['both feature sets compile in four independent programs','all hand-maintained composition files unchanged','both status methods cross actual sandboxed Electron bridge','both visible status UIs ready'],fixture:root},null,2)+'\n');
 console.log(`PASS scaffold Electron evidence: ${output}`);
}finally{
 try{await fs.cp(path.join(root,'artifacts'),path.join(output,'evidence'),{recursive:true});}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
 await fs.rm(root,{recursive:true,force:true});
}
