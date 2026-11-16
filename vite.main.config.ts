import { boundaryBuildGate } from './scripts/boundary-build-plugin';
import { bundleAudit } from './scripts/bundle-audit-plugin';
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
export default defineConfig({resolve:{alias:[{find:'mediabunny',replacement:fileURLToPath(new URL('./node_modules/mediabunny/dist/bundles/mediabunny.mjs',import.meta.url))}]},plugins:[boundaryBuildGate(),bundleAudit('main')],build:{sourcemap:false,rollupOptions:{external:['electron'],output:{format:'cjs',entryFileNames:'bootstrap.cjs'}}}});
