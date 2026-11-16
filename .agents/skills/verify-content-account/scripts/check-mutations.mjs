import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Install the locked test runtime in an owned scratch tree; never edit product code here.
const root = process.cwd();
mkdirSync(path.join(root, 'artifacts/account-verification'), { recursive: true });
writeFileSync(path.join(root, 'artifacts/account-verification/mutations.json'), JSON.stringify({ status: 'UNAVAILABLE', reason: 'Mutation validation has not completed; consult runner output.' }) + '\n');
const scratch = mkdtempSync(path.join(tmpdir(), 'content-account-mutations-'));
const owner = 'src/electron-main/features/content/account.ts';
const test = 'tests/main/content/account-schedules.test.ts';
const reportPath = 'artifacts/account-verification/report.json';
const original = readFileSync(path.join(root, owner), 'utf8');
const results = [];
const replaceOnce = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`Mutation anchor changed: ${from}`);
  return source.replace(from, to);
};
const removeTickets = source => {
  if (!source.includes('if (ticket !== generation) return false;')) throw new Error('Ticket guards changed');
  return source.replaceAll('if (ticket !== generation) return false;', '');
};
const mutations = [
  { name: 'remove-shared-flight', property: 'SingleRefresh', edit: source => replaceOnce(source, 'if (flight) return flight;', '') },
  { name: 'remove-refresh-generation-guards', property: 'NoAuthorityAfterSignOut', edit: removeTickets },
  { name: 'skip-durable-sign-out', property: 'DurableSignOut', edit: source => replaceOnce(source, 'try { await write(null); return { ok: true, token: old }; }', 'try { return { ok: true, token: old }; }') },
  { name: 'allow-stale-account-refresh', property: 'NoOldAccountRestoration', edit: removeTickets },
  { name: 'discard-saved-cursor', property: 'RotationPreservesCursorAndEpoch', edit: source => replaceOnce(source, 'const next = update(payload);', 'const next = { ...update(payload), cursor: null };') },
  { name: 'capture-payload-before-queue', property: 'NoRotatedTokenRollback', requiresSuccessfulWrites: true, edit: source => replaceOnce(replaceOnce(source,
    'const updatePayload = (ticket: number, update: (current: Payload) => Payload): Promise<boolean> => {',
    'const updatePayload = (ticket: number, update: (current: Payload) => Payload): Promise<boolean> => {\n    const captured = payload;'),
    'const next = update(payload);', 'const next = update(captured!);') },
  { name: 'keep-generation-after-write-failure', property: 'NoRotatedTokenRollback', requiresReplacementFault: true, edit: source => replaceOnce(source,
    "if (ticket === generation) { clearTimer(); ++generation; session = null; ++epoch; state = 'forgetFailed'; notify(); }",
    "if (ticket === generation) { clearTimer(); session = null; ++epoch; state = 'forgetFailed'; notify(); }") },
];
function run(label) {
  rmSync(path.join(scratch, reportPath), { force: true });
  const result = spawnSync(process.execPath, [path.join(scratch, 'node_modules/vitest/vitest.mjs'), 'run', test], { cwd: scratch, encoding: 'utf8', timeout: 90000 });
  if (!existsSync(path.join(scratch, reportPath))) throw new Error(`${label}: runner unavailable\n${result.stderr}\n${result.stdout}`);
  const report = JSON.parse(readFileSync(path.join(scratch, reportPath), 'utf8'));
  if (result.error || report.status === 'UNAVAILABLE' || result.status !== (report.status === 'PASS' ? 0 : 1)) throw new Error(`${label}: incomplete exploration or runner failure`);
  return report;
}
try {
  for (const file of ['src', 'package.json', 'package-lock.json', 'vitest.config.ts']) cpSync(path.join(root, file), path.join(scratch, file), { recursive: true });
  mkdirSync(path.join(scratch, path.dirname(test)), { recursive: true });
  cpSync(path.join(root, test), path.join(scratch, test));
  const install = spawnSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: scratch, encoding: 'utf8', timeout: 120000 });
  if (install.status !== 0) throw new Error(`Locked runtime unavailable: ${install.stderr}`);
  const baseline = run('baseline');
  for (const mutation of mutations) {
    writeFileSync(path.join(scratch, owner), mutation.edit(original));
    const report = run(mutation.name);
    const counterexample = report.findings.find(finding => finding.property === mutation.property);
    if (!counterexample) throw new Error(`${mutation.name}: check missed ${mutation.property}`);
    if (mutation.requiresSuccessfulWrites && counterexample.trace.some(step => /:(before|after)$/.test(step))) throw new Error(`${mutation.name}: baseline fault does not demonstrate detection of this scratch break`);
    if (mutation.requiresReplacementFault && !counterexample.trace.some(step => step.endsWith(':after'))) throw new Error(`${mutation.name}: missing post-replacement-failure witness`);
    results.push({ mutation: mutation.name, property: mutation.property, status: 'PASS', counterexample });
    console.info(`PASS: ${mutation.name} detected by ${mutation.property}`);
  }
  writeFileSync(path.join(scratch, owner), original);
  const restored = run('restored');
  if (JSON.stringify(restored) !== JSON.stringify(baseline)) throw new Error('Restored baseline differs');
  mkdirSync(path.join(root, 'artifacts/account-verification'), { recursive: true });
  writeFileSync(path.join(root, 'artifacts/account-verification/mutations.json'), JSON.stringify({ status: 'PASS', baseline, results, restored }, null, 2) + '\n');
  console.info(`PASS: all ${mutations.length} mutations detected; restored baseline ${restored.status}`);
} finally { rmSync(scratch, { recursive: true, force: true }); }
