import { describe, expect, it } from 'vitest';
import { cancelOwnedExportDialog, findOwnedExportDialog } from '../../scripts/native-export-dialog';
import type { XdotoolCommand } from '../../scripts/native-export-dialog';

function desktop(windows: Map<string, { pid: number; title: string }>, candidates: string[]) {
  const commands: string[][] = [];
  const canceled: string[] = [];
  let focused = '';
  const command: XdotoolCommand = args => {
    commands.push([...args]);
    if (args[0] === 'search') return candidates.join('\n');
    const id = args.at(-1)!;
    if (args[0] === 'getwindowpid') return String(windows.get(id)?.pid ?? '');
    if (args[0] === 'getwindowname') return windows.get(id)?.title ?? '';
    if (args[0] === 'getwindowfocus') return focused;
    if (args[0] === 'windowfocus') { focused = id; return ''; }
    if (args[0] === 'key') {
      expect(args).toEqual(['key', '--clearmodifiers', 'Escape']);
      canceled.push(focused); windows.delete(focused); return '';
    }
    throw new Error(`Unexpected native command: ${args[0]}`);
  };
  return { command, commands, canceled };
}

describe('native export dialog ownership', () => {
  it('never focuses or cancels a foreign dialog when discovery fails', () => {
    const windows = new Map([['200', { pid: 999, title: 'Export approved content' }]]);
    const host = desktop(windows, ['200']);
    let dialogId = '';
    try {
      dialogId = findOwnedExportDialog(host.command, 111);
      expect(dialogId).toBe('');
    } finally {
      expect(cancelOwnedExportDialog(host.command, 111, dialogId)).toBe(false);
    }
    expect(cancelOwnedExportDialog(host.command, 111, '200')).toBe(false);
    expect(host.commands.some(args => ['windowfocus', 'key'].includes(args[0]!))).toBe(false);
    expect(windows.has('200')).toBe(true);
  });

  it('selects the owned dialog even when a foreign match is returned first', () => {
    const windows = new Map([
      ['200', { pid: 999, title: 'Export approved content' }],
      ['300', { pid: 111, title: 'Export approved content' }],
    ]);
    const host = desktop(windows, ['200', '300']);
    const id = findOwnedExportDialog(host.command, 111);
    expect(id).toBe('300');
    expect(host.commands[0]).toEqual(['search', '--all', '--onlyvisible', '--pid', '111', '--name', '^Export approved content$']);
    expect(cancelOwnedExportDialog(host.command, 111, id)).toBe(true);
    expect(host.canceled).toEqual(['300']);
    expect(windows.has('200')).toBe(true);
    expect(cancelOwnedExportDialog(host.command, 111, id)).toBe(false);
  });

  it('does not cancel a verified ID whose owner or title changed', () => {
    for (const replacement of [{ pid: 999, title: 'Export approved content' }, { pid: 111, title: 'Unrelated window' }]) {
      const windows = new Map([['300', { pid: 111, title: 'Export approved content' }]]);
      const host = desktop(windows, ['300']);
      const id = findOwnedExportDialog(host.command, 111);
      windows.set(id, replacement);
      expect(cancelOwnedExportDialog(host.command, 111, id)).toBe(false);
      expect(host.commands.some(args => ['windowfocus', 'key'].includes(args[0]!))).toBe(false);
    }
  });

  it('rechecks ownership after focusing and never sends Escape to a changed owner', () => {
    const windows = new Map([['300', { pid: 111, title: 'Export approved content' }]]);
    const host = desktop(windows, ['300']);
    const command: XdotoolCommand = (args, allowed) => {
      const result = host.command(args, allowed);
      if (args[0] === 'windowfocus') windows.set('300', { pid: 999, title: 'Export approved content' });
      return result;
    };
    expect(cancelOwnedExportDialog(command, 111, findOwnedExportDialog(command, 111))).toBe(false);
    expect(host.canceled).toEqual([]);
  });

  it('does not send Escape when another window has taken keyboard focus', () => {
    const host = desktop(new Map([['300', { pid: 111, title: 'Export approved content' }]]), ['300']);
    const command: XdotoolCommand = (args, allowed) => args[0] === 'getwindowfocus' ? '200' : host.command(args, allowed);
    expect(cancelOwnedExportDialog(command, 111, '300')).toBe(false);
    expect(host.canceled).toEqual([]);
  });
});
