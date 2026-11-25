import { createContext, useContext, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Workspace } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';

type Thread = NonNullable<Workspace['chat']>['threads'][number];
type Channel = NonNullable<Workspace['chat']>['folders'][number]['channel'];

export function projectThreads(workspace: Workspace, projectId: string): Thread[] {
  const threads = workspace.chat?.threads.filter(thread => thread.projectId === projectId) ?? [];
  if (threads.length) return threads;
  const previous = workspace.requests.some(request => request.target.projectId === projectId);
  return [{ id: projectId, projectId, folderId: null, name: previous ? 'Previous conversation' : 'Conversation', archived: false }];
}

type Navigation = {
  threadFor: (workspace: Workspace, projectId: string) => Thread;
  select: (projectId: string, threadId: string) => void;
  openFullChat: (projectId: string) => void;
  prompts: Record<string, string>;
  editPrompt: (threadId: string, prompt: string) => void;
  submitting: ReadonlySet<string>;
  beginSend: (threadId: string) => boolean;
  finishSend: (threadId: string) => void;
  clearSentPrompt: (threadId: string, submitted: string) => void;
};

const ChatNavigation = createContext<Navigation | null>(null);

export function useChatNavigation() {
  const navigation = useContext(ChatNavigation);
  if (!navigation) throw new Error('Chat navigation is unavailable');
  return navigation;
}

export function ChatNavigationProvider({ children, openFullChat }: { children: ReactNode; openFullChat: (projectId: string) => void }) {
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [prompts, setPrompts] = useState<Record<string, string>>({});
  const sending = useRef(new Set<string>());
  const [submitting, setSubmitting] = useState<ReadonlySet<string>>(() => new Set());
  return <ChatNavigation.Provider value={{
    threadFor: (workspace, projectId) => {
      const threads = projectThreads(workspace, projectId);
      return threads.find(thread => thread.id === selected[projectId]) ??
        threads.find(thread => thread.name === 'Previous conversation' && !thread.archived) ??
        threads.find(thread => !thread.archived) ?? threads[0]!;
    },
    select: (projectId, threadId) => setSelected(previous => ({ ...previous, [projectId]: threadId })),
    openFullChat,
    prompts,
    editPrompt: (threadId, prompt) => setPrompts(previous => ({ ...previous, [threadId]: prompt })),
    submitting,
    beginSend: threadId => {
      if (sending.current.has(threadId)) return false;
      sending.current.add(threadId);
      setSubmitting(new Set(sending.current));
      return true;
    },
    finishSend: threadId => {
      sending.current.delete(threadId);
      setSubmitting(new Set(sending.current));
    },
    clearSentPrompt: (threadId, submitted) => setPrompts(previous =>
      previous[threadId] === submitted ? { ...previous, [threadId]: '' } : previous),
  }}>{children}</ChatNavigation.Provider>;
}

export function ThreadPicker({ workspace, projectId }: { workspace: Workspace; projectId: string }) {
  const navigation = useChatNavigation();
  const thread = navigation.threadFor(workspace, projectId);
  const folders = workspace.chat?.folders ?? [];
  return <label>Thread<select value={thread.id} onChange={event => navigation.select(projectId, event.target.value)}>
    {projectThreads(workspace, projectId).filter(item => !item.archived || item.id === thread.id).map(item => {
      const folder = folders.find(value => value.id === item.folderId);
      return <option value={item.id} key={item.id}>
        {folder && `${folder.name} / `}{item.name}{item.archived ? ' (archived)' : ''}
      </option>;
    })}
  </select></label>;
}

type Controls = { workspace: Workspace; projectId: string; api: ContentApi; session: Session };

export function FolderForm({ projectId, api, session }: Omit<Controls, 'workspace'>) {
  const [name, setName] = useState('');
  const [channel, setChannel] = useState<Channel>(null);
  return <form className="chat-management" onSubmit={event => {
    event.preventDefault();
    const submitted = name.trim();
    if (submitted) void session.mutate(expectedRevision => api.createChatFolder({ expectedRevision, projectId, name: submitted, channel }))
      .then(result => { if (result) setName(''); });
  }}>
    <label>Folder name<input required maxLength={120} value={name} onChange={event => setName(event.target.value)} /></label>
    <label>Default writing channel<select value={channel ?? ''} onChange={event => setChannel(event.target.value === 'x' ? 'x' : event.target.value === 'linkedin' ? 'linkedin' : null)}>
      <option value="">No default</option><option value="linkedin">LinkedIn</option><option value="x">X</option>
    </select></label>
    <button type="submit">Create folder</button>
  </form>;
}

export function ThreadForm({ workspace, projectId, api, session, thread }: Controls & { thread?: Thread }) {
  const navigation = useChatNavigation();
  const [name, setName] = useState(thread?.name ?? '');
  const [folderId, setFolderId] = useState(thread?.folderId ?? '');
  const folders = workspace.chat?.folders.filter(folder => folder.projectId === projectId) ?? [];
  return <form className="chat-management" onSubmit={event => {
    event.preventDefault();
    const submitted = name.trim();
    if (!submitted) return;
    void session.mutate(expectedRevision => thread
      ? api.updateChatThread({ expectedRevision, threadId: thread.id, name: submitted, folderId: folderId || null })
      : api.createChatThread({ expectedRevision, projectId, name: submitted, folderId: folderId || null }))
      .then(result => { if (result?.id) { navigation.select(projectId, result.id); if (!thread) setName(''); } });
  }}>
    <label>Thread name<input required maxLength={120} value={name} onChange={event => setName(event.target.value)} /></label>
    <label>Thread folder<select value={folderId} onChange={event => setFolderId(event.target.value)}>
      <option value="">Project</option>{folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
    </select></label>
    <button type="submit">{thread ? 'Save thread' : 'Create thread'}</button>
  </form>;
}
