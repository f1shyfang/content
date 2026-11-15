import { describe,it,expect } from 'vitest';
import { contract } from '../../../src/shared/contracts/scratchpad/contract';
import { persisted } from '../../../src/shared/schemas/scratchpad';
describe('scratchpad wire contract',()=>{
 it('has only named commands and strict list input',()=>{expect(Object.keys(contract.commands)).toEqual(['list','create','update','remove']);expect(contract.commands.list.input.safeParse(null).success).toBe(true);expect(contract.commands.list.input.safeParse({}).success).toBe(false);});
 it('rejects coercion, unknown keys and invalid revisions',()=>{for(const value of [{text:'x',expectedRevision:'0'},{text:'x',expectedRevision:-1},{text:'x',expectedRevision:0,extra:true},{text:'x',expectedRevision:Infinity},{text:'',expectedRevision:0}])expect(contract.commands.create.input.safeParse(value).success).toBe(false);});
 it('bounds UTF8 text preserving whitespace',()=>{expect(contract.commands.create.input.safeParse({text:'  x\n',expectedRevision:0}).success).toBe(true);expect(contract.commands.create.input.safeParse({text:'😀'.repeat(4096),expectedRevision:0}).success).toBe(true);expect(contract.commands.create.input.safeParse({text:'😀'.repeat(4097),expectedRevision:0}).success).toBe(false);});
 it('rejects duplicate IDs and future persisted formats',()=>{const entry={id:'a2c37866-c039-4e1e-807a-8545950d5098',text:'x'};expect(persisted.safeParse({schemaVersion:1,revision:2,entries:[entry,entry]}).success).toBe(false);expect(persisted.safeParse({schemaVersion:2,revision:0,entries:[]}).success).toBe(false);});
});
