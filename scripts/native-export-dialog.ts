export type XdotoolCommand = (args: string[], allowFailure?: boolean) => string;
const title = 'Export approved content';

export function isOwnedExportDialog(command: XdotoolCommand, pid: number, id: string): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 0 || !/^[1-9]\d*$/.test(id)) return false;
  return command(['getwindowpid', id], true).trim() === String(pid)
    && command(['getwindowname', id], true).trim() === title;
}

export function findOwnedExportDialog(command: XdotoolCommand, pid: number): string {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('An owned Electron PID is required');
  const candidates = command(['search', '--all', '--onlyvisible', '--pid', String(pid), '--name', `^${title}$`], true).split('\n');
  return candidates.find(id => isOwnedExportDialog(command, pid, id.trim()))?.trim() ?? '';
}

export function focusOwnedExportDialog(command: XdotoolCommand, pid: number, id: string): boolean {
  if (!isOwnedExportDialog(command, pid, id)) return false;
  command(['windowfocus', '--sync', id]);
  return isOwnedExportDialog(command, pid, id)
    && command(['getwindowfocus', '-f'], true).trim() === id;
}

export function cancelOwnedExportDialog(command: XdotoolCommand, pid: number, id: string): boolean {
  if (!focusOwnedExportDialog(command, pid, id)) return false;
  // XTEST releases Escape even when its press destroys the GTK dialog.
  command(['key', '--clearmodifiers', 'Escape']);
  return true;
}
