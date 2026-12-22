begin;
-- 1. Callbacks ---------------------------------------------------------------
-- A callback for "the whole team" got its team from the customer. A customer
-- without a team gave a callback nobody but the administrators could see.
create function private.fill_callback_team() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_owner uuid:=coalesce(new.created_by,auth.uid());
begin
  select t.id into new.assigned_team_id
  from public.teams t
  left join public.team_members tm on tm.tenant_id=t.tenant_id and tm.team_id=t.id and tm.user_id=v_owner and not tm.assignment_paused
  left join public.tenant_memberships m on m.tenant_id=t.tenant_id and m.user_id=v_owner and m.status='active'
  where t.tenant_id=new.tenant_id and t.status='active' and (tm.user_id is not null or t.is_default)
  order by (tm.user_id is not null) desc,(t.id=m.primary_team_id) desc nulls last,t.is_default desc,t.created_at
  limit 1;
  if new.assigned_team_id is null then raise exception 'callback_team_required'; end if;
  return new;
end $$;
revoke all on function private.fill_callback_team() from public,anon,authenticated;
create trigger activities_fill_callback_team before insert on public.activities for each row
  when (new.type='callback' and new.callback_scope='global' and new.assigned_team_id is null and new.list_id is null)
  execute function private.fill_callback_team();

-- The open ones that were lost come back to the team of the person who booked them.
update public.activities a set assigned_team_id=(
  select t.id from public.teams t
  left join public.team_members tm on tm.tenant_id=t.tenant_id and tm.team_id=t.id and tm.user_id=a.created_by and not tm.assignment_paused
  left join public.tenant_memberships m on m.tenant_id=t.tenant_id and m.user_id=a.created_by and m.status='active'
  where t.tenant_id=a.tenant_id and t.status='active' and (tm.user_id is not null or t.is_default)
  order by (tm.user_id is not null) desc,(t.id=m.primary_team_id) desc nulls last,t.is_default desc,t.created_at
  limit 1)
where a.type='callback' and a.callback_scope='global' and a.assigned_team_id is null and a.list_id is null and a.status in ('open','in_progress');

-- An open callback now shows its customer (below), so who holds one, and for
-- which customer, may only be decided by the callback functions.
create function private.guard_callback_write() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
  if current_user in ('authenticated','anon') then raise exception 'callback_requires_function'; end if;
  return new;
end $$;
revoke all on function private.guard_callback_write() from public,anon,authenticated;
create trigger activities_guard_callback_insert before insert on public.activities for each row
  when (new.type='callback') execute function private.guard_callback_write();
create trigger activities_guard_callback_update before update on public.activities for each row
  when (new.type='callback' or old.type='callback') execute function private.guard_callback_write();

-- Whoever holds an open callback sees the customer until it is done. The
-- customer keeps its seller. Callbacks in a call list follow the list instead.
create function private.my_callback_customer_ids() returns setof uuid
language sql stable security definer set search_path=public,pg_temp as $$
  select a.customer_id from public.activities a
  where a.tenant_id=public.current_tenant_id() and a.type='callback' and a.status in ('open','in_progress')
    and a.customer_id is not null and a.list_id is null
    and (a.assigned_user_id=auth.uid()
      or (a.callback_scope='global' and a.assigned_team_id in (select private.my_team_ids())))
$$;
revoke all on function private.my_callback_customer_ids() from public,anon,authenticated;
grant execute on function private.my_callback_customer_ids() to authenticated;

alter policy customers_visible_select on public.customers using (
  tenant_id=(select public.current_tenant_id()) and (
    (select public.has_current_role(array['owner','admin','backoffice','quality','contract_manager','finance','viewer']))
    or ((select public.current_membership_role()) is not null and (
      assigned_user_id=(select auth.uid())
      or created_by=(select auth.uid())
      or assigned_team_id in (select private.my_team_ids())
      or id in (select private.my_list_customer_ids())
      or id in (select private.my_callback_customer_ids())
    ))
  )
);

