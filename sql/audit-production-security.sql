-- Supabase production security audit (read-only)
-- Prepared from repository state on 2026-11-30.
--
-- Safety contract:
--   * Every executable statement in this file is SELECT or WITH ... SELECT.
--   * No transaction, session, schema, privilege, migration-history, table,
--     row, function, sequence, bucket, policy, or storage object is changed.
--   * Results contain catalog metadata and aggregate counts only. They do not
--     return user IDs, card content, tokens, object paths, or diagnostic data.
--
-- Execute one numbered section at a time. Run section 00 first. Sections 07-09
-- reference application tables directly and must be run only after section 00
-- and section 06 confirm that every referenced object and column is present.


-- ============================================================================
-- 00. FIRST QUERY: expected table presence, owner column, RLS and FORCE RLS
-- ============================================================================

with expected(schema_name, table_name, owner_column, access_model, service_role_path) as (
  values
    ('public','cards','owner_key','owner_rls',true),
    ('public','card_progress','owner_key','owner_rls',true),
    ('public','groups','owner_key','owner_rls',true),
    ('public','card_groups','owner_key','owner_rls',true),
    ('public','learn_sessions','owner_key','owner_rls',true),
    ('public','learn_last_missed','owner_key','owner_rls',true),
    ('public','card_notes','owner_key','owner_rls',true),
    ('public','ai_learner_state','owner_key','owner_rls',true),
    ('public','ai_card_mastery','owner_key','owner_rls',true),
    ('public','ai_card_enrichment','owner_key','owner_rls',true),
    ('public','translator_feedback','owner_key','owner_rls',true),
    ('public','translator_diagnostic_sessions','owner_key','owner_rls',true),
    ('public','translator_diagnostic_turns','owner_key','owner_rls',true),
    ('public','translator_speech_quality_samples','owner_key','owner_rls',false),
    ('public','app_diagnostic_events','user_id','service_only',true),
    ('public','learning_run_health','user_id','service_only',true),
    ('public','app_admin_members','user_id','service_only',true)
), live as (
  select e.*, c.oid as relation_oid, c.relrowsecurity, c.relforcerowsecurity,
    a.attname as live_owner_column,
    case when a.attname is null then null else pg_catalog.format_type(a.atttypid, a.atttypmod) end as owner_type
  from expected e
  left join pg_catalog.pg_namespace n on n.nspname = e.schema_name
  left join pg_catalog.pg_class c on c.relnamespace = n.oid
    and c.relname = e.table_name and c.relkind in ('r','p')
  left join pg_catalog.pg_attribute a on a.attrelid = c.oid
    and a.attname = e.owner_column and a.attnum > 0 and not a.attisdropped
)
select schema_name, table_name, owner_column as expected_owner_column,
  live_owner_column, owner_type, access_model, service_role_path,
  coalesce(relrowsecurity, false) as rls_enabled,
  coalesce(relforcerowsecurity, false) as force_rls,
  case
    when relation_oid is null then 'CRITICAL: table missing'
    when live_owner_column is null then 'CRITICAL: owner column missing'
    when not relrowsecurity then 'CRITICAL: RLS disabled'
    when access_model = 'service_only' and not relforcerowsecurity
      then 'WARNING: service-only table does not FORCE RLS'
    when access_model = 'owner_rls' and not relforcerowsecurity
      then 'OK: RLS enabled; FORCE RLS is not required for the API roles'
    else 'OK'
  end as audit_status
from live
order by schema_name, table_name;


-- 00B. Discover additional public tenant-looking tables not in the expected set.
-- Any result is manual-review scope; it is not automatically a vulnerability.

with expected(table_name) as (
  values ('cards'),('card_progress'),('groups'),('card_groups'),('learn_sessions'),
    ('learn_last_missed'),('card_notes'),('ai_learner_state'),('ai_card_mastery'),
    ('ai_card_enrichment'),('translator_feedback'),('translator_diagnostic_sessions'),
    ('translator_diagnostic_turns'),('translator_speech_quality_samples'),
    ('app_diagnostic_events'),('learning_run_health'),('app_admin_members')
)
select n.nspname as schema_name, c.relname as table_name, a.attname as tenant_column,
  pg_catalog.format_type(a.atttypid, a.atttypmod) as tenant_column_type,
  c.relrowsecurity as rls_enabled, c.relforcerowsecurity as force_rls,
  'MANUAL: determine whether this table contains user-scoped data' as audit_status
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
join pg_catalog.pg_attribute a on a.attrelid = c.oid
  and a.attname in ('owner_key','user_id') and a.attnum > 0 and not a.attisdropped
left join expected e on e.table_name = c.relname
where n.nspname = 'public' and c.relkind in ('r','p') and e.table_name is null
order by c.relname, a.attname;


-- ============================================================================
-- 01. RLS policy inventory and expected owner-policy coverage
-- ============================================================================

