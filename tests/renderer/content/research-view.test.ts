import { describe, expect, it } from 'vitest';
import { Research } from '../../../src/electron-renderer/features/content/research';
import { ResearchIdeaPicker } from '../../../src/electron-renderer/features/content/research-ideas';
import { ResearchProjectPicker } from '../../../src/electron-renderer/features/content/research-project';

describe('content research view', () => {
  it('exports the Research view and its idea and project pickers as components', () => {
    expect(typeof Research).toBe('function');
    expect(typeof ResearchIdeaPicker).toBe('function');
    expect(typeof ResearchProjectPicker).toBe('function');
  });
});
