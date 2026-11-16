import { setImmediate } from 'node:timers';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createAccount } from '../../../src/electron-main/features/content/account';
import type { AccountProvider, Cursor, Session } from '../../../src/electron-main/features/content/account-types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';

// Run the actual owner. Only external provider/storage completions are scheduled.
// A setImmediate barrier drains Promise jobs before the next external action.
const drain = () => new Promise<void>(resolve => setImmediate(resolve));
const origin = 'https://schedule-fixture.supabase.co';
const cursor: Cursor = { projectId: '00000000-0000-4000-8000-000000000003', section: 'Review' };
const session = (other = false, rotated = false): Session => ({
  userId: other ? '00000000-0000-4000-8000-000000000002' : '00000000-0000-4000-8000-000000000001',
  email: other ? 'other@example.com' : 'initial@example.com',
  accessToken: other ? 'other-access' : rotated ? 'rotated-access' : 'initial-access',
  refreshToken: other ? 'other-refresh' : rotated ? 'rotated-refresh' : 'initial-refresh',
  expiresAt: Date.now() + (other || rotated ? 3600000 : 1000),
});
// Synthetic reversible encoding: crypto and the OS keyring are outside this check.
const protection = { available: () => true, encrypt: (text: string) => text, decrypt: (text: string) => text };
type RecordValue = { refreshToken: string; userId: string; cursor: Cursor | null };
function decode(text: string | null): RecordValue | null {
  if (text === null) return null;
  const file = JSON.parse(text) as { ciphertext: string | null };
  return file.ciphertext === null ? null : JSON.parse(file.ciphertext) as RecordValue;
}
type Start = 'timer' | 'token' | 'token2' | 'cursor' | 'signOut' | 'replaceAccount';
type Outcome = 'ok' | 'before' | 'after' | 'invalid' | 'offline' | 'mismatch';
type Scenario = { name: string; starts: Start[]; provider: Outcome[]; faults: boolean };
const scenarios: Scenario[] = [
  { name: 'rotation-and-cursor', starts: ['timer', 'cursor'], provider: ['ok'], faults: true },
  { name: 'sign-out', starts: ['token', 'cursor', 'signOut'], provider: ['ok', 'invalid', 'offline', 'mismatch'], faults: true },
  { name: 'single-flight', starts: ['token', 'token2'], provider: ['ok', 'invalid', 'offline', 'mismatch'], faults: false },
  { name: 'replacement-account', starts: ['token', 'cursor', 'replaceAccount'], provider: ['ok', 'invalid', 'offline', 'mismatch'], faults: false },
];
type Finding = { property: string; scenario: string; trace: string[]; detail: unknown };
type Pending = { id: string; outcomes: Outcome[]; complete(outcome: Outcome): void };
const properties = ['NoRotatedTokenRollback', 'NoAuthorityAfterSignOut', 'DurableSignOut', 'SingleRefresh', 'NoOldAccountRestoration', 'RotationPreservesCursorAndEpoch'];
const faultCount = (trace: string[]) => trace.filter(step => /:(before|after)$/.test(step)).length;

