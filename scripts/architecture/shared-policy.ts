import ts from 'typescript';

type Add=(id:string,file:string,target:string,owner?:string,replacement?:string)=>void;
type Origin={declaration:ts.VariableDeclaration;name:string;schema:boolean;contract:boolean;type:ts.Type};
const normalize=(value:string)=>value.replaceAll('\\','/');
const immutableArrayReads=new Set(['at','concat','entries','every','filter','find','findIndex','findLast','findLastIndex','flat','flatMap','forEach','includes','indexOf','join','keys','lastIndexOf','map','reduce','reduceRight','slice','some','toLocaleString','toReversed','toSorted','toSpliced','toString','values','with']);
const immutableCollectionReads=new Set(['get','has','entries','keys','values','forEach','toString']);
const copiedArrayReads=new Set(['concat','filter','flat','flatMap','map','reduce','reduceRight','slice','toReversed','toSorted','toSpliced','with']);
const mutators=new Set(['push','pop','shift','unshift','splice','sort','reverse','fill','copyWithin','set','add','delete','clear']);

/**
 * Static source guard for retained state, not a sandbox for adversarial metaprogramming.
 * Symbols carry aliases through initializers, destructuring, callbacks and closures.
 * Retained data may be read as constants; mutation and mutable escape are forbidden.
 * Zod values/defineContract are declarative exports, but their direct mutation is not.
 * Function-local collections have no retained origin and remain available to validators.
 */
