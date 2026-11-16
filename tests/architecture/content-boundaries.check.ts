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
    ['Main fetch alias outside fixed service adapter', 'src/electron-main/startup/network-probe.ts', "const request=fetch;void request;", 'ARCH-NETWORK-001'],
    ['Computed global networking capability', 'src/electron-main/startup/network-probe.ts', "const request=globalThis['fetch'];void request;", 'ARCH-NETWORK-001'],
    ['Electron network alias outside service adapter', 'src/electron-main/startup/network-probe.ts', "import {net as network} from 'electron';void network;", 'ARCH-NETWORK-001'],
    ['Computed clipboard capability', 'src/electron-main/startup/network-probe.ts', "import * as electron from 'electron';const sink=electron['clipboard'];void sink;", 'ARCH-OWNER-001'],
    ['Main raw networking outside service adapter', 'src/electron-main/startup/network-probe.ts', "import https from 'node:https';void https;", 'ARCH-NETWORK-001'],
    ['Clipboard import outside delivery adapter', 'src/electron-main/startup/network-probe.ts', "import {clipboard as sink} from 'electron';sink.writeText('unapproved');", 'ARCH-OWNER-001'],
    ['Native delivery from a different owner', 'src/electron-main/features/scratchpad/delivery-probe.ts', "import {deliverApprovedText} from '../../startup/delivery';void deliverApprovedText('copy','unapproved');", 'ARCH-OWNER-001'],
    ['Direct exporter import outside native adapter', 'src/electron-main/startup/export-probe.ts', "import {writeChosenExport} from '../persistence/export';void writeChosenExport('/tmp/not-selected','unapproved');", 'ARCH-OWNER-001']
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
  await fs.mkdir('artifacts', { recursive: true });
  await fs.writeFile('artifacts/content-boundaries.json', JSON.stringify({ status: 'PASS', results }, null, 2));
  console.log(`PASS ${results.length} Content capability boundary fixtures`);
} finally { await fs.rm(directory, { recursive: true, force: true }); }
