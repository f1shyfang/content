import { createContext, useContext, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Workspace } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';

type Thread = NonNullable<Workspace['chat']>['threads'][number];
type Channel = NonNullable<Workspace['chat']>['folders'][number]['channel'];

export function searchHistory(workspace: Workspace, threadsFor: Navigation['threadsFor'], query: string, showArchived: boolean) {
  const term = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(term);
  const messageThreads = new Set<string>();
  if (term) {
    const requestThreads = new Map(workspace.requests.map(request => [request.id, request.threadId ?? request.target.projectId]));
    for (const message of workspace.messages) {
      const threadId = requestThreads.get(message.requestId);
      if (threadId && matches(message.text)) messageThreads.add(threadId);
    }
  }
  return workspace.projects.filter(project => !project.archived).flatMap(project => {
    const projectMatch = matches(project.name);
    const folders = workspace.chat?.folders.filter(folder => folder.projectId === project.id) ?? [];
    const matchingFolders = new Set(folders.filter(folder => matches(folder.name)).map(folder => folder.id));
    const threads = threadsFor(workspace, project.id).filter(thread =>
      (showArchived || !thread.archived) && (projectMatch || matches(thread.name) ||
        messageThreads.has(thread.id) || (thread.folderId && matchingFolders.has(thread.folderId))));
    if (!projectMatch && !threads.length && !matchingFolders.size) return [];
    const visibleFolders = new Set(threads.map(thread => thread.folderId));
    return [{ project, threads, folders: folders.filter(folder =>
      projectMatch || matchingFolders.has(folder.id) || visibleFolders.has(folder.id)) }];
  });
}

export function projectThreads(workspace: Workspace, projectId: string, keepImplicit = false): Thread[] {
  const threads = workspace.chat?.threads.filter(thread => thread.projectId === projectId) ?? [];
  if (threads.length && (!keepImplicit || threads.some(thread => thread.id === projectId))) return threads;
  const previous = workspace.requests.some(request => request.target.projectId === projectId && request.threadId === undefined);
  return [{ id: projectId, projectId, folderId: null, name: previous ? 'Previous conversation' : 'Conversation', archived: false }, ...threads];
}

export function selectedThread(threads: Thread[], projectId: string, selectedId?: string) {
  return threads.find(thread => thread.id === selectedId) ??
    threads.find(thread => thread.id === projectId && !thread.archived) ??
    threads.find(thread => !thread.archived) ?? threads[0]!;
}

const defaultContext = {
  purpose: 'chat' as Workspace['requests'][number]['purpose'],
  targetId: '',
  channelOverride: null as Channel,
  includeBrief: true,
  includeBrand: true,
  includeHistory: true,
  includeReview: true,
  includeDrafts: false,
  excludedSources: [] as string[],
};
type ContextChoices = typeof defaultContext;

type Navigation = {
  threadsFor: (workspace: Workspace, projectId: string) => Thread[];
  threadFor: (workspace: Workspace, projectId: string) => Thread;
  select: (projectId: string, threadId: string) => void;
  openFullChat: (projectId: string) => void;
  prompts: Record<string, string>;
  contextFor: (threadId: string) => ContextChoices;
  updateContext: (threadId: string, update: (previous: ContextChoices) => Partial<ContextChoices>) => void;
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
  const [contexts, setContexts] = useState<Record<string, ContextChoices>>({});
  const sending = useRef(new Set<string>());
  const [submitting, setSubmitting] = useState<ReadonlySet<string>>(() => new Set());
  const threadsFor = (workspace: Workspace, projectId: string) =>
    projectThreads(workspace, projectId, !!prompts[projectId] || !!contexts[projectId] || selected[projectId] === projectId);
  return <ChatNavigation.Provider value={{
    threadsFor,
    threadFor: (workspace, projectId) => selectedThread(threadsFor(workspace, projectId), projectId, selected[projectId]),
    select: (projectId, threadId) => setSelected(previous => ({ ...previous, [projectId]: threadId })),
    openFullChat,
    prompts,
    contextFor: threadId => contexts[threadId] ?? defaultContext,
    updateContext: (threadId, update) => setContexts(previous => {
      const context = previous[threadId] ?? defaultContext;
      return { ...previous, [threadId]: { ...context, ...update(context) } };
    }),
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
    {navigation.threadsFor(workspace, projectId).filter(item => !item.archived || item.id === thread.id).map(item => {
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

export function ThreadForm({ workspace, projectId, api, session, thread, onCreated }: Controls & { thread?: Thread; onCreated?: () => void }) {
  const navigation = useChatNavigation();
  const [pending, setPending] = useState(false);
  const [editedName, setName] = useState<string>();
  const [editedFolder, setFolderId] = useState<string>();
  const name = editedName ?? thread?.name ?? '';
  const folderId = editedFolder ?? thread?.folderId ?? '';
  const folders = workspace.chat?.folders.filter(folder => folder.projectId === projectId) ?? [];
  return <form className="chat-management" onSubmit={event => {
    event.preventDefault();
    const submitted = name.trim();
    const nameChanged = !thread || editedName !== undefined && submitted !== thread.name;
    const folderChanged = !thread || editedFolder !== undefined && (folderId || null) !== thread.folderId;
    if (pending || !submitted || !nameChanged && !folderChanged) return;
    setPending(true);
    void session.mutate(expectedRevision => thread
      ? api.updateChatThread({
        expectedRevision, threadId: thread.id,
        ...(nameChanged ? { name: submitted } : {}),
        ...(folderChanged ? { folderId: folderId || null } : {}),
      })
      : api.createChatThread({ expectedRevision, projectId, name: submitted, folderId: folderId || null }))
      .then(result => {
        if (!result?.id) return;
        if (!thread) {
          navigation.select(projectId, result.id);
          onCreated?.();
        }
        setName(undefined);
        setFolderId(undefined);
      }).finally(() => setPending(false));
  }}>
    <label>Thread name<input required maxLength={120} value={name} onChange={event => setName(event.target.value)} /></label>
    <label>Thread folder<select value={folderId} onChange={event => setFolderId(event.target.value)}>
      <option value="">Project</option>{folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
    </select></label>
    <button type="submit" disabled={pending}>{thread ? 'Save thread' : 'Create thread'}</button>
  </form>;
}
