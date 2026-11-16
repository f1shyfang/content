import { clipboard, dialog } from 'electron';
import { writeChosenExport } from '../persistence/export';
export async function deliverApprovedText(method: 'copy' | 'export', text: string, performExport: (write: () => Promise<void>) => Promise<void> = write => write()): Promise<boolean> {
  if (method === 'copy') {
    clipboard.writeText(text);
    return true;
  }
  const selection = await dialog.showSaveDialog({ title: 'Export approved content', defaultPath: 'content-approved.json', filters: [{ name: 'Content package', extensions: ['json'] }] });
  if (selection.canceled || !selection.filePath) return false;
  const destination = selection.filePath;
  await performExport(() => writeChosenExport(destination, text));
  return true;
}
