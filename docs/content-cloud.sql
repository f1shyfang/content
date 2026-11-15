-- Deployment draft. Review and apply to the intended project only.
begin;
create schema if not exists content_private;
revoke all on schema content_private from public, anon, authenticated;
grant usage on schema content_private to authenticated;
create table public.content_workspace (
  owner uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null check (revision between 1 and 9007199254740991),
  value jsonb not null check (octet_length(value::text) <= 4194304),
  check (jsonb_typeof(value) = 'object' and value->>'schemaVersion' = '1' and value->>'revision' = revision::text)
);
alter table public.content_workspace enable row level security;
create policy content_select on public.content_workspace for select to authenticated using (owner = auth.uid());
revoke all on public.content_workspace from public, anon, authenticated;
grant select on public.content_workspace to authenticated;
create function content_private.save_workspace(p_value jsonb, p_expected_revision bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare changed integer; owner_id uuid := auth.uid();
begin
  if owner_id is null or p_expected_revision is null or p_expected_revision < 0 or p_expected_revision >= 9007199254740991
     or p_value is null or jsonb_typeof(p_value) <> 'object' or p_value->>'schemaVersion' is distinct from '1'
     or p_value->>'revision' is distinct from (p_expected_revision + 1)::text
     or octet_length(p_value::text) > 4194304
     or jsonb_typeof(p_value->'brand') is distinct from 'object'
     or (select count(*) from jsonb_object_keys(p_value)) <> 17
     or exists (select 1 from unnest(array['projects','sources','sourceRevisions','briefs','pieces','pieceRevisions','reviews','approvals','publications','learnings','requests','proposals','messages','deliveries']) as names(name)
                where jsonb_typeof(p_value->names.name) is distinct from 'array') then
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
revoke all on function content_private.save_workspace(jsonb, bigint) from public, anon, authenticated;
grant execute on function content_private.save_workspace(jsonb, bigint) to authenticated;
create function public.content_save_workspace(p_value jsonb, p_expected_revision bigint) returns boolean
language sql security invoker set search_path = '' as $$
  select content_private.save_workspace(p_value, p_expected_revision)
$$;
revoke all on function public.content_save_workspace(jsonb, bigint) from public, anon, authenticated;
grant execute on function public.content_save_workspace(jsonb, bigint) to authenticated;
commit;
