import { describe, expect, it } from 'vitest';
import type { Workspace } from '../../../src/shared/schemas/content';
import { projectThreads, searchHistory, selectedThread } from '../../../src/electron-renderer/features/content/chat-navigation';
import { nearBottom } from '../../../src/electron-renderer/features/content/chat-transcript';
import { sendKey } from '../../../src/electron-renderer/features/content/chat';

function workspace(): Workspace {
  const createdAt = '2026-01-01T00:00:00.000Z';
  const project = {
    id: 'project', name: 'Newsletter', archived: false, sourceIds: [],
    briefRevisionId: 'brief', createdAt, updatedAt: createdAt,
  };
  return {
    schemaVersion: 1, revision: 1,
    brand: { name: '', description: '', audience: '', tone: '', examples: '', avoid: '' },
    projects: [project, { ...project, id: 'old', name: 'Archive', archived: true }],
    sources: [], sourceRevisions: [], briefs: [], pieces: [], pieceRevisions: [], reviews: [],
    approvals: [], publications: [], learnings: [], proposals: [], deliveries: [],
    requests: [{
      id: 'request', retryOf: null, target: { projectId: project.id, pieceId: null, revisionId: null },
      context: { briefRevisionId: 'brief', sourceRevisionIds: [] }, sourceRevisionIds: [],
      includeBrief: true, includeBrand: true, purpose: 'chat', prompt: 'Help',
      channel: 'linkedin', selection: null, status: 'completed', error: '', createdAt,
    }],
    messages: [{
      id: 'answer', projectId: project.id, role: 'assistant', requestId: 'request',
      text: 'A memorable opening', createdAt,
    }],
  };
}

describe('chat history', () => {
  it('keeps the original thread after rename and honors explicit selection after archive', () => {
    const original = { id: 'project', projectId: 'project', folderId: null, name: 'Renamed', archived: false };
    const other = { ...original, id: 'other', name: 'Previous conversation' };
    const threads = [other, original];
    expect(selectedThread(threads, 'project')).toBe(original);
    original.archived = true;
    expect(selectedThread(threads, 'project')).toBe(other);
    expect(selectedThread(threads, 'project', original.id)).toBe(original);
  });

  it('finds legacy messages before migration', () => {
    const results = searchHistory(workspace(), projectThreads, '  Memorable ', false);
    expect(results[0]?.threads).toMatchObject([{ id: 'project', name: 'Previous conversation' }]);
  });

  it('filters projects, folders, threads and message matches without changing the available threads', () => {
    const data = workspace();
    data.requests[0]!.threadId = 'closed';
    data.chat = {
      folders: [{ id: 'folder', name: 'Launch', channel: null, projectId: 'project' }],
      threads: [
        { id: 'active', projectId: 'project', folderId: 'folder', name: 'Ideas', archived: false },
        { id: 'closed', projectId: 'project', folderId: null, name: 'Published', archived: true },
      ],
    };
    const search = (query: string, archived = false) => searchHistory(data, projectThreads, query, archived);
    for (const query of ['newsletter', 'LAUNCH', 'idea', '']) {
      expect(search(query)).toMatchObject([{ threads: [{ id: 'active' }] }]);
    }
    expect(search('archive', true)).toEqual([]);
    expect(search('opening')).toEqual([]);
    expect(search('opening', true)).toMatchObject([{ threads: [{ id: 'closed' }] }]);
    expect(search('missing')).toEqual([]);
    expect(projectThreads(data, 'project', true).map(thread => thread.id)).toEqual(['project', 'active', 'closed']);
  });
});

describe('conversation controls', () => {
  it('sends on Enter once and leaves Shift+Enter and IME composition alone', () => {
    const enter = { key: 'Enter', shiftKey: false, repeat: false, isComposing: false, keyCode: 13 };
    expect(sendKey(enter)).toBe(true);
    for (const change of [{ shiftKey: true }, { key: 'Tab' }, { repeat: true }, { isComposing: true }, { keyCode: 229 }]) {
      expect(sendKey({ ...enter, ...change })).toBe(false);
    }
  });

  it('distinguishes a reader in history from one following the latest message', () => {
    const view = { scrollHeight: 1200, clientHeight: 400 };
    expect(nearBottom({ ...view, scrollTop: 760 })).toBe(true);
    expect(nearBottom({ ...view, scrollTop: 300 })).toBe(false);
  });
});
