import { z } from 'zod';
export const statusInput = z.null();
export const statusOutput = z.strictObject({status:z.literal('ready')});
export const errorSchema = z.strictObject({code:z.enum(['INVALID_INPUT','FORBIDDEN','NOT_FOUND','CONFLICT','LIMIT_EXCEEDED','BUSY','STORE_UNAVAILABLE','INTERNAL','UNAVAILABLE','TIMEOUT']),message:z.string().max(128),requestId:z.string().max(80)});
export function resultSchema<T extends z.ZodType>(schema:T) {return z.discriminatedUnion('ok',[z.strictObject({ok:z.literal(true),value:schema}),z.strictObject({ok:z.literal(false),error:errorSchema})]);}
export function defineContract<T extends {version:1;commands:Record<string,{input:z.ZodType;output:z.ZodType}>;events:Record<string,z.ZodType>}>(contract:T):T{return contract;}
