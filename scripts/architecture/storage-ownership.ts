import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

type Add=(id:string,file:string,target:string,owner?:string,replacement?:string)=>void;
type Ownership={resource:string;file:string;feature:string;field:string};
const normalize=(file:string)=>file.replaceAll('\\','/');
function repositoryFile(filename:string):string {const name=normalize(filename);const start=name.lastIndexOf('/src/');return start<0?name:name.slice(start+1);}
function definingFile(symbol:ts.Symbol|undefined):string|undefined{return symbol?.declarations?.[0]&&repositoryFile(symbol.declarations[0].getSourceFile().fileName);}
function typePosition(node:ts.Node):boolean {
 for(let current:ts.Node|undefined=node;current;current=current.parent){
  if(ts.isTypeNode(current)||ts.isTypeAliasDeclaration(current)||ts.isInterfaceDeclaration(current)||ts.isImportDeclaration(current)||ts.isExportDeclaration(current))return true;
  if(ts.isStatement(current)||ts.isSourceFile(current))return false;
 }
 return false;
}
function declarationName(node:ts.Node):boolean {
 const parent=node.parent;
 return !!parent&&((ts.isPropertyAccessExpression(parent)&&parent.name===node)||
  ((ts.isPropertyAssignment(parent)||ts.isPropertySignature(parent)||ts.isMethodSignature(parent)||ts.isMethodDeclaration(parent))&&parent.name===node&&!ts.isComputedPropertyName(node)));
}
/**
 * Resource flow is deliberately a small admitted syntax, not general-purpose taint inference:
 * generated literal factory property -> createFeature(deps) -> direct declared owner argument.
 * Only the owner calls read/replace (including nonescaping local method aliases) or uses its private WeakSet identity guard. No widening,
 * whole-capability aliases, wrappers, destructuring, arbitrary helper calls or computed wiring is admitted.
 * Type declarations do not exercise capabilities. Trusted persistence constructs the brand.
 * This complements process/source closure checks; arbitrary malicious casts or replacing trusted
 * Main/checker/CI are outside the threat model, rather than claims of a runtime Main sandbox.
 */
