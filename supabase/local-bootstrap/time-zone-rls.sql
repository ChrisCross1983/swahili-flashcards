-- LOCAL PostgreSQL ONLY. Run with PGOPTIONS='-c app.swahili_local_bootstrap=yes'
-- and psql -v ON_ERROR_STOP=1 against the isolated local Supabase DB.
-- Every test row is rolled back.
select 1 / case when current_setting('app.swahili_local_bootstrap', true) = 'yes' then 1 else 0 end as local_guard;
begin;

select 1 / case when has_table_privilege('authenticated', 'public.user_time_preferences', 'SELECT')
  and has_table_privilege('authenticated', 'public.user_time_preferences', 'INSERT')
  and has_table_privilege('authenticated', 'public.user_time_preferences', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.user_time_preferences', 'DELETE')
  and not has_table_privilege('authenticated', 'public.user_time_preferences', 'TRUNCATE')
  and not has_table_privilege('authenticated', 'public.user_time_preferences', 'REFERENCES')
  and not has_table_privilege('authenticated', 'public.user_time_preferences', 'TRIGGER')
  and not has_table_privilege('authenticated', 'public.user_time_preferences', 'MAINTAIN')
  and not has_table_privilege('anon', 'public.user_time_preferences', 'SELECT')
  and not has_table_privilege('anon', 'public.user_time_preferences', 'INSERT')
  and not has_table_privilege('anon', 'public.user_time_preferences', 'UPDATE')
  and not has_table_privilege('anon', 'public.user_time_preferences', 'DELETE')
  then 1 else 0 end as grants_ok;

select 1 / case when relrowsecurity then 1 else 0 end as rls_enabled
from pg_catalog.pg_class where oid = 'public.user_time_preferences'::regclass;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'swahili-local-a@example.invalid', '', now(), now(), now()),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000000b2', 'authenticated', 'authenticated', 'swahili-local-b@example.invalid', '', now(), now(), now());

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', true);
insert into public.user_time_preferences (owner_key, time_zone)
values ('00000000-0000-4000-8000-0000000000a1', 'America/New_York');
select 1 / case when count(*) = 1 and min(time_zone) = 'America/New_York' then 1 else 0 end as a_reads_own
from public.user_time_preferences;
update public.user_time_preferences set time_zone = 'Europe/Berlin'
where owner_key = '00000000-0000-4000-8000-0000000000a1';
select 1 / case when min(time_zone) = 'Europe/Berlin' then 1 else 0 end as a_updates_own
from public.user_time_preferences;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b2', true);
insert into public.user_time_preferences (owner_key, time_zone)
values ('00000000-0000-4000-8000-0000000000b2', 'Africa/Dar_es_Salaam');
select 1 / case when count(*) = 1 and min(time_zone) = 'Africa/Dar_es_Salaam' then 1 else 0 end as b_reads_only_own
from public.user_time_preferences;
with changed as (
  update public.user_time_preferences set time_zone = 'Asia/Tokyo'
  where owner_key = '00000000-0000-4000-8000-0000000000a1' returning 1
)
select 1 / case when count(*) = 0 then 1 else 0 end as b_cannot_update_a from changed;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', true);
select 1 / case when count(*) = 1 and min(time_zone) = 'Europe/Berlin' then 1 else 0 end as a_cannot_read_b
from public.user_time_preferences;
do $$
begin
  begin
    insert into public.user_time_preferences (owner_key, time_zone)
    values ('00000000-0000-4000-8000-0000000000b2', 'Asia/Tokyo');
    raise exception 'foreign owner insert was accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;
with changed as (
  update public.user_time_preferences set time_zone = 'Asia/Tokyo'
  where owner_key = '00000000-0000-4000-8000-0000000000b2' returning 1
)
select 1 / case when count(*) = 0 then 1 else 0 end as a_cannot_update_b from changed;
reset role;

select 1 / case when public.is_valid_iana_time_zone('America/New_York')
  and public.is_valid_iana_time_zone('Europe/Berlin')
  and public.is_valid_iana_time_zone('Africa/Dar_es_Salaam')
  and not public.is_valid_iana_time_zone('Mars/Olympus')
  and not public.is_valid_iana_time_zone('UTC+03:00')
  then 1 else 0 end as iana_validation_ok;

-- Verify the CHECK constraint on an actual insert, without persisting it.
do $$
begin
  begin
    insert into public.user_time_preferences (owner_key, time_zone)
    values ('00000000-0000-4000-8000-0000000000a1', 'Mars/Olympus');
    raise exception 'invalid zone was accepted';
  exception when check_violation then null;
  end;
end;
$$;
rollback;