async function replay(scenario: Scenario, prefix: string[]) {
  let automatic = true;
  let disk: string | null = null;
  let replacement = 0;
  let refreshes = 0;
  let rotatedOnDisk = false;
  let signOutStarted = false;
  let signOutSucceeded = false;
  let otherAccepted = false;
  let running = 0;
  const pending: Pending[] = [];
  const started = new Set<Start>();
  const results = new Map<Start, unknown>();
  const trace: string[] = [];
  const findings: Finding[] = [];
  let checking = true;
  const note = (property: string, detail: unknown) => { if (checking) findings.push({ property, scenario: scenario.name, trace: [...trace], detail }); };
  const handle: ResourceHandle<'content.account'> = {
    [resourceHandleBrand]: { resource: 'content.account', invariant: value => value },
    read: async () => disk,
    replace: async text => {
      if (automatic) { disk = text; return; }
      const id = `replace-${++replacement}`;
      await new Promise<void>((resolve, reject) => pending.push({
        id, outcomes: scenario.faults ? ['ok', 'before', 'after'] : ['ok'],
        complete(outcome) {
          if (outcome !== 'before') {
            disk = text;
            const value = decode(text);
            if (scenario.name === 'rotation-and-cursor' && value) {
              if (rotatedOnDisk && value.refreshToken !== 'rotated-refresh') note('NoRotatedTokenRollback', value);
              if (value.refreshToken === 'rotated-refresh') rotatedOnDisk = true;
            }
          }
          if (outcome === 'ok') resolve(); else reject(new Error(`Synthetic ${outcome}-replacement failure`));
        },
      }));
    },
  };
  const provider: AccountProvider = {
    refresh: () => {
      ++refreshes;
      return new Promise(resolve => pending.push({
        id: `refresh-${refreshes}`, outcomes: scenario.provider,
        complete(outcome) {
          if (outcome === 'invalid' || outcome === 'offline') resolve({ kind: outcome });
          else resolve({ kind: 'ok', session: session(outcome === 'mismatch', true) });
        },
      }));
    },
  };
  const account = createAccount(handle, protection);
  await account.initialize(origin, provider);
  const ticket = await account.beginAuth();
  if (ticket === null || !await account.accept(session(), true, ticket)) throw new Error('Fixture initialization failed');
  const initialEpoch = account.snapshot(true, false).epoch;
  automatic = false;

  function invoke(start: Start) {
    started.add(start);
    let operation: Promise<unknown>;
    if (start === 'cursor') operation = account.setCursor(cursor);
    // Exercise the real scheduled callback, then join it to observe its result.
    else if (start === 'timer') { vi.advanceTimersByTime(1000); operation = account.token(); }
    else if (start === 'signOut') { signOutStarted = true; operation = account.signOut().then(result => { signOutSucceeded = result.ok; return result; }); }
    else if (start === 'replaceAccount') operation = (async () => {
      const next = await account.beginAuth();
      otherAccepted = next !== null && await account.accept(session(true), true, next);
      return otherAccepted;
    })();
    else operation = account.token();
    ++running;
    void operation.then(result => { results.set(start, result); --running; }, error => { note('UnexpectedRejection', String(error)); --running; });
  }
  function inspect(terminal: boolean) {
    const snapshot = account.snapshot(true, false);
    if (signOutStarted && (snapshot.mode !== 'signedOut' || snapshot.remembered || account.getCursor() !== null)) note('NoAuthorityAfterSignOut', snapshot);
    if (refreshes > 1) note('SingleRefresh', { refreshes });
    if (!terminal) return;
    const durable = decode(disk);
    if (signOutSucceeded && durable !== null) note('DurableSignOut', durable);
    if (otherAccepted && (durable?.userId !== session(true).userId || durable.refreshToken !== 'other-refresh' || snapshot.email !== 'other@example.com')) note('NoOldAccountRestoration', { durable, snapshot });
    if (scenario.name === 'rotation-and-cursor' && results.get('timer') === 'rotated-access' && results.get('cursor') === true) {
      if (durable?.refreshToken !== 'rotated-refresh' || JSON.stringify(durable.cursor) !== JSON.stringify(cursor) || JSON.stringify(account.getCursor()) !== JSON.stringify(cursor) || snapshot.epoch !== initialEpoch) note('RotationPreservesCursorAndEpoch', { durable, snapshot, cursor: account.getCursor() });
    }
  }
  try {
    await drain();
    for (const action of prefix) {
      trace.push(action);
      if (action.startsWith('start:')) invoke(action.slice(6) as Start);
      else {
        const [id, outcome] = action.split(':') as [string, Outcome];
        const index = pending.findIndex(item => item.id === id);
        if (index < 0) throw new Error(`Non-reproducible schedule: ${action}`);
        pending.splice(index, 1)[0]!.complete(outcome);
      }
      await drain();
      inspect(false);
    }
    const choices = [
      ...scenario.starts.filter(start => !started.has(start)).map(start => `start:${start}`),
      ...pending.flatMap(item => item.outcomes.map(outcome => `${item.id}:${outcome}`)),
    ];
    const terminal = choices.length === 0;
    if (terminal && running !== 0) throw new Error('Scheduler missed an async boundary');
    inspect(terminal);
    return { choices, findings, terminal };
  } finally {
    // Prefix replays leave operations suspended; clean up only this owner.
    checking = false;
    automatic = true;
    while (pending.length || running) {
      for (const item of pending.splice(0)) item.complete(item.id.startsWith('refresh') ? 'offline' : 'ok');
      await drain();
    }
    await account.dispose();
  }
}

describe('bounded exhaustive account schedules', () => {
  it('checks every enabled external action and completion within the declared scenarios', async () => {
    mkdirSync('artifacts/account-verification', { recursive: true });
    writeFileSync('artifacts/account-verification/report.json', JSON.stringify({ status: 'UNAVAILABLE', reason: 'Exploration has not completed; consult runner output.' }) + '\n');
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2026-11-16T00:00:00Z'));
    const shortest = new Map<string, Finding>();
    const coverage: Array<{ scenario: string; prefixes: number; terminalSchedules: number; maxDepth: number }> = [];
    try {
      for (const scenario of scenarios) {
        const work: string[][] = [[]];
        const count = { scenario: scenario.name, prefixes: 0, terminalSchedules: 0, maxDepth: 0 };
        while (work.length) {
          const prefix = work.pop()!;
          if (prefix.length > 24 || count.prefixes > 100000) throw new Error('Exploration bound exceeded; result UNAVAILABLE, not PASS');
          const result = await replay(scenario, prefix);
          ++count.prefixes;
          count.maxDepth = Math.max(count.maxDepth, prefix.length);
          if (result.terminal) ++count.terminalSchedules;
          for (const finding of result.findings) {
            const previous = shortest.get(finding.property);
            if (!previous || finding.trace.length < previous.trace.length || finding.trace.length === previous.trace.length && faultCount(finding.trace) < faultCount(previous.trace)) shortest.set(finding.property, finding);
          }
          for (const choice of result.choices) work.push([...prefix, choice]);
        }
        coverage.push(count);
      }
      const findings = [...shortest.values()];
      const report = { status: findings.length ? 'FAIL' : 'PASS', tool: 'Vitest 5.1.0, exhaustive external-schedule replay', node: process.version,
        sourceSha256: createHash('sha256').update(readFileSync('src/electron-main/features/content/account.ts')).digest('hex'),
        lockSha256: createHash('sha256').update(readFileSync('package-lock.json')).digest('hex'),
        checks: Object.fromEntries(properties.map(property => [property, shortest.has(property) ? 'FAIL' : 'PASS'])), coverage, findings };
      writeFileSync('artifacts/account-verification/report.json', JSON.stringify(report, null, 2) + '\n');
      console.info(JSON.stringify(report, null, 2));
      expect(findings, 'See artifacts/account-verification/report.json for shortest counterexamples').toEqual([]);
    } finally { vi.useRealTimers(); }
  }, 60000);
});
