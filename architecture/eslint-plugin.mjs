/** Type-aware guardrail used by the production ESLint configuration. Resolved root checks run before emit. */
const forbiddenStorage = new Set(['localStorage','sessionStorage','indexedDB','caches','cookie','cookieStore','serviceWorker','showOpenFilePicker','showSaveFilePicker','showDirectoryPicker','getDirectory','requestFileSystem']);
export default {rules:{'privileged-api':{meta:{type:'problem',docs:{description:'Reject browser persistence, raw bridges and dynamic privilege loading'},schema:[],messages:{violation:'{{id}} {{symbol}} belongs to {{owner}}; use the named injected capability.'}},create(context){
 const filename=context.filename.replaceAll('\\','/');
 const renderer=filename.includes('/src/electron-renderer/');
 const services=context.sourceCode.parserServices;
 const checker=services?.program?.getTypeChecker();
 const report=(node,id,symbol,owner)=>context.report({node,messageId:'violation',data:{id,symbol,owner}});
 const resolved=(node)=>{if(!checker||!services.esTreeNodeToTSNodeMap)return node.name;const tsNode=services.esTreeNodeToTSNodeMap.get(node);return checker.getSymbolAtLocation(tsNode)?.getName()??node.name;};
 return {
  Identifier(node){const name=resolved(node);if(renderer&&forbiddenStorage.has(name))report(node,'ARCH-STORAGE-001',name,'the Main resource owner');},
  MemberExpression(node){const name=node.computed&&node.property.type==='Literal'?node.property.value:node.property.name;if(renderer&&forbiddenStorage.has(name))report(node,'ARCH-STORAGE-001',name,'the Main resource owner');if(renderer&&name==='desktop'&&!filename.endsWith('/src/electron-renderer/client/desktop.ts'))report(node,'ARCH-DESKTOP-001','desktop','client/desktop.ts');},
  CallExpression(node){const name=resolved(node.callee);if(['eval','Function','require','createRequire','getBuiltinModule'].includes(name))report(node,'ARCH-API-001',name,'static module imports');},
  ImportExpression(node){if(node.source.type!=='Literal')report(node,'ARCH-API-001','nonliteral import','static process-local module imports');},
  JSXAttribute(node){if(['dangerouslySetInnerHTML','srcDoc'].includes(node.name.name))report(node,'ARCH-HTML-001',node.name.name,'reviewed DOM rendering');}
 };
}}}};
