import { describe,it,expect,vi,afterEach } from 'vitest';
import { z } from 'zod';
const mocks=vi.hoisted(()=>({invoke:vi.fn(),on:vi.fn(),removeListener:vi.fn()}));
vi.mock('electron',()=>({ipcRenderer:mocks}));
import { invoke,subscribe } from '../../../../src/electron-preload/transport';
afterEach(()=>{vi.useRealTimers();vi.clearAllMocks();});
describe('Preload production transport',()=>{
 it('returns a validated named result',async()=>{mocks.invoke.mockResolvedValueOnce({ok:true,value:{revision:1}});expect(await invoke('literal',z.null(),z.strictObject({revision:z.number()}),null)).toEqual({ok:true,value:{revision:1}});expect(mocks.invoke).toHaveBeenCalledOnce();});
 it('rejects malformed input without dispatch',async()=>{expect(await invoke('literal',z.null(),z.null(),undefined)).toMatchObject({error:{code:'LIMIT_EXCEEDED'}});expect(mocks.invoke).not.toHaveBeenCalled();});
 it('never exposes invalid output or internal message text',async()=>{mocks.invoke.mockResolvedValueOnce({ok:true,value:{revision:'secret'}});expect(await invoke('literal',z.null(),z.strictObject({revision:z.number()}),null)).toMatchObject({error:{code:'INTERNAL'}});mocks.invoke.mockResolvedValueOnce({ok:false,error:{code:'INTERNAL',message:'/private/path',requestId:'x'}});expect(await invoke('literal',z.null(),z.null(),null)).toMatchObject({error:{message:'Operation failed'}});});
 it('times out at ten seconds without retry or cancellation',async()=>{vi.useFakeTimers();let complete:(value:unknown)=>void=()=>undefined;mocks.invoke.mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));const pending=invoke('literal',z.null(),z.null(),null);await vi.advanceTimersByTimeAsync(10000);expect(await pending).toMatchObject({error:{code:'TIMEOUT'}});expect(mocks.invoke).toHaveBeenCalledOnce();complete({ok:true,value:null});expect(vi.getTimerCount()).toBe(0);});
 it('cleans the timer on transport rejection',async()=>{vi.useFakeTimers();mocks.invoke.mockRejectedValueOnce(new Error('/private/path'));expect(await invoke('literal',z.null(),z.null(),null)).toMatchObject({error:{code:'UNAVAILABLE'}});expect(vi.getTimerCount()).toBe(0);});
 it('multiplexes one listener, validates hints and isolates callback failures',()=>{
  const schema=z.strictObject({revision:z.number()});const second=vi.fn();
  const off=subscribe('changed',schema,()=>{throw new Error('subscriber');});const offSecond=subscribe('changed',schema,second);
  expect(mocks.on).toHaveBeenCalledOnce();const receive=mocks.on.mock.calls[0]?.[1];
  receive({sender:'must not cross'},{revision:2});expect(second).toHaveBeenCalledWith({revision:2});
  receive(null,{revision:2,extra:'secret'});expect(second).toHaveBeenCalledOnce();
  off();off();expect(mocks.removeListener).not.toHaveBeenCalled();offSecond();expect(mocks.removeListener).toHaveBeenCalledOnce();
 });
});
