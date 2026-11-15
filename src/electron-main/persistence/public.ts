import path from 'node:path';
import { createFixedHandle } from './executor';
export { ResourceWriteError } from './errors';
import { resourceHandleBrand } from './types';
import type { ResourceHandle } from './types';
export type { ResourceHandle } from './types';
const bound=new Set<string>();
/** Composition-only factory; names and destinations are generated from ownership declarations. */
export function createResourceHandle<Resource extends string>(dataDirectory:string,resource:Resource):ResourceHandle<Resource> {
 const match=/^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\.([a-z][a-zA-Z0-9]*)$/.exec(resource);
 if(!match||!path.isAbsolute(dataDirectory))throw new Error('Invalid fixed resource');
 const directory=path.join(path.resolve(dataDirectory),'resources',match[1]!);const basename=`${match[2]!}.json`;const key=path.join(directory,basename);
 if(bound.has(key))throw new Error('Duplicate resource handle');bound.add(key);
 return {[resourceHandleBrand]:{resource,invariant:(value:Resource)=>value},...createFixedHandle(directory,basename)};
}
