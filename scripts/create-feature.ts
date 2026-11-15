import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { featureFiles } from './templates/feature';
import { discover,generate,validateId } from './generate';
export interface CreateOptions {root?:string;title?:string;failAfter?:number}
export async function createFeature(id:string,options:CreateOptions={}):Promise<void>{
 validateId(id);const root=path.resolve(options.root??process.cwd());const title=options.title??id.split('-').map(word=>word[0]!.toUpperCase()+word.slice(1)).join(' ');
 if(!title.trim()||title.length>80||/[\r\n\u0000-\u001f]/.test(title))throw new Error('GEN-TITLE invalid title');
 const lockPath=path.join(root,'.feature-create.lock');const lock=await fs.open(lockPath,'wx').catch(()=>{throw new Error('GEN-LOCK scaffold lock exists; inspect interrupted creation before repair');});
 const created:string[]=[];const createdDirectories:string[]=[];let stage:string|undefined;
 try{
 const existing=await discover(root);if(existing.some(feature=>feature.id.toLowerCase()===id.toLowerCase()))throw new Error(`GEN-EXISTS ${id}`);
 const files=featureFiles(id,title);
 for(const relative of files.keys()){
 const components=relative.split('/');let current=root;for(const component of components){current=path.join(current,component);try{const stat=await fs.lstat(current);if(stat.isSymbolicLink())throw new Error(`GEN-SYMLINK ${relative}`);if(current===path.join(root,relative))throw new Error(`GEN-EXISTS ${relative}`);if(!stat.isDirectory())throw new Error(`GEN-DESTINATION ${relative}`);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
 }
 stage=await fs.mkdtemp(path.join(root,'.feature-stage-'));
 for(const [relative,contents]of files){const destination=path.join(stage,relative);await fs.mkdir(path.dirname(destination),{recursive:true});await fs.writeFile(destination,contents,{flag:'wx'});}
 for(const relative of files.keys()){
 const destination=path.join(root,relative);const missing:string[]=[];let dir=path.dirname(destination);while(dir!==root){try{await fs.lstat(dir);break;}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;missing.unshift(dir);dir=path.dirname(dir);}}
 for(const directory of missing){await fs.mkdir(directory);createdDirectories.push(directory);}
 await fs.copyFile(path.join(stage,relative),destination,fs.constants.COPYFILE_EXCL);created.push(destination);
 if(options.failAfter!==undefined&&created.length>=options.failAfter)throw new Error('GEN-INJECTED installation interrupted');
 }
 await generate(root);
 }catch(error){for(const file of created.reverse())await fs.unlink(file);for(const directory of createdDirectories.reverse())await fs.rmdir(directory).catch(()=>{});throw error;}
 finally{if(stage)await fs.rm(stage,{recursive:true,force:true});await lock.close();await fs.unlink(lockPath);}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const id=process.argv[2];if(!id)throw new Error('GEN-ARGS feature:create <id> [--title title]');const titleIndex=process.argv.indexOf('--title');const rootIndex=process.argv.indexOf('--root');
 try{await createFeature(id,{...(titleIndex>=0?{title:process.argv[titleIndex+1]}:{}),...(rootIndex>=0?{root:process.argv[rootIndex+1]}:{})});console.log(`Created feature ${id}`);}catch(error){console.error(error instanceof Error?error.message:'GEN-INTERNAL');process.exitCode=1;}
}
