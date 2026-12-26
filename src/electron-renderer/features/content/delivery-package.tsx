import { useRef, useState } from 'react';
import type { Workspace } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import { previewView, resolvePreview } from './delivery-preview';
import type { Preview } from './delivery-preview';
import { CopyButton } from './useCopyDelivery';
import { useExport } from './useExport';

type Props = { api: ContentApi; session: Session; workspace: Workspace; projectId: string };

export function DeliveryPackage({ api, session, workspace, projectId }: Props) {
  const { pending, notice, setNotice, start } = useExport(api, session.reconcileConflict);
  const [preview, setPreview] = useState<Preview | null>(null);
  const sequence = useRef(0);
  const revision = Math.max(workspace.revision, session.observedRevision);
  const view = previewView(preview, projectId, session.accountEpoch, revision);

  const load = async () => {
    if (session.accountEpoch === null) return;
    const request = { sequence: ++sequence.current, projectId, accountEpoch: session.accountEpoch };
    session.copy.clearNotice();
    setNotice('');
    setPreview({ ...request, phase: 'pending' });
    try {
      const result = await api.getDelivery({ projectId, pieceId: null });
      setPreview(current => resolvePreview(current, request, result.ok ? result.value : undefined));
      if (result.ok && result.value.revision > revision && result.value.accountEpoch === request.accountEpoch &&
          request.sequence === sequence.current) void session.refresh();
    } catch {
      setPreview(current => resolvePreview(current, request));
    }
  };
  const invalidate = () => {
    if (!preview) return;
    setPreview(current => current === preview ? { ...preview, phase: 'stale' } : current);
  };

  return <section aria-label="Project package">
    <h2>Ready to share</h2>
    <p>Only current approved versions are included. Publication is recorded separately.</p>
    <div className="button-row">
      <button className="primary" disabled={pending || session.copy.pending || session.blocked}
        onClick={() => void load()}>{preview ? 'Refresh preview' : 'Preview project package'}</button>
      <CopyButton session={session} projectId={projectId} selector={view.input} onConflict={invalidate} />
      <button disabled={pending || !view.input || session.blocked}
        onClick={() => { if (view.input) start(view.input, invalidate); }}>Export approved</button>
    </div>
    <p role="status">{notice}</p>
    {view.phase === 'pending' && <p role="status">Loading preview...</p>}
    {view.phase === 'stale' && <p role="alert">This preview is out of date. Refresh before copying or exporting.</p>}
    {view.phase === 'failed' && <p role="alert">Preview unavailable. Refresh before copying or exporting.</p>}
    {view.phase === 'ready' && <>
      <h3>Included</h3>
      {!view.selection.pieces.length && <p>None</p>}
      {view.selection.pieces.map(item => <div key={item.pieceId}>
        <strong>{item.name}</strong>
        <p>{item.body.channel === 'x' ? 'X' : 'LinkedIn'} · Revision {item.revisionId}</p>
        <pre>{item.text}</pre>
      </div>)}
      <h3>Excluded</h3>
      {view.selection.excluded.length ? view.selection.excluded.map(item =>
        <p key={item.pieceId}>{item.name}: {item.reason}</p>) : <p>None</p>}
    </>}
  </section>;
}
