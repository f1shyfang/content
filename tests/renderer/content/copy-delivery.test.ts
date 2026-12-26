import { describe, expect, it } from 'vitest';
import { copyFeedback } from '../../../src/electron-renderer/features/content/useCopyDelivery';

describe('copy feedback', () => {
  it('does not claim success for cancelled and empty writes', () => {
    const empty = copyFeedback({ kind: 'acknowledged', receipt: { outcome: 'empty', count: 0, cancelled: false, excluded: [] } });
    const cancel = copyFeedback({ kind: 'acknowledged', receipt: { outcome: 'cancelled', count: 0, cancelled: true, excluded: [] } });
    expect(empty.message).toMatch(/nothing eligible/i);
    expect(cancel.message).toMatch(/cancelled/i);
    expect(empty.message + cancel.message).not.toMatch(/copied/i);
  });

  it('reports actual delivered and excluded counts', () => {
    const excluded = [{ pieceId: 'other', name: 'Unfinished', reason: 'Draft' }];
    expect(copyFeedback({ kind: 'acknowledged', receipt: { outcome: 'copied', count: 2, cancelled: false, excluded } }))
      .toEqual({ message: 'Copied 2 pieces.', excluded: 1 });
  });

  it('distinguishes an acknowledged effect from a missing acknowledgement', () => {
    const known = copyFeedback({ kind: 'acknowledged', receipt: { outcome: 'historyUnconfirmed', count: 1, cancelled: false, excluded: [] } });
    expect(known.message).toMatch(/Copied 1 piece.*history could not be confirmed/);
    const unknown = copyFeedback({ kind: 'unknown', message: 'timeout', afterRead: 0 });
    expect(unknown.message).toMatch(/Check your clipboard/);
    expect(unknown.message).not.toMatch(/copied/i);
  });
});
