import { open, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
export async function writeChosenExport(destination: string, text: string): Promise<void> {
  await replaceChosenFile(destination, text);
}
export async function writeChosenOriginal(destination: string, bytes: Uint8Array): Promise<void> {
  await replaceChosenFile(destination, bytes);
}
async function replaceChosenFile(destination: string, contents: string | Uint8Array): Promise<void> {
  const temporary = path.join(path.dirname(destination), `.content-export-${randomUUID()}.tmp`);
  try {
    const file = await open(temporary, 'wx', 0o600);
    try {
      await file.writeFile(contents);
      await file.sync();
    } finally { await file.close(); }
    await rename(temporary, destination);
  } finally { await unlink(temporary).catch(() => {}); }
}
