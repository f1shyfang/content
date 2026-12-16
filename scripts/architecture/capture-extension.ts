import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { Add } from './executable-sources';

// Approval covers all executable bytes, including the manifest, styles and markup.
// Review every permission, resource and data flow before changing a digest.
const approved: Record<string, string> = {
  'manifest.json': '266304cdd244cd4ded6711a9e46567f29d5f05473b4dd20a554c844edba3a425',
  'popup.css': '81e8931bf0f27ffae71bb12dba58edf7f18dfbd388025c3633d81163d84c3410',
  'popup.html': 'f73089cac1adaf4c619f3e6e570ad397c916adad5f6eff93ed6c3dbc929e50d5',
  'popup.js': '4696f6e65426e0b33e9c1ab94a5cd6a2e3080260fec474d0b66e21d96d359a38',
};

export function auditCaptureExtension(cwd: string, add: Add) {
  const directory = path.join(cwd, 'web/capture');
  const reject = (name: string, detail: string) => add('ARCH-CAPTURE-001', 'web/capture/' + name,
    detail, 'standalone Chromium action', 'Restore the reviewed popup package or review a new exact file set');
  const files: Record<string, Buffer> = {};
  if (!fs.existsSync(directory) || !fs.lstatSync(directory).isDirectory() || fs.realpathSync(directory) !== directory) {
    reject('', 'missing or linked directory');
    return files;
  }
  if (JSON.stringify(fs.readdirSync(directory).sort()) !== JSON.stringify(Object.keys(approved).sort())) {
    reject('', 'unexpected or missing extension file');
    return files;
  }
  for (const [name, digest] of Object.entries(approved)) {
    const file = path.join(directory, name);
    if (!fs.lstatSync(file).isFile()) { reject(name, 'linked or non-file input'); continue; }
    const bytes = fs.readFileSync(file);
    if (createHash('sha256').update(bytes).digest('hex') !== digest) reject(name, 'unreviewed extension bytes');
    else files[name] = bytes;
  }
  return files;
}
