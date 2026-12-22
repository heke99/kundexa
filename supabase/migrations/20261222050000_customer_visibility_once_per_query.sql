begin;
-- Whether a seller may see a customer was decided by a function call per row:
-- with 10 000 customers the start page took eight seconds and then timed out.
-- The same rule as can_access_customer_row, but the seller's role, teams and
-- lists are now read once per query and compared as plain columns.
create function private.my_team_ids() returns setof uuid
language sql stable security definer set search_path=public,pg_temp as $$
  select t.id from public.teams t
  where t.tenant_id=public.current_tenant_id() and public.can_operate_in_team(t.id,auth.uid())
$$;
create function private.my_list_customer_ids() returns setof uuid
language sql stable security definer set search_path=public,pg_temp as $$
  select lm.customer_id from public.customer_list_members lm
  where lm.tenant_id=public.current_tenant_id() and lm.customer_id is not null
    and lm.list_id in (select l.id from public.customer_lists l
      where l.tenant_id=public.current_tenant_id() and l.status='active' and public.can_work_customer_list(l.id))
$$;
revoke all on function private.my_team_ids(),private.my_list_customer_ids() from public,anon,authenticated;
grant execute on function private.my_team_ids(),private.my_list_customer_ids() to authenticated;

-- 20261117006000 names consolidated policies after a hash. Replace every
-- permissive SELECT policy: they are ORed, so one left behind would both widen
-- access and bring the slow rule back.
do $$ declare p record; v_count integer:=0; begin
  for p in select policyname,cmd from pg_policies where schemaname='public' and tablename='customers' and permissive='PERMISSIVE' and cmd in ('SELECT','ALL') loop
    if p.cmd='ALL' then raise exception 'customers_all_policy_unexpected:%',p.policyname; end if;
    execute format('drop policy %I on public.customers',p.policyname);
    v_count:=v_count+1;
  end loop;
  if v_count<>1 then raise exception 'customers_select_policy_count_unexpected:%',v_count; end if;
end $$;
create policy customers_visible_select on public.customers for select to authenticated using (
  tenant_id=(select public.current_tenant_id()) and (
    (select public.has_current_role(array['owner','admin','backoffice','quality','contract_manager','finance','viewer']))
    or ((select public.current_membership_role()) is not null and (
      assigned_user_id=(select auth.uid())
      or created_by=(select auth.uid())
      or assigned_team_id in (select private.my_team_ids())
      or id in (select private.my_list_customer_ids())
    ))
  )
);
commit;
