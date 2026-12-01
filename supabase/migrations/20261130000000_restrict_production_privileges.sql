-- Record the privilege corrections already applied and verified in production.
-- Repeated REVOKE/GRANT statements are idempotent and change no row data.

revoke truncate, trigger, references, maintain
on table
  public.translator_diagnostic_sessions,
  public.translator_diagnostic_turns,
  public.translator_speech_quality_samples
from anon, authenticated;

revoke execute
on function public.trainer_setup_counts(text, text, date)
from public, anon, authenticated;

grant execute
on function public.trainer_setup_counts(text, text, date)
to service_role;

revoke execute on function public.set_updated_at()
from public, anon, authenticated;

-- Match the verified postgres defaults for future public tables and sequences.
alter default privileges for role postgres in schema public
  revoke truncate, trigger, references, maintain on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke select, update, usage on sequences from anon, authenticated;
