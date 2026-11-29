-- Optional character ranges for the two independent card languages.
-- Plain text remains in german_text and swahili_text.
alter table public.cards
  add column if not exists german_format jsonb,
  add column if not exists swahili_format jsonb;

comment on column public.cards.german_format is 'Validated presentation ranges over german_text (UTF-16 offsets).';
comment on column public.cards.swahili_format is 'Validated presentation ranges over swahili_text (UTF-16 offsets).';
