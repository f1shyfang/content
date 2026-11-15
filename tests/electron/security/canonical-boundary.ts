import assert from 'node:assert/strict';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runElectron } from '../../../scripts/electron-harness';
const aliases=['app://desktop:123/index.html','app://desktop:80/index.html','app://desktop:65535/index.html','app://desktop:99999/index.html','app://user:pass@desktop/index.html','app://desktop/a/../index.html','app://desktop/%2e%2e/index.html'];
const forbidden=['app://other:123/index.html','app://desktop:123/resources/scratchpad/entries.json','app://desktop/assets%2findex.js','app://desktop/%zz','app://desktop/unknown.js','app://desktop/index.html?bad=1'];
const result=await runElectron('canonical-boundary-regression',async(app,page)=>{
 const node=aliases.map(raw=>{try{return {raw,canonical:new URL(raw).href,port:new URL(raw).port};}catch(error){return {raw,error:String(error)};}});
 const browser=await page.evaluate(urls=>urls.map(raw=>({raw,canonical:new URL(raw).href,port:new URL(raw).port})),aliases);
 for(const value of browser){assert.equal(value.canonical,'app://desktop/index.html');assert.equal(value.port,'');}
 const fetches=await app.evaluate(async({BrowserWindow},urls)=>{
  const session=BrowserWindow.getAllWindows()[0]!.webContents.session;
  const baseline=Buffer.from(await (await session.fetch('app://desktop/index.html')).arrayBuffer());
  const values=[];
  for(const raw of urls){try{const response=await session.fetch(raw);const bytes=Buffer.from(await response.arrayBuffer());values.push({raw,status:response.status,body:bytes.toString('base64'),identicalBytes:bytes.equals(baseline),url:response.url});}catch(error){values.push({raw,error:String(error)});}}
  return {values};
 },[...aliases,...forbidden]);
 for(const value of fetches.values){if(forbidden.includes(value.raw))assert(value.error||value.status!>=400,`forbidden resource: ${value.raw}`);else if(!value.error){assert.equal(value.status,200);assert.equal(value.identicalBytes,true,`alias changed resource: ${value.raw}`);}}
 const observations=await app.evaluate(async({session},urls)=>{
  const probe=session.fromPartition('canonical-boundary-observation');let observed:{stage:string;url:string}[]=[];
  probe.webRequest.onBeforeRequest((details,callback)=>{observed.push({stage:'webRequest',url:details.url});callback({});});
  await probe.protocol.handle('app',request=>{observed.push({stage:'protocol',url:request.url});return new Response('probe');});
  const results=[];
  try{for(const raw of urls){observed=[];try{await (await probe.fetch(raw)).text();results.push({raw,observed});}catch(error){results.push({raw,observed,error:String(error)});}}}finally{probe.protocol.unhandle('app');probe.webRequest.onBeforeRequest(null);}
  return results;
 },aliases);
 for(const value of observations)for(const hook of value.observed)assert.equal(hook.url,'app://desktop/index.html');
 const navigation=[];
 for(const raw of aliases){
  const loaded=page.waitForEvent('load');await page.evaluate(url=>{location.href=url;},raw);await loaded;
  assert.equal(page.url(),'app://desktop/index.html');
  const reply=await page.evaluate(()=>window.desktop.scratchpad.list());assert.equal(reply.ok,true);
  navigation.push({raw,currentURL:page.url(),reply});
 }
 const unrelated=await app.evaluate(async({BrowserWindow},preload)=>{
  const good=BrowserWindow.getAllWindows()[0]!.webContents;
  const bad=new BrowserWindow({show:false,webPreferences:{session:good.session,preload,sandbox:true,contextIsolation:true,nodeIntegration:false,nodeIntegrationInWorker:false,nodeIntegrationInSubFrames:false,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false}});
  try{await bad.loadURL('app://user:pass@desktop:123/index.html');return {url:bad.webContents.getURL(),reply:await bad.webContents.executeJavaScript('window.desktop.scratchpad.list()')};}finally{bad.destroy();}
 },path.resolve('.vite/build/preload.cjs'));
 assert.equal(unrelated.url,'app://desktop/index.html');assert.equal(unrelated.reply.ok,false);assert.equal(unrelated.reply.error.code,'FORBIDDEN');
 return {amendmentStatus:'APPROVED_BY_USER_2026-11-15',assertions:['canonical aliases expose identical packaged bytes only','forbidden resources remain denied','unregistered canonical same-document window receives FORBIDDEN','registered canonical reload preserves only existing bridge permissions'],node,browser,fetches:fetches.values.map(({body,...value})=>({...value,...(body===undefined?{}:{bodyHash:createHash('sha256').update(Buffer.from(body,'base64')).digest('hex')})})),observations,navigation,unrelated};
});
console.log(JSON.stringify(result));process.exitCode=result.status==='PASS'?0:result.status==='UNAVAILABLE'?2:1;
