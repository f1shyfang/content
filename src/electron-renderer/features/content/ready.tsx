import { useLayoutEffect, useRef } from 'react';
import type { Workspace } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import { readyPieces } from './model';
import { CopyButton } from './useCopyDelivery';
import { useExport } from './useExport';

type Props = {
  workspace: Workspace;
  api: ContentApi;
  session: Session;
  onOpen: (projectId: string, pieceId: string, revisionId: string) => void;
  returnFocus: { pieceId: string; token: number } | null;
};

export function Ready({ workspace, api, session, onOpen, returnFocus }: Props) {
  const { pending, notice, start } = useExport(api, session.reconcileConflict);
  const ready = readyPieces(workspace);
  const heading = useRef<HTMLHeadingElement>(null);
  const links = useRef(new Map<string, HTMLButtonElement>());
  const focused = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!returnFocus || focused.current === returnFocus.token) return;
    focused.current = returnFocus.token;
    (links.current.get(returnFocus.pieceId) ?? heading.current)?.focus();
  }, [returnFocus]);
  return <div className="content-page">
    <p className="content-kicker">Approved work</p>
    <h1 tabIndex={-1} ref={heading}>Ready to share</h1>
    <p>Current approved revisions that have not been recorded as published.</p>
    <p role="status">{notice}</p>
    {ready.map(piece => {
      const owner = workspace.projects.find(item => item.id === piece.projectId);
      const revision = workspace.pieceRevisions.find(item => item.id === piece.revisionId);
      return <div className="ready-row" key={piece.id}>
        <div><strong>{piece.name}</strong><small>{owner?.name} · {revision?.body.channel} · revision {piece.revisionId}</small></div>
        <div className="button-row">
          <button ref={node => { if (node) links.current.set(piece.id, node); else links.current.delete(piece.id); }}
            onClick={() => onOpen(piece.projectId, piece.id, piece.revisionId)}>Open in Delivery</button>
          <CopyButton session={session} pieceId={piece.id} revisionId={piece.revisionId} />
          <button disabled={pending || session.blocked} onClick={() => start({ projectId: null, pieceId: piece.id })}>Export</button>
        </div>
      </div>;
    })}
    {!ready.length && <div className="content-empty"><h2>Nothing ready yet</h2><p>Review and approve a piece to see it here.</p></div>}
  </div>;
}
