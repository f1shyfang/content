import assert from 'node:assert/strict';
import type { ElectronApplication,Page } from 'playwright';
import type { Feature } from '../../../scripts/generate';
export async function foundationScenario(app:ElectronApplication,page:Page,features:Feature[]):Promise<unknown> {
 await page.waitForSelector('#root');
 const settings=await app.evaluate(({app,BrowserWindow,ipcMain})=>({
  windows:BrowserWindow.getAllWindows().map(window=>({preferences:Reflect.get(window.webContents,'getLastWebPreferences').call(window.webContents),persistent:window.webContents.session.isPersistent()})),
  unsafeFlags:['no-sandbox','disable-web-security'].filter(flag=>app.commandLine.hasSwitch(flag)),
  invokeChannels:[...Reflect.get(ipcMain,'_invokeHandlers').keys()].filter((key:unknown)=>typeof key==='string'&&key.startsWith('feature:')).sort()
 }));
 assert.deepEqual(settings.unsafeFlags,[]);
 for(const {preferences,persistent} of settings.windows){
  assert.equal(persistent,false);assert.equal(preferences.sandbox,true);assert.equal(preferences.contextIsolation,true);
  for(const name of ['nodeIntegration','nodeIntegrationInWorker','nodeIntegrationInSubFrames','allowRunningInsecureContent','webviewTag'])assert.equal(Reflect.get(preferences,name),false,name);
  assert.equal(preferences.webSecurity,true);
 }
 const expectedChannels=features.flatMap(feature=>feature.commands.map(command=>`feature:${feature.id}:v1:command:${command.name}`)).sort();
 assert.deepEqual(settings.invokeChannels,expectedChannels,'actual ipcMain registrations must equal static contract commands');
 const expected=features.map(feature=>({id:feature.id,methods:[...feature.commands.map(command=>command.name),...feature.events.map(event=>`on${event[0]?.toUpperCase()}${event.slice(1)}`)].sort()}));
 const bridge=await page.evaluate(async()=>{
  const desktop=Reflect.get(window,'desktop');
  const namespaces=Object.keys(desktop).sort().map(id=>({id,methods:Object.keys(Reflect.get(desktop,id)).sort()}));
  const statuses=[];
  for(const {id} of namespaces){const api=Reflect.get(desktop,id);if(typeof api.status==='function')statuses.push({id,method:'status',result:await api.status()});else if(typeof api.list==='function')statuses.push({id,method:'list',result:await api.list()});}
  return {namespaces,statuses,node:typeof Reflect.get(window,'require'),process:typeof Reflect.get(window,'process'),electron:typeof Reflect.get(window,'ipcRenderer')};
 });
 assert.deepEqual(bridge.namespaces,expected);assert.equal(bridge.node,'undefined');assert.equal(bridge.process,'undefined');assert.equal(bridge.electron,'undefined');
 for(const status of bridge.statuses)assert.equal(status.result.ok,true);
 const assets=await app.evaluate(async({BrowserWindow})=>{
  const ses=BrowserWindow.getAllWindows()[0]!.webContents.session;
  const allowed=[];for(const url of ['app://desktop/index.html','app://desktop/assets/index.js','app://desktop/assets/index.css']){const response=await ses.fetch(url);allowed.push({url,status:response.status,type:response.headers.get('content-type'),csp:response.headers.get('content-security-policy')});}
  const denied=[];for(const url of ['app://other/index.html','app://user@desktop/index.html','app://desktop/index.html?bad=1','app://desktop/%2e%2e/resources/scratchpad/entries.json','app://desktop:123/resources/scratchpad/entries.json','app://other:123/index.html','app://desktop/assets%2findex.js','app://desktop/%zz','app://desktop/resources/scratchpad/entries.json','app://desktop/unknown.js','https://example.invalid/']){try{const response=await ses.fetch(url);denied.push({url,denied:response.status>=400});}catch{denied.push({url,denied:true});}}
  const equivalent=[];
  for(const asset of allowed){
   const baseline=Buffer.from(await (await ses.fetch(asset.url)).arrayBuffer());
   for(const alias of [asset.url.replace('desktop/','desktop:123/'),asset.url.replace('desktop/','desktop/a/../'),asset.url.replace('desktop/','desktop/%2e%2e/')]){
    const response=await ses.fetch(alias);const bytes=Buffer.from(await response.arrayBuffer());
    equivalent.push({requested:alias,canonical:response.url,resource:asset.url,status:response.status,identicalBytes:bytes.equals(baseline)});
   }
  }
  return {allowed,denied,equivalent};
 });
 for(const asset of assets.allowed){assert.equal(asset.status,200);assert(asset.csp?.includes("script-src 'self'"));assert(!asset.csp?.includes('unsafe-'));}
 const protocolFailures=assets.denied.filter(result=>!result.denied);
 for(const alias of assets.equivalent){assert.equal(alias.status,200);assert.equal(alias.identicalBytes,true,`canonical alias changed resource: ${alias.requested}`);}
 const normalization=await app.evaluate(async({session})=>{
  const probe=session.fromPartition('normalization-probe');const observed:{stage:string;url:string}[]=[];
  probe.webRequest.onBeforeRequest((details,callback)=>{observed.push({stage:'webRequest',url:details.url});callback({});});
  await probe.protocol.handle('app',request=>{observed.push({stage:'protocol',url:request.url});return new Response('probe');});
  const requested='app://desktop:123/index.html';const response=await probe.fetch(requested);await response.text();probe.protocol.unhandle('app');
  return {requested,observed};
 });
 const csp=await page.evaluate(async()=>{
  const violations:string[]=[];
  const observation={onViolation(event:SecurityPolicyViolationEvent){violations.push(event.violatedDirective);}};
  document.addEventListener('securitypolicyviolation',observation.onViolation);
  const inline=document.createElement('script');inline.textContent="document.documentElement.dataset.inlineExecuted='yes'";document.body.append(inline);
  const remote=document.createElement('script');remote.src='https://example.invalid/forbidden.js';document.body.append(remote);
  const iframe=document.createElement('iframe');iframe.src='app://desktop/index.html';document.body.append(iframe);
  let networkBlocked=false;try{await fetch('https://example.invalid/forbidden');}catch{networkBlocked=true;}
  await new Promise(resolve=>setTimeout(resolve,100));
  const result={inlineExecuted:document.documentElement.dataset.inlineExecuted??null,networkBlocked,violations};
  document.removeEventListener('securitypolicyviolation',observation.onViolation);inline.remove();remote.remove();iframe.remove();return result;
 });
 const cdp=await page.context().newCDPSession(page);
 const evalProbe=await cdp.send('Runtime.evaluate',{expression:"Function('return 1')()",allowUnsafeEvalBlockedByCSP:false,returnByValue:true});
 await cdp.detach();
 assert.equal(csp.inlineExecuted,null);assert(evalProbe.exceptionDetails,'eval must fail when the test disables DevTools default CSP bypass');assert.equal(csp.networkBlocked,true);
 for(const directive of ['script-src-elem','frame-src','connect-src'])assert(csp.violations.includes(directive),`missing CSP violation ${directive}`);
 const permissions=await page.evaluate(async()=>({notifications:await Notification.requestPermission(),geolocation:(await navigator.permissions.query({name:'geolocation'})).state}));
 assert.equal(permissions.notifications,'denied');assert.equal(permissions.geolocation,'denied');
 const currentURL=page.url();
 const navigation=app.evaluate(({BrowserWindow})=>new Promise<boolean>(resolve=>{
  const contents=BrowserWindow.getAllWindows()[0]!.webContents;
  const timer=setTimeout(()=>resolve(false),3000);
  contents.once('will-frame-navigate',event=>{clearTimeout(timer);resolve(event.defaultPrevented);});
 }));
 await page.evaluate(()=>{const link=document.createElement('a');link.href='https://example.invalid/forbidden';document.body.append(link);link.click();link.remove();});
 assert.equal(await navigation,true);assert.equal(page.url(),currentURL);
 assert.equal(await page.evaluate(()=>window.open('app://desktop/index.html')===null),true);
 const download=await app.evaluate(({BrowserWindow})=>new Promise<boolean>(resolve=>{
  const contents=BrowserWindow.getAllWindows()[0]!.webContents;
  const timer=setTimeout(()=>resolve(false),3000);
  contents.session.once('will-download',event=>{clearTimeout(timer);resolve(event.defaultPrevented);});
  contents.downloadURL('app://desktop/assets/index.css');
 }));
 assert.equal(download,true,'download must be cancelled');
 const evidence={amendmentStatus:'APPROVED_BY_USER_2026-11-15',independentChecks:[{name:'named bridge and secure effective settings',status:'PASS'},{name:'known production assets and CSP',status:'PASS'},{name:'network, permission, navigation, popup and download denials',status:'PASS'},{name:'canonical aliases preserve exact packaged bytes',status:'PASS'},{name:'forbidden protocol resources',status:protocolFailures.length?'FAIL':'PASS'}],assertions:['effective secure BrowserWindow settings','nonpersistent session','static contracts match actual IPC registrations','named bridge only; no Node/Electron globals','allowlisted JS/CSS/document load with restrictive production CSP','canonical port/dot-segment aliases preserve identical document/JS/CSS bytes','forbidden protocol/network resources remain denied','inline/eval/remote script/subframe blocked','permissions denied','navigation/popup/download denied'],settings,bridge,assets,csp,evalProbe,permissions,normalization};
 if(protocolFailures.length){const error=new Error(`Protocol attacks returned success: ${protocolFailures.map(result=>result.url).join(', ')}`);Object.assign(error,{evidence});throw error;}
 return evidence;
}