with expected(table_name, access_model) as (
  values
    ('cards','owner_rls'),('card_progress','owner_rls'),('groups','owner_rls'),
    ('card_groups','owner_rls'),('learn_sessions','owner_rls'),
    ('learn_last_missed','owner_rls'),('card_notes','owner_rls'),
    ('ai_learner_state','owner_rls'),('ai_card_mastery','owner_rls'),
    ('ai_card_enrichment','owner_rls'),('translator_feedback','owner_rls'),
    ('translator_diagnostic_sessions','owner_rls'),
    ('translator_diagnostic_turns','owner_rls'),
    ('translator_speech_quality_samples','owner_rls'),
    ('app_diagnostic_events','service_only'),
    ('learning_run_health','service_only'),('app_admin_members','service_only')
)
select p.schemaname, p.tablename, p.policyname, p.permissive,
  p.roles::text as roles, p.cmd, p.qual, p.with_check,
  case
    when e.access_model = 'service_only'
      then 'CRITICAL: service-only table has a client RLS policy'
    when p.permissive = 'PERMISSIVE' and p.cmd in ('SELECT','DELETE','ALL')
      and (p.qual is null or lower(btrim(p.qual)) in ('true','(true)'))
      then 'CRITICAL: unrestricted read/delete policy'
    when p.permissive = 'PERMISSIVE' and p.cmd in ('INSERT','UPDATE','ALL')
      and (p.with_check is null or lower(btrim(p.with_check)) in ('true','(true)'))
      then 'CRITICAL: unrestricted write policy'
    when e.access_model = 'owner_rls'
      and lower(coalesce(p.qual,'') || ' ' || coalesce(p.with_check,'')) not like '%owner_key%'
      then 'WARNING: policy does not visibly constrain owner_key'
    when e.access_model = 'owner_rls'
      and lower(coalesce(p.qual,'') || ' ' || coalesce(p.with_check,'')) not like '%auth.uid%'
      then 'WARNING: policy does not visibly bind auth.uid()'
    else 'OK/REVIEW: inspect the exact expression and role list'
  end as audit_status
from pg_catalog.pg_policies p
join expected e on e.table_name = p.tablename
where p.schemaname = 'public'
order by p.tablename, p.cmd, p.policyname;


-- 01B. The hardening migration expects four authenticated owner policies on
-- every owner_key table. Missing rows are critical drift.

