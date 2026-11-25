import type { Workspace } from "../../../shared/schemas/content";

export function activeChatProject(workspace: Workspace, projectId: string) {
  const project = workspace.projects.find(item => item.id === projectId && !item.archived);
  if (!project) throw new Error("NOT_FOUND");
  return project;
}

export function chatFolderForProject(workspace: Workspace, projectId: string, folderId: string | null) {
  if (folderId === null) return null;
  const folder = workspace.chat?.folders.find(item => item.id === folderId && item.projectId === projectId);
  if (!folder) throw new Error("NOT_FOUND");
  return folder;
}

export function ensureChat(workspace: Workspace) {
  if (workspace.chat) return workspace.chat;
  const chat: NonNullable<Workspace["chat"]> = workspace.chat = { folders: [], threads: [] };
  for (const projectId of new Set(workspace.requests.map(request => request.target.projectId))) {
    chat.threads.push({ id: projectId, projectId, folderId: null, name: "Previous conversation", archived: false });
  }
  for (const request of workspace.requests) request.threadId = request.target.projectId;
  return chat;
}

export function assistanceThread(workspace: Workspace, projectId: string, threadId?: string) {
  if (threadId === undefined && !workspace.chat) return undefined;
  activeChatProject(workspace, projectId);
  const chat = ensureChat(workspace);
  const id = threadId ?? projectId;
  let thread = chat.threads.find(item => item.id === id && item.projectId === projectId);
  if (!thread && id === projectId) {
    thread = { id, projectId, folderId: null, name: "Conversation", archived: false };
    chat.threads.push(thread);
  }
  if (!thread) throw new Error("NOT_FOUND");
  if (thread.archived) throw new Error("CONFLICT");
  return thread.id;
}

export function draftContext(workspace: Workspace, projectId: string, revisionIds: string[]) {
  const pieces = new Map(workspace.pieces.filter(piece => piece.projectId === projectId).map(piece => [piece.id, piece]));
  const revisions = new Map(workspace.pieceRevisions.map(revision => [revision.id, revision]));
  return revisionIds.map(id => {
    const revision = revisions.get(id);
    const piece = revision && pieces.get(revision.pieceId);
    if (!piece || !revision) throw new Error("INVALID_INPUT");
    return { name: piece.name, body: revision.body };
  });
}

export function captureDrafts(workspace: Workspace, projectId: string) {
  const ids = workspace.pieces.filter(piece => piece.projectId === projectId).map(piece => piece.revisionId);
  if (ids.length > 100 || Buffer.byteLength(JSON.stringify(draftContext(workspace, projectId, ids))) > 48 * 1024)
    throw new Error("LIMIT_EXCEEDED");
  return ids;
}

export function validChat(workspace: Workspace): boolean {
  const chat = workspace.chat;
  if (!chat) return workspace.requests.every(request => request.threadId === undefined);
  const projects = new Set(workspace.projects.map(project => project.id));
  const folders = new Map(chat.folders.map(folder => [folder.id, folder]));
  const threads = new Map(chat.threads.map(thread => [thread.id, thread]));
  return folders.size === chat.folders.length &&
    threads.size === chat.threads.length &&
    chat.folders.every(folder => projects.has(folder.projectId)) &&
    chat.threads.every(thread => projects.has(thread.projectId) &&
      (thread.folderId === null || folders.get(thread.folderId)?.projectId === thread.projectId)) &&
    workspace.requests.every(request => request.threadId !== undefined &&
      threads.get(request.threadId)?.projectId === request.target.projectId);

}
