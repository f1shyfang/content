import type { ResourceHandle } from '../../persistence/public';
import { createStore } from './store';
import { createHandlers } from './handlers';
export async function createFeature(deps:{entries:ResourceHandle<'scratchpad.entries'>;publish:(event:string,value:unknown)=>void}){
 const store=await createStore(deps.entries,deps.publish);
 return {handlers:createHandlers(store),dispose:store.dispose};
}
