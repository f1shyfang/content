import { describe,it,expect,vi } from 'vitest';
vi.mock('electron',()=>({session:{}}));
import { assetKey,PRODUCTION_CSP } from '../../../src/electron-main/security/session';
const assets={'/index.html':{file:'index.html',mime:'text/html' as const},'/assets/index.js':{file:'assets/index.js',mime:'text/javascript' as const},'/assets/index.css':{file:'assets/index.css',mime:'text/css' as const}};
describe('production asset protocol',()=>{
 it('serves only allowlisted exact GET/HEAD assets',()=>{expect(assetKey('app://desktop/index.html','GET',assets)).toBe('/index.html');expect(assetKey('app://desktop/assets/index.js','HEAD',assets)).toBe('/assets/index.js');expect(assetKey('app://desktop/assets/index.css','GET',assets)).toBe('/assets/index.css');});
 it('allows valid document routes on load/reload without granting hashes to assets',()=>{
  expect(assetKey('app://desktop/index.html#/scratchpad','GET',assets)).toBe('/index.html');
  expect(assetKey('app://desktop/index.html#/my-feature','HEAD',assets)).toBe('/index.html');
  for(const url of ['app://desktop/assets/index.js#/scratchpad','app://desktop/assets/index.css#/scratchpad','app://desktop/index.html#scratchpad','app://desktop/index.html#/../scratchpad','app://desktop/index.html#/scratchpad?x=1','app://desktop:123/index.html#/scratchpad'])expect(assetKey(url,'GET',assets),url).toBeUndefined();
 });
 it('rejects traversal, encoding, authority confusion and non-assets',()=>{
  for (const url of ['app://desktop/../index.html','app://desktop/%2e%2e/index.html','app://desktop/assets%2findex.js','app://desktop/%zz','app://desktop\\index.html','app://desktop.evil/index.html','app://user@desktop/index.html','app://desktop:2/index.html','app://desktop/index.html?x=1','app://desktop/index.html#x','app://desktop/resources/scratchpad/entries.json','app://desktop/assets/index.js.map','app://desktop/unknown','file:///index.html','not a URL']) expect(assetKey(url,'GET',assets),url).toBeUndefined();
  expect(assetKey('app://desktop/index.html','POST',assets)).toBeUndefined();
 });
 it('keeps restrictive production CSP with only ephemeral imported media',()=>{for(const directive of ["default-src 'none'","script-src 'self'","style-src 'self'","media-src blob:","connect-src 'none'","frame-src 'none'","frame-ancestors 'none'","form-action 'none'"])expect(PRODUCTION_CSP).toContain(directive);expect(PRODUCTION_CSP).not.toMatch(/unsafe-|https?:|ws:/);});
});