with owner_tables(table_name) as (
  values ('cards'),('card_progress'),('groups'),('card_groups'),('learn_sessions'),
    ('learn_last_missed'),('card_notes'),('ai_learner_state'),('ai_card_mastery'),
    ('ai_card_enrichment'),('translator_feedback'),('translator_diagnostic_sessions'),
    ('translator_diagnostic_turns'),('translator_speech_quality_samples')
), commands(cmd) as (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE')),
coverage as (
  select t.table_name, c.cmd,
    coalesce(bool_or(
      ('authenticated'::name = any(p.roles))
      and p.permissive = 'PERMISSIVE'
      and p.cmd in (c.cmd, 'ALL')
      and case
        when c.cmd in ('SELECT','DELETE') then
          lower(coalesce(p.qual,'')) like '%owner_key%'
          and lower(coalesce(p.qual,'')) like '%auth.uid%'
        when c.cmd = 'INSERT' then
          lower(coalesce(p.with_check,'')) like '%owner_key%'
          and lower(coalesce(p.with_check,'')) like '%auth.uid%'
        else
          lower(coalesce(p.qual,'')) like '%owner_key%'
          and lower(coalesce(p.qual,'')) like '%auth.uid%'
          and lower(coalesce(p.with_check,'')) like '%owner_key%'
          and lower(coalesce(p.with_check,'')) like '%auth.uid%'
      end
    ), false) as covered
  from owner_tables t cross join commands c
  left join pg_catalog.pg_policies p
    on p.schemaname = 'public' and p.tablename = t.table_name
  group by t.table_name, c.cmd
)
select table_name, cmd,
  case when covered then 'OK' else 'CRITICAL: expected authenticated owner policy missing or different' end as audit_status
from coverage
order by table_name, cmd;


-- 01C. Child-table write policies must verify the referenced card; card_groups
-- must also verify the referenced group. This is a structural heuristic and
-- must be manually confirmed from the policy text returned by section 01.

with child_tables(table_name, needs_group_check) as (
  values ('card_notes',false),('card_progress',false),('learn_last_missed',false),
    ('ai_learner_state',false),('ai_card_enrichment',false),
    ('ai_card_mastery',false),('card_groups',true)
), commands(cmd) as (values ('INSERT'),('UPDATE'))
select t.table_name, c.cmd,
  case
    when bool_or(
      p.cmd in (c.cmd,'ALL')
      and lower(coalesce(p.with_check,'')) like '%exists%'
      and lower(coalesce(p.with_check,'')) like '%cards%'
      and lower(coalesce(p.with_check,'')) like '%card_id%'
      and (not t.needs_group_check or (
        lower(coalesce(p.with_check,'')) like '%groups%'
        and lower(coalesce(p.with_check,'')) like '%group_id%'
      ))
    ) then 'OK'
    else 'CRITICAL: referenced-parent ownership check missing or different'
  end as audit_status
from child_tables t cross join commands c
left join pg_catalog.pg_policies p
  on p.schemaname = 'public' and p.tablename = t.table_name
group by t.table_name, t.needs_group_check, c.cmd
order by t.table_name, c.cmd;


-- ============================================================================
-- 02. Effective table privileges for anon, authenticated and service_role
-- ============================================================================

with expected(table_name, access_model) as (
  values
    ('cards','owner_rls'),('card_progress','owner_rls'),('groups','owner_rls'),
    ('card_groups','owner_rls'),('learn_sessions','owner_rls'),
    ('learn_last_missed','owner_rls'),('card_notes','owner_rls'),
    ('ai_learner_state','owner_rls'),('ai_card_mastery','owner_rls'),
    ('ai_card_enrichment','owner_rls'),('translator_feedback','owner_rls'),
    ('translator_diagnostic_sessions','owner_rls'),
    ('translator_diagnostic_turns','owner_rls'),
    ('translator_speech_quality_samples','owner_rls'),
    ('app_diagnostic_events','service_only'),
    ('learning_run_health','service_only'),('app_admin_members','service_only')
), roles(role_name) as (values ('anon'),('authenticated'),('service_role')),
matrix as (
  select e.*, r.role_name, pr.oid as role_oid, c.oid as relation_oid,
    case when pr.oid is null or c.oid is null then null else pg_catalog.has_table_privilege(pr.oid,c.oid,'SELECT') end as can_select,
    case when pr.oid is null or c.oid is null then null else pg_catalog.has_table_privilege(pr.oid,c.oid,'INSERT') end as can_insert,
    case when pr.oid is null or c.oid is null then null else pg_catalog.has_table_privilege(pr.oid,c.oid,'UPDATE') end as can_update,
    case when pr.oid is null or c.oid is null then null else pg_catalog.has_table_privilege(pr.oid,c.oid,'DELETE') end as can_delete,
    case when pr.oid is null or c.oid is null then null else pg_catalog.has_table_privilege(pr.oid,c.oid,'TRUNCATE') end as can_truncate,
    case when pr.oid is null or c.oid is null then null else pg_catalog.has_table_privilege(pr.oid,c.oid,'REFERENCES') end as can_references,
    case when pr.oid is null or c.oid is null then null else pg_catalog.has_table_privilege(pr.oid,c.oid,'TRIGGER') end as can_trigger
  from expected e cross join roles r
  left join pg_catalog.pg_roles pr on pr.rolname = r.role_name
  left join pg_catalog.pg_namespace n on n.nspname = 'public'
  left join pg_catalog.pg_class c on c.relnamespace = n.oid
    and c.relname = e.table_name and c.relkind in ('r','p')
)
select table_name, access_model, role_name,
  can_select, can_insert, can_update, can_delete,
  can_truncate, can_references, can_trigger,
  case
    when role_oid is null then 'WARNING: expected Supabase role missing'
    when relation_oid is null then 'CRITICAL: table missing'
    when role_name = 'anon' and coalesce(can_select,false)
      then 'CRITICAL: anon can read a user-data table'
    when role_name = 'anon' and (coalesce(can_insert,false) or coalesce(can_update,false) or coalesce(can_delete,false))
      then 'CRITICAL: anon can mutate a user-data table'
    when role_name = 'authenticated' and access_model = 'service_only'
      and (coalesce(can_select,false) or coalesce(can_insert,false) or coalesce(can_update,false) or coalesce(can_delete,false))
      then 'CRITICAL: authenticated can access a service-only table'
    when role_name = 'authenticated'
      and (coalesce(can_truncate,false) or coalesce(can_references,false) or coalesce(can_trigger,false))
      then 'CRITICAL: authenticated has a non-CRUD table privilege'
    when role_name = 'authenticated' and access_model = 'owner_rls'
      and not (coalesce(can_select,false) and coalesce(can_insert,false) and coalesce(can_update,false) and coalesce(can_delete,false))
      then 'WARNING: expected owner-RLS CRUD grant is incomplete'
    when role_name = 'service_role'
      and not (coalesce(can_select,false) and coalesce(can_insert,false) and coalesce(can_update,false) and coalesce(can_delete,false))
      then 'CRITICAL: service_role CRUD grant is incomplete'
    else 'OK'
  end as audit_status
from matrix
order by table_name, role_name;


-- 02B. Explicit/default ACL entries, including the implicit PUBLIC grantee.

with expected(table_name) as (
  values ('cards'),('card_progress'),('groups'),('card_groups'),('learn_sessions'),
    ('learn_last_missed'),('card_notes'),('ai_learner_state'),('ai_card_mastery'),
    ('ai_card_enrichment'),('translator_feedback'),('translator_diagnostic_sessions'),
    ('translator_diagnostic_turns'),('translator_speech_quality_samples'),
    ('app_diagnostic_events'),('learning_run_health'),('app_admin_members')
)
select c.relname as table_name,
  case when acl.grantee = 0 then 'PUBLIC' else grantee.rolname end as grantee,
  acl.privilege_type, acl.is_grantable,
  case
    when acl.grantee = 0 then 'CRITICAL: PUBLIC table privilege'
    when grantee.rolname = 'anon' then 'CRITICAL: explicit anon table privilege'
    else 'REVIEW'
  end as audit_status
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
join expected e on e.table_name = c.relname
cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r',c.relowner))) acl
left join pg_catalog.pg_roles grantee on grantee.oid = acl.grantee
where acl.grantee = 0 or grantee.rolname in ('anon','authenticated','service_role')
order by c.relname, grantee, acl.privilege_type;


-- ============================================================================
-- 03. Schema, sequence, routine and default-privilege audit
-- ============================================================================

with schemas(schema_name) as (values ('public'),('storage')),
roles(role_name) as (values ('anon'),('authenticated'),('service_role'))
select s.schema_name, r.role_name,
  case when pr.oid is null or n.oid is null then null else pg_catalog.has_schema_privilege(pr.oid,n.oid,'USAGE') end as can_use,
  case when pr.oid is null or n.oid is null then null else pg_catalog.has_schema_privilege(pr.oid,n.oid,'CREATE') end as can_create,
  case
    when n.oid is null then 'WARNING: schema missing'
    when pr.oid is null then 'WARNING: expected Supabase role missing'
    when r.role_name in ('anon','authenticated') and pg_catalog.has_schema_privilege(pr.oid,n.oid,'CREATE')
      then 'CRITICAL: client role can create schema objects'
    when not pg_catalog.has_schema_privilege(pr.oid,n.oid,'USAGE')
      then 'WARNING: role lacks schema usage; verify expected runtime path'
    else 'OK'
  end as audit_status
from schemas s cross join roles r
left join pg_catalog.pg_namespace n on n.nspname = s.schema_name
left join pg_catalog.pg_roles pr on pr.rolname = r.role_name
order by s.schema_name, r.role_name;


-- 03B. Effective public-sequence privileges. No sequence values are read.

with roles(role_name) as (values ('anon'),('authenticated'),('service_role'))
select c.relname as sequence_name, r.role_name,
  pg_catalog.has_sequence_privilege(pr.oid,c.oid,'USAGE') as can_use,
  pg_catalog.has_sequence_privilege(pr.oid,c.oid,'SELECT') as can_select,
  pg_catalog.has_sequence_privilege(pr.oid,c.oid,'UPDATE') as can_update,
  case
    when r.role_name = 'anon' and (
      pg_catalog.has_sequence_privilege(pr.oid,c.oid,'USAGE')
      or pg_catalog.has_sequence_privilege(pr.oid,c.oid,'SELECT')
      or pg_catalog.has_sequence_privilege(pr.oid,c.oid,'UPDATE'))
      then 'CRITICAL: anon sequence privilege'
    when r.role_name = 'authenticated' and pg_catalog.has_sequence_privilege(pr.oid,c.oid,'UPDATE')
      then 'WARNING: authenticated can advance a sequence; manually verify need'
    else 'OK/REVIEW'
  end as audit_status
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
cross join roles r
join pg_catalog.pg_roles pr on pr.rolname = r.role_name
where c.relkind = 'S'
order by c.relname, r.role_name;


-- 03C. All public routines and effective EXECUTE access. Function bodies and
-- argument values are not returned.

with routine_access as (
  select p.oid, p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid) as identity_arguments,
    p.prokind, p.prosecdef as security_definer, p.provolatile,
    exists (
      select 1 from unnest(coalesce(p.proconfig,array[]::text[])) setting
      where setting like 'search_path=%'
    ) as has_explicit_search_path,
    exists (
      select 1
      from pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl
      where acl.grantee = 0 and acl.privilege_type = 'EXECUTE'
    ) as public_execute,
    anon.oid as anon_oid, authenticated.oid as authenticated_oid, service_role.oid as service_role_oid
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
  left join pg_catalog.pg_roles anon on anon.rolname = 'anon'
  left join pg_catalog.pg_roles authenticated on authenticated.rolname = 'authenticated'
  left join pg_catalog.pg_roles service_role on service_role.rolname = 'service_role'
)
select proname, identity_arguments,
  case prokind when 'f' then 'function' when 'p' then 'procedure' else prokind::text end as routine_kind,
  security_definer, has_explicit_search_path, public_execute,
  case when anon_oid is null then null else pg_catalog.has_function_privilege(anon_oid,oid,'EXECUTE') end as anon_execute,
  case when authenticated_oid is null then null else pg_catalog.has_function_privilege(authenticated_oid,oid,'EXECUTE') end as authenticated_execute,
  case when service_role_oid is null then null else pg_catalog.has_function_privilege(service_role_oid,oid,'EXECUTE') end as service_role_execute,
  case
    when security_definer and (public_execute
      or coalesce(pg_catalog.has_function_privilege(anon_oid,oid,'EXECUTE'),false)
      or coalesce(pg_catalog.has_function_privilege(authenticated_oid,oid,'EXECUTE'),false))
      then 'CRITICAL: client-executable SECURITY DEFINER routine'
    when security_definer and not has_explicit_search_path
      then 'CRITICAL: SECURITY DEFINER routine lacks explicit search_path'
    when proname = 'trainer_setup_counts' and (
      public_execute
      or coalesce(pg_catalog.has_function_privilege(anon_oid,oid,'EXECUTE'),false)
      or coalesce(pg_catalog.has_function_privilege(authenticated_oid,oid,'EXECUTE'),false))
      then 'CRITICAL: trainer_setup_counts is client executable'
    when proname = 'trainer_setup_counts'
      and not coalesce(pg_catalog.has_function_privilege(service_role_oid,oid,'EXECUTE'),false)
      then 'CRITICAL: trainer_setup_counts unavailable to service_role'
    when public_execute then 'WARNING: routine executable through PUBLIC default/grant'
    else 'OK/REVIEW'
  end as audit_status
