import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { auditCaptureExtension } from '../../scripts/architecture/capture-extension';
import { runtimeRole } from '../../scripts/architecture/executable-sources';

const fixture = mkdtempSync(path.join(tmpdir(), 'content-capture-audit-'));
const dir = path.join(fixture, 'web/capture');
const file = (name: string) => path.join(dir, name);
function check(name: string, change?: () => void) {
  rmSync(dir, { recursive: true, force: true });
  cpSync('web/capture', dir, { recursive: true });
  change?.();
  const diagnostics: string[] = [];
  const files = auditCaptureExtension(fixture, id => diagnostics.push(id));
  if (change) assert.deepEqual(diagnostics, ['ARCH-CAPTURE-001'], name);
  else {
    assert.deepEqual(diagnostics, []);
    assert.equal(Object.keys(files).length, 4);
    for (const target of ['main','renderer','preload'] as const) {
      for (const entry of Object.keys(files)) assert.equal(runtimeRole(fixture, file(entry), target), undefined);
    }
  }
  console.log('PASS', name);
}
try {
  check('approved package excluded from every Electron target');
  check('extra script', () => writeFileSync(file('worker.js'), ''));
  check('missing popup', () => rmSync(file('popup.js')));
  check('linked script', () => {
    rmSync(file('popup.js'));
    symlinkSync(path.resolve('web/capture/popup.js'), file('popup.js'));
  });
  check('host permissions', () => writeFileSync(file('manifest.json'), '{"host_permissions":["<all_urls>"]}'));
  check('automatic clipboard access', () => appendFileSync(file('popup.js'), 'navigator.clipboard.readText()'));
  check('persistent storage', () => appendFileSync(file('popup.js'), 'localStorage.x = 1'));
  check('Electron dependency', () => appendFileSync(file('popup.js'), 'import "../../src/electron-main/startup/bootstrap"'));
  check('remote assets', () => appendFileSync(file('popup.css'), '@import "https://example.org";'));
  check('inline code', () => appendFileSync(file('popup.html'), '<script>fetch("/")</script>'));
} finally { rmSync(fixture, {recursive:true, force:true}); }
