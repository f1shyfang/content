import tseslint from 'typescript-eslint';
import architecture from './architecture/eslint-plugin.mjs';
const groups=[['shared','shared'],['electron-main','main'],['electron-preload','preload'],['electron-renderer','renderer']];
export default groups.map(([root,config])=>({files:[`src/${root}/**/*.{ts,tsx}`],languageOptions:{parser:tseslint.parser,parserOptions:{project:`./tsconfig.${config}.json`,tsconfigRootDir:import.meta.dirname}},plugins:{architecture},rules:{'architecture/privileged-api':'error'}}));
