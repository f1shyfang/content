import { ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { errorSchema } from '../../shared/contracts/ipc';
import { isWire } from '../../shared/contracts/wire';
import type { ErrorCode, Result } from '../../shared/types/ipc';
import type { WindowRegistry } from '../security/registry';

export interface CommandContext { readonly windowId?: number; isAuthorized: () => boolean }
export type Contract = {version: 1; commands: Record<string, {input: z.ZodType; output: z.ZodType}>; events: Record<string, z.ZodType>};
export type Handlers<C extends Contract> = {[K in keyof C['commands']]: (input: z.infer<C['commands'][K]['input']>, context: CommandContext) => Result<z.infer<C['commands'][K]['output']>> | Promise<Result<z.infer<C['commands'][K]['output']>>>};
const messages: Record<ErrorCode, string> = {
  INVALID_INPUT:'Invalid request', FORBIDDEN:'Request forbidden', NOT_FOUND:'Entry not found', CONFLICT:'The document changed',
  LIMIT_EXCEEDED:'Limit exceeded', BUSY:'Too many requests', STORE_UNAVAILABLE:'Storage unavailable', INTERNAL:'Operation failed',
  UNAVAILABLE:'Transport unavailable', TIMEOUT:'Outcome unknown; refresh to reconcile'
};
const names = /^[a-z][a-zA-Z0-9]*$/;
let registry: WindowRegistry | undefined;
let accepting = false;
let initialized = false;
let total = 0;
const outstanding = new Map<number, number>();
const channels = new Set<string>();
const eventSchemas = new Map<string, z.ZodType>();
const pending = new Set<Promise<unknown>>();
export function initializeIpc(windows: WindowRegistry): void {
  if (initialized) throw new Error('Duplicate IPC initialization');
  initialized = true; accepting = true; registry = windows;
}
export function registeredChannels(): ReadonlySet<string> { return new Set([...channels, ...eventSchemas.keys()]); }
function failure(code: ErrorCode, requestId: string): Result<never> { return {ok:false,error:{code,message:messages[code],requestId}}; }
export function registerFeature<C extends Contract>(id: string, contract: C, handlers: Handlers<C>): void {
  if (!initialized || !accepting || contract.version !== 1) throw new Error('IPC not initialized');
  const expected = Object.keys(contract.commands).sort();
  if (JSON.stringify(Object.keys(handlers).sort()) !== JSON.stringify(expected)) throw new Error('Handler contract mismatch');
  for (const name of [...expected, ...Object.keys(contract.events)]) if (!names.test(name)) throw new Error('Invalid capability name');
  for (const [name, schema] of Object.entries(contract.events)) {
    const channel = `feature:${id}:v1:event:${name}`;
    if (eventSchemas.has(channel)) throw new Error('Duplicate event channel');
    eventSchemas.set(channel,schema);
  }
  for (const name of expected) {
    const definition = contract.commands[name];
    const handler = handlers[name];
    if (!definition || !handler) throw new Error('Missing command handler');
    const channel = `feature:${id}:v1:command:${name}`;
    if (channels.has(channel)) throw new Error('Duplicate command channel');
    channels.add(channel);
    ipcMain.handle(channel, (event, input: unknown) => {
      const requestId = randomUUID();
      if (!accepting || !registry?.authorize(event, channel)) return failure('FORBIDDEN',requestId);
      if (!isWire(input)) return failure('LIMIT_EXCEEDED',requestId);
      const parsed = definition.input.safeParse(input);
      if (!parsed.success) return failure('INVALID_INPUT',requestId);
      const count = outstanding.get(event.sender.id) ?? 0;
      if (count >= 32 || total >= 256) return failure('BUSY',requestId);
      outstanding.set(event.sender.id,count+1); total++;
      const started = Date.now();
      const isAuthorized = registry?.guard(event,channel) ?? (()=>false);
      const task = Promise.resolve().then(async () => {
        if (!isAuthorized()) return failure('FORBIDDEN',requestId);
        try {
          const raw: unknown = await handler(parsed.data,{isAuthorized, windowId: event.sender.id});
          if (!isAuthorized()) return failure('FORBIDDEN',requestId);
          if (!isWire(raw, 4*1024*1024+1024)) return failure('INTERNAL',requestId);
          const envelope = z.discriminatedUnion('ok',[
            z.strictObject({ok:z.literal(true),value:definition.output}),
            z.strictObject({ok:z.literal(false),error:errorSchema})
          ]).safeParse(raw);
          if (!envelope.success) return failure('INTERNAL',requestId);
          if (!envelope.data.ok) {
            const code = envelope.data.error.code;
            return failure(code === 'UNAVAILABLE' || code === 'TIMEOUT' ? 'INTERNAL' : code,requestId);
          }
          return {ok:true as const,value:envelope.data.value};
        } catch { return failure('INTERNAL',requestId); }
      }).then(result => {
        console.info(JSON.stringify({operation:channel,code:result.ok?'OK':result.error.code,duration:Date.now()-started,requestId}));
        return result;
      }).finally(() => {
        const remaining = (outstanding.get(event.sender.id) ?? 1)-1;
        if (remaining) outstanding.set(event.sender.id,remaining); else outstanding.delete(event.sender.id);
        total--; pending.delete(task);
      });
      pending.add(task);return task;
    });
  }
}
export function publishFeature(id: string, event: string, schema: z.ZodType, value: unknown): void {
  const channel = `feature:${id}:v1:event:${event}`;
  if (!accepting || eventSchemas.get(channel) !== schema || !isWire(value)) return;
  const parsed = schema.safeParse(value);
  if (parsed.success) registry?.deliver(channel,parsed.data);
}
export async function disposeIpc(): Promise<void> {
  accepting = false;
  await Promise.allSettled([...pending]);
  for (const channel of channels) ipcMain.removeHandler(channel);
  channels.clear();eventSchemas.clear();outstanding.clear();registry?.dispose();registry=undefined;
}
