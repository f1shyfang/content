import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import type { Add } from './executable-sources';

const files = ['config.js', 'index.html', 'recovery.js', 'styles.css', 'vercel.json'];
const origin = 'https://tnlaeeyenowarngrzops.supabase.co';
export function auditRecoverySite(cwd: string, add: Add): string[] {
 const directory = path.join(cwd, 'web/recovery');
 const reject = (file: string, detail: string) => add('ARCH-RECOVERY-001', `web/recovery/${file}`, detail, 'standalone recovery site', 'Keep the exact static site isolated from all Electron roots and browser persistence');
 if (!fs.existsSync(directory)) { reject('', 'missing recovery site'); return []; }
 const entries = fs.readdirSync(directory).sort();
 if (JSON.stringify(entries) !== JSON.stringify(files)) reject('', 'unclassified or missing site file');
 const webEntries = fs.readdirSync(path.join(cwd, 'web'));
 if (JSON.stringify(webEntries.sort()) !== JSON.stringify(['capture', 'recovery'])) reject('', 'unclassified web root');
 for (const file of files) {
  const absolute = path.join(directory, file);
  if (!fs.existsSync(absolute) || !fs.lstatSync(absolute).isFile() || fs.realpathSync(absolute) !== absolute) { reject(file, 'missing, non-file or symlink'); continue; }
  const text = fs.readFileSync(absolute, 'utf8');
  if (file.endsWith('.js')) {
   const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
   const forbidden = new Set(['localStorage', 'sessionStorage', 'indexedDB', 'cookie', 'caches', 'serviceWorker', 'SharedWorker', 'Worker', 'WebSocket', 'EventSource', 'sendBeacon', 'eval', 'Function', 'require', 'process', 'Buffer', 'innerHTML', 'outerHTML', 'insertAdjacentHTML', 'write', 'Reflect']);
   let imports = 0;
   const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
     imports++;
     if (file !== 'recovery.js' || !ts.isStringLiteral(node.moduleSpecifier) || node.moduleSpecifier.text !== './config.js') reject(file, 'unapproved module dependency');
    }
    if (ts.isExportDeclaration(node) || ts.isImportEqualsDeclaration(node) || ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) reject(file, 'unapproved module dependency');
    if (ts.isIdentifier(node) && forbidden.has(node.text) || ts.isElementAccessExpression(node)) reject(file, 'unapproved dynamic access, execution, persistence or network mechanism');
    ts.forEachChild(node, visit);
   };
   visit(source);
   if (file === 'recovery.js' && imports !== 1) reject(file, 'expected only fixed configuration import');
   if (file === 'config.js') {
    const expected = ['supabaseUrl', 'publishableKey'];
    const declarations = source.statements.flatMap(statement => ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : []);
    if (source.statements.length !== 2 || declarations.length !== 2 || declarations.some((item, index) => !ts.isIdentifier(item.name) || item.name.text !== expected[index] || !item.initializer || !ts.isStringLiteral(item.initializer) || (index === 0 ? item.initializer.text !== origin : !/^sb_publishable_[A-Za-z0-9_-]+$/.test(item.initializer.text)))) reject(file, 'configuration must contain only literal public project settings');
   }
  }
  if (file === 'index.html') {
   const scripts = [...text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
   if (scripts.length !== 1 || scripts[0]?.[1]?.trim() !== 'type="module" src="./recovery.js"' || scripts[0]?.[2]?.trim()) reject(file, 'expected one local module script');
   if (/<(?:iframe|object|embed|base|style)\b|\son[a-z]+\s*=|\sstyle\s*=/i.test(text)) reject(file, 'inline or embedded active content');
   const urls = [...text.matchAll(/\b(?:src|href|action)\s*=\s*"([^"]*)"/gi)].map(match => match[1]);
   if (JSON.stringify(urls) !== JSON.stringify(['./styles.css', './recovery.js'])) reject(file, 'unapproved HTML resource');
  }
  if (file === 'styles.css' && /@import|url\s*\(/i.test(text)) reject(file, 'external CSS dependency');
  if (file === 'vercel.json') {
   try {
    const config = JSON.parse(text);
    const rule = config.headers[0];
    const headerNames = ['Cache-Control', 'Content-Security-Policy', 'Permissions-Policy', 'Referrer-Policy', 'X-Content-Type-Options', 'X-Frame-Options'];
    if (JSON.stringify(Object.keys(rule).sort()) !== JSON.stringify(['headers', 'source']) || JSON.stringify(rule.headers.map((header: {key: string}) => header.key).sort()) !== JSON.stringify(headerNames) || rule.headers.some((header: object) => JSON.stringify(Object.keys(header).sort()) !== JSON.stringify(['key', 'value']))) reject(file, 'unexpected or duplicate header configuration');
    const headers = Object.fromEntries(rule.headers.map((header: {key: string; value: string}) => [header.key, header.value]));
    if (JSON.stringify(Object.keys(config).sort()) !== JSON.stringify(['buildCommand','framework','headers','installCommand']) || config.framework !== null || config.buildCommand !== '' || config.installCommand !== '' || config.headers.length !== 1 || config.headers[0].source !== '/(.*)') reject(file, 'unexpected deployment configuration');
    const csp = `default-src 'none'; script-src 'self'; style-src 'self'; connect-src ${origin}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'`;
    if (headers['Content-Security-Policy'] !== csp || headers['Referrer-Policy'] !== 'no-referrer' || headers['Cache-Control'] !== 'no-store' || headers['X-Content-Type-Options'] !== 'nosniff' || headers['X-Frame-Options'] !== 'DENY') reject(file, 'recovery security headers changed');
   } catch { reject(file, 'invalid deployment configuration'); }
  }
 }
 return files.map(file => path.join(directory, file));
}