from routine_access
order by proname, identity_arguments;


-- 03D. Default privileges that can affect future objects. This is catalog
-- configuration, not proof of the privileges on already-created objects.

select owner_role.rolname as owner_role,
  coalesce(n.nspname,'ALL_SCHEMAS') as schema_name,
  case d.defaclobjtype
    when 'r' then 'tables' when 'S' then 'sequences' when 'f' then 'functions'
    when 'T' then 'types' when 'n' then 'schemas' else d.defaclobjtype::text
  end as object_type,
  case when acl.grantee = 0 then 'PUBLIC' else grantee.rolname end as grantee,
  acl.privilege_type, acl.is_grantable,
  case
    when acl.grantee = 0 and d.defaclobjtype in ('r','S')
      then 'CRITICAL: future tables/sequences grant privileges to PUBLIC'
    when grantee.rolname = 'anon'
      then 'WARNING/CRITICAL: manually verify future-object anon access'
    when acl.grantee = 0 and d.defaclobjtype = 'f'
      then 'WARNING: future functions executable by PUBLIC'
    else 'REVIEW'
  end as audit_status
from pg_catalog.pg_default_acl d
join pg_catalog.pg_roles owner_role on owner_role.oid = d.defaclrole
left join pg_catalog.pg_namespace n on n.oid = d.defaclnamespace
cross join lateral pg_catalog.aclexplode(d.defaclacl) acl
left join pg_catalog.pg_roles grantee on grantee.oid = acl.grantee
where acl.grantee = 0 or grantee.rolname in ('anon','authenticated','service_role')
order by owner_role.rolname, schema_name, object_type, grantee, acl.privilege_type;


