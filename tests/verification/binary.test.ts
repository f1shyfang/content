import { it,expect } from 'vitest';
import { mkdtemp,writeFile,readFile,rm,access } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { installedElectronBinary } from '../../scripts/electron-binary';
it('resolves a missing installed binary without executing the download-triggering entrypoint',async()=>{
 const directory=await mkdtemp(path.join(os.tmpdir(),'dune-binary-readonly-'));
 try{
  const sentinel=path.join(directory,'installer-was-executed');
  await writeFile(path.join(directory,'index.js'),`require('node:fs').writeFileSync(${JSON.stringify(sentinel)},'unexpected');throw new Error('must not execute');`);
  const result=installedElectronBinary(directory);expect(result.startsWith(path.join(directory,'dist'))).toBe(true);
  await expect(access(sentinel)).rejects.toThrow();
  await writeFile(path.join(directory,'path.txt'),'installed-electron\n');
  expect(installedElectronBinary(directory)).toBe(path.join(directory,'dist/installed-electron'));
  expect(await readFile(path.join(directory,'path.txt'),'utf8')).toBe('installed-electron\n');
  await expect(access(sentinel)).rejects.toThrow();
 }finally{await rm(directory,{recursive:true,force:true});}
});
