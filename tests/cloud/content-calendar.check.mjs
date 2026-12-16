import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const directory = mkdtempSync(path.join(tmpdir(), 'content-calendar-postgres-'));
const socket = path.join(directory, 'socket');
mkdirSync(socket);
const bin = process.env.PG_BIN || execFileSync('pg_config', ['--bindir'], { encoding: 'utf8' }).trim();
const command = (name, args, input) => execFileSync(path.join(bin, name), args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] });
const sql = source => command('psql', ['-h', socket, '-p', '5432', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], source);
let started = false;
try {
  command('initdb', ['-D', path.join(directory, 'data'), '-A', 'trust', '--no-locale']);
  command('pg_ctl', ['-D', path.join(directory, 'data'), '-l', path.join(directory, 'postgres.log'), '-o', `-k ${socket} -h '' -p 5432`, '-w', 'start']);
  started = true;
  sql("create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$; grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;");
  sql(readFileSync('docs/content-cloud.sql', 'utf8'));
  const original = sql("select pg_get_functiondef('content_private.save_workspace(jsonb,bigint)'::regprocedure)");
  assert(original.includes('<> 17'));
  const migration = readFileSync('docs/content-calendar-cloud.sql', 'utf8');
  sql(migration);
  sql(migration);
  const owner = '00000000-0000-4000-8000-000000000001';
  const other = '00000000-0000-4000-8000-000000000002';
  sql(`insert into auth.users values ('${owner}'), ('${other}');`);
  const base = { schemaVersion: 1, revision: 1, brand: {} };
  for (const key of ['projects', 'sources', 'sourceRevisions', 'briefs', 'pieces', 'pieceRevisions', 'reviews', 'approvals', 'publications', 'learnings', 'requests', 'proposals', 'messages', 'deliveries']) base[key] = [];
  const literal = value => "'" + JSON.stringify(value).replaceAll("'", "''") + "'::jsonb";
  const asOwner = query => `set role authenticated; set request.jwt.claim.sub='${owner}'; ${query}`;
  const save = (value, expected) => sql(asOwner(`select public.content_save_workspace(${literal(value)}, ${expected});`));
  assert.match(save(base, 0), /\bt\b/);
  const extended = { ...base, revision: 2, calendar: { displayTimeZone: 'Australia/Sydney', plans: [], conversations: [] } };
  assert.match(save(extended, 1), /\bt\b/);
  assert.match(save(extended, 1), /\bf\b/);
  assert.match(sql(`set role authenticated; set request.jwt.claim.sub='${other}'; select count(*) from public.content_workspace;`), /\b0\b/);
  const before = sql('select revision, value from public.content_workspace;');
  for (const value of [
    { ...extended, revision: 3, extra: true },
    { ...extended, revision: 3, calendar: null },
    { ...extended, revision: 3, calendar: { ...extended.calendar, plans: {} } },
    { ...extended, revision: 3, calendar: { ...extended.calendar, conversations: null } },
    { ...extended, revision: 3, calendar: { ...extended.calendar, extra: true } },
  ]) assert.throws(() => save(value, 2), /Command failed/);
  assert.equal(sql('select revision, value from public.content_workspace;'), before);
  assert.throws(() => sql('set role anon; select public.content_save_workspace(null, 0);'), /Command failed/);
  assert.throws(() => sql(asOwner('update public.content_workspace set revision=99;')), /Command failed/);
  assert.throws(() => sql('set role authenticated; select public.content_save_workspace(null, 0);'), /Command failed/);
  const definition = sql("select pg_get_functiondef('content_private.save_workspace(jsonb,bigint)'::regprocedure)");
  assert(definition.includes('SECURITY DEFINER'));
  assert(definition.includes("SET search_path TO ''"));
  assert(definition.includes('owner = owner_id AND revision = p_expected_revision') || definition.includes('owner = owner_id and revision = p_expected_revision'));
  sql(readFileSync('docs/content-cloud-ideas.sql', 'utf8'));
  const ideas = { ideas: [], ideaRequests: [], ideaProposals: [], ideaMessages: [] };
  const chat = { folders: [], threads: [] };
  const withChat = { ...extended, revision: 3, chat };
  assert.throws(() => save(withChat, 2), /Command failed/);
  const chatMigration = readFileSync('docs/content-chat-cloud.sql', 'utf8');
  sql(chatMigration);
  sql(chatMigration);
  assert.match(save(withChat, 2), /\bt\b/);
  assert.match(save(withChat, 2), /\bf\b/);
  assert.match(sql(`set role authenticated; set request.jwt.claim.sub='${other}'; select count(*) from public.content_workspace;`), /\b0\b/);
  const chatOnly = { ...base, revision: 4, chat };
  for (const input of [{ ...chatOnly, chat: null }, { ...chatOnly, chat: { folders: {}, threads: [] } }, { ...chatOnly, chat: { ...chat, extra: true } }, { ...chatOnly, extra: true }]) {
    assert.throws(() => save(input, 3), /Command failed/);
  }
  assert.match(save(chatOnly, 3), /\bt\b/);
  assert.match(save({ ...withChat, ...ideas, revision: 5 }, 4), /\bt\b/);
  assert.throws(() => save({ ...withChat, ideas: [], revision: 6 }, 5), /Command failed/);
  assert.match(save({ ...base, ...ideas, revision: 6 }, 5), /\bt\b/);
  assert.match(save({ ...base, revision: 7 }, 6), /\bt\b/);
  const webId = '00000000-0000-4000-8000-000000000003';
  const webRevision = '00000000-0000-4000-8000-000000000004';
  const savedAt = '2026-12-01T00:00:00Z';
  const web = { captureId: webRevision, method: 'pasted', metadataOrigin: 'creator', coverage: 'selection', finalUrl: 'https://example.com/report',
    title: null, byline: null, date: null, savedAt, digest: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    passages: [{ id: webRevision, ordinal: 0, start: 0, end: 3 }], receipt: { submission: 'a'.repeat(64), projectId: null } };
  const combined = { ...withChat, ...ideas, revision: 8, sources: [{ id: webId, revisionId: webRevision }],
    sourceRevisions: [{ id: webRevision, sourceId: webId, kind: 'research', title: 'Report', tags: [], reference: web.finalUrl, text: 'abc', createdAt: savedAt, web }] };
  assert.match(save(combined, 7), /\bt\b/);
  assert.match(save({ ...base, revision: 8 }, 7), /\bf\b/);
  assert.deepEqual(JSON.parse(sql(asOwner("select value->'sourceRevisions' from public.content_workspace;")).trim().split('\n').at(-1)), combined.sourceRevisions);
  const research = { ...combined, revision: 9, collections: [{ id: other, name: 'Reports', sourceIds: [webId] }],
    highlights: [{ id: owner, sourceId: webId, sourceRevisionId: webRevision, start: 0, end: 1, note: 'Private', createdAt: savedAt }] };
  assert.throws(() => save(research, 8), /Command failed/);
  const researchMigration = readFileSync('docs/content-research-cloud.sql', 'utf8');
  sql(researchMigration);
  sql(researchMigration);
  for (const invalid of [{ highlights: null }, { collections: {} }, { collections: Array(101).fill({}) },
    { highlights: Array(1001).fill({}) }, { unexpected: [] }]) {
    assert.throws(() => save({ ...research, ...invalid }, 8), /Command failed/);
  }
  assert.match(save(research, 8), /\bt\b/);
  assert.match(save(research, 8), /\bf\b/);
  assert.deepEqual(JSON.parse(sql('select value from public.content_workspace;')), research);
  const browserId = '00000000-0000-4000-8000-000000000005';
  const browserRevision = '00000000-0000-4000-8000-000000000006';
  const browser = { ...research, revision: 10, sources: [...research.sources, { id: browserId, revisionId: browserRevision }],
    sourceRevisions: [...research.sourceRevisions, { ...combined.sourceRevisions[0], id: browserRevision, sourceId: browserId,
      web: { ...web, captureId: browserRevision, receipt: { submission: 'b'.repeat(64), projectId: null },
        method: 'browser', metadataOrigin: 'browser', title: 'Reported title', capturedAt: '2026-11-30T12:00:00.000Z' } }] };
  assert.match(save(browser, 9), /\bt\b/);
  assert.deepEqual(JSON.parse(sql('select value from public.content_workspace;')), browser);
  assert.match(sql(`set role authenticated; set request.jwt.claim.sub='${other}'; select count(*) from public.content_workspace;`), /\b0\b/);
  const upgrade = readFileSync('docs/content-repurpose-cloud.sql', 'utf8');
  const set = { id: webId, projectId: other, operationId: owner, creationDigest: 'a'.repeat(64),
    origin: { kind: 'source', sourceId: webId, revisionId: webRevision, range: null },
    context: { briefRevisionId: other, sourceRevisionIds: [webRevision] }, version: 1,
    createdAt: savedAt, updatedAt: savedAt, dismissed: false, receipt: null,
    value: { name: 'Adapted report', body: { channel: 'x', segments: ['One'] }, treatment: 'adapt', direction: '' } };
  const manual = { ...browser, revision: 11, repurposeSets: [set] };
  assert.throws(() => save(manual, 10), /Command failed/);
  sql(upgrade);
  sql(upgrade);
  for (const repurposeSets of [null, {}, [{}], [set, set], [{ ...set, version: 0 }], [{ ...set, receipt: {} }], [{ ...set, dismissed: null }]]) {
    assert.throws(() => save({ ...manual, repurposeSets }, 10), /Command failed/);
  }
  assert.match(save(manual, 10), /\bt\b/);
  assert.deepEqual(JSON.parse(sql(asOwner("select value from public.content_workspace;")).trim().split('\n').at(-1)), manual);
  assert.match(save({ ...browser, revision: 12 }, 11), /\bf\b/);
  assert.match(save({ ...manual, revision: 12, repurposeSets: [] }, 11), /\bf\b/);
  const closed = { ...set, version: 2, receipt: { operationId: other, pieceId: owner, revisionId: other, version: 1, duplicateIds: [] } };
  assert.match(save({ ...manual, revision: 12, repurposeSets: [{ ...closed, value: { ...set.value, name: 'Rewritten' } }] }, 11), /\bf\b/);
  assert.match(save({ ...manual, revision: 12, repurposeSets: [{ ...closed, projectId: owner }] }, 11), /\bf\b/);
  assert.match(save({ ...manual, revision: 12, repurposeSets: [closed] }, 11), /\bt\b/);
  assert.match(save({ ...manual, revision: 13 }, 12), /\bf\b/);
  assert.match(save({ ...manual, revision: 13, repurposeSets: [closed] }, 12), /\bt\b/);
  const running = { id: owner, operationId: webRevision, predecessorId: null, version: 1,
    startedAt: savedAt, finishedAt: null, status: 'running', failure: null, suggestion: null, explanation: '' };
  const assistance = { evidence: [{ sourceId: webId, revisionId: webRevision, range: null }],
    includeBrief: false, brand: null, candidateId: null, pendingId: null };
  const assisted = { ...set, id: other, operationId: webRevision, assistance, attempts: [running] };
  const update = (row, revision) => save({ ...manual, revision, repurposeSets: [closed, row] }, revision - 1);
  for (const invalid of [
    { ...assisted, attempts: [null] },
    { ...assisted, attempts: [{ ...running, status: 'ready' }] },
    { ...assisted, assistance: { ...assistance, evidence: [] } },
    { ...assisted, attempts: [{ ...running, suggestion: set.value.body }] },
    { ...assisted, dismissed: true },
  ]) assert.throws(() => update(invalid, 14), /Command failed/);
  assert.match(update(assisted, 14), /\bt\b/);
  const ready = { ...assisted, version: 2, assistance: { ...assistance, candidateId: running.id },
    attempts: [{ ...running, status: 'ready', finishedAt: savedAt, suggestion: set.value.body, explanation: 'Question' }] };
  assert.match(update({ ...ready, assistance: { ...ready.assistance, includeBrief: true } }, 15), /\bf\b/);
  assert.match(update({ ...ready, value: { ...ready.value, direction: 'Changed' } }, 15), /\bf\b/);
  assert.match(update(ready, 15), /\bt\b/);
  assert.match(update({ ...ready, version: 3, attempts: [{ ...ready.attempts[0], explanation: 'Tampered' }] }, 16), /\bf\b/);
  const retry = { ...running, id: webId, operationId: other, version: 3, predecessorId: running.id };
  assert.match(update({ ...ready, version: 3, attempts: [...ready.attempts, retry] }, 16), /\bt\b/);
  const stopped = { ...ready, version: 4, attempts: [...ready.attempts, { ...retry, status: 'stopped', finishedAt: savedAt }] };
  assert.match(update(stopped, 17), /\bt\b/);
  assert.match(update({ ...ready, version: 5 }, 18), /\bf\b/);
  assert.deepEqual(JSON.parse(sql(asOwner("select value->'repurposeSets' from public.content_workspace;")).trim().split('\n').at(-1)), [closed, stopped]);
  const batchId = '00000000-0000-4000-8000-000000000005';
  const rowId = '00000000-0000-4000-8000-000000000006';
  const batch = { id: batchId, projectId: other, operationId: batchId, creationDigest: 'b'.repeat(64), version: 1,
    rowIds: [rowId], evidence: assistance.evidence, includeBrief: false, brand: null };
  const row = { ...set, id: rowId, batchId, mode: 'assisted', assistance, attempts: [] };
  const grouped = { ...manual, revision: 18, repurposeBatches: [batch], repurposeSets: [closed, stopped, row] };
  for (const repurposeBatches of [null, [], [batch, batch], [{ ...batch, rowIds: [rowId, rowId] }], [{ ...batch, projectId: owner }]]) {
    assert.throws(() => save({ ...grouped, repurposeBatches }, 17), /Command failed/);
  }
  for (const bad of [{ ...row, mode: 'manual' }, { ...row, assistance: { ...assistance, includeBrief: true } },
    { ...row, receipt: closed.receipt, version: 2 }]) {
    assert.throws(() => save({ ...grouped, repurposeSets: [closed, stopped, bad] }, 17), /Command failed/);
  }
  assert.match(save(grouped, 17), /\bt\b/);
  assert.match(save({ ...manual, revision: 19, repurposeSets: [closed, stopped] }, 18), /\bf\b/);
  const advance = (next, revision) => save({ ...grouped, revision, repurposeSets: [closed, stopped, next] }, revision - 1);
  const dispatch = { ...running, version: 2, batchOperationId: webId, batchDigest: '3'.repeat(64), batchVersion: 1, ordinal: 0 };
  const queued = { ...row, version: 2, attempts: [{ ...dispatch, status: 'queued' }] };
  assert.match(advance(queued, 19), /\bt\b/);
  const active = { ...queued, attempts: [dispatch] };
  assert.match(advance({ ...active, value: { ...row.value, name: 'Hidden edit' } }, 20), /\bf\b/);
  assert.match(advance(active, 20), /\bt\b/);
  assert.match(advance({ ...active, version: 3, attempts: [{ ...active.attempts[0], status: 'stopped', finishedAt: savedAt }] }, 21), /\bt\b/);
  assert.match(advance(active, 22), /\bf\b/);
  assert.deepEqual(JSON.parse(sql(asOwner("select value->'repurposeBatches' from public.content_workspace;")).trim().split('\n').at(-1)), [batch]);
  const priorWorkspace = JSON.parse(sql('select value from public.content_workspace;'));
  const version = priorWorkspace.revision;
  const pref = { id: webRevision, projectId: other, category: 'opening', scope: 'x', active: true, origin: 'manual',
    instruction: 'Start with the observation.', version: 1, createdAt: savedAt, updatedAt: savedAt };
  const settings = { projectId: other, version: 1, enabled: false };
  const remembered = { ...priorWorkspace, revision: version + 1, projects: [{ id: other }],
    writingSettings: [settings], writingPreferences: [pref] };
  for (const bad of [{ writingSettings: null }, { writingSettings: [] }, { writingSettings: [settings, settings] },
    { writingPreferences: {} }, { writingPreferences: [pref, { ...pref, id: owner }] },
    { writingPreferences: [{ ...pref, instruction: 'x'.repeat(241) }] }]) {
    assert.throws(() => save({ ...remembered, ...bad }, version), /Command failed/);
  }
  assert.match(save(remembered, version), /\bt\b/);
  assert.match(save(remembered, version), /\bf\b/);
  assert.match(save({ ...priorWorkspace, revision: version + 2 }, version + 1), /\bf\b/);
  const cleared = { ...remembered, revision: version + 2, writingPreferences: [], writingSettings: [{ ...settings, version: 2 }] };
  assert.match(save(cleared, version + 1), /\bt\b/);
  assert.match(save({ ...remembered, revision: version + 3 }, version + 2), /\bf\b/);
  assert.match(save({ ...cleared, writingPreferences: [pref], revision: version + 3 }, version + 2), /\bf\b/);
  assert.deepEqual(JSON.parse(sql('select value from public.content_workspace;')), cleared);
  const pointers = [owner, other].map(pieceId => ({pieceId, revisionId: pieceId, approvalId: pieceId, proposalId: null}));
  const pattern = { ...cleared, revision: version + 3, writingSettings: [{...settings, version: 3}],
    pieces: pointers.map(item => ({id: item.pieceId, projectId: other})),
    pieceRevisions: pointers.map(item => ({id: item.revisionId, pieceId: item.pieceId})),
    approvals: pointers.map(item => ({id: item.approvalId, pieceId: item.pieceId, revisionId: item.revisionId})) };
  const withPattern = patternExamples => save({...pattern, writingPreferences: [{ ...pref, origin: 'pattern', patternExamples }]}, version + 2);
  for (const invalid of [[], pointers.slice(1), [pointers[0], pointers[0]], [{ ...pointers[0], text: 'Private' }, pointers[1]],
    [{ ...pointers[0], approvalId: other }, pointers[1]]]) assert.throws(() => withPattern(invalid), /Command failed/);
  assert.match(withPattern(pointers), /\bt\b/);
  // A destination import and an assisted retry share the same aggregate CAS.
  const copy = { ...pref, projectId: owner, id: batchId, active: false, scope: 'linkedin' };
  const imported = { ...pattern, revision: version + 4, projects: [{ id: other }, { id: owner }],
    sources: [...remembered.sources, { id: rowId, revisionId: null, import: { status: 'uploading', base64: 'YWJj', byteLength: 4 } }],
    writingSettings: [{ ...settings, enabled: true, version: 4 }, { ...settings, projectId: owner }],
    writingPreferences: [{ ...pref, origin: 'pattern', patternExamples: pointers }, copy] };
  assert.match(save(imported, version + 3), /\bt\b/);
  const previous = imported.repurposeSets[2];
  const ref = { id: pref.id, version: 1 };
  const pending = { ...dispatch, id: rowId, operationId: owner, predecessorId: dispatch.id,
    version: 4, writingRefs: [ref], status: 'queued' };
  const nextRow = (attempt, revision, rowVersion) => ({ ...imported, revision,
    repurposeSets: [...imported.repurposeSets.slice(0, 2), { ...previous, version: rowVersion,
      attempts: [...previous.attempts, attempt] }] });
  for (const writingRefs of [null, [], [ref, ref], [{ ...ref, version: 0 }], [{ ...ref, instruction: pref.instruction }]]) {
    assert.throws(() => save(nextRow({ ...pending, writingRefs }, version + 5, 4), version + 4), /Command failed/);
  }
  assert.match(save(nextRow(pending, version + 5, 4), version + 4), /\bt\b/);
  const revoked = { ...pending, status: 'stale', finishedAt: savedAt, writingRevoked: true };
  assert.match(save(nextRow({ ...revoked, writingRefs: [{ ...ref, id: copy.id }] }, version + 6, 5), version + 5), /\bf\b/);
  const forgotten = { ...nextRow(revoked, version + 6, 5), writingPreferences: [copy],
    writingSettings: [{ ...settings, version: 5 }, imported.writingSettings[1]] };
  assert.match(save(forgotten, version + 5), /\bt\b/);
  assert.match(save({ ...imported, revision: version + 7 }, version + 6), /\bf\b/);
  assert.deepEqual(JSON.parse(sql('select value from public.content_workspace;')), forgotten);
  console.log(JSON.stringify({ status: 'PASS', checks: ['Distinct pattern pointers only', 'Independent paused copy, immutable attempt references and queued revocation', 'Writing preferences, versioning, clear and rollback', 'Batch membership, older writers, queue transitions and terminal protection', 'Assisted completion, retry, stop, frozen selection and terminal history', 'Manual sets survive upgrades, incompatible writers and receipt rollback', 'Browser selection metadata round trip', 'Research bounds, combined round trip and stale writes', 'Web capture round-trip and stale writer rejection', 'Old workspace accepted', 'Calendar, Chat and Ideas workspace formats accepted', 'Malformed chat rejected', 'Migration safely repeats', 'Stale save rejected', 'Second account cannot read owner workspace', 'Unknown fields and malformed calendar rejected without writes', 'Anonymous and identity-less calls rejected', 'Direct account writes denied', 'Private definer, empty search path, owner and revision checks preserved'] }));
} finally {
  if (started) command('pg_ctl', ['-D', path.join(directory, 'data'), '-m', 'fast', '-w', 'stop']);
  rmSync(directory, { recursive: true, force: true });
}