export function auditSharedPurity(source:ts.SourceFile,checker:ts.TypeChecker,file:string,add:Add):void {
 if(!file.startsWith('src/shared/'))return;
 const report=(target:string)=>add('ARCH-SHARED-001',file,target,'pure shared schemas and helpers','Keep retained constants immutable; allocate temporary validation state inside the function');
 const symbol=(node:ts.Node):ts.Symbol|undefined=>{let value=checker.getSymbolAtLocation(node);if(value&&(value.flags&ts.SymbolFlags.Alias)){try{value=checker.getAliasedSymbol(value);}catch{}}return value;};
 const aggregate=(type:ts.Type):boolean=>type.isUnionOrIntersection()?type.types.some(aggregate):!!(type.flags&(ts.TypeFlags.Object|ts.TypeFlags.Any|ts.TypeFlags.Unknown))&&!type.getCallSignatures().length;
 const schema=(type:ts.Type):boolean=>['_def','safeParse'].every(name=>checker.getPropertyOfType(type,name)?.declarations?.some(declaration=>/node_modules\/zod\//.test(normalize(declaration.getSourceFile().fileName))));
 const immutable=(type:ts.Type,seen=new Set<ts.Type>()):boolean=>{
  if(seen.has(type))return true;seen.add(type);
  if(type.isUnionOrIntersection())return type.types.every(item=>immutable(item,new Set(seen)));
  if(!aggregate(type))return !(type.flags&(ts.TypeFlags.Any|ts.TypeFlags.Unknown));
  if(schema(type))return true;
  if(checker.isTupleType(type)){const reference=type as ts.TupleTypeReference;return reference.target.readonly&&checker.getTypeArguments(reference).every(item=>immutable(item,new Set(seen)));}
  if(type.getSymbol()?.getName()==='ReadonlyArray'){return checker.getTypeArguments(type as ts.TypeReference).every(item=>immutable(item,new Set(seen)));}
  if(checker.isArrayType(type)||['Map','Set','WeakMap','WeakSet','Date','RegExp'].includes(type.getSymbol()?.getName()??''))return false;
  const node=checker.typeToTypeNode(type,undefined,ts.NodeBuilderFlags.NoTruncation|ts.NodeBuilderFlags.InTypeAlias);
  if(!node||!ts.isTypeLiteralNode(node))return false;
  return node.members.length>0&&node.members.every(member=>{
   if(!ts.isPropertySignature(member)||!member.modifiers?.some(modifier=>modifier.kind===ts.SyntaxKind.ReadonlyKeyword))return false;
   const property=member.name&&(ts.isIdentifier(member.name)||ts.isStringLiteralLike(member.name))?checker.getPropertyOfType(type,member.name.text):undefined;
   return !!property&&immutable(checker.getTypeOfSymbolAtLocation(property,source),new Set(seen));
  });
 };
 const callName=(expression:ts.Expression):string|undefined=>ts.isIdentifier(expression)?expression.text:ts.isPropertyAccessExpression(expression)?expression.name.text:ts.isElementAccessExpression(expression)&&expression.argumentExpression&&checker.getTypeAtLocation(expression.argumentExpression).isStringLiteral()?(checker.getTypeAtLocation(expression.argumentExpression) as ts.StringLiteralType).value:undefined;
 const declarativeContract=(expression:ts.Expression|undefined):boolean=>{
  if(!expression||!ts.isCallExpression(expression))return false;
  const target=symbol(expression.expression);return target?.getName()==='defineContract'&&(target.declarations??[]).some(declaration=>normalize(declaration.getSourceFile().fileName).endsWith('/src/shared/contracts/ipc.ts'));
 };
 const origins=new Map<ts.Symbol,Origin>();
 for(const statement of source.statements){if(!ts.isVariableStatement(statement))continue;for(const declaration of statement.declarationList.declarations){
  const type=checker.getTypeAtLocation(declaration.name);if(!aggregate(type))continue;
  const register=(name:ts.BindingName)=>{if(ts.isIdentifier(name)){const key=symbol(name);if(key)origins.set(key,{declaration,name:name.text,schema:schema(type),contract:declarativeContract(declaration.initializer),type});}else for(const element of name.elements)if(ts.isBindingElement(element))register(element.name);};register(declaration.name);
 }}
 // A function-local allocation becomes retained when an escaping closure captures it.
 // Inline callbacks consumed by validators/array predicates are not escaping values.
 const captured=(closure:ts.Node)=>{const visitCapture=(node:ts.Node):void=>{if(ts.isIdentifier(node)){for(const declaration of symbol(node)?.declarations??[]){if(!ts.isVariableDeclaration(declaration)||declaration.getSourceFile()!==source||!ts.isIdentifier(declaration.name))continue;let inside=false;for(let parent:ts.Node|undefined=declaration;parent;parent=parent.parent)if(parent===closure){inside=true;break;}if(inside)continue;const type=checker.getTypeAtLocation(declaration.name);if(aggregate(type)){const key=symbol(declaration.name);if(key&&!origins.has(key))origins.set(key,{declaration,name:`closure:${declaration.name.text}`,schema:schema(type),contract:declarativeContract(declaration.initializer),type});}}}ts.forEachChild(node,visitCapture);};visitCapture(closure);};
 const callableValue=(type:ts.Type,seen=new Set<ts.Type>()):boolean=>{if(seen.has(type))return false;seen.add(type);if(type.isUnionOrIntersection())return type.types.some(item=>callableValue(item,new Set(seen)));if(type.getCallSignatures().length||schema(type))return true;if(checker.isArrayLikeType(type))return checker.getTypeArguments(type as ts.TypeReference).some(item=>callableValue(item,new Set(seen)));if(['Map','Set','ReadonlyMap','ReadonlySet'].includes(type.getSymbol()?.getName()??''))return false;return aggregate(type)&&type.getProperties().some(property=>callableValue(checker.getTypeOfSymbolAtLocation(property,source),new Set(seen)));};
 const retainArgument=(node:ts.Node):void=>{if(ts.isIdentifier(node))for(const declaration of symbol(node)?.declarations??[]){if(ts.isVariableDeclaration(declaration)&&declaration.getSourceFile()===source&&ts.isIdentifier(declaration.name)){const type=checker.getTypeAtLocation(declaration.name),key=symbol(declaration.name);if(key&&aggregate(type)&&!origins.has(key))origins.set(key,{declaration,name:`closure:${declaration.name.text}`,schema:schema(type),contract:declarativeContract(declaration.initializer),type});}}ts.forEachChild(node,retainArgument);};
 const escapingClosure=(node:ts.Node|undefined,seen=new Set<ts.Node>()):void=>{
  if(!node||seen.has(node))return;seen.add(node);
  if(ts.isArrowFunction(node)||ts.isFunctionExpression(node)||ts.isMethodDeclaration(node)||ts.isFunctionDeclaration(node)){captured(node);return;}
  if(ts.isIdentifier(node)){for(const declaration of symbol(node)?.declarations??[]){if(ts.isVariableDeclaration(declaration))escapingClosure(declaration.initializer,seen);else if(ts.isFunctionDeclaration(declaration))escapingClosure(declaration,seen);}return;}
  if(ts.isParenthesizedExpression(node)||ts.isAsExpression(node)||ts.isSatisfiesExpression(node))escapingClosure(node.expression,seen);
  else if(ts.isObjectLiteralExpression(node))for(const property of node.properties){if(ts.isMethodDeclaration(property))escapingClosure(property,seen);else if(ts.isPropertyAssignment(property))escapingClosure(property.initializer,seen);else if(ts.isShorthandPropertyAssignment(property))escapingClosure(property.name,seen);}
  else if(ts.isArrayLiteralExpression(node))for(const item of node.elements)escapingClosure(item,seen);
  else if(ts.isConditionalExpression(node)){escapingClosure(node.whenTrue,seen);escapingClosure(node.whenFalse,seen);}
  else if(ts.isCallExpression(node)&&callableValue(checker.getTypeAtLocation(node))){
   const trustedSchema=schema(checker.getTypeAtLocation(node));
   for(const argument of node.arguments){
    if(ts.isArrowFunction(argument)||ts.isFunctionExpression(argument)){if(trustedSchema)captured(argument);else if(ts.isPropertyAccessExpression(node.expression)&&['map','flatMap'].includes(node.expression.name.text)){if(ts.isBlock(argument.body)){for(const statement of argument.body.statements)if(ts.isReturnStatement(statement))escapingClosure(statement.expression,seen);}else escapingClosure(argument.body,seen);}else captured(argument);}
    else {retainArgument(argument);escapingClosure(argument,seen);}
   }
  }
 };
 const scanReturns=(node:ts.Node):void=>{if(ts.isReturnStatement(node))escapingClosure(node.expression);if(ts.isArrowFunction(node)&&!ts.isBlock(node.body))escapingClosure(node.body);ts.forEachChild(node,scanReturns);};scanReturns(source);
 const merge=(sets:Iterable<Set<Origin>>):Set<Origin>=>new Set([...sets].flatMap(value=>[...value]));
 const roots=(expression:ts.Node|undefined,seen=new Set<ts.Node>()):Set<Origin>=>{
  if(!expression||seen.has(expression))return new Set();seen.add(expression);
  if(ts.isIdentifier(expression)){
   const key=symbol(expression);const origin=key&&origins.get(key);if(origin)return new Set([origin]);
   return merge((key?.declarations??[]).map(declaration=>{
    if(ts.isVariableDeclaration(declaration)){const loop=declaration.parent.parent;return roots(declaration.initializer??(ts.isForOfStatement(loop)||ts.isForInStatement(loop)?loop.expression:undefined),new Set(seen));}
    if(ts.isBindingElement(declaration)){let current:ts.Node=declaration;while(ts.isBindingElement(current)||ts.isObjectBindingPattern(current)||ts.isArrayBindingPattern(current))current=current.parent;if(ts.isVariableDeclaration(current)){const loop=current.parent.parent;return roots(current.initializer??(ts.isForOfStatement(loop)||ts.isForInStatement(loop)?loop.expression:undefined),new Set(seen));}return new Set<Origin>();}
    if(ts.isParameter(declaration)){
     const fn=declaration.parent;const parent=fn.parent;
     if((ts.isArrowFunction(fn)||ts.isFunctionExpression(fn))&&ts.isCallExpression(parent)&&(ts.isPropertyAccessExpression(parent.expression)||ts.isElementAccessExpression(parent.expression))){const name=callName(parent.expression);const index=fn.parameters.indexOf(declaration);return roots((name==='reduce'||name==='reduceRight')&&index===0?parent.arguments[1]:parent.expression.expression,new Set(seen));}
    }
    return new Set<Origin>();
   }));
  }
  if(ts.isParenthesizedExpression(expression)||ts.isAsExpression(expression)||ts.isTypeAssertionExpression(expression)||ts.isSatisfiesExpression(expression)||ts.isNonNullExpression(expression))return roots(expression.expression,seen);
  if(ts.isPropertyAccessExpression(expression)||ts.isElementAccessExpression(expression))return roots(expression.expression,seen);
  if(ts.isConditionalExpression(expression))return merge([roots(expression.whenTrue,new Set(seen)),roots(expression.whenFalse,new Set(seen))]);
  if(ts.isBinaryExpression(expression))return merge([roots(expression.left,new Set(seen)),roots(expression.right,new Set(seen))]);
  if(ts.isArrayLiteralExpression(expression))return merge(expression.elements.map(item=>roots(ts.isSpreadElement(item)?item.expression:item,new Set(seen))));
  if(ts.isObjectLiteralExpression(expression))return merge(expression.properties.map(item=>ts.isPropertyAssignment(item)?roots(item.initializer,new Set(seen)):ts.isShorthandPropertyAssignment(item)?roots(item.name,new Set(seen)):ts.isSpreadAssignment(item)?roots(item.expression,new Set(seen)):new Set<Origin>()));
  if(ts.isCallExpression(expression)&&aggregate(checker.getTypeAtLocation(expression))){
   const callee=expression.expression;
   if(ts.isPropertyAccessExpression(callee)||ts.isElementAccessExpression(callee)){
    const name=callName(callee);const result=checker.getTypeAtLocation(expression);
    if(name&&copiedArrayReads.has(name)&&(!['reduce','reduceRight'].includes(name)||!roots(expression.arguments[1],new Set(seen)).size)&&checker.isArrayType(result)&&checker.getTypeArguments(result as ts.TypeReference).every(item=>!aggregate(item)))return new Set();
    return roots(callee.expression,seen);
   }
  }
  return new Set();
 };
 const mutableEscape=(expression:ts.Expression,contextual?:ts.Type):Set<Origin>=>{
  if(!aggregate(checker.getTypeAtLocation(expression))||immutable(contextual??checker.getTypeAtLocation(expression)))return new Set();
  const type=checker.getTypeAtLocation(expression);return new Set([...roots(expression)].filter(origin=>!schema(type)&&!(origin.contract&&type===origin.type)));
 };
 const label=(values:Set<Origin>)=>[...values].map(value=>value.name).sort().join(',');
 const knownBorrow=(call:ts.CallExpression):boolean=>{
  const name=callName(call.expression);
  const declarations=symbol(ts.isPropertyAccessExpression(call.expression)?call.expression.name:call.expression)?.declarations??[];
  if(declarations.some(declaration=>/node_modules\/zod\//.test(normalize(declaration.getSourceFile().fileName))))return schema(checker.getTypeAtLocation(call));
  if(name==='defineContract'&&declarativeContract(call))return true;
  if(ts.isPropertyAccessExpression(call.expression)&&ts.isIdentifier(call.expression.expression)){
   const object=call.expression.expression.text;
   return (object==='Object'&&['keys','values','entries','freeze','isFrozen','hasOwn','getOwnPropertyDescriptor','getOwnPropertyDescriptors','getOwnPropertyNames','getOwnPropertySymbols'].includes(name??''))||(object==='JSON'&&name==='stringify')||(object==='Array'&&name==='isArray');
  }
  return false;
 };
 const exported=(node:ts.Node)=>ts.canHaveModifiers(node)&&ts.getModifiers(node)?.some(modifier=>modifier.kind===ts.SyntaxKind.ExportKeyword);
 const visit=(node:ts.Node):void=>{
  if(ts.isVariableStatement(node)&&node.parent===source&&exported(node))for(const declaration of node.declarationList.declarations){const key=ts.isIdentifier(declaration.name)?symbol(declaration.name):undefined;const origin=key&&origins.get(key);if(origin&&!origin.schema&&!origin.contract&&!immutable(origin.type))report(`mutable retained export ${origin.name}`);}
  if(ts.isExportSpecifier(node)){const target=node.propertyName??node.name;const escaped=mutableEscape(target);if(escaped.size)report(`retained export escape ${label(escaped)}`);}
  if(ts.isExportAssignment(node)){const escaped=mutableEscape(node.expression);if(escaped.size)report(`retained default export ${label(escaped)}`);}
  const methodReference=(receiver:ts.Expression,name:string|undefined)=>{
   const retained=aggregate(checker.getTypeAtLocation(receiver))?roots(receiver):new Set<Origin>();if(!retained.size||schema(checker.getTypeAtLocation(receiver)))return;
   if(name&&(mutators.has(name)||!immutableArrayReads.has(name)&&!immutableCollectionReads.has(name))){const type=name?checker.getPropertyOfType(checker.getTypeAtLocation(receiver),name):undefined;if(!type||checker.getTypeOfSymbolAtLocation(type,receiver).getCallSignatures().length)report(`retained method reference ${name??'computed'} on ${label(retained)}`);}
  };
  if((ts.isPropertyAccessExpression(node)||ts.isElementAccessExpression(node))&&!(ts.isCallExpression(node.parent)&&node.parent.expression===node))methodReference(node.expression,callName(node));
  if(ts.isBindingElement(node)&&ts.isObjectBindingPattern(node.parent)){let parent:ts.Node=node.parent.parent;if(ts.isVariableDeclaration(parent)&&parent.initializer){const key=node.propertyName??node.name;if(ts.isIdentifier(key)||ts.isStringLiteralLike(key))methodReference(parent.initializer,key.text);}}
  if(ts.isReturnStatement(node)&&node.expression){const escaped=mutableEscape(node.expression,checker.getContextualType(node.expression));if(escaped.size)report(`retained return escape ${label(escaped)}`);}
  if(ts.isArrowFunction(node)&&!ts.isBlock(node.body)){const escaped=mutableEscape(node.body,checker.getContextualType(node.body));if(escaped.size)report(`retained closure return ${label(escaped)}`);}
  if(ts.isBinaryExpression(node)&&node.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&node.operatorToken.kind<=ts.SyntaxKind.LastAssignment){
   const writes=(target:ts.Node):void=>{if((ts.isPropertyAccessExpression(target)||ts.isElementAccessExpression(target))&&roots(target).size)report(`retained assignment ${label(roots(target))}`);else ts.forEachChild(target,writes);};writes(node.left);
   if(!ts.isIdentifier(node.left)){const escaped=mutableEscape(node.right);if(escaped.size)report(`retained assignment escape ${label(escaped)}`);}
  }
  if((ts.isPrefixUnaryExpression(node)||ts.isPostfixUnaryExpression(node))&&[ts.SyntaxKind.PlusPlusToken,ts.SyntaxKind.MinusMinusToken].includes(node.operator)&&roots(node.operand).size&&(ts.isPropertyAccessExpression(node.operand)||ts.isElementAccessExpression(node.operand)))report(`retained increment ${label(roots(node.operand))}`);
  if(ts.isDeleteExpression(node)&&roots(node.expression).size)report(`retained delete ${label(roots(node.expression))}`);
  if(ts.isCallExpression(node)){
   const callee=node.expression;
   if(!ts.isPropertyAccessExpression(callee)&&!ts.isElementAccessExpression(callee)){const retained=roots(callee);const trustedSchemaFunction=checker.getTypeAtLocation(callee).getCallSignatures().some(signature=>signature.declaration&&/node_modules\/zod\//.test(normalize(signature.declaration.getSourceFile().fileName)));if(retained.size&&!trustedSchemaFunction)report(`retained callable alias ${label(retained)}`);}
   if(ts.isPropertyAccessExpression(callee)||ts.isElementAccessExpression(callee)){
    const retained=aggregate(checker.getTypeAtLocation(callee.expression))?roots(callee.expression):new Set<Origin>();const name=callName(callee);
    if(retained.size&&!schema(checker.getTypeAtLocation(callee.expression))&&name&&immutableArrayReads.has(name))for(const argument of node.arguments){if(checker.getTypeAtLocation(argument).getCallSignatures().some(signature=>signature.parameters.some(parameter=>aggregate(checker.getTypeOfSymbolAtLocation(parameter,argument))&&!immutable(checker.getTypeOfSymbolAtLocation(parameter,argument)))))if(!ts.isArrowFunction(argument)&&!ts.isFunctionExpression(argument)&&[...retained].some(origin=>!immutable(origin.type)))report(`retained callback escape ${label(retained)}`);}
    if(retained.size&&!(schema(checker.getTypeAtLocation(callee.expression))||name&&((immutableArrayReads.has(name)&&checker.isArrayLikeType(checker.getTypeAtLocation(callee.expression)))||(immutableCollectionReads.has(name)&&['Map','Set','WeakMap','WeakSet'].includes(checker.getTypeAtLocation(callee.expression).getSymbol()?.getName()??'')))))report(`retained ${name&&mutators.has(name)?'mutation':'method effect'} ${name??'computed'} on ${label(retained)}`);
   }
   if(!knownBorrow(node))for(const argument of node.arguments){if(ts.isArrowFunction(argument)||ts.isFunctionExpression(argument))continue;const escaped=mutableEscape(argument);if(escaped.size)report(`retained argument escape ${label(escaped)}`);}
  }
  ts.forEachChild(node,visit);
 };
 visit(source);
}

type Role={kind:'contract'|'schema';feature:string}|{kind:'neutral-helper'|'neutral-types'|'desktop'|'process'|'other'};
function role(file:string):Role {
 if(file==='src/shared/types/desktop.generated.ts')return {kind:'desktop'};
 const contract=file.match(/^src\/shared\/contracts\/([^/]+)\//);if(contract)return {kind:'contract',feature:contract[1]!};
 const schema=file.match(/^src\/shared\/schemas\/([^/.]+)\.[cm]?tsx?$/);if(schema)return {kind:'schema',feature:schema[1]!};
 if(file==='src/shared/contracts/ipc.ts'||file==='src/shared/contracts/wire.ts'||file.startsWith('src/shared/helpers/'))return {kind:'neutral-helper'};
 if(file.startsWith('src/shared/types/'))return {kind:'neutral-types'};
 if(/^src\/electron-(?:main|preload|renderer)\//.test(file))return {kind:'process'};
 return {kind:'other'};
}
/** Every resolved edge is checked; a neutral helper cannot launder another feature. */
export function auditFeatureEdge(file:string,target:string,add:Add):void {
 if(!target.startsWith('src/')&&!target.startsWith('tests/'))return;
 const from=role(file),to=role(target);
 const reject=(reason:string)=>add('ARCH-DEP-001',file,target,'feature-local contract/schema and neutral helpers',reason);
 const fromFeature='feature' in from?from.feature:file.match(/^src\/electron-(?:main|renderer)\/features\/([^/]+)\//)?.[1]??file.match(/^tests\/(?:main|renderer|shared)\/([^/]+)\//)?.[1];
 const toFeature='feature' in to?to.feature:target.match(/^src\/electron-(?:main|renderer)\/features\/([^/]+)\//)?.[1];
 if(fromFeature&&toFeature&&fromFeature!==toFeature){reject('Import only this feature’s own contract/schema; keep neutral helpers independent of product features');return;}
 if(from.kind==='contract'){
  if(to.kind==='desktop'||to.kind==='process'||to.kind==='other'||to.kind==='contract'&&to.feature!==from.feature)reject('Contracts may depend on their own schemas and neutral helpers/types');
 }else if(from.kind==='schema'){
  if(!['neutral-helper','neutral-types'].includes(to.kind))reject('Schemas depend only on neutral types/helpers; contracts depend on schemas');
 }else if(from.kind==='neutral-helper'||from.kind==='neutral-types'){
  if(to.kind!=='neutral-types'&&(from.kind==='neutral-types'||to.kind!=='neutral-helper'))reject('Neutral helpers/types cannot depend on product contracts/schemas or Desktop aggregation');
 }else if(from.kind==='desktop'){
  if(!(to.kind==='contract'&&/^src\/shared\/contracts\/[^/]+\/contract\.ts$/.test(target))&&target!=='src/shared/types/ipc.ts')reject('Generated Desktop derives only from shared contract types and neutral Result types');
 }else if(file.startsWith('src/shared/'))reject('Classify shared helpers under shared/helpers or shared/types; never launder feature-owned contracts');
 else if(to.kind==='contract'||to.kind==='schema'){
  if(fromFeature)return;
  const generated=file==='src/electron-main/generated/features.generated.ts'||file==='src/electron-preload/generated/capabilities.generated.ts';
  if(!(generated&&to.kind==='contract'&&/^src\/shared\/contracts\/[^/]+\/contract\.ts$/.test(target)))reject('Product contracts are consumed by their feature or exact generated composition, never process infrastructure');
 }
}

/**
 * Feature API types use the narrow, reviewable syntax Desktop['own-id'] directly.
 * Named import aliases, namespace qualification and import-type expressions work.
 * Whole-surface aliases, mapped/conditional reflection and nonliteral selectors are
 * rejected rather than claiming complete semantic analysis of arbitrary TS types.
 */
export function auditFeatureNamespace(source:ts.SourceFile,checker:ts.TypeChecker,file:string,add:Add):void {
 const feature=file.match(/^src\/electron-(?:main|preload|renderer)\/features\/([^/]+)\//)?.[1]??file.match(/^src\/shared\/contracts\/([^/]+)\//)?.[1]??file.match(/^src\/shared\/schemas\/([^/.]+)\.ts$/)?.[1];
 if(!feature)return;
 const desktop=(node:ts.Node):boolean=>{let symbol=checker.getSymbolAtLocation(node);if(symbol&&(symbol.flags&ts.SymbolFlags.Alias)){try{symbol=checker.getAliasedSymbol(symbol);}catch{}}return (symbol?.declarations??[]).some(declaration=>ts.isTypeAliasDeclaration(declaration)&&declaration.name.text==='Desktop'&&normalize(declaration.getSourceFile().fileName).endsWith('/src/shared/types/desktop.generated.ts'));};
 const reject=(target:string)=>add('ARCH-DEP-001',file,target,'this feature’s injected API type',`Use Desktop['${feature}'] directly; never retain or select another feature namespace`);
 const indexedOwn=(node:ts.Node):boolean=>{let object=node;while(ts.isParenthesizedTypeNode(object.parent))object=object.parent;const parent=object.parent;return ts.isIndexedAccessTypeNode(parent)&&parent.objectType===object&&ts.isLiteralTypeNode(parent.indexType)&&ts.isStringLiteralLike(parent.indexType.literal)&&parent.indexType.literal.text===feature;};
 const visit=(node:ts.Node):void=>{
  if(ts.isTypeReferenceNode(node)&&desktop(node.typeName)&&!indexedOwn(node))reject(node.getText(source));
  if(ts.isImportTypeNode(node)&&node.qualifier&&desktop(node.qualifier)&&!indexedOwn(node))reject(node.getText(source));
  if(ts.isExportSpecifier(node)&&desktop(node.propertyName??node.name))reject(`whole Desktop reexport ${node.getText(source)}`);
  if(ts.isExportDeclaration(node)&&!node.exportClause&&node.moduleSpecifier){const module=checker.getSymbolAtLocation(node.moduleSpecifier);if(module&&checker.getExportsOfModule(module).some(symbol=>symbol.declarations?.some(declaration=>ts.isTypeAliasDeclaration(declaration)&&declaration.name.text==='Desktop'&&normalize(declaration.getSourceFile().fileName).endsWith('/src/shared/types/desktop.generated.ts'))))reject('whole Desktop export-star');}
  ts.forEachChild(node,visit);
 };
 visit(source);
}
