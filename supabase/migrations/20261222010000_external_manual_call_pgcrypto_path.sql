begin;
-- `202608080002` gav funktionen `extensions` i sin sökväg, eftersom pgcrypto ligger
-- där hos Supabase. `202608100007` ersatte sedan funktionen med `search_path=public`,
-- och `create or replace` byter hela SET-satsen, så `gen_random_bytes` hittades inte
-- längre och varje samtal som skulle registreras i efterhand avvisades.
-- `scripts/verify-sql.mjs` bevakar nu även `gen_random_bytes`.
alter function public.register_external_manual_call(uuid,text,public.communication_direction,timestamptz,timestamptz,text,text,text)
  set search_path = public, extensions, pg_temp;
commit;
