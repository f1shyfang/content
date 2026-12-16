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
     or (case when p_value ? 'writingSettings' or p_value ? 'writingPreferences' then
       case when jsonb_typeof(p_value->'writingSettings') is distinct from 'array'
              or jsonb_typeof(coalesce(p_value->'writingPreferences','[]')) <> 'array' then true
       else jsonb_array_length(p_value->'writingSettings') > 100
         or jsonb_array_length(p_value->'writingPreferences') > 300
         or exists (
           select 1 from jsonb_array_elements(p_value->'writingSettings') s
           where jsonb_typeof(s->'projectId') is distinct from 'string'
              or jsonb_typeof(s->'enabled') is distinct from 'boolean'
              or jsonb_typeof(s->'version') is distinct from 'number'
              or (s->>'version') !~ '^[1-9][0-9]{0,15}$'
              or s - array['projectId','enabled','version'] <> '{}'::jsonb
              or not exists (select 1 from jsonb_array_elements(p_value->'projects') p where p->'id' = s->'projectId'))
         or exists (select 1 from jsonb_array_elements(p_value->'writingSettings') s group by s->'projectId' having count(*) > 1)
         or exists (
           select 1 from jsonb_array_elements(p_value->'writingPreferences') pref
           where not (pref ?& array['id','projectId','version','category','scope','active','instruction','origin','createdAt','updatedAt'])
              or pref - array['id','projectId','version','category','scope','active','instruction','origin','createdAt','updatedAt','example','patternExamples'] <> '{}'::jsonb
              or jsonb_typeof(pref->'id') is distinct from 'string'
              or jsonb_typeof(pref->'version') is distinct from 'number'
              or (pref->>'version') !~ '^[1-9][0-9]{0,15}$'
              or jsonb_typeof(pref->'active') is distinct from 'boolean'
              or jsonb_typeof(pref->'instruction') is distinct from 'string'
              or char_length(btrim(pref->>'instruction')) not between 1 and 240
              or (pref->>'instruction') ~ '[[:cntrl:]]'
              or coalesce(pref->>'category','') not in ('opening','structure','language','formatting','ending','words')
              or coalesce(pref->>'scope','') not in ('both','linkedin','x')
              or coalesce(pref->>'origin','') not in ('manual','edit','passage','pattern')
              or case when pref->>'origin' = 'pattern' then
                   case when jsonb_typeof(pref->'patternExamples') is distinct from 'array' or pref ? 'example' then true
                   else jsonb_array_length(pref->'patternExamples') not between 2 and 10
                     or exists (select 1 from jsonb_array_elements(pref->'patternExamples') e
                       where not (e ?& array['pieceId','revisionId','approvalId','proposalId'])
                          or e - array['pieceId','revisionId','approvalId','proposalId'] <> '{}'::jsonb
                          or jsonb_typeof(e->'pieceId') <> 'string' or jsonb_typeof(e->'revisionId') <> 'string'
                          or not ((jsonb_typeof(e->'approvalId') = 'string' and e->'proposalId' = 'null')
                               or (jsonb_typeof(e->'proposalId') = 'string' and e->'approvalId' = 'null'))
                          or not exists (select 1 from jsonb_array_elements(p_value->'pieces') pc
                            where pc->'id' = e->'pieceId' and pc->'projectId' = pref->'projectId')
                          or not exists (select 1 from jsonb_array_elements(p_value->'pieceRevisions') r
                            where r->'id' = e->'revisionId' and r->'pieceId' = e->'pieceId')
                          or case when e->'approvalId' <> 'null' then not exists (
                            select 1 from jsonb_array_elements(p_value->'approvals') a where a->'id' = e->'approvalId'
                              and a->'pieceId' = e->'pieceId' and a->'revisionId' = e->'revisionId')
                          else not exists (select 1 from jsonb_array_elements(p_value->'proposals') a
                            where a->'id' = e->'proposalId' and a->>'status' = 'applied'
                              and a->'appliedId' = e->'pieceId' and a->'resultingRevisionId' = e->'revisionId') end)
                     or exists (select 1 from jsonb_array_elements(pref->'patternExamples') e group by e->'pieceId' having count(*) > 1)
                   end
                 else pref ? 'patternExamples' end
              or not exists (select 1 from jsonb_array_elements(p_value->'writingSettings') s where s->'projectId' = pref->'projectId'))
         or exists (select 1 from jsonb_array_elements(p_value->'writingPreferences') p group by p->'id' having count(*) > 1)
         or exists (select 1 from jsonb_array_elements(p_value->'writingPreferences') p group by p->'projectId' having count(*) > 30)
         or exists (select 1 from jsonb_array_elements(p_value->'writingPreferences') p where p->'active' = 'true'
           group by p->'projectId',p->'category',p->'scope' having count(*) > 1)
       end
     else false end)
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
                      -- Memory is a bounded ordered list of identities. Historical IDs
                      -- survive forgetting, but instruction bodies never belong here.
                      or item - array['id','operationId','version','predecessorId','startedAt','finishedAt','status','failure','suggestion','explanation','support','batchOperationId','batchDigest','batchVersion','ordinal','writingRefs','writingRevoked'] <> '{}'::jsonb
                      or (item ? 'writingRevoked' and (item->'writingRevoked' <> 'true'::jsonb
                          or item->>'status' <> 'stale' or not (item ? 'writingRefs')))
                      or case when item ? 'writingRefs' then
                        case when jsonb_typeof(item->'writingRefs') <> 'array' then true else
                          jsonb_array_length(item->'writingRefs') not between 1 and 6
                          or exists (select 1 from jsonb_array_elements(item->'writingRefs') ref
                            where jsonb_typeof(ref->'id') is distinct from 'string'
                              or (ref->>'id') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                              or jsonb_typeof(ref->'version') is distinct from 'number'
                              or (ref->>'version') !~ '^[1-9][0-9]{0,15}$'
                              or (ref->>'version')::numeric > 9007199254740991
                              or ref - array['id','version'] <> '{}'::jsonb)
                          or exists (select 1 from jsonb_array_elements(item->'writingRefs') ref
                            group by ref->'id' having count(*) > 1)
                        end
                      else false end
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
           + (p_value ? 'collections')::integer + (p_value ? 'highlights')::integer + (p_value ? 'repurposeSets')::integer + (p_value ? 'repurposeBatches')::integer
           + (p_value ? 'writingSettings')::integer + (p_value ? 'writingPreferences')::integer)
         and not (p_value ?| array['ideas','ideaRequests','ideaProposals','ideaMessages']))
       or ((select count(*) from jsonb_object_keys(p_value)) = (21 + (p_value ? 'calendar')::integer + (p_value ? 'chat')::integer
           + (p_value ? 'collections')::integer + (p_value ? 'highlights')::integer + (p_value ? 'repurposeSets')::integer + (p_value ? 'repurposeBatches')::integer
           + (p_value ? 'writingSettings')::integer + (p_value ? 'writingPreferences')::integer)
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
        -- Even a cleared project retains a version. A mixed-version writer must
        -- preserve each project's records or advance its settings in the same CAS.
        and not exists (
          select 1 from jsonb_array_elements(value->'writingSettings') prior
          where not exists (
            select 1 from jsonb_array_elements(p_value->'writingSettings') incoming
            where incoming->'projectId' = prior->'projectId' and (
              (incoming->>'version')::bigint = (prior->>'version')::bigint + 1
              or (incoming = prior and
                (select jsonb_agg(p order by p->>'id') from jsonb_array_elements(content_workspace.value->'writingPreferences') p
                  where p->'projectId' = prior->'projectId') is not distinct from
                (select jsonb_agg(p order by p->>'id') from jsonb_array_elements(p_value->'writingPreferences') p
                  where p->'projectId' = prior->'projectId'))
            )))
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
                      (old.item - array['status','finishedAt','failure','suggestion','explanation','support','writingRevoked'])
                        is distinct from ((incoming->'attempts'->(old.pos::integer - 1))
                          - array['status','finishedAt','failure','suggestion','explanation','support','writingRevoked'])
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
