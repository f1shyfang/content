import { auditCaptureExtension } from './capture-extension';
import fs from 'node:fs';
import path from 'node:path';
import { builtinModules } from 'node:module';
import ts from 'typescript';
import { createHash } from 'node:crypto';
import { auditRecoverySite } from './recovery-site';
export type Target='main'|'preload'|'renderer';
export type Add=(id:string,file:string,target:string,owner?:string,replacement?:string)=>void;
const normalize=(value:string)=>value.replaceAll('\\','/');
const entries:Record<Target,string>={main:'src/electron-main/startup/bootstrap.ts',preload:'src/electron-preload/bridge.ts',renderer:'index.html'};
const sourceRoot=(target:Target)=>`src/electron-${target}/`;
const builtins=new Set(builtinModules.flatMap(name=>[name,name.replace(/^node:/,''),`node:${name.replace(/^node:/,'')}`]));
const virtual=new Set(['\0vite/modulepreload-polyfill.js','\0vite/preload-helper.js']);
const mediaBrowserBundle='node_modules/mediabunny/dist/bundles/mediabunny.mjs';
function diagnostic(add:Add,id:string,file:string,target:string):void {add(id,file,target,'classified process source and protected build inputs','Use the owning process root or runtime-neutral shared contracts; preserve the fixed HTML/build entrypoints');}
function optimizedDevelopmentRole(cwd:string,id:string):boolean {
 const [name,query,...extra]=id.split('?');if(!name||extra.length||query!==undefined&&!/^v=[a-f0-9]+$/.test(query))return false;
 const absolute=path.isAbsolute(name)?name:path.resolve(cwd,name);const directory=path.dirname(absolute);
 if(!normalize(directory).endsWith('/node_modules/.vite/deps'))return false;
 try{
  const metadata=JSON.parse(fs.readFileSync(path.join(directory,'_metadata.json'),'utf8'));
  const optimized=Object.values(metadata.optimized??{});const chunks=Object.values(metadata.chunks??{});
  const records=[...optimized,...chunks].filter((record):record is {file:string;src?:string}=>!!record&&typeof record==='object'&&'file' in record&&typeof record.file==='string');
  if(records.length!==optimized.length+chunks.length||!records.some(record=>path.resolve(directory,record.file)===path.resolve(absolute)))return false;
  for(const record of optimized){if(!record||typeof record!=='object'||!('src' in record)||typeof record.src!=='string'||runtimeRole(cwd,path.resolve(directory,record.src),'renderer',false,false)!=='audited-dependency')return false;}
  const map=absolute+'.map';
  if(fs.existsSync(map)){
   const provenance=JSON.parse(fs.readFileSync(map,'utf8'));if(!Array.isArray(provenance.sources)||!provenance.sources.length||provenance.sourceRoot)return false;
   return provenance.sources.every((source:unknown)=>typeof source==='string'&&runtimeRole(cwd,path.resolve(directory,source),'renderer',false,false)==='audited-dependency');
  }
  // Vite also emits tiny re-export wrappers without maps. Admit only imports of metadata
  // chunks plus a no-argument default call to that imported binding; never arbitrary code.
  const source=ts.createSourceFile(absolute,fs.readFileSync(absolute,'utf8'),ts.ScriptTarget.Latest,true);
  const bindings=new Set<string>();
  for(const statement of source.statements){
   if(ts.isImportDeclaration(statement)&&ts.isStringLiteralLike(statement.moduleSpecifier)){
    const imported=path.resolve(directory,statement.moduleSpecifier.text);if(!records.some(record=>path.resolve(directory,record.file)===imported))return false;
    const names=statement.importClause?.namedBindings;if(names&&ts.isNamedImports(names))for(const item of names.elements)bindings.add(item.name.text);
   }else if(ts.isExportAssignment(statement)&&ts.isCallExpression(statement.expression)&&ts.isIdentifier(statement.expression.expression)&&bindings.has(statement.expression.expression.text)&&!statement.expression.arguments.length){}
   else if(ts.isExportDeclaration(statement)&&!statement.moduleSpecifier){}
   else return false;
  }
  return source.statements.length>0;
 }catch{return false;}
}
export function runtimeRole(cwd:string,id:string,target:Target,external=false,development=false):string|undefined {
 if(development&&target==='renderer'&&optimizedDevelopmentRole(cwd,id))return 'audited-vite-optimized-dependency';
 if(id==='\0rolldown/runtime.js')return !external?'audited-rolldown-runtime':undefined;
 if(virtual.has(id))return target==='renderer'&&!external?'audited-vite-virtual':undefined;
 if(id.startsWith('\0'))return undefined;
 if(external)return id==='electron'&&target!=='renderer'?'electron-adapter':target==='main'&&builtins.has(id)?'main-node-runtime':undefined;
 const separator=id.indexOf('?');if(separator>=0||id.includes('#'))return undefined;
 const absolute=path.isAbsolute(id)?path.resolve(id):path.resolve(cwd,id);
 const local=normalize(path.relative(cwd,absolute));
 if(local===entries.renderer)return target==='renderer'?'renderer-html':undefined;
 if(local.startsWith(sourceRoot(target))||local.startsWith('src/shared/'))return !fs.existsSync(absolute)||fs.realpathSync(absolute)===absolute?'repository-source':undefined;
 const dependencies:Record<Target,readonly string[]>={main:['zod','@hyzyla/pdfium','mediabunny','fflate','@xmldom/xmldom','tinyld'],preload:['zod'],renderer:['react','react-dom','scheduler','zod']};
 const packageNames=[...normalize(absolute).matchAll(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/g)].map(match=>match[1]!);
 if(packageNames.includes('@hyzyla/pdfium')&&!['index.esm.base64.js','pdfium.wasm.base64-B7PS-qOK.js'].some(file=>normalize(absolute).endsWith('/node_modules/@hyzyla/pdfium/dist/'+file)))return undefined;
 if(packageNames.includes('mediabunny')&&!normalize(absolute).endsWith('/'+mediaBrowserBundle))return undefined;
 if(packageNames.includes('fflate')&&!normalize(absolute).endsWith('/node_modules/fflate/esm/browser.js'))return undefined;
 if(packageNames.length&&packageNames.every(name=>dependencies[target].includes(name))){
  const real=fs.existsSync(absolute)?normalize(fs.realpathSync(absolute)):normalize(absolute);
  const actualPackages=[...real.matchAll(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/g)].map(match=>match[1]!);
  return actualPackages.length&&actualPackages.every(name=>dependencies[target].includes(name))?'audited-dependency':undefined;
 }
 if(development&&target==='renderer'&&['/node_modules/vite/dist/client/client.mjs','/node_modules/vite/dist/client/env.mjs'].some(suffix=>normalize(absolute).endsWith(suffix)))return 'audited-vite-development';
 return undefined;
}
export function checkRuntimeModule(cwd:string,id:string,target:Target,external:boolean,add:Add,development=false):void {
 if(!runtimeRole(cwd,id,target,external,development))diagnostic(add,'ARCH-CLASS-001',`build:${target}`,normalize(id));
 if(!external&&normalize(id).includes('node_modules/'))auditDependencyLoaders(cwd,id,add);
}
export function checkRuntimeImport(importer:string,imported:string,add:Add):void {
 if(normalize(importer).includes('node_modules/')&&builtins.has(imported))diagnostic(add,'ARCH-EXTERNAL-001',normalize(importer),`dependency host import ${imported}`);
}
const loaderAuditCache=new Map<string,{digest:string;violations:string[]}>();
function auditDependencyLoaders(cwd:string,id:string,add:Add):void {
 const file=path.resolve(cwd,id);if(!fs.existsSync(file))return;
 const text=fs.readFileSync(file,'utf8');const digest=createHash('sha256').update(text).digest('hex');let result=loaderAuditCache.get(file);
 if(!result||result.digest!==digest){
  const violations:string[]=[];const source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
  const visit=(node:ts.Node):void=>{
   if((ts.isIdentifier(node)||ts.isStringLiteralLike(node))&&['getBuiltinModule','createRequire','binding','_linkedBinding'].includes(node.text))violations.push(node.text);
   if((ts.isIdentifier(node)||ts.isStringLiteralLike(node))&&['require','eval','Function'].includes(node.text)){
    const call=node.parent;
    const staticModuleRequire=ts.isIdentifier(node)&&node.text==='require'&&ts.isCallExpression(call)&&call.expression===node&&call.arguments.length===1&&ts.isStringLiteralLike(call.arguments[0]!)&&!builtins.has(call.arguments[0].text)&&call.arguments[0].text!=='electron';
    const functionTypeCheck=ts.isIdentifier(node)&&node.text==='Function'&&ts.isBinaryExpression(call)&&call.operatorToken.kind===ts.SyntaxKind.InstanceOfKeyword&&call.right===node;
    if(!staticModuleRequire&&!functionTypeCheck)violations.push(node.text);
   }
   if(ts.isCallExpression(node)||ts.isNewExpression(node)){
    const expression=node.expression;
    const name=ts.isIdentifier(expression)?expression.text:ts.isPropertyAccessExpression(expression)?expression.name.text:undefined;
    if(name&&['getBuiltinModule','createRequire','eval','Function'].includes(name))violations.push(name);
    if(name==='require'&&(!node.arguments?.[0]||!ts.isStringLiteralLike(node.arguments[0])||builtins.has(node.arguments[0].text)||node.arguments[0].text==='electron'))violations.push('require');
    if(expression.kind===ts.SyntaxKind.ImportKeyword&&(!node.arguments?.[0]||!ts.isStringLiteralLike(node.arguments[0])))violations.push('nonliteral import');
   }
   ts.forEachChild(node,visit);
  };visit(source);result={digest,violations:[...new Set(violations)]};loaderAuditCache.set(file,result);
 }
 for(const violation of result.violations)diagnostic(add,'ARCH-EXTERNAL-001',normalize(id),`dependency host loader ${violation}`);
}
/** Deliberately small, fail-closed HTML entry grammar; it never executes build or product code. */
export function auditHtml(cwd:string,relative:string,add:Add):string[] {
 const absolute=path.resolve(cwd,relative);const inputs:string[]=[];
 if(relative!=='index.html'||!fs.existsSync(absolute)){diagnostic(add,'ARCH-CONFIG-001',relative,'only index.html is the Renderer HTML entry');return inputs;}
 const text=fs.readFileSync(absolute,'utf8');let offset=0;let scripts=0;
 function reject(detail:string){diagnostic(add,'ARCH-CONFIG-001',relative,detail);}
 while(offset<text.length){
  const start=text.indexOf('<',offset);if(start<0)break;
  if(text.startsWith('<!--',start)){const end=text.indexOf('-->',start+4);if(end<0){reject('unterminated HTML comment');break;}offset=end+3;continue;}
  if(/^<!doctype\s+html\s*>/i.test(text.slice(start))){offset=text.indexOf('>',start)+1;continue;}
  let index=start+1;const closing=text[index]==='/';if(closing)index++;
  const tag=text.slice(index).match(/^[a-zA-Z][a-zA-Z0-9:-]*/)?.[0]?.toLowerCase();
  if(!tag){reject('unsupported HTML token');break;}index+=tag.length;
  const attributes=new Map<string,string>();let ended=false;
  while(index<text.length){
   while(/\s/.test(text[index]??''))index++;
   if(text[index]==='>'){index++;ended=true;break;}if(text[index]==='/'&&text[index+1]==='>'){index+=2;ended=true;break;}
   const match=text.slice(index).match(/^[a-zA-Z_:][a-zA-Z0-9_.:-]*/)?.[0];if(!match){reject('malformed HTML attributes');break;}
   const name=match.toLowerCase();index+=match.length;while(/\s/.test(text[index]??''))index++;
   let value='';if(text[index]==='='){index++;while(/\s/.test(text[index]??''))index++;const quote=text[index];if(quote!=="'"&&quote!=='"'){reject('HTML entry attributes must be quoted');break;}const end=text.indexOf(quote,index+1);if(end<0){reject('unterminated HTML attribute');break;}value=text.slice(index+1,end);index=end+1;}
   if(attributes.has(name)){reject(`duplicate HTML attribute ${name}`);break;}attributes.set(name,value);
  }
  if(!ended){reject('malformed HTML tag');break;}offset=index;
  if(closing)continue;
  for(const [name,value]of attributes)if(name.startsWith('on')||['srcdoc','style'].includes(name)||/&|javascript:|data:/i.test(value))reject(`executable or ambiguous HTML attribute ${name}`);
  if(['base','iframe','object','embed','webview','template','svg','math','style'].includes(tag))reject(`unsupported active HTML element ${tag}`);
  if(tag==='script'){
   scripts++;const input=attributes.get('src');
   if(attributes.get('type')!=='module'||input!=='/src/electron-renderer/App.tsx'||attributes.size!==2)reject('HTML script must be the sole literal Renderer module entry');
   if(input){const source=input.startsWith('/')?input.slice(1):input;inputs.push(path.resolve(cwd,source));if(!fs.existsSync(path.resolve(cwd,source)))diagnostic(add,'ARCH-CONFIG-001',relative,`missing HTML module ${source}`);checkRuntimeModule(cwd,source,'renderer',false,add);}
   const end=text.indexOf('</script>',offset);if(end<0){reject('script closing tag required');break;}
   if(text.slice(offset,end).trim())reject('inline HTML script is forbidden');offset=end+9;
  }
  if(tag==='link'){
   const href=attributes.get('href');if(!href||attributes.get('rel')!=='stylesheet')reject('only local Renderer stylesheets may be linked by source HTML');
   else {const source=href.startsWith('/')?href.slice(1):href;inputs.push(path.resolve(cwd,source));checkRuntimeModule(cwd,source,'renderer',false,add);}
  }
 }
 if(scripts!==1)reject(`expected exactly one Renderer script; found ${scripts}`);
 return inputs;
}
function literalInput(node:ts.Expression|undefined):string[]|undefined {
 if(!node)return undefined;if(ts.isStringLiteralLike(node))return [node.text];
 if(ts.isArrayLiteralExpression(node)){const values=node.elements.map(element=>ts.isStringLiteralLike(element)?element.text:undefined);return values.every(value=>value!==undefined)?values:undefined;}
 if(ts.isObjectLiteralExpression(node)){const values=node.properties.map(property=>ts.isPropertyAssignment(property)&&ts.isStringLiteralLike(property.initializer)?property.initializer.text:undefined);return values.every(value=>value!==undefined)?values:undefined;}
 return undefined;
}
/** Inventory executable roots without evaluating untrusted configs during source admission. */
export function auditExecutableSources(cwd:string,add:Add):string[] {
 const closure=new Set([...auditHtml(cwd,'index.html',add), ...auditRecoverySite(cwd,add)]);
 for(const file of Object.keys(auditCaptureExtension(cwd,add)))closure.add(path.join(cwd,'web/capture',file));
 try{const manifest=JSON.parse(fs.readFileSync(path.join(cwd,'package.json'),'utf8'));if(manifest.main!=='.vite/build/bootstrap.cjs'||manifest.config?.forge!=='./forge.config.cjs')diagnostic(add,'ARCH-CONFIG-001','package.json','package entrypoint/artifact mapping differs from protected bootstrap');}catch{diagnostic(add,'ARCH-CONFIG-001','package.json','missing or invalid package entrypoint mapping');}
 for(const target of ['main','preload','renderer'] as const){
  const file=`vite.${target}.config.ts`;const absolute=path.join(cwd,file);
  if(!fs.existsSync(absolute)){diagnostic(add,'ARCH-CONFIG-001',file,'missing protected Vite config');continue;}
  const source=ts.createSourceFile(file,fs.readFileSync(absolute,'utf8'),ts.ScriptTarget.Latest,true);
  const bindings=new Map<string,{exported:string;from:string}>();
  for(const statement of source.statements){
   if(ts.isImportDeclaration(statement)&&ts.isStringLiteralLike(statement.moduleSpecifier)){
    const from=statement.moduleSpecifier.text;const named=statement.importClause?.namedBindings;
    if(!named||!ts.isNamedImports(named))diagnostic(add,'ARCH-CONFIG-001',file,'build imports must use explicit protected named bindings');
    else for(const element of named.elements){const imported=element.propertyName?.text??element.name.text;bindings.set(element.name.text,{exported:imported,from});}
    if(from.startsWith('.')&&!fs.existsSync(path.resolve(cwd,`${from}.ts`)))diagnostic(add,'ARCH-CONFIG-001',file,`missing configuration adapter ${from}`);
    if(!['vite','./scripts/boundary-build-plugin','./scripts/bundle-audit-plugin'].includes(from)&&!(target==='main'&&from==='node:url'&&named&&ts.isNamedImports(named)&&named.elements.length===1&&named.elements[0]?.name.text==='fileURLToPath'&&!named.elements[0].propertyName))diagnostic(add,'ARCH-CONFIG-001',file,`unapproved configuration helper ${from}`);
   }else if(!ts.isExportAssignment(statement)&&!ts.isEmptyStatement(statement))diagnostic(add,'ARCH-CONFIG-001',file,'configuration must remain a declarative defineConfig export without local bindings or executable statements');
  }
  const exported=source.statements.filter(ts.isExportAssignment);
  const assignment=exported[0];const call=assignment?.expression;
  const define=call&&ts.isCallExpression(call)&&ts.isIdentifier(call.expression)?bindings.get(call.expression.text):undefined;
  const object=call&&ts.isCallExpression(call)?call.arguments[0]:undefined;
  if(exported.length!==1||!define||define.exported!=='defineConfig'||define.from!=='vite'||!object||!ts.isObjectLiteralExpression(object))diagnostic(add,'ARCH-CONFIG-001',file,'expected imported defineConfig with a literal configuration');
  else {
   const resolve=object.properties.filter(property=>property.name&&(ts.isIdentifier(property.name)||ts.isStringLiteralLike(property.name))&&property.name.text==='resolve');
   if(resolve.length&&(target!=='main'||resolve.length!==1||!approvedMediaResolve(resolve[0]!,bindings)))diagnostic(add,'ARCH-CONFIG-001',file,'only the exact Main browser media resolution is admitted');
   const plugins=object.properties.find(property=>ts.isPropertyAssignment(property)&&property.name.getText(source)==='plugins');
   const list=plugins&&ts.isPropertyAssignment(plugins)&&ts.isArrayLiteralExpression(plugins.initializer)?plugins.initializer:undefined;
   const roles=new Set<string>();
   if(!list)diagnostic(add,'ARCH-CONFIG-001',file,'literal protected plugin array required');
   else for(const item of list.elements){
    if(ts.isCallExpression(item)&&ts.isIdentifier(item.expression)){
     const binding=bindings.get(item.expression.text);const expected=binding?.exported==='boundaryBuildGate'?'./scripts/boundary-build-plugin':binding?.exported==='bundleAudit'?'./scripts/bundle-audit-plugin':undefined;
     if(!expected||binding?.from!==expected)diagnostic(add,'ARCH-CONFIG-001',file,'plugin call must resolve to the exact protected imported adapter');
     else {roles.add(binding.exported);if(binding.exported==='bundleAudit'&&(!item.arguments[0]||!ts.isStringLiteralLike(item.arguments[0])||item.arguments[0].text!==target))diagnostic(add,'ARCH-CONFIG-001',file,'bundle audit target drift');}
    }else if(target==='renderer'&&ts.isObjectLiteralExpression(item)){
     const name=item.properties.find(property=>ts.isPropertyAssignment(property)&&property.name.getText(source)==='name');
     if(!name||!ts.isPropertyAssignment(name)||!ts.isStringLiteralLike(name.initializer)||name.initializer.text!=='asset-allowlist'||item.properties.some(property=>!property.name||!['name','generateBundle'].includes(property.name.getText(source))))diagnostic(add,'ARCH-CONFIG-001',file,'only the protected literal asset-allowlist plugin may supplement process gates');
    }else diagnostic(add,'ARCH-CONFIG-001',file,'unsupported plugin expression can hide executable inputs');
   }
   for(const gate of ['boundaryBuildGate','bundleAudit'])if(!roles.has(gate))diagnostic(add,'ARCH-CONFIG-001',file,`missing imported ${gate} gate`);
  }
  const visit=(node:ts.Node):void=>{
   if(ts.isObjectLiteralExpression(node)){
    const keys=new Set<string>();for(const property of node.properties){const name=property.name;if(name&&(ts.isIdentifier(name)||ts.isStringLiteralLike(name))){if(keys.has(name.text))diagnostic(add,'ARCH-CONFIG-001',file,`duplicate configuration property ${name.text}`);keys.add(name.text);}}
   }
   if(ts.isPropertyAssignment(node)){
    const key=ts.isIdentifier(node.name)||ts.isStringLiteralLike(node.name)?node.name.text:undefined;
    if(!key)diagnostic(add,'ARCH-CONFIG-001',file,'computed configuration property');
    if(key==='alias'&&(!ts.isObjectLiteralExpression(node.parent)||!ts.isPropertyAssignment(node.parent.parent)||node.parent.parent.name.getText(source)!=='resolve'||node.parent.parent.parent!==object||!approvedMediaResolve(node.parent.parent,bindings)||target!=='main'))diagnostic(add,'ARCH-CONFIG-001',file,'unapproved package alias');
    if(key&&['root','input','entry','publicDir'].includes(key)){
     const values=literalInput(node.initializer);
     const expected=key==='root'?'.':entries[target];
     if(key==='publicDir'&&node.initializer.kind===ts.SyntaxKind.FalseKeyword){}else if(!values||values.length!==1||normalize(values[0]!)!==expected)diagnostic(add,'ARCH-CONFIG-001',file,`unapproved ${key} entry`);
    }
    if(key&&['worker','optimizeDeps'].includes(key))diagnostic(add,'ARCH-CONFIG-001',file,`unclassified ${key} build graph`);
   }
   if(ts.isSpreadAssignment(node))diagnostic(add,'ARCH-CONFIG-001',file,'spread configuration cannot hide source inputs');
   ts.forEachChild(node,visit);
  };visit(source);closure.add(absolute);
 }
 const forge='forge.config.cjs';const forgePath=path.join(cwd,forge);
 if(fs.existsSync(forgePath)){
  closure.add(forgePath);const source=ts.createSourceFile(forge,fs.readFileSync(forgePath,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const found:string[]=[];
  const visit=(node:ts.Node):void=>{if(ts.isPropertyAssignment(node)&&node.name.getText(source)==='entry'){if(ts.isStringLiteralLike(node.initializer))found.push(node.initializer.text);else diagnostic(add,'ARCH-CONFIG-001',forge,'nonliteral Forge source entry');}ts.forEachChild(node,visit);};visit(source);
  for(const entry of found)if(!fs.existsSync(path.join(cwd,entry)))diagnostic(add,'ARCH-CONFIG-001',forge,`missing Forge entry ${entry}`);
  if(JSON.stringify(found)!==JSON.stringify([entries.main,entries.preload]))diagnostic(add,'ARCH-CONFIG-001',forge,'Forge must map only the fixed Main and Preload entries');
 }else diagnostic(add,'ARCH-CONFIG-001',forge,'missing protected Forge config');
 const scanSources=(directory:string):void=>{
  if(!fs.existsSync(directory))return;
  for(const entry of fs.readdirSync(directory,{withFileTypes:true})){
   const absolute=path.join(directory,entry.name);if(entry.isDirectory()){scanSources(absolute);continue;}if(entry.isSymbolicLink()||! /\.[cm]?[jt]sx?$/.test(entry.name))continue;
   const relative=normalize(path.relative(cwd,absolute));const target=(['main','preload','renderer'] as const).find(value=>relative.startsWith(sourceRoot(value)));
   if(!target)continue;const source=ts.createSourceFile(absolute,fs.readFileSync(absolute,'utf8'),ts.ScriptTarget.Latest,true);
   const visit=(node:ts.Node):void=>{
    if(ts.isNewExpression(node)&&node.expression.getText(source)==='URL'&&node.arguments?.[1]?.getText(source)==='import.meta.url'){
     const input=node.arguments[0];if(!input||!ts.isStringLiteralLike(input))diagnostic(add,'ARCH-CLASS-001',relative,'nonliteral build URL input');
     else {const referenced=path.resolve(path.dirname(absolute),input.text);closure.add(referenced);checkRuntimeModule(cwd,referenced,target,false,add);}
    }ts.forEachChild(node,visit);
   };visit(source);
  }
 };scanSources(path.join(cwd,'src'));
 const publicDirectory=path.join(cwd,'public');if(fs.existsSync(publicDirectory)&&fs.readdirSync(publicDirectory).length)diagnostic(add,'ARCH-CLASS-001','public/','unclassified copied public inputs');
 return [...closure];
}
function approvedMediaResolve(node:ts.Node,bindings:Map<string,{exported:string;from:string}>):boolean {
 if(!ts.isPropertyAssignment(node)||!ts.isObjectLiteralExpression(node.initializer)||node.initializer.properties.length!==1)return false;
 const alias=node.initializer.properties[0];if(!alias||!ts.isPropertyAssignment(alias)||!ts.isIdentifier(alias.name)||alias.name.text!=='alias'||!ts.isArrayLiteralExpression(alias.initializer)||alias.initializer.elements.length!==1)return false;
 const entry=alias.initializer.elements[0];if(!entry||!ts.isObjectLiteralExpression(entry)||entry.properties.length!==2)return false;
 const [find,replacement]=entry.properties;
 if(!find||!replacement||!ts.isPropertyAssignment(find)||!ts.isIdentifier(find.name)||find.name.text!=='find'||!ts.isStringLiteralLike(find.initializer)||find.initializer.text!=='mediabunny'||!ts.isPropertyAssignment(replacement)||!ts.isIdentifier(replacement.name)||replacement.name.text!=='replacement')return false;
 const call=replacement.initializer;if(!ts.isCallExpression(call)||!ts.isIdentifier(call.expression)||call.arguments.length!==1)return false;
 const binding=bindings.get(call.expression.text);if(binding?.from!=='node:url'||binding.exported!=='fileURLToPath')return false;
 const url=call.arguments[0];if(!url||!ts.isNewExpression(url)||!ts.isIdentifier(url.expression)||url.expression.text!=='URL'||url.arguments?.length!==2)return false;
 return !!url.arguments[0]&&ts.isStringLiteralLike(url.arguments[0])&&url.arguments[0].text==='./'+mediaBrowserBundle&&url.arguments[1]?.getText()==='import.meta.url';
}
const importClosureCache=new Map<string,{digest:string;specifiers:string[]}>();
/** Include config imports and all admitted production inputs in watch invalidation. */
export function executableFingerprintFiles(cwd:string):string[] {
 const files=new Set<string>();
 const visit=(absolute:string):void=>{
  if(files.has(absolute)||!fs.existsSync(absolute))return;const stat=fs.lstatSync(absolute);
  if(stat.isSymbolicLink()){files.add(absolute);return;}
  if(stat.isDirectory()){for(const entry of fs.readdirSync(absolute).sort())visit(path.join(absolute,entry));return;}
  files.add(absolute);
  if(!/\.[cm]?[jt]sx?$/.test(absolute))return;
  const text=fs.readFileSync(absolute,'utf8');const digest=createHash('sha256').update(text).digest('hex');let record=importClosureCache.get(absolute);
  if(!record||record.digest!==digest){
   const specifiers:string[]=[];const source=ts.createSourceFile(absolute,text,ts.ScriptTarget.Latest,true);
   const walk=(node:ts.Node):void=>{
    if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteralLike(node.moduleSpecifier))specifiers.push(node.moduleSpecifier.text);
    if(ts.isCallExpression(node)&&((ts.isIdentifier(node.expression)&&node.expression.text==='require')||node.expression.kind===ts.SyntaxKind.ImportKeyword)&&node.arguments[0]&&ts.isStringLiteralLike(node.arguments[0]))specifiers.push(node.arguments[0].text);
    ts.forEachChild(node,walk);
   };walk(source);record={digest,specifiers};importClosureCache.set(absolute,record);
  }
  for(const specifier of record.specifiers.filter(value=>value.startsWith('.'))){
   const base=path.resolve(path.dirname(absolute),specifier);for(const candidate of [base,`${base}.ts`,`${base}.tsx`,`${base}.js`,`${base}.cjs`,`${base}.mjs`,`${base}.json`,path.join(base,'index.ts')])if(fs.existsSync(candidate)&&fs.statSync(candidate).isFile()){visit(candidate);break;}
  }
 };
 for(const file of ['src','web','public','index.html','forge.config.cjs','vite.main.config.ts','vite.preload.config.ts','vite.renderer.config.ts','package.json','package-lock.json','architecture/policy.json','architecture/exceptions.json','architecture/platform-ownership.json','tsconfig.base.json','tsconfig.shared.json','tsconfig.main.json','tsconfig.preload.json','tsconfig.renderer.json','scripts/arch-boundaries.ts','scripts/arch-check.ts'])visit(path.join(cwd,file));
 return [...files].sort();
}
export const runtimeEntry=(target:Target)=>entries[target];

export function executableFingerprint(cwd=process.cwd()):string {
 const hash=createHash('sha256');for(const file of executableFingerprintFiles(cwd)){hash.update(file);hash.update(fs.lstatSync(file).isSymbolicLink()?fs.readlinkSync(file):fs.readFileSync(file));}return hash.digest('hex');
}
