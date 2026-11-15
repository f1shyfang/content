import { describe,it,expect } from 'vitest';
import { securityProbeResult,subprocessStatus,classifyFailure } from '../../scripts/verification-result';
describe('AUD07 executed defects and affirmative missing prerequisites',()=>{
 const normal={code:0,stdout:'',stderr:'',timedOut:false};
 it.each([
  ['startup exception',{stderr:'App threw an error during load\nError: audit intentional startup crash'}],
  ['uncaught exception',{stderr:'Uncaught Exception: EACCES in application'}],
  ['abnormal exit',{code:9}],['signal',{signal:'SIGSEGV'}],['deadline',{timedOut:true}],
  ['missing report',{}],['malformed report',{stdout:'SECURITY_RESULT {invalid'}],
  ['duplicate report',{stdout:'SECURITY_RESULT {"status":"PASS"}\nSECURITY_RESULT {"status":"PASS"}'}],
  ['invalid status',{stdout:'SECURITY_RESULT {"status":"SKIPPED"}'}]
 ])('%s is FAIL',(_name,change)=>expect(securityProbeResult({...normal,...change}).status).toBe('FAIL'));
 it('accepts one successful actual probe and preserves known prerequisite absence',()=>{
  expect(securityProbeResult({...normal,stdout:'SECURITY_RESULT {"status":"PASS"}'}).status).toBe('PASS');
  expect(securityProbeResult({...normal,error:new Error('UNAVAILABLE: display missing')}).status).toBe('UNAVAILABLE');
  expect(classifyFailure(new Error('Application failed opening data: ENOENT'))).toBe('FAIL');
  expect(subprocessStatus({status:null,signal:null,stdout:'',stderr:'',error:Object.assign(new Error('spawn ETIMEDOUT'),{code:'ETIMEDOUT'})})).toBe('FAIL');
  expect(subprocessStatus({status:2,signal:null,stdout:'UNAVAILABLE display missing',stderr:'',error:undefined})).toBe('UNAVAILABLE');
  expect(subprocessStatus({status:2,signal:null,stdout:'',stderr:'',error:undefined})).toBe('FAIL');
  expect(subprocessStatus({status:0,signal:null,stdout:'PASS assertionerror feature; deadline regression',stderr:'',error:undefined})).toBe('PASS');
  for(const status of [0,2])for(const stderr of ['App threw an error during load','AssertionError [ERR_ASSERTION]: actual application failure'])expect(subprocessStatus({status,signal:null,stdout:'UNAVAILABLE',stderr,error:undefined})).toBe('FAIL');
 });
});
