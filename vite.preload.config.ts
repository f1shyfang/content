import { boundaryBuildGate } from './scripts/boundary-build-plugin';
import { bundleAudit } from './scripts/bundle-audit-plugin';
import { defineConfig } from 'vite';
export default defineConfig({plugins:[boundaryBuildGate(),bundleAudit('preload')],build:{sourcemap:false,rollupOptions:{external:['electron'],output:{format:'cjs',entryFileNames:'preload.cjs',inlineDynamicImports:true}}}});
