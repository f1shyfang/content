import { it,expect,vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { verify } from '../../scripts/verify';

vi.mock('node:child_process',()=>({spawnSync:vi.fn(()=>({status:0,signal:null,stdout:'12.2.2',stderr:''}))}));
vi.mock('../../scripts/electron-harness',()=>({
 runElectron:vi.fn(async()=>({name:'doctor',status:'PASS',detail:'Fixture runtime evidence'})),
 classifyFailure:()=> 'FAIL'
}));
vi.mock('../../scripts/generate',()=>({discover:vi.fn(async()=>[])}));

it('doctor runs local and Electron checks without a hosted approval or GitHub credential gate',async()=>{
 const report=await verify(['doctor','--json']);
 expect(report.checks.map(check=>check.name)).toEqual([
  'generated','architecture','installed tooling versions (static)','doctor'
 ]);
 expect(vi.mocked(spawnSync).mock.calls.map(call=>call[0])).toEqual([
  process.execPath,process.execPath,'npm'
 ]);
});
