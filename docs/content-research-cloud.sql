begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';
create or replace function content_private.save_workspace(p_value jsonb, p_expected_revision bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare changed integer; owner_id uuid := auth.uid();
begin
  if owner_id is null or p_expected_revision is null or p_expected_revision < 0 or p_expected_revision >= 9007199254740991
     or p_value is null or jsonb_typeof(p_value) <> 'object' or p_value->>'schemaVersion' is distinct from '1'
     or p_value->>'revision' is distinct from (p_expected_revision + 1)::text
     or octet_length(p_value::text) > 4194304
     or jsonb_typeof(p_value->'brand') is distinct from 'object'
     or (p_value ? 'collections' and case when jsonb_typeof(p_value->'collections') = 'array'
           then jsonb_array_length(p_value->'collections') > 100 else true end)
     or (p_value ? 'highlights' and case when jsonb_typeof(p_value->'highlights') = 'array'
           then jsonb_array_length(p_value->'highlights') > 1000 else true end)
     or (p_value ? 'calendar' and (
       jsonb_typeof(p_value->'calendar') is distinct from 'object'
       or (select count(*) from jsonb_object_keys(p_value->'calendar')) <> 3
       or jsonb_typeof(p_value->'calendar'->'displayTimeZone') is distinct from 'string'
       or jsonb_typeof(p_value->'calendar'->'plans') is distinct from 'array'
       or jsonb_typeof(p_value->'calendar'->'conversations') is distinct from 'array'
     ))
     or (p_value ? 'chat' and (
       jsonb_typeof(p_value->'chat') is distinct from 'object'
       or jsonb_typeof(p_value->'chat'->'folders') is distinct from 'array'
       or jsonb_typeof(p_value->'chat'->'threads') is distinct from 'array'
       or case when jsonb_typeof(p_value->'chat') = 'object' then
         (select count(*) from jsonb_object_keys(p_value->'chat')) <> 2
       else false end
     ))
     or exists (select 1 from unnest(array['projects','sources','sourceRevisions','briefs','pieces','pieceRevisions','reviews','approvals','publications','learnings','requests','proposals','messages','deliveries']) as names(name)
                where jsonb_typeof(p_value->names.name) is distinct from 'array')
     or not (
       ((select count(*) from jsonb_object_keys(p_value)) = (17 + (p_value ? 'calendar')::integer + (p_value ? 'chat')::integer
           + (p_value ? 'collections')::integer + (p_value ? 'highlights')::integer)
         and not (p_value ?| array['ideas','ideaRequests','ideaProposals','ideaMessages']))
       or ((select count(*) from jsonb_object_keys(p_value)) = (21 + (p_value ? 'calendar')::integer + (p_value ? 'chat')::integer
           + (p_value ? 'collections')::integer + (p_value ? 'highlights')::integer)
         and not exists (select 1 from unnest(array['ideas','ideaRequests','ideaProposals','ideaMessages']) as names(name)
                         where jsonb_typeof(p_value->names.name) is distinct from 'array'))
     ) then
    raise exception 'Invalid workspace';
  end if;
  if p_expected_revision = 0 then
    insert into public.content_workspace(owner, revision, value)
      values (owner_id, 1, p_value) on conflict do nothing;
  else
    update public.content_workspace set revision = p_expected_revision + 1, value = p_value
      where owner = owner_id and revision = p_expected_revision;
  end if;
  get diagnostics changed = row_count;
  return changed = 1;
end $$;
commit;
