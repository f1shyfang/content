import { session } from 'electron';
import type { Session } from 'electron';
import { readFile, realpath, lstat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { isDocument } from './documents';
export const PRODUCTION_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; media-src blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'";
const assetSchema = z.record(z.strictObject({file:z.string(),mime:z.enum(['text/html','text/javascript','text/css','image/png','image/svg+xml','image/jpeg','font/woff2'])}));
type Assets = z.infer<typeof assetSchema>;
export function assetKey(raw: string, method: string, assets: Assets): string | undefined {
  if (!['GET','HEAD'].includes(method) || /[%\\]/.test(raw) || /\/(?:\.{1,2})(?:\/|$)/.test(raw)) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'app:' || url.hostname !== 'desktop' || url.username || url.password || url.port || url.search) return undefined;
    // A document reload may retain its feature route; assets never accept fragments.
    if (url.hash && !isDocument(raw)) return undefined;
    return Object.hasOwn(assets,url.pathname)?url.pathname:undefined;
  } catch { return undefined; }
}
async function checkedFile(root: string, file: string): Promise<string> {
  if (!file || path.isAbsolute(file) || file.split(/[\\/]/).some(part=>!part || part==='.' || part==='..') || file.endsWith('.map')) throw new Error('Invalid asset path');
  let current=root;
  for (const part of file.split('/')) { current=path.join(current,part);if ((await lstat(current)).isSymbolicLink()) throw new Error('Symlink asset'); }
  const actual=await realpath(current);
  if (actual!==current || !actual.startsWith(root+path.sep)) throw new Error('Asset outside bundle');
  return actual;
}
export async function createSecureSession(rendererDirectory: string, devDocument?: string): Promise<Session> {
  const ses=session.fromPartition('content-ephemeral');
  ses.setPermissionCheckHandler(()=>false);
  ses.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  ses.on('will-download',event=>event.preventDefault());
  let assets: Assets = {};
  let root=rendererDirectory;
  if (!devDocument) {
    root=await realpath(rendererDirectory);
    if (root!==path.resolve(rendererDirectory)) throw new Error('Symlink renderer directory');
    const manifest=await checkedFile(root,'assets.manifest.json');
    assets=assetSchema.parse(JSON.parse(await readFile(manifest,'utf8')));
    if (!Object.hasOwn(assets,'/index.html')) throw new Error('Missing application document');
    for (const [key,asset] of Object.entries(assets)) {
      if (key!==`/${asset.file}` || !assetKey(`app://desktop${key}`,'GET',assets)) throw new Error('Invalid asset key');
      await checkedFile(root,asset.file);
    }
  }
  const devOrigin=devDocument?new URL(devDocument).origin:undefined;
  const wsOrigin=devOrigin?.replace('http:','ws:');
  const devAllowed=(raw:string)=>{
    try {const url=new URL(raw);return !!devOrigin && !url.username && !url.password && [devOrigin,wsOrigin].includes(url.origin);}catch{return false;}
  };
  ses.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!(devAllowed(details.url)||assetKey(details.url,details.method,assets)!==undefined)}));
  if (devOrigin) {
    const devCsp=PRODUCTION_CSP.replace("style-src 'self'",`style-src 'self' 'unsafe-inline'`).replace("connect-src 'none'",`connect-src ${devOrigin} ${wsOrigin}`);
    ses.webRequest.onHeadersReceived((details,callback)=>callback({responseHeaders:{...details.responseHeaders,'Content-Security-Policy':[devCsp]}}));
  }
  await ses.protocol.handle('app',async request=>{
    try {
      const key=assetKey(request.url,request.method,assets);const asset=key?assets[key]:undefined;
      if (!asset) return new Response(null,{status:403});
      const file=await checkedFile(root,asset.file);
      const content=request.method==='HEAD'?null:await readFile(file);
      return new Response(content,{headers:{'Content-Type':asset.mime,'Content-Security-Policy':PRODUCTION_CSP,'X-Content-Type-Options':'nosniff'}});
    }catch{return new Response(null,{status:403});}
  });
  return ses;
}
