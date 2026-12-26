import fs from 'node:fs';
import path from 'node:path';
import { builtinModules } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { cruise } from 'dependency-cruiser';
import { auditExecutableSources } from './architecture/executable-sources';
import { auditStorageOwnership } from './architecture/storage-ownership';
import { auditSharedPurity,auditFeatureEdge,auditFeatureNamespace } from './architecture/shared-policy';

export interface Diagnostic {id:string;file:string;target:string;owner:string;replacement:string}
export interface Audit {status:'PASS'|'FAIL';diagnostics:Diagnostic[];files:number;edges:number;programs:Record<string,number>}
type Root='electron-main'|'electron-preload'|'electron-renderer'|'shared';
const roots:Root[]=['electron-main','electron-preload','electron-renderer','shared'];
const names:Record<Root,string>={'electron-main':'main','electron-preload':'preload','electron-renderer':'renderer',shared:'shared'};
const builtins=new Set(builtinModules.flatMap(name=>[name,name.replace(/^node:/,''),`node:${name.replace(/^node:/,'')}`]));
const normalize=(value:string)=>value.replaceAll('\\','/');
const sourceFile=(value:string)=>/\.(?:[cm]?[jt]sx?)$/.test(value);
export function auditRoot(value:string):Root|undefined {return roots.find(root=>normalize(value).startsWith(`src/${root}/`));}
function testRoot(value:string):Root|undefined {const name=normalize(value);return name.startsWith('tests/main/')?'electron-main':name.startsWith('tests/renderer/')?'electron-renderer':name.startsWith('tests/shared/')?'shared':/^tests\/electron\/.*\/main\/.*\.tsx?$/.test(name)?'electron-main':/^tests\/electron\/.*\/preload\/.*\.tsx?$/.test(name)?'electron-preload':/^tests\/electron\/.*\/renderer\/.*\.tsx?$/.test(name)?'electron-renderer':undefined;}
export async function audit(cwd=process.cwd(),options:{cruiser?:boolean;apis?:boolean}={}):Promise<Audit> {
 const diagnostics:Diagnostic[]=[];const keys=new Set<string>();let edgeCount=0;
 const add=(id:string,file:string,target:string,owner='architecture policy',replacement='Use the owning process public API or runtime-neutral shared contract')=>{const key=`${id}|${file}|${target}`;if(!keys.has(key)){keys.add(key);diagnostics.push({id,file,target,owner,replacement});}};
 auditExecutableSources(cwd,add);
 const relative=(value:string)=>normalize(path.relative(cwd,value));
 const walk=(directory:string):string[]=>{if(!fs.existsSync(directory))return [];return fs.readdirSync(directory,{withFileTypes:true}).flatMap(entry=>{const item=path.join(directory,entry.name);if(entry.isSymbolicLink()){add('ARCH-SYMLINK-001',relative(item),'symlink');return [];}return entry.isDirectory()?walk(item):[item];});};
 const sources=walk(path.join(cwd,'src')).filter(sourceFile);
 const tests=walk(path.join(cwd,'tests')).filter(sourceFile).filter(file=>testRoot(relative(file)));
 const policy=JSON.parse(fs.readFileSync(path.join(cwd,'architecture/policy.json'),'utf8'));
 if(policy.schemaVersion!==1||JSON.stringify(policy.roots)!==JSON.stringify(roots)||policy.cruise?.tsPreCompilationDeps!==true||policy.cruise?.detectJSDocImports!==true||policy.cruise?.detectImportsInAmbientModules!==true)add('ARCH-CONFIG-001','architecture/policy.json','pre-compilation and classification settings');
 const expectedExternal={'shared':['zod'],'electron-renderer':['react','react-dom','zod'],'electron-preload':['electron','zod'],'electron-main':['electron','zod','@hyzyla/pdfium','mediabunny','fflate','@xmldom/xmldom','tinyld']};
 if(JSON.stringify(policy.publicMain)!==JSON.stringify(['ipc/public.ts','persistence/public.ts','startup/delivery.ts','security/credentials.ts'])||JSON.stringify(policy.publicRenderer)!==JSON.stringify(['client/desktop.ts','client/types.ts']))add('ARCH-CONFIG-001','architecture/policy.json','public surface policy drift');
 if(JSON.stringify(policy.external)!==JSON.stringify(expectedExternal))add('ARCH-CONFIG-001','architecture/policy.json','external allowlist drift');
 const declaredOwners=readOwnership(cwd,add);const ownerCalls=new Map<string,number>();
 const configs=new Map<Root,ts.ParsedCommandLine>();const programs=new Map<Root,ts.Program>();const memberships:Record<string,number>={};
 for(const root of roots){
  const configPath=path.join(cwd,`tsconfig.${names[root]}.json`);
  const config=ts.readConfigFile(configPath,ts.sys.readFile);
  const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,cwd,undefined,configPath);
  configs.set(root,parsed);
  const opt=parsed.options;
  if(config.error||parsed.errors.length||opt.strict!==true||opt.noUncheckedIndexedAccess!==true||opt.exactOptionalPropertyTypes!==true||opt.skipLibCheck!==false||opt.verbatimModuleSyntax!==true||opt.noEmit!==true||opt.module!==ts.ModuleKind.ESNext||opt.moduleResolution!==ts.ModuleResolutionKind.Bundler||opt.paths||opt.baseUrl||parsed.projectReferences?.length)add('ARCH-CONFIG-001',relative(configPath),'effective compiler settings');
  const libs=opt.lib??[];const ambient=opt.types??[];
  if(root==='shared'&&(JSON.stringify(libs)!==JSON.stringify(['lib.es2022.d.ts'])||ambient.length))add('ARCH-CONFIG-001',relative(configPath),'shared must compile ES-only with types:[]');
  if(root==='electron-renderer'&&(ambient.some(value=>!['react','react-dom'].includes(value))||libs.some(value=>!/lib\.(es2022|dom|dom.iterable)\.d\.ts/.test(value))))add('ARCH-CONFIG-001',relative(configPath),'Renderer ambient authority');
  const program=ts.createProgram({rootNames:parsed.fileNames,options:opt});programs.set(root,program);memberships[root]=program.getSourceFiles().length;
  for(const item of program.getSourceFiles()){
   const realFile=fs.existsSync(item.fileName)?fs.realpathSync(item.fileName):item.fileName;
   const name=relative(realFile);
   if(realFile!==path.resolve(item.fileName)&&!name.includes('node_modules/'))add(root==='shared'?'ARCH-SHARED-001':'ARCH-PROC-001',relative(configPath),`declaration realpath ${name}`);
   if(name.includes('node_modules/')){
    if((root==='shared'||root==='electron-renderer')&&(/node_modules\/(?:@types\/node|electron)\//.test(name)||(root==='shared'&&/node_modules\/@types\/(react|react-dom)\//.test(name))))add(root==='shared'?'ARCH-SHARED-001':'ARCH-PROC-001',relative(configPath),name);
    if(root==='shared'&&/node_modules\/typescript\/lib\/lib\.(dom|webworker|scripthost)/.test(name))add('ARCH-SHARED-001',relative(configPath),name);
   }else if(path.isAbsolute(item.fileName)&&(!name.startsWith('../'))){
    const owner=auditRoot(name)??testRoot(name);
    if(owner!==root&&owner!=='shared')add(root==='shared'?'ARCH-SHARED-001':'ARCH-PROC-001',relative(configPath),name);
   }else add('ARCH-DEP-001',relative(configPath),name);
  }
 }
 const graph=new Map<string,Set<string>>();
 function edge(file:string,specifier:string,root:Root,reference=false):void {
  edgeCount++;const parsed=configs.get(root)!;
  let resolved=reference?path.resolve(path.dirname(file),specifier):ts.resolveModuleName(specifier,file,parsed.options,ts.sys).resolvedModule?.resolvedFileName;
  const local=relative(file);const isNode=builtins.has(specifier)||specifier.startsWith('node:');
  if(local.startsWith('src/electron-main/')&&/^(?:node:)?(?:https?|http2|net|tls|dns|dgram)$/.test(specifier))add('ARCH-NETWORK-001',local,specifier,'src/electron-main/features/content/services.ts','Use the fixed-origin Content service adapter');
  if(isNode){
   if(root!=='electron-main')add(root==='shared'?'ARCH-SHARED-001':'ARCH-API-001',local,specifier);
   else if(root==='electron-main'&&/^src\/electron-main\/features\/[^/]+\//.test(local)&&!['node:crypto','crypto'].includes(specifier))add('ARCH-OWNER-001',local,specifier,'Main persistence or approved public infrastructure');
   if(!local.startsWith('tests/')&&/^(?:node:)?(?:child_process|module|vm|worker_threads)$/.test(specifier))add('ARCH-API-001',local,specifier);
   if(!local.startsWith('tests/')&&/^(?:node:)?fs(?:\/promises)?$/.test(specifier)&&!local.startsWith('src/electron-main/persistence/')&&!local.startsWith('src/electron-main/security/'))add('ARCH-OWNER-001',local,specifier,'src/electron-main/persistence/','Request a scoped storage handle');
   return;
  }
  if(!resolved){
   if(specifier.endsWith('.css')&&root==='electron-renderer'&&fs.existsSync(path.resolve(path.dirname(file),specifier)))return;
   add('ARCH-UNRESOLVED-001',local,specifier);return;
  }
  if(!fs.existsSync(resolved)){add('ARCH-UNRESOLVED-001',local,specifier);return;}
  const target=relative(resolved);
  const parts=path.relative(cwd,resolved).split(path.sep);let component=cwd;
  for(const part of parts){component=path.join(component,part);if(fs.existsSync(component)&&fs.lstatSync(component).isSymbolicLink())add('ARCH-SYMLINK-001',local,target);}
  resolved=fs.realpathSync(resolved);
  const actual=relative(resolved);
  if(actual==='src/electron-main/startup/delivery.ts'&&!['src/electron-main/features/content/store.ts','src/electron-main/startup/delivery.ts'].includes(local)&&!local.startsWith('tests/'))add('ARCH-OWNER-001',local,actual,'Content owner','Deliver only approved text through the Content owner');
  if(actual==='src/electron-main/security/credentials.ts'&&local!=='src/electron-main/features/content/account.ts'&&!local.startsWith('tests/'))add('ARCH-OWNER-001',local,actual,'Content account owner','Use named account commands');
  auditFeatureEdge(local,actual,add);const targetRoot=auditRoot(actual)??testRoot(actual);
  if(targetRoot&&targetRoot!==root&&targetRoot!=='shared')add(root==='shared'?'ARCH-SHARED-001':'ARCH-PROC-001',local,actual);
  if(actual.includes('node_modules/')){
   const pkg=specifier.startsWith('@')?specifier.split('/').slice(0,2).join('/'):specifier.split('/')[0]!;
   if(['@hyzyla/pdfium','mediabunny','fflate','@xmldom/xmldom','tinyld'].includes(pkg)&&local.startsWith('src/')&&local!=='src/electron-main/features/content/import-processing.ts')add('ARCH-EXTERNAL-001',local,specifier,'Content import parser','Use the named import commands');
   if(!policy.external[root].includes(pkg)&&!(local.startsWith('tests/')&&pkg==='vitest'))add(root==='shared'?'ARCH-SHARED-001':'ARCH-EXTERNAL-001',local,specifier);
   if(local.startsWith('src/')&&pkg==='electron'&&((root==='electron-preload'&&!['src/electron-preload/bridge.ts','src/electron-preload/transport.ts'].includes(local))||(root==='electron-main'&&!/^src\/electron-main\/(startup|ipc|security)\//.test(local))))add('ARCH-API-001',local,specifier,'exact Electron adapters');
   return;
  }
  if(!targetRoot){add('ARCH-CLASS-001',local,actual,'classified process sources','Move executable code into its owning process root');add('ARCH-DEP-001',local,actual,'source roots','Move neutral types to shared; never import tools/build artifacts');}
  if(actual.startsWith('tests/')&&local.startsWith('src/'))add('ARCH-DEP-001',local,actual);
  const edges=graph.get(local)??new Set<string>();edges.add(actual);graph.set(local,edges);
  const ownFeature=local.match(/^src\/(?:electron-main|electron-renderer)\/features\/([^/]+)\//)?.[1];const targetFeature=actual.match(/^src\/(?:electron-main|electron-renderer)\/features\/([^/]+)\//)?.[1];
  if(targetFeature&&targetRoot===root){
   if(root==='electron-main'&&actual.endsWith('/index.ts')&&local!=='src/electron-main/generated/features.generated.ts'&&!local.startsWith('tests/'))add('ARCH-OWNER-001',local,actual,'generated Main composition','Import only private own feature files; composition instantiates the feature');
   if(ownFeature&&ownFeature!==targetFeature)add('ARCH-DEP-001',local,actual,'feature-local public contracts');
   if(!ownFeature&&!local.includes('/generated/')&&!local.startsWith('tests/'))add('ARCH-DEP-001',local,actual,'generated composition');
   if(local.includes('/generated/')&&!/\/(?:index\.ts|entrypoint\.tsx)$/.test(actual))add('ARCH-DEP-001',local,actual,'feature entrypoint');
  }
  if(ownFeature&&targetRoot==='shared'){
   const sharedFeature=actual.match(/^src\/shared\/(?:contracts\/([^/]+)\/|schemas\/([^/.]+)\.ts)/);
   const id=sharedFeature?.[1]??sharedFeature?.[2];
   if(id&&id!==ownFeature)add('ARCH-DEP-001',local,actual,'own feature contract');
  }
  if(ownFeature&&targetRoot===root&&!targetFeature){
   const within=actual.replace(`src/${root}/`,'');
   const publicAllowed=root==='electron-main'?policy.publicMain.includes(within):root==='electron-renderer'?(policy.publicRenderer.includes(within)||within.startsWith('primitives/')):false;
   if(!publicAllowed)add('ARCH-DEP-001',local,actual,'approved Platform public API');
  }
  if(declaredOwners.has(actual)&&local!==actual&&local!==path.posix.join(path.posix.dirname(actual),'index.ts')&&local!=='src/electron-main/generated/features.generated.ts'&&!local.startsWith('tests/'))add('ARCH-OWNER-001',local,actual,'feature Main entrypoint','Instantiate the owner once through generated composition');
  if(actual.includes('/persistence/')&&!local.startsWith('tests/')&&!local.includes('/persistence/')&&!(local==='src/electron-main/generated/features.generated.ts'||actual.endsWith('/persistence/public.ts')||(local==='src/electron-main/startup/delivery.ts'&&actual==='src/electron-main/persistence/export.ts')))add('ARCH-OWNER-001',local,actual,'generated Main composition');
 }
 // Keep tests outside the production programs. Tests of the same process share
 // their own compiler and declaration graph, with the owning root's options.
 const testPrograms=new Map<Root,ts.Program>();
 for(const root of roots){
  const rootNames=tests.filter(file=>testRoot(relative(file))===root);
  if(rootNames.length)testPrograms.set(root,ts.createProgram({rootNames,options:configs.get(root)!.options}));
 }
 for(const absolute of [...sources,...tests]){
  const file=relative(absolute);const root=auditRoot(file)??testRoot(file);
  if(!root){add('ARCH-CLASS-001',file,'unclassified production source');continue;}
  const owningProgram=programs.get(root)!;
  const program=testRoot(file)?testPrograms.get(root)!:owningProgram;
  const source=program.getSourceFile(absolute);
  if(!source){add('ARCH-CLASS-001',file,'source outside the owning TypeScript program','classified TypeScript process sources','Use a .ts/.tsx file in its declared process program');continue;}
  for(const ref of source.referencedFiles)edge(absolute,ref.fileName,root,true);
  for(const ref of source.typeReferenceDirectives){const result=ts.resolveTypeReferenceDirective(ref.fileName,absolute,configs.get(root)!.options,ts.sys).resolvedTypeReferenceDirective;if(result?.resolvedFileName)edge(absolute,path.relative(path.dirname(absolute),result.resolvedFileName),root,true);else add('ARCH-UNRESOLVED-001',file,ref.fileName);}
  auditStorageOwnership(source,program.getTypeChecker(),file,declaredOwners,add);
  auditSharedPurity(source,program.getTypeChecker(),file,add);
  auditFeatureNamespace(source,program.getTypeChecker(),file,add);
  if(root==='shared'&&file.startsWith('src/shared/'))auditSharedInitialization(source,program.getTypeChecker(),file,add);
  const visited=new Set<string>();const visitedNodes=new Set<ts.Node>();
  const visit=(node:ts.Node):void=>{if(visitedNodes.has(node))return;visitedNodes.add(node);
   let spec:string|undefined;
   if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteralLike(node.moduleSpecifier))spec=node.moduleSpecifier.text;
   if(ts.isImportTypeNode(node)&&ts.isLiteralTypeNode(node.argument)&&ts.isStringLiteralLike(node.argument.literal))spec=node.argument.literal.text;
   if(ts.isExternalModuleReference(node)&&node.expression&&ts.isStringLiteralLike(node.expression))spec=node.expression.text;
   if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword){const arg=node.arguments[0];if(arg&&ts.isStringLiteralLike(arg))spec=arg.text;else add('ARCH-API-001',file,'nonliteral dynamic import');}
   if(spec&&!visited.has(`${node.pos}:${spec}`)){visited.add(`${node.pos}:${spec}`);edge(absolute,spec,root);}
   if(options.apis!==false)api(node,source,program.getTypeChecker(),root,file,add,declaredOwners,ownerCalls);
   ts.forEachChild(node,visit);
   for(const comment of ts.getJSDocCommentsAndTags(node))ts.forEachChild(comment,visit);
  };
  visit(source);
  for(const directive of ['@ts-ignore','@ts-nocheck','@ts-expect-error','eslint-disable','biome-ignore'])if(source.text.includes(directive))add('ARCH-SUPPRESS-001',file,directive);
 }
 // dependency-cruiser independently scans every root, retaining erased edges and ambient/JSDoc imports.
 if(options.cruiser!==false){for(const root of roots){
  const input=sources.filter(file=>auditRoot(relative(file))===root);
  if(!input.length)continue;
  try{
   const previousCwd=process.cwd();process.chdir(cwd);let result;try{result=await cruise(input.map(relative),{baseDir:cwd,...policy.cruise,detectProcessBuiltinModuleCalls:true,doNotFollow:{path:'node_modules'},tsConfig:{fileName:path.join(cwd,`tsconfig.${names[root]}.json`)},outputType:'json'});}finally{process.chdir(previousCwd);}
   const parsed=typeof result.output==='string'?JSON.parse(result.output):result.output;
   for(const mod of parsed.modules??[]){const file=path.resolve(cwd,mod.source);const owner=auditRoot(relative(file));if(!owner)continue;for(const dep of mod.dependencies??[])if(dep.module)edge(file,dep.module,owner);}
  }catch(error){add('ARCH-CONFIG-001',`tsconfig.${names[root]}.json`,`dependency-cruiser failed: ${error instanceof Error?error.message:'unknown'}`);}
 }}
 const visiting=new Set<string>(),done=new Set<string>();function cycle(file:string):void{if(visiting.has(file)){add('ARCH-CYCLE-001',file,'dependency cycle');return;}if(done.has(file))return;visiting.add(file);for(const target of graph.get(file)??[])cycle(target);visiting.delete(file);done.add(file);}for(const file of graph.keys())cycle(file);
 for(const name of ['vite.main.config.ts','vite.preload.config.ts','vite.renderer.config.ts']){const filename=path.join(cwd,name);if(fs.existsSync(filename)&&/no-sandbox|disable-web-security/.test(fs.readFileSync(filename,'utf8')))add('ARCH-CONFIG-001',name,'unreviewed bundler security override');}
 exceptions(cwd,diagnostics,add);
 return {status:diagnostics.length?'FAIL':'PASS',diagnostics,files:sources.length+tests.length,edges:edgeCount,programs:memberships};
}
type Add=(id:string,file:string,target:string,owner?:string,replacement?:string)=>void;
const browserStorage=new Set(['localStorage','sessionStorage','indexedDB','caches','cookie','cookieStore','serviceWorker','showOpenFilePicker','showSaveFilePicker','showDirectoryPicker','getDirectory','requestFileSystem','webkitRequestFileSystem']);
const filesystemWrites=new Set(['appendFile','appendFileSync','writeFile','writeFileSync','write','writeSync','writev','writevSync','rename','renameSync','unlink','unlinkSync','mkdir','mkdirSync','rmdir','rmdirSync','rm','rmSync','open','openSync','createWriteStream','truncate','truncateSync','ftruncate','ftruncateSync','copyFile','copyFileSync','cp','cpSync','chmod','chmodSync','fchmod','fchmodSync','chown','chownSync','fchown','fchownSync','lchown','lchownSync','utimes','utimesSync','futimes','futimesSync','lutimes','lutimesSync','symlink','symlinkSync','link','linkSync','mkdtemp','mkdtempSync']);
const electronAdapters=new Map([['safeStorage','src/electron-main/security/credentials.ts'],['contextBridge','src/electron-preload/bridge.ts'],['ipcRenderer','src/electron-preload/transport.ts'],['ipcMain','src/electron-main/ipc/public.ts'],['BrowserWindow','src/electron-main/startup/window.ts']]);
const looseSchemaCapabilities=new Set(['object','looseObject','passthrough','nonstrict','strip','catch','default','transform','preprocess','coerce']);
const ambientForbidden=new Set(['window','document','navigator','process','Buffer','require','global','__dirname','__filename','setTimeout','setInterval','queueMicrotask','fetch','URL','WebSocket','Worker','localStorage','indexedDB','NodeJS','Electron','React','JSX','HTMLElement','DOMException']);
function auditSharedInitialization(source:ts.SourceFile,checker:ts.TypeChecker,file:string,add:Add):void {
 const declarationFiles=(node:ts.Node):string[]=>{let symbol=checker.getSymbolAtLocation(node);if(symbol&&(symbol.flags&ts.SymbolFlags.Alias)){try{symbol=checker.getAliasedSymbol(symbol);}catch{}}return (symbol?.declarations??[]).map(item=>normalize(item.getSourceFile().fileName));};
 const analyzingHelpers=new Set<ts.Node>();
 const helper=(expression:ts.Expression):boolean=>{
  let symbol=checker.getSymbolAtLocation(expression);if(symbol&&(symbol.flags&ts.SymbolFlags.Alias)){try{symbol=checker.getAliasedSymbol(symbol);}catch{}}
  for(const declaration of symbol?.declarations??[]){
   if(!normalize(declaration.getSourceFile().fileName).includes('/src/shared/'))continue;
   const fn=ts.isFunctionDeclaration(declaration)?declaration:ts.isVariableDeclaration(declaration)&&declaration.initializer&&(ts.isArrowFunction(declaration.initializer)||ts.isFunctionExpression(declaration.initializer))?declaration.initializer:undefined;
   if(!fn?.body||fn.asteriskToken||ts.getModifiers(fn)?.some(modifier=>modifier.kind===ts.SyntaxKind.AsyncKeyword)||analyzingHelpers.has(fn))continue;
   analyzingHelpers.add(fn);
   const defaultsPure=fn.parameters.every(parameter=>!parameter.initializer||pure(parameter.initializer));
   const bodyPure=ts.isBlock(fn.body)?fn.body.statements.every(statement=>ts.isReturnStatement(statement)?!statement.expression||pure(statement.expression):ts.isVariableStatement(statement)?!!(statement.declarationList.flags&ts.NodeFlags.Const)&&statement.declarationList.declarations.every(item=>!item.initializer||pure(item.initializer)):ts.isTypeAliasDeclaration(statement)||ts.isInterfaceDeclaration(statement)||ts.isEmptyStatement(statement)):pure(fn.body);
   analyzingHelpers.delete(fn);if(defaultsPure&&bodyPure)return true;
  }return false;
 };
 const fromZod=(expression:ts.Expression):boolean=>{
  if(ts.isIdentifier(expression))return declarationFiles(expression).some(name=>/node_modules\/zod\//.test(name));
  if(ts.isPropertyAccessExpression(expression)||ts.isElementAccessExpression(expression))return fromZod(expression.expression);
  if(ts.isCallExpression(expression))return fromZod(expression.expression);
  return false;
 };
 const pure=(node:ts.Expression):boolean=>{
  if(ts.isParenthesizedExpression(node)||ts.isAsExpression(node)||ts.isTypeAssertionExpression(node)||ts.isSatisfiesExpression(node))return pure(node.expression);
  if(ts.isIdentifier(node)||ts.isLiteralExpression(node)||node.kind===ts.SyntaxKind.TrueKeyword||node.kind===ts.SyntaxKind.FalseKeyword||node.kind===ts.SyntaxKind.NullKeyword)return true;
  if(ts.isArrowFunction(node)||ts.isFunctionExpression(node))return true;
  if(ts.isArrayLiteralExpression(node))return node.elements.every(item=>!ts.isSpreadElement(item)&&pure(item));
  if(ts.isObjectLiteralExpression(node))return node.properties.every(item=>ts.isPropertyAssignment(item)?!ts.isComputedPropertyName(item.name)&&pure(item.initializer):ts.isShorthandPropertyAssignment(item)||ts.isMethodDeclaration(item));
  if(ts.isPropertyAccessExpression(node))return pure(node.expression);
  if(ts.isElementAccessExpression(node))return !!node.argumentExpression&&pure(node.expression)&&pure(node.argumentExpression);
  if(ts.isPrefixUnaryExpression(node))return [ts.SyntaxKind.PlusToken,ts.SyntaxKind.MinusToken,ts.SyntaxKind.ExclamationToken,ts.SyntaxKind.TildeToken].includes(node.operator)&&pure(node.operand);
  if(ts.isBinaryExpression(node))return node.operatorToken.kind<ts.SyntaxKind.FirstAssignment&&pure(node.left)&&pure(node.right);
  if(ts.isConditionalExpression(node))return pure(node.condition)&&pure(node.whenTrue)&&pure(node.whenFalse);
  if(ts.isTemplateExpression(node))return node.templateSpans.every(span=>pure(span.expression));
  if(ts.isCallExpression(node)){
   const type=checker.getTypeAtLocation(node);const executing=ts.isPropertyAccessExpression(node.expression)&&['parse','safeParse','parseAsync','safeParseAsync','spa','implement'].includes(node.expression.name.text);const schema=!executing&&fromZod(node.expression)&&!!checker.getPropertyOfType(type,'_def')&&!!checker.getPropertyOfType(type,'parse');
   return (schema||helper(node.expression))&&node.arguments.every(pure);
  }
  return false;
 };
 for(const statement of source.statements){
  const definition=ts.isImportDeclaration(statement)||ts.isExportDeclaration(statement)||ts.isFunctionDeclaration(statement)||ts.isInterfaceDeclaration(statement)||ts.isTypeAliasDeclaration(statement)||ts.isEmptyStatement(statement);
  if(definition)continue;
  if(ts.isVariableStatement(statement)&&statement.declarationList.declarations.every(declaration=>!declaration.initializer||pure(declaration.initializer)))continue;
  add('ARCH-SHARED-001',file,`initialization effect ${ts.SyntaxKind[statement.kind]} at line ${source.getLineAndCharacterOfPosition(statement.getStart(source)).line+1}`,'pure shared schemas and helpers','Use declarative schema construction; execute effects only in their owning process');
 }
}
function api(node:ts.Node,source:ts.SourceFile,checker:ts.TypeChecker,root:Root,file:string,add:Add,declaredOwners:Set<string>,ownerCalls:Map<string,number>):void {
 if(file==='src/electron-main/features/content/import-processing.ts'){
  const packages=['@hyzyla/pdfium','mediabunny','fflate','@xmldom/xmldom','tinyld'];
  const imports:Record<string,readonly string[]>={'@hyzyla/pdfium/inline':['PDFiumLibrary'],mediabunny:['MP3','MP4','QTFF','WAVE','BufferSource','BufferTarget','EncodedAudioPacketSource','EncodedPacketSink','Input','Mp4OutputFormat','Output'],'fflate/browser':['Inflate'],'@xmldom/xmldom':['DOMParser'],tinyld:['detectAll']};
  const packageName=(name:string)=>name.startsWith('@')?name.split('/').slice(0,2).join('/'):name.split('/')[0]!;
  if(ts.isExportDeclaration(node)&&node.moduleSpecifier&&ts.isStringLiteralLike(node.moduleSpecifier)&&packages.includes(packageName(node.moduleSpecifier.text)))add('ARCH-EXTERNAL-001',file,node.moduleSpecifier.text,'bounded Content import parser','Export only bounded domain operations, never dependency capabilities');
  if(ts.isImportDeclaration(node)&&ts.isStringLiteralLike(node.moduleSpecifier)&&packages.includes(packageName(node.moduleSpecifier.text))){
   const names=node.importClause?.namedBindings;const allowed=imports[node.moduleSpecifier.text];
   if(!allowed||node.importClause?.name||!names||!ts.isNamedImports(names)||names.elements.some(item=>!allowed.includes(item.propertyName?.text??item.name.text)))add('ARCH-EXTERNAL-001',file,node.moduleSpecifier.text,'bounded Content import parser','Import only the admitted byte parsers and in-memory media adapters');
  }
  if(ts.isCallExpression(node)&&(node.expression.kind===ts.SyntaxKind.ImportKeyword||ts.isIdentifier(node.expression)&&node.expression.text==='require')){
   const specifier=node.arguments[0];if(specifier&&ts.isStringLiteralLike(specifier)&&packages.includes(packageName(specifier.text)))add('ARCH-EXTERNAL-001',file,specifier.text,'bounded Content import parser','Use the exact static named parser imports');
  }
 }
 if(root==='shared'&&(ts.isInterfaceDeclaration(node)||ts.isTypeAliasDeclaration(node))&&['Window','Document','HTMLElement','URL','Buffer','Process','MessagePort'].includes(node.name.text))add('ARCH-SHARED-001',file,node.name.text,'runtime-neutral contracts','Do not declare platform ambient types');
 const name=ts.isIdentifier(node)?node.text:ts.isStringLiteralLike(node)?node.text:undefined;
 const parent=node.parent;
 if(file.startsWith('src/')&&name&&['setUsePlainTextEncryption','use-mock-keychain','password-store'].includes(name))add('ARCH-API-001',file,name,'protected OS credential storage','Never enable credential fallback or override the OS backend');
 const member=(ts.isPropertyAccessExpression(node)?node.name.text:ts.isElementAccessExpression(node)&&node.argumentExpression&&ts.isStringLiteralLike(node.argumentExpression)?node.argumentExpression.text:undefined);
 const symbolAt=(item:ts.Node)=>{let symbol=checker.getSymbolAtLocation(item);if(symbol&&(symbol.flags&ts.SymbolFlags.Alias)){try{symbol=checker.getAliasedSymbol(symbol);}catch{}}return symbol;};
 if(root==='electron-main'&&file.startsWith('src/')&&ts.isIdentifier(node)){
  const symbol=symbolAt(node);const resolvedName=symbol?.getName();
  const external=(symbol?.declarations??[]).some(declaration=>normalize(declaration.getSourceFile().fileName).includes('node_modules/'));
  if(external&&['fetch','WebSocket','EventSource','net','ClientRequest'].includes(resolvedName??'')&&file!=='src/electron-main/features/content/services.ts')add('ARCH-NETWORK-001',file,node.text,'src/electron-main/features/content/services.ts','Use the fixed-origin Content service adapter');
  if(external&&resolvedName==='safeStorage'&&file!=='src/electron-main/security/credentials.ts')add('ARCH-API-001',file,node.text,'src/electron-main/security/credentials.ts','Use the account owner');
  if(external&&['clipboard','dialog'].includes(resolvedName??'')&&file!=='src/electron-main/startup/delivery.ts')add('ARCH-OWNER-001',file,node.text,'src/electron-main/startup/delivery.ts','Use named approved delivery commands');
 }
 if(root==='shared'&&name&&ambientForbidden.has(name)){
  const symbol=symbolAt(node);const declarations=symbol?.declarations??[];
  const isPropertyKey=(ts.isPropertyAssignment(parent)&&parent.name===node)||(ts.isPropertySignature(parent)&&parent.name===node);
  if(!isPropertyKey&&(!symbol||declarations.some(declaration=>/node_modules\/|lib\.(dom|webworker)/.test(normalize(declaration.getSourceFile().fileName)))))add('ARCH-SHARED-001',file,name,'runtime-neutral shared contracts','Use ES-only pure schemas and serializable DTOs');
 }
 if(root==='electron-renderer'){
  if((name&&browserStorage.has(name))||(member&&browserStorage.has(member)))add('ARCH-STORAGE-001',file,name??member!,'Main resource owner','Use injected feature API');
  if(member==='desktop'&&file!=='src/electron-renderer/client/desktop.ts')add('ARCH-DESKTOP-001',file,'Desktop access','src/electron-renderer/client/desktop.ts','Consume only the API injected into the feature');
  if(name&&['process','Buffer','require','ipcRenderer','ipcMain'].includes(name))add('ARCH-API-001',file,name,'Renderer browser-only runtime');
 }
 if(ts.isCallExpression(node)||ts.isNewExpression(node)){
  const expression=node.expression;const text=expression.getText(source);
  const symbol=symbolAt(ts.isPropertyAccessExpression(expression)?expression.name:expression);
  const resolvedName=symbol?.getName()??text;
  if(resolvedName==='createFeature'&&!file.startsWith('tests/')&&file!=='src/electron-main/generated/features.generated.ts'&&symbol?.declarations?.some(item=>normalize(item.getSourceFile().fileName).includes('/electron-main/features/')))add('ARCH-OWNER-001',file,'createFeature','generated Main composition','Instantiate each feature once in generated composition');
  if(ts.isNewExpression(node)){
   const constructors=checker.getTypeAtLocation(expression).getConstructSignatures();
   const electronWindow=constructors.some(signature=>signature.getReturnType().getSymbol()?.getName()==='BrowserWindow');
   if(electronWindow&&file.startsWith('src/')){
    if(file!=='src/electron-main/startup/window.ts')add('ARCH-API-001',file,'BrowserWindow constructor','src/electron-main/startup/window.ts','Create windows through the sole window adapter');
    const options=node.arguments?.[0];const preferences=options&&ts.isObjectLiteralExpression(options)?options.properties.find(property=>ts.isPropertyAssignment(property)&&property.name.getText(source)==='webPreferences'):undefined;
    const config=preferences&&ts.isPropertyAssignment(preferences)&&ts.isObjectLiteralExpression(preferences.initializer)?preferences.initializer:undefined;
    const required:Record<string,boolean>={nodeIntegration:false,nodeIntegrationInWorker:false,nodeIntegrationInSubFrames:false,contextIsolation:true,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false};
    if(!options||!ts.isObjectLiteralExpression(options)||options.properties.some(property=>ts.isSpreadAssignment(property)||(property.name&&ts.isComputedPropertyName(property.name)))||!config||config.properties.some(property=>ts.isSpreadAssignment(property)||(property.name&&ts.isComputedPropertyName(property.name))))add('ARCH-SECURITY-001',file,'nonliteral/spread BrowserWindow configuration','sole secure window adapter','Use literal explicit secure preferences without spreads');
    for(const [key,expected] of Object.entries(required)){
     const property=config?.properties.find(property=>ts.isPropertyAssignment(property)&&property.name.getText(source)===key);
     if(!property||!ts.isPropertyAssignment(property)||property.initializer.kind!==(expected?ts.SyntaxKind.TrueKeyword:ts.SyntaxKind.FalseKeyword))add('ARCH-SECURITY-001',file,`webPreferences.${key}`,'sole secure window adapter',`Set ${key}:${expected} explicitly`);
    }
    for(const key of ['preload','session'])if(!config?.properties.some(property=>(ts.isPropertyAssignment(property)||ts.isShorthandPropertyAssignment(property))&&property.name.getText(source)===key))add('ARCH-SECURITY-001',file,`webPreferences.${key}`,'sole secure window adapter','Bind the controlled session and absolute bundled Preload');
   }
  }

  const ownerDeclaration=symbol?.declarations?.find(declaration=>declaredOwners.has(normalize(declaration.getSourceFile().fileName).split('/src/').map((part,index)=>index?'src/'+part:part).pop()??''));
  if(ownerDeclaration&&/^create/.test(resolvedName)&&!file.startsWith('tests/')&&normalize(ownerDeclaration.getSourceFile().fileName)!==normalize(source.fileName)){const key=normalize(ownerDeclaration.getSourceFile().fileName)+':'+resolvedName;const count=(ownerCalls.get(key)??0)+1;ownerCalls.set(key,count);if(count>1)add('ARCH-OWNER-001',file,`duplicate owner instantiation ${resolvedName}`,'generated composition and sole feature entrypoint','Instantiate each owner exactly once');}
  if(['eval','Function','require','createRequire','getBuiltinModule','binding','_linkedBinding'].includes(resolvedName)||['eval','Function','require'].includes(text))add('ARCH-API-001',file,text,'static module imports','Use a literal approved import');
  if(root==='electron-renderer'&&(member==='postMessage'||text==='postMessage'||resolvedName==='postMessage'))add('ARCH-API-001',file,text,'named Desktop bridge');
  if(root==='electron-renderer'&&['fetch','WebSocket','XMLHttpRequest','Worker','SharedWorker'].includes(resolvedName))add('ARCH-API-001',file,text,'named Desktop bridge');
  if(/^(createResourceHandle|createStorageHandle|createHandle|createResourceHandles)$/.test(resolvedName)&&file!=='src/electron-main/generated/features.generated.ts')add('ARCH-OWNER-001',file,resolvedName,'generated Main composition','Accept a pre-bound resource handle');
  if(!file.startsWith('tests/')&&(resolvedName==='read'||resolvedName==='replace')&&symbol?.declarations?.some(declaration=>normalize(declaration.getSourceFile().fileName).includes('/persistence/'))){
   const ownFeature=file.match(/^src\/(?:electron-main|electron-renderer)\/features\/([^/]+)\//)?.[1];
   if(!ownFeature||!declaredOwners.has(file))add('ARCH-OWNER-001',file,resolvedName,'declared resource owner','Only the declared store may consume its scoped handle');
  }
 }
 if(root==='electron-renderer'&&member&&['innerHTML','outerHTML','insertAdjacentHTML','write','writeln'].includes(member))add('ARCH-HTML-001',file,member,'reviewed DOM rendering','Render text or React elements');
 if(ts.isJsxAttribute(node)&&['dangerouslySetInnerHTML','srcDoc'].includes(node.name.getText(source)))add('ARCH-HTML-001',file,node.name.getText(source));
 if(ts.isAsExpression(node)||ts.isTypeAssertionExpression(node)){
  if(node.type.kind===ts.SyntaxKind.AnyKeyword||node.type.kind===ts.SyntaxKind.UnknownKeyword)add('ARCH-CAST-001',file,node.getText(source).slice(0,100),'reviewed exact adapter assertion','Validate unknown values with a schema');
 }
 if(root==='shared'&&ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&['default','transform','preprocess','coerce'].includes(node.expression.name.text))add('ARCH-SHARED-001',file,node.expression.name.text,'strict wire schema','Reject malformed input without transformation');
 if(root==='shared'&&ts.isPropertyAccessExpression(node)&&node.expression.getText(source)==='z.coerce')add('ARCH-SHARED-001',file,'z.coerce','strict wire schema');
 if(root==='shared'&&ts.isVariableDeclarationList(node)&&node.parent.parent===source&&!(node.flags&ts.NodeFlags.Const))add('ARCH-SHARED-001',file,'mutable module state','pure shared contracts');
 if(root==='shared'&&ts.isPropertyAccessExpression(node)&&['Date.now','Math.random','performance.now'].includes(node.getText(source)))add('ARCH-SHARED-001',file,node.getText(source),'deterministic shared schemas');
 // Guard capability references as well as calls: aliasing or destructuring must not move a writer/handle method outside its owner.
 if(file.startsWith('src/')){
  let capability:ts.Symbol|undefined;let capabilityName:string|undefined;
  if(ts.isPropertyAccessExpression(node)){capabilityName=node.name.text;capability=checker.getPropertyOfType(checker.getTypeAtLocation(node.expression),capabilityName);}
  else if(ts.isElementAccessExpression(node)&&node.argumentExpression){const key=checker.getTypeAtLocation(node.argumentExpression);if(key.flags&ts.TypeFlags.StringLiteral){capabilityName=(key as ts.StringLiteralType).value;capability=checker.getPropertyOfType(checker.getTypeAtLocation(node.expression),capabilityName);}
   else {const type=checker.getTypeAtLocation(node.expression);for(const property of type.getProperties()){const declarations=property.declarations??[];if(filesystemWrites.has(property.name)&&declarations.some(item=>/node_modules\/@types\/node\/fs(?:\/|\.)/.test(normalize(item.getSourceFile().fileName)))&&!file.startsWith('src/electron-main/persistence/'))add('ARCH-OWNER-001',file,'computed filesystem capability','src/electron-main/persistence/','Use a scoped handle through its declared owner');if(['read','replace'].includes(property.name)&&declarations.some(item=>normalize(item.getSourceFile().fileName).includes('/persistence/'))&&!declaredOwners.has(file)&&!file.startsWith('src/electron-main/persistence/'))add('ARCH-OWNER-001',file,'computed scoped handle capability','declared resource owner','Pass the whole handle directly to its owner');}}
  }else if(ts.isBindingElement(node)&&ts.isObjectBindingPattern(node.parent)){
   const declaration=node.parent.parent;if(ts.isVariableDeclaration(declaration)&&declaration.initializer){const key=node.propertyName??node.name;if(ts.isIdentifier(key)||ts.isStringLiteralLike(key)){capabilityName=key.text;capability=checker.getPropertyOfType(checker.getTypeAtLocation(declaration.initializer),capabilityName);}}
  }
  const guarded=(name:string,declarations:readonly ts.Declaration[])=>{
   const files=declarations.map(item=>normalize(item.getSourceFile().fileName));
   if(root==='electron-main'&&files.some(item=>item.includes('node_modules/'))){
    if(['fetch','WebSocket','EventSource','net','ClientRequest'].includes(name)&&file!=='src/electron-main/features/content/services.ts')add('ARCH-NETWORK-001',file,name,'src/electron-main/features/content/services.ts','Use the fixed-origin Content service adapter');
    if(['clipboard','dialog'].includes(name)&&file!=='src/electron-main/startup/delivery.ts')add('ARCH-OWNER-001',file,name,'src/electron-main/startup/delivery.ts','Use named approved delivery commands');
   }
   if(name==='setUsePlainTextEncryption'&&files.some(item=>/node_modules\/electron\//.test(item)))add('ARCH-API-001',file,name,'protected OS credential storage','Never enable plaintext credential fallback');
   const adapter=electronAdapters.get(name);
   if(adapter&&file!==adapter&&files.some(item=>/node_modules\/electron\//.test(item)))add('ARCH-API-001',file,name,adapter,'Use the named typed capability from the exact process adapter');
   if(name==='createResourceHandle'&&file!=='src/electron-main/generated/features.generated.ts'&&files.some(item=>item.endsWith('/src/electron-main/persistence/public.ts')))add('ARCH-OWNER-001',file,name,'generated Main composition','Accept the whole pre-bound ResourceHandle');
   if(root==='shared'&&looseSchemaCapabilities.has(name)&&files.some(item=>/node_modules\/zod\//.test(item)))add('ARCH-SHARED-001',file,`Zod ${name}`,'strict neutral wire schemas','Use z.strictObject and reject invalid data without defaults, coercion or transformation');
  };
  if(capabilityName)guarded(capabilityName,capability?.declarations??[]);
  if(ts.isElementAccessExpression(node)&&node.argumentExpression){const key=checker.getTypeAtLocation(node.argumentExpression);if(!(key.flags&ts.TypeFlags.StringLiteral))for(const property of checker.getTypeAtLocation(node.expression).getProperties())guarded(property.name,property.declarations??[]);}
  const declarations=capability?.declarations??[];
  if(capabilityName&&filesystemWrites.has(capabilityName)&&!file.startsWith('src/electron-main/persistence/')&&declarations.some(item=>/node_modules\/@types\/node\/fs(?:\/|\.)/.test(normalize(item.getSourceFile().fileName))))add('ARCH-OWNER-001',file,capabilityName,'src/electron-main/persistence/','Keep filesystem writer references inside the I/O executor');
  if(capabilityName&&['read','replace'].includes(capabilityName)&&!declaredOwners.has(file)&&!file.startsWith('src/electron-main/persistence/')&&declarations.some(item=>normalize(item.getSourceFile().fileName).includes('/persistence/')))add('ARCH-OWNER-001',file,capabilityName,'declared resource owner','Pass the whole scoped handle directly to its owner');
 }
 if(ts.isImportSpecifier(node)){
  const imported=node.propertyName?.text??node.name.text;
  const zodImport=node.parent.parent.parent;
  const typeOnly=node.isTypeOnly||(ts.isImportClause(node.parent.parent)&&node.parent.parent.isTypeOnly);
  if(root==='shared'&&!typeOnly&&looseSchemaCapabilities.has(imported)&&ts.isImportDeclaration(zodImport)&&ts.isStringLiteralLike(zodImport.moduleSpecifier)&&/^zod(?:\/|$)/.test(zodImport.moduleSpecifier.text))add('ARCH-SHARED-001',file,`Zod ${imported}`,'strict neutral wire schemas','Use z.strictObject without stripping/defaulting/coercion');
  if(/^(createResourceHandle|createStorageHandle|createHandle)$/.test(imported)&&file!=='src/electron-main/generated/features.generated.ts')add('ARCH-OWNER-001',file,imported,'generated Main composition','Accept an injected pre-bound handle');const expected=electronAdapters.get(imported);
  const clause=node.parent.parent;
  if(expected&&file.startsWith('src/')&&file!==expected&&!node.isTypeOnly&&!(ts.isImportClause(clause)&&clause.isTypeOnly))add('ARCH-API-001',file,imported,expected);
  if(['writeFile','writeFileSync','appendFile','appendFileSync','rename','renameSync','unlink','unlinkSync','mkdir','mkdirSync','rm','rmSync','open','openSync','createWriteStream','truncate','truncateSync'].includes(imported)&&file.startsWith('src/')&&!file.startsWith('src/electron-main/persistence/')){
   const declaration=node.parent.parent.parent;
   if(ts.isImportDeclaration(declaration)&&ts.isStringLiteralLike(declaration.moduleSpecifier)&&/^(?:node:)?fs/.test(declaration.moduleSpecifier.text))add('ARCH-OWNER-001',file,imported,'src/electron-main/persistence/');
  }
 }
 if(member&&['writeFile','appendFile','rename','unlink','mkdir','rm','open','createWriteStream','truncate'].includes(member)&&file.startsWith('src/')&&!file.startsWith('src/electron-main/persistence/')){
  const expression=ts.isPropertyAccessExpression(node)||ts.isElementAccessExpression(node)?node.expression:undefined;
  if(expression){const type=checker.getTypeAtLocation(expression);if(type.getSymbol()?.declarations?.some(item=>normalize(item.getSourceFile().fileName).includes('@types/node/fs')))add('ARCH-OWNER-001',file,member,'src/electron-main/persistence/');}
 }
}
function readOwnership(cwd:string,add:Add):Set<string>{
 const owners=new Set<string>(),resources=new Set<string>(),paths=new Set<string>();
 const base=path.join(cwd,'src/electron-main/features');
 if(!fs.existsSync(base))return owners;
 for(const directory of fs.readdirSync(base,{withFileTypes:true}).filter(item=>item.isDirectory())){
  const id=directory.name,file=`src/electron-main/features/${id}/ownership.json`;
  try{const entries=JSON.parse(fs.readFileSync(path.join(cwd,file),'utf8'));if(!Array.isArray(entries))throw new Error('expected array');
   for(const entry of entries){
    if(!entry||Object.keys(entry).sort().join()!=='formatVersion,ownerFile,resource'||typeof entry.resource!=='string'||!new RegExp(`^${id}\\.[a-z][a-z0-9-]*$`).test(entry.resource)||entry.formatVersion!==1||typeof entry.ownerFile!=='string'||entry.ownerFile.includes('..')||path.isAbsolute(entry.ownerFile)||entry.ownerFile==='index.ts')throw new Error('invalid owner namespace, private file or version');
    const owner=`src/electron-main/features/${id}/${entry.ownerFile}`,physical=`resources/${id}/${entry.resource.slice(id.length+1)}.json`;
    if(!fs.existsSync(path.join(cwd,owner))||fs.lstatSync(path.join(cwd,owner)).isSymbolicLink())throw new Error('missing/symlink owner');
    if(resources.has(entry.resource)||paths.has(physical))throw new Error('duplicate resource or path');resources.add(entry.resource);paths.add(physical);owners.add(owner);
   }
  }catch(error){add('ARCH-OWNER-001',file,error instanceof Error?error.message:'invalid ownership','one feature-local owner','Declare one namespaced resource with an existing private owner file');}
 }
 return owners;
}
function exceptions(cwd:string,diagnostics:Diagnostic[],add:Add):void{
 const file='architecture/exceptions.json';let entries:unknown;
 try{entries=JSON.parse(fs.readFileSync(path.join(cwd,file),'utf8'));}catch{add('ARCH-EXCEPTION-001',file,'invalid JSON');return;}
 if(!Array.isArray(entries)){add('ARCH-EXCEPTION-001',file,'expected array');return;}
 const fields=['rule','source','target','rationale','risk','verificationTest','issue','reviewer','expiry'];
 for(const entry of entries){
  if(!entry||typeof entry!=='object'||Object.keys(entry).sort().join()!==fields.sort().join()||fields.some(field=>typeof entry[field]!=='string'||!entry[field].trim())||fields.some(field=>/[*?]/.test(entry[field]))||['ARCH-PROC-001','ARCH-SHARED-001'].includes(entry.rule)||!Number.isFinite(Date.parse(entry.expiry))||Date.parse(entry.expiry)<=Date.now()){add('ARCH-EXCEPTION-001',file,'invalid, wildcard, expired or non-exemptible exception');continue;}
  const index=diagnostics.findIndex(diagnostic=>diagnostic.id===entry.rule&&diagnostic.file===entry.source&&diagnostic.target===entry.target);
  if(index<0)add('ARCH-EXCEPTION-001',file,`unused ${entry.rule} ${entry.source}`);
  // Registry metadata cannot activate an exception. The owner must review an explicit checker change.
  else add('ARCH-EXCEPTION-REVIEW-001',file,`${entry.rule}: exception activation requires an owner-reviewed architecture change`);
 }
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const result=await audit(process.env.ARCH_CHECK_ROOT??process.cwd());
 if(process.argv.includes('--json'))console.log(JSON.stringify(result,null,2));
 else {for(const item of result.diagnostics)console.error(`${item.id} ${item.file} -> ${item.target}; owner: ${item.owner}; use: ${item.replacement}`);console.log(`${result.status}: ${result.files} source files, ${result.edges} edges; complete program membership audited`);}
 process.exitCode=result.status==='PASS'?0:1;
}
