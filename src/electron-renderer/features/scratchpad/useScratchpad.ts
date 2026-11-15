import { useEffect,useMemo,useSyncExternalStore } from 'react';
import { createScratchpadSession } from './session';
import type { ScratchpadApi } from './session';
export function useScratchpad(api:ScratchpadApi){
 const session=useMemo(()=>createScratchpadSession(api),[api]);
 const state=useSyncExternalStore(session.subscribe,session.getSnapshot);
 useEffect(()=>{session.start();const focus=()=>{void session.refresh();};addEventListener('focus',focus);return ()=>{removeEventListener('focus',focus);session.dispose();};},[session]);
 return {...state,save:session.save,remove:session.remove,refresh:session.refresh,getRevision:session.getRevision};
}
