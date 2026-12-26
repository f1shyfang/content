import { useEffect, useRef, useState } from 'react';
import type { Desktop } from '../../../shared/types/desktop.generated';
import { useSession } from './session';
import type { Session } from './session';
import { Studio } from './studio';
import { Library } from './library';
import { Ideas } from './ideas';
import { Settings } from './settings';
import { Ready } from './ready';
import { Account } from './account';
import { Calendar } from './calendar';
import { ChatPage } from './chat-page';
import { ChatNavigationProvider } from './chat-navigation';
import { WorkspaceNavigation } from './navigation';
import { Projects } from './projects';
import { projectNextAction } from './overview';
import type { Suggestion } from './overview';
import { available, resolveProject } from './project-navigation';
import type { Intent, Destination } from './project-navigation';
import { createResume } from './resume';
import type { Cursor } from './resume';
import './style.css';

export default function Feature({ api }: { api: Desktop['content'] }) {
  const session = useSession(api);
  return <ContentWorkspace key={session.accountEpoch ?? 'loading'} api={api} session={session} />;
}
function ContentWorkspace({ api, session }: { api: Desktop['content']; session: Session }) {
  const [page, setPage] = useState('Projects'); const [visited, setVisited] = useState<string[]>([]);
  const [focusCapture, setFocusCapture] = useState(0);
  const [ideaId, setIdeaId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [chatProjectId, setChatProjectId] = useState<string | null>(null);
  // ContentWorkspace is keyed by account epoch. Activation numbers and origins never cross it.
  const activation = useRef(0);
  const [intent, setIntent] = useState<Intent | null>(null);
  const [returnFocus, setReturnFocus] = useState<{pieceId:string; token:number} | null>(null);
  const [navigationNotice, setNavigationNotice] = useState('');
  const [proposedDate, setProposedDate] = useState<string | null>(null);
  const [dirtyPieces, setDirtyPieces] = useState<Record<string, string[]>>({});
  const [dirtyBriefs, setDirtyBriefs] = useState<Record<string, boolean>>({});
  const workspace = session.workspace;
  const workspaceRef = useRef(workspace); workspaceRef.current = workspace;
  const resume = useRef<ReturnType<typeof createResume> | null>(null);
  const userNavigated = useRef(false);
  const [resumeNotice, setResumeNotice] = useState('');
  const [sections, setSections] = useState<Record<string, Cursor['section']>>({});
  useEffect(() => {
    if (!workspace || session.accountEpoch === null) return;
    const controller = createResume(api, session.accountEpoch, cursor => {
      if (!workspaceRef.current?.projects.some(project => project.id === cursor.projectId && !project.archived)) return;
      setSections(previous => ({ ...previous, [cursor.projectId]: cursor.section }));
      setVisited(previous => previous.includes(cursor.projectId) ? previous : [...previous, cursor.projectId]);
      setProjectId(cursor.projectId); setPage('Projects');
    }, setResumeNotice);
    resume.current = controller; if (!userNavigated.current) void controller.restore();
    return () => { controller.dispose(); if (resume.current === controller) resume.current = null; };
  }, [api, session.accountEpoch, !!workspace]);
  const section = projectId ? sections[projectId] : undefined;
  const { clearNotice } = session.copy;
  useEffect(() => { clearNotice(); }, [clearNotice, page, projectId, section]);

  const changePage = (item: string) => {
    window.scrollTo(0, 0);
    userNavigated.current = true;
    setIntent(null); setReturnFocus(null); setNavigationNotice('');
    setPage(item); resume.current?.navigate(null);
  };
  const backToReady = (pieceId:string, notice = '') => {
    changePage('Ready to share');
    setProjectId(null);
    setReturnFocus({ pieceId, token:++activation.current });
    setNavigationNotice(notice);
  };
  const openProject = (id:string, destination?:Destination) => {
    const current = workspaceRef.current;
    const project = current?.projects.find(item => item.id === id);
    const next = resolveProject(id, !!project?.archived, sections[id], proposedDate, destination, ++activation.current);
    if (next.intent && (!current || !available(current, next.intent))) {
      const message = 'This destination is no longer available. Check the updated list.';
      if (next.intent.origin === 'ready') backToReady(next.intent.target.pieceId, message);
      else setNavigationNotice(message);
      return;
    }
    window.scrollTo(0, 0);
    userNavigated.current = true;
    setVisited(previous => previous.includes(id) ? previous : [...previous, id]);
    setProjectId(id); setPage('Projects'); setIntent(next.intent);
    setReturnFocus(null); setNavigationNotice('');
    setSections(previous => ({ ...previous, [id]:next.section }));
    resume.current?.navigate(next.cursor);
  };
  const follow = (id:string, observed:Suggestion) => {
    const current = workspaceRef.current;
    const project = current?.projects.find(item => item.id === id);
    const latest = current && project && projectNextAction(current, project);
    if (!latest || JSON.stringify(latest) !== JSON.stringify(observed)) {
      setNavigationNotice(latest ? `The next step changed. Review the new suggestion for ${project?.name}: ${latest.action}.` : 'This project is no longer available.');
      return;
    }
    openProject(id, { origin:'suggestion', target:latest.target });
  };
  const changeSection = (id:string, section:Cursor['section']) => {
    userNavigated.current = true;
    setIntent(null); setNavigationNotice('');
    setSections(previous => ({ ...previous, [id]:section }));
    resume.current?.navigate(workspace?.projects.some(item => item.id === id && !item.archived) ? { projectId:id, section } : null);
  };
  useEffect(() => {
    if (workspace && intent?.origin === 'ready' && !available(workspace, intent)) {
      backToReady(intent.target.pieceId, 'This piece is no longer available. Check the updated list.');
    }
  }, [workspace, intent]);
  const openFullChat = (id: string) => { setChatProjectId(id); changePage('Chat'); };
  return <ChatNavigationProvider openFullChat={openFullChat}><div className="content-app">
    <WorkspaceNavigation page={page} onNavigate={changePage} />
    <main className="content-main">
      <header className="content-top">
        <span>{session.account?.mode === 'device' ? 'Device workspace' : 'Editorial workspace'}</span>
        <div role="status"><span>{session.status}</span>{resumeNotice && <span>{resumeNotice}</span>}
          {navigationNotice && <span>{navigationNotice}</span>}
        </div>
        {session.blocked && workspace && <button onClick={() => void session.refresh()}>Retry workspace read</button>}
      </header>
      {!workspace ? <div className="content-page narrow"><h1>{session.account?.mode === 'signedOut' ? 'Access your workspace' : 'Opening your workspace'}</h1><Account api={api} session={session} /><button onClick={() => void session.refresh()}>Try workspace again</button></div> : <>
        {page === 'Chat' && <ChatPage workspace={workspace} api={api} session={session} projectId={chatProjectId} onSelect={setChatProjectId} onOpenProject={openProject} dirtyPieces={dirtyPieces} dirtyBriefs={dirtyBriefs} />}
        <div hidden={page !== 'Ideas'}>
          <Ideas workspace={workspace} api={api} session={session} openProject={openProject} selectedId={ideaId} selectIdea={setIdeaId} focusCapture={focusCapture} />
        </div>
        <div hidden={page !== 'Editorial calendar'}>
          <Calendar workspace={workspace} api={api} session={session} proposedDate={proposedDate}
            onPlanSaved={date => { if (date) setProposedDate(current => current === date ? null : current); }}
            dirtyPieces={Object.values(dirtyPieces).flat()}
            onOpen={(id, pieceId, section) => openProject(id, { origin:'calendar', target:{ section, pieceId, focus:'calendar' } })}
            onCreate={date => { setProposedDate(date); setProjectId(null); changePage('Projects'); }} />
        </div>
        <div hidden={page !== 'Sources'}><Library workspace={workspace} api={api} session={session} projectId={projectId} /></div>
        <div hidden={page !== 'Brand & account'}><Settings workspace={workspace} api={api} session={session} /></div>
        <div hidden={page !== 'Ready to share'}>
          <Ready workspace={workspace} api={api} session={session} returnFocus={returnFocus}
            onOpen={(id, pieceId, revisionId) => openProject(id, { origin:'ready', target:{ section:'Delivery', focus:'publication', pieceId, revisionId } })} />
        </div>
        <div hidden={page !== 'Projects'}>
          {workspace.projects.filter(item => visited.includes(item.id)).map(project => <div key={project.id} hidden={projectId !== project.id}>
            {(workspace.ideas ?? []).filter(idea => idea.projectId === project.id).map(idea =>
              <div className="content-page idea-link" key={idea.id}>
                <button onClick={() => { setIdeaId(idea.id); changePage('Ideas'); }}>Open original idea</button>
              </div>)}
            <Studio workspace={workspace} project={project} api={api} session={session} section={sections[project.id] ?? 'Brief'}
              intent={page === 'Projects' && projectId === project.id ? intent : null}
              proposedDate={proposedDate}
              onDirtyPieces={(ids, briefDirty) => {
                setDirtyPieces(previous => ({ ...previous, [project.id]: ids }));
                setDirtyBriefs(previous => ({ ...previous, [project.id]: briefDirty }));
              }}
              onPlanCreated={() => changePage('Editorial calendar')} onCancelProposed={() => setProposedDate(null)}
              onSection={section => changeSection(project.id, section)}
              onPieceChange={() => setIntent(null)}
              onBack={() => {
                if (intent?.origin === 'ready') backToReady(intent.target.pieceId);
                else { setProjectId(null); changePage('Projects'); }
              }} />
          </div>)}
          <div hidden={projectId !== null}>
            <Projects workspace={workspace} api={api} session={session} openProject={openProject} follow={follow}
              proposedDate={proposedDate} cancelDate={() => setProposedDate(null)}
              captureIdea={() => { setIdeaId(null); changePage('Ideas'); setFocusCapture(value => value + 1); }} />
          </div>
        </div>
      </>}
    </main>
  </div></ChatNavigationProvider>;
}
