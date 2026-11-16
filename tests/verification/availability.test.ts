import { describe,it,expect } from 'vitest';
import { mkdtemp,writeFile,chmod,rm,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { classifyFailure,prerequisites,runElectron } from '../../scripts/electron-harness';
import { exitCode,verify } from '../../scripts/verify';
describe('verification availability and evidence',()=>{
 it('keeps assertion failures distinct from unavailable infrastructure',()=>{
  expect(classifyFailure(new Error('AssertionError: wrong value'))).toBe('FAIL');
  expect(classifyFailure(new Error('UNAVAILABLE: display missing'))).toBe('UNAVAILABLE');
  expect(classifyFailure(new Error('spawn EACCES'))).toBe('UNAVAILABLE');
  expect(exitCode([{name:'missing',status:'UNAVAILABLE',detail:''}])).toBe(2);
  expect(exitCode([{name:'bad',status:'FAIL',detail:''},{name:'missing',status:'UNAVAILABLE',detail:''}])).toBe(1);
 });
 it('detects missing and nonexecutable Electron binaries without attempting launch',async()=>{
  const directory=await mkdtemp(path.join(tmpdir(),'dune-prerequisites-'));
  try{
   await expect(prerequisites(path.join(directory,'absent'))).rejects.toThrow('UNAVAILABLE');
   const binary=path.join(directory,'electron');await writeFile(binary,'#!/bin/sh\nexit 0\n');await chmod(binary,0o600);
   await expect(prerequisites(binary)).rejects.toThrow('UNAVAILABLE');
  }finally{await rm(directory,{recursive:true,force:true});}
 });
 it('records unavailable evidence and never calls the scenario when display is missing',async()=>{
  if(process.platform!=='linux')return;
  const display=process.env.DISPLAY;const wayland=process.env.WAYLAND_DISPLAY;
  delete process.env.DISPLAY;delete process.env.WAYLAND_DISPLAY;let called=false;
  try{
   const result=await runElectron('missing-display',async()=>{called=true;return {};});
   expect(result.status).toBe('UNAVAILABLE');expect(called).toBe(false);
   const report=JSON.parse(await readFile(result.path!,'utf8'));expect(report.status).toBe('UNAVAILABLE');expect(report.assertions).toEqual([]);expect(report.runtime).toBeUndefined();
  }finally{if(display===undefined)delete process.env.DISPLAY;else process.env.DISPLAY=display;if(wayland===undefined)delete process.env.WAYLAND_DISPLAY;else process.env.WAYLAND_DISPLAY=wayland;}
 });
 it('actual CLI emits JSON and exit 2 when display is missing',()=>{
  if(process.platform!=='linux')return;
  const child=spawnSync(process.execPath,['--import','tsx','scripts/verify.ts','electron','--json'],{env:{...process.env,DISPLAY:'',WAYLAND_DISPLAY:''},encoding:'utf8',timeout:15000});
  expect(child.error).toBeUndefined();expect(child.status,child.stdout+child.stderr).toBe(2);
  const report=JSON.parse(child.stdout);expect(report.checks).toContainEqual(expect.objectContaining({status:'UNAVAILABLE'}));
 },17000);
 it('actual CLI reports unavailable for missing and nonexecutable selected binaries',async()=>{
  const directory=await mkdtemp(path.join(tmpdir(),'dune-cli-binary-'));
  try{
   const blocked=path.join(directory,'blocked');await writeFile(blocked,'#!/bin/sh\nexit 0\n');await chmod(blocked,0o600);
   for(const executable of [path.join(directory,'absent'),blocked]){
    const child=spawnSync(process.execPath,['--import','tsx','scripts/verify.ts','electron','--json',`--executable=${executable}`],{env:{...process.env,DISPLAY:process.env.DISPLAY||':fixture'},encoding:'utf8',timeout:15000});
    expect(child.error).toBeUndefined();expect(child.status,child.stdout+child.stderr).toBe(2);
    expect(JSON.parse(child.stdout).checks).toContainEqual(expect.objectContaining({status:'UNAVAILABLE',detail:expect.stringContaining('Electron executable cannot run')}));
   }
  }finally{await rm(directory,{recursive:true,force:true});}
 },35000);
 it('invalid CLI commands fail honestly',async()=>{const result=await verify(['not-a-command']);expect(exitCode(result.checks)).toBe(1);});
});
