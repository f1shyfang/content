/** Bound JSON work before invoking schema parsers. No platform ambient APIs. */
export function isWire(value:unknown,maxBytes=131072):boolean {
 let bytes=0,nodes=0;const seen=new Set<object>();
 function stringBytes(text:string):number {
  let count=2;
  for(let i=0;i<text.length;i++){
   const c=text.charCodeAt(i);
   if(c===34||c===92)count+=2;
   else if(c===8||c===9||c===10||c===12||c===13)count+=2;
   else if(c<32)count+=6;
   else if(c<128)count++;
   else if(c<2048)count+=2;
   else if(c>=0xd800&&c<=0xdbff){const next=text.charCodeAt(i+1);if(next>=0xdc00&&next<=0xdfff){count+=4;i++;}else count+=6;}
   else if(c>=0xdc00&&c<=0xdfff)count+=6;
   else count+=3;
   if(count>maxBytes)return count;
  }return count;
 }
 function visit(item:unknown,depth:number):boolean {
  if(depth>8||++nodes>32768)return false;
  if(item===null){bytes+=4;return bytes<=maxBytes;}
  if(typeof item==='boolean'){bytes+=item?4:5;return bytes<=maxBytes;}
  if(typeof item==='number'){if(!Number.isFinite(item))return false;bytes+=String(item).length;return bytes<=maxBytes;}
  if(typeof item==='string'){if(item.length>maxBytes)return false;bytes+=stringBytes(item);return bytes<=maxBytes;}
  if(typeof item!=='object'||seen.has(item))return false;
  seen.add(item);bytes+=2;
  if(Array.isArray(item)){if(item.length>32768)return false;bytes+=Math.max(0,item.length-1);for(const child of item)if(!visit(child,depth+1))return false;}
  else {
   if(Object.getPrototypeOf(item)!==Object.prototype&&Object.getPrototypeOf(item)!==null)return false;
   const keys=Object.keys(item);if(keys.length>32768)return false;bytes+=Math.max(0,keys.length-1);
   for(const key of keys){const descriptor=Object.getOwnPropertyDescriptor(item,key);if(!descriptor||!('value' in descriptor))return false;bytes+=stringBytes(key)+1;if(!visit(descriptor.value,depth+1))return false;}
   if(Object.getOwnPropertySymbols(item).length)return false;
  }return bytes<=maxBytes;
 }
 return visit(value,0);
}
