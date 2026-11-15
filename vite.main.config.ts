import { boundaryBuildGate } from './scripts/boundary-build-plugin';
import { bundleAudit } from './scripts/bundle-audit-plugin';
import { defineConfig } from 'vite';
export default defineConfig({plugins:[boundaryBuildGate(),bundleAudit('main')],build:{sourcemap:false,rollupOptions:{external:['electron'],output:{format:'cjs',entryFileNames:'bootstrap.cjs'}}}});
