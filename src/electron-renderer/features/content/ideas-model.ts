import type { Idea, IdeaValue } from '../../../shared/schemas/content';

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
