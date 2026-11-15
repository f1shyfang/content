import { describe,it,expect } from 'vitest';
import { isDocument,developmentDocument } from '../../../src/electron-main/security/documents';
describe('document authorization',()=>{
 it('permits exact document and feature hashes',()=>{expect(isDocument('app://desktop/index.html')).toBe(true);expect(isDocument('app://desktop/index.html#/scratchpad')).toBe(true);});
 it('rejects origin/path/query/credentials/port/hash confusion',()=>{for(const url of ['app://desktop.evil/index.html','app://desktop/other.html','app://user@desktop/index.html','app://desktop:1/index.html','app://desktop/index.html?x=1','app://desktop/index.html#evil','https://desktop/index.html'])expect(isDocument(url),url).toBe(false);});
 it('accepts only compiled exact loopback development document',()=>{expect(developmentDocument('http://localhost:5173')).toBe('http://localhost:5173/');expect(developmentDocument(undefined)).toBeUndefined();for(const url of ['https://localhost:5173','http://evil:5173','http://localhost','http://localhost:5173/path'])expect(()=>developmentDocument(url)).toThrow();});
});
