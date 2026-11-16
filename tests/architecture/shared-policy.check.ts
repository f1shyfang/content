import ts from 'typescript';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {audit} from '../../scripts/arch-boundaries';
import {auditSharedPurity,auditFeatureEdge,auditFeatureNamespace} from '../../scripts/architecture/shared-policy';
import {createFeature} from '../../scripts/create-feature';
import {generate} from '../../scripts/generate';

type RecordEvidence={name:string;status:'PASS';expected:string;diagnostics:string[];command?:string;mode?:'helper'|'production-checker'};
const records:RecordEvidence[]=[];
const root=process.cwd();const stage=await fs.mkdtemp(path.join(os.tmpdir(),'dune-shared-policy-'));const output=path.resolve('artifacts',`shared-policy-${randomUUID()}`);await fs.mkdir(output,{recursive:true});
const purityCases:[string,string,boolean][]=[
 ['exact retained array write/read',"const state:string[]=[];export function write(value:string){state.push(value);}export function read(){return state;}",false],
 ['array alias mutation',"const state:string[]=[];export function write(value:string){const alias=state;alias.push(value);}",false],
 ['array mutator extraction',"const state:string[]=[];const save=state.push;export function write(value:string){save(value);}",false],
 ['destructured mutator',"const state:string[]=[];export function write(value:string){const {push:save}=state;save(value);}",false],
 ['bound array mutator',"const state:string[]=[];export const save=state.push.bind(state);",false],
 ['retained array indexed write',"const state:string[]=[];export function write(value:string){state[0]=value;}",false],
 ['retained destructuring write',"const state:string[]=[];export function write(value:string){[state[0]]=[value];}",false],
 ['object assignment',"const state={value:0};export function write(value:number){state.value=value;}",false],
 ['nested structural alias',"const state={nested:{value:0}};export function write(value:number){const alias:{value:number}=state.nested;alias.value=value;}",false],
 ['object increment',"const state={value:0};export function write(){state.value++;}",false],
 ['object delete',"const state:{value?:number}={value:0};export function write(){delete state.value;}",false],
 ['mutable array export',"export const state:string[]=[];",false],
 ['mutable object export',"export const state={value:0};",false],
 ['alias reexport',"const state:string[]=[];const alias=state;export {alias};",false],
 ['module object methods',"const state:string[]=[];export const api={write(value:string){state.push(value);},read(){return state;}};",false],
 ['mutable return escape',"const state:string[]=[];export const read=()=>state;",false],
 ['mutable wrapper escape',"const state:string[]=[];export function read(){return {values:state};}",false],
 ['unknown callback escape',"const state:string[]=[];export function write(capture:(values:string[])=>void){capture(state);}",false],
 ['object assign mutation',"const state={value:0};export function write(){Object.assign(state,{value:1});}",false],
 ['reflect mutation',"const state={value:0};export function write(){Reflect.set(state,'value',1);}",false],
 ['Map mutation',"const state=new Map<string,string>();export function write(key:string,value:string){state.set(key,value);}",false],
 ['Map nested alias',"const state=new Map<string,{value:number}>();export function write(){const value=state.get('a');if(value)value.value++;}",false],
 ['Set mutation',"const state=new Set<string>();export function write(value:string){state.add(value);}",false],
 ['Set method alias',"const state=new Set<string>();const add=state.add;export function write(value:string){add(value);}",false],
 ['Map retained escape',"const state=new Map<string,string>();export function read(){return state;}",false],
 ['for-of retained element mutation',"const state=[{value:0}];export function write(){for(const item of state)item.value++;}",false],
 ['inline callback retained element mutation',"const state=[{value:0}];export function write(){state.forEach(item=>{item.value++;});}",false],
 ['named callback retained element mutation',"const state=[{value:0}];function mutate(item:{value:number}){item.value++;}export function write(){state.forEach(mutate);}",false],
 ['retained closure factory singleton',"function make(){const state:string[]=[];return(value:string)=>state.push(value);}export const save=make();",false],
 ['closure factory object methods',"function make(){const state:string[]=[];const api={save(value:string){state.push(value);},read(){return state;}};return api;}export const api=make();",false],
 ['closure factory alias',"function make(){const state:string[]=[];const alias=state;const save=(value:string)=>alias.push(value);return save;}export const save=make();",false],
 ['forwarded closure factory state',"function capture(state:string[]){return(value:string)=>state.push(value);}function make(){const state:string[]=[];return capture(state);}export const save=make();",false],
 ['schema factory retained cache',"import {z} from 'zod';function make(){const seen=new Set<string>();return z.string().refine(value=>{seen.add(value);return seen.size<2;});}export const input=make();",false],
 ['schema-shaped object cannot exempt retained state',"export const state={_def:{},values:[] as string[],safeParse(value:string):boolean{this.values.push(value);return true;}};export function write(value:string){state.safeParse(value);}",false],
 ['primitive exported constants',"export const version=1;export const title='Dune';",true],
 ['readonly tuple constant',"export const values=['one','two'] as const;",true],
 ['deep readonly object constant',"export const options={version:1,nested:{name:'Dune'}} as const;",true],
 ['private effective array constant',"const values=['one','two'];export function has(value:string){return values.includes(value);}",true],
 ['private object constant read',"const options={limit:10};export function limit(){return options.limit;}",true],
 ['fresh primitive array copy',"const values=['one','two'];export function snapshot(){return values.slice();}",true],
 ['temporary validation Set',"export function unique(values:readonly string[]){const seen=new Set<string>();for(const value of values)seen.add(value);return seen.size===values.length;}",true],
 ['temporary callback Set',"export function unique(values:readonly string[]){const seen=new Set<string>();values.forEach(value=>seen.add(value));return seen.size===values.length;}",true],
 ['temporary validation Map',"export function count(values:readonly string[]){const counts=new Map<string,number>();for(const value of values)counts.set(value,(counts.get(value)??0)+1);return counts.size;}",true],
 ['pure constant reduction copies',"const values=['one','two'];export function snapshot(){return values.reduce((copy,value)=>{copy.push(value);return copy;},[] as string[]);}",true],
 ['immutable closure lookup',"function lookup(){const values=['one','two'] as const;return(value:string)=>values.some(item=>item===value);}export const has=lookup();",true],
 ['pure schema construction',"import {z} from 'zod';export const text=z.string().min(1);export const item=z.strictObject({text});",true],
 ['function-local schema validator collections',"import {z} from 'zod';export const input=z.array(z.string()).refine(values=>{const seen=new Set(values);return seen.size===values.length;});",true],
 ['neutral contract construction',"import {z} from 'zod';import {defineContract} from '__IPC__';const input=z.null(),output=z.strictObject({status:z.literal('ready')});export const contract=defineContract({version:1,commands:{status:{input,output}},events:{}});",true]
];
const namespaceCases:[string,string,boolean][]=[
 ['direct own namespace',"import type {Desktop} from '__DESKTOP__';export type Api=Desktop['__OWN__'];",true],
 ['named own import alias',"import type {Desktop as Surface} from '__DESKTOP__';export type Api=Surface['__OWN__'];",true],
 ['namespace own qualification',"import type * as Surface from '__DESKTOP__';export type Api=Surface.Desktop['__OWN__'];",true],
 ['own import-type expression',"export type Api=import('__DESKTOP__').Desktop['__OWN__'];",true],
 ['parenthesized own namespace',"import type {Desktop} from '__DESKTOP__';export type Api=(Desktop)['__OWN__'];",true],
 ['direct foreign namespace',"import type {Desktop} from '__DESKTOP__';export type Api=Desktop['__FOREIGN__'];",false],
 ['named foreign import alias',"import type {Desktop as Surface} from '__DESKTOP__';export type Api=Surface['__FOREIGN__'];",false],
 ['namespace foreign qualification',"import type * as Surface from '__DESKTOP__';export type Api=Surface.Desktop['__FOREIGN__'];",false],
 ['foreign import-type expression',"export type Api=import('__DESKTOP__').Desktop['__FOREIGN__'];",false],
 ['whole Desktop alias',"import type {Desktop} from '__DESKTOP__';type Whole=Desktop;export type Api=Whole['__OWN__'];",false],
 ['whole mapped Desktop',"import type {Desktop} from '__DESKTOP__';export type Api=Pick<Desktop,'__OWN__'>;",false],
 ['conditional Desktop reflection',"import type {Desktop} from '__DESKTOP__';export type Api=Desktop extends infer Surface?Surface:never;",false],
 ['nonliteral Desktop selector',"import type {Desktop} from '__DESKTOP__';type Key='__OWN__';export type Api=Desktop[Key];",false],
 ['whole Desktop reexport',"export type {Desktop} from '__DESKTOP__';",false],
 ['whole Desktop star reexport',"export type * from '__DESKTOP__';",false]
];
try{
 await fs.symlink(path.join(root,'node_modules'),path.join(stage,'node_modules'),'dir');
 const paths:string[]=[];
 for(let i=0;i<purityCases.length;i++){const file=path.join(stage,'src/shared',`case-${i}.ts`);await fs.mkdir(path.dirname(file),{recursive:true});let text=purityCases[i]![1];text=text.replace('__IPC__',path.relative(path.dirname(file),path.join(root,'src/shared/contracts/ipc')).replaceAll('\\','/'));await fs.writeFile(file,'export {};\n'+text);paths.push(file);}
 const config=ts.readConfigFile(path.join(root,'tsconfig.shared.json'),ts.sys.readFile);const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,root);const program=ts.createProgram(paths,parsed.options);const checker=program.getTypeChecker();
 for(let i=0;i<purityCases.length;i++){
  const [name,,allowed]=purityCases[i]!;const diagnostics:string[]=[];const source=program.getSourceFile(paths[i]!)!;
  auditSharedPurity(source,checker,`src/shared/case-${i}.ts`,(id,_file,target)=>diagnostics.push(`${id}: ${target}`));
  assert.equal(diagnostics.some(message=>message.startsWith('ARCH-SHARED-001')),!allowed,`${name}: ${JSON.stringify(diagnostics)}`);
  records.push({name,status:'PASS',expected:allowed?'PASS':'ARCH-SHARED-001',diagnostics});
 }
 for(let i=0;i<namespaceCases.length;i++){
  const [name,text,allowed]=namespaceCases[i]!;const file=path.join(stage,'src/electron-renderer/features/scratchpad',`namespace-${i}.ts`);await fs.mkdir(path.dirname(file),{recursive:true});const desktop=path.relative(path.dirname(file),path.join(root,'src/shared/types/desktop.generated')).replaceAll('\\','/');await fs.writeFile(file,text.replaceAll('__DESKTOP__',desktop).replaceAll('__OWN__','scratchpad').replaceAll('__FOREIGN__','audit-beta'));
  const namespaceProgram=ts.createProgram([file],parsed.options);const diagnostics:string[]=[];auditFeatureNamespace(namespaceProgram.getSourceFile(file)!,namespaceProgram.getTypeChecker(),`src/electron-renderer/features/scratchpad/namespace-${i}.ts`,(id,_file,target)=>diagnostics.push(`${id}: ${target}`));assert.equal(diagnostics.length===0,allowed,`${name}: ${JSON.stringify(diagnostics)}`);records.push({name,status:'PASS',expected:allowed?'PASS':'ARCH-DEP-001',diagnostics});
 }
 const edges:[string,string,string,boolean][]=[
  ['own contract schema','src/shared/contracts/alpha/contract.ts','src/shared/schemas/alpha.ts',true],
  ['own contract neutral helper','src/shared/contracts/alpha/contract.ts','src/shared/contracts/ipc.ts',true],
  ['own schema neutral helper','src/shared/schemas/alpha.ts','src/shared/contracts/wire.ts',true],
  ['own schema neutral types','src/shared/schemas/alpha.ts','src/shared/types/ipc.ts',true],
  ['generated Desktop aggregation alpha','src/shared/types/desktop.generated.ts','src/shared/contracts/alpha/contract.ts',true],
  ['generated Desktop aggregation beta','src/shared/types/desktop.generated.ts','src/shared/contracts/beta/contract.ts',true],
  ['own Renderer Desktop indexed import','src/electron-renderer/features/alpha/entrypoint.tsx','src/shared/types/desktop.generated.ts',true],
  ['own Main schema import','src/electron-main/features/alpha/handlers.ts','src/shared/schemas/alpha.ts',true],
  ['cross feature schema','src/shared/schemas/alpha.ts','src/shared/schemas/beta.ts',false],
  ['cross feature contract','src/shared/contracts/alpha/contract.ts','src/shared/contracts/beta/contract.ts',false],
  ['cross feature process contract','src/electron-main/features/alpha/handlers.ts','src/shared/contracts/beta/contract.ts',false],
  ['cross feature process schema','src/electron-renderer/features/alpha/entrypoint.tsx','src/shared/schemas/beta.ts',false],
  ['reverse schema contract','src/shared/schemas/alpha.ts','src/shared/contracts/alpha/contract.ts',false],
  ['neutral helper laundering','src/shared/helpers/bridge.ts','src/shared/schemas/beta.ts',false],
  ['neutral type laundering','src/shared/types/bridge.ts','src/shared/contracts/beta/contract.ts',false],
  ['generated filename is no exemption','src/shared/helpers/bridge.generated.ts','src/shared/schemas/beta.ts',false],
  ['Desktop direct schema bypass','src/shared/types/desktop.generated.ts','src/shared/schemas/beta.ts',false],
  ['contract Desktop reverse dependency','src/shared/contracts/alpha/contract.ts','src/shared/types/desktop.generated.ts',false],
  ['schema Desktop reverse dependency','src/shared/schemas/alpha.ts','src/shared/types/desktop.generated.ts',false]
 ];
 for(const [name,file,target,allowed]of edges){const diagnostics:string[]=[];auditFeatureEdge(file,target,(id,_file,target)=>diagnostics.push(`${id}: ${target}`));assert.equal(diagnostics.length===0,allowed,`${name}: ${JSON.stringify(diagnostics)}`);records.push({name,status:'PASS',expected:allowed?'PASS':'ARCH-DEP-001',diagnostics});}
 // Genuine disposable feature sets exercise the integrated production checker, not path-only mock objects.
 const genuine=path.join(stage,'genuine');await fs.mkdir(genuine);
 for(const directory of ['src','scripts','architecture','tests/main','tests/renderer','tests/shared','tests/electron/features','references','web/recovery']){await fs.mkdir(path.dirname(path.join(genuine,directory)),{recursive:true});try{await fs.cp(path.join(root,directory),path.join(genuine,directory),{recursive:true,filter:source=>!source.includes('/.run-')&&!source.includes('/.shared-policy-')});}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
 for(const file of ['package.json','package-lock.json','tsconfig.base.json','tsconfig.main.json','tsconfig.preload.json','tsconfig.renderer.json','tsconfig.shared.json','vite.main.config.ts','vite.preload.config.ts','vite.renderer.config.ts','forge.config.cjs','index.html'])await fs.copyFile(path.join(root,file),path.join(genuine,file));
 await fs.symlink(path.join(root,'node_modules'),path.join(genuine,'node_modules'),'dir');
 await createFeature('audit-alpha',{root:genuine});await createFeature('audit-beta',{root:genuine});await generate(genuine,true);
 const command=async(name:string,expected:string|undefined)=>{
  const report=await audit(genuine);
  if(expected){assert.equal(report.status,'FAIL',`${name}: ${JSON.stringify(report)}`);assert(report.diagnostics.some(item=>item.id===expected),`${name}: ${JSON.stringify(report)}`);}else assert.equal(report.status,'PASS',`${name}: ${JSON.stringify(report)}`);
  records.push({name,status:'PASS',expected:expected??'PASS',diagnostics:report.diagnostics.map(item=>`${item.id}: ${item.target}`),command:'audit(genuine) from scripts/arch-boundaries.ts with real configs/feature tree',mode:'production-checker'});
 };
 await command('genuine two-feature own schema and generated Desktop positive',undefined);
 const own=path.join(genuine,'src/shared/schemas/audit-alpha.ts');const original=await fs.readFile(own,'utf8');
 for(const [name,text]of [
  ['genuine cross-feature value reexport',"export {statusOutput as foreignOutput} from './audit-beta';"],
  ['genuine cross-feature type reexport',"export type {statusOutput as ForeignOutput} from './audit-beta';"],
  ['genuine cross-feature import type',"import type {statusOutput as ForeignOutput} from './audit-beta';export type Foreign=typeof ForeignOutput;"],
  ['genuine exact audit scratchpad schema reexport',"export {text as foreignText} from './scratchpad';"]
 ] as const){await fs.writeFile(own,original+'\n'+text+'\n');await command(name,'ARCH-DEP-001');await fs.writeFile(own,original);}
 await fs.mkdir(path.join(genuine,'src/shared/helpers'),{recursive:true});const bridge=path.join(genuine,'src/shared/helpers/bridge.ts');await fs.writeFile(bridge,"export {statusOutput} from '../schemas/audit-beta';");await fs.writeFile(own,original+"\nexport {statusOutput as foreignOutput} from '../helpers/bridge';\n");await command('genuine multihop neutral helper laundering','ARCH-DEP-001');await fs.writeFile(own,original);await fs.unlink(bridge);
 const mutation=path.join(genuine,'src/shared/audit-runtime-state.ts');await fs.writeFile(mutation,purityCases[0]![1]);await command('actual production checker exact mutable shared state','ARCH-SHARED-001');await fs.unlink(mutation);
 await fs.writeFile(mutation,purityCases[28]![1]);await command('actual production checker retained closure factory','ARCH-SHARED-001');await fs.unlink(mutation);
 // Every helper assertion is also exercised against the integrated production checker.
 const replayBatch=async(group:string,cases:[string,string,boolean][],folder:string,transform:(text:string)=>string)=>{
  for(const allowed of [true,false]){
   const files=cases.map((item,index)=>({item,index})).filter(({item})=>item[2]===allowed).map(({item,index})=>({item,relative:`${folder}/${group}-${index}.ts`}));
   for(const {item,relative}of files){await fs.mkdir(path.dirname(path.join(genuine,relative)),{recursive:true});await fs.writeFile(path.join(genuine,relative),'export {};\n'+transform(item[1]));}
   const result=await audit(genuine);if(allowed)assert.equal(result.status,'PASS',`${group} positive batch: ${JSON.stringify(result)}`);
   for(const {item,relative}of files){const diagnostic=group==='purity'?'ARCH-SHARED-001':'ARCH-DEP-001';const actual=result.diagnostics.filter(value=>value.file===relative);assert.equal(actual.some(value=>value.id===diagnostic),!allowed,`${group} ${item[0]}: ${JSON.stringify(actual)}`);records.push({name:`production ${group}: ${item[0]}`,status:'PASS',expected:allowed?'PASS':diagnostic,diagnostics:actual.map(value=>`${value.id}: ${value.target}`),command:'actual audit(genuine), isolated per-source mutation batch',mode:'production-checker'});}
   for(const {relative}of files)await fs.unlink(path.join(genuine,relative));
  }
 };
 await replayBatch('purity',purityCases,'src/shared/helpers',text=>text.replace('__IPC__','../contracts/ipc'));
 for(const [name,from,to,allowed]of edges){
  const actual=(value:string)=>value.replaceAll('/alpha/','/audit-alpha/').replaceAll('/beta/','/audit-beta/').replaceAll('/alpha.ts','/audit-alpha.ts').replaceAll('/beta.ts','/audit-beta.ts');
  const importer=path.join(genuine,actual(from)),target=path.join(genuine,actual(to));let previous:string|undefined;
  try{previous=await fs.readFile(importer,'utf8');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  await fs.mkdir(path.dirname(importer),{recursive:true});
  try{await fs.access(target);}catch{await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,'export type Marker={readonly ready:true};\n');}
  const specifier=path.relative(path.dirname(importer),target).replaceAll('\\','/').replace(/\.tsx?$/,'');
  await fs.writeFile(importer,(previous??'')+`\nimport type * as PolicyProbe from '${specifier.startsWith('.')?specifier:'./'+specifier}';export type PolicyEdge=typeof PolicyProbe;\n`);
  try{await command(`production edge: ${name}`,allowed?undefined:'ARCH-DEP-001');}finally{if(previous===undefined)await fs.unlink(importer);else await fs.writeFile(importer,previous);}
 }
 await replayBatch('namespace',namespaceCases,'src/electron-renderer/features/audit-alpha',text=>text.replaceAll('__DESKTOP__','../../../shared/types/desktop.generated').replaceAll('__OWN__','audit-alpha').replaceAll('__FOREIGN__','audit-beta'));
 await command('genuine counterparts restored',undefined);
 // The CI entry also runs the retained-state/barrel regression suite, with separate evidence/counts.
 await import('./shared-policy-barrel.check');
 await fs.writeFile(path.join(output,'report.json'),JSON.stringify({status:'PASS',count:records.length,productionCheckerCount:records.filter(record=>record.mode==='production-checker').length,helperAssertionCount:records.filter(record=>record.mode!=='production-checker').length,records},null,2)+'\n');console.log(`PASS ${records.length} shared purity/feature policy fixtures; ${output}/report.json`);
}finally{await fs.rm(stage,{recursive:true,force:true});}
