import { z } from 'zod';
function utf8Length(text:string):number {let bytes=0;for(let i=0;i<text.length;i++){const code=text.charCodeAt(i);if(code<128)bytes++;else if(code<2048)bytes+=2;else if(code>=0xd800&&code<=0xdbff&&text.charCodeAt(i+1)>=0xdc00&&text.charCodeAt(i+1)<=0xdfff){bytes+=4;i++;}else bytes+=3;}return bytes;}
export const revision=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const id=z.string().uuid();
export const text=z.string().min(1).max(16384).refine(value=>utf8Length(value)<=16384);
export const entry=z.strictObject({id,text});
export const snapshot=z.strictObject({revision,entries:z.array(entry).max(1000)});
export const listInput=z.null();
export const createInput=z.strictObject({text,expectedRevision:revision});
export const updateInput=z.strictObject({id,text,expectedRevision:revision});
export const removeInput=z.strictObject({id,expectedRevision:revision});
export const mutationOutput=z.strictObject({revision,entry});
export const removeOutput=z.strictObject({revision,id});
export const changed=z.strictObject({revision});
export const persisted=z.strictObject({schemaVersion:z.literal(1),revision,entries:z.array(entry).max(1000)}).refine(value=>new Set(value.entries.map(item=>item.id)).size===value.entries.length);
