import { describe, expect, it } from 'vitest';
import { importedSupportComplete, matchesUploadPrefix } from '../../../src/electron-renderer/features/content/model';

describe('import recovery', () => {
  it('accepts only a byte-identical saved prefix of the selected file', () => {
    expect(matchesUploadPrefix(new Uint8Array([0, 128, 255, 42]), String.fromCharCode(0, 128, 255))).toBe(true);
    expect(matchesUploadPrefix(new Uint8Array([0, 129, 255]), String.fromCharCode(0, 128))).toBe(false);
    expect(matchesUploadPrefix(new Uint8Array([0]), String.fromCharCode(0, 1))).toBe(false);
  });
  it('requires reviewed support for every imported source and every selected passage', () => {
    const revisions = [{ id:'first' }, { id:'second' }];
    const first = { sourceRevisionId:'first', fidelity:true, suitability:true };
    const second = { sourceRevisionId:'second', fidelity:true, suitability:true };
    expect(importedSupportComplete(revisions, [first])).toBe(false);
    expect(importedSupportComplete(revisions, [first, second])).toBe(true);
    expect(importedSupportComplete(revisions, [first, second, { ...second, fidelity:false }])).toBe(false);
    expect(importedSupportComplete([{ id:'new-revision' }], [first])).toBe(false);
  });
});
