import { clipboard, dialog } from 'electron';
import { writeChosenExport, writeChosenOriginal } from '../persistence/export';
export async function deliverApprovedText(method: 'copy' | 'export', text: string, performExport: (write: () => Promise<void>) => Promise<void> = write => write()): Promise<boolean> {
  if (method === 'copy') {
    await clipboard.writeText(text);
    return true;
  }
  const selection = await dialog.showSaveDialog({ title: 'Export approved content', defaultPath: 'content-approved.json', filters: [{ name: 'Content package', extensions: ['json'] }] });
  if (selection.canceled || !selection.filePath) return false;
  const destination = selection.filePath;
  await performExport(() => writeChosenExport(destination, text));
  return true;
}
export async function saveRetainedOriginal(filename: string, bytes: Uint8Array, performWrite: (write: () => Promise<void>) => Promise<void>): Promise<boolean> {
  const name = filename.replace(/[\\/\u0000-\u001f<>:"|?*]/g, '_').replace(/^\.+/, '_');
  const selection = await dialog.showSaveDialog({ title: 'Save retained original', defaultPath: name || 'original' });
  if (selection.canceled || !selection.filePath) return false;
  const destination = selection.filePath;
  await performWrite(() => writeChosenOriginal(destination, bytes));
  return true;
}
