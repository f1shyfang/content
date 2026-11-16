const { VitePlugin } = require('@electron-forge/plugin-vite');
module.exports = {
 packagerConfig: { name: 'content', asar: true, executableName: 'content' },
 plugins: [new VitePlugin({concurrent:false,build:[
 {entry:'src/electron-main/startup/bootstrap.ts',config:'vite.main.config.ts',target:'main'},
 {entry:'src/electron-preload/bridge.ts',config:'vite.preload.config.ts',target:'preload'}
 ],renderer:[{name:'desktop',config:'vite.renderer.config.ts'}]})]
};
