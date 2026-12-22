begin;
-- Kundexa signs in with e-mail and password only: product decision 2026-12-22.
-- This function was the single place that asked for a second step, so every
-- guard built on it (tenant context, admin checks, mfa_session_guard) now lets
-- a signed-in user through and still refuses a request without a user.
-- Do not turn it back on alone: the web app no longer has a page for the code.
create or replace function private.user_requires_mfa() returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select false
$$;
revoke all on function private.user_requires_mfa() from public,anon,authenticated;

-- The platform call search asked for the second step on its own.
do $$ declare original text; revised text;
begin
 select pg_get_functiondef('public.search_call_history(text,timestamptz,timestamptz,integer,integer,boolean)'::regprocedure) into original;
 revised:=regexp_replace(original,'\s+or coalesce\(auth\.jwt\(\)->>''aal'',''''\)<>''aal2''','');
 if original=revised then raise exception 'call_search_second_step_anchor_missing'; end if;
 execute revised;
end $$;
commit;
