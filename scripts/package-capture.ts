import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { zipSync } from 'fflate';
import { auditCaptureExtension } from './architecture/capture-extension';

const files = auditCaptureExtension(process.cwd(), (id, file, reason) => {
  throw new Error(`${id} ${file} ${reason}`);
});
const zip = zipSync(files, { mtime: new Date(2026, 0, 1) });
mkdirSync('artifacts', { recursive: true });
const output = 'artifacts/content-capture.zip';
writeFileSync(output, zip);
console.log(output, createHash('sha256').update(zip).digest('hex'));
