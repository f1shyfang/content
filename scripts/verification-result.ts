import type { SpawnSyncReturns } from 'node:child_process';
// A feature entry can run many separately bounded Electron scenarios and restarts.
export const featureSuiteTimeoutMs = 15 * 60_000;
export type Status = 'PASS' | 'FAIL' | 'UNAVAILABLE';
/** Missing prerequisites need affirmative evidence. Executed defects never become skips. */
export function classifyFailure(error: unknown): Status {
 const detail = error instanceof Error ? error.message : String(error);
 if (/App threw an error|Uncaught Exception|AssertionError|deadline|timed?\s*out|ETIMEDOUT/i.test(detail)) return 'FAIL';
 return /^UNAVAILABLE:|^spawn\b.*\b(?:ENOENT|EACCES|EPERM)\b|Missing X server|No usable sandbox|SUID sandbox helper|cannot open display|error while loading shared libraries|cannot open shared object file/i.test(detail) ? 'UNAVAILABLE' : 'FAIL';
}
export function subprocessStatus(result: Pick<SpawnSyncReturns<string>, 'error' | 'status' | 'signal' | 'stdout' | 'stderr'>): Status {
 if (result.error) return classifyFailure(result.error);
 if (result.signal) return 'FAIL';
 if (/App threw an error during load|Uncaught Exception:|AssertionError(?:\s*\[ERR_ASSERTION\])?:|\[ERR_ASSERTION\]|UnhandledPromiseRejection|Error:[^\n]*(?:deadline|ETIMEDOUT)/i.test(result.stdout+'\n'+result.stderr)) return 'FAIL';
 if (result.status === 0) return 'PASS';
 if (result.status === 2 && /UNAVAILABLE/.test(result.stdout + result.stderr)) return 'UNAVAILABLE';
 return 'FAIL';
}
export function securityProbeResult(input: {code: number | null; signal?: string | null; stdout: string; stderr: string; timedOut: boolean; error?: unknown}): {status: Status; reason?: string; [key: string]: unknown} {
 const output = input.stdout + '\n' + input.stderr;
 if (/App threw an error|Uncaught Exception/i.test(output)) return {status: 'FAIL', reason: 'Electron application startup exception'};
 if (input.timedOut) return {status: 'FAIL', reason: 'Real Electron probe exceeded its deadline'};
 if (input.error) return {status: classifyFailure(input.error), reason: String(input.error)};
 if (input.signal || input.code !== 0) {
  const environment = classifyFailure(new Error(output));
  return {status: environment === 'UNAVAILABLE' ? environment : 'FAIL', reason: `Electron exited abnormally (${input.code}, ${input.signal ?? 'no signal'})`};
 }
 const lines = output.split('\n').filter(line => line.startsWith('SECURITY_RESULT '));
 if (lines.length !== 1) return {status: 'FAIL', reason: 'Missing or duplicate real Electron probe report'};
 try {
  const value: unknown = JSON.parse(lines[0]!.slice('SECURITY_RESULT '.length));
  if (!value || typeof value !== 'object' || !['PASS', 'FAIL'].includes(String(Reflect.get(value, 'status')))) throw new Error('Invalid status');
  return value as {status: Status; [key: string]: unknown};
 } catch { return {status: 'FAIL', reason: 'Malformed real Electron probe report'}; }
}