-- ============================================================================
-- 04. Storage buckets, storage.objects RLS and storage policy inventory
-- Run only if to_regclass('storage.buckets') and to_regclass('storage.objects')
-- are non-null. Supabase projects normally provide both relations.
-- ============================================================================

select 'storage.buckets' as object_name, to_regclass('storage.buckets') is not null as present
union all
select 'storage.objects', to_regclass('storage.objects') is not null;


with expected(bucket_id) as (
  values ('card-images'),('card-audio'),('translator-speech-quality-private')
)
select e.bucket_id, b.name, b.public,
  case
    when b.id is null then 'CRITICAL: expected bucket missing'
    when b.public then 'CRITICAL: user-media bucket is public'
    else 'OK: bucket is private'
  end as audit_status
from expected e
left join storage.buckets b on b.id = e.bucket_id
order by e.bucket_id;


select n.nspname as schema_name, c.relname as table_name,
  c.relrowsecurity as rls_enabled, c.relforcerowsecurity as force_rls,
  case when not c.relrowsecurity then 'CRITICAL: storage.objects RLS disabled' else 'OK/REVIEW' end as audit_status
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'storage' and c.relname = 'objects' and c.relkind in ('r','p');


select p.policyname, p.permissive, p.roles::text as roles, p.cmd, p.qual, p.with_check,
  case
    when p.permissive = 'PERMISSIVE' and p.cmd in ('SELECT','DELETE','ALL')
      and (p.qual is null or lower(btrim(p.qual)) in ('true','(true)'))
      then 'CRITICAL: unrestricted storage read/delete policy'
    when p.permissive = 'PERMISSIVE' and p.cmd in ('INSERT','UPDATE','ALL')
      and (p.with_check is null or lower(btrim(p.with_check)) in ('true','(true)'))
      then 'CRITICAL: unrestricted storage write policy'
    when lower(coalesce(p.qual,'') || ' ' || coalesce(p.with_check,'')) like '%card-images%'
      or lower(coalesce(p.qual,'') || ' ' || coalesce(p.with_check,'')) like '%card-audio%'
      then 'WARNING: card media is server-mediated; manually justify any client policy'
    when lower(coalesce(p.qual,'') || ' ' || coalesce(p.with_check,'')) like '%translator-speech-quality-private%'
      and lower(coalesce(p.qual,'') || ' ' || coalesce(p.with_check,'')) like '%auth.uid%'
      and lower(coalesce(p.qual,'') || ' ' || coalesce(p.with_check,'')) like '%foldername%'
      then 'OK/REVIEW: translator owner-folder policy detected'
    else 'MANUAL: verify bucket restriction and first-folder ownership'
  end as audit_status
from pg_catalog.pg_policies p
where p.schemaname = 'storage' and p.tablename = 'objects'
order by p.cmd, p.policyname;


-- Expected repository policies for the translator bucket. The card buckets are
-- accessed by server-side service-role code and need no direct client policy.

with expected(policy_name, cmd) as (
  values
    ('owners insert private translator speech samples','INSERT'),
    ('owners read private translator speech samples','SELECT'),
    ('owners delete private translator speech samples','DELETE')
)
select e.policy_name, e.cmd,
  case
    when p.policyname is null then 'WARNING: expected translator storage policy missing'
    when p.cmd <> e.cmd then 'CRITICAL: translator storage policy command differs'
    when lower(coalesce(p.qual,'') || ' ' || coalesce(p.with_check,'')) not like '%translator-speech-quality-private%'
      then 'CRITICAL: policy does not constrain the translator bucket'
    when lower(coalesce(p.qual,'') || ' ' || coalesce(p.with_check,'')) not like '%auth.uid%'
      then 'CRITICAL: policy does not bind the authenticated user'
    when lower(coalesce(p.qual,'') || ' ' || coalesce(p.with_check,'')) not like '%foldername%'
      then 'CRITICAL: policy does not constrain the owner folder'
    else 'OK'
  end as audit_status
from expected e
left join pg_catalog.pg_policies p on p.schemaname = 'storage'
  and p.tablename = 'objects' and p.policyname = e.policy_name
order by e.cmd;


-- ============================================================================
-- 05. Migration history and security-relevant schema drift
-- Section 05B directly references the standard Supabase migration-history
-- relation. Run 05A first and skip 05B if the relation/column is absent.
-- ============================================================================

select to_regclass('supabase_migrations.schema_migrations') is not null as history_table_present,
  exists (
    select 1
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('supabase_migrations.schema_migrations')
      and a.attname = 'version' and a.attnum > 0 and not a.attisdropped
  ) as version_column_present;


with expected(version, purpose) as (
  values
    ('20260817000000','ai learner state baseline'),
    ('20260820000000','translator feedback'),
    ('20260824000000','translator feedback performance'),
    ('20260829000000','translator realtime performance'),
    ('20260902000000','translator diagnostics and storage'),
    ('20261101000000','sentence explanation'),
    ('20261107000000','vocab examples to notes'),
    ('20261113000000','public owner RLS hardening'),
    ('20261114000000','diagnostics security'),
    ('20261115000000','learn session idempotency'),
    ('20261123000000','trainer setup counts RPC'),
    ('20261124000000','diagnostic event context'),
    ('20261124010000','diagnostic source details'),
    ('20261129000000','card text formatting')
)
select e.version, e.purpose,
  exists (
    select 1 from supabase_migrations.schema_migrations m
    where m.version::text = e.version
  ) as recorded_in_history,
  case
    when exists (
      select 1 from supabase_migrations.schema_migrations m
      where m.version::text = e.version
    ) then 'OK: recorded'
    else 'WARNING: not recorded; compare live artifacts before any history repair'
  end as audit_status