create or replace function public.can_access_customer_row(p_customer_id uuid,p_tenant_id uuid,p_assigned_user_id uuid,p_created_by uuid,p_assigned_team_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(
    select 1
    from public.tenant_memberships m
    where m.tenant_id=p_tenant_id
      and m.user_id=auth.uid()
      and m.status='active'
      and p_tenant_id=public.current_tenant_id()
      and (
        m.role in ('owner','admin','backoffice','quality','contract_manager','finance','viewer')
        or p_assigned_user_id=auth.uid()
        or p_created_by=auth.uid()
        or (p_assigned_team_id is not null and public.can_operate_in_team(p_assigned_team_id,auth.uid()))
        or exists(
          select 1 from public.customer_list_members lm
          where lm.tenant_id=p_tenant_id
            and lm.customer_id=p_customer_id
            and public.can_work_customer_list(lm.list_id)
        )
        or exists(
          select 1 from public.activities a
          where a.tenant_id=p_tenant_id and a.customer_id=p_customer_id and a.type='callback'
            and a.status in ('open','in_progress') and a.list_id is null
            and (a.assigned_user_id=auth.uid()
              or (a.callback_scope='global' and a.assigned_team_id is not null and public.can_operate_in_team(a.assigned_team_id,auth.uid())))
        )
      )
  )
$$;
create index activities_open_callback_customer_idx on public.activities(tenant_id,customer_id)
  where type='callback' and status in ('open','in_progress');

-- A callback from a call list handed to someone outside the list could neither
-- be opened nor called.
create or replace function public.reassign_customer_callback(p_activity_id uuid,p_user_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_tenant uuid:=public.current_tenant_id(); v_user uuid:=auth.uid(); v_activity public.activities%rowtype;
begin
  select * into v_activity from public.activities where tenant_id=v_tenant and id=p_activity_id and type='callback' for update;
  if not found then raise exception 'callback_not_found'; end if;
  if not public.is_tenant_admin(v_tenant) and not (v_activity.list_id is not null and public.can_manage_customer_list(v_activity.list_id)) and not (
    public.has_current_role(array['team_lead']) and v_activity.assigned_team_id is not null and exists(
      select 1 from public.team_members where tenant_id=v_tenant and team_id=v_activity.assigned_team_id and user_id=v_user and role='manager'
    )
  ) then raise exception 'callback_reassign_permission_required'; end if;
  if not exists(select 1 from public.tenant_memberships where tenant_id=v_tenant and user_id=p_user_id and status='active') then raise exception 'callback_assignee_not_active'; end if;
  if v_activity.assigned_team_id is not null and not exists(select 1 from public.team_members where tenant_id=v_tenant and team_id=v_activity.assigned_team_id and user_id=p_user_id) then raise exception 'callback_assignee_not_in_team'; end if;
  if v_activity.list_id is not null and not exists(
    select 1 from public.tenant_memberships where tenant_id=v_tenant and user_id=p_user_id and status='active' and role in ('owner','admin')
  ) and not exists(
    select 1 from public.customer_list_seller_assignments where tenant_id=v_tenant and list_id=v_activity.list_id and user_id=p_user_id and status='active'
  ) and not exists(
    select 1 from public.customer_lists l
    join public.team_members tm on tm.tenant_id=l.tenant_id and tm.user_id=p_user_id
    where l.tenant_id=v_tenant and l.id=v_activity.list_id and (
      tm.team_id=l.team_id
      or exists(select 1 from public.customer_list_team_shares s where s.tenant_id=l.tenant_id and s.list_id=l.id and s.team_id=tm.team_id)
      or exists(select 1 from public.campaign_teams ct where ct.tenant_id=l.tenant_id and ct.campaign_id=l.campaign_id and ct.team_id=tm.team_id)
    )
  ) then raise exception 'callback_assignee_not_on_list'; end if;
  update public.activities set callback_scope='personal',assigned_user_id=p_user_id,status='open',claimed_by=null,claim_expires_at=null
    where tenant_id=v_tenant and id=p_activity_id and status in ('open','in_progress');
  if not found then raise exception 'callback_not_open'; end if;
end $$;

-- 2. Switches ----------------------------------------------------------------
-- How the customer may answer a contract is read when it is sent, but the two
-- switches for it were refused as unknown.
create or replace function public.set_tenant_feature(p_feature_key text,p_enabled boolean,p_configuration jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_user uuid := auth.uid();
begin
  if v_user is null or v_tenant is null then raise exception 'authentication_required'; end if;
  if not public.is_tenant_admin(v_tenant) then raise exception 'admin_required'; end if;
  if p_feature_key not in (
    'outbound_calls','outbound_sms','outbound_email','contract_delivery_sms','contract_delivery_email',
    'web_acceptance','sms_acceptance','call_recording','data_enrichment','mass_campaigns','exports'
  ) then raise exception 'unknown_feature_key'; end if;
  insert into public.tenant_features(tenant_id,feature_key,enabled,configuration,updated_at)
    values(v_tenant,p_feature_key,p_enabled,coalesce(p_configuration,'{}'::jsonb),now())
  on conflict(tenant_id,feature_key) do update set enabled=excluded.enabled,configuration=excluded.configuration,updated_at=now();
  insert into public.audit_logs(tenant_id,actor_user_id,action,entity_type,entity_id,after_data)
    values(v_tenant,v_user,'tenant_feature.changed','tenant_feature',p_feature_key,jsonb_build_object('enabled',p_enabled));
end $$;

-- 3. Unsubscribe -------------------------------------------------------------
-- The link in an advertising e-mail. The message id is the key: it is random
-- and only in the mail itself. Contracts and answers to the customer still go.
create function public.unsubscribe_marketing_email(p_message_id uuid) returns text
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_tenant uuid; v_customer uuid; v_sender text;
begin
  select e.tenant_id,e.customer_id,coalesce(nullif(trim(t.legal_name),''),t.name) into v_tenant,v_customer,v_sender
  from public.email_messages e join public.tenants t on t.id=e.tenant_id
  where e.id=p_message_id and e.direction='outbound' and e.customer_id is not null
    and e.purpose in ('direct_marketing','automation_marketing');
  if not found then return null; end if;
  perform 1 from public.customers where tenant_id=v_tenant and id=v_customer for update;
  insert into public.contact_permissions(tenant_id,customer_id,channel,purpose,status,source,evidence)
  select v_tenant,v_customer,'email',p.purpose,'objected','email_unsubscribe',jsonb_build_object('email_message_id',p_message_id)
  from unnest(array['direct_marketing','automation_marketing']) p(purpose)
  where (select cp.status from public.contact_permissions cp
    where cp.tenant_id=v_tenant and cp.customer_id=v_customer and cp.channel='email' and cp.purpose=p.purpose
      and cp.valid_from<=now() and (cp.valid_until is null or cp.valid_until>now())
    order by cp.created_at desc limit 1) is distinct from 'objected';
  if found then
    insert into public.audit_logs(tenant_id,action,entity_type,entity_id,after_data)
    values(v_tenant,'customer.email_unsubscribed','customer',v_customer::text,jsonb_build_object('email_message_id',p_message_id));
  end if;
  return v_sender;
end $$;
revoke all on function public.unsubscribe_marketing_email(uuid) from public,anon,authenticated;
grant execute on function public.unsubscribe_marketing_email(uuid) to service_role;

-- 4. Internal helpers --------------------------------------------------------
-- They take the company as an argument and are only meant for other database
-- functions and the server.
revoke all on function public.is_contract_call_eligible(uuid,uuid,uuid,uuid),
  public.manual_contract_disposition_allowed(uuid,text),
  public.queue_nix_check_for_customer(uuid,uuid,uuid,boolean),
  public.ensure_tenant_import_provider(uuid),
  public.sync_tenant_import_to_directory(uuid,uuid,bigint,uuid,jsonb) from public,anon,authenticated;
commit;