export function auditStorageOwnership(source:ts.SourceFile,checker:ts.TypeChecker,file:string,owners:Set<string>,add:Add):void {
 file=normalize(file);
 if(!file.startsWith('src/electron-main/'))return;
 if(['src/electron-main/persistence/types.ts','src/electron-main/persistence/public.ts','src/electron-main/persistence/executor.ts'].includes(file))return;
 const absolute=normalize(source.fileName);
 const root=absolute.endsWith(file)?absolute.slice(0,-file.length):process.cwd()+path.sep;
 const declarations:Ownership[]=[];
 for(const owner of owners){
  const matched=/^src\/electron-main\/features\/([^/]+)\/(.+)$/.exec(normalize(owner));if(!matched)continue;
  try{const records:unknown=JSON.parse(fs.readFileSync(path.join(root,'src/electron-main/features',matched[1]!,'ownership.json'),'utf8'));
   if(!Array.isArray(records))continue;
   for(const record of records)if(record&&typeof record==='object'&&typeof record.resource==='string'&&record.ownerFile===matched[2]&&record.resource.startsWith(matched[1]+'.'))declarations.push({resource:record.resource,file:normalize(owner),feature:matched[1]!,field:record.resource.slice(matched[1]!.length+1)});
  }catch{/* The common strict metadata audit rejects missing/invalid declarations. */}
 }
 const byResource=new Map(declarations.map(record=>[record.resource,record]));
 const own=declarations.filter(record=>record.file===file);
 const entry=/^src\/electron-main\/features\/([^/]+)\/index\.ts$/.exec(file)?.[1];
 const generated=file==='src/electron-main/generated/features.generated.ts';
 const report=(node:ts.Node,target:string,owner?:string)=>add('ARCH-OWNER-001',file,`${target} at ${source.getLineAndCharacterOfPosition(node.getStart(source)).line+1}`,owner??'declared resource owner','Pass the whole resource directly from generated composition through its feature entrypoint to its declared owner');
 const resolved=(node:ts.Node):ts.Symbol|undefined=>{let symbol=ts.isShorthandPropertyAssignment(node.parent)&&node.parent.name===node?checker.getShorthandAssignmentValueSymbol(node.parent):checker.getSymbolAtLocation(node);if(symbol&&(symbol.flags&ts.SymbolFlags.Alias)){try{symbol=checker.getAliasedSymbol(symbol);}catch{return undefined;}}return symbol;};
 const resourceCache=new Map<ts.Type,Set<string>>();
 function directResources(type:ts.Type,node:ts.Node):Set<string>{
  const ids=new Set<string>();
  if(type.isUnionOrIntersection()){for(const subtype of type.types)for(const id of directResources(subtype,node))ids.add(id);return ids;}
  for(const property of type.getProperties()){
   if(!property.declarations?.some(declaration=>repositoryFile(declaration.getSourceFile().fileName)==='src/electron-main/persistence/types.ts'&&ts.isPropertySignature(declaration)&&ts.isComputedPropertyName(declaration.name)))continue;
   const identity=checker.getTypeOfSymbolAtLocation(property,node);const resource=identity.getProperty('resource');
   if(resource){const value=checker.getTypeOfSymbolAtLocation(resource,node);if(value.isStringLiteral())ids.add(value.value);else ids.add('<non-literal resource>');}
  }
  if(!ids.size&&type.getProperties().some(property=>property.declarations?.some(declaration=>repositoryFile(declaration.getSourceFile().fileName)==='src/electron-main/persistence/types.ts'&&ts.isMethodSignature(declaration)&&ts.isInterfaceDeclaration(declaration.parent)&&declaration.parent.name.text==='FixedResourceIO')))ids.add('<unbound fixed-resource I/O>');
  return ids;
 }
 function resources(type:ts.Type,node:ts.Node,seen=new Set<ts.Type>()):Set<string>{
  const cached=resourceCache.get(type);if(cached)return cached;
  const found=directResources(type,node);if(found.size)return found;
  if(seen.has(type)||seen.size>64||type.flags&(ts.TypeFlags.Any|ts.TypeFlags.Unknown|ts.TypeFlags.Never))return found;
  seen.add(type);
  if(type.isUnionOrIntersection())for(const part of type.types)for(const id of resources(part,node,seen))found.add(id);
  for(const property of type.getProperties()){
   if(property.declarations?.every(declaration=>ts.isMethodDeclaration(declaration)||ts.isMethodSignature(declaration)))continue;
   const value=checker.getTypeOfSymbolAtLocation(property,node);
   if(value.getCallSignatures().length||value.getConstructSignatures().length)continue;
   for(const id of resources(value,node,seen))found.add(id);
  }
  for(const index of [type.getNumberIndexType(),type.getStringIndexType()])if(index)for(const id of resources(index,node,seen))found.add(id);
  resourceCache.set(type,found);return found;
 }
 const literalResources=(node:ts.Node)=>directResources(checker.getTypeAtLocation(node),node);
 const signature=(call:ts.CallExpression)=>checker.getResolvedSignature(call)?.declaration;
 const directImportedCall=(call:ts.CallExpression)=>ts.isIdentifier(call.expression)&&checker.getSymbolAtLocation(call.expression)?.declarations?.some(declaration=>ts.isImportSpecifier(declaration));
 function factoryValue(node:ts.Node):boolean {
  const symbol=resolved(node);if(symbol?.getName()==='createResourceHandle'&&definingFile(symbol)==='src/electron-main/persistence/public.ts')return true;
  return checker.getTypeAtLocation(node).getCallSignatures().some(candidate=>{const declaration=candidate.declaration;return declaration&&ts.isFunctionDeclaration(declaration)&&declaration.name?.text==='createResourceHandle'&&repositoryFile(declaration.getSourceFile().fileName)==='src/electron-main/persistence/public.ts';});
 }
 const factoryContainers=new Map<ts.Type,boolean>();
 function factoryContainer(type:ts.Type,seen=new Set<ts.Type>()):boolean{
  const cached=factoryContainers.get(type);if(cached!==undefined)return cached;
  if(seen.has(type)||seen.size>32)return false;seen.add(type);
  for(const property of type.getProperties()){
   const value=checker.getTypeOfSymbolAtLocation(property,source);
   if(value.getCallSignatures().some(candidate=>{const declaration=candidate.declaration;return declaration&&ts.isFunctionDeclaration(declaration)&&declaration.name?.text==='createResourceHandle'&&repositoryFile(declaration.getSourceFile().fileName)==='src/electron-main/persistence/public.ts';})){factoryContainers.set(type,true);return true;}
   if(!value.getCallSignatures().length&&!value.getConstructSignatures().length&&factoryContainer(value,seen)){factoryContainers.set(type,true);return true;}
  }
  factoryContainers.set(type,false);return false;
 }
 function factory(node:ts.Node):node is ts.CallExpression {return ts.isCallExpression(node)&&factoryValue(node.expression);}
 function recordForFactory(call:ts.CallExpression):Ownership|undefined {
  const resource=call.arguments[1];return resource&&ts.isStringLiteral(resource)?byResource.get(resource.text):undefined;
 }
 function generatedContainer(node:ts.Node):boolean {
  if(!generated||!ts.isObjectLiteralExpression(node)||!ts.isCallExpression(node.parent)||node.parent.arguments[0]!==node||!directImportedCall(node.parent))return false;
  const declaration=signature(node.parent);const feature=declaration&&/^src\/electron-main\/features\/([^/]+)\/index\.ts$/.exec(repositoryFile(declaration.getSourceFile().fileName))?.[1];
  if(!feature)return false;
  for(const property of node.properties){
   if(!ts.isPropertyAssignment(property)||ts.isComputedPropertyName(property.name))return false;
   const ids=resources(checker.getTypeAtLocation(property.initializer),property.initializer);if(!ids.size)continue;
   if(!factory(property.initializer))return false;
   const record=recordForFactory(property.initializer);if(!record||record.feature!==feature||property.name.getText(source)!==record.field)return false;
  }
  return true;
 }
 function generatedFactory(call:ts.CallExpression):boolean {
  if(!factory(call)||call.typeArguments?.length||!generated||!directImportedCall(call))return false;
  const property=call.parent;
  return ts.isPropertyAssignment(property)&&property.initializer===call&&generatedContainer(property.parent);
 }
 function entryParameter(node:ts.Node):boolean {
  if(!entry||!ts.isIdentifier(node)||!ts.isParameter(node.parent)||node.parent.name!==node)return false;
  const fn=node.parent.parent;return ts.isFunctionDeclaration(fn)&&fn.name?.text==='createFeature'&&!!fn.body&&fn.parent===source;
 }
 function entryReceiver(node:ts.Node):boolean {
  if(!entry||!ts.isIdentifier(node))return false;
  return resolved(node)?.declarations?.some(declaration=>ts.isParameter(declaration)&&ts.isIdentifier(declaration.name)&&entryParameter(declaration.name))??false;
 }
 function ownerParameter(node:ts.Node):boolean {
  if(!own.length||!ts.isIdentifier(node)||!ts.isParameter(node.parent)||node.parent.name!==node)return false;
  const fn=node.parent.parent;if(!ts.isFunctionDeclaration(fn)||!fn.body||fn.parent!==source||!fn.modifiers?.some(modifier=>modifier.kind===ts.SyntaxKind.ExportKeyword))return false;
  const ids=literalResources(node);return ids.size===1&&own.some(record=>ids.has(record.resource));
 }
 function ownerReceiver(node:ts.Node):boolean {
  return ts.isIdentifier(node)&&(resolved(node)?.declarations?.some(declaration=>ts.isParameter(declaration)&&ts.isIdentifier(declaration.name)&&ownerParameter(declaration.name))??false);
 }
 function ownerArgument(node:ts.Node):boolean {
  if(!entry||!ts.isPropertyAccessExpression(node)||!entryReceiver(node.expression)||!ts.isCallExpression(node.parent)||!directImportedCall(node.parent))return false;
  const call=node.parent;const position=call.arguments.indexOf(node);const declaration=signature(call);if(!declaration||position<0)return false;
  const ids=literalResources(node);if(ids.size!==1)return false;const record=byResource.get([...ids][0]!);
  if(!record||record.feature!==entry||record.field!==node.name.text||repositoryFile(declaration.getSourceFile().fileName)!==record.file)return false;
  const parameter=declaration.parameters[position];if(!parameter)return false;const expected=literalResources(parameter);
  return expected.size===1&&expected.has(record.resource);
 }
 function ownerIdentity(node:ts.Node):boolean {
  if(!ownerReceiver(node)||!ts.isCallExpression(node.parent)||node.parent.arguments[0]!==node||!ts.isPropertyAccessExpression(node.parent.expression))return false;
  const access=node.parent.expression;if(!['has','add'].includes(access.name.text))return false;
  const type=checker.getTypeAtLocation(access.expression);const symbol=resolved(access.expression);
  return type.getSymbol()?.getName()==='WeakSet'&&symbol?.declarations?.some(declaration=>declaration.getSourceFile()===source&&ts.isVariableDeclaration(declaration)&&ts.isVariableDeclarationList(declaration.parent)&&!!(declaration.parent.flags&ts.NodeFlags.Const)&&ts.isVariableStatement(declaration.parent.parent)&&!declaration.parent.parent.modifiers?.some(modifier=>modifier.kind===ts.SyntaxKind.ExportKeyword)&&!!declaration.initializer&&ts.isNewExpression(declaration.initializer)&&ts.isIdentifier(declaration.initializer.expression)&&declaration.initializer.expression.text==='WeakSet'&&resolved(declaration.initializer.expression)?.declarations?.some(origin=>normalize(origin.getSourceFile().fileName).includes('/typescript/lib/')))===true;
 }
 function storageShape(node:ts.Node):boolean {
  const type=checker.getTypeAtLocation(node);const method=type.getProperty('replace');if(!method)return false;
  return checker.getTypeOfSymbolAtLocation(method,node).getCallSignatures().some(candidate=>{
   const parameter=candidate.parameters[0];if(!parameter)return false;
   return checker.typeToString(candidate.getReturnType())==='Promise<void>'&&!!(checker.getTypeOfSymbolAtLocation(parameter,node).flags&ts.TypeFlags.String);
  });
 }
 const methodAliases=new Map<ts.Symbol,ts.VariableDeclaration>();
 function collectMethodAliases(node:ts.Node):void{
  if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.initializer&&ts.isPropertyAccessExpression(node.initializer)&&ownerReceiver(node.initializer.expression)&&['read','replace'].includes(node.initializer.name.text)&&ts.isVariableDeclarationList(node.parent)&&(node.parent.flags&ts.NodeFlags.Const)&&ts.isVariableStatement(node.parent.parent)&&node.parent.parent.parent!==source){const symbol=resolved(node.name);if(symbol)methodAliases.set(symbol,node);}
  ts.forEachChild(node,collectMethodAliases);
 }
 collectMethodAliases(source);
 function ownerMethod(node:ts.Node):boolean{
  if(!ownerReceiver(node)||!ts.isPropertyAccessExpression(node.parent)||node.parent.expression!==node||!['read','replace'].includes(node.parent.name.text))return false;
  const access=node.parent;
  if(ts.isCallExpression(access.parent)&&access.parent.expression===access)return true;
  return ts.isVariableDeclaration(access.parent)&&access.parent.initializer===access&&ts.isIdentifier(access.parent.name)&&methodAliases.has(resolved(access.parent.name)!);
 }
 const consumed=new Map<string,number>(),created=new Map<string,number>(),ownerFactories=new Map<string,Set<ts.Node>>();
 function visit(node:ts.Node):void {
  if(typePosition(node)||declarationName(node))return;
  if(ts.isParameter(node)&&!node.parent.getSourceFile().isDeclarationFile){
   const ids=resources(checker.getTypeAtLocation(node),node);
   const fn=node.parent;const executable=('body' in fn)&&!!fn.body;
   if(ids.size&&executable&&(!ts.isIdentifier(node.name)||!(entryParameter(node.name)||ownerParameter(node.name))))report(node,'resource parameter outside its designated entry/owner');
   if(ts.isIdentifier(node.name)&&ownerParameter(node.name))for(const id of literalResources(node.name)){const factories=ownerFactories.get(id)??new Set<ts.Node>();factories.add(node.parent);ownerFactories.set(id,factories);}
  }
  if(ts.isIdentifier(node)&&methodAliases.has(resolved(node)!)){const declaration=methodAliases.get(resolved(node)!)!;if(node!==declaration.name&&!(ts.isCallExpression(node.parent)&&node.parent.expression===node))report(node,'owner-local storage method alias escapes its owner');}
  if((ts.isIdentifier(node)||ts.isPropertyAccessExpression(node)||ts.isElementAccessExpression(node))&&factoryValue(node)){
   if(!ts.isCallExpression(node.parent)||node.parent.expression!==node||!generatedFactory(node.parent))report(node,'resource factory alias or creation outside literal generated wiring');
  }
  if(ts.isExpression(node)&&!factoryValue(node)&&factoryContainer(checker.getTypeAtLocation(node))&&!(ts.isPropertyAccessExpression(node.parent)&&node.parent.expression===node)&&!(ts.isElementAccessExpression(node.parent)&&node.parent.expression===node))report(node,'resource factory namespace retained, widened or delegated');
  if(factory(node)){
   if(!generatedFactory(node))report(node,'resource factory must initialize its exact generated feature property');
   const record=recordForFactory(node);if(!record)report(node,'factory resource has no exact declared owner');else {const count=(created.get(record.resource)??0)+1;created.set(record.resource,count);if(count>1)report(node,`duplicate resource capability creation ${record.resource}`,record.file);}
  }
  if(ts.isPropertyAccessExpression(node)||ts.isElementAccessExpression(node)){
   if(storageShape(node.expression)&&!ownerReceiver(node.expression))report(node,'storage-shaped method outside the declared owner',own[0]?.file);
  }
  if(ts.isExpression(node)&&!declarationName(node)){
   const ids=resources(checker.getTypeAtLocation(node),node);
   if(ids.size){
    const direct=literalResources(node);let allowed=false;
    if(ts.isIdentifier(node)&&ts.isParameter(node.parent)&&node.parent.name===node)allowed=entryParameter(node)||ownerParameter(node);
    else if(generatedContainer(node))allowed=true;
    else if(factory(node))allowed=generatedFactory(node);
    else if(direct.size&&ownerArgument(node)){
     allowed=true;for(const resource of direct){const count=(consumed.get(resource)??0)+1;consumed.set(resource,count);if(count>1)report(node,`duplicate owner consumer ${resource}`,byResource.get(resource)?.file);}
    }else if(ts.isIdentifier(node)&&entryReceiver(node)&&ts.isPropertyAccessExpression(node.parent)&&node.parent.expression===node)allowed=true;
    else if(ownerMethod(node))allowed=true;
    else if(ownerIdentity(node))allowed=true;
    if(!allowed)report(node,'resource capability widened, aliased, retained or delegated outside direct owner wiring',[...ids].map(resource=>byResource.get(resource)?.file??resource).join(', '));
   }
  }
  ts.forEachChild(node,visit);
 }
 visit(source);
 for(const [resource,factories]of ownerFactories)if(factories.size>1)report(source,`multiple exported owner factories accept ${resource}`,byResource.get(resource)?.file);
 if(entry)for(const record of declarations.filter(item=>item.feature===entry))if(consumed.get(record.resource)!==1)report(source,`entry must pass ${record.resource} whole to its declared owner exactly once`,record.file);
}
