import { describe, expect, it } from 'vitest';
import { previewView, resolvePreview } from '../../../src/electron-renderer/features/content/delivery-preview';

const request = { sequence: 2, projectId: 'one', accountEpoch: 5 };
const pending = { ...request, phase: 'pending' as const };
const selection = { pieces: [], excluded: [], revision: 17, accountEpoch: 5 };
const preview = resolvePreview(pending, request, selection);

describe('project package preview', () => {
  it('allows an unguarded action only before the first preview request', () => {
    expect(previewView(null, 'one', 5, 17)).toEqual({ phase: 'direct', input: { projectId: 'one', pieceId: null } });
    expect(previewView(pending, 'one', 5, 17).input).toBeNull();
    expect(previewView(resolvePreview(pending, request), 'one', 5, 17)).toEqual({ phase: 'failed', input: null });
    expect(previewView({ ...request, phase: 'stale' }, 'one', 5, 17).input).toBeNull();
  });

  it('uses the exact observed epoch and revision for both native actions', () => {
    expect(previewView(preview, 'one', 5, 17).input).toEqual({
      projectId: 'one', pieceId: null, expectation: { projectId: 'one', expectedRevision: 17, expectedAccountEpoch: 5 }
    });
  });

  it('ignores an earlier success or error both before and after the latest reply', () => {
    const earlier = { ...request, sequence: 1 };
    expect(resolvePreview(pending, earlier, selection)).toBe(pending);
    expect(resolvePreview(preview, earlier, { ...selection, revision: 9 })).toBe(preview);
    expect(resolvePreview(preview, earlier)).toBe(preview);
    expect(resolvePreview(pending, { ...request, projectId: 'other' }, selection)).toBe(pending);
    expect(resolvePreview(pending, { ...request, accountEpoch: 4 }, selection)).toBe(pending);
  });

  it('drops package text and action authorization on a revision, project or authority change', () => {
    expect(previewView(preview, 'one', 5, 18)).toEqual({ phase: 'stale', input: null });
    expect(previewView(preview, 'one', 6, 17)).toEqual({ phase: 'stale', input: null });
    expect(previewView(preview, 'other', 5, 17)).toEqual({ phase: 'stale', input: null });
    const other = resolvePreview(pending, request, { ...selection, accountEpoch: 4 });
    expect(previewView(other, 'one', 5, 17)).toEqual({ phase: 'stale', input: null });
  });
});
