import { useEffect, useRef, useState } from 'react';
import type { CopyInput, ExportStatus } from '../../../shared/schemas/content';
import type { ContentApi } from './session';

export function useExport(api: Pick<ContentApi, 'exportDelivery' | 'getExportStatus'>, reconcileConflict: () => void) {
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [confirming, setConfirming] = useState(false);
  const active = useRef(true);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; if (timer.current !== null) clearTimeout(timer.current); };
  }, []);

  const start = (selector: CopyInput, onConflict?: () => void) => {
    if (busy.current) return;
    busy.current = true;
    setNotice('');
    setConfirming(false);
    setPending(true);
    const exportId = crypto.randomUUID();
    const finish = (message: string) => {
      if (!active.current) return;
      busy.current = false;
      setPending(false);
      setNotice(message);
    };
    const conflict = (fileSaved: boolean) => {
      onConflict?.();
      reconcileConflict();
      finish(fileSaved ? 'The file was saved, but export history could not be confirmed.' :
        'Export failed. The workspace changed. Review the latest approval before exporting again.');
    };
    const retryStatus = () => {
      if (!active.current) return;
      setConfirming(true);
      timer.current = setTimeout(() => { void readStatus(); }, 1000);
    };
    const handleStatus = (value: ExportStatus) => {
      if (!active.current) return;
      if (value.status === 'pending') {
        setConfirming(false);
        timer.current = setTimeout(() => { void readStatus(); }, 500);
      } else if (value.status === 'completed') {
        const receipt = value.receipt;
        finish(receipt.cancelled ? 'Export cancelled.' : receipt.count === 0 ? 'Nothing eligible to export. No file was saved.' : `Exported ${receipt.count} piece${receipt.count === 1 ? '' : 's'}.`);
      } else if (value.code === 'CONFLICT') {
        conflict(value.fileSaved);
      } else {
        finish(value.fileSaved ? 'The file was saved, but export history could not be confirmed.' : 'Export failed. The file may or may not have been saved; check the destination before trying again.');
      }
    };
    const readStatus = async () => {
      try {
        const result = await api.getExportStatus({ exportId });
        if (!active.current) return;
        if (result.ok) handleStatus(result.value);
        else if (['TIMEOUT', 'UNAVAILABLE', 'INTERNAL', 'STORE_UNAVAILABLE', 'BUSY'].includes(result.error.code)) retryStatus();
        else finish('Export status is unavailable. The outcome is unknown; check the destination before trying again.');
      } catch {
        retryStatus();
      }
    };
    void (async () => {
      try {
        const result = await api.exportDelivery({ ...selector, exportId });
        if (!active.current) return;
        if (result.ok) handleStatus(result.value);
        else if (['TIMEOUT', 'UNAVAILABLE', 'INTERNAL', 'STORE_UNAVAILABLE'].includes(result.error.code)) { setConfirming(true); await readStatus(); }
        else if (result.error.code === 'CONFLICT') conflict(false);
        else finish(result.error.message);
      } catch {
        if (!active.current) return;
        setConfirming(true);
        await readStatus();
      }
    })();
  };
  return { pending, notice: pending ? confirming ? 'Confirming export status...' : 'Waiting for export...' : notice, setNotice, start };
}
