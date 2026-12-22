-- The project was created when Supabase gave the API roles access to every new
-- table, sequence and function in public, and the migrations that follow rely on
-- it: they enable row level security and take back what a role may not use.
-- New projects no longer start that way, so a database built from these files
-- alone refused every request. In production this changes nothing.
alter default privileges for role postgres in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon,authenticated,service_role;
alter default privileges for role postgres in schema public grant execute on functions to anon,authenticated,service_role;