from expected e
order by e.version;


-- 05C. Security-relevant columns introduced by repository migrations. This
-- catalog-only query safely reports missing tables or columns.

with expected(table_name, column_name, expected_type) as (
  values
    ('cards','sentence_explanation','jsonb'),
    ('cards','german_format','jsonb'),('cards','swahili_format','jsonb'),
    ('card_notes','examples_migration_version','integer'),
    ('learn_sessions','diagnostic_run_id','uuid'),
    ('app_diagnostic_events','browser_version','text'),
    ('app_diagnostic_events','event_type','text'),
    ('app_diagnostic_events','error_name','text'),
    ('app_diagnostic_events','message_category','text'),
    ('app_diagnostic_events','rejection_type','text'),
    ('app_diagnostic_events','stack_origin','text'),
    ('app_diagnostic_events','top_frame','text'),
    ('app_diagnostic_events','same_origin','boolean'),
    ('app_diagnostic_events','source_hint','text'),
    ('app_diagnostic_events','navigation_state','text'),
    ('app_diagnostic_events','online','boolean'),
    ('app_diagnostic_events','visibility_state','text'),
    ('app_diagnostic_events','source_kind','text'),
    ('app_diagnostic_events','source_line','integer'),
    ('app_diagnostic_events','source_column','integer'),
    ('app_diagnostic_events','error_symbol','text')
), live as (
  select e.*, c.oid as relation_oid, a.attname,
    case when a.attname is null then null else pg_catalog.format_type(a.atttypid,a.atttypmod) end as actual_type
  from expected e
  left join pg_catalog.pg_namespace n on n.nspname = 'public'
  left join pg_catalog.pg_class c on c.relnamespace = n.oid and c.relname = e.table_name
    and c.relkind in ('r','p')
  left join pg_catalog.pg_attribute a on a.attrelid = c.oid
    and a.attname = e.column_name and a.attnum > 0 and not a.attisdropped
)
select table_name, column_name, expected_type, actual_type,
  case
    when relation_oid is null then 'CRITICAL: table missing'
    when attname is null then 'WARNING: migration artifact missing'
    when actual_type <> expected_type then 'WARNING: column type differs'
    else 'OK'
  end as audit_status
from live
order by table_name, column_name;


-- 05D. Security-sensitive indexes and the RPC signature.

with expected_index(index_name) as (
  values ('ai_learner_state_due_idx'),
    ('translator_feedback_owner_key_idx'),('translator_feedback_created_at_idx'),
    ('translator_feedback_rating_idx'),
    ('translator_diagnostic_turns_owner_created_idx'),
    ('translator_speech_quality_owner_created_idx'),
    ('translator_diagnostic_turns_expires_idx'),
    ('translator_speech_quality_expires_idx'),
    ('learn_sessions_owner_diagnostic_run_id_uidx'),
    ('app_diagnostic_events_occurred_idx'),
    ('app_diagnostic_events_user_occurred_idx'),
    ('app_diagnostic_events_user_created_idx'),
    ('app_diagnostic_events_fingerprint_occurred_idx'),
    ('app_diagnostic_events_run_occurred_idx'),
    ('learning_run_health_user_started_idx'),
    ('learning_run_health_open_heartbeat_idx'),
    ('learning_run_health_status_started_idx')
)
select e.index_name, pg_catalog.pg_get_indexdef(c.oid) as live_definition,
  case when c.oid is null then 'WARNING: expected index missing' else 'OK/REVIEW definition' end as audit_status
from expected_index e
left join pg_catalog.pg_class c on c.oid = to_regclass('public.' || e.index_name)
order by e.index_name;


select p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid) as identity_arguments,
  case
    when p.oid is null then 'CRITICAL: trainer_setup_counts missing'
    when pg_catalog.pg_get_function_identity_arguments(p.oid) <> 'p_owner_key text, p_card_type text, p_today date'
      then 'WARNING: RPC signature differs'
    when p.prosecdef then 'CRITICAL: RPC unexpectedly uses SECURITY DEFINER'
    else 'OK: expected SECURITY INVOKER posture'
  end as audit_status
from (select 1) seed
left join pg_catalog.pg_proc p on p.oid = to_regprocedure('public.trainer_setup_counts(text,text,date)');


-- ============================================================================
-- 06. Exact column preflight for aggregate integrity checks
-- Do not run sections 07-09 until every row here is OK.
-- ============================================================================

