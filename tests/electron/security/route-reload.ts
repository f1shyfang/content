import assert from 'node:assert/strict';
import { runElectron } from '../../../scripts/electron-harness';
const result=await runElectron('document-route-reload',async(_app,page)=>{
 await page.waitForSelector('#root');
 await page.evaluate(()=>{location.hash='#/scratchpad';});
 await page.waitForURL(url=>url.hash==='#/scratchpad');
 const before=await page.evaluate(()=>Reflect.get(window,'desktop').scratchpad.list());assert.equal(before.ok,true);
 for(let round=0;round<3;round++){
  await page.reload({waitUntil:'load'});
  assert.equal(new URL(page.url()).hash,'#/scratchpad');
  await page.waitForFunction(()=>{const field=document.querySelector('#scratchpad-draft');return field instanceof HTMLTextAreaElement&&!field.disabled;});
  assert.match(await page.getByTestId('scratchpad-status').innerText(),/saved/);
  const after=await page.evaluate(()=>Reflect.get(window,'desktop').scratchpad.list());assert.equal(after.ok,true);
 }
 return {assertions:['valid document feature route survives three reloads','sandboxed named bridge remains authorized after each reload','scratchpad UI reconciles and becomes writable after each reload'],url:page.url()};
},process.argv.find(argument=>argument.startsWith('--executable='))?.slice(13));
console.log(JSON.stringify(result));process.exitCode=result.status==='PASS'?0:result.status==='UNAVAILABLE'?2:1;
