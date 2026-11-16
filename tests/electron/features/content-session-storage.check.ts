import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { installedElectronBinary } from '../../../scripts/electron-binary';

const directory = await mkdtemp(path.join(tmpdir(), 'content-session-storage-'));
const output = path.resolve(`artifacts/content-session-storage-${randomUUID()}.json`);
const probe = path.join(directory, 'probe.cjs');
const checks: unknown[] = [];
let status = 'FAIL';
const source = `
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.setPath('userData', process.env.SESSION_PROBE_PROFILE);
app.enableSandbox();
app.whenReady().then(() => {
 const backend = safeStorage.getSelectedStorageBackend();
 const available = safeStorage.isEncryptionAvailable();
 const secure = available && ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(backend);
 const mode = process.env.SESSION_PROBE_MODE;
 const file = path.join(process.env.SESSION_PROBE_PROFILE, 'synthetic-credential.bin');
 const synthetic = 'synthetic-content-session-probe-not-a-token';
 if (mode === 'refuse') {
  if (secure || fs.existsSync(file)) throw new Error('Insecure backend refusal failed');
 } else {
  if (!secure) { console.log('SESSION_PROBE ' + JSON.stringify({ status: 'UNAVAILABLE', backend, available, mode })); app.exit(2); return; }
  if (mode === 'write') {
   fs.mkdirSync(process.env.SESSION_PROBE_PROFILE, { recursive: true });
   const cipher = safeStorage.encryptString(synthetic);
   if (cipher.includes(Buffer.from(synthetic))) throw new Error('Plaintext found');
   fs.writeFileSync(file, cipher, { mode: 0o600 });
  } else if (mode === 'read') {
   if (safeStorage.decryptString(fs.readFileSync(file)) !== synthetic) throw new Error('Restart decrypt mismatch');
  } else throw new Error('Invalid mode');
 }
 console.log('SESSION_PROBE ' + JSON.stringify({ status: 'PASS', backend, available, mode, pid: process.pid, electron: process.versions.electron, sandboxDisabled: app.commandLine.hasSwitch('no-sandbox') }));
 app.quit();
}).catch(() => { console.log('SESSION_PROBE ' + JSON.stringify({ status: 'FAIL', reason: 'Synthetic credential check failed' })); app.exit(1); });
`;
try {
  await writeFile(probe, source);
  const run = (mode: string, basic = false) => {
    const child = spawnSync(installedElectronBinary(), [...(basic ? ['--password-store=basic'] : []), probe], {
      env: { ...process.env, SESSION_PROBE_PROFILE: path.join(directory, basic ? 'refusal' : 'secure'), SESSION_PROBE_MODE: mode },
      encoding: 'utf8', timeout: 20000,
    });
    const line = child.stdout.split('\n').find(value => value.startsWith('SESSION_PROBE '));
    assert(line, `Probe did not report a result. Exit ${child.status}; ${child.error?.message ?? ''}`);
    const result = JSON.parse(line.slice('SESSION_PROBE '.length));
    checks.push(result);
    assert.notEqual(result.status, 'FAIL');
    if (result.status === 'PASS') {
      assert.equal(child.status, 0);
      assert.equal(result.sandboxDisabled, false);
    } else assert.equal(child.status, 2);
    return result;
  };
  assert.equal(run('refuse', true).status, 'PASS');
  const first = run('write');
  if (first.status === 'UNAVAILABLE') status = 'UNAVAILABLE';
  else {
    const second = run('read');
    assert.equal(second.status, 'PASS');
    assert.notEqual(first.pid, second.pid);
    status = 'PASS';
  }
} finally {
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify({ status, checks, synthetic: true, provider: 'real Electron safeStorage', limitation: 'The secure case requires a real protected Linux keyring. The basic backend case proves refusal only.' }, null, 2) + '\n');
  await rm(directory, { recursive: true, force: true });
  console.log(`${status} ${output}`);
  if (status !== 'PASS') process.exitCode = status === 'UNAVAILABLE' ? 2 : 1;
}
