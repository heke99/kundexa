begin;
-- Two-step login is required of administrators, and of everyone who has turned
-- it on. Without the last line a seller could enable it and never be asked.
-- Only a verified factor counts: an abandoned enrolment must not lock anyone out.
create or replace function private.user_requires_mfa() returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select auth.uid() is not null and (
   exists(select 1 from public.tenant_memberships where user_id=auth.uid() and status='active' and role in ('owner','admin'))
   or exists(select 1 from public.platform_memberships where user_id=auth.uid() and status='active')
   or exists(select 1 from auth.mfa_factors where user_id=auth.uid() and status='verified'))
$$;
revoke all on function private.user_requires_mfa() from public,anon,authenticated;
commit;
