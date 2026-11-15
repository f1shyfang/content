import { ipcRenderer } from 'electron';
import { z } from 'zod';
import { errorSchema } from '../shared/contracts/ipc';
import { isWire } from '../shared/contracts/wire';
import type { Result } from '../shared/types/ipc';

function failure(code:'INVALID_INPUT'|'LIMIT_EXCEEDED'|'UNAVAILABLE'|'TIMEOUT'|'INTERNAL'):Result<never> {
  const messages={INVALID_INPUT:'Invalid request',LIMIT_EXCEEDED:'Limit exceeded',UNAVAILABLE:'Transport unavailable',TIMEOUT:'Outcome unknown; refresh to reconcile',INTERNAL:'Operation failed'};
  return {ok:false,error:{code,message:messages[code],requestId:'transport'}};
}
export async function invoke<I,O>(channel:string,input:z.ZodType<I>,output:z.ZodType<O>,value:I):Promise<Result<O>> {
  if (!isWire(value)) return failure('LIMIT_EXCEEDED');
  if (!input.safeParse(value).success) return failure('INVALID_INPUT');
  let timer:ReturnType<typeof setTimeout>|undefined;
  try {
    const raw:unknown=await Promise.race([ipcRenderer.invoke(channel,value),new Promise(resolve=>{timer=setTimeout(()=>resolve(failure('TIMEOUT')),10000);})]);
    if (!isWire(raw,4*1024*1024+1024)) return failure('INTERNAL');
    const envelope=z.discriminatedUnion('ok',[
      z.strictObject({ok:z.literal(true),value:z.unknown()}),
      z.strictObject({ok:z.literal(false),error:errorSchema})
    ]).safeParse(raw);
    if (!envelope.success) return failure('INTERNAL');
    if (!envelope.data.ok) {
      const safe=z.enum(['Invalid request','Request forbidden','Entry not found','The document changed','Limit exceeded','Too many requests','Storage unavailable','Operation failed','Transport unavailable','Outcome unknown; refresh to reconcile']).safeParse(envelope.data.error.message);
      return safe.success?{ok:false,error:envelope.data.error}:failure('INTERNAL');
    }
    const parsed=output.safeParse(envelope.data.value);
    return parsed.success?{ok:true,value:parsed.data}:failure('INTERNAL');
  } catch {return failure('UNAVAILABLE');}
  finally {clearTimeout(timer);}
}
interface Subscription { callbacks:Set<(value:unknown)=>void>; receive:(_event:unknown,value:unknown)=>void; schema:z.ZodType }
const subscriptions=new Map<string,Subscription>();
export function subscribe<T>(channel:string,schema:z.ZodType<T>,listener:(value:T)=>void):()=>void {
  let subscription=subscriptions.get(channel);
  if (subscription && subscription.schema!==schema) throw new Error('Event schema mismatch');
  if (!subscription) {
    const callbacks=new Set<(value:unknown)=>void>();
    const receive=(_event:unknown,value:unknown)=>{
      if (!isWire(value)) return;
      const parsed=schema.safeParse(value);if (!parsed.success) return;
      for (const callback of [...callbacks]) {try {callback(parsed.data);} catch {/* One subscriber cannot interrupt another. */}}
    };
    subscription={callbacks,receive,schema};subscriptions.set(channel,subscription);ipcRenderer.on(channel,receive);
  }
  const callback=(value:unknown)=>{const parsed=schema.safeParse(value);if (parsed.success) listener(parsed.data);};
  subscription.callbacks.add(callback);
  let active=true;
  return ()=>{
    if (!active) return;active=false;
    const current=subscriptions.get(channel);if (!current) return;
    current.callbacks.delete(callback);
    if (!current.callbacks.size) {ipcRenderer.removeListener(channel,current.receive);subscriptions.delete(channel);}
  };
}