with expected(schema_name, table_name, column_name) as (
  values
    ('public','cards','id'),('public','cards','owner_key'),('public','cards','image_path'),('public','cards','audio_path'),
    ('public','groups','id'),('public','groups','owner_key'),
    ('public','card_progress','card_id'),('public','card_progress','owner_key'),
    ('public','learn_last_missed','card_id'),('public','learn_last_missed','owner_key'),
    ('public','card_notes','card_id'),('public','card_notes','owner_key'),
    ('public','card_groups','card_id'),('public','card_groups','group_id'),('public','card_groups','owner_key'),
    ('public','ai_learner_state','card_id'),('public','ai_learner_state','owner_key'),
    ('public','ai_card_mastery','card_id'),('public','ai_card_mastery','owner_key'),
    ('public','ai_card_enrichment','card_id'),('public','ai_card_enrichment','owner_key'),
    ('public','learn_sessions','owner_key'),('public','learn_sessions','diagnostic_run_id'),
    ('public','translator_feedback','owner_key'),
    ('public','translator_diagnostic_sessions','owner_key'),('public','translator_diagnostic_sessions','session_id'),
    ('public','translator_diagnostic_turns','owner_key'),('public','translator_diagnostic_turns','session_id'),
    ('public','translator_speech_quality_samples','owner_key'),('public','translator_speech_quality_samples','session_id'),
    ('public','translator_speech_quality_samples','audio_object_path'),
    ('public','app_diagnostic_events','user_id'),('public','app_diagnostic_events','run_id'),
    ('public','learning_run_health','user_id'),('public','learning_run_health','run_id'),
    ('auth','users','id'),
    ('storage','objects','bucket_id'),('storage','objects','name')
)
select e.schema_name, e.table_name, e.column_name,
  case when a.attname is null then 'MISSING: skip dependent integrity section' else 'OK' end as audit_status
from expected e
left join pg_catalog.pg_namespace n on n.nspname = e.schema_name
left join pg_catalog.pg_class c on c.relnamespace = n.oid and c.relname = e.table_name
  and c.relkind in ('r','p')
left join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = e.column_name
  and a.attnum > 0 and not a.attisdropped
order by e.schema_name, e.table_name, e.column_name;


-- ============================================================================
-- 07. Core parent/child integrity: aggregate counts only
-- Zero is OK. Any positive mismatch/orphan count is critical for isolation.
-- ============================================================================

with checks(check_name, affected_rows) as (
  select 'card_progress_orphan_card', count(*)::bigint
    from public.card_progress x left join public.cards c on c.id = x.card_id where c.id is null
  union all
  select 'card_progress_cross_owner_card', count(*)::bigint
    from public.card_progress x join public.cards c on c.id = x.card_id
    where x.owner_key::text is distinct from c.owner_key::text
  union all
  select 'learn_last_missed_orphan_card', count(*)::bigint
    from public.learn_last_missed x left join public.cards c on c.id = x.card_id where c.id is null
  union all
  select 'learn_last_missed_cross_owner_card', count(*)::bigint
    from public.learn_last_missed x join public.cards c on c.id = x.card_id
    where x.owner_key::text is distinct from c.owner_key::text
  union all
  select 'card_notes_orphan_card', count(*)::bigint
    from public.card_notes x left join public.cards c on c.id = x.card_id where c.id is null
  union all
  select 'card_notes_cross_owner_card', count(*)::bigint
    from public.card_notes x join public.cards c on c.id = x.card_id
    where x.owner_key::text is distinct from c.owner_key::text
  union all
  select 'card_groups_orphan_card', count(*)::bigint
    from public.card_groups x left join public.cards c on c.id = x.card_id where c.id is null
  union all
  select 'card_groups_cross_owner_card', count(*)::bigint
    from public.card_groups x join public.cards c on c.id = x.card_id
    where x.owner_key::text is distinct from c.owner_key::text
  union all
  select 'card_groups_orphan_group', count(*)::bigint
    from public.card_groups x left join public.groups g on g.id = x.group_id where g.id is null
  union all
  select 'card_groups_cross_owner_group', count(*)::bigint
    from public.card_groups x join public.groups g on g.id = x.group_id
    where x.owner_key::text is distinct from g.owner_key::text
  union all
  select 'ai_learner_state_orphan_card', count(*)::bigint
    from public.ai_learner_state x left join public.cards c on c.id = x.card_id where c.id is null
  union all
  select 'ai_learner_state_cross_owner_card', count(*)::bigint
    from public.ai_learner_state x join public.cards c on c.id = x.card_id
    where x.owner_key::text is distinct from c.owner_key::text
  union all
  select 'ai_card_mastery_orphan_card', count(*)::bigint
    from public.ai_card_mastery x left join public.cards c on c.id = x.card_id where c.id is null
  union all
  select 'ai_card_mastery_cross_owner_card', count(*)::bigint
    from public.ai_card_mastery x join public.cards c on c.id = x.card_id
    where x.owner_key::text is distinct from c.owner_key::text
  union all
  select 'ai_card_enrichment_orphan_card', count(*)::bigint
    from public.ai_card_enrichment x left join public.cards c on c.id = x.card_id where c.id is null
  union all
  select 'ai_card_enrichment_cross_owner_card', count(*)::bigint
    from public.ai_card_enrichment x join public.cards c on c.id = x.card_id
    where x.owner_key::text is distinct from c.owner_key::text
)
select check_name, affected_rows,
  case when affected_rows = 0 then 'OK' else 'CRITICAL: investigate without exposing row contents' end as audit_status
from checks
order by check_name;


-- ============================================================================
-- 08. User, diagnostics and translator relationship integrity: counts only
-- ============================================================================

