import { clipboard, dialog } from 'electron';
import { writeChosenExport } from '../persistence/export';
export async function deliverApprovedText(method: 'copy' | 'export', text: string): Promise<boolean> {
  if (method === 'copy') {
    clipboard.writeText(text);
    return true;
  }
  const selection = await dialog.showSaveDialog({ title: 'Export approved content', defaultPath: 'content-approved.json', filters: [{ name: 'Content package', extensions: ['json'] }] });
  if (selection.canceled || !selection.filePath) return false;
  await writeChosenExport(selection.filePath, text);
  return true;
}
