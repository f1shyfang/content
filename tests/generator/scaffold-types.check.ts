import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createFeature} from '../../scripts/create-feature';
import {generate} from '../../scripts/generate';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'dune-scaffold-types-'));
try{
 for(const directory of ['src','architecture','references','tests/main','tests/renderer','tests/shared','tests/electron/features']){await fs.mkdir(path.dirname(path.join(root,directory)),{recursive:true});try{await fs.cp(directory,path.join(root,directory),{recursive:true});}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
 for(const config of ['tsconfig.base.json','tsconfig.shared.json','tsconfig.main.json','tsconfig.preload.json','tsconfig.renderer.json'])await fs.copyFile(config,path.join(root,config));
 await fs.symlink(path.resolve('node_modules'),path.join(root,'node_modules'),'dir');
 await createFeature('alpha',{root});await createFeature('zeta',{root});await generate(root,true);
 for(const config of ['shared','main','preload','renderer']){const result=spawnSync(process.execPath,[path.resolve('node_modules/typescript/bin/tsc'),'-p',`tsconfig.${config}.json`],{cwd:root,encoding:'utf8'});assert.equal(result.status,0,`${config}: ${result.stdout}\n${result.stderr}`);}
 console.log('PASS two disposable scaffold features compile in all four independent programs');
}finally{await fs.rm(root,{recursive:true,force:true});}
