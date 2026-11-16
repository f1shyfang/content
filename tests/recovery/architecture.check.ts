import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { auditRecoverySite } from '../../scripts/architecture/recovery-site';
import { runtimeRole } from '../../scripts/architecture/executable-sources';
const root = process.cwd();
const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'content-recovery-policy-'));
const results: string[] = [];
async function check(name: string, change?: () => Promise<void>) {
 await fs.rm(path.join(fixture, 'web'), { recursive: true, force: true });
 await fs.cp(path.join(root, 'web'), path.join(fixture, 'web'), { recursive: true });
 if (change) await change();
 const diagnostics: string[] = [];
 auditRecoverySite(fixture, (id) => diagnostics.push(id));
 assert.equal(diagnostics.includes('ARCH-RECOVERY-001'), Boolean(change), name);
 results.push(name);
}
const file = (name: string) => path.join(fixture, 'web/recovery', name);
try {
 await check('admitted static site');
 await check('extra executable rejected', () => fs.writeFile(file('extra.js'), 'export {};'));
 await check('cross-process import rejected', () => fs.appendFile(file('recovery.js'), "\nimport '../../src/electron-main/startup/bootstrap.ts';"));
 await check('browser persistence rejected', () => fs.appendFile(file('recovery.js'), "\nlocalStorage.setItem('token', token);"));
 await check('computed storage access rejected', () => fs.appendFile(file('recovery.js'), "\nwindow['local' + 'Storage'].setItem('token', token);"));
 await check('remote script rejected', async () => { const p = file('index.html'); await fs.writeFile(p, (await fs.readFile(p, 'utf8')).replace('./recovery.js', 'https://example.com/tracker.js')); });
 await check('unsafe CSP rejected', async () => { const p = file('vercel.json'); await fs.writeFile(p, (await fs.readFile(p, 'utf8')).replace("script-src 'self'", "script-src * 'unsafe-inline'")); });
 await check('secret config rejected', async () => { const p = file('config.js'); await fs.writeFile(p, (await fs.readFile(p, 'utf8')).replace('sb_publishable_', 'sb_secret_')); });
 for (const target of ['main', 'preload', 'renderer'] as const) assert.equal(runtimeRole(root, 'web/recovery/recovery.js', target), undefined);
 results.push('hosted source cannot enter any Electron bundle');
 console.log(JSON.stringify({ status: 'PASS', checks: results }, null, 2));
} finally { await fs.rm(fixture, { recursive: true, force: true }); }
