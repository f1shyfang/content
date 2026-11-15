import type { Desktop } from '../../../shared/types/desktop.generated';
import type { ErrorCode } from '../../../shared/types/ipc';
export type ScratchpadApi=Desktop['scratchpad'];
type Snapshot=Extract<Awaited<ReturnType<ScratchpadApi['list']>>,{ok:true}>['value'];
export type ScratchpadState={snapshot:Snapshot|null;loading:boolean;busy:boolean;uncertain:boolean;error:ErrorCode|null;message:string};
const uncertainCodes=new Set<ErrorCode>(['TIMEOUT','UNAVAILABLE','INTERNAL','STORE_UNAVAILABLE']);
export function createScratchpadSession(api:ScratchpadApi){
 let state:ScratchpadState={snapshot:null,loading:true,busy:false,uncertain:false,error:null,message:''};
 let highest=0,dirty=false,disposed=false,started=false;let running:Promise<void>|null=null;let unsubscribe:(()=>void)|null=null;
 const listeners=new Set<()=>void>();
 const update=(patch:Partial<ScratchpadState>)=>{if(disposed)return;state={...state,...patch};for(const listener of listeners)listener();};
 function refresh():Promise<void>{
  if(disposed)return Promise.resolve();dirty=true;if(running)return running;
  running=Promise.resolve().then(async()=>{
   while(dirty&&!disposed){dirty=false;let result:Awaited<ReturnType<ScratchpadApi['list']>>;
    try{result=await api.list();}catch{update({loading:false,error:'UNAVAILABLE',message:'Could not read your entries. Retry to reconcile.'});break;}
    if(disposed)return;
    if(!result.ok){update({loading:false,error:result.error.code,message:'Could not read your entries. Retry to reconcile.'});break;}
    if(result.value.revision<highest||result.value.revision<(state.snapshot?.revision??0)){dirty=true;continue;}
    highest=result.value.revision;update({snapshot:result.value,loading:false,uncertain:false,error:null,message:state.error==='CONFLICT'?'Another window changed these entries. Your draft is preserved. Review it and save again.':state.message});
   }
  }).finally(()=>{running=null;if(dirty&&!disposed)void refresh();});
  return running;
 }
 async function mutate(operation:()=>Promise<{ok:true;value:{revision:number}}|{ok:false;error:{code:ErrorCode}}>):Promise<boolean>{
  if(state.busy||state.loading||state.uncertain||state.error==='STORE_UNAVAILABLE'||!state.snapshot)return false;
  update({busy:true,error:null,message:''});
  try{
   const result=await operation();if(disposed)return false;
   if(result.ok){highest=Math.max(highest,result.value.revision);update({message:'Saved.'});await refresh();return true;}
   const uncertain=uncertainCodes.has(result.error.code);
   update({error:result.error.code,uncertain,message:uncertain?'The save outcome is uncertain. Your draft is preserved while entries are refreshed.':result.error.code==='CONFLICT'?'Another window changed these entries. Your draft is preserved. Review it and save again.':result.error.code==='NOT_FOUND'?'This entry was removed in another window. Your draft is preserved.':'The change could not be saved. Your draft is preserved.'});
   if(uncertain||result.error.code==='CONFLICT'||result.error.code==='NOT_FOUND')await refresh();return false;
  }catch{update({error:'UNAVAILABLE',uncertain:true,message:'The save outcome is uncertain. Retry reconciliation before saving again.'});await refresh();return false;}
  finally{update({busy:false});}
 }
 return {
  getSnapshot:()=>state,
  subscribe(listener:()=>void){listeners.add(listener);return ()=>listeners.delete(listener);},
  start(){if(started)throw new Error('Scratchpad session already started');started=true;
   unsubscribe=api.onChanged(({revision})=>{if(revision>highest){highest=revision;void refresh();}});void refresh();},
  refresh,
  getRevision:()=>state.snapshot?.revision??null,
  save(text:string,id:string|null,draftRevision:number|null=null){const expectedRevision=draftRevision??state.snapshot?.revision??0;return mutate(()=>id?api.update({id,text,expectedRevision}):api.create({text,expectedRevision}));},
  remove(id:string){const expectedRevision=state.snapshot?.revision??0;return mutate(()=>api.remove({id,expectedRevision}));},
  dispose(){if(disposed)return;disposed=true;unsubscribe?.();unsubscribe=null;listeners.clear();}
 };
}
