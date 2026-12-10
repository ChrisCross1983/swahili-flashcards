-- SEC-01 postflight. SELECT only. Run only after preflight confirmed the base
-- schema and after the reviewed migration was applied. No user IDs or paths.

select version
from supabase_migrations.schema_migrations
where version in ('20261201000000', '20261203000000')
order by version;

select
  to_regclass('public.legacy_card_image_authorizations') is not null as legacy_authorizations_exists,
  (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.cards')) as cards_rls_enabled,
  (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.legacy_card_image_authorizations')) as legacy_rls_enabled,
  (select c.relforcerowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.legacy_card_image_authorizations')) as legacy_force_rls,
  has_column_privilege('authenticated', 'public.cards', 'image_path', 'INSERT') as image_insert,
  has_column_privilege('authenticated', 'public.cards', 'image_path', 'UPDATE') as image_update,
  has_column_privilege('authenticated', 'public.cards', 'audio_path', 'INSERT') as audio_insert,
  has_column_privilege('authenticated', 'public.cards', 'audio_path', 'UPDATE') as audio_update,
  has_column_privilege('anon', 'public.cards', 'image_path', 'INSERT') as anon_image_insert,
  has_column_privilege('anon', 'public.cards', 'image_path', 'UPDATE') as anon_image_update,
  has_column_privilege('anon', 'public.cards', 'audio_path', 'INSERT') as anon_audio_insert,
  has_column_privilege('anon', 'public.cards', 'audio_path', 'UPDATE') as anon_audio_update,
  has_column_privilege('authenticated', 'public.cards', 'german_text', 'INSERT') as text_insert,
  has_column_privilege('authenticated', 'public.cards', 'german_text', 'UPDATE') as text_update,
  has_column_privilege('service_role', 'public.cards', 'image_path', 'INSERT') as service_image_insert,
  has_column_privilege('service_role', 'public.cards', 'image_path', 'UPDATE') as service_image_update,
  has_column_privilege('service_role', 'public.cards', 'audio_path', 'UPDATE') as service_audio_update,
  has_table_privilege('anon', 'public.legacy_card_image_authorizations', 'SELECT') as anon_legacy_select,
  has_table_privilege('anon', 'public.legacy_card_image_authorizations', 'INSERT') as anon_legacy_insert,
  has_table_privilege('anon', 'public.legacy_card_image_authorizations', 'UPDATE') as anon_legacy_update,
  has_table_privilege('anon', 'public.legacy_card_image_authorizations', 'DELETE') as anon_legacy_delete,
  has_table_privilege('authenticated', 'public.legacy_card_image_authorizations', 'SELECT') as user_legacy_select,
  has_table_privilege('authenticated', 'public.legacy_card_image_authorizations', 'INSERT') as user_legacy_insert,
  has_table_privilege('authenticated', 'public.legacy_card_image_authorizations', 'UPDATE') as user_legacy_update,
  has_table_privilege('authenticated', 'public.legacy_card_image_authorizations', 'DELETE') as user_legacy_delete,
  has_table_privilege('service_role', 'public.legacy_card_image_authorizations', 'SELECT') as service_legacy_select;

select count(*) filter (where image_path is not null and position('/' in image_path) = 0) as root_image_references,
       count(*) filter (where image_path is not null and position('/' in image_path) > 0
         and split_part(image_path, '/', 1) <> owner_key) as foreign_prefixed_image_references,
       count(*) filter (where audio_path is not null and position('/' in audio_path) > 0
         and split_part(audio_path, '/', 1) <> owner_key) as foreign_prefixed_audio_references,
       (select count(*) from public.legacy_card_image_authorizations) as authorization_rows,
       (select count(*) from public.legacy_card_image_authorizations a
        join public.cards c on c.id = a.card_id
        where c.owner_key = a.owner_key and c.image_path = a.image_path) as exact_authorizations,
       (select count(*) from public.legacy_card_image_authorizations a
        left join public.cards c on c.id = a.card_id
        where c.id is null or c.owner_key <> a.owner_key or c.image_path is distinct from a.image_path) as mismatched_authorizations
from public.cards;

select id as bucket, public as is_public
from storage.buckets
where id in ('card-images', 'card-audio')
order by id;
