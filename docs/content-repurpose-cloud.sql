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
     or (case when p_value ? 'repurposeSets' then
       case when jsonb_typeof(p_value->'repurposeSets') <> 'array' then true
       else jsonb_array_length(p_value->'repurposeSets') > 1000
         or (select sum(case when jsonb_typeof(s->'attempts') = 'array' then jsonb_array_length(s->'attempts') else 0 end)
               from jsonb_array_elements(p_value->'repurposeSets') s) > 1000
         or exists (select 1 from jsonb_array_elements(p_value->'repurposeSets') s
           where jsonb_typeof(s) <> 'object'
             or jsonb_typeof(s->'id') is distinct from 'string'
             or jsonb_typeof(s->'version') is distinct from 'number'
             or jsonb_typeof(s->'origin') is distinct from 'object'
             or jsonb_typeof(s->'value') is distinct from 'object'
             or (s ? 'attempts') <> (s ? 'assistance')
             or (s ? 'batchId') <> (s ? 'mode')
             or (s ? 'batchId' and (
               jsonb_typeof(s->'batchId') is distinct from 'string'
               or coalesce(s->>'mode','') not in ('manual','assisted')
               or (s->>'mode' = 'assisted') <> (s ? 'assistance')
               or (s->'receipt' <> 'null'::jsonb and (
                 jsonb_typeof(s->'receipt'->'batchOperationId') is distinct from 'string'
                 or jsonb_typeof(s->'receipt'->'batchDigest') is distinct from 'string'
                 or jsonb_typeof(s->'receipt'->'batchVersion') is distinct from 'number'
                 or jsonb_typeof(s->'receipt'->'ordinal') is distinct from 'number'
               ))
             ))
             or case when s ? 'attempts' then
               case when jsonb_typeof(s->'attempts') <> 'array' then true
               else jsonb_typeof(s->'assistance') is distinct from 'object'
                 or jsonb_array_length(s->'attempts') not between (case when s ? 'batchId' then 0 else 1 end) and 1000
                 or exists (select 1 from jsonb_array_elements(s->'attempts') a
                   where (a->>'status' = 'queued' and not (s ? 'batchId'))
                     or (s ? 'batchId' and (
                       jsonb_typeof(a->'batchOperationId') is distinct from 'string'
                       or jsonb_typeof(a->'batchDigest') is distinct from 'string'
                       or jsonb_typeof(a->'batchVersion') is distinct from 'number'
                       or jsonb_typeof(a->'ordinal') is distinct from 'number'
                     )))
                 or not ((s->'assistance') ?& array['candidateId','pendingId','evidence','brand','includeBrief'])
                 or jsonb_typeof(s->'assistance'->'includeBrief') is distinct from 'boolean'
                 or case when jsonb_typeof(s->'assistance'->'evidence') = 'array'
                         then jsonb_array_length(s->'assistance'->'evidence') not between 1 and 100 else true end
                 or exists (
                   select 1 from jsonb_array_elements(s->'attempts') with ordinality as a(item, pos)
                   where jsonb_typeof(item) is distinct from 'object'
                      or not (item ?& array['id','operationId','version','predecessorId','startedAt','finishedAt','status','failure','suggestion','explanation'])
                      or jsonb_typeof(item->'id') is distinct from 'string'
                      or jsonb_typeof(item->'status') is distinct from 'string'
                      or item->>'status' not in ('queued','running','stopped','interrupted','stale','failed','ready')
                      or (item->>'status' in ('queued','running')) <> (item->'finishedAt' = 'null'::jsonb)
                      or (item->>'status' = 'failed') <> (item->'failure' <> 'null'::jsonb)
                      or (item->>'status' = 'ready') <> (item->'suggestion' <> 'null'::jsonb)
                      or (item->>'status' <> 'ready' and (item->>'explanation' <> '' or item ? 'support'))
                      or (item->>'status' in ('queued','running') and (
                        pos <> jsonb_array_length(s->'attempts') or item->'version' <> s->'version'
                        or s->'dismissed' <> 'false'::jsonb or s->'receipt' <> 'null'::jsonb
                        or s->'assistance'->'pendingId' <> 'null'::jsonb))
                 )
               end
             else false end
             or jsonb_typeof(s->'projectId') is distinct from 'string'
             or jsonb_typeof(s->'operationId') is distinct from 'string'
             or jsonb_typeof(s->'creationDigest') is distinct from 'string'
             or jsonb_typeof(s->'context') is distinct from 'object'
             or jsonb_typeof(s->'createdAt') is distinct from 'string'
             or jsonb_typeof(s->'updatedAt') is distinct from 'string'
             or jsonb_typeof(s->'dismissed') is distinct from 'boolean'
             or (s->>'version') !~ '^[1-9][0-9]{0,15}$'
             or (s->>'version')::numeric > 9007199254740991
             or not (s ? 'receipt')
             or (s->'receipt' <> 'null'::jsonb and (
               s->'dismissed' <> 'false'::jsonb
               or jsonb_typeof(s->'receipt'->'operationId') is distinct from 'string'
               or jsonb_typeof(s->'receipt'->'pieceId') is distinct from 'string'
               or jsonb_typeof(s->'receipt'->'revisionId') is distinct from 'string'
               or jsonb_typeof(s->'receipt'->'duplicateIds') is distinct from 'array'
               or s->'receipt'->'version' is distinct from to_jsonb((s->>'version')::numeric - 1)
             )))
         or (select count(distinct s->>'id') from jsonb_array_elements(p_value->'repurposeSets') s)
             <> jsonb_array_length(p_value->'repurposeSets')
       end
     else false end)
     or (case when p_value ? 'repurposeBatches' and jsonb_typeof(p_value->'repurposeBatches') <> 'array' then true
       else (select count(*) from jsonb_array_elements(p_value->'repurposeSets') r where not (r ? 'batchId'))
            + coalesce(jsonb_array_length(p_value->'repurposeBatches'), 0) > 250
         or (select count(distinct b->>'id') from jsonb_array_elements(p_value->'repurposeBatches') b)
             <> jsonb_array_length(p_value->'repurposeBatches')
         or exists (
           select 1 from jsonb_array_elements(p_value->'repurposeBatches') b
           where jsonb_typeof(b->'rowIds') is distinct from 'array'
             or jsonb_typeof(b->'id') is distinct from 'string'
             or jsonb_typeof(b->'projectId') is distinct from 'string'
             or jsonb_typeof(b->'version') is distinct from 'number'
             or (b->>'version') !~ '^[1-9][0-9]{0,15}$'
             or (b->>'version')::numeric > 9007199254740991
             or jsonb_typeof(b->'operationId') is distinct from 'string'
             or jsonb_typeof(b->'creationDigest') is distinct from 'string'
             or jsonb_typeof(b->'includeBrief') is distinct from 'boolean'
             or jsonb_typeof(b->'evidence') is distinct from 'array'
             or (select count(*) from jsonb_array_elements(p_value->'repurposeSets') r
                 where r->>'batchId' = b->>'id' and r->'attempts'->-1->>'status' = 'running') > 1
             or not (b ?& array['projectId','operationId','creationDigest','version','evidence','includeBrief','brand'])
             or jsonb_array_length(b->'rowIds') not between 1 and 4
             or (select count(distinct k) from jsonb_array_elements_text(b->'rowIds') k) <> jsonb_array_length(b->'rowIds')
             or exists (
               select 1 from jsonb_array_elements_text(b->'rowIds') k
               where not exists (select 1 from jsonb_array_elements(p_value->'repurposeSets') r
                 where r->>'id' = k and r->>'batchId' = b->>'id' and r->>'projectId' = b->>'projectId')
             )
         )
         or exists (
           select 1 from jsonb_array_elements(p_value->'repurposeSets') r
           where r ? 'batchId' and not exists (
             select 1 from jsonb_array_elements(p_value->'repurposeBatches') b
             where b->>'id' = r->>'batchId' and (b->'rowIds') ? (r->>'id')
               and (r->>'mode' = 'manual' or (
                 r->'assistance'->'evidence' = b->'evidence' and jsonb_array_length(b->'evidence') > 0
                 and r->'assistance'->'brand' = b->'brand' and r->'assistance'->'includeBrief' = b->'includeBrief'))
               and not exists (select 1 from jsonb_array_elements(p_value->'repurposeSets') sibling
                 where sibling->>'batchId' = b->>'id' and (sibling->'origin' <> r->'origin' or sibling->'context' <> r->'context'))
           )
         )
       end)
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
           + (p_value ? 'collections')::integer + (p_value ? 'highlights')::integer + (p_value ? 'repurposeSets')::integer + (p_value ? 'repurposeBatches')::integer)
         and not (p_value ?| array['ideas','ideaRequests','ideaProposals','ideaMessages']))
       or ((select count(*) from jsonb_object_keys(p_value)) = (21 + (p_value ? 'calendar')::integer + (p_value ? 'chat')::integer
           + (p_value ? 'collections')::integer + (p_value ? 'highlights')::integer + (p_value ? 'repurposeSets')::integer + (p_value ? 'repurposeBatches')::integer)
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
      where owner = owner_id and revision = p_expected_revision
        and not exists (
          select 1 from jsonb_array_elements(value->'repurposeBatches') prior
          where not exists (
            select 1 from jsonb_array_elements(p_value->'repurposeBatches') incoming
            where incoming = prior or (
              (incoming - array['version','rowIds']) = (prior - array['version','rowIds'])
              and incoming->'version' = to_jsonb((prior->>'version')::bigint + 1)
              and (incoming->'rowIds') @> (prior->'rowIds')
            )
          )
        )
        -- A pre-upgrade writer cannot drop a set or replace a terminal receipt.
        and (not (value ? 'repurposeSets') or (
          p_value ? 'repurposeSets' and not exists (
            select 1 from jsonb_array_elements(value->'repurposeSets') prior
            where not exists (
              select 1 from jsonb_array_elements(p_value->'repurposeSets') incoming
              where incoming = prior or (
                prior->'receipt' = 'null'::jsonb and prior->'dismissed' = 'false'::jsonb
                and (incoming->'version' = to_jsonb((prior->>'version')::bigint + 1)
                  or (prior->'attempts'->-1->>'status' = 'queued'
                    and incoming = jsonb_set(prior, '{attempts,-1,status}', '"running"')))
                and ((incoming->'receipt' = 'null'::jsonb and incoming->'dismissed' = 'false'::jsonb)
                     or incoming->'value' = prior->'value')
                and (incoming - array['version','updatedAt','value','receipt','dismissed','assistance','attempts'])
                  = (prior - array['version','updatedAt','value','receipt','dismissed','assistance','attempts'])
                and (incoming ? 'assistance') = (prior ? 'assistance')
                and (not (prior ? 'assistance') or (
                  -- Keep the confirmed input and every terminal suggestion immutable.
                  ((jsonb_array_length(prior->'attempts') = 0 and jsonb_array_length(incoming->'attempts') = 0)
                   or (((incoming->'value') - array['name','body']) = ((prior->'value') - array['name','body'])
                       and incoming->'value'->'body'->'channel' = prior->'value'->'body'->'channel'))
                  and ((incoming->'assistance') - array['candidateId','pendingId'])
                    = ((prior->'assistance') - array['candidateId','pendingId'])
                  and jsonb_array_length(incoming->'attempts') - jsonb_array_length(prior->'attempts') between 0 and 1
                  and not exists (
                    select 1 from jsonb_array_elements(prior->'attempts') with ordinality as old(item, pos)
                    where case when old.item->>'status' in ('running','queued') then
                      (old.item - array['status','finishedAt','failure','suggestion','explanation','support'])
                        is distinct from ((incoming->'attempts'->(old.pos::integer - 1))
                          - array['status','finishedAt','failure','suggestion','explanation','support'])
                    else old.item is distinct from incoming->'attempts'->(old.pos::integer - 1) end
                  )
                ))
              )
            )
          )
        ));
  end if;
  get diagnostics changed = row_count;
  return changed = 1;
end $$;
commit;
