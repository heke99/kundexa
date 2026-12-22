begin;
-- A leaked key had to be removed by hand in the database. The API reads
-- revoked_at on every request, so this stops the key at once.
create function public.revoke_api_key(p_key_id uuid)
returns timestamptz language plpgsql security definer set search_path=public,pg_temp as $$
declare v_tenant uuid:=public.current_tenant_id(); v_key public.api_keys%rowtype;
begin
  if v_tenant is null or auth.uid() is null then raise exception 'authentication_required'; end if;
  if not public.has_current_role(array['owner','admin']) then raise exception 'api_key_admin_required'; end if;
  select * into v_key from public.api_keys where tenant_id=v_tenant and id=p_key_id for update;
  if not found then raise exception 'api_key_not_found'; end if;
  -- A second click keeps the time the key actually stopped working.
  if v_key.revoked_at is not null then return v_key.revoked_at; end if;
  update public.api_keys set revoked_at=now() where tenant_id=v_tenant and id=v_key.id returning * into v_key;
  insert into public.audit_logs(tenant_id,actor_user_id,action,entity_type,entity_id,after_data)
    values(v_tenant,auth.uid(),'api_key.revoked','api_key',v_key.id::text,
      jsonb_build_object('name',v_key.name,'key_prefix',v_key.key_prefix,'revoked_at',v_key.revoked_at));
  return v_key.revoked_at;
end $$;
revoke all on function public.revoke_api_key(uuid) from public,anon;
grant execute on function public.revoke_api_key(uuid) to authenticated;

-- Revocation is final: no direct write may bring a stopped key back to life.
create function private.keep_api_key_revoked() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception 'api_key_revocation_is_final';
  end if;
  return new;
end $$;
revoke all on function private.keep_api_key_revoked() from public,anon,authenticated;
create trigger api_keys_keep_revoked before update of revoked_at on public.api_keys
  for each row execute function private.keep_api_key_revoked();
commit;
