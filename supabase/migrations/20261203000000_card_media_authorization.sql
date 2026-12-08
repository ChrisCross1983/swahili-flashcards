-- Client writes to cards must not bypass the server's media-path checks.
-- Keep ordinary card editing available, but reserve both media columns for
-- the authenticated server routes (service_role).
revoke insert, update on table public.cards from public, anon, authenticated;
revoke insert (image_path, audio_path), update (image_path, audio_path)
  on table public.cards from public, anon, authenticated;

grant insert (id, owner_key, german_text, swahili_text, created_at, updated_at,
  type, german_example, swahili_example, sentence_explanation,
  german_format, swahili_format)
  on table public.cards to authenticated;
grant update (german_text, swahili_text, created_at, updated_at,
  type, german_example, swahili_example, sentence_explanation,
  german_format, swahili_format)
  on table public.cards to authenticated;

-- Root-level images predate owner-prefixed storage keys. This table is a
-- separate, server-only authorization record for reviewed historical links.
-- No rows are copied automatically: the six known references require a
-- separate, reviewed insertion before the new signer is released.
create table public.legacy_card_image_authorizations (
  card_id uuid primary key references public.cards(id) on delete cascade,
  owner_key text not null,
  image_path text not null check (
    length(image_path) between 1 and 1024
    and position('/' in image_path) = 0
    and position(chr(92) in image_path) = 0
    and image_path not in ('.', '..')
  )
);

create index legacy_card_image_authorizations_owner_idx
  on public.legacy_card_image_authorizations (owner_key);

alter table public.legacy_card_image_authorizations enable row level security;
alter table public.legacy_card_image_authorizations force row level security;
revoke all on table public.legacy_card_image_authorizations from public, anon, authenticated;
grant select, insert, update, delete on table public.legacy_card_image_authorizations to service_role;
