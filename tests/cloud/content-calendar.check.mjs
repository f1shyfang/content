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
  console.log(JSON.stringify({ status: 'PASS', checks: ['Browser selection metadata round trip', 'Research bounds, combined round trip and stale writes', 'Web capture round-trip and stale writer rejection', 'Old workspace accepted', 'Calendar, Chat and Ideas workspace formats accepted', 'Malformed chat rejected', 'Migration safely repeats', 'Stale save rejected', 'Second account cannot read owner workspace', 'Unknown fields and malformed calendar rejected without writes', 'Anonymous and identity-less calls rejected', 'Direct account writes denied', 'Private definer, empty search path, owner and revision checks preserved'] }));
} finally {
  if (started) command('pg_ctl', ['-D', path.join(directory, 'data'), '-m', 'fast', '-w', 'stop']);
  rmSync(directory, { recursive: true, force: true });
}