with checks(check_name, affected_rows) as (
  select 'cards_owner_missing_auth_user', count(*)::bigint
    from public.cards x left join auth.users u on u.id::text = x.owner_key::text where u.id is null
  union all
  select 'groups_owner_missing_auth_user', count(*)::bigint
    from public.groups x left join auth.users u on u.id::text = x.owner_key::text where u.id is null
  union all
  select 'learn_sessions_owner_missing_auth_user', count(*)::bigint
    from public.learn_sessions x left join auth.users u on u.id::text = x.owner_key::text where u.id is null
  union all
  select 'translator_feedback_owner_missing_auth_user', count(*)::bigint
    from public.translator_feedback x left join auth.users u on u.id::text = x.owner_key::text where u.id is null
  union all
  select 'translator_sessions_owner_missing_auth_user', count(*)::bigint
    from public.translator_diagnostic_sessions x left join auth.users u on u.id::text = x.owner_key::text where u.id is null
  union all
  select 'translator_turn_missing_owner_session', count(*)::bigint
    from public.translator_diagnostic_turns x
    left join public.translator_diagnostic_sessions s
      on s.owner_key::text = x.owner_key::text and s.session_id = x.session_id
    where s.id is null
  union all
  select 'translator_sample_missing_owner_session', count(*)::bigint
    from public.translator_speech_quality_samples x
    left join public.translator_diagnostic_sessions s
      on s.owner_key::text = x.owner_key::text and s.session_id = x.session_id
    where s.id is null
  union all
  select 'diagnostic_event_orphan_run', count(*)::bigint
    from public.app_diagnostic_events x
    left join public.learning_run_health r on r.run_id = x.run_id
    where x.run_id is not null and r.run_id is null
  union all
  select 'diagnostic_event_cross_user_run', count(*)::bigint
    from public.app_diagnostic_events x
    join public.learning_run_health r on r.run_id = x.run_id
    where x.user_id is distinct from r.user_id
  union all
  select 'learn_session_orphan_diagnostic_run', count(*)::bigint
    from public.learn_sessions x
    left join public.learning_run_health r on r.run_id = x.diagnostic_run_id
    where x.diagnostic_run_id is not null and r.run_id is null
  union all
  select 'learn_session_cross_owner_diagnostic_run', count(*)::bigint
    from public.learn_sessions x
    join public.learning_run_health r on r.run_id = x.diagnostic_run_id
    where x.owner_key::text is distinct from r.user_id::text
)
select check_name, affected_rows,
  case when affected_rows = 0 then 'OK' else 'CRITICAL/WARNING: review relationship semantics and history' end as audit_status
from checks
order by check_name;


-- ============================================================================
-- 09. Media-path and storage-object owner-prefix integrity: counts only
-- This does not return paths. Run after sections 04 and 06 are clean.
-- ============================================================================

with checks(check_name, affected_rows) as (
  select 'card_image_path_wrong_owner_prefix', count(*)::bigint
    from public.cards c
    where c.image_path is not null
      and c.image_path not like c.owner_key::text || '/%'
  union all
  select 'card_audio_path_wrong_owner_prefix', count(*)::bigint
    from public.cards c
    where c.audio_path is not null
      and c.audio_path not like c.owner_key::text || '/%'
  union all
  select 'translator_audio_path_wrong_owner_prefix', count(*)::bigint
    from public.translator_speech_quality_samples x
    where x.audio_object_path is not null
      and x.audio_object_path not like x.owner_key::text || '/%'
  union all
  select 'card_image_object_missing_auth_owner_prefix', count(*)::bigint
    from storage.objects o
    left join auth.users u on u.id::text = split_part(o.name,'/',1)
    where o.bucket_id = 'card-images' and u.id is null
  union all
  select 'card_audio_object_missing_auth_owner_prefix', count(*)::bigint
    from storage.objects o
    left join auth.users u on u.id::text = split_part(o.name,'/',1)
    where o.bucket_id = 'card-audio' and u.id is null
  union all
  select 'translator_object_missing_auth_owner_prefix', count(*)::bigint
    from storage.objects o
    left join auth.users u on u.id::text = split_part(o.name,'/',1)
    where o.bucket_id = 'translator-speech-quality-private' and u.id is null
)
select check_name, affected_rows,
  case when affected_rows = 0 then 'OK' else 'WARNING/CRITICAL: review migration history without returning paths' end as audit_status
from checks
order by check_name;


-- ============================================================================
-- 10. Compact catalog summary (configuration only, not runtime proof)
-- ============================================================================

with expected_tables(table_name) as (
  values ('cards'),('card_progress'),('groups'),('card_groups'),('learn_sessions'),
    ('learn_last_missed'),('card_notes'),('ai_learner_state'),('ai_card_mastery'),
    ('ai_card_enrichment'),('translator_feedback'),('translator_diagnostic_sessions'),
    ('translator_diagnostic_turns'),('translator_speech_quality_samples'),
    ('app_diagnostic_events'),('learning_run_health'),('app_admin_members')
), expected_buckets(bucket_id) as (
  values ('card-images'),('card-audio'),('translator-speech-quality-private')
)
select 'expected_public_tables' as metric, count(*)::bigint as value from expected_tables
union all
select 'present_expected_public_tables', count(*)::bigint
  from expected_tables where to_regclass('public.' || table_name) is not null
union all
select 'present_expected_tables_with_rls', count(*)::bigint
  from expected_tables e
  join pg_catalog.pg_class c on c.oid = to_regclass('public.' || e.table_name)
  where c.relrowsecurity
union all
select 'live_policies_on_expected_public_tables', count(*)::bigint
  from pg_catalog.pg_policies p join expected_tables e on e.table_name = p.tablename
  where p.schemaname = 'public'
union all
select 'expected_buckets', count(*)::bigint from expected_buckets
union all
select 'present_private_expected_buckets', count(*)::bigint
  from expected_buckets e join storage.buckets b on b.id = e.bucket_id where not b.public
union all
select 'live_storage_object_policies', count(*)::bigint
  from pg_catalog.pg_policies p where p.schemaname = 'storage' and p.tablename = 'objects';
