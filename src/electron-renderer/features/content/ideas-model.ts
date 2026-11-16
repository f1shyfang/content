import type { Idea, IdeaValue, Workspace } from '../../../shared/schemas/content';

export function importedExcerptChoices(source: Workspace['sourceRevisions'][number] | undefined, excerpt: string): { start: number; end: number; label: string }[] {
  if (!source?.imported || !excerpt.trim()) return [];
  const choices: { start: number; end: number; label: string }[] = [];
  for (let start = source.text.indexOf(excerpt); start >= 0 && choices.length <= 300; start = source.text.indexOf(excerpt, start + 1)) {
    let offset = 0;
    const passage = source.imported.passages.find(item => {
      const after = offset + item.text.length;
      const found = after > start;
      offset = after + 2;
      return found;
    });
    const locator = [passage?.page ? `Page ${passage.page}` : '', passage?.startSeconds !== null && passage?.startSeconds !== undefined ? `${passage.startSeconds}s` : '', passage?.speaker ?? ''].filter(Boolean).join(' · ');
    const context = source.text.slice(Math.max(0, start - 30), Math.min(source.text.length, start + excerpt.length + 30)).replace(/\s+/g, ' ');
    choices.push({ start, end: start + excerpt.length, label: `${choices.length + 1}. ${locator ? locator + ' · ' : ''}${context}` });
  }
  return choices;
}

export function ideaLabel(idea: Pick<Idea, 'value' | 'originalThought'>): string {
  return idea.value.title.trim() || idea.originalThought.trim().replace(/\s+/g, ' ').slice(0, 80);
}

export type IdeaDraft = { value: IdeaValue; base: number; dirty: boolean; saving: boolean };

export function acknowledgeIdeaDraft(current: IdeaDraft, submitted: IdeaValue, base: number, acknowledged: boolean): IdeaDraft {
  return {
    ...current,
    saving: false,
    dirty: !acknowledged || JSON.stringify(current.value) !== JSON.stringify(submitted),
    base: acknowledged ? base + 1 : current.base,
  };
}

export type CaptureDraft = { id: string; title: string; text: string };
export function editCapture(current: CaptureDraft, patch: Partial<Pick<CaptureDraft, 'title' | 'text'>>, recovery: CaptureDraft | null, freshId: string): CaptureDraft {
  return { ...current, ...patch, id: recovery?.id === current.id ? freshId : current.id };
}
export function availableSelections<T extends { referenceId: string }>(heads: T[], selected: string[], available: (id: string) => boolean): T[] {
  return heads.filter(item => selected.includes(item.referenceId) && available(item.referenceId));
}

export function ideaDraftConflicts(base: number, savedVersion: number, replace: boolean): boolean {
  return base !== savedVersion && !replace;
}
