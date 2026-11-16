begin;
set local statement_timeout = '15s';
do $verify$
declare
  workspace jsonb := $workspace${"schemaVersion": 1, "revision": 1, "brand": {}, "projects": [], "sources": [], "sourceRevisions": [], "briefs": [], "pieces": [], "pieceRevisions": [], "reviews": [], "approvals": [], "publications": [], "learnings": [], "requests": [], "proposals": [], "messages": [], "deliveries": []}$workspace$::jsonb;
  rejected boolean;
  visible_rows integer;
begin
  insert into auth.users(id) values ('ee040000-0000-4000-8000-000000000001'), ('ee040000-0000-4000-8000-000000000002');
  perform set_config('request.jwt.claim.sub', 'ee040000-0000-4000-8000-000000000001', true);
  execute 'set local role authenticated';
  if not public.content_save_workspace(workspace, 0) then raise exception 'Old workspace was rejected'; end if;
  workspace := jsonb_set(workspace, '{revision}', '2'::jsonb) || '{"calendar":{"displayTimeZone":"Australia/Sydney","plans":[],"conversations":[]}}'::jsonb;
  if not public.content_save_workspace(workspace, 1) then raise exception 'Calendar workspace was rejected'; end if;
  if public.content_save_workspace(workspace, 1) then raise exception 'Stale save was accepted'; end if;
  if not exists(select 1 from public.content_workspace where value->'calendar'->>'displayTimeZone' = 'Australia/Sydney' and revision = 2) then raise exception 'Saved calendar missing'; end if;
  rejected := false;
  begin
    perform public.content_save_workspace(jsonb_set(workspace, '{revision}', '3'::jsonb) || '{"extra":true}'::jsonb, 2);
  exception when others then rejected := true;
  end;
  if not rejected then raise exception 'Unknown field was accepted'; end if;
  perform set_config('request.jwt.claim.sub', 'ee040000-0000-4000-8000-000000000002', true);
  select count(*) into visible_rows from public.content_workspace;
  if visible_rows <> 0 then raise exception 'Another account read the calendar'; end if;
  if has_function_privilege('anon', 'public.content_save_workspace(jsonb,bigint)', 'EXECUTE') then raise exception 'Anonymous execution allowed'; end if;
  if has_table_privilege('authenticated', 'public.content_workspace', 'UPDATE') then raise exception 'Direct account writes allowed'; end if;
  execute 'reset role';
end
$verify$;
select 'PASS' as status, 'old and calendar workspaces, stale and malformed rejection, account isolation, anonymous denial, direct-write denial; transaction rolls back' as assertions;
rollback;
