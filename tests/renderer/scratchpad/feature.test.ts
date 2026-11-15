import { describe,it,expect } from 'vitest';
import { createScratchpadSession } from '../../../src/electron-renderer/features/scratchpad/session';
import type { ScratchpadApi } from '../../../src/electron-renderer/features/scratchpad/session';
const entry={id:'00000000-0000-4000-8000-000000000001',text:'original'};
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};}
const tick=()=>new Promise<void>(resolve=>queueMicrotask(resolve));
function fake(){
 const lists:Array<ReturnType<typeof deferred<Awaited<ReturnType<ScratchpadApi['list']>>>>>=[];let listener:((hint:{revision:number})=>void)|null=null;let subscriptions=0,unsubscribes=0,writes=0;const expectedRevisions:number[]=[];
 const api:ScratchpadApi={
  list(){const read=deferred<Awaited<ReturnType<ScratchpadApi['list']>>>();lists.push(read);return read.promise;},
  async create(){writes++;return {ok:false,error:{code:'TIMEOUT',message:'Timed out',requestId:'test'}};},
  async update(input){writes++;expectedRevisions.push(input.expectedRevision);return {ok:false,error:{code:'CONFLICT',message:'Conflict',requestId:'test'}};},
  async remove(){writes++;return {ok:true,value:{revision:2,id:entry.id}};},
  onChanged(callback){subscriptions++;listener=callback;let active=true;return ()=>{if(active){active=false;unsubscribes++;listener=null;}};}
 };
 return {api,lists,hint:(revision:number)=>listener?.({revision}),stats:()=>({subscriptions,unsubscribes,writes,expectedRevisions})};
}
describe('scratchpad reconciliation',()=>{
 it('subscribes before initial read and rejects a snapshot behind a hint',async()=>{
  const fixture=fake(),session=createScratchpadSession(fixture.api);session.start();expect(fixture.stats().subscriptions).toBe(1);await tick();expect(fixture.lists).toHaveLength(1);
  fixture.hint(2);fixture.hint(2);fixture.lists[0]!.resolve({ok:true,value:{revision:0,entries:[]}});await tick();await tick();expect(session.getSnapshot().snapshot).toBeNull();expect(fixture.lists).toHaveLength(2);
  fixture.lists[1]!.resolve({ok:true,value:{revision:2,entries:[entry]}});await tick();await tick();expect(session.getSnapshot().snapshot?.revision).toBe(2);expect(fixture.stats().subscriptions).toBe(1);session.dispose();session.dispose();expect(fixture.stats().unsubscribes).toBe(1);
 });
 it('does not retry a timed-out create and blocks mutations until list reconciliation',async()=>{
  const fixture=fake(),session=createScratchpadSession(fixture.api);session.start();await tick();fixture.lists[0]!.resolve({ok:true,value:{revision:0,entries:[]}});await tick();await tick();
  const saving=session.save('draft',null);await tick();await tick();expect(session.getSnapshot().uncertain).toBe(true);expect(await session.save('duplicate',null)).toBe(false);expect(fixture.stats().writes).toBe(1);
  fixture.lists[1]!.resolve({ok:true,value:{revision:1,entries:[{...entry,text:'draft'}]}});expect(await saving).toBe(false);expect(session.getSnapshot().uncertain).toBe(false);expect(session.getSnapshot().snapshot?.entries[0]?.text).toBe('draft');expect(fixture.stats().writes).toBe(1);session.dispose();
 });
 it('conflict refreshes without resubmitting the draft',async()=>{
  const fixture=fake(),session=createScratchpadSession(fixture.api);session.start();await tick();fixture.lists[0]!.resolve({ok:true,value:{revision:1,entries:[entry]}});await tick();await tick();
  fixture.hint(2);await tick();fixture.lists[1]!.resolve({ok:true,value:{revision:2,entries:[{...entry,text:'other window'}]}});await tick();await tick();
  const saving=session.save('unsaved draft',entry.id,1);await tick();await tick();expect(fixture.stats().expectedRevisions).toEqual([1]);fixture.lists[2]!.resolve({ok:true,value:{revision:2,entries:[{...entry,text:'other window'}]}});expect(await saving).toBe(false);expect(session.getSnapshot().message).toContain('draft is preserved');expect(fixture.stats().writes).toBe(1);session.dispose();
 });
 it('unmount drops pending replies and removes its one event subscription',async()=>{
  const fixture=fake(),session=createScratchpadSession(fixture.api);session.start();await tick();session.dispose();fixture.lists[0]!.resolve({ok:true,value:{revision:4,entries:[entry]}});await tick();expect(session.getSnapshot().snapshot).toBeNull();expect(fixture.stats().unsubscribes).toBe(1);
 });
});
