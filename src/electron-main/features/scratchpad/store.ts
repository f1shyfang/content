import { randomUUID } from 'node:crypto';
import { isWire } from '../../../shared/contracts/wire';
import { persisted } from '../../../shared/schemas/scratchpad';
import type { input,output } from 'zod';
import type { contract } from '../../../shared/contracts/scratchpad/contract';
import type { ErrorCode,Result } from '../../../shared/types/ipc';
import { ResourceWriteError } from '../../persistence/public';
import type { ResourceHandle } from '../../persistence/public';
import type { CommandContext } from '../../ipc/public';
type Snapshot=output<typeof contract.commands.list.output>;
type Entry=Snapshot['entries'][number];
const claimed=new WeakSet<ResourceHandle<'scratchpad.entries'>>();
const maxBytes=4*1024*1024;
function failure(code:ErrorCode):Result<never>{return {ok:false,error:{code,message:'Operation unavailable',requestId:'owner'}};}
export async function createStore(handle:ResourceHandle<'scratchpad.entries'>,publish:(event:string,value:unknown)=>void){
 if(claimed.has(handle))throw new Error('Duplicate scratchpad owner');claimed.add(handle);
 let state:Snapshot={revision:0,entries:[]};let available=true;let accepting=true;let pending=0;let tail=Promise.resolve();
 try{const text=await handle.read();if(text!==null){if(Buffer.byteLength(text,'utf8')>maxBytes)throw new Error('Quota');const raw:unknown=JSON.parse(text);if(!isWire(raw,maxBytes))throw new Error('Invalid wire data');if(!raw||typeof raw!=='object'||!('entries' in raw)||!Array.isArray(raw.entries)||raw.entries.length>1000)throw new Error('Invalid collection');const parsed=persisted.safeParse(raw);if(!parsed.success)throw new Error('Invalid store');state={revision:parsed.data.revision,entries:parsed.data.entries};}}catch{available=false;}
 function enqueue<T>(context:CommandContext,operation:()=>Promise<Result<T>>|Result<T>):Promise<Result<T>>{
  if(!accepting)return Promise.resolve(failure('STORE_UNAVAILABLE'));
  if(pending>=256)return Promise.resolve(failure('BUSY'));
  pending++;
  const task=tail.then(async()=>{if(!context.isAuthorized())return failure('FORBIDDEN');if(!available)return failure('STORE_UNAVAILABLE');try{return await operation();}catch{return failure('INTERNAL');}});
  tail=task.then(()=>{pending--;},()=>{pending--;});return task;
 }
 async function commit(entries:Entry[]):Promise<Result<Snapshot>>{
  if(state.revision>=Number.MAX_SAFE_INTEGER)return failure('LIMIT_EXCEEDED');
  const candidate={schemaVersion:1,revision:state.revision+1,entries};
  const parsed=persisted.safeParse(candidate);if(!parsed.success)return failure('LIMIT_EXCEEDED');
  const encoded=JSON.stringify(parsed.data);if(Buffer.byteLength(encoded,'utf8')>maxBytes)return failure('LIMIT_EXCEEDED');
  try{await handle.replace(encoded);}catch(error){if(!(error instanceof ResourceWriteError)||error.committed)available=false;return failure('STORE_UNAVAILABLE');}
  state={revision:parsed.data.revision,entries:parsed.data.entries};
  // Delivery failure cannot undo a committed value. Snapshot reads remain authoritative.
  try{publish('changed',{revision:state.revision});}catch{}
  return {ok:true,value:structuredClone(state)};
 }
 function revision(expected:number):Result<never>|undefined{return expected!==state.revision?failure('CONFLICT'):undefined;}
 return {
  list(_input:null,context:CommandContext){return enqueue<Snapshot>(context,()=>({ok:true,value:structuredClone(state)}));},
  create(input:input<typeof contract.commands.create.input>,context:CommandContext){return enqueue<output<typeof contract.commands.create.output>>(context,async()=>{
   const stale=revision(input.expectedRevision);if(stale)return stale;if(state.entries.length>=1000)return failure('LIMIT_EXCEEDED');
   const entry={id:randomUUID(),text:input.text};const result=await commit([...state.entries,entry]);return result.ok?{ok:true,value:{revision:result.value.revision,entry}}:result;
  });},
  update(input:input<typeof contract.commands.update.input>,context:CommandContext){return enqueue<output<typeof contract.commands.update.output>>(context,async()=>{
   const stale=revision(input.expectedRevision);if(stale)return stale;const index=state.entries.findIndex(entry=>entry.id===input.id);if(index<0)return failure('NOT_FOUND');
   const entry={id:input.id,text:input.text};const entries=state.entries.slice();entries[index]=entry;const result=await commit(entries);return result.ok?{ok:true,value:{revision:result.value.revision,entry}}:result;
  });},
  remove(input:input<typeof contract.commands.remove.input>,context:CommandContext){return enqueue<output<typeof contract.commands.remove.output>>(context,async()=>{
   const stale=revision(input.expectedRevision);if(stale)return stale;if(!state.entries.some(entry=>entry.id===input.id))return failure('NOT_FOUND');
   const result=await commit(state.entries.filter(entry=>entry.id!==input.id));return result.ok?{ok:true,value:{revision:result.value.revision,id:input.id}}:result;
  });},
  async dispose(){accepting=false;await tail;}
 };
}
export type ScratchpadStore=Awaited<ReturnType<typeof createStore>>;
