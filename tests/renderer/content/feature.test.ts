import { describe,it,expect } from 'vitest';
import Feature from '../../../src/electron-renderer/features/content/entrypoint';
describe("content renderer",()=>{it('exports the feature component',()=>{expect(typeof Feature).toBe('function');});});
