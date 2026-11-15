import { describe,it,expect } from 'vitest';
import { isWire } from '../../../src/shared/contracts/wire';
describe('bounded neutral JSON validation',()=>{
 it('measures JSON UTF8 bytes and escape expansion',()=>{for(const [value,size] of [[null,4],[true,4],[false,5],[23,2],[-1.5,4],['abc',5],['é',4],['😀',6],['\ud800',8],['\n\\"',8]] as const){expect(isWire(value,size)).toBe(true);expect(isWire(value,size-1)).toBe(false);}});
 it('rejects oversized collections before schema parsing',()=>{expect(isWire(Array(100000).fill(0))).toBe(false);expect(isWire('a'.repeat(131073))).toBe(false);});
 it('rejects cycles, undefined, nonfinite and classes',()=>{const cycle:unknown[]=[];cycle.push(cycle);for(const value of [cycle,undefined,NaN,Infinity,new Date(),{x:undefined}])expect(isWire(value)).toBe(false);});
});
