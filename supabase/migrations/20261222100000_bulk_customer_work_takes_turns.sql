begin;
-- Work that creates or changes many customers in one company.
--
-- 1. Two of them at the same moment could create the same customer twice, or
--    wait for each other until one import was marked as failed. They now take
--    turns, one company at a time. Other companies are not affected.
-- 2. The API stops a signed-in call after eight seconds. An import of more than
--    about a thousand rows never finished, although the app accepted it. The
--    work is made faster, and these calls get a longer limit.
create or replace function private.wait_for_customer_batch_turn(p_tenant uuid)
 returns void
 language plpgsql
 security definer
 set search_path to ''
 set lock_timeout to '20s'
as $function$
begin
  if p_tenant is null then return; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text||':customer-batch',0));
exception when lock_not_available then
  raise exception 'customer_batch_busy' using errcode='55P03';
end $function$;
revoke all on function private.wait_for_customer_batch_turn(uuid) from public,anon,authenticated,service_role;

create or replace function private.tenant_import_settings(p_tenant uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select jsonb_build_object('provider_id',p.id,'account_id',a.id,'permission_id',m.id)
  from public.data_providers p
  join public.provider_accounts a on a.tenant_id=p.tenant_id and a.data_provider_id=p.id and a.name='Tenant imports'
  join public.provider_permissions m on m.tenant_id=p.tenant_id and m.data_provider_id=p.id and m.provider_account_id=a.id
    and m.permission_name='Tenant-owned import data' and m.status='active'
  where p.tenant_id=p_tenant and p.provider='tenant_import' and p.name='Tenant imports' and p.status='active' and p.source_class='tenant_import'
    and exists(select 1 from public.provider_account_tenants t where t.provider_account_id=a.id and t.tenant_id=p_tenant)
    and (select count(*) from public.provider_field_permissions f where f.permission_id=m.id
      and f.entity_type in ('organization','person') and f.field_key in ('canonical_name','organization_number','email','phone_e164','city','county','industry','sni_code')
      and f.may_fetch and f.may_store and f.may_display and f.may_filter and not f.may_export and f.retention_days=365)=16
    and (select count(*) from public.provider_freshness_policies f where f.data_provider_id=p.id and f.field_key is null
      and f.entity_type in ('organization','person') and f.ttl_days=20 and f.active)=2
$function$;
revoke all on function private.tenant_import_settings(uuid) from public,anon,authenticated,service_role;

-- Only tables without numbers are measured, and never one that somebody else is
-- measuring: then this one goes on without waiting.
create or replace function private.measure_new_customer_tables()
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_table regclass;
begin
  for v_table in select c.oid::regclass from pg_catalog.pg_class c
    where c.reltuples<200 and c.oid=any(array[
      'public.customers','public.contact_people','public.customer_list_members','public.customer_list_contact_candidates',
      'public.master_entities','public.source_entities','public.entity_source_links','public.source_facts','public.field_values',
      'public.field_freshness','public.entity_freshness','public.tenant_entities','public.data_quality_scores'
    ]::regclass[])
  loop execute 'analyze (skip_locked) '||v_table::text; end loop;
end $function$;
revoke all on function private.measure_new_customer_tables() from public,anon,authenticated,service_role;

do $patch$
declare
  v_patch record;
  v_definition text;
begin
  for v_patch in select * from (values
    -- The turn comes before every row lock, so nobody waits for it while holding
    -- something the one in front needs. Those without permission do not queue.
    ('public.process_import_run(uuid)',
     E'begin\n  select tenant_id,status,name,source_type,',
     E'begin\n  if public.has_current_role(array[''owner'',''admin'',''team_lead'',''backoffice'']) then perform private.wait_for_customer_batch_turn(public.current_tenant_id()); end if;\n  select tenant_id,status,name,source_type,'),
    -- Same comparison as the index and the other flows: an address is the same
    -- address whatever the letter case.
    ('public.process_import_run(uuid)',
     'c.email::text=lower(v_data->>''email'')',
     'c.email=(v_data->>''email'')::citext'),
    -- The database keeps the plans it made while a table was empty, so the first
    -- import read whole tables for every row. It is given real numbers early on.
    ('public.process_import_run(uuid)',
     E'  v_processing boolean:=false;',
     E'  v_seen integer:=0;\n  v_processing boolean:=false;'),
    ('public.process_import_run(uuid)',
     E'    v_started:=clock_timestamp();\n',
     E'    v_started:=clock_timestamp();\n    v_seen:=v_seen+1;\n    if v_seen=200 then perform private.measure_new_customer_tables(); end if;\n'),
    ('public.rollback_import_run(uuid)',
     E'raise exception ''admin_required''; end if;\n',
     E'raise exception ''admin_required''; end if;\n  perform private.wait_for_customer_batch_turn(v_tenant);\n'),
    ('public.allocate_platform_list_to_tenant(uuid,uuid,text,integer,jsonb,text,timestamptz,timestamptz)',
     E'  select * into v_list from public.platform_lists where id=p_platform_list_id for update;\n',
     E'  perform private.wait_for_customer_batch_turn(p_tenant_id);\n  select * into v_list from public.platform_lists where id=p_platform_list_id for update;\n'),
    ('public.materialize_segment_to_customer_list(uuid,uuid)',
     E'raise exception ''list_manage_permission_required''; end if;\n',
     E'raise exception ''list_manage_permission_required''; end if;\n  perform private.wait_for_customer_batch_turn(v_tenant);\n'),
    ('public.materialize_segment_to_campaign_internal(uuid,uuid,uuid)',
     E'raise exception ''campaign_not_found''; end if;\n',
     E'raise exception ''campaign_not_found''; end if;\n  perform private.wait_for_customer_batch_turn(s.tenant_id);\n'),
    -- The settings for imports were written again for every row: twenty writes
    -- to the same rows, slower and slower. They are written when one is missing.
    ('public.ensure_tenant_import_provider(uuid)',
     E'raise exception ''tenant_mismatch''; end if;\n',
     E'raise exception ''tenant_mismatch''; end if;\n  if private.tenant_import_settings(p_tenant_id) is not null then return private.tenant_import_settings(p_tenant_id); end if;\n'),
    -- Checks that the company is the caller's own, once and not for every row.
    ('public.process_import_run(uuid)',
     E'  v_processing:=true;\n',
     E'  v_processing:=true;\n  perform public.ensure_tenant_import_provider(v_tenant);\n'),
    -- An import with warnings is finished too.
    ('public.parsehub_command(uuid,text,integer,text,text,jsonb)',
     'i.status not in (''completed'',''preview_ready''',
     'i.status not in (''completed'',''completed_with_warnings'',''preview_ready'''),
    -- The same order as when a person carries out the import: the turn first,
    -- then the import. One that a person already carried out is finished.
    ('public.parsehub_command(uuid,text,integer,text,text,jsonb)',
     E' if v.import_run_id is not null then\n   select * into i',
     E' if p_operation=''commit'' then perform private.wait_for_customer_batch_turn(v.tenant_id); end if;\n if v.import_run_id is not null then\n   select * into i'),
    ('public.parsehub_command(uuid,text,integer,text,text,jsonb)',
     E'   r:=public.process_parsehub_import_run(v.id);\n',
     E'   if i.status not in (''completed'',''completed_with_warnings'') then r:=public.process_parsehub_import_run(v.id); end if;\n')
  ) as p(signature,old_text,new_text) loop
    v_definition:=pg_get_functiondef(v_patch.signature::regprocedure);
    if (length(v_definition)-length(replace(v_definition,v_patch.old_text,'')))<>length(v_patch.old_text) then
      raise exception 'patch_anchor_not_unique:%:%',v_patch.signature,left(v_patch.old_text,60);
    end if;
    execute replace(v_definition,v_patch.old_text,v_patch.new_text);
  end loop;
end $patch$;

create or replace function public.sync_tenant_import_to_directory(p_tenant_id uuid, p_import_run_id uuid, p_import_row_id bigint, p_customer_id uuid, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare cfg jsonb; v_provider uuid; v_account uuid; v_permission uuid; v_entity public.master_entities%rowtype; v_source public.source_entities%rowtype;
  v_type public.directory_entity_type; v_external text; v_fresh timestamptz:=now()+interval '20 days';
begin
  cfg:=coalesce(private.tenant_import_settings(p_tenant_id),public.ensure_tenant_import_provider(p_tenant_id));
  v_provider:=(cfg->>'provider_id')::uuid; v_account:=(cfg->>'account_id')::uuid; v_permission:=(cfg->>'permission_id')::uuid;
  v_type:=case when p_data->>'customer_type'='person' then 'person'::public.directory_entity_type else 'organization'::public.directory_entity_type end;
  v_external:=p_import_run_id::text||':'||p_import_row_id::text;

  select * into v_entity from public.master_entities me where me.owner_tenant_id=p_tenant_id and me.merged_into_id is null and (
    (nullif(p_data->>'organization_number','') is not null and me.organization_number=p_data->>'organization_number') or
    (nullif(p_data->>'phone_e164','') is not null and me.phone_e164=p_data->>'phone_e164') or
    (nullif(p_data->>'email','') is not null and me.email=(p_data->>'email')::citext)
  ) order by case when me.organization_number=p_data->>'organization_number' then 1 when me.phone_e164=p_data->>'phone_e164' then 2 else 3 end limit 1 for update;

  if not found then
    insert into public.master_entities(entity_type,cache_scope,owner_tenant_id,license_tenant_id,data_provider_id,provider_account_id,permission_id,canonical_name,organization_number,external_primary_id,country_code)
    values(v_type,'tenant',p_tenant_id,p_tenant_id,v_provider,v_account,v_permission,coalesce(nullif(p_data->>'display_name',''),v_external),nullif(p_data->>'organization_number',''),v_external,'SE')
    returning * into v_entity;
  end if;

  insert into public.source_entities(owner_tenant_id,data_provider_id,provider_account_id,permission_id,entity_type,external_identifier,last_seen_at,metadata)
  values(p_tenant_id,v_provider,v_account,v_permission,v_type,v_external,now(),jsonb_build_object('import_run_id',p_import_run_id,'import_row_id',p_import_row_id))
  on conflict(data_provider_id,provider_account_id,entity_type,external_identifier) do update set last_seen_at=now(),removed_at=null,metadata=excluded.metadata returning * into v_source;
  insert into public.entity_source_links(master_entity_id,source_entity_id,match_method,confidence,manually_verified)
  values(v_entity.id,v_source.id,'tenant_import',.9,false)
  on conflict(master_entity_id,source_entity_id) do update set confidence=greatest(public.entity_source_links.confidence,excluded.confidence);

  -- One statement for all fields of the row, not three for each field.
  with field as (
    select e.key,e.value from jsonb_each(jsonb_build_object(
      'canonical_name',p_data->'display_name','organization_number',p_data->'organization_number','email',p_data->'email','phone_e164',p_data->'phone_e164',
      'city',p_data->'city','county',p_data->'county','industry',p_data->'industry','sni_code',p_data->'sni_code'
    )) e where e.value<>'null'::jsonb and trim(both '"' from e.value::text)<>''
  ), fact as (
    insert into public.source_facts(source_entity_id,field_key,field_value,value_hash,fetched_at,last_seen_at,verified_at,confidence,permission_id)
    select v_source.id,f.key,f.value,md5(f.value::text),now(),now(),now(),.9,v_permission from field f
    on conflict(source_entity_id,field_key,value_hash) do update set last_seen_at=now(),verified_at=now(),removed_at=null
    returning id,field_key,field_value
  ), chosen as (
    insert into public.field_values(master_entity_id,field_key,field_value,selected_source_fact_id,source_priority,confidence,verified_at,fresh_until)
    select v_entity.id,f.field_key,f.field_value,f.id,public.source_priority_for(p_tenant_id,f.field_key,'tenant_import'),.9,now(),v_fresh from fact f
    on conflict(master_entity_id,field_key) do update set
      field_value=case when public.field_values.manually_verified or public.field_values.source_priority<excluded.source_priority then public.field_values.field_value else excluded.field_value end,
      selected_source_fact_id=case when public.field_values.manually_verified or public.field_values.source_priority<excluded.source_priority then public.field_values.selected_source_fact_id else excluded.selected_source_fact_id end,
      source_priority=least(public.field_values.source_priority,excluded.source_priority),confidence=greatest(public.field_values.confidence,excluded.confidence),verified_at=now(),fresh_until=excluded.fresh_until,updated_at=now()
    returning field_key
  )
  insert into public.field_freshness(master_entity_id,field_key,verified_at,fresh_until,next_refresh_at,state,updated_at)
  select v_entity.id,c.field_key,now(),v_fresh,v_fresh,'fresh',now() from chosen c
  on conflict(master_entity_id,field_key) do update set verified_at=now(),fresh_until=excluded.fresh_until,next_refresh_at=excluded.next_refresh_at,state='fresh',updated_at=now();

  perform public.rebuild_master_entity(v_entity.id);
  update public.master_entities set enriched_at=now(),fresh_until=v_fresh,next_refresh_at=v_fresh,updated_at=now() where id=v_entity.id;
  insert into public.entity_freshness(master_entity_id,state,enriched_at,fresh_until,next_refresh_at,last_refresh_completed_at,updated_at)
  values(v_entity.id,'fresh',now(),v_fresh,v_fresh,now(),now()) on conflict(master_entity_id) do update set state='fresh',enriched_at=now(),fresh_until=excluded.fresh_until,next_refresh_at=excluded.next_refresh_at,last_refresh_completed_at=now(),updated_at=now();
  insert into public.tenant_entities(tenant_id,master_entity_id,customer_id,relationship,source,created_by)
  values(p_tenant_id,v_entity.id,p_customer_id,'prospect','tenant_import',auth.uid())
  on conflict(tenant_id,master_entity_id) do update set customer_id=excluded.customer_id,source='tenant_import',updated_at=now();
  return v_entity.id;
end $function$;

-- Sixty seconds is the longest the API allows. The function's own setting
-- replaces the caller's eight.
alter function public.process_import_run(uuid) set statement_timeout to '55s';
alter function public.rollback_import_run(uuid) set statement_timeout to '55s';
alter function public.parsehub_command(uuid,text,integer,text,text,jsonb) set statement_timeout to '55s';
alter function public.allocate_platform_list_to_tenant(uuid,uuid,text,integer,jsonb,text,timestamptz,timestamptz) set statement_timeout to '55s';
alter function public.materialize_segment_to_customer_list(uuid,uuid) set statement_timeout to '55s';
alter function public.materialize_segment_to_campaign(uuid,uuid,uuid) set statement_timeout to '55s';
alter function public.materialize_segment_to_campaign_for_tenant(uuid,uuid,uuid,uuid) set statement_timeout to '55s';

-- Every imported row looked these up without an index.
create index if not exists contact_people_tenant_customer_idx on public.contact_people(tenant_id,customer_id);
create index if not exists customers_tenant_email_idx on public.customers(tenant_id,email) where email is not null;
create index if not exists customers_tenant_source_idx on public.customers(tenant_id,source_provider,source_external_id) where source_external_id is not null;
create index if not exists master_entities_owner_org_idx on public.master_entities(owner_tenant_id,organization_number) where organization_number is not null;
create index if not exists master_entities_owner_phone_idx on public.master_entities(owner_tenant_id,phone_e164) where phone_e164 is not null;
create index if not exists master_entities_owner_email_idx on public.master_entities(owner_tenant_id,email) where email is not null;
commit;