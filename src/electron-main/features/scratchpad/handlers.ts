import type { contract } from '../../../shared/contracts/scratchpad/contract';
import type { Handlers } from '../../ipc/public';
export function createHandlers(store:Handlers<typeof contract>){
 return {list:store.list,create:store.create,update:store.update,remove:store.remove} satisfies Handlers<typeof contract>;
}
