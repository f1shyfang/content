import { describe, expect, it } from 'vitest';
import type { IdeaValue } from '../../../src/shared/schemas/content';
import { acknowledgeIdeaDraft, ideaLabel } from '../../../src/electron-renderer/features/content/ideas-model';

const value: IdeaValue = { title:'First', notes:'', development:{ audience:'', angle:'', benefit:'', takeaway:'', preferredFormat:'' }, triage:'captured', starred:false, tags:[] };

describe('idea draft acknowledgements', () => {
  it('labels an untitled idea from its thought and respects later renaming', () => {
    expect(ideaLabel({ value: { ...value, title: '  ' }, originalThought: '  A question\n to explore.  ' })).toBe('A question to explore.');
    expect(ideaLabel({ value, originalThought: 'Original thought' })).toBe('First');
  });
  it('retains edits made while a save was in flight and advances their base', () => {
    const draft = { value:{ ...value, title:'Later' }, base:2, dirty:true, saving:true };
    expect(acknowledgeIdeaDraft(draft, value, 2, true)).toEqual({ ...draft, base:3, saving:false });
  });
  it('keeps an unacknowledged draft and its original base', () => {
    const draft = { value, base:2, dirty:true, saving:true };
    expect(acknowledgeIdeaDraft(draft, value, 2, false)).toEqual({ ...draft, saving:false });
  });
  it('clears dirty only when the saved value still matches', () => {
    const draft = { value, base:2, dirty:true, saving:true };
    expect(acknowledgeIdeaDraft(draft, value, 2, true)).toEqual({ ...draft, base:3, dirty:false, saving:false });
  });
});

import { availableSelections, editCapture, ideaDraftConflicts } from '../../../src/electron-renderer/features/content/ideas-model';
describe('capture receipts and source selections', () => {
  it('gives changed text a fresh receipt after an unacknowledged capture', () => {
    const captured = { id:'receipt', title:'', text:'Original' };
    expect(editCapture(captured, { text:'Changed' }, captured, 'fresh')).toEqual({ ...captured, id:'fresh', text:'Changed' });
    expect(editCapture(captured, { text:'Changed' }, null, 'fresh').id).toBe('receipt');
  });
  it('only submits selected source references that remain available', () => {
    const heads = [{ referenceId:'one', observedHeadRevisionId:'a' }, { referenceId:'two', observedHeadRevisionId:'b' }];
    expect(availableSelections(heads, ['one', 'two'], id => id === 'one')).toEqual([heads[0]]);
  });
});

it('requires an explicit replacement decision when a saved idea changed', () => {
  expect(ideaDraftConflicts(2, 3, false)).toBe(true);
  expect(ideaDraftConflicts(2, 3, true)).toBe(false);
  expect(ideaDraftConflicts(3, 3, false)).toBe(false);
});
