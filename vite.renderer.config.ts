import { boundaryBuildGate } from './scripts/boundary-build-plugin';
import { bundleAudit } from './scripts/bundle-audit-plugin';
import { defineConfig } from 'vite';
export default defineConfig({base:'./',plugins:[boundaryBuildGate(),bundleAudit('renderer'),{
 name:'asset-allowlist',
 generateBundle(_options,bundle){
  const mime:Record<string,string>={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
  const manifest:Record<string,{file:string;mime:string}>={};
  for(const name of Object.keys(bundle).sort()){
   const type=mime[name.slice(name.lastIndexOf('.'))];
   if(!type||name.endsWith('.map'))throw new Error(`Unclassified production asset ${name}`);
   manifest[`/${name}`]={file:name,mime:type};
  }
  manifest['/index.html']={file:'index.html',mime:'text/html'};
  this.emitFile({type:'asset',fileName:'assets.manifest.json',source:JSON.stringify(manifest,null,2)+'\n'});
 }
}],build:{sourcemap:false,rollupOptions:{output:{entryFileNames:'assets/index.js',assetFileNames:'assets/[name][extname]'}}}});
