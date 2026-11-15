import { describe,it,expect,vi,beforeAll,afterAll } from 'vitest';
import { z } from 'zod';
const mocks=vi.hoisted(()=>({handlers:new Map<string,(...args:unknown[])=>unknown>()}));
vi.mock('electron',()=>({ipcMain:{handle:(channel:string,handler:(...args:unknown[])=>unknown)=>mocks.handlers.set(channel,handler),removeHandler:(channel:string)=>mocks.handlers.delete(channel)}}));
import { WindowRegistry } from '../../../src/electron-main/security/registry';
import { initializeIpc,registerFeature,publishFeature,disposeIpc } from '../../../src/electron-main/ipc/public';
const registry=new WindowRegistry();
const allowed=vi.spyOn(registry,'authorize').mockReturnValue(true);
const deliver=vi.spyOn(registry,'deliver').mockImplementation(()=>undefined);
const contract={version:1 as const,commands:{status:{input:z.strictObject({text:z.string().max(20)}),output:z.strictObject({status:z.literal('ready')})}},events:{changed:z.strictObject({revision:z.number().int().nonnegative()})}};
let calls=0;
const event={sender:{id:1},senderFrame:{}};
const channel='feature:probe:v1:command:status';
const call=(input:unknown)=>mocks.handlers.get(channel)?.(event,input);
beforeAll(()=>{initializeIpc(registry);registerFeature('probe',contract,{status:()=>{calls++;return {ok:true,value:{status:'ready'}};}});});
afterAll(async()=>{await disposeIpc();});
describe('Main production IPC adapter',()=>{
 it('accepts a strict authorized request',async()=>{expect(await call({text:'hi'})).toEqual({ok:true,value:{status:'ready'}});});
 it('rejects unauthorized input before owner invocation',async()=>{const before=calls;allowed.mockReturnValueOnce(false);expect(await call({text:'hi'})).toMatchObject({ok:false,error:{code:'FORBIDDEN'}});expect(calls).toBe(before);});
 it('rejects extra keys, malformed data, depth, size and oversized collections',async()=>{
  const before=calls;
  expect(await call({text:'hi',path:'/secret'})).toMatchObject({error:{code:'INVALID_INPUT'}});
  expect(await call({text:3})).toMatchObject({error:{code:'INVALID_INPUT'}});
  expect(await call({text:'x'.repeat(131073)})).toMatchObject({error:{code:'LIMIT_EXCEEDED'}});
  expect(await call(Array(32769).fill(null))).toMatchObject({error:{code:'LIMIT_EXCEEDED'}});
  expect(await call([[[[[[[[[null]]]]]]]]])).toMatchObject({error:{code:'LIMIT_EXCEEDED'}});
  expect(calls).toBe(before);
 });
 it('rechecks authority immediately before dispatch',async()=>{const before=calls;allowed.mockReturnValueOnce(true).mockReturnValueOnce(false);expect(await call({text:'hi'})).toMatchObject({error:{code:'FORBIDDEN'}});expect(calls).toBe(before);});
 it('rejects duplicate initialization and channel registration',()=>{expect(()=>initializeIpc(registry)).toThrow('Duplicate');expect(()=>registerFeature('probe',contract,{status:()=>({ok:true,value:{status:'ready'}})})).toThrow('Duplicate');});
 it('publishes only a registered validated data event',()=>{publishFeature('probe','changed',contract.events.changed,{revision:1});expect(deliver).toHaveBeenCalledWith('feature:probe:v1:event:changed',{revision:1});const count=deliver.mock.calls.length;publishFeature('probe','changed',contract.events.changed,{revision:'secret'});publishFeature('probe','changed',z.unknown(),{revision:2});expect(deliver.mock.calls.length).toBe(count);});
 it('sanitizes thrown messages and output without leaking private paths',async()=>{
  registerFeature('bad',contract,{status:()=>{throw new Error('/private/userData document contents');}});
  const result=await mocks.handlers.get('feature:bad:v1:command:status')?.(event,{text:'hi'});
  expect(result).toMatchObject({ok:false,error:{code:'INTERNAL',message:'Operation failed'}});expect(JSON.stringify(result)).not.toContain('/private');
  registerFeature('wrong',contract,{status:()=>({ok:true,value:{status:'ready',secret:'/private'}})});
  expect(await mocks.handlers.get('feature:wrong:v1:command:status')?.(event,{text:'hi'})).toMatchObject({error:{code:'INTERNAL'}});
 });
 it('bounds admission at 32 per sender, and drains admitted work',async()=>{
  let resolve:()=>void=()=>undefined;
  const blocked=new Promise<void>(done=>{resolve=done;});
  registerFeature('slow',contract,{status:async()=>{await blocked;return {ok:true,value:{status:'ready'}};}});
  const invoke=mocks.handlers.get('feature:slow:v1:command:status');
  const promises=Array.from({length:32},()=>invoke?.(event,{text:'hi'}));
  expect(await invoke?.(event,{text:'hi'})).toMatchObject({error:{code:'BUSY'}});
  resolve();await Promise.all(promises);
 });
});
