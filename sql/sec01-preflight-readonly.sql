-- SEC-01 preflight. SELECT only. Run against the intended database with a read-only session.
-- Outputs only migration versions, catalog flags, bucket names and aggregate counts.
-- Run before any production change. Abort if the expected base schema is absent.

select version,
       version in ('20261129000000', '20261201000000', '20261203000000') as sec01_related
from supabase_migrations.schema_migrations
where version >= '20261129000000'
order by version;

select
  to_regclass('public.cards') is not null as cards_exists,
  to_regclass('public.user_time_preferences') is not null as time_preferences_exists,
  to_regclass('public.legacy_card_image_authorizations') is not null as legacy_authorizations_exists,
  (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.cards')) as cards_rls_enabled,
  has_column_privilege('authenticated', 'public.cards', 'image_path', 'INSERT') as image_insert,
  has_column_privilege('authenticated', 'public.cards', 'image_path', 'UPDATE') as image_update,
  has_column_privilege('authenticated', 'public.cards', 'audio_path', 'INSERT') as audio_insert,
  has_column_privilege('authenticated', 'public.cards', 'audio_path', 'UPDATE') as audio_update,
  has_column_privilege('authenticated', 'public.cards', 'german_text', 'INSERT') as text_insert,
  has_column_privilege('authenticated', 'public.cards', 'german_text', 'UPDATE') as text_update;

select id as bucket, public as is_public
from storage.buckets
where id in ('card-images', 'card-audio')
order by id;

-- These are schema-wide counts, not proof that a particular bucket has a policy.
select count(*) as storage_object_policy_count
from pg_catalog.pg_policies
where schemaname = 'storage' and tablename = 'objects';

select count(*) filter (where image_path is not null and position('/' in image_path) = 0) as root_image_references,
       count(*) filter (where image_path is not null and position('/' in image_path) > 0
         and split_part(image_path, '/', 1) <> owner_key) as foreign_prefixed_image_references,
       count(*) filter (where audio_path is not null and position('/' in audio_path) > 0
         and split_part(audio_path, '/', 1) <> owner_key) as foreign_prefixed_audio_references
from public.cards;
