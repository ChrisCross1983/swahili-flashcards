-- Apply only after review and backup. Historical sessions and DATE values are untouched.
-- The database check also covers direct authenticated table writes, which do
-- not pass through the application's Intl validation.
create function public.is_valid_iana_time_zone(candidate text)
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog
as $function$
    select candidate is not null
       and candidate ~ '^[A-Za-z][A-Za-z0-9._+-]*(/[A-Za-z0-9._+-]+)+$|^UTC$'
       and exists (
           select 1 from pg_catalog.pg_timezone_names zone
           where zone.name = candidate
       );
$function$;

revoke all on function public.is_valid_iana_time_zone(text) from public, anon, authenticated;
grant execute on function public.is_valid_iana_time_zone(text) to authenticated, service_role;

create table public.user_time_preferences (
    owner_key uuid primary key references auth.users(id) on delete cascade,
    time_zone text not null check (length(time_zone) between 1 and 100 and public.is_valid_iana_time_zone(time_zone)),
    updated_at timestamptz not null default now()
);

alter table public.user_time_preferences enable row level security;
revoke all on public.user_time_preferences from public, anon, authenticated;
grant select, insert, update on public.user_time_preferences to authenticated;
grant all on public.user_time_preferences to service_role;

create policy "Owner reads time preference" on public.user_time_preferences
    for select to authenticated using (owner_key = (select auth.uid()));
create policy "Owner inserts time preference" on public.user_time_preferences
    for insert to authenticated with check (owner_key = (select auth.uid()));
create policy "Owner updates time preference" on public.user_time_preferences
    for update to authenticated using (owner_key = (select auth.uid()))
    with check (owner_key = (select auth.uid()));
