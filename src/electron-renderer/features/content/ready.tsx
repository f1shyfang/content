import type { Workspace } from '../../../shared/schemas/content';
import type { ContentApi } from './session';
import { readyPieces } from './model';
import { useExport } from './useExport';
export function Ready({ workspace, api, onOpen }: { workspace: Workspace; api: ContentApi; onOpen: (projectId: string) => void }) {
 const { pending, notice, setNotice, start } = useExport(api); const ready = readyPieces(workspace);
 const copy = (pieceId: string) => { void api.copyDelivery({ projectId:null, pieceId }).then(result => setNotice(result.ok ? `Copied ${result.value.count} piece${result.value.count === 1 ? '' : 's'}.` : result.error.message)).catch(() => setNotice('Delivery is unavailable.')); };
 return <div className="content-page"><p className="content-kicker">Approved work</p><h1>Ready to share</h1><p>Current approved revisions that have not been recorded as published.</p><p role="status">{notice}</p>{ready.map(piece => { const owner = workspace.projects.find(item => item.id === piece.projectId); const revision = workspace.pieceRevisions.find(item => item.id === piece.revisionId); return <div className="ready-row" key={piece.id}><div><strong>{piece.name}</strong><small>{owner?.name} · {revision?.body.channel} · revision {piece.revisionId}</small></div><div className="button-row"><button onClick={() => onOpen(piece.projectId)}>Open project</button><button className="primary" onClick={() => copy(piece.id)}>Copy</button><button disabled={pending} onClick={() => start({ projectId: null, pieceId: piece.id })}>Export</button></div></div>; })}{ready.length === 0 && <div className="content-empty"><h2>Nothing ready yet</h2><p>Review and approve a piece to see it here.</p></div>}</div>;
}
