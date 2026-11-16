import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readFile, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const exec = promisify(execFile);
const postgres = process.env.E03_POSTGRES_BIN ?? '/usr/lib/postgresql/18/bin';
const root = await mkdtemp(path.join(tmpdir(), 'draftroom-e03-postgres-'));
const socket = path.join(root, 'socket');
const database = path.join(root, 'data');
const output = path.resolve('artifacts/e03-cloud-migration.json');
const checks: string[] = [];
let started = false;
let status = 'FAIL';
let detail = '';
const ownerA = '00000000-0000-4000-8000-000000000001';
const ownerB = '00000000-0000-4000-8000-000000000002';
const legacy = {
  schemaVersion: 1, revision: 1,
  brand: { name: '', description: '', audience: '', tone: '', examples: '', avoid: '' },
  projects: [], sources: [], sourceRevisions: [], briefs: [], pieces: [], pieceRevisions: [],
  reviews: [], approvals: [], publications: [], learnings: [], requests: [], proposals: [], messages: [], deliveries: [],
};
const expanded = { ...legacy, revision: 2, ideas: [], ideaRequests: [], ideaProposals: [], ideaMessages: [] };
async function sql(query: string) {
  const result = await exec(path.join(postgres, 'psql'), ['-X', '-h', socket, '-p', '55443', '-U', 'e03_owner', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', query]);
  return result.stdout.trim();
}
const asOwner = (id: string, query: string) => `set role authenticated; set request.jwt.claim.sub = '${id}'; ${query}`;
const save = (value: unknown, revision: number) => `select public.content_save_workspace('${JSON.stringify(value)}'::jsonb, ${revision});`;

try {
  await access(path.join(postgres, 'initdb'));
  await mkdir(socket);
  await exec(path.join(postgres, 'initdb'), ['-D', database, '-U', 'e03_owner', '-A', 'trust', '--no-locale', '--encoding=UTF8']);
  await exec(path.join(postgres, 'pg_ctl'), ['-D', database, '-l', path.join(root, 'server.log'), '-o', `-k ${socket} -h '' -p 55443`, '-w', 'start']);
  started = true;
  await sql("create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$; grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;");
  await sql(`insert into auth.users values ('${ownerA}'), ('${ownerB}');`);
  await sql(await readFile('docs/content-cloud.sql', 'utf8'));
  assert.equal(await sql(asOwner(ownerA, save(legacy, 0))), 't');
  checks.push('Legacy deployment accepts the unchanged F01-F34 workspace.');
  await assert.rejects(sql(asOwner(ownerA, save(expanded, 1))), /Invalid workspace/);
  checks.push('The old RPC rejects E03, reproducing the integration blocker.');
  await sql(await readFile('docs/content-cloud-ideas.sql', 'utf8'));
  assert.equal(await sql(asOwner(ownerA, save(expanded, 1))), 't');
  assert.equal(await sql(asOwner(ownerA, 'select value->>\'revision\' from public.content_workspace;')), '2');
  checks.push('The migration accepts E03 and preserves the existing workspace.');
  assert.equal(await sql(asOwner(ownerB, 'select count(*) from public.content_workspace;')), '0');
  assert.equal(await sql(asOwner(ownerB, save(legacy, 0))), 't');
  assert.equal(await sql(asOwner(ownerB, 'select value->>\'revision\' from public.content_workspace;')), '1');
  checks.push('Owner isolation and legacy saves remain enforced by real PostgreSQL roles and RLS.');
  for (const invalid of [
    { ...legacy, revision: 3, ideas: [] },
    { ...expanded, revision: 3, ideaMessages: null },
    { ...expanded, revision: 3, extra: [] },
    { ...expanded, revision: 3, schemaVersion: 2 },
    { ...expanded, revision: 3, projects: null },
  ]) await assert.rejects(sql(asOwner(ownerA, save(invalid, 2))), /Invalid workspace/);
  checks.push('Partial, malformed, future-version, and unknown-key workspaces fail closed.');
  const racing = { ...expanded, revision: 3 };
  const results = await Promise.all([sql(asOwner(ownerA, save(racing, 2))), sql(asOwner(ownerA, save(racing, 2)))]);
  assert.deepEqual(results.sort(), ['f', 't']);
  checks.push('Two independent sessions racing one revision have exactly one winner.');
  const calendar = { displayTimeZone: 'Australia/Sydney', plans: [], conversations: [] };
  assert.equal(await sql(asOwner(ownerA, save({ ...expanded, revision: 4, calendar }, 3))), 't');
  assert.equal(await sql(asOwner(ownerB, save({ ...legacy, revision: 2, calendar }, 1))), 't');
  for (const invalidCalendar of [{}, { ...calendar, plans: null }, { ...calendar, extra: [] }]) {
    await assert.rejects(sql(asOwner(ownerA, save({ ...expanded, revision: 5, calendar: invalidCalendar }, 4))), /Invalid workspace/);
  }
  checks.push('Existing optional calendar validation accepts both legacy and E03 shapes and rejects malformed calendar data.');
  await sql(await readFile('docs/content-cloud-ideas.sql', 'utf8'));
  assert.equal(await sql(asOwner(ownerA, 'select value->\'calendar\'->>\'displayTimeZone\' from public.content_workspace;')), 'Australia/Sydney');
  checks.push('Reapplying the migration preserves existing workspace data and independent expansion fields.');
  await assert.rejects(sql(`set role anon; ${save(legacy, 0)}`), /permission denied/);
  await assert.rejects(sql(asOwner(ownerA, 'update public.content_workspace set revision = 99;')), /permission denied/);
  checks.push('Anonymous execution and direct authenticated table writes remain denied.');
  assert.equal(await sql("select prosecdef::text || ':' || coalesce(array_to_string(proconfig, ','), '') from pg_proc where oid = 'content_private.save_workspace(jsonb,bigint)'::regprocedure;"), 'true:search_path=""');
  checks.push('The private definer retains its empty search path.');
  status = 'PASS';
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  status = message.includes('ENOENT') ? 'UNAVAILABLE' : 'FAIL';
  detail = message;
} finally {
  if (started) await exec(path.join(postgres, 'pg_ctl'), ['-D', database, '-m', 'immediate', '-w', 'stop']).catch(() => {});
  await rm(root, { recursive: true, force: true });
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify({ status, detail, checks, scope: 'Isolated local PostgreSQL. No hosted deployment or hosted account claim.' }, null, 2) + '\n');
}
console.log(JSON.stringify({ status, checks: checks.length, detail, path: output }));
process.exitCode = status === 'PASS' ? 0 : status === 'UNAVAILABLE' ? 2 : 1;
