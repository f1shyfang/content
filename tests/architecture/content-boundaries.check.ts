import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { audit } from '../../scripts/arch-boundaries';
const root = process.cwd();
const directory = await fs.mkdtemp(path.join(root, '.content-boundary-'));
const results: { name: string; status: 'PASS'; diagnostic: string }[] = [];
try {
  for (const name of ['src', 'scripts', 'architecture', 'tests']) await fs.cp(name, path.join(directory, name), { recursive: true });
  await fs.mkdir(path.join(directory, 'web'), { recursive: true });
  await fs.cp('web/recovery', path.join(directory, 'web/recovery'), { recursive: true });
  for (const name of await fs.readdir(root)) if (/^(tsconfig.*\.json|vite.*\.ts|package\.json|eslint\.config\.mjs|forge\.config\.cjs|index\.html)$/.test(name)) await fs.copyFile(name, path.join(directory, name));
  const initial = await audit(directory, { cruiser: false });
  assert.deepEqual(initial.diagnostics, [], 'approved Content adapters must pass');
  const cases = [
    ['Document parser outside import adapter', 'src/electron-main/features/content/parser-probe.ts', "import {PDFiumLibrary} from '@hyzyla/pdfium/inline';void PDFiumLibrary;", 'ARCH-EXTERNAL-001'],
    ['Media parser outside import adapter', 'src/electron-main/features/content/parser-probe.ts', "import {Input} from 'mediabunny';void Input;", 'ARCH-EXTERNAL-001'],
    ['Original file save from another feature', 'src/electron-main/features/scratchpad/original-probe.ts', "import {saveRetainedOriginal} from '../../startup/delivery';void saveRetainedOriginal;", 'ARCH-OWNER-001'],
    ['Original byte writer outside chosen-file adapter', 'src/electron-main/startup/original-probe.ts', "import {writeChosenOriginal} from '../persistence/export';void writeChosenOriginal;", 'ARCH-OWNER-001'],
    ['Main fetch alias outside fixed service adapter', 'src/electron-main/startup/network-probe.ts', "const request=fetch;void request;", 'ARCH-NETWORK-001'],
    ['Computed global networking capability', 'src/electron-main/startup/network-probe.ts', "const request=globalThis['fetch'];void request;", 'ARCH-NETWORK-001'],
    ['Electron network alias outside service adapter', 'src/electron-main/startup/network-probe.ts', "import {net as network} from 'electron';void network;", 'ARCH-NETWORK-001'],
    ['Computed clipboard capability', 'src/electron-main/startup/network-probe.ts', "import * as electron from 'electron';const sink=electron['clipboard'];void sink;", 'ARCH-OWNER-001'],
    ['Main raw networking outside service adapter', 'src/electron-main/startup/network-probe.ts', "import https from 'node:https';void https;", 'ARCH-NETWORK-001'],
    ['Clipboard import outside delivery adapter', 'src/electron-main/startup/network-probe.ts', "import {clipboard as sink} from 'electron';sink.writeText('unapproved');", 'ARCH-OWNER-001'],
    ['Native delivery from a different owner', 'src/electron-main/features/scratchpad/delivery-probe.ts', "import {deliverApprovedText} from '../../startup/delivery';void deliverApprovedText('copy','unapproved');", 'ARCH-OWNER-001'],
    ['Direct exporter import outside native adapter', 'src/electron-main/startup/export-probe.ts', "import {writeChosenExport} from '../persistence/export';void writeChosenExport('/tmp/not-selected','unapproved');", 'ARCH-OWNER-001']
    ,['OS cryptography alias outside adapter', 'src/electron-main/startup/credential-probe.ts', "import {safeStorage as vault} from 'electron';void vault;", 'ARCH-API-001']
    ,['Computed OS cryptography capability', 'src/electron-main/startup/credential-probe.ts', "import * as electron from 'electron';void electron['safeStorage'];", 'ARCH-API-001']
    ,['Credential protection from wrong feature owner', 'src/electron-main/features/content/credential-probe.ts', "import {credentialProtection} from '../../security/credentials';void credentialProtection;", 'ARCH-OWNER-001']
    ,['Credential owner type import from service', 'src/electron-main/features/content/credential-probe.ts', "import type {createAccount} from './account';type Owner=typeof createAccount;", 'ARCH-OWNER-001']
    ,['Plaintext credential fallback', 'src/electron-main/startup/credential-probe.ts', "import {safeStorage} from 'electron';safeStorage.setUsePlainTextEncryption(true);", 'ARCH-API-001']
    ,['Computed plaintext credential fallback', 'src/electron-main/security/credential-probe.ts', "import {safeStorage} from 'electron';const key='setUsePlainTextEncryption';safeStorage[key](true);", 'ARCH-API-001']
  ] as const;
  for (const [name, file, contents, diagnostic] of cases) {
    const target = path.join(directory, file);
    await fs.writeFile(target, contents);
    try {
      const result = await audit(directory, { cruiser: false });
      assert(result.diagnostics.some(item => item.id === diagnostic), `${name} must fail ${diagnostic}`);
      results.push({ name, status: 'PASS', diagnostic });
    } finally { await fs.rm(target); }
  }
  const parser = path.join(directory, 'src/electron-main/features/content/import-processing.ts');
  const parserSource = await fs.readFile(parser, 'utf8');
  for (const [name, contents] of [
    ['Media filesystem wrapper inside parser', "import {FilePathSource} from 'mediabunny';void FilePathSource;"],
    ['Media namespace hides privileged wrappers', "import * as media from 'mediabunny';void media;"],
    ['PDF root dynamic loaders', "import * as pdf from '@hyzyla/pdfium';void pdf;"],
    ['Dynamic parser namespace', "void import('mediabunny');"],
    ['CommonJS parser namespace', "void require('mediabunny');"],
    ['Re-exported media filesystem wrapper', "export {FilePathSource} from 'mediabunny';"],
    ['Re-exported media namespace', "export * from 'mediabunny';"],
  ]) {
    try {
      await fs.writeFile(parser, `${parserSource}\n${contents}\n`);
      const result = await audit(directory, { cruiser: false });
      assert(result.diagnostics.some(item => item.id === 'ARCH-EXTERNAL-001'), `${name} must fail ARCH-EXTERNAL-001`);
      results.push({ name: name!, status: 'PASS', diagnostic: 'ARCH-EXTERNAL-001' });
    } finally { await fs.writeFile(parser, parserSource); }
  }
  await fs.mkdir('artifacts', { recursive: true });
  await fs.writeFile('artifacts/content-boundaries.json', JSON.stringify({ status: 'PASS', results }, null, 2));
  console.log(`PASS ${results.length} Content capability boundary fixtures`);
} finally { await fs.rm(directory, { recursive: true, force: true }); }
